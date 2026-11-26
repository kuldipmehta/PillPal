# PillPal — Family Medicine Routine & Refill Helper

PillPal is a worldwide **Android, iOS, and Web** family medicine reminder and record-keeping app built across **5 completed modules** using **ASP.NET Core (.NET 10)**, **FastAPI (Python)**, and **Ionic 8 / Angular 18 / Capacitor 6**.

> **Safety Boundary:** PillPal is strictly a reminder and record-keeping tool. It never provides dosing advice, drug-interaction claims, or diagnoses. The original prescription remains the source of truth, and no reminder activates until a human confirms it.

## Modules Implemented
1. **Module 1 — Identity, Care Circle, Consent & App Shell (`api/`, `app/`):** Email/password + Google (Gmail), Microsoft 365 & Apple SSO, Patient profiles, Care Circle roles (`patient`, `caregiver`, `viewer`) gated by explicit `ConsentRecord`, immutable `AuditLog`, Senior Mode, and early offline alarm checks.
2. **Module 2 — Prescription Upload, Signed Storage, AI Extraction & Grounding (`extractor/`, `api/`, `app/`):** Photo/PDF/text extraction, deterministic rule checks, source-snippet grounding, expiring HMAC-signed blob URLs, and side-by-side human verification.
3. **Module 3 — Daily Dose Queue & Offline Phone Alarms (`api/`, `app/`):** Timezone-aware dose generation, `Taken` / `Snooze` / `Skip`, Senior Mode voice readout, and rolling-60 Capacitor `LocalNotifications` scheduler (safe under iOS's 64-notification cap + Android 12+ exact-alarm settings).
4. **Module 4 — Refills, Appointments & Caregiver Alerts (`api/`, `app/`):** Pill-count countdown (`days_until_refill`), refill restock logging, doctor/lab reminders, and background missed-dose/low-refill alerts without drug names on lock screens.
5. **Module 5 — Doctor Visit History, Safety Guardrails & 50-Sample Eval (`api/`, `extractor/eval/`, `app/`):** 30-day adherence summary + CSV/Print export, deterministic non-advisory/emergency rule engine, and 50-sample extraction evaluation harness.
6. **Standalone Android APK Support (`app/android/`, `.github/workflows/android-apk.yml`):** Built-in Standalone Offline Phone Mode so the APK runs independently on Android without a server, plus GitHub Actions cloud APK generation (`pillpal-debug-apk`).
