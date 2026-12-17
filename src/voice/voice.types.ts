/**
 * Incoming JSON message format sent by the Next.js frontend over `/ws/voice`.
 */
export interface ClientWsMessage {
  type: 'audio' | 'text' | 'end';
  data?: string;
  text?: string;
}

/**
 * Machine-readable error codes sent to the frontend alongside a friendly `message`.
 */
export type VoiceErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'MODEL_NOT_FOUND'
  | 'IDLE_TIMEOUT'
  | 'MAX_DURATION_REACHED'
  | 'GEMINI_CONNECTION_FAILED'
  | 'GEMINI_SESSION_ERROR'
  | 'GEMINI_SESSION_CLOSED'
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
  | { type: 'ready' }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'transcript'; role: 'user' | 'assistant'; text: string }
  | { type: 'interrupted' }
  | { type: 'turn_complete' }
  | { type: 'error'; code: VoiceErrorCode; message: string };
