# AI Voice Receptionist — Step-by-Step Implementation Plan

> Strict execution rule: **complete and verify each step (lint + test + build + deploy checkpoint) before starting the next.** Do not stack unshipped features.

---

## Step 0 — Ship Current Local Work (Checkpoint)
**Why first:** Local changes (frontend/backend refactor, Light/Dark mode, config-driven knowledge, and 3 cost protections) are not on GitHub, Vercel, or Hostinger VPS yet. Ship a clean baseline before adding new features.

- [ ] **0.1 Backend GitHub push:** Commit and push `ai-voice-assistant-server` (verify `config/velotexa.knowledge.md` and `.env` are NOT tracked).
- [ ] **0.2 Frontend GitHub push:** Commit and push `ai-voice-assistant-client` (verify `.env.local` is NOT tracked).
- [ ] **0.3 Redeploy Backend (Hostinger KVM 2 VPS):** Upload updated server + private `config/velotexa.knowledge.md` + updated `.env` to `/opt/ai-voice-assistant-server`, run `docker compose up -d --build`.
- [ ] **0.4 Redeploy Frontend (Vercel):** Set `NEXT_PUBLIC_BRAND_NAME=Velotexa IT Solution` in Vercel production env and run `vercel --prod --yes`.
- [ ] **0.5 Verify live:**
  - `GET https://voice-demo.velotexa.com/health` returns `{ status: "ok" }`.
  - `https://velotexa.com` still returns `HTTP 200`.
  - Vercel UI toggles Light/Dark cleanly and live voice auto-disconnects after 60s of silence.

---

## Step 1 — Phase 1: Voice + Live UI Modals (`SHOW_SERVICES`, `SHOW_PRICING`)
**Goal:** While answering about services or pricing, Gemini Live triggers a structured `ui_action` event that opens a glass modal on screen—without spamming or breaking voice pacing.

### 1.1 Structured Company Catalog (Backend)
- [ ] Create `config/velotexa.catalog.json` *(git-ignored)* with structured services (`id`, `category`, `title`, `summary`, `highlights[]`) and engagement/pricing models (`title`, `billingType`, `bestFor`, `timeline`).
- [ ] Create `config/company-catalog.example.json` *(tracked in GitHub)* as the generic open-source template.
- [ ] Add `config/*.catalog.json` and `config/company-catalog.json` to `.gitignore` (keeping `*.example.json` tracked).
- [ ] Add `COMPANY_CATALOG_PATH` to `.env` and `.env.example`.
- [ ] Create `src/knowledge/company-catalog.ts` to load, validate, and filter catalog data cleanly (with fallback to `company-catalog.example.json`).

### 1.2 Gemini Live UI Tools (Backend)
- [ ] Create `src/voice/voice-tools.ts` with `FunctionDeclaration` schemas:
  - `show_services(category?: string)` — optional filter (`web`, `mobile`, `seo`, `marketing`, `design`, `ai`, `cloud`).
  - `show_pricing()` — returns engagement models & consultation policy.
- [ ] Pass `tools: [{ functionDeclarations: VOICE_TOOLS }]` in `GeminiLiveService.connectSession()`.
- [ ] Update `buildVoiceSystemInstruction()` with strict tool-use rules:
  - Call `show_services` once when the caller asks what services/CMS/platforms we offer.
  - Call `show_pricing` once when the caller asks about pricing, packages, or timelines.
  - Never call the same UI tool repeatedly on follow-up turns unless the caller asks to see a different category.

### 1.3 Tool Execution & Anti-Spam Guard (Backend)
- [ ] Extend `ServerWsMessage` in `src/voice/voice.types.ts` with:
  `{ type: 'ui_action'; action: 'SHOW_SERVICES' | 'SHOW_PRICING'; data: unknown }`.
- [ ] In `VoiceGateway`, handle `message.toolCall?.functionCalls`:
  1. Resolve data via `company-catalog.ts`.
  2. Enforce per-client cooldown/dedup (`20s` per action+category) so Gemini cannot spam modals on screen.
  3. Send `{ type: 'ui_action', action, data }` to the browser.
  4. Always reply to Gemini via `session.sendToolResponse({ functionResponses })` immediately so speech does not stall.
- [ ] Add unit tests for catalog loading and tool response formatting.

### 1.4 Live UI Modal (Frontend)
- [ ] Add `UiActionPayload` types in `src/types/receptionist.ts` and `ui_action` handling in `src/lib/voice-protocol.ts`.
- [ ] Store `activeModal` in `useVoiceSession.ts` (set on `ui_action`, clear on `dismissModal()` or `endCall()`).
- [ ] Create lazy-loaded (`next/dynamic`) `src/components/LiveInfoModal.tsx`:
  - Matches Light & Dark CSS variables (`.glass-surface`, `rounded-[24px]`).
  - Renders service cards (highlighting matched category) or pricing models.
  - Supports ESC key, backdrop click, close button (`48px`), and a `"Book a free call"` CTA that triggers `sendText("I'd like to schedule a discovery call")`.
- [ ] Wire `LiveInfoModal` into `HeroStage.tsx` and `ReceptionistApp.tsx`.

### 1.5 Step 1 Verification Gate
- [ ] Backend: `oxlint` (0 warnings/errors), `vitest` passing, `nest build` passing.
- [ ] Frontend: `eslint` (0 warnings/errors), `next build` passing.
- [ ] Live test: Ask *"What services do you offer?"* → AI speaks + Services modal opens once. Ask a follow-up → modal does not spam. Ask *"How does pricing work?"* → switches cleanly to Pricing modal.
- [ ] Commit, push, and redeploy checkpoint.

---

## Step 2 — Phase 2: Real Business Actions (Meetings, DB, Email & Text Chat)
**Goal:** Turn demos into real booked meetings and leads stored in a real database.

- [ ] **2.1 Database (PostgreSQL + Prisma):** Add `Meeting` and `Lead` models; run Postgres container on KVM 2 (or Neon).
- [ ] **2.2 Meetings REST API (`src/meetings/`):** `GET /api/meetings`, `POST /api/meetings`, `PATCH /api/meetings/:id/status` with DTO validation.
- [ ] **2.3 Live `schedule_meeting` Tool:** Register `schedule_meeting` in `voice-tools.ts`, save to DB in `VoiceGateway`, emit `{ type: 'meeting_booked', meeting }` → connect to existing `MeetingToast` and `MeetingsList` in `TranscriptDrawer`.
- [ ] **2.4 Email Notification (`src/notifications/`):** Send instant booking alert to Velotexa team (and confirmation to client) via Hostinger SMTP (Nodemailer) or Resend.
- [ ] **2.5 Text Chat API (`POST /api/chat`):** Allow `"Type instead"` visitors to chat and book meetings without opening a microphone or WebSocket.
- [ ] **2.6 Verification Gate:** Book a meeting by voice and by text → confirm DB row, email delivered, `MeetingToast` + `MeetingsList` updated. Commit, push, redeploy.

---

## Step 3 — Phase 3: Embeddable Widget & Branded Domains
**Goal:** Deploy onto `velotexa.com` and any client website in 5 minutes.

- [ ] **3.1 Branded Domain Split:** Point `voice.velotexa.com` → Vercel frontend and `voice-api.velotexa.com` → Hostinger VPS backend.
- [ ] **3.2 Embeddable Widget Mode (`/embed`):** Build compact floating corner launcher + `<script>` / `<iframe>` snippet tested on WordPress, Shopify, and Next.js.
- [ ] **3.3 Open-Source READMEs:** Write complete setup guides, architecture diagrams, and `.env.example` tables for both GitHub repos.

---

## Step 4 — Phase 4: Multi-Company (Multi-Tenant) Platform
**Goal:** Run 10–100+ client companies from one backend without code changes per client.

- [ ] **4.1 `Company` DB Model:** Move branding, voice, knowledge, catalog JSON, allowed origins, and enabled tools into PostgreSQL keyed by `companySlug` / API key.
- [ ] **4.2 Dynamic Session Loading:** Connect `/ws/voice?company=<slug>` to load that company's prompt, voice, and catalog at runtime.
- [ ] **4.3 Admin Dashboard:** Authenticated UI to manage companies, edit knowledge/services, and view booked meetings/leads.

---

## Step 5 — Phase 5: High-Scale Hardening (100–1,000+ Concurrent Callers)
**Goal:** Remove VPS audio relay bottleneck and protect API spend at scale.

- [ ] **5.1 Ephemeral Tokens (`POST /api/voice/token`):** Mint single-use (`uses: 1`), short-lived tokens (`v1alpha`) with server-locked `liveConnectConstraints` so browsers stream audio directly to Google.
- [ ] **5.2 Rate Limiting & Abuse Controls:** `@nestjs/throttler` per-IP limits, max concurrent sessions per IP, strict origin enforcement, optional Turnstile/BotID.
- [ ] **5.3 Observability & Spend Alerts:** Track TTFAB latency, error codes, daily call minutes per company, and automated budget alerts.
- [ ] **5.4 Enterprise Transport (Optional):** Evaluate LiveKit WebRTC for poor mobile networks and Twilio SIP for real phone numbers.
