import { Module } from '@nestjs/common';
import { VoiceGateway } from './voice.gateway.js';

@Module({
  providers: [VoiceGateway],
})
export class VoiceModule {}
