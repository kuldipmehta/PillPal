<p align="center">
  <img src="app/public/favicon.svg" alt="PillPal Logo" width="84" height="84" />
</p>

<h1 align="center">PillPal — Family Medicine Routine, AI Assistant & Refill Helper</h1>

[![PillPal CI](https://github.com/kuldipmehta/PillPal/actions/workflows/ci.yml/badge.svg)](https://github.com/kuldipmehta/PillPal/actions/workflows/ci.yml)
[![Deploy PillPal Mobile (Android & iOS)](https://github.com/kuldipmehta/PillPal/actions/workflows/mobile-deploy.yml/badge.svg)](https://github.com/kuldipmehta/PillPal/actions/workflows/mobile-deploy.yml)
[![Latest Mobile Release](https://img.shields.io/github/v/release/kuldipmehta/PillPal?include_prereleases&label=Android%20APK%20%26%20iOS%20IPA)](https://github.com/kuldipmehta/PillPal/releases/tag/mobile-latest)

PillPal is a cross-platform **Android, iOS, and Web** family medicine reminder, vitals tracker, and caregiver coordination platform built with **Ionic 8 + Angular 18 + Capacitor 6**, **ASP.NET Core (.NET 10)**, and **Python FastAPI**.

> **Safety Boundary:** PillPal is strictly a reminder and record-keeping tool. It never gives medical advice, dosing changes, drug-interaction claims, or diagnoses. The original prescription remains the source of truth, and no dose reminder or AI-parsed medication draft becomes active until a human verifies and confirms it.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Mobile & Web App (app/ — Ionic 8 / Angular 18 / Capacitor 6)"]
        UI["UI Shell & Tabs (Today, Rx, Refills, Doctor)"]
        AssistantUI["AI Assistant Modal (Talk-to-Log, Photo Read & Vitals)"]
        Brand["PillPalLogo & Adult Lockscreen Artwork"]
        API["PillPalApiService (Unified HTTP Client)"]
        SyncQ["OfflineSyncService (FIFO Mutation Queue + Conflict Badge)"]
        OfflineDB["StandaloneStoreService (On-Device LocalStorage Mode)"]
        OAuth["OAuthService (Google PKCE / Web id_token)"]
        Updater["AppUpdateService (Capgo OTA + Android APK Check)"]
        Bridge["OfflineAlarmService + Native Android Lockscreen Alarm Engine"]

        UI --> API
        AssistantUI --> API
        UI --> SyncQ
        UI --> OAuth
        UI --> Updater
        UI --> Bridge
        API -->|"Online API Mode"| Backend
        API -->|"Offline Fallback"| SyncQ
        API -->|"Standalone Phone Mode"| OfflineDB
        Updater -->|"Check /ota/version.json"| WebHost
    end

    subgraph ExtAuth["External Identity & Notifications"]
        Google["Google OAuth 2.0 (accounts.google.com)"]
        Email["IPasswordResetEmailSender (Verify & Reset Tokens)"]
        OAuth -->|"Chrome Custom Tabs / Safari / Web"| Google
    end

    subgraph Backend["ASP.NET Core 10 Minimal API (api/PillPal.Api)"]
        Endpoints["PillPalEndpoints.cs (/api/v1 & /app/version)"]
        AuthSvc["AuthTokenService & ExternalSsoService"]
        AccessSvc["CareAccessService (CareCircle, ConsentRecord, AuditLog, Digest)"]
        RxSvc["PrescriptionServices (ExtractionClient, Blobs, RuleValidator)"]
        SchedSvc["DoseSchedulerService & Background Worker"]
        SafetySvc["SafetyGuardrailService (Non-Advisory & Emergency Blocker)"]
        Storage["PillPalDbContext (SQLite / PostgreSQL) + HMAC Signed Blobs"]

        Endpoints --> AuthSvc
        Endpoints --> AccessSvc
        Endpoints --> RxSvc
        Endpoints --> SchedSvc
        Endpoints --> SafetySvc
        AuthSvc --> Email
        AuthSvc --> Storage
        AccessSvc --> Storage
        RxSvc --> Storage
        SchedSvc --> Storage
    end

    subgraph Extractor["AI & OCR Microservice (extractor/ — Python FastAPI)"]
        FastAPI["FastAPI Service (/api/v1/extract, /assistant/*, /rx/diff, /insights/pre-brief)"]
        AiRouter["Vision & LLM Chain (OpenAI Vision -> Gemini Flash -> Tesseract OCR / Rules)"]
        Eval["50-Sample Accuracy & Safety Benchmark (eval/run_eval.py)"]
        FastAPI --> AiRouter
    end

    subgraph WebHost["Static Web & Self-Hosted OTA (app/Dockerfile + nginx.conf)"]
        Nginx["Nginx Web Host + /ota/version.json & /ota/bundle.zip"]
    end

    RxSvc -->|"Multipart Upload, Chat/Photo Parse, Diff & Pre-Brief"| FastAPI
```

---

## AI Prescription Grounding, Diff & Talk-to-Log Flow

```mermaid
sequenceDiagram
    actor Caregiver
    participant App as Mobile/Web App
    participant API as ASP.NET Core API
    participant Safety as SafetyGuardrailService
    participant Ext as FastAPI AI Extractor

    Caregiver->>App: Upload Rx photo/PDF, speak command, or snap bottle
    App->>API: POST /prescriptions/upload or /assistant/chat or /assistant/photo
    API->>Safety: Check prompt/text against medical-advice & emergency rules
    Safety-->>API: Safe (record-keeping scope) or Deterministic Guardrail Block
    API->>Ext: Forward to /api/v1/extract or /assistant/parse or /assistant/parse-photo
    Note over Ext: OpenAI Vision -> Gemini (gemini-2.0-flash) -> Tesseract OCR + Rules
    Ext-->>API: Grounded draft meds, lab vitals, or dose-action proposal + confidence
    API-->>App: Draft Prescription / Assistant Draft (NeedsConfirmation = true)
    Caregiver->>App: Review Rx Diff / salt check, edit times/counts, or verify side-by-side
    Caregiver->>App: Confirm schedule or commit vitals/dose log
    App->>API: POST /prescriptions/{id}/confirm or /confirm-chat or /assistant/commit-log
    API->>API: Generate timezone-aware DoseEvents + AuditLog + Refill tracker
    API-->>App: Active medications, adherence streak & upcoming reminders
```

---

## Offline-First Sync & Native Lock-Screen Alarm Pipeline

```mermaid
flowchart LR
    Action["User Action (Take / Snooze / Skip / Log Vitals)"] --> NetCheck{"Network & API Healthy?"}
    NetCheck -->|"Yes"| ServerSync["Immediate API Write (PostgreSQL / SQLite)"]
    NetCheck -->|"No / 5xx"| Queue["OfflineSyncService (LocalStorage FIFO Queue)"]
    Queue -->|"Connectivity Restored"| Replay["Auto-Replay queued mutations + Conflict Badge Review"]
    Replay --> ServerSync

    ServerSync --> Rebuild["OfflineAlarmService Rebuilds Rolling 60-Slot Window (14 Days)"]
    Rebuild -->|"Android Native"| AndroidAlarm["PillAlarmScheduler -> PillAlarmReceiver -> PillAlarmActivity (Full-Screen Lockscreen + Adult Artwork)"]
    AndroidAlarm --> Voice["PillVoiceService / Native TextToSpeech (8 Languages)"]
    Rebuild -->|"iOS Native"| IosAlarm["Capacitor LocalNotifications (<64 Cap) + AVSpeechSynthesizer"]
    AndroidBoot["Device Reboot"] --> BootRx["PillAlarmBootReceiver"] --> AndroidAlarm
```

---

## Repository Structure

```text
PillPal/
├── api/
│   ├── PillPal.Api/
│   │   ├── Contracts/PillPalDtos.cs              # Request/response contracts (Auth, Rx, Diff, Assistant, Vitals, Insights)
│   │   ├── Endpoints/PillPalEndpoints.cs         # Unified /api/v1 Minimal API routes + CSV export + /app/version
│   │   ├── Data/PillPalDbContext.cs              # EF Core SQLite / PostgreSQL schema & indexes
│   │   ├── Models/Entities.cs                    # Domain entities (User, Person, Prescription, Medication, DoseEvent, VitalReading, CareCircle, ConsentRecord, AuditLog, NotificationEvent)
│   │   ├── Options/PillPalOptions.cs             # Auth, OAuth, Storage, Extractor URL & Release settings
│   │   ├── Services/
│   │   │   ├── AuthAndAccessServices.cs          # JWT auth, email verification, password reset, Google SSO, Consent & AuditLog
│   │   │   ├── PrescriptionServices.cs           # HMAC signed local blobs, Extractor HTTP client, MedicationRuleValidator
│   │   │   ├── DoseSchedulerService.cs           # Timezone-aware dose generation, grace window checks & background hosted worker
│   │   │   └── SafetyGuardrailService.cs         # Deterministic non-advisory & emergency message blocker
│   │   └── Program.cs                            # Host setup, PostgreSQL/SQLite startup migration, CORS & scheduler
│   └── PillPal.Tests/                            # xUnit integration tests (Module1Tests, Module2Tests, Module3to5Tests)
│
├── extractor/
│   ├── app/
│   │   ├── config.py                             # PILLPAL_OPENAI_API_KEY, PILLPAL_GEMINI_API_KEY, PILLPAL_GEMINI_MODEL settings
│   │   ├── main.py                               # FastAPI routes (/health, /api/v1/extract, /assistant/*, /rx/diff, /insights/pre-brief)
│   │   ├── schemas.py                            # Pydantic extraction, assistant, vitals & insights contracts
│   │   └── services/
│   │       ├── extraction.py                     # OpenAI Vision + Gemini Flash + Tesseract OCR & deterministic grounding
│   │       ├── chat_assistant.py                 # Natural-language Talk-to-Log & pill photo parser
│   │       ├── insights_and_diff.py              # Rx version diff, active salt overlap check & Doctor Pre-Visit Brief
│   │       └── validation.py                     # Frequency normalization & snippet grounding validation
│   ├── eval/run_eval.py                          # 50-sample accuracy & safety benchmark
│   └── tests/test_extractor.py
│
├── app/
│   ├── public/
│   │   ├── favicon.svg / favicon.ico / icon-*.png # Interactive PillPal icon suite & PWA manifest assets
│   │   ├── assets/adult-taking-pill.png          # Login showcase & lock-screen reminder illustration
│   │   ├── about.html / privacy.html / terms.html # Public marketing/about page & legal policies
│   │   └── manifest.webmanifest
│   ├── src/
│   │   ├── main.ts                               # Ionic 8 + Angular 18 bootstrap
│   │   ├── index.html                            # Web entry + SVG/ICO/Apple touch icon metadata
│   │   ├── global.scss                           # Mobile/desktop responsive design system, Senior Mode & vitals UI
│   │   ├── environments/google-oauth.config.ts   # Public Google OAuth Client ID & DEFAULT_API_BASE_URL
│   │   └── app/
│   │       ├── core/components/
│   │       │   ├── pillpal-logo.component.ts     # Interactive animated <app-pill-logo> mark
│   │       │   ├── med-chat-assistant-modal.component.ts # Talk-to-Log voice/text chat + Rx photo draft editor
│   │       │   ├── user-profile-modal.component.ts # Profile, meal times & Emergency Medical Card drawer
│   │       │   ├── pillpal-select.component.ts   # Custom accessible portal dropdown
│   │       │   └── module-guide-modal.component.ts # Interactive onboarding walkthrough
│   │       ├── core/i18n/translations.ts         # 8 languages (EN, Gujarati, Hindi, Marathi, Tamil, Bengali, ES, FR)
│   │       ├── core/services/
│   │       │   ├── pillpal-api.service.ts        # Unified API + offline fallback + standalone dispatch
│   │       │   ├── offline-sync.service.ts       # Offline-first FIFO sync queue & conflict resolver
│   │       │   ├── standalone-store.service.ts   # Full on-device offline database & prescription parser
│   │       │   ├── offline-alarm.service.ts      # Rolling 60-slot LocalNotifications + Native TextToSpeech
│   │       │   ├── app-update.service.ts         # Self-hosted Capgo OTA updates & GitHub APK release prompt
│   │       │   ├── oauth.service.ts              # Google OAuth (Web id_token + Mobile S256 PKCE)
│   │       │   └── app-config.service.ts         # Server URL & standalone mode config
│   │       └── pages/                            # today, prescriptions, refills, history
│   ├── android/                                  # Capacitor 6 Android project + PillAlarmActivity / Scheduler / BootReceiver / VoiceService
│   ├── ios/                                      # Capacitor 6 iOS workspace & Podfile
│   ├── capacitor.config.ts
│   ├── Dockerfile                                # Builds static web bundle + /ota/version.json & /ota/bundle.zip
│   └── nginx.conf
│
├── docker-compose.yml                            # Full local stack: postgres, extractor, api, web
├── render.yaml                                   # Free-tier Render + Neon Blueprint
└── .github/workflows/
    ├── ci.yml                                    # .NET 10 tests, FastAPI pytest + 50-sample eval, Angular production build
    ├── mobile-deploy.yml                         # Parallel Android APK + iOS IPA + GitHub Release (`mobile-latest`)
    ├── android-apk.yml                           # Manual Android APK workflow
    └── ios-ipa.yml                               # Manual iOS IPA workflow
```

---

## Core Capabilities

- **Family Care Circle, Digest & Consent Gating:** Manage profiles for parents or relatives with explicit grant/revoke `ConsentRecord` roles (`patient`, `caregiver`, read-only `viewer`), immutable `AuditLog` entries, caregiver missed-dose digests, and notification acknowledgment receipts.
- **AI Talk-to-Log, Rx Diff & Pre-Visit Brief:** Speak or type natural language (`MedChatAssistantModalComponent`) to log doses, extract lab vitals (BP, blood sugar, weight), scan medicine photos, compare active salt changes across prescriptions (`/rx/diff`), and generate printable **Pre-Visit Doctor Briefs** (`/insights/pre-brief`) — always gated by deterministic non-advisory guardrails and human confirmation.
- **Grounded Prescription Verification & Duplicate Guard:** Upload photos/PDFs/text, compare extracted strengths/schedules side-by-side against HMAC-signed originals and source snippets, inspect pill appearance metadata, and prevent duplicate active medicines.
- **Offline-First Sync Queue & Standalone Mode:** `OfflineSyncService` queues dose actions and vitals logs locally during network drops, replays them automatically on reconnect, and surfaces conflicts cleanly — alongside full Standalone Phone Mode for backend-free local usage.
- **Native Lock-Screen Alarms & Spoken Voice Reminders:** Schedules up to 60 rolling exact alarms across a 14-day window (`@capacitor/local-notifications`), launches a dedicated full-screen Android lock-screen alarm UI (`PillAlarmActivity` featuring privacy-safe text and custom reminder artwork, resilient across device reboots via `PillAlarmBootReceiver`), and speaks dose cues aloud via Android `PillVoiceService` / iOS `AVSpeechSynthesizer`.
- **Health Vitals Log, Streaks & Emergency Medical Card:** Track Blood Pressure (Sys/Dia), Blood Sugar (Fasting / After Meal / Random), and Weight with crisp mobile & desktop cards, track adherence streaks, share status via WhatsApp, and keep an always-ready Emergency Medical Card.
- **8 Languages + Senior Mode:** UI and spoken reminders localized in **English, Gujarati (`ગુજરાતી`), Hindi (`हिन्दी`), Marathi (`मराठी`), Tamil (`தமிழ்`), Bengali (`বাংলা`), Spanish (`Español`), and French (`Français`)**, paired with high-contrast large controls in Senior Mode.
- **Self-Hosted OTA Live Updates:** Native Android & iOS builds sync web bundle updates automatically from Nginx (`/ota/version.json` & `/ota/bundle.zip`) via `@capgo/capacitor-updater` (`AppUpdateService`) and notify users when a newer native APK is published.

---

## Live Google OAuth Setup

PillPal supports real Google account redirects (`https://accounts.google.com/o/oauth2/v2/auth`) across Web and Mobile:
- **Web (no backend secret):** Uses `response_type=id_token` returning to `${window.location.origin}/`.
- **Android & iOS (`com.pillpal.familyapp://oauth/callback`) / Backend PKCE:** Uses `response_type=code` + `S256` PKCE via system browser (`@capacitor/browser` + `@capacitor/app`) and exchanges the code either directly or through `/api/v1/auth/sso/google` (with `/api/v1/auth/sso/mobile-bounce` for Web client redirects).

Configure `GOOGLE_OAUTH_CLIENT_ID` in [app/src/environments/google-oauth.config.ts](app/src/environments/google-oauth.config.ts), or set `PillPal__GoogleClientId` / `PillPal__GoogleClientSecret` on the API service.

---

## Unified REST API (`/api/v1`)

| Group | Endpoints |
| :--- | :--- |
| **Auth, Identity & Updates** | `POST /auth/register`, `POST /auth/login`, `POST /auth/verify-email`, `POST /auth/resend-verification`, `GET /auth/sso/config`, `GET /auth/sso/mobile-bounce`, `POST /auth/sso/{provider}`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET/PATCH /auth/me`, `GET /auth/logins`, `DELETE /auth/account`, `GET /app/version` |
| **Profiles, Consent & Digest** | `POST/GET /persons`, `PATCH /persons/{personId}`, `GET/POST /persons/{personId}/members`, `POST /persons/{personId}/consents`, `POST /persons/{personId}/consents/{granteeUserId}/revoke`, `GET /persons/{personId}/audit-logs`, `POST /persons/{personId}/caregiver-digest` |
| **Prescriptions & Meds** | `POST /persons/{personId}/prescriptions/upload`, `POST /persons/{personId}/prescriptions/manual`, `GET /persons/{personId}/prescriptions`, `POST /prescriptions/{prescriptionId}/confirm`, `POST /prescriptions/{prescriptionId}/confirm-chat`, `DELETE /prescriptions/{prescriptionId}/draft`, `GET /persons/{personId}/prescriptions/{prescriptionId}/diff`, `GET /persons/{personId}/medications`, `PATCH /medications/{medId}`, `GET /blobs/{blobId}` |
| **AI Assistant & Insights** | `POST /persons/{personId}/assistant/chat`, `POST /persons/{personId}/assistant/photo`, `POST /persons/{personId}/assistant/commit-log`, `GET /persons/{personId}/insights` |
| **Doses, Vitals & Refills** | `GET /persons/{personId}/doses`, `POST /doses/{doseId}/action`, `POST /medications/{medId}/refill`, `GET/POST /persons/{personId}/vitals`, `DELETE /vitals/{vitalId}`, `GET/POST /persons/{personId}/appointments`, `PATCH /appointments/{appointmentId}`, `GET /notifications`, `POST /notifications/{notificationId}/read`, `POST /notifications/{notificationId}/acknowledge`, `POST /scheduler/tick` |
| **History & Safety** | `GET /persons/{personId}/history`, `POST /safety/check`, `GET /health` |
| **FastAPI Extractor Service** | `GET /health`, `POST /api/v1/extract`, `POST /api/v1/assistant/parse`, `POST /api/v1/assistant/parse-photo`, `POST /api/v1/rx/diff`, `POST /api/v1/insights/pre-brief` |

---

## Local Development & Verification

### Option A: Full Stack with Docker Compose
```powershell
docker compose up --build
```
Starts PostgreSQL (`5432`), Extractor (`8000`), ASP.NET Core API (`5000`), and Nginx Web + OTA host (`4200`).

### Option B: Run Services Individually

#### 1. FastAPI Extractor
```powershell
cd extractor
.\.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Run tests & 50-sample eval:
```powershell
.\.venv\Scripts\pytest -v
.\.venv\Scripts\python -m eval.run_eval
```

#### 2. ASP.NET Core 10 API
```powershell
dotnet run --project api\PillPal.Api\PillPal.Api.csproj
```
Run backend integration tests:
```powershell
dotnet test api\PillPal.Tests\PillPal.Tests.csproj -c Release
```

#### 3. Ionic / Angular App (Web & Capacitor Sync)
```powershell
cd app
npm ci
npm start              # http://localhost:4200 (proxies /api -> localhost:5000)
npm run cap:sync       # Production build + sync Android & iOS Capacitor assets
```

---

## Cloud Deployment (Railway + Portable Docker / Free Render + Neon)

PillPal supports **SQLite** locally and **PostgreSQL** (`DATABASE_URL` or `ConnectionStrings:DefaultConnection`) in production with portable containers (`api/Dockerfile`, `extractor/Dockerfile`, `app/Dockerfile`, and `docker-compose.yml`):

1. **Railway Services (4 services):**
   - **PostgreSQL:** Exposes `DATABASE_URL`.
   - **Extractor** (`Root Directory: extractor`, builds `extractor/Dockerfile`): Optional AI keys `PILLPAL_OPENAI_API_KEY` and/or `PILLPAL_GEMINI_API_KEY` (default model `PILLPAL_GEMINI_MODEL=gemini-2.0-flash`).
   - **API** (`Root Directory: api`, builds `api/Dockerfile`, mount Volume at `/data/blobs`): Set `DATABASE_URL`, `PillPal__SecretKey`, `PillPal__ExtractionServiceUrl`, `PillPal__BlobDir=/data/blobs`, `PillPal__GoogleClientId`, `PillPal__GoogleClientSecret`, and `PillPal__AllowedOrigins`.
   - **Web** (`Root Directory: app`, builds `app/Dockerfile`): Serves the Angular web app plus `/ota/version.json` and `/ota/bundle.zip`.
2. **Connect Web & Mobile Builds:**
   - Set `DEFAULT_API_BASE_URL` in [app/src/environments/google-oauth.config.ts](app/src/environments/google-oauth.config.ts) to your live API URL and push to `main` so CI rebuilds Web, Android `.apk`, and iOS `.ipa`.
3. **Free Tier (`$0`: Neon PostgreSQL + Render Blueprint):**
   - Use [render.yaml](render.yaml) in Render Blueprints paired with a free PostgreSQL database at [neon.tech](https://neon.tech).

---

## Mobile Builds (Android APK & iOS IPA)

Every push to `main` runs **Deploy PillPal Mobile (Android & iOS)** (`mobile-deploy.yml`) to compile both mobile packages and publish them to the [`mobile-latest` release](https://github.com/kuldipmehta/PillPal/releases/tag/mobile-latest):

- **Android APK:** [`PillPal-android-debug.apk`](https://github.com/kuldipmehta/PillPal/releases/download/mobile-latest/PillPal-android-debug.apk) — Install directly on Android.
- **iOS IPA:** [`PillPal-unsigned.ipa`](https://github.com/kuldipmehta/PillPal/releases/download/mobile-latest/PillPal-unsigned.ipa) — Unsigned build; sideload with **Sideloadly** / **AltStore**, or open `app/ios/App/App.xcworkspace` in Xcode to sign and install.

### AI & OCR Prescription Reading Fallback Chain
When reading uploaded prescriptions, bottle labels, or lab reports, the extractor selects providers in order:
1. **OpenAI Vision** (`PILLPAL_OPENAI_API_KEY`) — strongest for cursive handwriting and complex scripts.
2. **Google Gemini Vision** (`PILLPAL_GEMINI_API_KEY`, default `gemini-2.0-flash`) — fast multimodal vision & structured extraction fallback.
3. **Tesseract OCR + Deterministic Rule Grounding** — built-in zero-cost offline fallback for clearly printed text and schedules; if nothing can be extracted safely, PillPal preserves the uploaded photo and opens the structured Add Medicine form.
