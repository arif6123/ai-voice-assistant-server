import type { IncomingMessage } from 'node:http';
import { Inject, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import WebSocket, { type RawData } from 'ws';
import { AssistantsService } from '../assistants/assistants.service.js';
import { ConversationInsightsService } from '../conversations/conversation-insights.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { CreateMeetingDto } from '../meetings/dto/meeting.dto.js';
import { MeetingsService } from '../meetings/meetings.service.js';
import {
  VOICE_PROVIDER,
  type VoiceProvider,
  type VoiceSession,
} from './providers/voice-provider.interface.js';
import { mapVoiceProviderError } from './voice-error.mapper.js';
import type {
  ClientWsMessage,
  ServerWsMessage,
  VoiceErrorCode,
} from './voice.types.js';

const MAX_CLIENT_TEXT_LENGTH = 2000;
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_DURATION_MS = 600_000;
const VOICE_BOOKING_INTENT_REGEX =
  /\b(book|schedule|appointment|meeting|discovery call|consultation|call slot)\b|মিটিং|বুক|সিডিউল|অ্যাপয়েন্টমেন্ট/i;

// Step 1: Helper function to convert incoming raw WebSocket data into a UTF-8 string
function rawDataToString(raw: RawData): string {
  // Step 1.1: Return immediately if already a string
  if (typeof raw === 'string') return raw;
  // Step 1.2: Convert single Buffer to UTF-8 string
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  // Step 1.3: Concatenate array of Buffers and convert to UTF-8 string
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  // Step 1.4: Convert ArrayBuffer to Buffer, then to UTF-8 string
  return Buffer.from(raw).toString('utf8');
}

/**
 * Thin WebSocket transport layer (`/ws/voice`) bridging browser callers
 * to dedicated live voice AI sessions managed by the configured `VoiceProvider`.
 */
@WebSocketGateway({ path: '/ws/voice' })
export class VoiceGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(VoiceGateway.name);
  private readonly sessions = new Map<WebSocket, VoiceSession>();
  // Maps each live WebSocket client to its PostgreSQL Conversation ID
  private readonly conversationIds = new Map<WebSocket, string>();
  // Buffers streaming word-by-word transcript fragments into one clean DB row per turn
  private readonly transcriptBuffers = new Map<
    WebSocket,
    { role: 'user' | 'assistant'; text: string }
  >();
  private readonly idleTimers = new Map<WebSocket, NodeJS.Timeout>();
  private readonly maxDurationTimers = new Map<WebSocket, NodeJS.Timeout>();
  private readonly intentionalCloses = new WeakSet<WebSocket>();
  private readonly bookingFormSentAt = new WeakMap<WebSocket, number>();
  private readonly turnTiming = new WeakMap<
    WebSocket,
    { lastUserInputAt: number; awaitingFirstAudio: boolean }
  >();
  private readonly idleTimeoutMs: number;
  private readonly maxDurationMs: number;

  // Step 2: Initialize VoiceGateway with the active VoiceProvider and shared Conversations services
  constructor(
    @Inject(VOICE_PROVIDER) private readonly voiceProvider: VoiceProvider,
    private readonly assistantsService: AssistantsService,
    private readonly conversationsService: ConversationsService,
    private readonly insightsService: ConversationInsightsService,
    private readonly meetingsService: MeetingsService,
    configService: ConfigService,
  ) {
    // Step 2.1: Read custom timeout values from environment variables
    const parsedIdle = Number(configService.get('VOICE_IDLE_TIMEOUT_MS'));
    const parsedMax = Number(configService.get('VOICE_MAX_DURATION_MS'));

    // Step 2.2: Set idle timeout (use default 60s if env value is missing or invalid)
    this.idleTimeoutMs =
      Number.isFinite(parsedIdle) && parsedIdle > 0
        ? parsedIdle
        : DEFAULT_IDLE_TIMEOUT_MS;

    // Step 2.3: Set max call duration (use default 10m if env value is missing or invalid)
    this.maxDurationMs =
      Number.isFinite(parsedMax) && parsedMax > 0
        ? parsedMax
        : DEFAULT_MAX_DURATION_MS;
  }

  // Step 3: Handle a new client connecting to `/ws/voice`
  async handleConnection(client: WebSocket, req?: IncomingMessage) {
    // Step 3.1: Log the new connection and active session count
    this.logger.log(
      `Client connected to /ws/voice (provider=${this.voiceProvider.name}, active=${this.sessions.size + 1})`,
    );

    // Step 3.2: Attach error listener on the client socket to clean up if it fails
    client.on('error', (err) => {
      this.logger.error(`Client WebSocket error: ${err.message}`);
      this.closeSession(client, true);
    });

    // Step 3.3: Reject connection immediately if the active voice provider is not configured
    if (!this.voiceProvider.isConfigured()) {
      this.sendErrorAndClose(
        client,
        'MISSING_API_KEY',
        `Voice service is not configured: API key for provider "${this.voiceProvider.name}" is missing on the server.`,
      );
      return;
    }

    // Step 3.3.0: Resolve multi-tenant Assistant and enforce active + origin security lock
    const requestedAssistantKey = this.extractAssistantKey(req?.url);
    const assistant = await this.assistantsService.resolveByIdentifier(
      requestedAssistantKey,
    );
    if (requestedAssistantKey && !assistant) {
      this.sendErrorAndClose(
        client,
        'AI_CONNECTION_FAILED',
        'Assistant not found.',
      );
      return;
    }
    if (assistant && !assistant.isActive) {
      this.sendErrorAndClose(
        client,
        'AI_CONNECTION_FAILED',
        'This AI receptionist is currently paused.',
      );
      return;
    }
    if (
      assistant &&
      !this.assistantsService.isOriginAllowed(assistant, req?.headers.origin)
    ) {
      this.sendErrorAndClose(
        client,
        'AI_CONNECTION_FAILED',
        'This domain is not authorized to use this assistant.',
      );
      return;
    }

    // Step 3.3.1: Resume existing conversation (upgrading CHAT -> HYBRID) or create a new VOICE row
    const requestedConversationId = this.extractConversationId(req?.url);
    let priorContext: string | undefined;
    try {
      const conversation = await this.conversationsService.findOrCreate(
        requestedConversationId,
        'VOICE',
        assistant?.id,
      );
      if (conversation) {
        this.conversationIds.set(client, conversation.id);

        // Step 3.3.2: Load recent DB messages so Gemini Live remembers prior chat turns
        const recent = await this.conversationsService.getRecentMessages(
          conversation.id,
          12,
        );
        if (recent.length > 0) {
          priorContext = recent
            .map(
              (m) =>
                `${m.role === 'USER' ? 'Visitor' : 'Assistant'}: ${m.content}`,
            )
            .join('\n');
        }
      }
    } catch (err) {
      // Never block a live voice call if DB is temporarily unreachable
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Could not create/resume conversation in DB (continuing voice call): ${msg}`,
      );
    }

    try {
      // Step 3.4: Open a dedicated AI voice session with normalized provider callbacks & prior context
      const session = await this.voiceProvider.connectSession(
        {
          // Step 3.4.1: Notify the client once the AI session is ready (including DB conversationId)
          onReady: () => {
            this.sendJson(client, {
              type: 'ready',
              conversationId: this.conversationIds.get(client),
            });
          },
          // Step 3.4.2: Stream AI audio chunks to client, pause idle timer, and log first-byte latency
          onAudio: (data: string, mimeType: string) => {
            this.clearIdleTimer(client);
            const timing = this.turnTiming.get(client);
            if (timing?.awaitingFirstAudio) {
              this.logger.log(
                `First AI audio byte latency: ${Date.now() - timing.lastUserInputAt}ms`,
              );
              timing.awaitingFirstAudio = false;
            }
            this.sendJson(client, { type: 'audio', data, mimeType });
          },
          // Step 3.4.3: Forward user and assistant transcripts to the client and buffer for DB storage
          onTranscript: (role: 'user' | 'assistant', text: string) => {
            this.bufferTranscript(client, role, text);
            this.sendJson(client, { type: 'transcript', role, text });
            // Safety fallback: if caller asks to book a meeting/schedule by voice, auto-open booking form (10s dedup)
            if (role === 'user') {
              const buffered = this.transcriptBuffers.get(client);
              const lastSent = this.bookingFormSentAt.get(client) ?? 0;
              if (
                buffered?.role === 'user' &&
                Date.now() - lastSent > 10_000 &&
                VOICE_BOOKING_INTENT_REGEX.test(buffered.text)
              ) {
                this.bookingFormSentAt.set(client, Date.now());
                this.sendJson(client, {
                  type: 'ui_action',
                  action: 'SHOW_BOOKING_FORM',
                });
              }
            }
          },
          // Step 3.4.4: Notify client if the user interrupted the AI mid-speech
          onInterrupted: () => {
            this.flushTranscriptBuffer(client);
            this.sendJson(client, { type: 'interrupted' });
          },
          // Step 3.4.5: When AI finishes its turn, flush buffered transcript, restart idle timer, and notify client
          onTurnComplete: () => {
            this.flushTranscriptBuffer(client);
            this.resetIdleTimer(client);
            this.sendJson(client, { type: 'turn_complete' });
          },
          // Step 3.4.5.1: Forward UI actions (e.g. open inline booking card) to browser
          onUiAction: (action, prefill) => {
            this.bookingFormSentAt.set(client, Date.now());
            this.sendJson(client, { type: 'ui_action', action, prefill });
          },
        // Step 3.4.6: Gracefully end the call when AI invokes the end_call tool
        onCallEnded: (reason?: string) => {
          this.logger.log(
            `AI ended call gracefully (reason=${reason || 'user_goodbye'})`,
          );
          this.sendJson(client, { type: 'call_ended', reason });
          this.closeSession(client, true);
          if (client.readyState === WebSocket.OPEN) {
            client.close(1000, 'call_ended');
          }
        },
        // Step 3.4.6b: Execute schedule_meeting tool, notify browser UI, and return result to AI
        onScheduleMeeting: async (args: Record<string, unknown>) => {
          try {
            const input = args as Partial<CreateMeetingDto>;
            const { clientPayload } = await this.meetingsService.create(
              {
                conversationId: this.conversationIds.get(client),
                clientName: String(input.clientName ?? ''),
                clientEmail: String(input.clientEmail ?? ''),
                clientPhone: input.clientPhone
                  ? String(input.clientPhone)
                  : undefined,
                preferredDate: String(input.preferredDate ?? ''),
                preferredTime: String(input.preferredTime ?? ''),
                timezone: input.timezone ? String(input.timezone) : undefined,
                topic: String(input.topic ?? ''),
                notes: input.notes ? String(input.notes) : undefined,
              },
              assistant ?? undefined,
            );
            this.sendJson(client, {
              type: 'meeting_booked',
              meeting: clientPayload,
            });
            return {
              ok: true,
              meeting: clientPayload,
              note: clientPayload.meetingLink
                ? 'Google Meet link generated and calendar invite emailed to attendee.'
                : 'Meeting saved; team will email the meeting link shortly.',
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return { ok: false, error: msg };
          }
        },
        // Step 3.4.7: Log provider errors and send them to the client
        onError: (code: VoiceErrorCode, message: string) => {
          this.logger.error(`AI voice provider error (${code}): ${message}`);
          this.sendJson(client, { type: 'error', code, message });
        },
        // Step 3.4.7: Clean up session and close client socket when the provider closes
        onClose: (code: number, reason: string) => {
          this.logger.log(
            `AI voice session closed (code=${code}, reason=${reason || 'none'})`,
          );
          this.sessions.delete(client);

          // Step 3.4.8: If closed unexpectedly, send a mapped error message to the client first
          if (
            !this.intentionalCloses.has(client) &&
            code !== 1000 &&
            client.readyState === WebSocket.OPEN
          ) {
            const mapped = mapVoiceProviderError(
              reason || `Upstream voice connection closed (code ${code})`,
            );
            this.sendJson(client, {
              type: 'error',
              code:
                mapped.code === 'AI_SESSION_ERROR'
                  ? 'AI_SESSION_CLOSED'
                  : mapped.code,
              message: mapped.message,
            });
          }

          if (client.readyState === WebSocket.OPEN) {
            client.close();
          }
        },
      },
      {
        voice: assistant?.voiceName,
        systemInstruction: assistant?.compiledPrompt || undefined,
        priorContext,
      },
      );

      // Step 3.5: Save the active session and start idle & max-duration timers
      this.sessions.set(client, session);
      this.startSessionTimers(client);

      // Step 3.6: Start listening for incoming messages (audio, text, end) from the client
      client.on('message', (raw: RawData) => {
        this.handleClientMessage(client, raw);
      });
    } catch (err) {
      // Step 3.7: If connecting to the provider fails, send mapped error and close client socket
      const rawMessage = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to open AI voice session: ${rawMessage}`);
      const mapped = mapVoiceProviderError(rawMessage, 'AI_CONNECTION_FAILED');
      this.sendErrorAndClose(client, mapped.code, mapped.message);
    }
  }

  // Step 4: Handle client disconnecting from `/ws/voice`
  handleDisconnect(client: WebSocket) {
    // Step 4.1: Log disconnection
    this.logger.log('Client disconnected from /ws/voice');
    // Step 4.2: Cleanly close the associated AI session and timers
    this.closeSession(client, true);
  }

  // Step 5: Gracefully close all active voice sessions on server/Docker shutdown
  onModuleDestroy() {
    // Step 5.1: Skip if there are no active sessions
    if (this.sessions.size === 0) return;

    // Step 5.2: Log how many sessions are being closed
    this.logger.log(
      `Closing ${this.sessions.size} active voice session(s) for shutdown...`,
    );

    // Step 5.3: Loop through each client, close its AI session, and close its WebSocket
    for (const [client] of this.sessions) {
      this.closeSession(client, true);
      if (client.readyState === WebSocket.OPEN) {
        client.close(1001, 'Server shutting down');
      }
    }
  }

  // Step 6: Parse and route incoming WebSocket messages from the browser client
  private handleClientMessage(client: WebSocket, raw: RawData) {
    // Step 6.1: Ensure this client still has an active AI session
    const activeSession = this.sessions.get(client);
    if (!activeSession) return;

    // Step 6.2: Parse raw WebSocket payload as JSON (send error if invalid)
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
      // Step 6.3: Handle 'audio' packets -> validate, reset idle timer, track latency, forward PCM to provider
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
        activeSession.sendAudio(parsed.data);
        // Step 6.4: Handle 'text' messages -> trim & cap length, reset idle timer, track latency, forward to provider
      } else if (parsed.type === 'text' && parsed.text?.trim()) {
        const text = parsed.text.trim().slice(0, MAX_CLIENT_TEXT_LENGTH);
        this.resetIdleTimer(client);
        this.turnTiming.set(client, {
          lastUserInputAt: Date.now(),
          awaitingFirstAudio: true,
        });
        activeSession.sendText(text);
        // Step 6.5: Handle 'end' message -> intentionally close the voice session
      } else if (parsed.type === 'end') {
        this.closeSession(client, true);
        // Step 6.6: Reject any unsupported message type
      } else {
        this.sendJson(client, {
          type: 'error',
          code: 'INVALID_CLIENT_MESSAGE',
          message: `Unsupported message type: "${String(parsed.type)}".`,
        });
      }
    } catch (err) {
      // Step 6.7: Handle errors while forwarding input to the provider
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to forward audio/text to AI provider: ${msg}`);
      this.sendJson(client, {
        type: 'error',
        code: 'AUDIO_FORWARD_FAILED',
        message: 'Could not send audio to the AI voice session. Please try again.',
      });
    }
  }

  // Step 7: Start both the idle timeout and max call duration timers for a new session
  private startSessionTimers(client: WebSocket) {
    // Step 7.1: Start the inactivity (idle) timer
    this.resetIdleTimer(client);

    // Step 7.2: Start the hard max-duration timer to cap total call length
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

  // Step 8: Reset (restart) the idle inactivity timer for a client
  private resetIdleTimer(client: WebSocket) {
    // Step 8.1: Clear any existing idle timer first
    this.clearIdleTimer(client);

    // Step 8.2: Schedule a new timeout to end the call if no activity occurs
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

  // Step 9: Stop and remove the idle timer for a client
  private clearIdleTimer(client: WebSocket) {
    // Step 9.1: Look up existing idle timer
    const existing = this.idleTimers.get(client);
    // Step 9.2: Cancel it and remove from map if present
    if (existing) {
      clearTimeout(existing);
      this.idleTimers.delete(client);
    }
  }

  // Step 10: Stop and remove both idle and max-duration timers for a client
  private clearAllTimers(client: WebSocket) {
    // Step 10.1: Clear the idle timer
    this.clearIdleTimer(client);
    // Step 10.2: Clear and remove the max-duration timer if present
    const maxTimer = this.maxDurationTimers.get(client);
    if (maxTimer) {
      clearTimeout(maxTimer);
      this.maxDurationTimers.delete(client);
    }
  }

  // Step 11: Cleanly tear down a client's AI voice session, timers, and finalize DB conversation
  private closeSession(client: WebSocket, intentional = false) {
    // Step 11.1: Stop all active timers and flush any buffered transcript turn to PostgreSQL
    this.clearAllTimers(client);
    this.flushTranscriptBuffer(client);

    // Step 11.1.1: Mark conversation ENDED and extract visitor topic/summary in the background
    const conversationId = this.conversationIds.get(client);
    if (conversationId) {
      this.conversationIds.delete(client);
      void this.finalizeConversation(conversationId);
    }

    // Step 11.2: Mark close as intentional so onClose doesn't treat it as an error
    if (intentional) this.intentionalCloses.add(client);
    // Step 11.3: Look up the active AI session (exit if already removed)
    const session = this.sessions.get(client);
    if (!session) return;
    // Step 11.4: Close the AI session safely and remove it from the map
    try {
      session.close();
    } catch {
      // Ignore if already closed
    }
    this.sessions.delete(client);
  }

  // Step 14: Parse optional ?conversationId=... from the WebSocket upgrade URL
  private extractConversationId(url?: string): string | undefined {
    if (!url) return undefined;
    try {
      const parsed = new URL(url, 'http://localhost');
      return parsed.searchParams.get('conversationId')?.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  private extractAssistantKey(url?: string): string | undefined {
    if (!url) return undefined;
    try {
      const parsed = new URL(url, 'http://localhost');
      return (
        parsed.searchParams.get('assistantKey')?.trim() ||
        parsed.searchParams.get('key')?.trim() ||
        parsed.searchParams.get('slug')?.trim() ||
        undefined
      );
    } catch {
      return undefined;
    }
  }

  // Step 15: Combine streaming transcript fragments from the same speaker into one sentence
  private bufferTranscript(
    client: WebSocket,
    role: 'user' | 'assistant',
    text: string,
  ) {
    const cleaned = text.trim();
    if (!cleaned) return;

    const existing = this.transcriptBuffers.get(client);
    if (existing && existing.role === role) {
      const separator =
        existing.text.endsWith(' ') || cleaned.startsWith(' ') ? '' : ' ';
      existing.text = `${existing.text}${separator}${cleaned}`;
      return;
    }

    // Speaker changed -> flush previous speaker's turn to DB before starting the new turn
    if (existing) {
      this.flushTranscriptBuffer(client);
    }

    this.transcriptBuffers.set(client, { role, text: cleaned });
  }

  // Step 16: Persist the currently buffered transcript turn into the `messages` table
  private flushTranscriptBuffer(client: WebSocket) {
    const buffered = this.transcriptBuffers.get(client);
    if (!buffered) return;
    this.transcriptBuffers.delete(client);

    const conversationId = this.conversationIds.get(client);
    if (!conversationId || !buffered.text.trim()) return;

    const dbRole = buffered.role === 'user' ? 'USER' : 'ASSISTANT';
    void this.conversationsService
      .addMessage(conversationId, dbRole, buffered.text)
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Failed to persist voice transcript: ${msg}`);
      });
  }

  // Step 17: Mark the voice conversation ENDED and extract visitor topic/summary in the background
  private async finalizeConversation(conversationId: string) {
    try {
      await this.conversationsService.markEnded(conversationId);
      await this.insightsService.extractAndSave(conversationId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Failed to finalize conversation ${conversationId}: ${msg}`,
      );
    }
  }

  // Step 12: Send a structured error message to the client and close the WebSocket
  private sendErrorAndClose(
    client: WebSocket,
    code: VoiceErrorCode,
    message: string,
  ) {
    // Step 12.1: Send error JSON payload to client
    this.sendJson(client, { type: 'error', code, message });
    // Step 12.2: Close the WebSocket with code 1011 if still open
    if (client.readyState === WebSocket.OPEN) {
      client.close(1011, code);
    }
  }

  // Step 13: Safely serialize and send a JSON message to an open WebSocket client
  private sendJson(client: WebSocket, payload: ServerWsMessage) {
    // Step 13.1: Only send if the client socket is currently open
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
    }
  }
}
