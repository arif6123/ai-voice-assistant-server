# Real-Time AI Voice Call — Backend Plan (NestJS)

## Audio Flow
```text
Browser Mic (16kHz PCM)
   ── WebSocket (/ws/voice) ──▶ NestJS VoiceGateway
   ── Gemini Live API ──▶ Gemini Native Audio Model
   ── Gemini Live API ──▶ NestJS VoiceGateway
   ── WebSocket (/ws/voice) ──▶ Browser Speaker (24kHz PCM)
```

---

## Step-by-Step Plan

### Step 1 — Server Setup (`src/app.module.ts`, `src/main.ts`)
- [x] Import `ConfigModule.forRoot({ isGlobal: true })` in `AppModule` so `.env` (`PORT=4000`, `GEMINI_API_KEY`, `CLIENT_ORIGIN`) loads automatically.
- [x] Enable CORS for `http://localhost:3000` in `main.ts`.
- [x] Register `app.useWebSocketAdapter(new WsAdapter(app))` to enable raw WebSockets.
- [x] Verify `npm run start:dev` runs cleanly on `http://localhost:4000`.

### Step 2 — Create `VoiceModule` & `VoiceGateway` (`src/voice/`)
- [x] Create `src/voice/voice.gateway.ts` with `@WebSocketGateway({ path: '/ws/voice' })`.
- [x] Implement `OnGatewayConnection` and `OnGatewayDisconnect`.
- [x] Track active sessions in `Map<WebSocket, Session>`.
- [x] Create `src/voice/voice.module.ts` and register it in `AppModule`.

### Step 3 — Connect Each Caller to Gemini Live (`ai.live.connect`)
- [x] Read `GEMINI_API_KEY` from `ConfigService` inside `handleConnection`.
- [x] Initialize `new GoogleGenAI({ apiKey })` and call `ai.live.connect(...)`:
  - `model`: `gemini-2.5-flash-native-audio-preview-12-2025`
  - `responseModalities`: `[Modality.AUDIO]`
  - `speechConfig`: prebuilt voice (`Aoede`)
  - `systemInstruction`: concise IT receptionist voice prompt
  - `inputAudioTranscription: {}` & `outputAudioTranscription: {}`
- [x] Send `{ type: "ready" }` to the browser once connected.
- [x] Cleanly close the Gemini session inside `handleDisconnect`.

### Step 4 — Bidirectional Audio Streaming & Barge-In Interruption
- [x] **Client → Gemini:** On `{ type: "audio", data }`, forward 16kHz PCM via `session.sendRealtimeInput({ audio: { data, mimeType: "audio/pcm;rate=16000" } })`.
- [x] **Gemini → Client:** Inside `callbacks.onmessage`, forward:
  - Audio chunks (`part.inlineData.data`) → `{ type: "audio", data }`
  - Live transcripts (`inputTranscription` / `outputTranscription`) → `{ type: "transcript", role, text }`
  - Interruptions (`serverContent.interrupted`) → `{ type: "interrupted" }`
  - Turn completion (`serverContent.turnComplete`) → `{ type: "turn_complete" }`
