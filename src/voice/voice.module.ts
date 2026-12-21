import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { MeetingsModule } from '../meetings/meetings.module.js';
import { GeminiVoiceProvider } from './providers/gemini-voice.provider.js';
import {
  VOICE_PROVIDER,
  type VoiceProvider,
} from './providers/voice-provider.interface.js';
import { VoiceGateway } from './voice.gateway.js';

@Module({
  imports: [ConversationsModule, MeetingsModule],
  providers: [
    GeminiVoiceProvider,
    {
      provide: VOICE_PROVIDER,
      inject: [ConfigService, GeminiVoiceProvider],
      useFactory: (
        configService: ConfigService,
        geminiProvider: GeminiVoiceProvider,
      ): VoiceProvider => {
        const selected = (
          configService.get<string>('AI_VOICE_PROVIDER') || 'gemini'
        )
          .trim()
          .toLowerCase();

        switch (selected) {
          case 'gemini':
            return geminiProvider;
          default:
            throw new Error(
              `Unsupported AI_VOICE_PROVIDER "${selected}". Supported providers: gemini.`,
            );
        }
      },
    },
    VoiceGateway,
  ],
})
export class VoiceModule {}
