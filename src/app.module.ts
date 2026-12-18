import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { VoiceModule } from './voice/voice.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), VoiceModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
