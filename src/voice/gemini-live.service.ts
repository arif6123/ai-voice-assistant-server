import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  type LiveCallbacks,
  type Session,
} from '@google/genai';
import { buildVoiceSystemInstruction } from '../knowledge/company-knowledge.js';

const DEFAULT_LIVE_MODEL = 'gemini-3.1-flash-live-preview';
const DEFAULT_VOICE_NAME = 'Aoede';

/**
 * Manages the shared GoogleGenAI SDK client and creates configured
 * Gemini Live bidirectional audio sessions for incoming callers.
 */
@Injectable()
export class GeminiLiveService {
  private readonly logger = new Logger(GeminiLiveService.name);
  private readonly ai: GoogleGenAI | null;
  readonly model: string;
  readonly voiceName: string;

  constructor(configService: ConfigService) {
    const apiKey = configService.get<string>('GEMINI_API_KEY')?.trim();
    this.model =
      configService.get<string>('GEMINI_LIVE_MODEL')?.trim() ||
      DEFAULT_LIVE_MODEL;
    this.voiceName =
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

  async connectSession(callbacks: LiveCallbacks): Promise<Session> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY is missing on the server.');
    }

    return this.ai.live.connect({
      model: this.model,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: this.voiceName },
          },
        },
        systemInstruction: buildVoiceSystemInstruction(),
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
      callbacks,
    });
  }
}
