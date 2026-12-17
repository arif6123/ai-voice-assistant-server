import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  // Enable clean SIGTERM/SIGINT shutdown hooks (closes active Gemini Live sessions in Docker)
  app.enableShutdownHooks();

  const allowedOrigins = (
    process.env.CLIENT_ORIGIN ??
    'http://localhost:3000,https://ai-voice-assistant-client-livid.vercel.app'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  app.useWebSocketAdapter(new WsAdapter(app));

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  Logger.log(
    `NestJS server running on http://0.0.0.0:${port} (WS: /ws/voice, Health: /health)`,
    'Bootstrap',
  );
}
await bootstrap();
