import type { VoiceErrorCode } from '../voice.types.js';

export const VOICE_PROVIDER = Symbol('VOICE_PROVIDER');

export interface VoiceSessionOptions {
  /** Optional voice override (e.g. 'Aoede', 'Puck', 'Zephyr') */
  voice?: string;
  /** Optional tenant-compiled system prompt from PostgreSQL */
  systemInstruction?: string;
  /** Recent chat/voice transcript loaded from DB so voice remembers prior messages */
  priorContext?: string;
}

/**
 * Normalized callbacks emitted by any real-time voice AI provider
 * (Gemini Live, OpenAI Realtime, custom STT→LLM→TTS pipeline, etc.).
 */
export interface VoiceSessionCallbacks {
  onReady: () => void;
  onAudio: (base64Pcm: string, mimeType: string) => void;
  onTranscript: (role: 'user' | 'assistant', text: string) => void;
  onInterrupted: () => void;
  onTurnComplete: () => void;
  onUiAction?: (
    action: 'SHOW_BOOKING_FORM',
    prefill?: { topic?: string; name?: string; email?: string },
  ) => void;
  onCallEnded: (reason?: string) => void;
  onScheduleMeeting?: (
    args: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
  onError: (code: VoiceErrorCode, message: string) => void;
  onClose: (code: number, reason: string) => void;
}

/**
 * Provider-agnostic handle for an active live voice session.
 */
export interface VoiceSession {
  sendAudio(base64Pcm16k: string): void;
  sendText(text: string): void;
  close(): void;
}

/**
 * Contract that every real-time voice AI provider must implement.
 */
export interface VoiceProvider {
  readonly name: string;
  readonly model: string;
  isConfigured(): boolean;
  connectSession(
    callbacks: VoiceSessionCallbacks,
    options?: VoiceSessionOptions,
  ): Promise<VoiceSession>;
}
