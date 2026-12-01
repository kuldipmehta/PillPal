# PillPal — Family Medicine Routine & Refill Helper

[![PillPal CI](https://github.com/kuldipmehta/PillPal/actions/workflows/ci.yml/badge.svg)](https://github.com/kuldipmehta/PillPal/actions/workflows/ci.yml)
[![Deploy PillPal Mobile (Android & iOS)](https://github.com/kuldipmehta/PillPal/actions/workflows/mobile-deploy.yml/badge.svg)](https://github.com/kuldipmehta/PillPal/actions/workflows/mobile-deploy.yml)
[![Latest Mobile Release](https://img.shields.io/github/v/release/kuldipmehta/PillPal?include_prereleases&label=Android%20APK%20%26%20iOS%20IPA)](https://github.com/kuldipmehta/PillPal/releases/tag/mobile-latest)

PillPal is a cross-platform **Android, iOS, and Web** family medicine reminder and record-keeping application built with **Ionic 8 + Angular 18 + Capacitor 6**, **ASP.NET Core (.NET 10)**, and **Python FastAPI**.

> **Safety Boundary:** PillPal is strictly a reminder and record-keeping tool. It never gives medical advice, dosing changes, drug-interaction claims, or diagnoses. The original prescription remains the source of truth, and no dose reminder becomes active until a human verifies and confirms it.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Mobile & Web App (Ionic 8 / Angular 18 / Capacitor 6)"]
        UI["UI Shell & Tabs (Today, Rx, Refills, Family, Doctor)"]
        API["PillPalApiService (Unified Client)"]
        OAuth["OAuthService (Google PKCE / id_token)"]
        Offline["StandaloneStoreService (Offline Phone DB)"]
        Native["Capacitor Native Bridge (LocalNotifications 60-Slot Window + Native TTS Voice + Browser)"]
        UI --> API
        UI --> OAuth
        API -->|"Online Mode"| Backend
        API -->|"Standalone Phone Mode"| Offline
        UI --> Native
    end

    subgraph ExtAuth["External Identity"]
        Google["Google OAuth 2.0 (accounts.google.com)"]
        OAuth -->|"Chrome Custom Tabs / Safari / Web"| Google
    end

    subgraph Backend["ASP.NET Core 10 Minimal API (api/PillPal.Api)"]
        Endpoints["PillPalEndpoints.cs (Unified /api/v1 Routes)"]
        AuthSvc["AuthTokenService & ExternalSsoService"]
        AccessSvc["CareAccessService & Consent + AuditLog"]
        RxSvc["PrescriptionServices & MedicationRuleValidator"]
        SchedSvc["DoseSchedulerService & Background Worker"]
        SafetySvc["SafetyGuardrailService (Non-Advisory / Emergency Filter)"]
        Storage["SQLite (PillPalDbContext) + HMAC Signed Blobs"]

        Endpoints --> AuthSvc
        Endpoints --> AccessSvc
        Endpoints --> RxSvc
        Endpoints --> SchedSvc
        Endpoints --> SafetySvc
        AccessSvc --> Storage
        RxSvc --> Storage
        SchedSvc --> Storage
    end

    subgraph Extractor["AI Prescription Extractor (extractor/)"]
        FastAPI["FastAPI Service (/extract)"]
        Parser["OCR & Rule Grounding (extraction.py + validation.py)"]
        Eval["50-Sample Accuracy & Safety Eval (eval/run_eval.py)"]
        FastAPI --> Parser
    end

    RxSvc -->|"Multipart / OCR Text"| FastAPI
```

---

## Prescription Grounding & Offline Alarm Workflow

```mermaid
sequenceDiagram
    actor Caregiver
    participant App as Mobile/Web App
    participant API as ASP.NET Core API
    participant Ext as FastAPI Extractor
    participant Device as Phone OS Alarms & TTS

    Caregiver->>App: Upload prescription photo / PDF / text
    App->>API: POST /api/v1/persons/{id}/prescriptions/upload
    API->>API: Store original file + generate expiring HMAC URL
    API->>Ext: Extract medications & source snippets
    Ext-->>API: Draft schedule + field provenance + confidence
    API-->>App: Draft PrescriptionDto (NeedsConfirmation = true)
    Caregiver->>App: Compare side-by-side against original & edit fields
    Caregiver->>App: Tap "Confirm & Activate Schedule"
    App->>API: POST /api/v1/prescriptions/{id}/confirm
    API->>API: Generate timezone-aware DoseEvents + AuditLog
    API-->>App: Active medications & schedule times
    App->>Device: Schedule up to 60 one-shot exact alarms (<64 iOS cap), rebuilt on every app open
    Note over Device: Privacy-safe lock screen text (no drug names)
```

---

## Repository Structure

```text
PillPal/
├── api/
│   ├── PillPal.Api/
│   │   ├── Contracts/PillPalDtos.cs         # Unified request/response DTOs
│   │   ├── Endpoints/PillPalEndpoints.cs    # Unified /api/v1 Minimal API routes (batched queries + CSV escaping)
│   │   ├── Data/PillPalDbContext.cs         # EF Core SQLite schema & indexes
│   │   ├── Models/Entities.cs               # Domain entities (User, Person, CareCircle, Consent, Prescription, DoseEvent)
│   │   ├── Options/PillPalOptions.cs        # Configuration & OAuth settings
│   │   ├── Services/
│   │   │   ├── AuthAndAccessServices.cs     # JWT auth, Google/OIDC PKCE exchange, consent gating, audit trail
│   │   │   ├── PrescriptionServices.cs      # Signed local blob storage, extractor client, rule validator
│   │   │   ├── DoseSchedulerService.cs      # Timezone-aware dose generation, missed grace check, refill countdown
│   │   │   └── SafetyGuardrailService.cs    # Deterministic non-advisory & emergency message blocker
│   │   ├── Program.cs                       # App host, CORS, auth, background dose scheduler
│   │   └── appsettings.json
│   └── PillPal.Tests/                       # xUnit integration tests across auth, Rx grounding, doses & safety
│
├── extractor/
│   ├── app/
│   │   ├── main.py                          # FastAPI service (/health, /extract)
│   │   ├── schemas.py                       # Pydantic extraction contracts
│   │   └── services/
│   │       ├── extraction.py                # Deterministic + OpenAI Vision extraction
│   │       └── validation.py                # Frequency normalization & snippet validation
│   ├── eval/run_eval.py                     # 50-sample / 100-medication evaluation benchmark
│   └── tests/test_extractor.py
│
├── app/
│   ├── src/
│   │   ├── main.ts                          # Ionic + Angular bootstrap
│   │   ├── global.scss                      # Responsive mobile/desktop styles + Senior Mode scale
│   │   ├── environments/google-oauth.config.ts # Optional baked-in Google OAuth Client ID
│   │   └── app/
│   │       ├── core/i18n/translations.ts    # 8 languages (EN, Gujarati, Hindi, Marathi, Tamil, Bengali, ES, FR)
│   │       ├── core/services/
│   │       │   ├── pillpal-api.service.ts   # Unified API + offline dispatch client
│   │       │   ├── standalone-store.service.ts # Full on-device offline DB & parser
│   │       │   ├── oauth.service.ts         # Live Google OAuth (Web id_token + Mobile PKCE via Capacitor Browser/App)
│   │       │   ├── offline-alarm.service.ts # Rolling-60 Capacitor LocalNotifications & Native TextToSpeech
│   │       │   └── app-config.service.ts    # Server URL & Standalone mode settings
│   │       └── pages/                       # today, prescriptions, refills, history
│   ├── android/                             # Capacitor 6 Android native project (AndroidManifest + Gradle)
│   ├── ios/                                 # Capacitor 6 iOS workspace & Podfile
│   └── capacitor.config.ts
│
└── .github/workflows/
    ├── ci.yml                               # .NET tests, FastAPI pytest + 50-sample eval, Angular production build
    ├── mobile-deploy.yml                    # Parallel Android APK (Ubuntu) + iOS IPA (macOS) + GitHub Release
    ├── android-apk.yml                      # Manual Android APK build
    └── ios-ipa.yml                          # Manual iOS IPA build
```

---

## Core Capabilities

- **Family Care Circle & Consent Gating:** Owners manage profiles for parents or relatives with explicit grant/revoke `ConsentRecord` permissions (`patient`, `caregiver`, read-only `viewer`) and an immutable `AuditLog`.
- **Add Medicine Form:** Type the medicine name, tick Morning / Afternoon / Night and Before / After / With food; reminder times are shown instantly from the person's meal times and start immediately.
- **Grounded Prescription Verification:** Upload photos/PDFs/text, review extracted strengths/schedules side-by-side against the original source text and HMAC-signed preview, and require human confirmation before reminders activate.
- **Offline Alarms & Native Voice (Android & iOS):** Schedules up to 60 one-shot exact, wake-up alarms (one per upcoming dose time, 14-day window, rebuilt whenever the app opens or resumes) via `@capacitor/local-notifications` (safely below iOS's 64-notification cap) with privacy-safe lock screen text, plus native Android `TextToSpeech` and iOS `AVSpeechSynthesizer` voice readouts via `@capacitor-community/text-to-speech`.
- **8 Languages + Senior Mode:** UI and spoken reminders localized in **English, Gujarati (`ગુજરાતી`), Hindi (`हिन्दी`), Marathi (`मराठी`), Tamil (`தமிழ்`), Bengali (`বাংলা`), Spanish (`Español`), and French (`Français`)**, paired with high-contrast large controls in Senior Mode.
- **Standalone Offline Phone Mode:** Works directly on Android/iOS devices with on-device LocalStorage persistence and prescription text parsing when no backend server is configured.
- **Doctor Visit Summary:** 30-day adherence calculation, missed/taken/skipped breakdown, CSV export, and print-friendly layout.

---

## Live Google OAuth Setup

PillPal supports real Google account redirects (`https://accounts.google.com/o/oauth2/v2/auth`) across Web and Mobile:
- **Web (no backend secret):** Uses `response_type=id_token` returning to `${window.location.origin}/`.
- **Android & iOS (`com.pillpal.familyapp://oauth/callback`) / Backend PKCE:** Uses `response_type=code` + `S256` PKCE via system browser (`@capacitor/browser` + `@capacitor/app`) and exchanges the code either directly (iOS/Desktop client) or through `/api/v1/auth/sso/google` (with `/api/v1/auth/sso/mobile-bounce` for Web client redirects).

To enable instant 1-tap Google redirect, create an OAuth Client ID in Google Cloud Console, whitelist your redirect URI, and either set `GOOGLE_OAUTH_CLIENT_ID` in [app/src/environments/google-oauth.config.ts](app/src/environments/google-oauth.config.ts), configure `PillPal:GoogleClientId` / `GoogleClientSecret` in [api/PillPal.Api/appsettings.json](api/PillPal.Api/appsettings.json), or paste the Client ID in the app's login settings.

---

## Unified REST API (`/api/v1`)

| Group | Endpoints |
| :--- | :--- |
| **Auth & OAuth** | `POST /auth/register`, `POST /auth/login`, `GET /auth/sso/config`, `GET /auth/sso/mobile-bounce`, `POST /auth/sso/{provider}`, `POST /auth/forgot-password`, `GET /auth/me`, `DELETE /auth/account` |
| **Profiles & Consent** | `POST /persons`, `GET /persons`, `PATCH /persons/{id}`, `GET/POST /persons/{id}/members`, `POST /persons/{id}/consents`, `POST /persons/{id}/consents/{uid}/revoke`, `GET /persons/{id}/audit-logs` |
| **Prescriptions & Meds** | `POST /persons/{id}/prescriptions/upload`, `POST /persons/{id}/prescriptions/manual`, `GET /persons/{id}/prescriptions`, `POST /prescriptions/{id}/confirm`, `GET /persons/{id}/medications`, `PATCH /medications/{id}`, `GET /blobs/{blobId}` |
| **Doses & Refills** | `GET /persons/{id}/doses`, `POST /doses/{id}/action`, `POST /medications/{id}/refill`, `GET/POST /persons/{id}/appointments`, `PATCH /appointments/{id}`, `GET /notifications`, `POST /notifications/{id}/read`, `POST /scheduler/tick` |
| **History & Safety** | `GET /persons/{id}/history?days=30&export=csv`, `POST /safety/check`, `GET /health` |

---

## Local Development & Verification

### 1. FastAPI Extractor
```powershell
cd extractor
.\.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Run tests & 50-sample eval:
```powershell
.\.venv\Scripts\pytest -v
.\.venv\Scripts\python -m eval.run_eval
```

### 2. ASP.NET Core 10 API
```powershell
dotnet run --project api\PillPal.Api\PillPal.Api.csproj
```
Run backend integration tests:
```powershell
dotnet test api\PillPal.Tests\PillPal.Tests.csproj -c Release
```

### 3. Ionic / Angular App (Web & Capacitor Sync)
```powershell
cd app
npm ci
npm start              # http://localhost:4200 (proxies /api -> localhost:5000)
npm run cap:sync       # Production build + sync Android & iOS Capacitor assets
```

---

## Cloud Deployment (Railway + Portable Docker / Azure)

PillPal supports **SQLite** locally and **PostgreSQL** (`DATABASE_URL` or `ConnectionStrings:DefaultConnection`) in production with portable containers (`api/Dockerfile`, `extractor/Dockerfile`, `app/Dockerfile`, and `docker-compose.yml`), making it easy to start on **Railway** and migrate anytime to **Azure Container Apps**, **AWS**, or a **VPS**:

1. **Create a Railway Project** connected to this GitHub repository and add **4 services**:
   - **PostgreSQL** (managed Railway Postgres plugin — exposes `DATABASE_URL`).
   - **Extractor** (`Root Directory: extractor`, builds `extractor/Dockerfile`).
   - **API** (`Root Directory: api`, builds `api/Dockerfile`, mount a **Railway Volume** at `/data/blobs`), with environment variables:
     - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
     - `PillPal__SecretKey` = `<32+ char random secret>`
     - `PillPal__ExtractionServiceUrl` = `http://${{extractor.RAILWAY_PRIVATE_DOMAIN}}:8000` (or internal service URL)
     - `PillPal__BlobDir` = `/data/blobs`
     - `PillPal__GoogleClientId` / `PillPal__GoogleClientSecret`
     - `PillPal__AllowedOrigins` = `https://<your-web-domain>` (comma-separated, or `*`)
   - **Web** (`Root Directory: app`, builds `app/Dockerfile` — or host `app/` on Cloudflare Pages / Netlify).
2. **Connect Web & Mobile Builds to Railway:**
   - Set `DEFAULT_API_BASE_URL` in [app/src/environments/google-oauth.config.ts](app/src/environments/google-oauth.config.ts) to your Railway API URL (`https://<your-api>.up.railway.app`) and push to `main` so GitHub Actions rebuilds your Web, Android `.apk`, and iOS `.ipa` pointing to the centralized PostgreSQL database.
3. **Update Google Cloud Redirect URIs:**
   - Add `https://<your-web-domain>/` and `https://<your-api>.up.railway.app/api/v1/auth/sso/mobile-bounce` under **Authorized redirect URIs** in Google Cloud Console.

### Free Tier (`$0`: Neon PostgreSQL + Render Blueprint)
Prefer zero upfront billing? PillPal includes a [render.yaml](render.yaml) Blueprint that provisions `pillpal-extractor` (Docker Free), `pillpal-api` (Docker Free), and `pillpal-web` (Free Static Site) with zero credit card required:
1. Create a free database at [neon.tech](https://neon.tech) and copy its `postgresql://...?sslmode=require` connection string.
2. In [dashboard.render.com](https://dashboard.render.com), click **New -> Blueprint**, connect `kuldipmehta/PillPal`, and paste `DATABASE_URL` (from Neon) plus `PillPal__GoogleClientSecret` when prompted.
3. Set `DEFAULT_API_BASE_URL` in [app/src/environments/google-oauth.config.ts](app/src/environments/google-oauth.config.ts) to your `https://<pillpal-api>.onrender.com` URL and push to `main`.
4. Add `https://<pillpal-web>.onrender.com/` and `https://<pillpal-api>.onrender.com/api/v1/auth/sso/mobile-bounce` under **Authorized redirect URIs** in Google Cloud Console.

---

## Mobile Builds (Android APK & iOS IPA)

Every push to `main` runs **Deploy PillPal Mobile (Android & iOS)** (`mobile-deploy.yml`) to compile both mobile packages in the cloud and publish them to the [`mobile-latest` release](https://github.com/kuldipmehta/PillPal/releases/tag/mobile-latest):

- **Android APK:** [`PillPal-android-debug.apk`](https://github.com/kuldipmehta/PillPal/releases/download/mobile-latest/PillPal-android-debug.apk) — Install directly on Android.
- **iOS IPA:** [`PillPal-unsigned.ipa`](https://github.com/kuldipmehta/PillPal/releases/download/mobile-latest/PillPal-unsigned.ipa) — this file is **unsigned**, so opening it directly on an iPhone shows *"unsupported"*. Install it from a computer with **Sideloadly** / **AltStore** (they sign it with your Apple ID; free Apple IDs must re-sign every 7 days), or open `app/ios/App/App.xcworkspace` in Xcode on macOS to sign and install. For normal installs (TestFlight / App Store) an Apple Developer Program membership is required.

### Prescription photo reading
The extractor reads photos with **OpenAI Vision** when `PILLPAL_OPENAI_API_KEY` is set on the extractor service (best for handwriting), otherwise with free **Tesseract OCR** (works well for clearly printed prescriptions). If nothing can be read, the app keeps the photo and opens the Add Medicine form.
