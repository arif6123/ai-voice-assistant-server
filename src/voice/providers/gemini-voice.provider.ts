import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import { buildVoiceSystemInstruction } from '../../knowledge/company-knowledge.js';
import { mapVoiceProviderError } from '../voice-error.mapper.js';
import type {
  VoiceProvider,
  VoiceSession,
  VoiceSessionCallbacks,
  VoiceSessionOptions,
} from './voice-provider.interface.js';

const END_CALL_FALLBACK_MS = 4000;

const END_CALL_TOOL: FunctionDeclaration = {
  name: 'end_call',
  description:
    'End the voice call when the caller explicitly says goodbye, asks to cancel/hang up the call, or indicates the conversation is finished.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description: 'Short reason for ending the call (e.g., caller_goodbye).',
      },
    },
  },
};

const OPEN_BOOKING_FORM_TOOL: FunctionDeclaration = {
  name: 'open_booking_form',
  description:
    'Open the inline meeting booking form on the caller screen when they want to schedule a discovery call or meeting.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      topic: {
        type: Type.STRING,
        description: 'Short project topic mentioned by the caller.',
      },
    },
  },
};
const DEFAULT_LIVE_MODEL = 'gemini-3.1-flash-live-preview';
const DEFAULT_VOICE_NAME = 'Aoede';

/**
 * Google Gemini Live adapter implementing `VoiceProvider`.
 * All `@google/genai` SDK details stay isolated inside this file.
 */
@Injectable()
export class GeminiVoiceProvider implements VoiceProvider {
  private readonly logger = new Logger(GeminiVoiceProvider.name);
  private readonly ai: GoogleGenAI | null;
  readonly name = 'gemini';
  readonly model: string;
  private readonly defaultVoiceName: string;

  constructor(configService: ConfigService) {
    const apiKey = configService.get<string>('GEMINI_API_KEY')?.trim();
    this.model =
      configService.get<string>('GEMINI_LIVE_MODEL')?.trim() ||
      DEFAULT_LIVE_MODEL;
    this.defaultVoiceName =
      configService.get<string>('GEMINI_VOICE_NAME')?.trim() ||
      DEFAULT_VOICE_NAME;

    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      this.logger.warn(
        'GEMINI_API_KEY is not configured; live voice connections will be rejected.',
      );
      this.ai = null;
    } else {
      // Reuse a single SDK client across all concurrent callers (v1beta required for Live WS)
      this.ai = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });
    }
  }

  isConfigured(): boolean {
    return this.ai !== null;
  }

  async connectSession(
    callbacks: VoiceSessionCallbacks,
    options?: VoiceSessionOptions,
  ): Promise<VoiceSession> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY is missing on the server.');
    }

    const voiceName = options?.voice?.trim() || this.defaultVoiceName;
    let readyEmitted = false;
    const emitReadyOnce = () => {
      if (readyEmitted) return;
      readyEmitted = true;
      callbacks.onReady();
    };

    let pendingEndReason: string | null = null;
    let endEmitted = false;
    let endFallbackTimer: NodeJS.Timeout | null = null;
    let rawSessionRef: Session | null = null;

    const clearEndTimer = () => {
      if (endFallbackTimer) {
        clearTimeout(endFallbackTimer);
        endFallbackTimer = null;
      }
    };

    const finishCallOnce = (reason?: string) => {
      if (endEmitted) return;
      endEmitted = true;
      clearEndTimer();
      callbacks.onCallEnded(reason || pendingEndReason || 'caller_goodbye');
    };

    const baseInstruction = options?.systemInstruction?.trim()
      ? options.priorContext?.trim()
        ? `${options.systemInstruction.trim()}\n\n## Recent Conversation Context\n${options.priorContext.trim()}`
        : options.systemInstruction.trim()
      : buildVoiceSystemInstruction(options?.priorContext);

    const rawSession = await this.ai.live.connect({
      model: this.model,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        systemInstruction: baseInstruction,
        tools: [
          {
            functionDeclarations: [END_CALL_TOOL, OPEN_BOOKING_FORM_TOOL],
          },
        ],
        thinkingConfig: { thinkingBudget: 0 },
        realtimeInputConfig: {
          automaticActivityDetection: {
            startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
            endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
            prefixPaddingMs: 120,
            silenceDurationMs: 400,
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          this.logger.log(
            `Gemini Live session opened (model=${this.model}, voice=${voiceName})`,
          );
        },
        onmessage: (message: LiveServerMessage) => {
          if (message.setupComplete) emitReadyOnce();

          // Handle tool invocations from Gemini (end_call & schedule_meeting)
          const calls = message.toolCall?.functionCalls;
          if (calls && calls.length > 0 && rawSessionRef) {
            const activeRawSession = rawSessionRef;
            void (async () => {
              const responses = await Promise.all(
                calls.map(async (call) => {
                  if (call.name === 'end_call') {
                    const args = (call.args ?? {}) as { reason?: string };
                    pendingEndReason = args.reason || 'caller_goodbye';
                    clearEndTimer();
                    endFallbackTimer = setTimeout(
                      () => finishCallOnce(pendingEndReason ?? undefined),
                      END_CALL_FALLBACK_MS,
                    );
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        instruction:
                          'Say a brief 1-sentence polite goodbye now, then stop.',
                      },
                    };
                  }

                  if (call.name === 'open_booking_form') {
                    const args = (call.args ?? {}) as { topic?: string };
                    callbacks.onUiAction?.('SHOW_BOOKING_FORM', {
                      topic: args.topic?.trim() || undefined,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        instruction:
                          'Tell the caller briefly that the booking form is now open on screen so they can pick a date, time, and enter their name and email.',
                      },
                    };
                  }

                  if (
                    call.name === 'schedule_meeting' &&
                    callbacks.onScheduleMeeting
                  ) {
                    const result = await callbacks.onScheduleMeeting(
                      (call.args ?? {}) as Record<string, unknown>,
                    );
                    return {
                      id: call.id,
                      name: call.name,
                      response: result,
                    };
                  }

                  return {
                    id: call.id,
                    name: call.name,
                    response: {
                      error: `Unknown tool: ${call.name ?? 'unnamed'}`,
                    },
                  };
                }),
              );
              activeRawSession.sendToolResponse({
                functionResponses: responses,
              });
            })();
          }

          this.dispatchServerMessage(message, callbacks);

          // Once the AI finishes speaking its goodbye, end the call cleanly
          if (message.serverContent?.turnComplete && pendingEndReason !== null) {
            finishCallOnce(pendingEndReason);
          }
        },
        onerror: (event: ErrorEvent) => {
          const mapped = mapVoiceProviderError(
            event.message || 'Unknown AI voice provider error',
          );
          callbacks.onError(mapped.code, mapped.message);
        },
        onclose: (event: CloseEvent) => {
          clearEndTimer();
          callbacks.onClose(event.code, event.reason || '');
        },
      },
    });
    rawSessionRef = rawSession;

    emitReadyOnce();

    return {
      sendAudio: (base64Pcm16k: string) => {
        rawSession.sendRealtimeInput({
          audio: { data: base64Pcm16k, mimeType: 'audio/pcm;rate=16000' },
        });
      },
      sendText: (text: string) => {
        rawSession.sendRealtimeInput({ text });
      },
      close: () => {
        clearEndTimer();
        rawSession.close();
      },
    };
  }

  private dispatchServerMessage(
    message: LiveServerMessage,
    callbacks: VoiceSessionCallbacks,
  ) {
    const serverContent = message.serverContent;
    if (!serverContent) return;

    if (serverContent.interrupted) {
      callbacks.onInterrupted();
    }

    if (serverContent.inputTranscription?.text) {
      callbacks.onTranscript('user', serverContent.inputTranscription.text);
    }

    if (serverContent.outputTranscription?.text) {
      callbacks.onTranscript(
        'assistant',
        serverContent.outputTranscription.text,
      );
    }

    const parts = serverContent.modelTurn?.parts;
    if (parts) {
      for (const part of parts) {
        if (part.inlineData?.data) {
          callbacks.onAudio(
            part.inlineData.data,
            part.inlineData.mimeType || 'audio/pcm;rate=24000',
          );
        }
      }
    }

    if (serverContent.turnComplete) {
      callbacks.onTurnComplete();
    }
  }
}
