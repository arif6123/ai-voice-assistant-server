import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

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

  // OpenAPI / Swagger interactive documentation at /api/docs
  const swaggerConfig = new DocumentBuilder()
    .setTitle('AI Voice & Chat Receptionist API')
    .setDescription(
      [
        'REST API documentation for the hybrid **AI Voice & Chat Receptionist** backend (NestJS + Prisma 7 + PostgreSQL + Gemini + Cal.com v2).',
        '',
        '### Real-Time Voice WebSocket (`WS /ws/voice`)',
        'Swagger covers HTTP REST endpoints. For live bidirectional PCM audio streaming (`16 kHz` in / `24 kHz` out), connect to `ws://<host>:4000/ws/voice?conversationId=<optional-id>`.',
      ].join('\n'),
    )
    .setVersion('1.0.0')
    .addTag('Health', 'Server liveness and uptime checks')
    .addTag('Chat', 'Hybrid text chatbot endpoints sharing company knowledge and DB history')
    .addTag('Conversations', 'Saved VOICE, CHAT, and HYBRID transcripts with AI-extracted visitor insights')
    .addTag('Meetings', 'Live Cal.com v2 availability slots and PostgreSQL meeting bookings')
    .build();

  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, swaggerDocument, {
    customSiteTitle: 'AI Receptionist API Docs',
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      displayRequestDuration: true,
    },
  });

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  Logger.log(
    `NestJS server running on http://0.0.0.0:${port} (WS: /ws/voice, Health: /health, Swagger: /api/docs)`,
    'Bootstrap',
  );
}
await bootstrap();
