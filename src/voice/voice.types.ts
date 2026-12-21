import type { ClientMeetingPayload } from '../meetings/meetings.service.js';

/**
 * Incoming JSON message format sent by the frontend over `/ws/voice`.
 */
export interface ClientWsMessage {
  type: 'audio' | 'text' | 'end';
  data?: string;
  text?: string;
}

/**
 * Provider-agnostic error codes sent to the frontend alongside a friendly `message`.
 */
export type VoiceErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'MODEL_NOT_FOUND'
  | 'IDLE_TIMEOUT'
  | 'MAX_DURATION_REACHED'
  | 'AI_CONNECTION_FAILED'
  | 'AI_SESSION_ERROR'
  | 'AI_SESSION_CLOSED'
  | 'INVALID_CLIENT_MESSAGE'
  | 'AUDIO_FORWARD_FAILED';

export interface MappedVoiceError {
  code: VoiceErrorCode;
  message: string;
}

/**
 * Outgoing JSON message union sent from NestJS to the frontend over `/ws/voice`.
 */
export type ServerWsMessage =
  | { type: 'ready'; conversationId?: string }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'transcript'; role: 'user' | 'assistant'; text: string }
  | { type: 'interrupted' }
  | { type: 'turn_complete' }
  | {
      type: 'ui_action';
      action: 'SHOW_BOOKING_FORM';
      prefill?: { topic?: string; name?: string; email?: string };
    }
  | { type: 'meeting_booked'; meeting: ClientMeetingPayload }
  | { type: 'call_ended'; reason?: string }
  | { type: 'error'; code: VoiceErrorCode; message: string };
