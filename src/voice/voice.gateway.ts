import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { LiveServerMessage, Session } from '@google/genai';
import WebSocket, { type RawData } from 'ws';
import { GeminiLiveService } from './gemini-live.service.js';
import { mapGeminiError } from './voice-error.mapper.js';
import type {
  ClientWsMessage,
  ServerWsMessage,
  VoiceErrorCode,
} from './voice.types.js';

const MAX_CLIENT_TEXT_LENGTH = 2000;
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_DURATION_MS = 600_000;

function rawDataToString(raw: RawData): string {
  if (typeof raw === 'string') return raw;
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

/**
 * Thin WebSocket transport layer (`/ws/voice`) bridging browser callers
 * to dedicated Gemini Live audio sessions managed by `GeminiLiveService`.
 */
@WebSocketGateway({ path: '/ws/voice' })
export class VoiceGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(VoiceGateway.name);
  private readonly sessions = new Map<WebSocket, Session>();
  private readonly idleTimers = new Map<WebSocket, NodeJS.Timeout>();
  private readonly maxDurationTimers = new Map<WebSocket, NodeJS.Timeout>();
  private readonly intentionalCloses = new WeakSet<WebSocket>();
  private readonly turnTiming = new WeakMap<
    WebSocket,
    { lastUserInputAt: number; awaitingFirstAudio: boolean }
  >();
  private readonly idleTimeoutMs: number;
  private readonly maxDurationMs: number;

  constructor(
    private readonly geminiLiveService: GeminiLiveService,
    configService: ConfigService,
  ) {
    const parsedIdle = Number(configService.get('VOICE_IDLE_TIMEOUT_MS'));
    const parsedMax = Number(configService.get('VOICE_MAX_DURATION_MS'));
    this.idleTimeoutMs =
      Number.isFinite(parsedIdle) && parsedIdle > 0
        ? parsedIdle
        : DEFAULT_IDLE_TIMEOUT_MS;
    this.maxDurationMs =
      Number.isFinite(parsedMax) && parsedMax > 0
        ? parsedMax
        : DEFAULT_MAX_DURATION_MS;
  }

  async handleConnection(client: WebSocket) {
    this.logger.log(
      `Client connected to /ws/voice (active=${this.sessions.size + 1})`,
    );

    client.on('error', (err) => {
      this.logger.error(`Client WebSocket error: ${err.message}`);
      this.closeSession(client, true);
    });

    if (!this.geminiLiveService.isConfigured()) {
      this.sendErrorAndClose(
        client,
        'MISSING_API_KEY',
        'Voice service is not configured: GEMINI_API_KEY is missing on the server.',
      );
      return;
    }

    let readySent = false;
    const markReady = () => {
      if (readySent) return;
      readySent = true;
      this.sendJson(client, { type: 'ready' });
    };

    try {
      const session = await this.geminiLiveService.connectSession({
        onopen: () => {
          this.logger.log(
            `Gemini Live session opened (model=${this.geminiLiveService.model})`,
          );
        },
        onmessage: (message: LiveServerMessage) => {
          if (message.setupComplete) markReady();
          this.forwardGeminiMessage(client, message);
        },
        onerror: (event: ErrorEvent) => {
          const rawReason = event.message || 'Unknown Gemini Live error';
          this.logger.error(`Gemini Live error: ${rawReason}`);
          const mapped = mapGeminiError(rawReason);
          this.sendJson(client, {
            type: 'error',
            code: mapped.code,
            message: mapped.message,
          });
        },
        onclose: (event: CloseEvent) => {
          this.logger.log(
            `Gemini Live session closed (code=${event.code}, reason=${event.reason || 'none'})`,
          );
          this.sessions.delete(client);

          if (
            !this.intentionalCloses.has(client) &&
            event.code !== 1000 &&
            client.readyState === WebSocket.OPEN
          ) {
            const mapped = mapGeminiError(
              event.reason || `Upstream voice connection closed (code ${event.code})`,
            );
            this.sendJson(client, {
              type: 'error',
              code:
                mapped.code === 'GEMINI_SESSION_ERROR'
                  ? 'GEMINI_SESSION_CLOSED'
                  : mapped.code,
              message: mapped.message,
            });
          }

          if (client.readyState === WebSocket.OPEN) {
            client.close();
          }
        },
      });

      this.sessions.set(client, session);
      this.startSessionTimers(client);
      markReady();

      client.on('message', (raw: RawData) => {
        this.handleClientMessage(client, raw);
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to open Gemini Live session: ${rawMessage}`);
      const mapped = mapGeminiError(rawMessage, 'GEMINI_CONNECTION_FAILED');
      this.sendErrorAndClose(client, mapped.code, mapped.message);
    }
  }

  handleDisconnect(client: WebSocket) {
    this.logger.log('Client disconnected from /ws/voice');
    this.closeSession(client, true);
  }

  /** Gracefully close all active Gemini Live sessions on server/Docker shutdown. */
  onModuleDestroy() {
    if (this.sessions.size === 0) return;
    this.logger.log(
      `Closing ${this.sessions.size} active voice session(s) for shutdown...`,
    );
    for (const [client] of this.sessions) {
      this.closeSession(client, true);
      if (client.readyState === WebSocket.OPEN) {
        client.close(1001, 'Server shutting down');
      }
    }
  }

  private handleClientMessage(client: WebSocket, raw: RawData) {
    const activeSession = this.sessions.get(client);
    if (!activeSession) return;

    let parsed: ClientWsMessage;
    try {
      parsed = JSON.parse(rawDataToString(raw)) as ClientWsMessage;
    } catch {
      this.sendJson(client, {
        type: 'error',
        code: 'INVALID_CLIENT_MESSAGE',
        message: 'Invalid message format sent to voice server (expected JSON).',
      });
      return;
    }

    try {
      if (parsed.type === 'audio') {
        if (!parsed.data) {
          this.sendJson(client, {
            type: 'error',
            code: 'INVALID_CLIENT_MESSAGE',
            message: 'Audio packet is missing base64 PCM data.',
          });
          return;
        }
        this.resetIdleTimer(client);
        this.turnTiming.set(client, {
          lastUserInputAt: Date.now(),
          awaitingFirstAudio: true,
        });
        activeSession.sendRealtimeInput({
          audio: { data: parsed.data, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (parsed.type === 'text' && parsed.text?.trim()) {
        const text = parsed.text.trim().slice(0, MAX_CLIENT_TEXT_LENGTH);
        this.resetIdleTimer(client);
        this.turnTiming.set(client, {
          lastUserInputAt: Date.now(),
          awaitingFirstAudio: true,
        });
        activeSession.sendRealtimeInput({ text });
      } else if (parsed.type === 'end') {
        this.closeSession(client, true);
      } else {
        this.sendJson(client, {
          type: 'error',
          code: 'INVALID_CLIENT_MESSAGE',
          message: `Unsupported message type: "${String(parsed.type)}".`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to forward audio/text to Gemini: ${msg}`);
      this.sendJson(client, {
        type: 'error',
        code: 'AUDIO_FORWARD_FAILED',
        message: 'Could not send audio to the AI voice session. Please try again.',
      });
    }
  }

  private forwardGeminiMessage(client: WebSocket, message: LiveServerMessage) {
    const serverContent = message.serverContent;
    if (!serverContent) return;

    if (serverContent.interrupted) {
      this.sendJson(client, { type: 'interrupted' });
    }

    if (serverContent.inputTranscription?.text) {
      this.sendJson(client, {
        type: 'transcript',
        role: 'user',
        text: serverContent.inputTranscription.text,
      });
    }

    if (serverContent.outputTranscription?.text) {
      this.sendJson(client, {
        type: 'transcript',
        role: 'assistant',
        text: serverContent.outputTranscription.text,
      });
    }

    const parts = serverContent.modelTurn?.parts;
    if (parts) {
      for (const part of parts) {
        if (part.inlineData?.data) {
          // Pause idle countdown while the AI is actively speaking
          this.clearIdleTimer(client);
          const timing = this.turnTiming.get(client);
          if (timing?.awaitingFirstAudio) {
            this.logger.log(
              `First AI audio byte latency: ${Date.now() - timing.lastUserInputAt}ms`,
            );
            timing.awaitingFirstAudio = false;
          }
          this.sendJson(client, {
            type: 'audio',
            data: part.inlineData.data,
            mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
          });
        }
      }
    }

    if (serverContent.turnComplete) {
      // AI finished speaking: restart idle timer waiting for caller's next turn
      this.resetIdleTimer(client);
      this.sendJson(client, { type: 'turn_complete' });
    }
  }

  private startSessionTimers(client: WebSocket) {
    this.resetIdleTimer(client);

    const maxTimer = setTimeout(() => {
      this.logger.log('Closing voice session: max call duration reached');
      this.closeSession(client, true);
      this.sendErrorAndClose(
        client,
        'MAX_DURATION_REACHED',
        'Maximum call duration reached. Please start a new conversation if you need more help.',
      );
    }, this.maxDurationMs);
    this.maxDurationTimers.set(client, maxTimer);
  }

  private resetIdleTimer(client: WebSocket) {
    this.clearIdleTimer(client);
    const timer = setTimeout(() => {
      this.logger.log('Closing voice session: idle timeout');
      this.closeSession(client, true);
      this.sendErrorAndClose(
        client,
        'IDLE_TIMEOUT',
        'Call ended due to inactivity. Click Try again whenever you are ready.',
      );
    }, this.idleTimeoutMs);
    this.idleTimers.set(client, timer);
  }

  private clearIdleTimer(client: WebSocket) {
    const existing = this.idleTimers.get(client);
    if (existing) {
      clearTimeout(existing);
      this.idleTimers.delete(client);
    }
  }

  private clearAllTimers(client: WebSocket) {
    this.clearIdleTimer(client);
    const maxTimer = this.maxDurationTimers.get(client);
    if (maxTimer) {
      clearTimeout(maxTimer);
      this.maxDurationTimers.delete(client);
    }
  }

  private closeSession(client: WebSocket, intentional = false) {
    this.clearAllTimers(client);
    if (intentional) this.intentionalCloses.add(client);
    const session = this.sessions.get(client);
    if (!session) return;
    try {
      session.close();
    } catch {
      // Ignore if already closed
    }
    this.sessions.delete(client);
  }

  private sendErrorAndClose(
    client: WebSocket,
    code: VoiceErrorCode,
    message: string,
  ) {
    this.sendJson(client, { type: 'error', code, message });
    if (client.readyState === WebSocket.OPEN) {
      client.close(1011, code);
    }
  }

  private sendJson(client: WebSocket, payload: ServerWsMessage) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
    }
  }
}
