# PillPal — QA Test Plan, End-to-End Use Cases & Database Verification Guide

**Version:** 1.0  
**Scope:** PillPal Web App (Desktop & Mobile), Android APK, iOS IPA, .NET API (`PillPal.Api`), PostgreSQL Database, and Extraction Service  
**UI Modes Covered:** Adult (`adult`), Senior Simple / Elder (`elder`), Kids (`child`) · Light Mode & Obsidian Dark Mode  
**Languages Covered:** English (`en`), Gujarati (`gu`), Hindi (`hi`), plus fallback locales (`es`, `fr`, etc.)

---

## 1. Objectives & Testing Scope

Ensure PillPal works reliably end-to-end across patient onboarding, prescription ingestion (photo/PDF/text/voice/manual), dose scheduling around meal times, lock-screen voice alarms (Android & iOS), offline synchronization, inventory depletion & refill alerts, caregiver consent controls, clinical Doctor Reports, and PostgreSQL persistence.

### Core Modules Under Test
1. **Authentication & Account Lifecycle** (`Email`, `Google SSO`, `Email Verification`, `Forgot/Reset Password`, `Delete Account`, `Login History`)
2. **Profiles & Age-Tailored Modes** (`Adult`, `Senior Simple`, `Kids Mode`, `Text Size Scale 95%–140%`, `Meal Anchors`)
3. **Medicines & Prescriptions** (`Photo/PDF OCR Scan`, `Rx Diff`, `3-Step Guided Wizard`, `Duplicate Medicine Guard`, `Edit/Stop Medication`)
4. **Talk-to-PillPal Voice & Photo Assistant** (`Speech Verification`, `4-Row Plain Confirmation`, `Talk-to-Log Dose & Vitals`, `Lab Report Vitals Extraction`, `Safety Guardrail`)
5. **Today Routine & Daily Adherence** (`Next Dose First`, `Taken / Later 15m / Skip`, `Slot "Take All"`, `Day Streak`, `Vitals Log`)
6. **Offline Lock-Screen Alarms & Spoken Voice** (`Android AlarmManager Full-Screen + TTS`, `iOS 64-cap LocalNotifications`, `Offline Queue & Sync Replay`)
7. **Inventory, Notification Bell & Visits** (`Low/Empty/Course-Ended Stock Tiers`, `Bell Ack`, `Log Refill`, `Mark Course Done`, `Doctor Visits & Lab Tests`, `WhatsApp Refill List`)
8. **Family Care Circle & Consent** (`Invite Member`, `Patient/Caregiver/Viewer Roles`, `Consent Toggle`, `Audit Logs`)
9. **Doctor Visit Report & Insights** (`30-Day Adherence`, `AI Pre-Visit Smart Brief`, `CSV Export`, `Print Report`, `WhatsApp Summary`)
10. **Emergency Medical Card & Cross-Cutting Polish** (`1-Tap Call Contact`, `Dark/Light Mode`, `Header Bell`, `Multi-language`)

---

## 2. Test Environment & Database Setup

| Component | Cloud / Staging URL / Target | Local Dev / Docker |
| :--- | :--- | :--- |
| **Web Frontend** | Deployed static Render URL (`pillpal-web`) | `http://localhost:4200` (`ng serve`) |
| **REST API** | Render (`pillpal-api`), base `/api/v1` | `http://localhost:5000` (Docker) or `https://localhost:5001` |
| **Database** | PostgreSQL (`DATABASE_URL` with `sslmode=require`) | Docker `localhost:5432`, DB `pillpal`, User `pillpal`, Pass `pillpal_dev_password` |
| **Android Build** | GitHub Action `pillpal-debug-apk` (`app-debug.apk`) | Capacitor Android Studio build |
| **iOS Build** | GitHub Action `ios-ipa` / TestFlight | Capacitor Xcode build |

### Safety Rules for QA Database Testing
- Always connect pgAdmin / DBeaver / `psql` with **SSL Mode = `Require`** for cloud databases.
- Use a dedicated **QA branch** (Neon Branch) or a **read-only role** (`pillpal_tester`) when verifying production-like environments so E2E CRUD tests never alter real patient records.
- In raw PostgreSQL queries, always wrap EF Core **PascalCase** table and column names in double quotes (e.g., `SELECT * FROM "Users";`).

---

## 3. Roles & Permissions Matrix

| Capability | Owner (`patient`) | Caregiver (`caregiver`) | Viewer (`viewer`) |
| :--- | :---: | :---: | :---: |
| Switch between `Child / Adult / Elder` & `Text Scale` | Yes | Only if consented | **No (Blocked)** |
| Add/Scan Prescriptions, Refills, Appointments, Meals | Yes | Only if consent = `true` | **No (UI hidden + 403 API)** |
| Mark Doses `Taken` / `Snooze` / `Skip` & Log Vitals | Yes | Only if consent = `true` | **No (View-Only Summary)** |
| Grant / Revoke Family Consent | Yes | **No** | **No** |
| View Today, Refill Status, Doctor Report, Emergency Card | Yes | Only if consent = `true` | Only if consent = `true` |
| Send Missed-Dose Family Digest / Call Patient | Yes | Yes (with consent) | Yes (View-Only Summary card) |

---

## 4. End-to-End Business Use Cases

### UC-01: User Registration, Email Verification, Google SSO & Password Reset
- **Actors:** New Patient or Family Admin
- **Main Flow:**
  1. Open PillPal Login screen -> Switch segmented tab between `Sign In` and `Create Account`.
  2. Register with Full Name, Email, Password (>= 8 chars). Verify verification pending UI appears and verification email/link activates `EmailVerified = true` via `POST /api/v1/auth/verify-email`.
  3. Sign in with verified credentials (`POST /api/v1/auth/login`) -> Auto-creates starter `Person` profile and `CareCircle` if none exist.
  4. Test `Forgot password?` -> `POST /api/v1/auth/forgot-password` -> Open `?reset_token=...` -> `Save New Password` -> Sign in with new password.
  5. Test Google Sign-In (`POST /api/v1/auth/sso/google`) on Web & Mobile.
- **DB Check:** Verify row in `"Users"` (`"EmailVerified"`, `"AuthProvider"`, `"LastLoginAt"`, `"PreviousLoginAt"`) and auto-created `"Persons"` + `"CareCircles"`.

### UC-02: First-Run Onboarding ("Who will use PillPal?") & Text Scaling
- **Actors:** Newly signed-in user or caregiver configuring a phone
- **Main Flow:**
  1. On a fresh profile (`headerMeds.length === 0`), verify `"Who will use PillPal on this phone?"` modal opens automatically.
  2. Tap **A child** (`child`), **An adult** (`adult`), and **An elder** (`elder`) -> Confirm option description speaks aloud via TTS when tapped.
  3. Drag **Text size slider** (`95%` to `140%`) -> Verify live preview (`Metformin · 1 tablet`) resizes dynamically.
  4. Tap **Continue** -> Calls `PATCH /api/v1/persons/{personId}` saving `ui_mode`, `senior_mode`, and `text_scale`.
  5. Verify UI updates immediately (e.g., 4-tab Adult vs 3-tab Senior vs 3-tab Kids layout) and persists across hard browser refresh / app restart.

### UC-03: Prescription Photo / PDF Scanning & Handwritten Verification
- **Actors:** Patient or Caregiver (`adult` / `senior` zero-reading camera shortcut)
- **Main Flow:**
  1. Open `+ Add` sheet (center `+` on mobile / `+ Add Medicine` sidebar) -> Choose **Scan Prescription Photo / PDF**.
  2. Upload a printed Rx photo (or PDF / handwritten sample). API runs `POST /api/v1/persons/{personId}/prescriptions/upload`.
  3. Verify draft prescription opens showing original Rx image/OCR text on left, confidence badge `%`, `Matches Rx` / `Needs check` chips, and AI **What Changed?** diff card if prior meds exist.
  4. If blurred/low-confidence handwriting fails full extraction, verify **Fix with Voice/Chat** fallback button opens Talk-to-PillPal with OCR text attached.
  5. Edit any field -> Tap **Confirm & Start Reminders** (`POST /api/v1/prescriptions/{id}/confirm`) -> Confirm doses generate in `"DoseEvents"`.

### UC-04: 3-Step Guided Manual Medicine Wizard & Duplicate Guard
- **Actors:** Patient or Caregiver
- **Main Flow:**
  1. Open `Medicines` -> `Add medicine` (or `+ Add` -> `Enter Manually`).
  2. **Step 1 (Medicine):** Enter Medicine Name + Strength (`500 mg`), select visual Medicine Type tile (`Tablet`, `Capsule`, `Syrup`, `Drops`, `Injection`, `Inhaler`), pick Pill Color & Shape. Verify duplicate warning appears if an active med with the same name already exists.
  3. **Step 2 (Timing):** Select `Morning`, `Afternoon`, `Night` + Food Timing (`Before food`, `After food`, `With food`, `Any time`). Verify live **"Reminders at ..."** calculates exact offsets around profile meal anchors (`Breakfast ± offset`, etc.).
  4. **Step 3 (Days & Stock):** Pick quick day preset (`5d`, `10d`, `15d`, `30d`, `Ongoing`), Per Dose units, Total Quantity. Toggle **"Show all fields on 1 screen"** to verify parity.
  5. Tap **Save & start reminders** (`POST /api/v1/persons/{personId}/prescriptions/manual`).

### UC-05: Talk-to-PillPal Voice / Photo Assistant & Safety Guardrail
- **Actors:** Any non-viewer user (especially Elder / Voice-first users)
- **Main Flow:**
  1. Open Voice Assistant via Floating Mic, `+ Add -> Speak`, Senior `Speak` tab, or `Tap & Speak`.
  2. Tap **Speak** or choose an example chip: `"Add Pantocid 40 mg morning before food for 10 days"`.
  3. Verify Step 1 Voice Check shows recognized transcript + **Read back** speaker button -> Confirm.
  4. Verify Step 2 shows **Plain-Words 4-Row Confirmation Card** (`Medicine`, `When`, `Food`, `For`) and reads summary aloud.
  5. Tap **Change** to verify full field editor expands cleanly; tap **Yes, save** -> Medication & stock save (`confirm-chat`).
  6. Test Talk-to-Log phrase: `"I took morning medicine and BP 130/85"` -> Verify `pendingLogDraft` marks dose taken & saves vital reading (`POST /api/v1/persons/{personId}/assistant/commit-log`).
  7. Test Safety Guardrail phrase: `"Should I double my dose?"` -> Verify `blocked: true` safe refusal asking user to contact doctor/pharmacist.

### UC-06: Daily Routine Execution (Adult Mode)
- **Actors:** Adult Patient or Caregiver
- **Main Flow:**
  1. On `Today`, confirm **Next Dose** card sits at the top above the daily progress ring, showing drawn Pill SVG, time, food timing badge, **`I took it`**, **`Later (15 min)`**, and **`Skip`**.
  2. Tap **`I took it`** -> `POST /api/v1/doses/{doseId}/action` (`action: "taken"`). Verify progress `%` increments, `"Medications"."QuantityRemaining"` decrements by `DoseUnitsPerIntake`, and tactile feedback fires on mobile.
  3. Test **`Later (15 min)`** (`action: "snooze"`) -> Verify `SnoozedUntil` updates ~15m forward.
  4. Test **Slot `Take All`** inside Morning / Afternoon / Night pill-box card when >= 2 actionable doses exist -> All slot doses mark Taken cleanly.
  5. Log Vitals (`BP`, `Blood Sugar`, `Weight`) -> Verify `latestVital` updates & persists in `"VitalReadings"`.

### UC-07: Senior Simple Mode (Elder Accessibility & Zero-Reading Flow)
- **Actors:** Elder Patient (`ui_mode = "elder"`)
- **Main Flow:**
  1. Verify layout switches cleanly to **Senior Simple Mode**:
     - Header shows Profile Greeting + **1-tap `Call [Contact]`** red button (dials `User.EmergencyContactPhone` or opens Emergency Card if blank).
     - Bottom navigation shows ONLY **3 large tabs (`Today | Speak | Family`)**.
  2. Verify main screen focuses on **1 single dose at a time** inside high-contrast dark-emerald card: Time Slot, Large Drawn Pill SVG in white tile, Drug Name + Strength, Food rule, oversized **`Yes, I took it`**, **`Read aloud`**, **`Later`**, `done` / `left today` counts, and Next preview strip.
  3. Verify Zero-Reading Camera (**Take Photo of Medicine/Paper**) & Mic (**Tap & Speak**) tiles launch Scan Rx & Voice Assistant cleanly.
  4. Verify zero raw untranslated keys appear (especially `Next due` when waiting for an upcoming window).

### UC-08: Kids Mode (Child Profile & Parent Confirmation Lock)
- **Actors:** Parent & Child (`ui_mode = "child"`)
- **Main Flow:**
  1. Select Child mode in Onboarding / Mode Picker (`ui_mode = "child"`).
  2. Verify Kids layout shows pill mascot greeting (`Hi [Name]! Time for your medicine`), large illustrated Spoon (`syrup`) or Pill with unit count (`×1`), purple **`Done! Get my star`** button, **7-day Star Week** chart, and 3-tab bottom bar (`My medicine | Stars | Talk`).
  3. **Quick-tap test (Safety Lock):** Tap **`Done! Get my star`** briefly (< 0.9s) and release -> Verify dose is **NOT** marked taken and helper toast prompts parent to **hold for 1 second**.
  4. **Long-press test (Parent Confirm):** Press and hold **`Done! Get my star`** for ~1 second until progress bar fills -> Dose marks `taken`, star toast appears, and today's star fills gold on `"My star week"`.
  5. Tap top-right **`🔒 Parent`** button -> Mode & Text-Size switcher opens so parent can switch modes safely.

### UC-09: Lock-Screen Offline Alarms, Multi-Dose Grouping & Offline Sync
- **Actors:** Android / iOS Mobile Tester
- **Main Flow:**
  1. Ensure notifications permission granted (plus Android `Alarms & reminders`, `Full-screen intent`, and `Unrestricted Battery`).
  2. Tap **Test Alarm** / `Ring in 1 min` (`10s` native countdown on Android/iOS) and **immediately lock the phone screen**.
  3. After ~10s, verify PillPal lock-screen alarm wakes screen, plays PillPal ring/voice readout directly in chosen language (`English`, `Gujarati`, `Hindi`), without leaking sensitive drug names in privacy-safe notification title if configured.
  4. When 2+ medicines share the same meal slot (e.g., `8:30 AM` before food), verify combined multi-medicine notification / spoken list triggers cleanly.
  5. Tap **Taken** or **Snooze** directly from Lock Screen while **Airplane Mode (Offline)** is ON -> Unlock app later, turn network ON -> Verify queued action replays cleanly via `POST /api/v1/doses/{id}/action` without duplicate stock deduction!
  6. Test Talking Full-Screen Web Overlay: test **`I took it`**, **`10 min later`**, **`Say "Done"`** voice command, and verify caregiver escalation note (`If no answer in 30 min, [Name] gets notified`).

### UC-10: Refills, Stock Alerts Bell & Upcoming Visits
- **Actors:** Patient or Caregiver
- **Main Flow:**
  1. Reduce a medicine's `QuantityRemaining` to `<= DoseUnitsPerIntake` or `< 5 days` supply.
  2. Verify Header **Notification Bell** badge count increments; opening bell drawer shows tiered alert (`Out of stock`, `Last dose`, `Course ended with stock left`, `Runs out in N days`).
  3. On `Refills & Visits` tab, confirm top summary KPI chips (`Low Stock` & `Upcoming Visits`), thin colored progress bar, **Share Refill List on WhatsApp**, **Log Refill (`+30`)**, and **Mark Course Completed**.
  4. Add a `Doctor Visit` and a `Lab Test` -> Verify Calendar Date Badge (`MMM / dd`) renders correctly and persists in `"AppointmentsAndTests"`.

### UC-11: Family Care Circle, Consent Controls & Audit Trail
- **Actors:** Owner (`patient`), Invited Caregiver (`caregiver`), Invited Viewer (`viewer`)
- **Main Flow:**
  1. As `patient`, invite Account B as `caregiver` (`daughter`) and Account C as `viewer` (`son`).
  2. Before granting consent, sign in as Account B -> Verify Account B **cannot** access `patient` data until `patient` flips consent toggle **ON** (`POST /api/v1/persons/{id}/consents`).
  3. Sign in as Account C (`viewer`) -> Verify read-only badge (`View only`), Call/Send Reminder caregiver summary, and confirm Edit/Add/Refill/Mark Taken controls are hidden (and direct API `POST`/`PATCH` returns `403`).
  4. Revoke consent (`.../consents/{userId}/revoke`) -> Access stops immediately.
  5. Check `"AuditLogs"` section on `Family` tab -> Confirm every invite, consent toggle, medication edit, and dose action is logged accurately.

### UC-12: Doctor Visit Report, AI Pre-Visit Brief & Data Export
- **Actors:** Patient, Caregiver, or Doctor reviewing screen
- **Main Flow:**
  1. Open `Doctor Report` tab (Desktop sidebar or Mobile `Family -> Doctor`).
  2. Verify 3 metric cards (`30d Adherence %`, `Taken / Skipped`, `Missed`) with mini progress tracks accurately match `"DoseEvents"` in last 30 days.
  3. Verify **AI Pre-Visit Smart Brief** displays weak-slot insight and **WhatsApp Share** works cleanly in both Light & Dark Mode.
  4. Test **Export CSV** (valid `.csv` download with dates, drugs, status) and **Print Report** (print stylesheet hides `.no-print` chrome).
  5. Test **Emergency Medical Card** (shows Blood Group, City, Emergency Contact, 1-tap `Call Now`, Active Meds, WhatsApp Emergency Share).

---

## 5. End-to-End PostgreSQL Verification Queries

```sql
-- 1. Verify User Onboarding & Last Login Metadata
SELECT "Id", "Email", "FullName", "EmailVerified", "AuthProvider", "LastLoginAt"
FROM "Users" ORDER BY "CreatedAt" DESC LIMIT 10;

-- 2. Verify Person Profile Modes, Text Scale & Meal Anchors
SELECT "Id", "DisplayName", "UiMode", "SeniorMode", "TextScale",
       "BreakfastTime", "LunchTime", "DinnerTime", "BeforeFoodOffsetMinutes", "AfterFoodOffsetMinutes"
FROM "Persons" ORDER BY "CreatedAt" DESC;

-- 3. Verify Prescriptions & Extracted Medications + Visual Look
SELECT p."SourceType", p."Status" AS "RxStatus", m."DrugNameAsWritten", m."Strength",
       m."Form", m."Frequency", m."Quantity", m."QuantityRemaining", m."PillColor", m."PillShape", m."Status" AS "MedStatus"
FROM "Medications" m
LEFT JOIN "Prescriptions" p ON p."Id" = m."PrescriptionId"
ORDER BY m."CreatedAt" DESC;

-- 4. Verify Dose Events & Stock Sync Integrity
SELECT "PlannedAt", "SnoozedUntil", "Status", "ActedAt", "Note"
FROM "DoseEvents" ORDER BY "PlannedAt" DESC LIMIT 30;

-- 5. Verify Consent & Care Circle Access Enforcement
SELECT cc."PatientId", m."UserId", m."Role", m."RelationshipLabel", c."Active" AS "ConsentActive", c."RevokedAt"
FROM "CareCircleMembers" m
JOIN "CareCircles" cc ON cc."Id" = m."CareCircleId"
LEFT JOIN "ConsentRecords" c ON c."PatientId" = cc."PatientId" AND c."GranteeUserId" = m."UserId";

-- 6. Verify Refills, Appointments, Vitals & Audit Trail
SELECT * FROM "RefillRecords" ORDER BY "RefilledAt" DESC LIMIT 10;
SELECT * FROM "AppointmentsAndTests" ORDER BY "ScheduledAt" ASC;
SELECT * FROM "VitalReadings" ORDER BY "RecordedAt" DESC LIMIT 15;
SELECT "Action", "EntityType", "ActorUserId", "CreatedAt" FROM "AuditLogs" ORDER BY "CreatedAt" DESC LIMIT 25;
```

---

## 6. Cross-Cutting UI, Theme & Regression Checklist

- [ ] **No Fixed Overlay Collisions:** Bottom `+ Add` sheet opens completely *above* the mobile bottom tab bar; floating Voice Mic button hides whenever any modal, drawer, or sheet is open.
- [ ] **Light & Obsidian Dark Mode Parity:** Zero white-on-white or unreadable text in AI Pre-Visit Brief, WhatsApp share cards, Add Sheet, Settings panel, Senior Mode, or Kids Mode.
- [ ] **Responsive Breakpoints:** Test `360x800` (small Android), `390x844` (iPhone 14), `430x932` (Pixel/Pro Max), `768x1024` (tablet), and `1280x800` / `1440x900` (Desktop). Confirm `"Afternoon"` and meal time inputs do not clip.
- [ ] **Multilingual Check:** Switch `English`, `ગુજરાતી (gu)`, `हिन्दी (hi)` -> Confirm zero raw keys (`nextDue`, `wizardStep1`, etc.) and TTS reads in matching locale.
- [ ] **Collapsing Safety Banner:** Top `.pp-top-safety` collapses cleanly on tap and persists state across reload.

---

## 7. Standard Bug Report Template

```markdown
**Bug ID:** BUG-XXX
**Test Case ID:** TC-XXX
**Severity / Priority:** Blocker / Critical / Major / Minor
**Environment:** (e.g., Android 14 APK v1.0.XX / Web Chrome 1280px / Dark Mode / Gujarati / Elder Mode)
**Preconditions:** (Account role, medicines configured, online/offline state)
**Steps to Reproduce:**
1. ...
2. ...
**Expected Result:** ...
**Actual Result:** ...
**DB Query / API Status Observed:** (HTTP status, console error, or SQL row snapshot)
**Attachments:** Screenshot / Screen Recording / Logcat
```
