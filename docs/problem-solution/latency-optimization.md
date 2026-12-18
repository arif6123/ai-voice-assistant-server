# Problem & Solution — Voice Response Latency (10–15s → ~1s)

## Problem
During real-time voice calls, the **AI (Artificial Intelligence)** assistant took **10–15 seconds** to start speaking after the caller finished a sentence, making the conversation feel broken instead of phone-call-like.

## Root Causes Identified
1. **Hidden Model Thinking:** The model spent several seconds generating internal reasoning tokens before outputting the first audio chunk.
2. **Slower Preview Model:** `gemini-2.5-flash-native-audio-preview-12-2025` had higher response latency than newer Live Flash models.
3. **Background Mic Hiss Blocking VAD (Voice Activity Detection):** Constant quiet room/headphone hiss kept `START_SENSITIVITY_HIGH` active, so Gemini never saw a clean silence window and waited for its internal timeout (~10–15s).
4. **Large Audio Buffering Chunks:** Sending `100 ms` (milliseconds) chunks added unnecessary client-side buffering delay.

---

## How We Solved It (5 Changes)

### 1. Disabled Internal Thinking (`thinkingBudget: 0`)
- Set `thinkingConfig: { thinkingBudget: 0 }` in `GeminiLiveService.connectSession()`.
- **Effect:** Skips hidden reasoning tokens so the model streams the first audio byte immediately.
- **Note:** With thinking disabled, the model follows prompts literally, so multilingual rules (e.g., Bangla + English matching) must be stated explicitly in `systemInstruction`.

### 2. Switched to a Faster Live Model
- Updated `GEMINI_LIVE_MODEL` from `gemini-2.5-flash-native-audio-preview-12-2025` to **`gemini-3.1-flash-live-preview`** on **API (Application Programming Interface)** version `v1beta`.
- **Effect:** Faster **TTFAB (Time-to-First-Audio-Byte)** and stronger multilingual voice accuracy.

### 3. Tuned Server-Side VAD (Voice Activity Detection)
- Configured `realtimeInputConfig.automaticActivityDetection`:
  - `startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW` — ignores quiet background hiss.
  - `endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH` — commits end-of-speech quickly.
  - `prefixPaddingMs: 120` — preserves the first syllable before speech triggers.
  - `silenceDurationMs: 400` — commits the caller's turn after `400 ms` of clean silence.

### 4. Added Client-Side RMS (Root Mean Square) Noise Gate
- Inside `public/pcm-processor.js` (`AudioWorkletProcessor`):
  - Computes **RMS** volume per chunk against `noiseFloorRms = 0.012`.
  - Keeps a `240 ms` hangover (`6` chunks) so soft consonant word endings are not clipped.
  - Sends `600 ms` (`15` chunks) of clean digital silence (`0`) right after speech ends so server VAD commits immediately, then sends `pcm: null` while idle (also preventing silent billing waste).

### 5. Reduced Audio Chunk Size (`100 ms` → `40 ms`)
- Lowered `chunkSamples` from `1600` to **`640`** samples at `16 kHz` (kilohertz) **PCM (Pulse-Code Modulation — raw uncompressed audio)**.
- **Effect:** Streams microphone audio 2.5x more frequently with less buffering delay.

---

## Result
- **Before:** `10–15 seconds` per reply.
- **After:** `~1 second` natural phone-call response time, with clean barge-in interruptions and zero silent PCM billing waste.
- **Next Scale Step (Future):** Switching from backend **WebSocket** relay to **Gemini Ephemeral Tokens** (`v1alpha`) will remove the server relay hop completely for even lower latency at 100+ concurrent callers.
