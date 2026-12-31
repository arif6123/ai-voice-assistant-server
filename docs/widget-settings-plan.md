# Widget Settings — Backend Architecture & Implementation Plan

> Status: Planning (no backend code or schema changes applied yet)
> Frontend UI Prototype: `ai-voice-assistant-client/src/components/saas/customer/WidgetSettingsTab.tsx`
> Scope: `ai-voice-assistant-server` (NestJS 12 + Prisma 7 + PostgreSQL 17) and `ai-voice-assistant-client` (Next.js 16 + `embed.js`)

---

## 1. Overview & Architectural Principles

The **Widget Settings** studio lets each company owner customize how their floating website widget (`/widget/[publicKey]`) and shareable link (`/a/[slug]`) look, talk, and behave — without asking a developer to touch their website code.

Here are the **3 core ideas** behind how we design the backend, explained simply with **EduTech** as an example company.

---

### Point 1 — How We Store Settings in PostgreSQL (Normal Columns vs. One JSON Box)

Right now, Widget Settings has **22 settings**. If we created 22 separate columns inside the `assistants` table, the table would become messy and every time we invent a small new design option (like button roundness or notification sound), we would have to run a brand-new database migration.

Instead, we organize them into **two clean groups**:

#### Group A — Important Rules (Normal Database Columns)
These are rules that protect **security, money/usage limits, or paid plans**. PostgreSQL checks and stores them as strict, dedicated columns:
- `channel_mode` — Is the assistant `HYBRID` (voice + chat), `CHAT_ONLY`, or `VOICE_ONLY`?
- `max_voice_duration_minutes` — Maximum call length (for example, `5` minutes) so one visitor cannot drain the company's voice quota.
- `show_branding` — Whether `"Powered by velotexa"` appears at the bottom (later, we can lock hiding it to paid plans).
- *(Already exists)* `is_active` — Whether the widget is **Live** or **Paused**.
- *(Already exists)* `booking_enabled` — Whether visitors can book meetings inside the widget.

#### Group B — Visual & Text Settings (One `widget_config` JSON Column)
These are **pure look-and-feel settings** that never block security or billing:
- Brand color (`#2563EB`), theme mode (`auto` / `light` / `dark`), screen corner (`bottom-right` / `bottom-left`)
- Launcher style (circle vs pill), launcher icon (`mic` / `chat` / `bot`), launcher text (`"Ask EduTech"`)
- Avatar style, logo URL, display name, online status text
- Welcome message, up to 4 quick-reply buttons, input placeholder
- Greeting nudge tooltip toggle, message text, and delay (`3s` / `5s` / `10s`)

All of these live together inside **one single `widget_config` JSON column**. Later, if we add a new visual option like `"borderRadius": 16`, we just update our TypeScript code — **zero database migration needed**.

**Example of what one row for EduTech looks like in PostgreSQL:**

| Column | Example Value | Why It Lives Here |
| :--- | :--- | :--- |
| `is_active` | `true` | Rule: is the widget turned on? |
| `booking_enabled` | `true` | Rule: can visitors book meetings? |
| `channel_mode` | `CHAT_ONLY` | Rule: server must block voice calls |
| `max_voice_duration_minutes` | `5` | Rule: server must cut off calls at 5 min |
| `show_branding` | `true` | Rule: tied to Free vs Pro plan later |
| `widget_config` | `{"primaryColor":"#2563EB","position":"bottom-right","welcomeMessage":"Hi! Ask about courses..."}` | Pure design & text — flexible, no future migrations |

---

### Point 2 — Why Customers Never Have to Touch Their Website Code Again (Live Automatic Updates)

- **Old way (bad UX):** If EduTech wanted to change their button color from orange to blue, or move it from the right side to the left side, someone had to open EduTech's website code and edit:
  ```html
  <!-- Customer had to edit HTML manually every time -->
  <script src="https://voice.velotexa.com/embed.js" data-key="pk_live_..." data-color="#2563EB" data-position="left"></script>
  ```
  Non-technical business owners do not want to call a developer just to change a color.

- **New way (zero code after install):** EduTech pastes **one simple `<script>` tag once** and never touches their website code again:
  ```html
  <script src="https://voice.velotexa.com/embed.js" data-key="pk_live_..." async></script>
  ```
  Here is what happens automatically:
  1. When a visitor opens EduTech's website, `embed.js` asks our backend (`GET /api/public/assistant/pk_live_...`): *"What color, position, icon, and greeting should I show right now?"*
  2. Our backend does **not** hit PostgreSQL slowly on every visitor — it reads EduTech's settings straight from fast **server RAM** (`TenantCacheService`, around 1 millisecond response time, refreshed every 60 seconds).
  3. The moment EduTech changes their color to blue and clicks **Save** in the Velotexa dashboard, our backend **saves to PostgreSQL and immediately deletes the old copy from RAM** (`tenantCache.invalidate()`).
  4. The very next time a visitor refreshes EduTech's website, `embed.js` gets the fresh blue settings right away.

---

### Point 3 — Why the Backend Must Also Block Disabled Features (Not Just Hide Buttons)

Think of the frontend UI like a **door sign**, and the backend server like the **actual door lock**.

Imagine EduTech switches their widget to **Chat Only** because they do not want to pay for voice call minutes:
- **If we ONLY hide the Phone button in the widget UI:** Normal visitors won't see it, *but* a technical person could open Chrome DevTools, copy our WebSocket address (`wss://api-voice.velotexa.com/ws/voice?key=pk_live_...`), connect to it directly from a script, and still burn EduTech's voice minutes.
- **Same with Max Call Duration (e.g., 5 minutes):** If the timer only ran in the visitor's browser, someone could tamper with it and keep a call open for an hour.

So we enforce every important rule on **both sides**:
1. **Frontend (`WidgetApp.tsx`):** Hides the Phone button (in `Chat Only`) or the text box (in `Voice Only`) so regular visitors see a clean, simple widget.
2. **Backend (`VoiceGateway` & `ChatService`):** Always checks the company's real settings before allowing anything:
   - If `is_active` is `false` (paused) -> **reject both voice and chat**.
   - If `channel_mode` is `CHAT_ONLY` -> **refuse `/ws/voice` connections immediately** before opening Gemini Live.
   - If `channel_mode` is `VOICE_ONLY` -> **refuse `POST /api/chat` requests** with `403 Forbidden`.
   - During any live voice call -> **automatically hang up when `max_voice_duration_minutes` is reached** (and never allow higher than the server's safety limit).
   - If `booking_enabled` is `false` -> **block booking slots and booking form actions**.

---

## 2. Database Schema Changes (`prisma/schema.prisma`)

### New Enum & Columns on `model Assistant`

```prisma
enum ChannelMode {
  HYBRID
  CHAT_ONLY
  VOICE_ONLY
}

model Assistant {
  // ...existing columns unchanged...

  // New backend-enforced widget & channel columns
  channelMode             ChannelMode @default(HYBRID) @map("channel_mode")
  maxVoiceDurationMinutes Int         @default(5) @map("max_voice_duration_minutes")
  showBranding            Boolean     @default(true) @map("show_branding")

  // New validated JSONB column for visual & copy settings
  widgetConfig            Json        @default("{}") @map("widget_config")
}
```

### Existing Columns Reused (No Duplication)

| Existing Column | How Widget Settings Uses It |
| :--- | :--- |
| `Assistant.isActive` | Controls **Widget Live** toggle (`true` = Live, `false` = Paused across `embed.js`, `/widget/[key]`, `/a/[slug]`, `VoiceGateway`, and `ChatService`). |
| `Assistant.bookingEnabled` | Controls **Inline Meeting Booking** toggle (synced with Assistant Setup -> Booking & Email). |
| `Assistant.brandName` | Default fallback for `widgetConfig.displayName`, `welcomeMessage`, and `inputPlaceholder` whenever those fields are left empty. |

### Default `widgetConfig` JSON Shape

```json
{
  "defaultView": "chat",
  "primaryColor": "#F97316",
  "themeMode": "auto",
  "position": "bottom-right",
  "launcherStyle": "icon",
  "launcherIcon": "mic",
  "launcherLabel": "Ask us",
  "avatarMode": "bot",
  "avatarLogoUrl": "",
  "displayName": "",
  "statusText": "Online Now",
  "welcomeMessage": "",
  "quickReplies": ["Our Services", "Pricing", "Book a Meeting"],
  "inputPlaceholder": "",
  "showNudge": true,
  "nudgeText": "Need help? Ask me anything",
  "nudgeDelaySeconds": 5
}
```

### Backward Compatibility & Migrations

- Existing `Assistant` rows automatically receive `HYBRID`, `5`, `true`, and `{}`.
- On read (`toSafeResponse()` and `getPublicByIdentifier()`), `normalizeWidgetConfig(assistant.widgetConfig, assistant.brandName)` merges missing keys with safe defaults — zero downtime and zero manual backfill scripts required.
- Migration commands:

```bash
# Local development
npx prisma migrate dev --name add_widget_settings

# Production (Hostinger VPS)
npx prisma migrate deploy
```

---

## 3. End-to-End Request & Event Flows

### Flow 1 — Owner Saves Widget Settings (Dashboard -> DB -> Cache Invalidation)

```mermaid
flowchart LR
  UI["WidgetSettingsTab.tsx"] --> Dash["CustomerDashboard.tsx (handleSave)"]
  Dash --> BFF["Next.js BFF (/api/backend/api/assistant)"]
  BFF --> Ctrl["AssistantsController.updateMyAssistant()"]
  Ctrl --> Guard["JwtAuthGuard + ValidationPipe"]
  Guard --> Svc["AssistantsService.updateForUser()"]
  Svc --> Norm["normalizeWidgetConfig()"]
  Svc --> Cond{"Prompt fields changed?"}
  Cond -- Yes --> Comp["PromptCompilerService.compile()"]
  Cond -- No --> Skip["Reuse current.compiledPrompt"]
  Comp --> DB["prisma.assistant.update()"]
  Skip --> DB
  DB --> Cache["tenantCache.invalidate(updated, previousSlug)"]
  Cache --> Res["SafeAssistantResponse"]
```

Step-by-step execution inside `AssistantsService.updateForUser()`:
1. Load current `Assistant` row for `user.userId`.
2. Deep-merge `dto.widgetConfig` onto the existing `current.widgetConfig` and sanitize via `normalizeWidgetConfig()` (so partial updates never wipe sibling visual fields).
3. Validate `channelMode`, `maxVoiceDurationMinutes`, and `showBranding` (future plan-gate hook lives right here).
4. **Performance optimization:** only invoke `PromptCompilerService.compile()` when prompt-affecting fields (`brandName`, `websiteUrl`, `companySummary`, `location`, `workingHours`, `contactEmail`, `contactPhone`, `timezone`, `services`, `faqs`, `aiRules`, `extraNotes`, `bookingEnabled`, `bookingDurationMinutes`) actually changed. Pure color/launcher saves skip prompt recompilation.
5. Execute one atomic `prisma.assistant.update()`.
6. Call `this.tenantCache.invalidate(updated, current.slug)` so the very next visitor request reads fresh values.
7. Return `SafeAssistantResponse` with normalized fields.

---

### Flow 2 — Visitor Loads Customer Website (`embed.js` -> Live Config -> Iframe)

```mermaid
flowchart TD
  Site["Customer Website (<script src=embed.js data-key=pk_live_...>)"] --> Fetch["GET /api/public/assistant/:publicKey"]
  Fetch --> Gate1["Gate 1: Route-aware CORS (src/main.ts)"]
  Gate1 --> Cache["TenantCacheService (RAM, 60s TTL)"]
  Cache --> Gate2["Gate 2: isOriginAllowed(assistant, origin)"]
  Gate2 --> Active{"meta.isActive?"}
  Active -- No --> Stop["Render nothing (widget paused)"]
  Active -- Yes --> Launcher["Render launcher (color, icon, label, position, nudge)"]
  Launcher --> Theme["themeMode === 'auto'? MutationObserver watches host DOM"]
  Theme --> Open["Visitor clicks launcher -> open /widget/:publicKey?theme=..."]
  Open --> CSP["Next.js src/proxy.ts (dynamic frame-ancestors CSP)"]
  CSP --> Loader["TenantReceptionistLoader -> WidgetApp"]
  Theme -. "Live switch postMessage(velotexa:theme)" .-> Loader
```

Key details:
- `embed.js` still accepts `data-position` / `data-color` as optional pre-fetch fallbacks, then overrides with live dashboard config returned by `GET /api/public/assistant/:publicKey`.
- Auto host-theme detection closes frontend Issue #1 (`https://github.com/arif6123/ai-voice-assistant-client/issues/1`):
  - Priority: host `data-theme` / `data-bs-theme` / `data-color-scheme` / `data-mode` -> `.dark` / `.light` class -> computed body background luminance -> `prefers-color-scheme`.
  - Passes `?theme=light|dark` on initial iframe load so `src/app/layout.tsx` prevents light/dark flash.
  - Sends `postMessage({ type: 'velotexa:theme', theme }, origin)` on live theme toggles.
- Hosted shareable links (`/a/[slug]`) call the same `GET /api/public/assistant/:slug` and render the same `WidgetApp`, keeping both surfaces 100% unified.

---

### Flow 3 — Server-Side Runtime Enforcement

```mermaid
flowchart TD
  subgraph Voice["Voice WebSocket (/ws/voice)"]
    V1["VoiceGateway.handleConnection()"] --> V2{"assistant.isActive?"}
    V2 -- No --> VE1["Send error + close"]
    V2 -- Yes --> V3{"channelMode === CHAT_ONLY?"}
    V3 -- Yes --> VE2["Send CHANNEL_DISABLED + close"]
    V3 -- No --> V4["Cap = min(maxVoiceDurationMinutes * 60s, VOICE_MAX_DURATION_MS)"]
    V4 --> V5["startSessionTimers(client, effectiveMaxDurationMs)"]
  end

  subgraph Chat["Text Chat (POST /api/chat)"]
    C1["TenantOriginGuard -> ChatService.sendMessage()"] --> C2{"assistant.isActive?"}
    C2 -- No --> CE1["403 Forbidden (paused)"]
    C2 -- Yes --> C3{"channelMode === VOICE_ONLY?"}
    C3 -- Yes --> CE2["403 Forbidden (chat disabled)"]
    C3 -- No --> C4["Normal Gemini chat + booking intent check"]
  end
```

---

## 4. Complete Frontend-to-Backend Field Mapping Matrix

All 22 controls in `WidgetSettingsTab.tsx` mapped end-to-end:

| Frontend UI Control | `PATCH /api/assistant` Payload Key | DB Storage (`Table.Column`) | Backend Validation & Action | Live Effect (`embed.js` / `WidgetApp` / API) |
| :--- | :--- | :--- | :--- | :--- |
| Widget Live switch | `isActive` | `assistants.is_active` | `@IsBoolean()` (existing) | `embed.js` hides launcher; `/a/[slug]` & `/widget/[key]` show paused screen; `VoiceGateway` & `ChatService` reject requests |
| Interaction Mode (`Voice + Chat` / `Chat Only` / `Voice Only`) | `channelMode` | `assistants.channel_mode` | `@IsEnum(ChannelMode)` (`HYBRID` / `CHAT_ONLY` / `VOICE_ONLY`) | Widget hides disabled UI; `VoiceGateway` rejects `CHAT_ONLY`; `ChatService` rejects `VOICE_ONLY` |
| Default Opening View (`Chat First` / `Voice First`) | `widgetConfig.defaultView` | `assistants.widget_config.defaultView` | `@IsIn(['chat', 'voice'])` | When `channelMode === HYBRID`, controls which view opens first on launcher click |
| Max Voice Call Duration (`3m` / `5m` / `10m` / `15m`) | `maxVoiceDurationMinutes` | `assistants.max_voice_duration_minutes` | `@IsInt()` + `@IsIn([3, 5, 10, 15])` | `VoiceGateway` enforces `min(tenantCap, VOICE_MAX_DURATION_MS)`; widget shows `MM:SS / cap` |
| Inline Meeting Booking switch | `bookingEnabled` | `assistants.booking_enabled` | `@IsBoolean()` (existing); recompiles prompt | Enables/disables `InlineBookingCard`, `SHOW_BOOKING_FORM`, and booking endpoints |
| Brand Accent Color (swatches / picker / hex) | `widgetConfig.primaryColor` | `assistants.widget_config.primaryColor` | Regex `^#([0-9a-fA-F]{3}\|[0-9a-fA-F]{6})$`, normalized uppercase `#RRGGBB` | Drives header, launcher, user bubble, quick-reply pills, send button, and waveform + auto-contrast ink |
| Widget Theme (`Auto` / `Light` / `Dark`) | `widgetConfig.themeMode` | `assistants.widget_config.themeMode` | `@IsIn(['auto', 'light', 'dark'])` | `embed.js` either auto-tracks host site theme or locks Light/Dark |
| Screen Position (`Bottom Left` / `Bottom Right`) | `widgetConfig.position` | `assistants.widget_config.position` | `@IsIn(['bottom-left', 'bottom-right'])` | `embed.js` anchors launcher and panel to left or right edge |
| Launcher Style (`Circle` / `Pill with Label`) | `widgetConfig.launcherStyle` | `assistants.widget_config.launcherStyle` | `@IsIn(['icon', 'pill'])` | `embed.js` renders 56px circle or pill button |
| Launcher Icon (`Mic` / `Chat` / `Bot`) | `widgetConfig.launcherIcon` | `assistants.widget_config.launcherIcon` | `@IsIn(['mic', 'chat', 'bot'])` | `embed.js` swaps SVG icon inside launcher |
| Launcher Label | `widgetConfig.launcherLabel` | `assistants.widget_config.launcherLabel` | `@IsString()` + `@MaxLength(24)` trimmed | Text shown inside pill launcher |
| Assistant Avatar (`Bot Icon` / `Initials` / `Logo URL`) | `widgetConfig.avatarMode` | `assistants.widget_config.avatarMode` | `@IsIn(['bot', 'initials', 'logo'])` | Selects header & mini message avatar mode |
| Logo Image URL | `widgetConfig.avatarLogoUrl` | `assistants.widget_config.avatarLogoUrl` | Optional; must be `https://` (`@MaxLength(500)`); blank allowed | Rendered inside circular avatar with bot-icon fallback on load error |
| Display Name | `widgetConfig.displayName` | `assistants.widget_config.displayName` | `@IsString()` + `@MaxLength(40)` trimmed | Header title & bot sender label (falls back to `brandName`) |
| Status Text | `widgetConfig.statusText` | `assistants.widget_config.statusText` | `@IsString()` + `@MaxLength(32)` trimmed | Subtitle next to green online dot |
| Welcome Message | `widgetConfig.welcomeMessage` | `assistants.widget_config.welcomeMessage` | `@IsString()` + `@MaxLength(240)` trimmed | First greeting bubble in empty chat (falls back to generated brand greeting) |
| Quick-Reply Starters (max 4) | `widgetConfig.quickReplies` | `assistants.widget_config.quickReplies` | `@IsArray()`, `@ArrayMaxSize(4)`, each trimmed `@MaxLength(36)`, blanks removed | Clickable starter chips under welcome message |
| Input Placeholder | `widgetConfig.inputPlaceholder` | `assistants.widget_config.inputPlaceholder` | `@IsString()` + `@MaxLength(60)` trimmed | Composer placeholder text |
| Proactive Greeting Nudge switch | `widgetConfig.showNudge` | `assistants.widget_config.showNudge` | `@IsBoolean()` | Enables/disables floating tooltip beside closed launcher |
| Nudge Message | `widgetConfig.nudgeText` | `assistants.widget_config.nudgeText` | `@IsString()` + `@MaxLength(64)` trimmed | Tooltip copy shown by `embed.js` |
| Nudge Delay (`3s` / `5s` / `10s`) | `widgetConfig.nudgeDelaySeconds` | `assistants.widget_config.nudgeDelaySeconds` | `@IsInt()` + `@IsIn([3, 5, 10])` | Timer delay before `embed.js` displays nudge tooltip |
| Show "Powered by velotexa" switch | `showBranding` | `assistants.show_branding` | `@IsBoolean()` (future plan-tier lock on backend) | Shows or hides footer attribution inside `WidgetApp` |

---

## 5. API Contracts

### A. Partial Update Request — `PATCH /api/assistant` (JWT Required)

Clients may send **only** widget fields without resending Knowledge Base, Booking, or SMTP fields:

```json
{
  "isActive": true,
  "channelMode": "CHAT_ONLY",
  "maxVoiceDurationMinutes": 5,
  "showBranding": true,
  "widgetConfig": {
    "primaryColor": "#2563EB",
    "themeMode": "auto",
    "position": "bottom-right",
    "launcherStyle": "pill",
    "launcherIcon": "chat",
    "launcherLabel": "Ask EduTech",
    "welcomeMessage": "Hi! Ask about courses, fees, or free counseling.",
    "quickReplies": ["Courses", "Fees", "Free Counseling"]
  }
}
```

### B. Private Response Additions — `SafeAssistantResponse` (`GET` / `PATCH /api/assistant`)

```json
{
  "...existingFields": "...",
  "channelMode": "chat_only",
  "maxVoiceDurationMinutes": 5,
  "showBranding": true,
  "widgetConfig": {
    "defaultView": "chat",
    "primaryColor": "#2563EB",
    "themeMode": "auto",
    "position": "bottom-right",
    "launcherStyle": "pill",
    "launcherIcon": "chat",
    "launcherLabel": "Ask EduTech",
    "avatarMode": "bot",
    "avatarLogoUrl": "",
    "displayName": "EduTech",
    "statusText": "Online Now",
    "welcomeMessage": "Hi! Ask about courses, fees, or free counseling.",
    "quickReplies": ["Courses", "Fees", "Free Counseling"],
    "inputPlaceholder": "Reply to EduTech...",
    "showNudge": true,
    "nudgeText": "Need help? Ask me anything",
    "nudgeDelaySeconds": 5
  }
}
```

> Convention note: Match the existing `emailMode` mapping pattern (`ChannelMode.CHAT_ONLY` in Prisma <-> `'chat_only'` in JSON API responses, or uppercase consistently across both — decide once during Phase 2 and keep one canonical helper).

### C. Public Metadata — `GET /api/public/assistant/:identifier`

Returned to `embed.js`, `/widget/[publicKey]`, and `/a/[slug]`:

```json
{
  "id": "cm...",
  "brandName": "EduTech",
  "slug": "edutech",
  "voiceName": "Aoede",
  "bookingEnabled": true,
  "bookingDurationMinutes": 30,
  "timezone": "Asia/Dhaka",
  "isActive": true,
  "allowedDomains": ["edu-tech-client-seven.vercel.app", "localhost:5173"],
  "channelMode": "chat_only",
  "maxVoiceDurationMinutes": 5,
  "showBranding": true,
  "widgetConfig": { "...normalized public UI fields..." }
}
```

**Never exposed publicly:** `userId`, `compiledPrompt`, `aiRules`, `extraNotes`, `notificationEmail`, `smtpHost`, `smtpPort`, `smtpUser`, `smtpPasswordEncrypted`.

---

## 6. Security, Validation & Cost-Protection Guardrails

| Risk | Mitigation |
| :--- | :--- |
| CSS injection via `primaryColor` | Strict hex regex `^#([0-9a-fA-F]{3}\|[0-9a-fA-F]{6})$` in DTO and sanitizer. Non-matching strings fall back to `#F97316`. |
| XSS / tracking abuse via `avatarLogoUrl` | Allow only `https://` URLs (reject `javascript:`, `data:text/html`, arbitrary schemes) plus `@MaxLength(500)`. |
| Oversized JSON payload in `widgetConfig` | Strict `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` with nested `@ValidateNested()` `WidgetConfigDto`, max 4 quick replies (<= 36 chars each), hard length caps on all strings. |
| Bypassing `CHAT_ONLY` via direct WebSocket | `VoiceGateway.handleConnection()` checks `assistant.channelMode === 'CHAT_ONLY'` and closes with `CHANNEL_DISABLED`. |
| Bypassing `VOICE_ONLY` via `POST /api/chat` | `ChatService.sendMessage()` throws `403 ForbiddenException` when `assistant.channelMode === 'VOICE_ONLY'`. |
| Voice quota drain by a single caller | `VoiceGateway` computes `effectiveMaxDurationMs = Math.min(assistant.maxVoiceDurationMinutes * 60_000, this.maxDurationMs)` so tenant cap never exceeds the server hard ceiling (`VOICE_MAX_DURATION_MS`). |
| Plan bypass on `showBranding: false` | When paid billing tiers launch, enforce plan check inside `AssistantsService.updateForUser()` and reject `showBranding: false` on free plans with `403 ForbiddenException`. |
| State drift between tabs | `AssistantSetupTab` and `WidgetSettingsTab` both read and mutate the single `config` state in `CustomerDashboard.tsx`, so `isActive` and `bookingEnabled` never get out of sync. |
| Cache staleness | `TenantCacheService` holds entries in RAM with 60s TTL (max 500 keys) and invalidates synchronously on every `PATCH /api/assistant`. No Redis required at current scale. |

---

## 7. Phased Implementation Roadmap

### Phase 1 — Database Schema & Migration (`ai-voice-assistant-server`)
1. Add `enum ChannelMode` and columns `channelMode`, `maxVoiceDurationMinutes`, `showBranding`, `widgetConfig` to `prisma/schema.prisma`.
2. Update `prisma/seed.ts` (optional: keep defaults or seed sample widget config for `velotexa`).
3. Run `npx prisma migrate dev --name add_widget_settings` and verify generated Prisma client.

### Phase 2 — DTOs, Normalizer & Service Layer (`ai-voice-assistant-server`)
1. Create `src/assistants/widget-config.util.ts`:
   - `DEFAULT_WIDGET_CONFIG` constant.
   - `WidgetConfig` TypeScript interface.
   - `normalizeWidgetConfig(raw, fallbackBrandName)` pure sanitizer & merger.
   - `mergeWidgetConfig(current, patch)` helper.
   - `mapChannelModeToApi()` / `mapChannelModeFromApi()` (if using lowercase API values).
2. Add nested `WidgetConfigDto` and new top-level fields (`channelMode`, `maxVoiceDurationMinutes`, `showBranding`, `widgetConfig`) to `src/assistants/dto/update-assistant.dto.ts`.
3. Update `src/assistants/assistants.service.ts`:
   - Extend `SafeAssistantResponse` and `PublicAssistantInfo`.
   - Update `updateForUser()` to deep-merge `widgetConfig`, skip `promptCompiler.compile()` when only widget UI fields changed, save atomically, and call `tenantCache.invalidate()`.
   - Update `toSafeResponse()` and `getPublicByIdentifier()` to include normalized widget fields.
4. Add unit tests in `src/assistants/assistants.service.spec.ts` covering partial merge, invalid hex/URL rejection, prompt-compile skip optimization, and cache invalidation.

### Phase 3 — Runtime Enforcement (`ai-voice-assistant-server`)
1. Add `'CHANNEL_DISABLED'` to `VoiceErrorCode` in `src/voice/voice.types.ts`.
2. Update `src/voice/voice.gateway.ts`:
   - Reject `CHAT_ONLY` tenants before opening upstream Gemini Live session.
   - Compute per-tenant `effectiveMaxDurationMs` and pass into `startSessionTimers(client, effectiveMaxDurationMs)`.
   - Skip `SHOW_BOOKING_FORM` emit and return `{ ok: false, error: 'Booking is disabled.' }` in `onScheduleMeeting` when `!assistant.bookingEnabled`.
3. Update `src/chat/chat.service.ts`:
   - Reject `!assistant.isActive` (paused) and `assistant.channelMode === 'VOICE_ONLY'` with `403 ForbiddenException`.
4. Add/update unit tests covering channel blocks and per-tenant call duration capping.

### Phase 4 — Frontend Dashboard, Unified Widget & `embed.js` (`ai-voice-assistant-client`)
1. Extend `CompanyAssistantConfig` and `PublicAssistantMeta` in `src/types/saas.ts`.
2. Wire `WidgetSettingsTab.tsx` to live `config` / `setConfig` / `isDirty` / `saving` / `onSave` / `onDiscard` props from `CustomerDashboard.tsx` (removing the `"UI Preview · Not saved yet"` badge and adding a real sticky Save/Discard bar + error toast).
3. Update `TenantReceptionistLoader.tsx` and `WidgetApp.tsx` to consume live `PublicAssistantMeta`:
   - Apply dynamic `primaryColor` + auto-contrast `accentInk` via CSS custom properties on `.vx-widget`.
   - Honor `channelMode` (hide phone icon in `chat_only`, boot directly into voice in `voice_only`, hide composer).
   - Render custom `displayName`, `statusText`, `avatarMode`/`avatarLogoUrl`, `welcomeMessage`, `quickReplies`, `inputPlaceholder`, `showBranding`, and voice cap timer (`MM:SS / cap`).
4. Upgrade `public/embed.js` and `src/app/layout.tsx`:
   - Fetch `GET /api/public/assistant/:publicKey` (using API origin derived or configured via `data-api` fallback).
   - Respect `isActive === false` (do not mount launcher).
   - Apply dynamic launcher color, position, style (`icon`/`pill`), icon, label, and proactive nudge tooltip with delay timer.
   - Implement automatic host-theme sync (`MutationObserver` + `?theme=` + `postMessage({ type: 'velotexa:theme' })`), closing frontend Issue #1.

### Phase 5 — Verification & Production Rollout
1. **Backend:** `npm run lint` (`oxlint`), `npm run build` (`nest build`), `npm test` (`vitest run`).
2. **Frontend:** `npm run lint` (`eslint`), `npm run build` (`next build`).
3. **Deploy backend first** (`main` -> GHCR -> VPS `docker compose pull && npx prisma migrate deploy && docker compose up -d --force-recreate ai-voice-assistant-server`).
4. **Deploy frontend second** (`main` -> GHCR -> VPS `docker compose pull && docker compose up -d --force-recreate ai-voice-assistant-client`).
5. **Smoke test:** Change color, switch to `Chat Only`, and update greeting on `voice.velotexa.com/dashboard` -> verify live update on `edu-tech-client-seven.vercel.app` and `/a/edutech`, and verify `/ws/voice` rejects connection when `Chat Only` is active.

---

## 8. File Touchpoint Checklist

### Backend (`ai-voice-assistant-server`)
- [ ] `prisma/schema.prisma` — add `ChannelMode` enum and 4 columns on `Assistant`
- [ ] `prisma/migrations/<timestamp>_add_widget_settings/migration.sql` — generated migration
- [ ] `src/assistants/widget-config.util.ts` — defaults, normalizer, merger helpers (new)
- [ ] `src/assistants/dto/update-assistant.dto.ts` — add `WidgetConfigDto` and top-level widget fields
- [ ] `src/assistants/assistants.service.ts` — merge/sanitize, conditional prompt compile, safe & public responses
- [ ] `src/assistants/assistants.service.spec.ts` — unit tests for widget config logic
- [ ] `src/voice/voice.types.ts` — add `CHANNEL_DISABLED` error code
- [ ] `src/voice/voice.gateway.ts` — enforce `CHAT_ONLY`, per-tenant `maxVoiceDurationMinutes`, and `bookingEnabled`
- [ ] `src/chat/chat.service.ts` — enforce `isActive` and `VOICE_ONLY`

### Frontend (`ai-voice-assistant-client`)
- [ ] `src/types/saas.ts` — extend `CompanyAssistantConfig` & `PublicAssistantMeta`
- [ ] `src/components/saas/CustomerDashboard.tsx` — pass live config/save handlers to `WidgetSettingsTab`
- [ ] `src/components/saas/customer/WidgetSettingsTab.tsx` — switch from local preview state to persisted dashboard state
- [ ] `src/components/saas/TenantReceptionistLoader.tsx` — pass full `PublicAssistantMeta` into `WidgetApp`
- [ ] `src/components/saas/WidgetApp.tsx` — apply live colors, avatar, copy, channel mode, branding, and voice cap
- [ ] `src/app/layout.tsx` — read `?theme=light|dark` before first paint for `/widget/*`
- [ ] `public/embed.js` — fetch live public config, render launcher/nudge dynamically, auto-sync host theme
