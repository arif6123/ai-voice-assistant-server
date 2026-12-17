# AI Voice Receptionist — From v1 MVP to Production Scale

> **Purpose:** Engineering roadmap, architecture decision log, and scaling tracker for **Velotexa IT Solution** & the open-source AI Voice Receptionist (`ai-voice-assistant-client` + `ai-voice-assistant-server`).

---

## Architecture Evolution Overview

| Stage | Target Load | Voice Architecture | Storage & Features | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Stage 1 — v1 Live MVP** | 1–30 concurrent callers | Browser ↔ NestJS WS Relay ↔ Gemini Live | External `.md` knowledge, Live Voice, Light/Dark UI, Docker + Caddy + Vercel | **Done** |
| **Stage 2 — Product Complete** | 30–100 concurrent callers | NestJS WS Relay + Gemini Function Calling | AI Meeting Scheduling, Text Chat API, PostgreSQL/Prisma, Email/Calendar invites | **Next** |
| **Stage 3 — High Scale** | 100–1,000+ concurrent callers | **Direct Browser ↔ Gemini (Ephemeral Tokens)** | Rate limiting, origin guards, latency/error telemetry, transcript analytics | **Planned** |
| **Stage 4 — Enterprise / SaaS** | 1,000+ / Multi-tenant | **WebRTC (LiveKit) + Phone SIP (Twilio)** | RAG over large docs, multi-company admin dashboard, billing & quotas | **Future** |

---

## Stage 1 — v1 Live MVP (Completed)

### Architecture
```mermaid
flowchart LR
  U["Browser Mic / Speaker (Next.js on Vercel)"] <-->|"WSS 16kHz in / 24kHz out"| C["Caddy Reverse Proxy (Auto SSL)"]
  C <-->|"HTTP / WS :4000"| N["NestJS VoiceGateway (Docker on Hostinger KVM 2)"]
  N <-->|"Gemini Live API v1beta"| G["Gemini 3.1 Flash Live"]
```

### Completed Milestones & Optimizations
- [x] **Real-Time Speech-to-Speech:** Bidirectional 16kHz PCM mic capture (`AudioWorklet`) → 24kHz native voice playback (`PcmAudioPlayer`) with instant barge-in interruption.
- [x] **Latency Optimization (10–15s → ~1s):**
  - Switched model to `gemini-3.1-flash-live-preview` on `v1beta`.
  - Disabled internal thinking (`thinkingBudget: 0`) for instant conversational audio.
  - Tuned VAD (`START_SENSITIVITY_LOW`, `END_SENSITIVITY_HIGH`, `silenceDurationMs: 400`).
  - Lowered mic chunk buffer from `100ms` to `40ms` (`640` samples) + added RMS noise gate with `240ms` hangover.
- [x] **Frontend Performance & UX:**
  - GPU-driven Framer Motion `MotionValue` for live mic volume (eliminated 25 React re-renders/sec).
  - Isolated `CallTimer` component (eliminated 1s tree re-renders) + `next/dynamic` lazy-loaded drawer & toast.
  - Full Light (White) Mode + Dark Mode with `localStorage` persistence and zero flash.
- [x] **Backend Hardening:**
  - Modularized `VoiceModule` (`GeminiLiveService` reuses a single `GoogleGenAI` client across callers, `voice-error.mapper.ts` with unit tests, `VoiceGateway` with `OnModuleDestroy` cleanup).
  - Config-driven branding (`NEXT_PUBLIC_BRAND_NAME`) and private markdown knowledge (`config/velotexa.knowledge.md`, git-ignored) + open-source example template.
  - Deployed isolated Docker container behind `velotexa-caddy` (automatic Let's Encrypt SSL) + Vercel production frontend + public MIT GitHub repos.
- [x] **Billing & Idle Cost Protection (`docs/cost-protection.md`):** Solved silent-call billing waste with 3 guards — client-side silence gating (0 PCM bytes sent after 600ms post-speech tail), 60s server-side idle auto-disconnect (`IDLE_TIMEOUT`), and a 10-minute max call duration cap (`MAX_DURATION_REACHED`).

---

## Stage 2 — Product Complete (Next)

**Goal:** Turn the live voice receptionist into a complete lead-capture & meeting-booking product.

- [ ] **AI Meeting Scheduling Tool (`schedule_meeting`):** Register Gemini Live function declaration so the assistant collects name, email, date, time, and project topic mid-call and triggers booking confirmation toast (`MeetingToast`) + populates `MeetingsList`.
- [ ] **Persistent Database:** Move from JSON/in-memory to **PostgreSQL + Prisma** (`meetings`, `transcripts`, `leads` tables).
- [ ] **Text Chat Fallback (`POST /api/chat`):** Allow `"Type instead"` visitors to chat via standard Gemini API without opening a microphone or WebSocket.
- [ ] **Automated Notifications:** Send booking confirmation emails to the team/client (Resend or Nodemailer) and optionally generate Google Calendar / Meet links automatically.
- [ ] **Branded Frontend Domain:** Point `voice-demo.velotexa.com` (or `voice.velotexa.com`) to Vercel and move backend to `voice-api.velotexa.com`.
- [ ] **Open-Source Polish:** Complete `README.md` guides in both repos with setup instructions, `.env.example` tables, and live demo screenshots.

---

## Stage 3 — High Scale (100–1,000+ Concurrent Callers)

**Bottleneck solved:** In Stage 1–2, NestJS relays every audio byte (`Browser ↔ VPS ↔ Google`). At 50–100+ simultaneous callers, VPS bandwidth and memory become the bottleneck.

### Target Architecture (Ephemeral Tokens)
```mermaid
sequenceDiagram
  participant B as Browser (Next.js)
  participant N as NestJS API
  participant G as Google Gemini Live
  B->>N: POST /api/voice/token
  N->>G: authTokens.create (uses: 1, locked prompt & model)
  G-->>N: auth_tokens/... (short-lived)
  N-->>B: { token }
  B<-->G: Direct WSS Audio Stream (zero VPS relay load)
  B->>N: POST /api/meetings (only when AI triggers tool call)
```

- [ ] **Ephemeral Token Endpoint (`POST /api/voice/token`):** Issue single-use (`uses: 1`), short-lived tokens (`expireTime: +30m`) with server-locked `liveConnectConstraints` (model, voice, system prompt) on `v1alpha`.
- [ ] **Abuse & Cost Protection:** Per-IP rate limiting (`@nestjs/throttler`), max call duration caps, strict CORS/Origin validation, and optional Cloudflare Turnstile / BotID before minting tokens.
- [ ] **Observability & Metrics:** Track active calls, time-to-first-audio-byte (TTFAB), disconnect reasons, error codes, and daily Gemini token spend alerts.
- [ ] **Binary WebSocket Frames (if keeping relay for any route):** Replace Base64 JSON with raw `ArrayBuffer` frames to cut ~33% bandwidth overhead.

---

## Stage 4 — Enterprise & Multi-Tenant SaaS (Future)

**Goal:** Support unreliable mobile networks, real phone numbers, large company knowledge bases, and multiple client companies from one platform.

- [ ] **WebRTC Transport (LiveKit Agents):** Move from TCP WebSockets to UDP WebRTC for jitter/packet-loss resilience on 4G/mobile networks and built-in noise cancellation.
- [ ] **Phone Call Integration (SIP / Twilio):** Connect a real business phone number so callers can dial in directly without opening a browser.
- [ ] **RAG Knowledge Engine:** Index PDFs, websites, and Notion/Docs pages in `pgvector` so the assistant can answer from hundreds of pages without bloating the system prompt.
- [ ] **Multi-Tenant Admin Dashboard:** Auth + per-company workspaces where clients upload their own knowledge docs, choose a voice, customize branding, and view their booked meetings & call analytics.

---

## Key Decision Log (For Presentations)

| Decision | Why We Chose It |
| :--- | :--- |
| **Native Speech-to-Speech (Gemini Live)** over STT→LLM→TTS | Sub-second natural phone-call feel, automatic barge-in interruptions, native multilingual (Bangla + English) support. |
| **Vercel (Frontend) + Hostinger KVM 2 Docker (Backend)** | Vercel serverless doesn't support persistent WebSockets; Hostinger KVM 2 + Caddy gives native `wss://` SSL with zero downtime to `velotexa.com`. |
| **Isolated Subdomain + Container** | Zero risk to main production site (`velotexa.com`) and clean 1-command removal/redeploy. |
| **External `.md` Knowledge + `.gitignore`** | Keeps Velotexa's private business details out of the public MIT repo while letting open-source users customize their company in 1 minute. |
| **MotionValue + Dynamic Imports on Frontend** | Prevents 25 re-renders/sec from mic audio and keeps initial page load fast and smooth. |
