import { Module } from '@nestjs/common';
import { GeminiLiveService } from './gemini-live.service.js';
import { VoiceGateway } from './voice.gateway.js';

@Module({
  providers: [GeminiLiveService, VoiceGateway],
})
export class VoiceModule {}
