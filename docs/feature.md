# AI Voice Receptionist — Implemented Features

Only features currently built and working in this repository are listed here.

1. **Real-Time Bidirectional AI Voice Call**
   - Hands-free two-way speech-to-speech conversation (`16 kHz` Int16 PCM in / `24 kHz` Int16 PCM out) over raw WebSockets (`/ws/voice`) with instant mid-sentence interruption (**barge-in**).

2. **Low-Latency Voice Pipeline (~1s Response)**
   - Tuned for fast conversational pacing using `gemini-3.1-flash-live-preview` (`v1beta`), `thinkingBudget: 0`, tuned Voice Activity Detection (`START_SENSITIVITY_LOW`, `END_SENSITIVITY_HIGH`, `silenceDurationMs: 400`), `40 ms` PCM chunks, and client RMS noise gating. See [latency-optimization.md](./problem-solution/latency-optimization.md).

3. **Provider-Agnostic Voice Adapter Architecture**
   - `VoiceGateway` talks to a provider-agnostic `VoiceProvider` interface (`AI_VOICE_PROVIDER=gemini`), isolating all `@google/genai` SDK logic inside `GeminiVoiceProvider`.

4. **Config-Driven Company Knowledge & Multilingual Replies**
   - Grounded in an external Markdown file (`COMPANY_KNOWLEDGE_PATH`, cached in RAM) with a git-ignored company file and a tracked open-source template (`config/company-knowledge.example.md`). Automatically replies in the caller's language (English, Bangla, etc.).

5. **Voice-Activated Graceful Call Ending (`end_call`)**
   - Automatically ends the call on both backend and frontend when the caller says goodbye or asks to hang up/cancel, waiting for queued goodbye audio to finish before returning the UI to idle.

6. **3-Layer Billing & Idle Cost Protection**
   - Client-side silence gating (stops sending PCM after `600 ms` post-speech tail), server-side `60s` idle auto-disconnect (`IDLE_TIMEOUT`), and a `10m` hard maximum call duration cap (`MAX_DURATION_REACHED`). See [cost-protection.md](./cost-protection.md).

7. **Live Captions, Full Transcript & Quick Prompts**
   - Real-time word-by-word captions, full conversation transcript drawer, and one-click topic suggestion chips that send text turns over the active WebSocket session.

8. **Call Controls, Keyboard Shortcut & Light/Dark Theme**
   - Live call timer, mute/unmute, end call, `Space` shortcut, GPU-driven `MotionValue` mic orb visualizer, and Light/Dark theme switcher with zero-flash persistence.

9. **Configurable Prebuilt Neural Voices**
   - Switch between 8 Gemini Live voices (`Aoede`, `Kore`, `Zephyr`, `Leda`, `Puck`, `Charon`, `Fenrir`, `Orus`) via `GEMINI_VOICE_NAME`. See [voices.md](./voices.md).

10. **Graceful Error Mapping & Recovery**
    - Structured `VoiceErrorCode` mapping for missing/invalid API keys, quota limits, model errors, timeouts, and dropped sockets with inline `"Try again"` recovery.
