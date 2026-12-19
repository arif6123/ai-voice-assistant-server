# AI Voice Assistant Server (NestJS + Gemini Live)

Real-time **Speech-to-Speech AI Voice Receptionist** backend built with **NestJS**, **TypeScript**, raw **WebSockets (`ws`)**, and the **Google Gemini Live API (`@google/genai`)**.

Frontend companion repository: [ai-voice-assistant-client](https://github.com/arif6123/ai-voice-assistant-client)

## Features
- **Real-time Bidirectional PCM Audio:** Streams `16 kHz` Int16 PCM mono audio in and `24 kHz` Int16 PCM mono audio out over `/ws/voice`.
- **Low-Latency Voice Tuning:** `thinkingBudget: 0`, tuned **VAD (Voice Activity Detection)** (`START_SENSITIVITY_LOW`, `END_SENSITIVITY_HIGH`, `silenceDurationMs: 400`), and `gemini-3.1-flash-live-preview` on `v1beta`.
- **Barge-In, Live Transcripts & Voice Hangup:** Native mid-sentence interruption (`interrupted`), real-time input/output transcription, and AI-initiated graceful call ending (`end_call` → `call_ended`).
- **Provider-Agnostic Adapter Layer:** `VoiceGateway` depends only on `VoiceProvider` (`AI_VOICE_PROVIDER=gemini`), keeping `@google/genai` SDK logic isolated inside `GeminiVoiceProvider`.
- **Billing & Lifecycle Guards:** Configurable `60s` idle auto-disconnect (`IDLE_TIMEOUT`), `10m` max call duration cap (`MAX_DURATION_REACHED`), and `OnModuleDestroy` graceful shutdown cleanup.
- **Config-Driven Knowledge:** Load your own company profile from an external Markdown file (`config/*.knowledge.md` is git-ignored) with an included open-source template (`config/company-knowledge.example.md`).

## Quick Start

```bash
npm install
cp .env.example .env
# Edit .env and add your GEMINI_API_KEY from https://aistudio.google.com/api-keys
npm run start:dev
```

Server starts on `http://localhost:4000` (WebSocket: `ws://localhost:4000/ws/voice`).

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | HTTP & WebSocket server port |
| `CLIENT_ORIGIN` | `http://localhost:3000` | Comma-separated allowed CORS origins |
| `AI_VOICE_PROVIDER` | `gemini` | Active real-time voice provider adapter |
| `GEMINI_API_KEY` | *(required)* | Google AI Studio API key |
| `GEMINI_LIVE_MODEL` | `gemini-3.1-flash-live-preview` | Gemini Live native audio model (`v1beta`) |
| `GEMINI_VOICE_NAME` | `Aoede` | Prebuilt neural voice (`Aoede`, `Zephyr`, `Kore`, `Puck`, `Charon`, `Fenrir`, `Leda`, `Orus`) |
| `COMPANY_NAME` | `our company` | Company name used in the first-turn greeting |
| `COMPANY_KNOWLEDGE_PATH` | `config/company-knowledge.example.md` | Path to company knowledge Markdown file |
| `VOICE_IDLE_TIMEOUT_MS` | `60000` | Idle auto-disconnect timeout in milliseconds |
| `VOICE_MAX_DURATION_MS` | `600000` | Hard maximum call duration in milliseconds |

## API Reference

### HTTP
- `GET /` — Root status check (`"Hello World!"`)
- `GET /health` — JSON health status (`status`, `service`, `uptimeSeconds`, `timestamp`)

### WebSocket (`WS /ws/voice`)
- **Client → Server:**
  - `{ "type": "audio", "data": "<base64 16 kHz Int16 PCM>" }`
  - `{ "type": "text", "text": "..." }`
  - `{ "type": "end" }`
- **Server → Client:**
  - `{ "type": "ready" }`
  - `{ "type": "audio", "data": "<base64 24 kHz Int16 PCM>", "mimeType": "audio/pcm;rate=24000" }`
  - `{ "type": "transcript", "role": "user" | "assistant", "text": "..." }`
  - `{ "type": "interrupted" }`
  - `{ "type": "turn_complete" }`
  - `{ "type": "call_ended", "reason": "caller_goodbye" }`
  - `{ "type": "error", "code": "<VoiceErrorCode>", "message": "..." }`

## Documentation
- [Implemented Features](./docs/feature.md)
- [Prebuilt Neural Voices](./docs/voices.md)
- [Billing & Idle Cost Protection](./docs/cost-protection.md)
- [Latency Optimization (10–15s → ~1s)](./docs/problem-solution/latency-optimization.md)

## Docker

```bash
docker compose up -d --build
```

## Scripts

```bash
npm run lint       # oxlint --type-aware
npm test           # vitest unit tests
npm run build      # nest build
npm run start:prod # node dist/main.js
```

## License
MIT
