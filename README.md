# RaktSetu

**One Voice. A Bridge to Life.**

RaktSetu is a voice-first, clinically verified emergency blood request coordination platform built for the **Scaler × Wispr Flow Hackathon**. Families speak, type, or forward an appeal in Indian English, Hindi, or Malayalam; **RaktGuard** turns unstructured text into validated clinical fields; the assigned hospital verifies the requisition before donor outreach; blood bank staff record stock and confirmed units; and revocable share tokens protect patient privacy while displaying real-time status.

Live pilot: [raktsetu-pilot-s9z2x8.vercel.app](https://raktsetu-pilot-s9z2x8.vercel.app/) · See [Android installation](ANDROID.md) for the native companion app.

---

## Quick Start (One Command via Docker)

RaktSetu starts cleanly out of the box with **zero `.env` files and zero secret API keys**.

```sh
docker compose up --build
```

Open **[http://localhost:3000](http://localhost:3000)**.

- Port **`3000:3000`** is exposed directly in [`docker-compose.yml`](docker-compose.yml).
- PostgreSQL 17 starts with healthchecks (`pg_isready`), applies all 11 schema migrations automatically, and seeds the 4-role workspace (`Requester`, `Donor`, `Hospital`, `Platform Admin`) with 9 synthetic Indian hospitals.
- If optional keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `SARVAM_API_KEY`) are not set, the app runs normally and displays clear key-not-set status messages while falling back to the built-in **RaktGuard** parser and OpenStreetMap hospital search.

### Hackathon Submission Checklist

| Requirement | Checked-in evidence |
|---|---|
| Public source repository | [github.com/anugrahks19/RaktSetu](https://github.com/anugrahks19/RaktSetu) |
| One-command container startup | [`docker-compose.yml`](docker-compose.yml) defines `db` and `web`; run `docker compose up --build` |
| App on a documented port | `web` maps **`3000:3000`** and serves the RaktSetu welcome/intake screen at `http://localhost:3000` |
| Starts without secret keys | Optional AI keys use empty Compose defaults; the application falls back to local RaktGuard parsing and clearly reports unavailable optional adapters |
| Environment template, but no required `.env` | [`.env.example`](.env.example) documents placeholders; local startup defaults to embedded PGlite when no environment file exists |
| Substantial original implementation | **79 checked-in implementation files / 6,286 lines** across the app, server, SQL migrations, scripts, and Android wrapper (excluding test code) |

For a local pre-submission check, run the commands in [Verification](#verification). The service readiness endpoint is `GET /api/ready`.

### Run Locally Without Docker (Node.js 24)

No `.env` file or external database is required locally; RaktSetu runs an embedded PostgreSQL (`PGlite`) instance in `.raktsetu/` / `.raktsetu-connected/`.

```sh
npm ci
npm run dev
```

Open **[http://localhost:3000](http://localhost:3000)**. Optional variables are documented in [`.env.example`](.env.example).

---

## Behavior Without Secret Keys

RaktSetu never crashes or blocks startup when API keys are omitted:

| Feature | Optional Variable | When Key Is Not Set |
|---|---|---|
| Core app, auth, hospital queue, stock, admin & DB | *(None required)* | Embedded PostgreSQL (`PGlite`) locally or PostgreSQL container in Docker runs automatically |
| Multilingual text & voice extraction | `GEMINI_API_KEY`, `GROQ_API_KEY` | Shows a `"GEMINI_API_KEY / GROQ_API_KEY not set"` note on manual/upload intake and runs deterministic **RaktGuard** (EN / HI / ML + relative IST deadlines) locally |
| Hospital name & location lookup | `GEMINI_API_KEY` | Resolves local directory first, then falls back to live **OpenStreetMap Nominatim** search or custom free-text hospital entry |
| Uploaded WAV voice-note transcription | `SARVAM_API_KEY` | Disables WAV upload, shows `"Voice-note transcription is unavailable"` + `"SARVAM_API_KEY is not set"`, and preserves Web Speech / Wispr Flow / text intake |

---

## Four-Role Walkthrough & Seeded Workspace

When started in connected mode (default in `docker-compose.yml`), select **Sign in** from the Welcome screen to explore every role:

| Order | Role | Account / Access | What to Try |
|---|---|---|---|
| **1** | **Requester (Attendant)** | Instant 6-digit OTP (`SIGN_IN` → *Requester*) | Speak or dictate via **Wispr Flow** (e.g. *"Urgent 2 units AB+ plasma before 11 pm at Aster Medcity"*), type any hospital name with live Google/OSM search, submit, and manage the revocable `/share#<token>` link |
| **2** | **Blood Donor** | `donor.raktsetu@gmail.com` / `RaktSetu#Dnr58!` *(pre-filled in demo)* | Review matched blood appeals across Kochi hospitals and accept or withdraw with one tap |
| **3** | **Hospital & Blood Centre** | `hosndbc.raktsetu@gmail.com` / `RaktSetu#Hsp72!` *(Dr. Nila Menon · Anvaya Hospital)* | Inspect metrics & charts, filter incoming urgent requests, review blood stock observations, verify requisition IDs, and log fulfilled units to the append-only ledger |
| **4** | **Platform Admin** | `admin.raktsetu@gmail.com` / `RaktSetu#Adm94!` *(Kiran Iyer)* | View national hospital coverage across 7 cities, onboard any institution with a free-text city input, suspend/activate institutions, and issue staff invitations |

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["Web & Android Clients"]
        W["Next.js App Router UI<br/>(Mobile-first 320px+ WCAG 2.2 AA)"]
        SP["Browser Web Speech /<br/>Wispr Flow Dictation"]
        AN["Android App<br/>(Native Speech Bridge)"]
    end

    subgraph API["Same-Origin Next.js Server & Guards"]
        PX["Proxy & Origin /<br/>Host Validation"]
        RT["REST Router<br/>/api/[...path]"]
        RG["RaktGuard Engine<br/>Deterministic EN / HI / ML"]
        AI["Optional Adapters<br/>Gemini 3.8 + Groq + Sarvam"]
        HS["Hospital Resolver<br/>Local DB + Google + OSM"]
    end

    subgraph Storage["Transactional Storage"]
        DB[("PostgreSQL 17 / PGlite<br/>18 Tables · 11 Migrations<br/>Row Locks + Idempotency + Audit")]
    end

    W --> PX --> RT
    SP --> W
    AN --> W
    RT --> RG
    RT -.->|"If keys set"| AI
    AI -->|"Validated Draft Only"| RG
    RT --> HS
    RT --> DB
```

### Hybrid Extraction & Verification Data Flow

```mermaid
flowchart TD
    IN["Spoken, Typed or Wispr Flow Transcript"] --> CHK{"LLM Keys Set?<br/>(GEMINI_API_KEY / GROQ_API_KEY)"}
    CHK -->|"Yes"| LLM["Gemini / Groq Structured Extractor<br/>+ Google Hospital Grounding"]
    CHK -->|"No (Zero-Key Default)"| DET["Local RaktGuard Parser<br/>(EN / HI / ML + IST Clock)"]
    LLM --> MERGE["Deterministic Validation & Conflict Guard<br/>(Rejects Ambiguity / Negation / Past Deadlines)"]
    DET --> MERGE
    MERGE --> REVIEW["On-Device Editable Review<br/>+ Live Hospital Combobox"]
    REVIEW -->|"Explicit Attendant Confirmation"| SUBMIT["Transactional Create<br/>(status: awaiting_clinical)"]
```

### End-to-End Request & Donor Coordination Flow

```mermaid
sequenceDiagram
    autonumber
    participant R as Requester (Attendant)
    participant S as RaktSetu Server & DB
    participant H as Hospital Coordinator
    participant D as Matched Donor

    R->>S: POST /api/extract (voice / text / Wispr Flow)
    S-->>R: Validated Draft + Clarification Prompts
    R->>S: POST /api/requests (Idempotency-Key + confirmation)
    S->>S: Create request (awaiting_clinical) + revocable share token
    S-->>R: Tracking ID + Private Share Link (/share#token)
    H->>S: Verify requisition ID (atomic lock + audit event)
    S->>S: Enqueue matched donor invitations & outbox notifications
    D->>S: Inspect local invitation & accept
    H->>S: Log unique fulfillment reference & confirmed units
    S-->>R: Updated live progress & privacy-preserving share status
```

### Clinical Verification State Machine

```mermaid
stateDiagram-v2
    [*] --> awaiting_clinical : "Attendant submits confirmed draft"
    awaiting_clinical --> verified : "Hospital staff cites requisition ID"
    awaiting_clinical --> rejected : "Hospital declines requisition"
    verified --> checking_availability : "Coordinator checks blood stock"
    checking_availability --> coordinating : "Outreach to eligible donors"
    verified --> coordinating : "Direct donor coordination"
    coordinating --> partial : "Partial units logged in ledger"
    partial --> fulfilled : "Remaining units confirmed"
    coordinating --> fulfilled : "Full units confirmed"
    verified --> fulfilled : "Stock fulfills request directly"
    awaiting_clinical --> cancelled : "Requester or hospital cancels"
    verified --> cancelled : "Hospital cancels"
    awaiting_clinical --> expired : "IST deadline passed"
    verified --> expired : "IST deadline passed"
```

---

## Codebase Statistics & Architecture Metrics

Measured directly across the repository:

| Module / Layer | Files | Lines of Code | Responsibilities |
|---|---:|---:|---|
| App Router Pages & API (`src/app`) | 24 | 487 | App Router pages, layouts, `/api/health`, `/api/ready`, `/api/[...path]` |
| UI Components (`src/components`) | 17 | 2,348 | Voice/Wispr intake, RaktGuard review, donor cards, hospital charts & stock, admin onboarding |
| Shared Domain & Guards (`src/lib`) | 8 | 592 | Types, schemas, EN/HI/ML `raktguard` parser, IST time handling, localization |
| Server Business Logic (`src/server`) | 12 | 1,826 | Auth/OTP, DB access, transactional state machine, hospital search, LLM & voice adapters |
| SQL Migrations (`db`) | 11 | 274 | 18 tables, constraints, triggers, advisory locks, unique fulfillment ledger |
| Test Suites (`tests`) | 8 | 1,512 | Unit, DB integrity, recovery, and Playwright accessibility (`axe-core`) E2E suites |
| Operational Scripts (`scripts`) | 3 | 96 | Worker, seeding, load testing |
| Android Companion (`android/app/src`) | 2 | 626 | Native Java splash/loading flow and WebView wrapper |
| Entry Guards (`instrumentation.ts`, `proxy.ts`) | 2 | 37 | Startup config fail-closed check & private pilot request guard |
| **Total Repository Code** | **87** | **7,798** | **Full-stack TypeScript + PostgreSQL + Android** |

```mermaid
pie title Codebase Distribution (7,798 Lines Across 87 Files)
    "UI Components (src/components)" : 2348
    "Server Logic (src/server)" : 1826
    "Test Suites (tests)" : 1512
    "Routes & Styles (src/app)" : 487
    "Domain & RaktGuard (src/lib)" : 592
    "PostgreSQL Migrations (db)" : 274
    "Scripts, Android & Guards" : 759
```

---

## Routes Overview

| Route | Purpose |
|---|---|
| `/` | Welcome screen (`connected` mode) or direct voice intake (`sandbox` / `showcase` mode) |
| `/request/new`, `/request/new?mode=upload`, `/request/new?mode=manual` | Voice, Wispr Flow, WAV upload, and typed appeal intake |
| `/requests`, `/requests/[id]` | Request tracking, hospital verification, donor coordination, and fulfillment ledger |
| `/share#<token>` | Zero-cache, revocable public status view (reveals clinical fields post-verification) |
| `/donor`, `/notifications`, `/volunteer` | Donor availability settings, one-tap invitation responses, and volunteer signup |
| `/institution`, `/stock` | Hospital metrics, request queue, blood stock observations, and CSV export |
| `/organization#subscription`, `/platform` | Organization management, staff roles, free-text city hospital onboarding, and admin controls |
| `/signin`, `/demo`, `/profile`, `/help` | Role sign-in, OTP verification, synthetic demo switcher, and privacy/emergency help |
| `/api/health`, `/api/ready`, `/api/capabilities` | Liveness, PostgreSQL readiness check, and runtime AI/voice key availability |

---

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

---

## Engineering & Compliance Docs

- [Architecture](ARCHITECTURE.md) · [Database & Lifecycle](DATABASE_SCHEMA.md) · [Connected Mode Guide](CONNECTED.md)
- [Product Requirements](PRODUCT_REQUIREMENTS.md) · [Threat Model](THREAT_MODEL.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md)
- [Deployment & Recovery](DEPLOYMENT.md) · [Demo Script](DEMO_SCRIPT.md) · [Known Limitations](KNOWN_LIMITATIONS.md)

Use synthetic data in local/demo sandboxes. Live clinical deployment requires institutional authorization and independent validation.
