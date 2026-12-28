# InterviewCoach

**InterviewCoach** is an adaptive, resume-grounded technical interview coaching platform built with React 19, TypeScript, Express, Tailwind CSS v4, D3, Motion, and the `@google/genai` SDK. It authenticates interviews dynamically across target engineering companies (`Google`, `Amazon`, `Meta`, `OpenAI`, `Anthropic`, `Apple`, `Microsoft`, `Netflix`, `Stripe`, `Nvidia`, and custom organizations), scales across `0–25+` years of experience (`Tier 1` to `Tier 10`), protects all candidate profiles, resumes, and session history inside a client-side **AES-256-GCM + PBKDF2-SHA-256** vault, and includes the **Year 5026 Horizon Lab** with an interactive D3 **Temporal Database**.

---

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Detailed Feature Breakdown](#detailed-feature-breakdown)
3. [AES-256-GCM Vault & Security Documentation](#aes-256-gcm-vault--security-documentation)
4. [New User Usage Guide](#new-user-usage-guide)
5. [API Reference](#api-reference)
6. [Project Structure](#project-structure)
7. [Environment & Local Development](#environment--local-development)

---

## System Architecture

InterviewCoach uses a strict zero-trust boundary between the client-side **Encrypted Browser Studio** and the server-side **Express + `@google/genai` Proxy**. Private API credentials (`GEMINI_API_KEY`, `EXTRA_GEMINI_API_KEYS`) never reach browser JavaScript, while sensitive candidate state never persists in plaintext on disk or in unencrypted browser storage.

### High-Level Component Architecture

```mermaid
flowchart LR
    subgraph Client["Client Browser Studio (React 19 + Vite + Tailwind v4)"]
        Auth["AuthView\n(PBKDF2 Auth · Demo/Guest · Choreographed Unlock)"]
        Vault["CryptoVault (src/lib/CryptoVault.ts)\n(AES-256-GCM · Non-Extractable IDB Key · 15m Auto-Lock)"]
        Dash["Dashboard & Analytics\n(History · Question Bank · Suggestions · Learner · Certificates)"]
        Setup["SetupView\n(Company Playbooks · 0–25y Calibration · 8 MB Resume Upload)"]
        Prewarm["interviewPrewarm\n(Quota-Safe Turn 1 Pre-Warming)"]
        Live["LiveInterviewView\n(Web Speech STT/TTS · Camera Focus · Adaptive Tier Stepper)"]
        Results["ResultsView\n(5-Axis Scorecard · Ideal Answers · PDF Export)"]
        Horizon["HorizonLabView\n(Quantum Chronos Motion · Evolution Lab · D3 Temporal DB)"]
        SecUI["SecurityView\n(Live Vault Audit · Key Rotation · Vault Wipe)"]

        Auth --> Vault
        Vault --> Dash
        Dash --> Setup
        Setup --> Prewarm --> Live --> Results
        Dash --> Horizon
        Horizon --> Setup
        Dash --> SecUI
    end

    subgraph Server["Express Full-Stack Boundary (server.ts · Port 3000)"]
        Guard["HTTP Security & Ingress Guard\n(HSTS · CSP · no-store · 60 req/min Rate Limit · Payload Scrubber)"]
        Orchestrator["DifficultyOrchestrator\n(10-Tier Calibration + Mid-Interview Stepping)"]
        Parser["Ephemeral Resume Parser\n(Magic Bytes · Mammoth DOCX · UTF-8/16 TXT · Smart Fallback · Buffer Wipe)"]
        ApiMgr["ApiManager & Retry Proxy\n(Key Rotation on 429/403 · Timeout Guard · Model Fallback)"]

        Guard --> Parser --> ApiMgr
        Guard --> Orchestrator --> ApiMgr
    end

    Setup -- "POST /api/parse-resume" --> Guard
    Prewarm -- "POST /api/interact" --> Guard
    Live -- "POST /api/interact" --> Guard
    Results -- "POST /api/evaluate" --> Guard
    Dash -- "POST /api/insights & /api/learner" --> Guard
    Horizon -- "POST /api/horizon-research" --> Guard
    SecUI -- "GET /api/security-status" --> Guard
    ApiMgr -- "HTTPS JSON" --> Gemini["Google Gemini API\n(@google/genai SDK)"]
```

### End-to-End Request & Encryption Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser as Browser + CryptoVault
    participant IDB as IndexedDB (CryptoKey)
    participant LS as localStorage (Ciphertext)
    participant Express as Express Server (:3000)
    participant Gemini as @google/genai

    User->>Browser: Sign in with Email + Password
    Browser->>Browser: Derive 256-bit hash via PBKDF2-SHA-256 (120,000 iters + 128-bit salt)
    Browser->>IDB: Fetch non-extractable AES-256-GCM master key
    Browser->>LS: Read encrypted ic_vault_users & ic_vault_session
    Browser->>Browser: Decrypt user state in memory

    User->>Browser: Upload Resume (PDF / DOCX / TXT <= 8 MB)
    Browser->>Express: POST /api/parse-resume (Base64 payload)
    Express->>Express: Strip prefix, check magic bytes (%PDF- / PK ZIP), extract DOCX/TXT
    Express->>Gemini: Extract structured profile (45s timeout) or run Smart Text Fallback
    Gemini-->>Express: Structured JSON (skills, projects, experience, probe angles)
    Express->>Express: Zero out Buffer memory (buffer.fill(0)) in finally block
    Express-->>Browser: ResumeProfile JSON (Cache-Control: no-store)
    Browser->>LS: Re-encrypt updated User + ResumeProfile with fresh 96-bit IV

    User->>Browser: Start Interview
    Browser->>Express: POST /api/interact (Playbook + Experience + History + Resume Context)
    Express->>Orchestrator: Compute Base Tier (1–10) & Dynamic Mid-Interview Shift
    Express->>Gemini: Generate grounded interviewer turn
    Gemini-->>Express: Next turn + tier shift diagnostics
    Express-->>Browser: Adaptive Interviewer Prompt
```

---

## Detailed Feature Breakdown

### 1. Company-Authentic Interview Playbooks (`src/lib/interviewPlaybooks.ts`)
- Tailors technical, coding, system design, and behavioral expectations to flagship engineering hiring bars including **Google**, **Amazon**, **Meta**, **OpenAI**, **Anthropic**, **Apple**, **Microsoft**, **Netflix**, **Stripe**, and **Nvidia**, with structured fallback playbooks for any custom company name.
- Encodes company-specific evaluation criteria:
  - **Round Architecture & Pacing**: e.g., Google Hiring Committee packet standards, Amazon Bar Raiser & 16 Leadership Principles, Meta high-velocity multi-problem coding, Stripe debugging/API pragmatism.
  - **Rubric Red Flags**: Explicit anti-patterns penalized during both live turns and final scorecard grading.

### 2. Dynamic 10-Tier `DifficultyOrchestrator` (`src/lib/DifficultyOrchestrator.ts`)
- Maps `(Company Bar, Role Weight, Years of Experience 0–25+, Selected Difficulty, Strict Mode)` into a calibrated **Base Tier (`Tier 1` to `Tier 10`)**:
  - **Tier 1 (`Foundational Syntax & Core CS`)**: Single-function scope, array/string fundamentals, OOP/SQL basics.
  - **Tiers 2–3 (`New Grad / Junior Production`)**: Hash maps, BFS/recursion, REST validation, schema normalization.
  - **Tiers 4–5 (`Mid-Level / Senior Component Depth`)**: `O(N log N)` / `O(N)` algorithms, Redis caching, concurrency, idempotency, observability.
  - **Tiers 6–7 (`Senior Scale / Staff Multi-Service`)**: Sharding, p99 latency budgets, strangler-fig migrations, blast-radius isolation.
  - **Tiers 8–10 (`Senior Staff / Principal / Fellow`)**: Global multi-region consensus, hardware/compiler co-design, post-silicon / org-wide architecture.
- **Adaptive Mid-Interview Stepping**: Evaluates candidate transcript depth between turns and shifts effective tier **Up**, **Steady**, or **Down** in real time, displaying the live tier delta inside `LiveInterviewView`.

### 3. Zero-Retention Resume Intelligence (`server.ts` & `src/components/SetupView.tsx`)
- **Supported Formats**: `.pdf`, `.docx`, and `.txt` up to **8 MB** (`8 * 1024 * 1024` bytes), with early client/server rejection of legacy binary `.doc` files and 0-byte uploads.
- **Container & Encoding Verification**:
  - **PDF**: Verifies `%PDF-` signature within the first 1,024 bytes.
  - **DOCX**: Verifies ZIP `PK` (`0x50 0x4b`) signature before invoking `mammoth.extractRawText`.
  - **TXT**: Automatic decoding across **UTF-8**, **UTF-16 LE** (`0xFF 0xFE`), and **UTF-16 BE** (`0xFE 0xFF`) with BOM stripping.
- **Resilient Extraction + Smart Text Fallback**: Uses a **45-second** Gemini timeout on structured resume extraction. If upstream quota (`429`) or transient timeouts occur on DOCX/TXT uploads, `buildFallbackProfileFromText` extracts skills, projects, years of experience, and custom probe angles directly from the parsed document text and surfaces a transparent warning banner.
- **Volatile Memory Wipe**: `buffer.fill(0)` and request payload scrubbing execute inside a deterministic `finally` block—zero files are ever written to disk.

### 4. Instant Launch Pre-Warming & Live Interview Studio (`src/lib/interviewPrewarm.ts`, `src/components/LiveInterviewView.tsx`, `src/components/live/`)
- **Pre-Warming**: Fires Turn 1 opening prompt generation asynchronously with quota-safe backoff when launching a session so the interviewer begins immediately without awkward dead air.
- **Modular Live Studio**:
  - `LiveInterviewerStage.tsx`: Interviewer portrait/fallback stage, active speaking equalizer, turn counter, and retry handling.
  - `LiveMediaTranscriptPane.tsx`: Optional focus webcam preview (`react-webcam`), Web Speech API voice recognition (STT), neural readout (TTS), bounded answer editor with shortcut hints, and keyboard-scrollable live transcript log (`role="log"`).
  - `LiveScratchpadControlsPane.tsx`: Accessible tabbed `Code Pad` / `Architecture Notes` scratchpad with bounded template insertion, voice selector, and grouped session controls.
  - `LiveResumeDrawer.tsx`: Slide-over resume context drawer with empty-state guards and `Escape` close support.
  - `AudioWaveformVisualizer.tsx`: Real-time microphone monitor with safe level clamping, pause-state consistency, reduced-motion support, and discrete screen-reader status announcements.

### 5. Comprehensive Evaluation, Analytics, Learner & Certificates
- **Circular 5-Axis Scorecard (`ResultsView.tsx`)**: Scores **Technical Depth**, **Resume Alignment**, **System Architecture**, **Communication**, and **Problem Solving**, alongside **Crack Probability**, per-question verdicts (`Strong` / `Partial` / `Needs Depth`), **Ideal Benchmark Answers**, targeted improvement areas, and one-click **PDF Export** (`jspdf` + `html-to-image`).
- **AI Question Simulation (`SimulationView.tsx`)**: Generates 5 tailored interview prompts calibrated to company, role, experience tier, and optional resume context, featuring local caching, rate-limit cooldown countdowns, cancel support, and one-click handoff into the Live Studio.
- **Resume Quality & Diagnostics (`ResumeQualityChecker.tsx`, `ResumeDiagnosticLogs.tsx`)**: Deterministic client-side resume review checklists, exportable Markdown reports, and filterable parsing diagnostics.
- **AI Career Insights (`SuggestionsView.tsx`)**: Longitudinal cross-session synthesis of strengths, growth areas, and study plans via `/api/insights` with caching, cooldown handling, cancel support, and empty-state fallbacks.
- **Auto-Learner (`LearnerView.tsx`)**: Generates structured topic masterclasses and interview drills via `/api/learner`.
- **Question Bank (`QuestionBankView.tsx`) & History (`HistoryView.tsx`)**: Searchable curated scenarios with debounced outline notes, bookmarks, multi-select bulk deletion with inline error feedback, CSV/Markdown export, and accessible session summary modals.
- **Verifiable Certificates (`CertificateView.tsx` & `PublicCertificateView.tsx`)**: Generates shareable completion certificates for high-scoring interview tracks.

### 6. Year 5026 Horizon Lab & D3 Temporal Database (`HorizonLabView.tsx`, `TemporalDatabaseD3.tsx`, `QuantumChronosTransition.tsx`)
- **Quantum Chronos Entry & Era Warp**: Particle-based radial distortion field powered by `motion/react` with temporal year scrubbing (`2026 ↔ 5026`) when switching between current-era and 3,000-year frontier tracks (respects `prefers-reduced-motion`).
- **D3 Temporal Database (`TemporalDatabaseD3.tsx`)**: Responsive interactive SVG timeline built with `d3.scaleLinear` (`2026 → 3026 → 4026 → 5026`), `d3.scalePoint` across **5 domain swimlanes** (`Compute Substrate`, `Algorithmic Synthesis`, `Autonomous AI Meshes`, `Ephemeral Applications`, `Zero-Knowledge Custody`), `d3.linkHorizontal` curved lineage graphs, live search & domain tabs, ancestor/descendant lineage tracing, keyboard navigation, and direct `"Launch Era Interview"` handoff.
- **Algorithmic Evolution Lab**: Side-by-side comparison of naive brute-force bottlenecks, 2026 optimal production algorithms, and 5026 post-silicon breakthroughs.
- **Live 5026 Research Synthesizer (`/api/horizon-research`)**: Generates domain research dossiers covering Substrate Shift, Algorithm Breakthrough, Application Form, Human-AI Symbiosis, 2026-vs-5026 comparison matrices, and frontier interview probes.

### 7. Dual High-Contrast Theme System & Accessibility
- **Dark & Light Modes**: True Pure Black (`#000000`) OLED Dark Mode and Crisp White (`#FFFFFF`) Light Mode.
- **Curated Palette Variants**: `Obsidian Violet`, `Deep Amethyst`, `Velvet Orchid`, `Carbon Plum`, `5026 Photonic`, `5026 Chronos`, and additional accent presets persisted inside the encrypted user profile.
- **Built-In Platform & Accessibility Guide (`GuideModal.tsx`)**: Accessible keyboard-navigable reference modal (`Escape` to dismiss, `tablist`/`tab` navigation, reduced-motion awareness, and WCAG AA contrast).

---

## AES-256-GCM Vault & Security Documentation

All user profiles, password verifiers, uploaded resume profiles, score histories, scheduled interviews, bookmarks, and active session tokens are protected by a browser-native **Zero-Knowledge Encryption Vault** implemented in `src/lib/CryptoVault.ts` and verifiable at runtime in **`SecurityView.tsx`**.

### 1. Cryptographic Primitives & Key Isolation

| Property | Specification | Implementation (`src/lib/CryptoVault.ts`) |
| :--- | :--- | :--- |
| **Symmetric Cipher** | **AES-256-GCM** (Authenticated Encryption) | `crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)` |
| **Master Key Length** | **256 bits** | `crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])` |
| **Key Extractability** | **Non-Extractable (`extractable: false`)** | JavaScript code and XSS payloads cannot call `exportKey()` / `unwrapKey()` to read raw AES bytes |
| **Key Custody** | **IndexedDB Object Store** | Persisted in IndexedDB `InterviewCopilotVaultDB` → store `crypto_keys` → key `master_aes_gcm_key` (with ephemeral in-memory fallback if IDB is blocked) |
| **Initialization Vector** | **96-bit (12-byte) CSPRNG IV per write** | Fresh `crypto.getRandomValues(new Uint8Array(12))` generated on every encryption operation |
| **Password KDF** | **PBKDF2-HMAC-SHA-256** | `120,000` iterations, **256-bit** derived output, unique **128-bit (16-byte)** CSPRNG salt per account |
| **Credential Comparison** | **Constant-Time Equality** | Bitwise XOR accumulation across equal-length strings (`constantTimeEqual`) prevents timing side-channels |
| **ID Generation** | **CSPRNG UUID / Random Bytes** | `crypto.randomUUID()` with `crypto.getRandomValues()` fallback (`generateSecureId`) |

### 2. Encrypted `localStorage` Envelope Format

Plaintext JSON is **never** written under vault storage keys (`ic_vault_users`, `ic_vault_session`). Every write serializes to a self-describing `VaultEnvelope`:

```json
{
  "v": 1,
  "alg": "AES-256-GCM",
  "iv": "<base64-encoded 96-bit random IV>",
  "ct": "<base64-encoded ciphertext + 128-bit GCM authentication tag>",
  "updatedAt": "2026-12-05T19:59:48.000Z"
}
```

Any tampering with `ct` or `iv` causes Web Crypto's GCM authentication tag verification to reject decryption cleanly, returning the safe fallback state rather than corrupted data.

### 3. Authentication Provider Isolation & Legacy Migration
- **Strict `authProvider` Boundary**: `ensureFederatedOrDemoUser()` enforces that passwordless quick-connect or demo sessions (`'guest'`, `'demo'`, `'google'`, `'github'`) can **never** overwrite or unlock an account registered with `'email'` password authentication—and vice versa.
- **Anti-Enumeration Password Reset**: Recovery prompts emit constant-time, provider-neutral feedback so attackers cannot probe which email addresses exist in local storage.
- **Automatic Legacy Migration**: On vault initialization (`initializeVault()`), legacy plaintext storage keys (`usersDB`, `authData`), if present from earlier builds, are automatically hashed with PBKDF2-SHA-256, encrypted into `ic_vault_users` / `ic_vault_session`, and deleted immediately (`localStorage.removeItem`).

### 4. Session Lifecycle, Key Rotation & Cryptographic Erasure
- **15-Minute Inactivity Auto-Lock (`INACTIVITY_LOCK_TIMEOUT_MS = 900,000`)**: Tracks pointer, keyboard, scroll, and page visibility events (`App.tsx` + `touchVaultSessionActivity()`). Displays a **60-second countdown warning** before automatically clearing `ic_vault_session`, cancelling speech synthesis, wiping active React state, and returning to the Lock / Sign-In screen.
- **One-Click Master Key Rotation (`rotateVaultKey()`)**: Accessible inside **Security & Encryption Audit** (`SecurityView.tsx`). Generates a brand-new non-extractable 256-bit AES-GCM `CryptoKey`, overwrites the IndexedDB key slot, and re-encrypts every stored user record and active session with fresh 96-bit IVs.
- **Zero-Trace Vault Wipe (`wipeAllVaultData()`)**: Deletes all encrypted `localStorage` envelopes, purges legacy keys, clears in-memory fallback keys, and deletes the entire `InterviewCopilotVaultDB` IndexedDB database.

### 5. Transport, Server Hardening & Live Diagnostics
- **HTTP & TLS Headers (`server.ts`)**:
  - Production HTTP → HTTPS `301` redirect behind reverse proxy (`x-forwarded-proto`)
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
  - `Content-Security-Policy` restricting script/style/media/object/base origins
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`
  - `Permissions-Policy: camera=(self), microphone=(self), geolocation=(), payment=()`
  - `Cache-Control: no-store, no-cache, must-revalidate, private` on all `/api/*` routes
- **API Abuse & Injection Guards**:
  - **Sliding-Window Rate Limiter**: `60 requests / 60s` per IP across `/api/*` with `X-RateLimit-*` and `Retry-After` headers and a bounded `5,000`-entry IP map to prevent memory exhaustion.
  - **Recursive Payload Sanitizer**: Strips null bytes, `<script>` tags, `javascript:` URIs, and prototype-pollution keys (`__proto__`, `constructor`, `prototype`) from JSON request trees (skipping binary `base64Data`).
- **Live Verification UI (`SecurityView.tsx` + `GET /api/security-status`)**: Displays live plaintext-leak counts (`0 detected`), cipher suite, IndexedDB key status, PBKDF2 configuration, raw ciphertext preview from `localStorage`, and real-time server header/rate-quota telemetry.

---

## New User Usage Guide

### Step 1: Launch & Unlock Your Encrypted Workspace
1. Open the app (default local URL: `http://localhost:3000`).
2. Choose how to enter:
   - **Instant Guest / Demo**: Click **Quick Demo** on the sign-in screen to jump straight into the dashboard inside an isolated encrypted demo profile.
   - **Password-Protected Vault Account**: Switch to **Create Account**, enter your name, email, and a password (`>= 6` characters, with a real-time cryptographic entropy meter), and submit. Your password is hashed locally via `PBKDF2-SHA-256` and your workspace is encrypted with `AES-256-GCM`.
3. Optionally toggle **Dark / Light Mode** (`Sun`/`Moon` icon in the top bar) or pick one of the **6 Deep Violet / Photonic Themes** from the palette menu.

### Step 2: Upload Your Resume & Calibrate the Interview
1. From the **Dashboard**, click **New Interview** (or navigate to **Setup**).
2. **(Optional but Recommended) Upload Resume**: Click the upload zone and select a `.pdf`, `.docx`, or `.txt` file (`<= 8 MB`).
   - Your resume is parsed ephemerally in server memory and saved encrypted inside your browser vault—no copy stays on the server.
   - Review extracted skills, projects, experience years, and auto-generated probe angles.
3. **Configure Target Loop**:
   - Select **Target Company** (or type any company name) to load its authentic rubric & red-flag profile.
   - Enter your **Target Role** (e.g., `Senior Backend Engineer`, `ML Systems Engineer`).
   - Adjust **Years of Experience (`0–25+`)**, **Round Type** (`Technical`, `System Design`, `Behavioral`, `Mixed`), **Difficulty** (`Easy`, `Medium`, `Hard`), and optionally toggle **Strict Bar-Raiser Mode** or **Start With Resume Deep-Dive**.

### Step 3: Run Your Live Interview Session
1. Click **Start Interview** — `interviewPrewarm` prepares your opening turn immediately.
2. In **Live Interview Studio**:
   - Read or listen to the interviewer's prompt (toggle voice TTS if desired).
   - Answer using **Microphone Voice Input** (Web Speech API) or type directly in the response editor.
   - Monitor the **Adaptive Difficulty Tier** badge (`Tier 1–10`) in the header as `DifficultyOrchestrator` dynamically calibrates follow-up probes based on your answer quality.
   - Optionally enable the **Camera Focus Preview** for realistic video-loop practice.
3. When finished, click **End & Evaluate Interview**.

### Step 4: Review Your Scorecard, Insights & Certificates
1. Inspect your **5-Axis Circular Scorecard**, **Crack Probability**, and **Question-by-Question Review** with **Ideal Benchmark Answers**.
2. Export your report as a **PDF** or visit **Dashboard → Analytics / AI Insights / Auto-Learner / Question Bank** to drill weak areas.
3. Earn verified track credentials viewable under **Certificates**.

### Step 5: Explore the Year 5026 Horizon Lab & Audit Vault Security
- **Horizon Lab (`Horizon Lab` nav item)**:
  - Experience the **Quantum Chronos** temporal transition and toggle between **Year 2026 Current** and **Year 5026 Frontier** modes.
  - Open the **Temporal Database (D3)** tab to search, filter across 5 technology domains, trace ancestor-to-descendant invention lineages (`2026 → 5026`), and launch an interview seeded with any discovery node.
  - Run live dossiers in **Research Synthesizer** or compare complexities in **Algorithmic Evolution Lab**.
- **Security & Encryption Audit (`Security` shield button in header)**:
  - Inspect live proof of `AES-256-GCM` ciphertext stored in `localStorage`, verify `0` plaintext leaks, inspect server security headers and rate limits, click **Rotate AES-256-GCM Key & Re-Encrypt**, **Lock Vault Now**, or **Wipe All Encrypted Data**.

---

## API Reference

All `/api/*` endpoints enforce `Cache-Control: no-store, private`, recursive payload sanitization, and a `60 req/min` per-IP sliding-window rate limit (excluding `/api/health`).

| Endpoint | Method | Request / Behavior | Response |
| :--- | :--- | :--- | :--- |
| `/api/session` | `GET` | Issues/refreshes the ephemeral API session token cookie/header | `{ token, expiresIn }` |
| `/api/health` | `GET` | Lightweight liveness check (rate-limit exempt) | `{ status: "ok", ... }` |
| `/api/security-status` | `GET` | Queries live server transport, headers, and rate quota | `{ tlsEncrypted, hstsEnabled, cspEnabled, zeroRetentionResumeProcessing, rateLimit, headersActive, checkedAt }` |
| `/api/parse-resume` | `POST` | Zero-retention PDF/DOCX/TXT parser (`<= 8 MB`, magic-byte checks, 45s timeout, DOCX/TXT smart fallback, buffer wipe) | `{ extractionMode, warning?, profile: ResumeProfile }` |
| `/api/interact` | `POST` | Generates adaptive interviewer turn calibrated to playbook, tier (`1–10`), history, and resume | `{ reply, tierInfo, tierShift, adaptiveReason, meta }` |
| `/api/simulate-questions` | `POST` | Synthesizes 5 tailored interview prompts for a target company, role, level, and optional resume | `{ questions, difficultyTier?, tierLabel?, fallback? }` |
| `/api/evaluate` | `POST` | Grades full session transcript across 5 axes, crack probability, per-question reviews, and study topics | `{ crackProbability, overallScore, skillScores, questionReviews, improvements, studyTopics }` |
| `/api/insights` | `POST` | Synthesizes multi-session performance trends and longitudinal coaching recommendations | `{ strengths, weaknesses, studyPlan, overallAdvice }` |
| `/api/learner` | `POST` | Generates interactive study briefs and coding/architecture drills for a requested engineering topic | `{ summary, keyConcepts, commonPitfalls, practiceQuestions }` |
| `/api/horizon-research` | `POST` | Synthesizes a Year 5026 research dossier for any `topic` / `domainTopic` | `{ topic, eraTitle, substrateShift, algorithmBreakthrough, applicationForm, humanAiSymbiosis, paradigmComparisons, frontierInterviewQuestions }` |

---

## Project Structure

```text
.
├── server.ts                         # Express entry point, security middleware, & Vite dev mount
├── metadata.json                     # App metadata & camera/microphone permission declarations
├── package.json                      # Dependencies & dev/lint/test/build/verify scripts
├── .env.example                      # Environment variable template (GEMINI_API_KEY, EXTRA_GEMINI_API_KEYS, APP_URL)
├── index.html                        # Document shell, favicon, & OpenGraph/SEO metadata
├── scripts/
│   └── verify-release.ts             # Release integrity verification pipeline
├── tests/                            # Automated unit, security, & integration test suite (136 tests)
└── src/
    ├── App.tsx                       # Root state machine, theme controller, inactivity auto-lock, & view router
    ├── index.css                     # Tailwind CSS v4 tokens & Pure Black / Crisp White + Violet themes
    ├── types.ts                      # Core TypeScript domain models (User, ResumeProfile, PastSession, etc.)
    ├── data.ts                       # Seed question bank & benchmark role/company catalogs
    ├── data/
    │   └── horizon5026.ts            # Year 5026 pillars, complexity benchmarks, & 16-node D3 Temporal Database
    ├── server/
    │   ├── securityMiddleware.ts     # Headers, CSRF/session token, rate limiting, /api/session, /api/health, & status
    │   └── routes/
    │       ├── resumeRoutes.ts       # /api/parse-resume ephemeral parser & buffer wipe
    │       ├── interviewRoutes.ts    # /api/interact, /api/simulate-questions, & /api/evaluate
    │       └── coachingRoutes.ts     # /api/insights, /api/learner, & /api/horizon-research
    ├── lib/                          # Domain logic, caches, vault, playbooks, keyboard/transcript/speech helpers
    │   ├── CryptoVault.ts            # Web Crypto AES-256-GCM + IndexedDB key custody + PBKDF2-SHA-256 vault
    │   ├── DifficultyOrchestrator.ts # 10-tier experience calibration & dynamic mid-interview tier stepping
    │   ├── interviewPlaybooks.ts     # Company-authentic loops, coding/design bars, & rubric red flags
    │   ├── interviewPrewarm.ts       # Quota-aware Turn 1 prompt pre-warmer
    │   ├── ApiManager.ts             # Multi-key rotation & 429/403 resiliency manager
    │   ├── keyboardShortcuts.ts      # Shared IME/modifier/repeat guards & menu/tablist focus navigation
    │   ├── liveTranscript.ts         # Bounded answer/scratchpad helpers & speech delta merging
    │   ├── resumeQuality.ts          # Deterministic resume quality checklist & Markdown export
    │   └── ...                       # Analytics, caching, cooldown, speech, PDF export, & session utilities
    └── components/
        ├── layout/
        │   ├── AppHeader.tsx         # Top navigation bar, theme menu, guide trigger, & account controls
        │   └── AppFooter.tsx         # Application footer
        ├── live/
        │   ├── LiveInterviewerStage.tsx      # Interviewer portrait, equalizer, & status announcer
        │   ├── LiveMediaTranscriptPane.tsx   # Webcam/STT controls, answer box, & live transcript log
        │   ├── LiveScratchpadControlsPane.tsx # Tabbed Code Pad / Architecture Notes & session controls
        │   ├── LiveResumeDrawer.tsx          # Collapsible resume context drawer
        │   └── AudioWaveformVisualizer.tsx   # Real-time microphone monitor & waveform canvas
        ├── AuthView.tsx              # Sign-in, registration, entropy meter, guest demo, & unlock flow
        ├── DashboardView.tsx         # Hub overview, streaks, calendar, & recent sessions
        ├── SetupView.tsx             # Playbooks, experience slider, & 8 MB PDF/DOCX/TXT resume uploader
        ├── ResumeQualityChecker.tsx  # Filterable resume audit checklist & Markdown download
        ├── ResumeDiagnosticLogs.tsx  # Copyable resume parsing diagnostics panel
        ├── LiveInterviewView.tsx     # Voice/text studio, focus webcam, & live tier shift display
        ├── ResultsView.tsx           # 5-axis circular scorecard, ideal benchmarks, & PDF export
        ├── SimulationView.tsx        # 5-prompt AI Question Generator with caching & cooldowns
        ├── SecurityView.tsx          # Live AES-256-GCM audit, ciphertext proof, key rotation, & vault wipe
        ├── HorizonLabView.tsx        # Year 5026 Horizon Lab (Tracks, Evolution Lab, Temporal DB, Research AI)
        ├── TemporalDatabaseD3.tsx    # Interactive D3 SVG lineage timeline & discovery explorer (2026–5026)
        ├── QuantumChronosTransition.tsx # motion/react radial particle distortion transition
        ├── QuestionBankView.tsx      # Searchable question bank, outline notes, & bookmarks
        ├── HistoryView.tsx           # Encrypted past-session archive with export & bulk delete
        ├── SuggestionsView.tsx       # AI longitudinal insights across past interviews
        ├── LearnerView.tsx           # On-demand AI topic curriculum generator
        ├── CertificateView.tsx       # Verifiable completion certificates
        ├── PublicCertificateView.tsx # Shareable public certificate view
        ├── DailyGoalTracker.tsx      # Daily interview cadence tracker
        ├── CalendarWidget.tsx        # Session scheduling widget
        ├── Badges.tsx                # Achievement & milestone badges
        ├── ErrorBoundary.tsx         # React error boundary fallback
        ├── GuideModal.tsx            # Accessible platform guide & keyboard shortcut modal
        └── Logo.tsx                  # Brand emblem component
```

---

## Environment & Local Development

### Prerequisites
- **Node.js** `>= 20` (or **Bun** `>= 1.2`)
- A valid Google Gemini API key configured in `.env` (never commit `.env` to version control)

### Environment Variables (`.env`)
Copy `.env.example` to `.env` and populate your runtime configuration:

```bash
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
EXTRA_GEMINI_API_KEYS="OPTIONAL_BACKUP_KEY_1,OPTIONAL_BACKUP_KEY_2"
APP_URL="http://localhost:3000"
```

### Commands

```bash
# 1. Install dependencies
npm install

# 2. Start full-stack dev server (Express API + Vite middleware on port 3000)
npm run dev

# 3. Run TypeScript type check
npm run lint

# 4. Run automated unit, security, and integration tests (136 tests)
npm test

# 5. Run full release integrity verification (lint, supply chain, tests, & production build)
npm run verify:release

# 6. Build production frontend (dist/) and bundled server (dist/server.cjs)
npm run build

# 7. Start production server
npm start
```

### Testing & Verification

The automated test suite (`tests/*.test.ts`, executed via `tsx --test`) covers security middleware, ephemeral Express routes, resume parsing and validation, vault encryption and concurrency, adaptive difficulty orchestration, caching/cooldown contracts, speech utilities, keyboard shortcuts, and D3 temporal lineage helpers. Run `npm run verify:release` before shipping changes to confirm every release integrity gate passes.
