import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import WebSocket, { type RawData } from 'ws';
import { buildVoiceSystemInstruction } from '../knowledge/velotexa-knowledge.js';

/**
 * Incoming JSON message format expected from the Next.js frontend.
 * - `audio`: base64-encoded 16kHz 16-bit PCM mono microphone chunk
 * - `text`: optional text prompt sent mid-call
 * - `end`: graceful call termination requested by the user
 */
interface ClientWsMessage {
  type: 'audio' | 'text' | 'end';
  data?: string;
  text?: string;
}

/**
 * Machine-readable error codes sent to the frontend alongside a friendly `message`
 * so the UI can display the exact reason a voice call failed or dropped.
 */
type VoiceErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'MODEL_NOT_FOUND'
  | 'GEMINI_CONNECTION_FAILED'
  | 'GEMINI_SESSION_ERROR'
  | 'GEMINI_SESSION_CLOSED'
  | 'INVALID_CLIENT_MESSAGE'
  | 'AUDIO_FORWARD_FAILED';

/**
 * Real-time Voice WebSocket Gateway (`ws://localhost:4000/ws/voice`).
 *
 * Bridges each browser caller's WebSocket connection to a dedicated
 * Google Gemini Live API session for low-latency speech-to-speech audio.
 */
@WebSocketGateway({ path: '/ws/voice' })
export class VoiceGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(VoiceGateway.name);

  /** Maps each connected browser WebSocket to its active Gemini Live session. */
  private readonly sessions = new Map<WebSocket, Session>();

  /** Tracks clients that ended the call intentionally so we don't report normal closes as errors. */
  private readonly intentionalCloses = new WeakSet<WebSocket>();

  /** Tracks per-client turn timing so we can log exact latency (ms) to first AI audio byte. */
  private readonly turnTiming = new WeakMap<
    WebSocket,
    { lastUserInputAt: number; awaitingFirstAudio: boolean }
  >();

  constructor(private readonly configService: ConfigService) {}

  /**
   * Lifecycle hook called automatically when a browser connects to `/ws/voice`.
   */
  async handleConnection(client: WebSocket) {
    this.logger.log('Client connected to /ws/voice');

    // Guard against unhandled socket errors on the client connection
    client.on('error', (err) => {
      this.logger.error(`Client WebSocket error: ${err.message}`);
      this.closeSession(client, true);
    });

    // 1. Validate Gemini API key before attempting to connect
    const apiKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      this.sendErrorAndClose(
        client,
        'MISSING_API_KEY',
        'Voice service is not configured: GEMINI_API_KEY is missing on the server.',
      );
      return;
    }

    const model =
      this.configService.get<string>('GEMINI_LIVE_MODEL')?.trim() ||
      'gemini-2.5-flash-native-audio-preview-12-2025';
    const voiceName =
      this.configService.get<string>('GEMINI_VOICE_NAME')?.trim() || 'Aoede';

    // Gemini Live WebSocket (BidiGenerateContent) requires API version 'v1beta'
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });
    let readySent = false;

    try {
      // 2. Open a dedicated bidirectional Gemini Live session for this caller
      const session = await ai.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction: buildVoiceSystemInstruction(),
          // Disable internal thinking for instant conversational voice replies
          thinkingConfig: {
            thinkingBudget: 0,
          },
          // Fast Voice Activity Detection: ignore quiet room noise, commit quickly (~400ms) on pause
          realtimeInputConfig: {
            automaticActivityDetection: {
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 120,
              silenceDurationMs: 400,
            },
          },
          // Request live speech-to-text transcripts for both caller and AI
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            this.logger.log(`Gemini Live session opened (model=${model})`);
          },
          onmessage: (message: LiveServerMessage) => {
            // Notify frontend as soon as Gemini finishes session setup
            if (message.setupComplete && !readySent) {
              readySent = true;
              this.sendJson(client, { type: 'ready' });
            }
            this.forwardGeminiMessage(client, message);
          },
          onerror: (event: ErrorEvent) => {
            const rawReason = event.message || 'Unknown Gemini Live error';
            this.logger.error(`Gemini Live error: ${rawReason}`);
            const mapped = this.mapGeminiError(rawReason);
            this.sendJson(client, {
              type: 'error',
              code: mapped.code,
              message: mapped.message,
            });
          },
          onclose: (event: CloseEvent) => {
            const code = event.code;
            const reason = event.reason || '';
            this.logger.log(
              `Gemini Live session closed (code=${code}, reason=${reason || 'none'})`,
            );
            this.sessions.delete(client);

            // If the session dropped unexpectedly (not requested by user & not normal code 1000),
            // inform the frontend with the exact reason before closing the socket.
            if (
              !this.intentionalCloses.has(client) &&
              code !== 1000 &&
              client.readyState === WebSocket.OPEN
            ) {
              const mapped = this.mapGeminiError(
                reason || `Upstream voice connection closed (code ${code})`,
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
        },
      });

      this.sessions.set(client, session);

      // Fallback ready event in case setupComplete arrived before map registration
      if (!readySent) {
        readySent = true;
        this.sendJson(client, { type: 'ready' });
      }

      // 3. Forward incoming browser messages (mic audio / text / end) to Gemini Live
      client.on('message', (raw: RawData) => {
        this.handleClientMessage(client, raw);
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to open Gemini Live session: ${rawMessage}`);
      const mapped = this.mapGeminiError(rawMessage, 'GEMINI_CONNECTION_FAILED');
      this.sendErrorAndClose(client, mapped.code, mapped.message);
    }
  }

  /**
   * Lifecycle hook called automatically when the browser disconnects.
   */
  handleDisconnect(client: WebSocket) {
    this.logger.log('Client disconnected from /ws/voice');
    this.closeSession(client, true);
  }

  /**
   * Parses and forwards a single message from the frontend to Gemini Live.
   */
  private handleClientMessage(client: WebSocket, raw: RawData) {
    const activeSession = this.sessions.get(client);
    if (!activeSession) return;

    let parsed: ClientWsMessage;
    try {
      parsed = JSON.parse(raw.toString()) as ClientWsMessage;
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
        // Stream 16kHz 16-bit PCM mono audio directly to Gemini Live
        this.turnTiming.set(client, {
          lastUserInputAt: Date.now(),
          awaitingFirstAudio: true,
        });
        activeSession.sendRealtimeInput({
          audio: {
            data: parsed.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (parsed.type === 'text' && parsed.text?.trim()) {
        this.turnTiming.set(client, {
          lastUserInputAt: Date.now(),
          awaitingFirstAudio: true,
        });
        activeSession.sendRealtimeInput({ text: parsed.text.trim() });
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

  /**
   * Extracts audio chunks, live transcripts, and barge-in signals from Gemini Live
   * and forwards them to the frontend in a simple JSON protocol.
   */
  private forwardGeminiMessage(client: WebSocket, message: LiveServerMessage) {
    const serverContent = message.serverContent;
    if (!serverContent) return;

    // Barge-in: user interrupted the AI mid-sentence -> frontend flushes audio queue
    if (serverContent.interrupted) {
      this.sendJson(client, { type: 'interrupted' });
    }

    // Live transcript of what the caller said
    if (serverContent.inputTranscription?.text) {
      this.sendJson(client, {
        type: 'transcript',
        role: 'user',
        text: serverContent.inputTranscription.text,
      });
    }

    // Live transcript of what the AI is speaking
    if (serverContent.outputTranscription?.text) {
      this.sendJson(client, {
        type: 'transcript',
        role: 'assistant',
        text: serverContent.outputTranscription.text,
      });
    }

    // Native 24kHz PCM audio chunks generated by Gemini
    const parts = serverContent.modelTurn?.parts;
    if (parts) {
      for (const part of parts) {
        if (part.inlineData?.data) {
          const timing = this.turnTiming.get(client);
          if (timing?.awaitingFirstAudio) {
            const latencyMs = Date.now() - timing.lastUserInputAt;
            this.logger.log(`First AI audio byte latency: ${latencyMs}ms`);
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

    // Signals that the AI finished speaking its current turn
    if (serverContent.turnComplete) {
      this.sendJson(client, { type: 'turn_complete' });
    }
  }

  /**
   * Translates raw Gemini / WebSocket error strings into clear, user-friendly
   * messages and error codes that the frontend can display cleanly.
   */
  private mapGeminiError(
    rawError: string,
    fallbackCode: VoiceErrorCode = 'GEMINI_SESSION_ERROR',
  ): { code: VoiceErrorCode; message: string } {
    const lower = rawError.toLowerCase();

    if (
      lower.includes('api key') ||
      lower.includes('unauthenticated') ||
      lower.includes('401') ||
      lower.includes('403') ||
      lower.includes('permission denied')
    ) {
      return {
        code: 'INVALID_API_KEY',
        message:
          'Gemini API key was rejected. Please verify GEMINI_API_KEY in the server .env file.',
      };
    }

    if (
      lower.includes('quota') ||
      lower.includes('rate limit') ||
      lower.includes('resource_exhausted') ||
      lower.includes('429')
    ) {
      return {
        code: 'QUOTA_EXCEEDED',
        message:
          'AI voice rate limit or quota reached. Please wait a moment and try again.',
      };
    }

    if (
      lower.includes('not found') ||
      lower.includes('404') ||
      lower.includes('unsupported model') ||
      lower.includes('not supported for bidigeneratecontent')
    ) {
      return {
        code: 'MODEL_NOT_FOUND',
        message:
          'Configured Gemini Live model is unavailable or unsupported for this API key.',
      };
    }

    return {
      code: fallbackCode,
      message: rawError || 'Voice connection was interrupted. Please try again.',
    };
  }

  /**
   * Closes and removes the Gemini Live session associated with a browser client.
   */
  private closeSession(client: WebSocket, intentional = false) {
    if (intentional) {
      this.intentionalCloses.add(client);
    }
    const session = this.sessions.get(client);
    if (session) {
      try {
        session.close();
      } catch {
        // Ignore close errors if already closed
      }
      this.sessions.delete(client);
    }
  }

  /**
   * Sends a structured error payload to the frontend and closes the WebSocket cleanly.
   */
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

  /**
   * Safely serializes and sends a JSON payload only if the client socket is open.
   */
  private sendJson(client: WebSocket, payload: Record<string, unknown>) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
    }
  }
}
