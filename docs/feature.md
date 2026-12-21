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
   - Real-time word-by-word captions, full conversation transcript drawer with animated brand logo loading indicator, and one-click topic suggestion chips.

8. **Call Controls, Keyboard Shortcut & Light/Dark Theme**
   - Live call timer, mute/unmute, end call, `Space` shortcut, GPU-driven `MotionValue` mic orb visualizer, and Light/Dark theme switcher with zero-flash persistence.

9. **Configurable Prebuilt Neural Voices**
   - Switch between 8 Gemini Live voices (`Aoede`, `Kore`, `Zephyr`, `Leda`, `Puck`, `Charon`, `Fenrir`, `Orus`) via `GEMINI_VOICE_NAME`. See [voices.md](./voices.md).

10. **Graceful Error Mapping & Recovery**
    - Structured `VoiceErrorCode` mapping for missing/invalid API keys, quota limits, model errors, timeouts, and dropped sockets with inline `"Try again"` recovery.

11. **Hybrid Text Chat & Seamless Voice ↔ Chat Switching**
    - Dedicated REST text chatbot (`POST /api/chat`, `POST /api/chat/end`) sharing the same company knowledge base and `conversationId` as Voice (`VOICE`, `CHAT`, `HYBRID`). Switching from Chat → Voice injects recent DB history (`priorContext`) so the AI continues naturally without re-greeting; typing during Voice cleanly closes the call and resumes in text chat.

12. **PostgreSQL + Prisma 7 Persistence & Background Visitor Insights**
    - Stores `conversations`, `messages`, and `meetings` in PostgreSQL via Prisma 7 (`@prisma/adapter-pg` + `pg.Pool`) with read APIs (`GET /api/conversations`, `GET /api/conversations/:id`). Background AI analysis automatically extracts `interestedTopic`, a concise `summary`, and any mentioned visitor contact details even when visitors leave anonymously.

13. **Live Cal.com v2 Meeting Scheduling & Auto-Opening Inline Booking Card**
    - Provider-agnostic `MeetingLinkProvider` (`CalcomMeetingLinkProvider`) fetches real available time slots (`GET /api/meetings/slots`) and creates real Cal.com v2 bookings with Google Meet links (`POST /api/meetings`, `GET /api/meetings`, `PATCH /api/meetings/:id`). Asking to book a meeting in either Chat or Voice automatically opens a compact inline booking card inside the drawer and updates `MeetingToast` + the `Meetings` tab.

14. **Browser Session Persistence (`localStorage`) & Conversation Reset**
    - Hydration-safe `useSyncExternalStore` persistence keeps `conversationId`, chat transcript, and booked meetings intact across page reloads until cache is cleared or the visitor clicks the one-click reset button in the drawer.

15. **Interactive OpenAPI / Swagger API Documentation**
    - Full Swagger UI at `/api/docs` (and OpenAPI JSON at `/api/docs-json`) with typed DTOs, descriptions, and example inputs/outputs across all REST endpoints.
