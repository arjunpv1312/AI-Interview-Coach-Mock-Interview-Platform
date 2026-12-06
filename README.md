# InterviewCoach

**InterviewCoach** is an adaptive, resume-grounded technical interview coaching platform built with React, TypeScript, Express, D3, Motion, and the `@google/genai` SDK. It calibrates interview loops authentically to target companies (`Google`, `Amazon`, `Meta`, `OpenAI`, `Anthropic`, `Apple`, `Microsoft`, `Netflix`, `Stripe`, `Nvidia`, and more), scales dynamically across `0–25+` years of experience (`Tier 1` to `Tier 10`), encrypts all candidate data client-side inside an **AES-256-GCM + PBKDF2-SHA-256** browser vault, and features the **Year 5026 Horizon Lab** with a D3 **Temporal Database**.

---

## Key Capabilities

- **Company-Authentic Interview Playbooks**: Dedicated interview rubrics, round pacing, coding styles, system design emphases, behavioral frameworks (e.g., Amazon 16 Leadership Principles & Bar Raiser, Google Hiring Committee & Googleyness, Meta high-velocity coding), and red-flag criteria per company.
- **Dynamic 10-Tier `DifficultyOrchestrator`**: Maps `(Company, Role, Years of Experience 0–25+, Difficulty, Strict Mode)` into calibrated difficulty tiers (`Tier 1` Beginner up to `Tier 10` Principal/Fellow) and steps difficulty mid-interview dynamically based on response depth.
- **Zero-Retention Resume Intelligence**: Parses PDF, DOCX (`mammoth`), and TXT resumes completely in ephemeral server memory—validating magic bytes, wiping buffers immediately after extraction, and anchoring Turn 1 probes directly in the candidate's real projects. Includes smart text-recovery enrichment when extracted DOCX/TXT text encounters upstream quota or timeout conditions.
- **Instant Launch Pre-Warming**: Pre-warms opening interview turns in parallel when entering Live Studio (`SpeechRecognition` + optional camera focus mode + live transcript + voice synthesis) while keeping API quota safe.
- **Zero-Knowledge Browser `CryptoVault`**: Encrypts profiles, resumes, scores, bookmarks, and scheduled sessions at rest in `localStorage` via Web Crypto **AES-256-GCM** using non-extractable keys isolated in IndexedDB, paired with **PBKDF2-HMAC-SHA-256** (`120,000` iterations), strict auth-provider boundaries, and a `15`-minute inactivity auto-lock.
- **Year 5026 Horizon Lab & D3 Temporal Database**:
  - **Quantum Chronos Entry & Era Distortion**: `motion/react` radial particle warp and temporal year scrub when transitioning between Year `2026` current-era modules and Year `5026` frontier architectures.
  - **D3 Temporal Database**: Interactive SVG lineage graph (`2026 → 3026 → 4026 → 5026`) spanning Compute Substrate, Algorithmic Synthesis, Autonomous AI Meshes, Ephemeral Applications, and Zero-Knowledge Custody.
  - **Algorithmic Evolution Lab**: Benchmarks naive brute-force bottlenecks against 2026 optimal production structures and 5026 post-silicon paradigms.
  - **Live 5026 Research Synthesizer**: On-demand research dossiers powered by `/api/horizon-research`.
- **Dual High-Contrast Theme System**: WCAG AA compliant **Pure Black Dark Mode** (`#000000`) and **Crisp White Light Mode** (`#FFFFFF`) with 6 deep violet palette variants (`Obsidian Violet`, `Deep Amethyst`, `Velvet Orchid`, `Carbon Plum`, `5026 Photonic`, `5026 Chronos`).

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Client Browser Studio (React 19 + Vite + Tailwind v4)"]
        Auth["AuthView\n(PBKDF2 + Provider Isolation)"]
        Vault["CryptoVault\n(AES-256-GCM + IDB Key)"]
        Setup["SetupView\n(Playbooks · 0-25y Slider · 8MB Upload)"]
        Live["LiveInterviewView\n(Voice + Text + Tier Stepper)"]
        Horizon["HorizonLabView\n(Quantum Chronos + D3 Temporal DB)"]
        Auth --> Vault
        Vault --> Setup
        Setup --> Live
        Horizon --> Setup
    end

    subgraph Server["Express Backend Boundary (server.ts · Port 3000)"]
        Sec["Security Middleware\n(CSP · HSTS · Rate Limit · Prototype Guard)"]
        Orchestrator["DifficultyOrchestrator\n(Tiers 1–10 + Company Playbooks)"]
        Parser["Ephemeral Resume Parser\n(Magic Bytes · Mammoth · Buffer Zeroing)"]
        AI["@google/genai Proxy\n(ApiManager Rotation + Retry)"]
        Sec --> Parser --> AI
        Sec --> Orchestrator --> AI
    end

    Setup -- "POST /api/parse-resume" --> Sec
    Live -- "POST /api/interact & /api/evaluate" --> Sec
    Horizon -- "POST /api/horizon-research" --> Sec
    AI -- "HTTPS JSON" --> Gemini["Gemini Models\n(gemini-4-hydrogen / gemini-3.1-flash-lite)"]
```

### Data & Security Flow

```text
User Browser                                      Express Server (Port 3000)
────────────                                      ──────────────────────────
1. Sign In / Vault Unlock
   └─ PBKDF2-SHA-256 (120k iters) + provider isolation -> Unlocks non-extractable IDB AES-256-GCM key

2. Resume Upload (PDF / DOCX / TXT, <= 8 MB)
   └─ POST /api/parse-resume ───────────────────► Validates magic bytes (%PDF- / PK ZIP / UTF-8/16)
                                                  Parses in volatile memory -> @google/genai (45s timeout)
   ◄─ Structured ResumeProfile JSON ────────────── Zeros Buffer memory immediately (`buffer.fill(0)`)
   └─ Stored encrypted in localStorage via AES-256-GCM

3. Live Interview Loop & Evaluation
   └─ POST /api/interact / /api/evaluate ───────► Sanitizes payload (__proto__/constructor/prototype guard)
                                                  Applies Company Playbook + Tier 1–10 Directive
   ◄─ Calibrated Turn / Circular Scorecard JSON ── Never leaks GEMINI_API_KEY to browser
```

---

## Security Architecture & Privacy Guarantees

| Layer | Control | Implementation Details |
| :--- | :--- | :--- |
| **Client Data at Rest** | AES-256-GCM + IndexedDB | Non-extractable `CryptoKey` stored in IndexedDB (`InterviewCopilotVaultDB`); every write generates a fresh 96-bit random IV. |
| **Credential Derivation** | PBKDF2-HMAC-SHA-256 | `120,000` iterations with 128-bit per-account random salts and constant-time equality verification. |
| **Account Isolation** | Strict `authProvider` Boundary | Prevents passwordless demo or quick-connect sessions from accessing `'email'` password-protected vault entries. |
| **Session Hygiene** | 15-Minute Auto-Lock | Tracks pointer/keyboard/visibility activity and locks idle sessions with a 60-second warning banner. |
| **Zero-Retention Uploads** | Ephemeral Parsing + Buffer Wiping | Uploaded files (`<= 8 MB`) are validated by magic bytes, extracted in RAM, and zeroed in `finally` with no disk writes. |
| **API Ingress & Keys** | Server Proxy + Sanitizer + Rate Limit | Private API keys remain server-only in `process.env`; `/api/*` enforces sliding-window rate limits, bounded IP cache (`5000` max), `Cache-Control: no-store`, CSP, HSTS, and `__proto__`/`constructor`/`prototype` key stripping. |

---

## Project Structure

- `server.ts` — Express full-stack server, Vite dev middleware, security headers/rate limiting, `ApiManager` key rotation, ephemeral resume parser, live interview engine, scorecard evaluator, career insights, auto-learner, and Year 5026 research synthesizer.
- `src/lib/CryptoVault.ts` — Browser Web Crypto AES-256-GCM vault, IndexedDB master key lifecycle, PBKDF2 auth, key rotation, CSPRNG `generateSecureId`, and live security audit snapshot.
- `src/lib/DifficultyOrchestrator.ts` — 10-tier dynamic difficulty calibration and adaptive mid-interview stepping.
- `src/lib/interviewPlaybooks.ts` — Authentic company rubrics, round loops, pacing rules, and red-flag profiles.
- `src/lib/interviewPrewarm.ts` — Quota-aware Turn 1 opening prompt pre-warmer for instant interview startup.
- `src/components/HorizonLabView.tsx` — Year 5026 Horizon Lab integrating Quantum Chronos transitions, 5-pillar research, Algorithmic Evolution Lab, D3 Temporal Database, and era-switched modules.
- `src/components/TemporalDatabaseD3.tsx` — Responsive D3 timeline & lineage explorer charting hypothetical computing breakthroughs (`2026 → 5026`).
- `src/components/QuantumChronosTransition.tsx` — `motion/react` particle distortion and temporal year-scrub animation.
- `src/components/SetupView.tsx`, `LiveInterviewView.tsx`, `ResultsView.tsx` — End-to-end resume upload, live voice/text studio, and circular scorecard & PDF export.
- `src/data/horizon5026.ts` — Curated Year 5026 pillars, complexity comparisons, and 16-node D3 Temporal Database lineage dataset.

---

## API Reference

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/security-status` | `GET` | Returns active TLS/header/CSP/rate-limit diagnostics. |
| `/api/parse-resume` | `POST` | Zero-retention PDF/DOCX/TXT resume extraction with magic-byte checks and text-recovery support. |
| `/api/interact` | `POST` | Generates calibrated, company-authentic interviewer turns and adaptive tier adjustments. |
| `/api/evaluate` | `POST` | Produces 5-axis skill scores, per-question reviews, ideal benchmarks, and crack probability. |
| `/api/insights` | `POST` | Synthesizes multi-session longitudinal strengths, gaps, and study plans. |
| `/api/learner` | `POST` | Generates structured engineering curriculum modules and prompt drills for any topic. |
| `/api/horizon-research` | `POST` | Synthesizes Year 5026 architectural dossiers and frontier interview questions. |

---

## Environment & Local Setup

### Prerequisites
- **Node.js** `>= 20` (or **Bun** `>= 1.2`)
- A valid Google Gemini API key configured as `GEMINI_API_KEY`

### Configuration (`.env`)
Create a `.env` file based on `.env.example` (do not commit secrets):

```bash
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
EXTRA_GEMINI_API_KEYS=""   # Optional comma-separated backup keys for 429 rotation
APP_URL="http://localhost:3000"
```

### Installation & Commands

```bash
# 1. Install dependencies
npm install

# 2. Start full-stack dev server (Express + Vite middleware on port 3000)
npm run dev

# 3. Type-check
npm run lint

# 4. Build client bundle and production server
npm run build

# 5. Start production server
npm start
```

Open `http://localhost:3000` in your browser. Use **Instant Guest / Demo Login** for immediate exploration or create a local password-protected encrypted vault account.
