# Voice Billing & Idle Cost Protection

## Why Silent Callers Increase Billing
Gemini Live streams **raw PCM audio** (16,000 samples/sec at 16kHz mono) continuously over WebSockets. If a visitor clicks **Start Conversation** and stays silent—or leaves the tab open—continuous audio streaming burns API quota unnecessarily.

We solved this with **3 lightweight protections** across the frontend and backend:

---

## 1. Client-Side Silence Gating (Zero Silent PCM Streamed)
* **Files:** `ai-voice-assistant-client/public/pcm-processor.js`, `src/lib/mic-stream.ts`
* **How it works:**
  1. While speaking (`rms >= 0.012`), 16kHz PCM chunks stream every `40ms`.
  2. When speech stops, the worklet sends `600ms` (`15 × 40ms`) of clean digital silence so Gemini's `400ms` VAD commits the end of the sentence cleanly.
  3. After `600ms`, the worklet sends `pcm: null` and **stops streaming audio packets completely** until the caller speaks again.
* **Impact:** `0` audio bytes sent during quiet pauses or silent starts.

---

## 2. Server-Side Idle Auto-Disconnect (`60s` Default)
* **Files:** `ai-voice-assistant-server/src/voice/voice.gateway.ts`, `src/voice/voice.types.ts`
* **Env Var:** `VOICE_IDLE_TIMEOUT_MS=60000`
* **How it works:**
  * Starts a per-client idle countdown when the session opens.
  * Resets whenever the caller sends speech (`audio` or `text`) and **pauses while Gemini is actively speaking** (restarts on `turnComplete`), so long AI answers are never interrupted.
  * If no caller activity occurs for `60s`, NestJS closes the Gemini session and sends `{ type: 'error', code: 'IDLE_TIMEOUT', message: 'Call ended due to inactivity...' }`.

---

## 3. Server-Side Max Call Duration Cap (`10m` Default)
* **Files:** `ai-voice-assistant-server/src/voice/voice.gateway.ts`, `src/voice/voice.types.ts`
* **Env Var:** `VOICE_MAX_DURATION_MS=600000`
* **How it works:**
  * Enforces a hard maximum duration per voice session even if room noise (e.g. TV/radio) keeps triggering the microphone.
  * At the cap, NestJS closes the Gemini session and sends `{ type: 'error', code: 'MAX_DURATION_REACHED', message: 'Maximum call duration reached...' }`.
  * Both timers are always cleared in `closeSession()` and `onModuleDestroy()` to prevent memory leaks.

---

## Configuration Summary (`.env`)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `VOICE_IDLE_TIMEOUT_MS` | `60000` (60s) | Auto-disconnects silent/abandoned calls |
| `VOICE_MAX_DURATION_MS` | `600000` (10m) | Hard ceiling per call session |
