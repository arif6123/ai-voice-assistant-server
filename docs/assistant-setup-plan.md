# Assistant Setup — Backend Implementation Plan

- **Branch:** `feat/assistant-setup`
- **Scope:** Multi-tenant Company AI Receptionist backend (`User` + `Assistant` + Auth + Assistant Setup APIs + White-Label Booking & Dual Email + Tenant-Aware Voice/Chat)
- **Status:** Planning Locked — Ready for Step 1

---

## 0. Engineering & Code Quality Standards (Mandatory)

Every file written for this feature must follow these standards:
1. **Clean, Modular Architecture (Single Responsibility):** One focused job per service (`CryptoService`, `PromptCompilerService`, `TenantCacheService`, `AssistantsService`, `IcsGeneratorService`, `EmailDeliveryService`). No monolithic 600-line services.
2. **Reusable & Swappable Abstractions:** Shared helpers (`CryptoService`, `TenantOriginGuard`, `@CurrentUser()`, `@Roles()`, domain/slug normalizers) live in clean reusable modules. `TenantCacheService` exposes a clean interface (`get`, `set`, `invalidate`) so swapping in-memory `Map` to Redis in Phase 3 touches only one file.
3. **Optimized Database & Memory Usage:**
   - Selective Prisma `select` projections on public endpoints (never load or leak encrypted secrets or heavy unused columns).
   - Indexed lookups on `slug`, `publicKey`, `(assistantId, createdAt)`, and `(assistantId, preferredDate, preferredTime)`.
   - Bounded in-memory RAM cache (`60s` TTL, `MAX_ENTRIES = 500` oldest-entry eviction, never cache `null`/404 lookups, immediate invalidation on `PATCH`). Guaranteed < 10 MB RAM usage.
4. **Strict Validation, Whitelisting & Type Safety:** Enforce NestJS `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` to prevent mass-assignment attacks (`role`, `userId`, `publicKey`, `smtpPasswordEncrypted`), zero `any` types, explicit return types, and consistent HTTP exceptions (`400`, `403`, `404`, `409`).
5. **Atomic Database Transactions (`prisma.$transaction`):** Wrap multi-write operations (registering `User` + starter `Assistant`, and slot verification + `Meeting` creation) inside transactions so partial/corrupted records can never occur.
6. **Proper Error Handling & Consistent API Responses:**
   - Map database and external errors cleanly (e.g., Prisma `P2002` unique conflict -> `409 Conflict`, `P2025` missing record -> `404 NotFound`, SMTP/mail errors -> clean actionable message) — never leak raw SQL queries, stack traces, or internal secrets to clients.
   - Return predictable, consistent JSON response shapes for both success and error responses (`{ statusCode, error, message }` with clear user-facing messages).
7. **Structured Logging (Zero Silent Failures):** Never use empty `catch {}` blocks; log structured context (`assistantId`, `operation`, error code) via NestJS `Logger` while strictly redacting passwords, SMTP credentials, JWTs, and API keys.
8. **Tested Critical Paths:** Unit tests (Vitest) for `CryptoService`, `PromptCompilerService`, `TenantCacheService`, and `IcsGeneratorService`, plus full lint + TypeScript build verification after every step.

---

## 1. End-to-End Architecture Flow

```text
[Customer Dashboard — Assistant Setup]
  1. Page loads         --> GET   /api/assistant              --> Loads all 4 tabs (SMTP password masked)
  2. Save Changes       --> PATCH /api/assistant              --> Validate DTO -> Slug check -> Normalize domains
                                                                  -> Compile prompt (<= 12,000 chars)
                                                                  -> AES-256-GCM encrypt SMTP password (if changed)
                                                                  -> Save to PostgreSQL -> Invalidate tenant cache
  3. Send Test Email    --> POST  /api/assistant/test-email   --> Sends sample booking confirmation + invite.ics
                                                                  (Platform Email or Custom SMTP)

[End Visitor — /a/[slug] or /widget/[publicKey]]
  4. Page/Widget loads  --> GET   /api/public/assistant/:id   --> Safe public fields only
                                                                  (brandName, slug, voiceName, bookingEnabled, isActive, timezone)
  5. Voice / Chat / Book--> TenantOriginGuard                 --> Checks isActive === true + Origin in allowedDomains
                        --> Loads compiledPrompt + voiceName  --> Runs Gemini Live / Text Chat / White-Label Booking
```

---

## 2. Database Schema (PostgreSQL + Prisma)

### New Enums
- `UserRole`: `CUSTOMER`, `ADMIN`
- `VoiceName`: `Aoede`, `Kore`, `Zephyr`, `Leda`, `Puck`, `Charon`, `Fenrir`, `Orus`
- `EmailDeliveryMode`: `PLATFORM`, `CUSTOM_SMTP`

### New Table: `users`
- `id` (`String @id @default(cuid())`)
- `email` (`String @unique`)
- `passwordHash` (`String @map("password_hash")`)
- `role` (`UserRole @default(CUSTOMER)`)
- `isActive` (`Boolean @default(true) @map("is_active")`)
- `createdAt` / `updatedAt`

### New Table: `assistants`
| UI Tab | Field | Prisma Type | Rules / Notes |
| --- | --- | --- | --- |
| System | `id` | `String @id @default(cuid())` | Primary key |
| System | `userId` | `String @map("user_id")` | FK -> `users.id` (`onDelete: Cascade`) |
| System | `publicKey` | `String @unique @map("public_key")` | Auto-generated `pk_live_<hex>` |
| Tab 1: Profile & Voice | `brandName` | `String @map("brand_name")` | Required |
| Tab 1: Profile & Voice | `slug` | `String @unique` | Lowercase `^[a-z0-9-]+$`, reserved slugs blocked |
| Tab 1: Profile & Voice | `voiceName` | `VoiceName @default(Aoede) @map("voice_name")` | One of 8 Gemini Live voices |
| Tab 1: Profile & Voice | `websiteUrl` | `String? @map("website_url")` | Optional company URL |
| Tab 1: Profile & Voice | `companySummary` | `String @default("") @map("company_summary")` | Short company description |
| Tab 1: Profile & Voice | `location` | `String @default("")` | City / region |
| Tab 1: Profile & Voice | `workingHours` | `String @default("") @map("working_hours")` | Display hours |
| Tab 1: Profile & Voice | `contactEmail` | `String @default("") @map("contact_email")` | Public contact email |
| Tab 1: Profile & Voice | `contactPhone` | `String @default("") @map("contact_phone")` | Public contact phone |
| Tab 1: Profile & Voice | `timezone` | `String @default("Asia/Dhaka")` | IANA timezone |
| Tab 2: Knowledge Base | `services` | `Json @default("[]")` | `Array<{ id, name, timeline, description }>` |
| Tab 2: Knowledge Base | `faqs` | `Json @default("[]")` | `Array<{ id, question, answer }>` |
| Tab 2: Knowledge Base | `aiRules` | `String[] @default([]) @map("ai_rules")` | Strict AI guardrails |
| Tab 2: Knowledge Base | `extraNotes` | `String @default("") @map("extra_notes")` | Optional raw markdown |
| System | `compiledPrompt` | `String @default("") @map("compiled_prompt")` | Auto-built on save (<= 12,000 chars) |
| Tab 3: Booking | `bookingEnabled` | `Boolean @default(true) @map("booking_enabled")` | Enable/pause booking |
| Tab 3: Booking | `bookingDays` | `String[] @default(["Sun","Mon","Tue","Wed","Thu"]) @map("booking_days")` | `Sun`..`Sat` |
| Tab 3: Booking | `bookingStartTime` | `String @default("10:00") @map("booking_start_time")` | `HH:mm` |
| Tab 3: Booking | `bookingEndTime` | `String @default("18:00") @map("booking_end_time")` | `HH:mm` |
| Tab 3: Booking | `bookingDurationMinutes` | `Int @default(30) @map("booking_duration_minutes")` | `15 \| 30 \| 45 \| 60` |
| Tab 3: Booking | `staticMeetingUrl` | `String? @map("static_meeting_url")` | Optional Meet/Zoom room URL |
| Tab 3: Email | `emailMode` | `EmailDeliveryMode @default(PLATFORM) @map("email_mode")` | `PLATFORM \| CUSTOM_SMTP` |
| Tab 3: Email | `notificationEmail` | `String @default("") @map("notification_email")` | Reply-To & owner notification email |
| Tab 3: Email | `smtpHost` | `String? @map("smtp_host")` | Custom SMTP host |
| Tab 3: Email | `smtpPort` | `Int? @map("smtp_port")` | `465` or `587` |
| Tab 3: Email | `smtpUser` | `String? @map("smtp_user")` | Company SMTP username |
| Tab 3: Email | `smtpPasswordEncrypted` | `String? @map("smtp_password_encrypted")` | AES-256-GCM encrypted (never returned in API) |
| Tab 4: Security | `allowedDomains` | `String[] @default([]) @map("allowed_domains")` | Normalized external domains |
| Tab 4: Security | `isActive` | `Boolean @default(true) @map("is_active")` | Master Active / Paused toggle |

### Existing Tables Updated (Non-Breaking)
- `conversations`: add nullable `assistantId String? @map("assistant_id")` FK -> `assistants.id` + index `(assistantId, createdAt)`.
- `meetings`: add nullable `assistantId String? @map("assistant_id")` FK -> `assistants.id` + index `(assistantId, preferredDate, preferredTime)` + unique slot protection for active bookings.
- Backfill existing `velotexa` conversations and meetings to the seeded default `velotexa` assistant.

---

## 3. API Endpoint Contract

### Auth Endpoints
- `POST /api/auth/register` — Create `User` (`bcrypt` hash) + starter `Assistant` (unique `slug` + `pk_live_...`) + return JWT.
- `POST /api/auth/login` — Verify credentials + return JWT.
- `GET /api/auth/me` — Return authenticated user info and role.

### Assistant Setup Endpoints
- `GET /api/assistant` *(Customer JWT)*
  - Returns logged-in user's full Assistant Setup config.
  - Masks `smtpPasswordEncrypted` -> returns `hasSmtpPassword: boolean`.
- `PATCH /api/assistant` *(Customer JWT)*
  - Validates all fields via `UpdateAssistantDto` (`class-validator`).
  - Validates `slug` format, reserved blocklist (`admin`, `login`, `register`, `dashboard`, `api`, `widget`), and uniqueness (`409 Conflict`).
  - Normalizes `allowedDomains` (lowercase, strip protocol & paths, dedupe).
  - Compiles `compiledPrompt` via `PromptCompilerService` (rejects > 12,000 chars with `400 BadRequest`).
  - Encrypts `smtpPassword` via `CryptoService` (AES-256-GCM) only if a non-empty password is provided.
  - Persists update, invalidates `TenantCacheService`, returns safe config + `compiledPromptLength`.
- `POST /api/assistant/test-email` *(Customer JWT)*
  - Sends a real test booking confirmation email + `invite.ics` using configured mode (`PLATFORM` or `CUSTOM_SMTP`).
  - Returns `{ sent: boolean, modeUsed: 'PLATFORM' | 'CUSTOM_SMTP', message: string }`.
- `GET /api/public/assistant/:identifier` *(Public — `slug` or `pk_live_...`)*
  - Returns **only** safe public fields: `brandName`, `slug`, `voiceName`, `bookingEnabled`, `isActive`, `timezone`.
  - Never exposes SMTP settings, internal rules, or private emails.

---

## 4. Target Backend Module Layout

```text
src/
├── common/
│   └── crypto.service.ts               # AES-256-GCM encrypt/decrypt using ENCRYPTION_KEY
├── auth/
│   ├── dto/ (register.dto.ts, login.dto.ts)
│   ├── guards/ (jwt-auth.guard.ts, roles.guard.ts)
│   ├── decorators/ (current-user.decorator.ts, roles.decorator.ts)
│   ├── auth.service.ts
│   ├── auth.controller.ts
│   └── auth.module.ts
├── assistants/
│   ├── dto/update-assistant.dto.ts
│   ├── guards/tenant-origin.guard.ts   # Enforces isActive + Origin in allowedDomains
│   ├── prompt-compiler.service.ts      # Structured data -> compiledPrompt (<= 12,000 chars)
│   ├── tenant-cache.service.ts         # 60s TTL in-memory lookup & invalidation
│   ├── assistants.service.ts
│   ├── assistants.controller.ts
│   └── assistants.module.ts
└── mail/
    ├── ics-generator.service.ts        # RFC 5545 invite.ics generator
    ├── email-delivery.service.ts       # Platform verified mail + Custom SMTP with auto-fallback
    └── mail.module.ts
```

---

## 5. Step-by-Step Build Checklist

- [x] **Step 1 — Database Schema, Migration & Seed**
  - Update `prisma/schema.prisma` (`User`, `Assistant`, enums, `assistantId` on `Conversation` & `Meeting`).
  - Run `npx prisma migrate dev --name add_users_and_assistants` and regenerate Prisma Client.
  - Create idempotent `prisma/seed.ts` to seed the default `velotexa` admin/owner account + `velotexa` assistant and backfill existing records.
  - Add `ENCRYPTION_KEY` and `JWT_SECRET` placeholders to `.env.example`.

- [x] **Step 2 — Authentication Module (`AuthModule`)**
  - Install `bcryptjs`, `@nestjs/jwt`, `@types/bcryptjs` (if not present).
  - Implement `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `JwtAuthGuard`, `RolesGuard`, `@CurrentUser()`.
  - Global `ValidationPipe` (`whitelist: true, forbidNonWhitelisted: true`) & `GlobalExceptionFilter` (Prisma `P2002`/`P2025` error mapping).

- [x] **Step 3 — Assistant Setup Core (`AssistantsModule`)**
  - Build `CryptoService` (AES-256-GCM with random 12-byte IV + auth tag + unit tests).
  - Build `PromptCompilerService` (structured Identity + Services + FAQs + Guardrails + Extra Notes + Booking status + 12,000-char ceiling + unit tests).
  - Build `TenantCacheService` (lookup by `id`, `slug`, `publicKey` + invalidation + unit tests).
  - Build `AssistantsService` & `AssistantsController` (`GET /api/assistant`, `PATCH /api/assistant`, `GET /api/public/assistant/:identifier`).

- [x] **Step 4 — White-Label Mail & Booking (`MailModule` + `MeetingsModule`)**
  - Build `IcsGeneratorService` (standard `.ics` calendar file generator + unit tests).
  - Build `EmailDeliveryService` (Platform email + decrypted Custom SMTP + automatic fallback to Platform email on failure).
  - Wire `POST /api/assistant/test-email`.
  - Upgrade `MeetingsService` to replace Cal.com with built-in PostgreSQL slot generation (`bookingDays`, `bookingStartTime`, `bookingEndTime`, `bookingDurationMinutes` minus active bookings) + atomic double-booking conflict protection.

- [x] **Step 5 — Multi-Tenant Voice, Chat, Inbox & Origin Security**
  - Build `TenantOriginGuard` (`isActive` check + `Origin` whitelist with `voice.velotexa.com` & `www.` auto-matching).
  - Update `VoiceGateway` and `ChatService` to load `assistant.compiledPrompt` + `assistant.voiceName` from `TenantCacheService` / PostgreSQL instead of static file.
  - Scope `ConversationsService` and `MeetingsService` queries by `assistantId`.

- [x] **Step 6 — Frontend Integration & End-to-End Verification**
  - Connect `ai-voice-assistant-client` (`/login`, `/register`, `/dashboard` Assistant Setup) to the live backend APIs.
  - Verify lint, build, and unit tests across both repositories.
