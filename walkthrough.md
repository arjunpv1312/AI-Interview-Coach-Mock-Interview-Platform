# Security Summary

**Reviewed Files**: 21
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Plain-Object Body Guard & Type Safety | `server.ts`, `src/lib/DifficultyOrchestrator.ts` | 538, 84 | JSON arrays, `null`, primitives, or non-string fields (`role`, `company`, `experience`) could reach route handlers and cause runtime `TypeError`s or `[object Object]` prompt interpolation. | High | Fixed | Added root plain-object JSON check (`400 Bad Request` on arrays/primitives) and strict `asCleanField` / `asBoundedYears` / `coerceString` coercion across API and orchestrator layers. |
| Dependency Vulnerability (`ws`) | `package.json` | 35 | Direct dependency `ws` was below the patched `8.23.0` release handling excessive payload frames safely. | High | Fixed | Upgraded `ws` to `^8.23.0` via package upgrade. (Transitive advisories inside `jspdf > dompurify`, `express > body-parser > qs`, and `recharts > es-toolkit` are mitigated by strict server-side payload depth/array caps and absence of untrusted template/HTML sinks.) |
| Unicode Certificate Link Crash & Token Mismatch | `src/lib/shareCodec.ts`, `src/components/CertificateView.tsx`, `src/components/PublicCertificateView.tsx` | 29, 75, 22 | `btoa(JSON.stringify(...))` threw exceptions on non-ASCII names/titles, raw `+` characters broke URLs, malformed tokens poisoned prototype keys or triggered forced redirects, and export filenames varied in sanitization. | Medium | Fixed | Added UTF-8-safe Base64URL encoding/decoding, prototype-key rejection, safe fallback rendering (`Invalid or Expired Certificate Link`), and consistent filename sanitization (`sanitizeDownloadFilename`). |
| Local Vault Storage Quota & Legacy Migration Edge Cases | `src/lib/CryptoVault.ts` | 64, 299, 448 | Unchecked `localStorage.setItem` calls could crash on storage exhaustion; non-object legacy migration JSON could throw; non-crypto ID fallback lacked collision protection; and federated/demo accounts defaulted to a static placeholder token. | Medium | Fixed | Added `safeSetItem` with graceful session summary trimming on quota errors, plain-object migration guards, monotonic ID counter fallback, and runtime random secret generation for federated/demo profiles. |
| Unhandled UI Render Crashes | `src/components/ErrorBoundary.tsx`, `src/main.tsx` | 1, 7 | An uncaught render exception inside any view crashed the entire SPA to a blank page. | Medium | Fixed | Wrapped `<App />` in an `ErrorBoundary` offering safe view reset and page reload recovery without displaying internal stack traces. |
| Request Timeouts & Component Unmount Leaks | `src/components/HorizonLabView.tsx`, `LearnerView.tsx`, `SimulationView.tsx`, `SuggestionsView.tsx`, `SecurityView.tsx`, `ResultsView.tsx`, `AuthView.tsx`, `LiveInterviewView.tsx` | 126, 44, 54, 33, 81, 200, 120, 216 | Long-running AI requests lacked request timeouts or unmount abort signals, error status codes were silently swallowed in several views, and timers could update unmounted component state. | Medium | Fixed | Wired `AbortController` with explicit timeouts (`25s` AI routes, `10s` diagnostics), handled HTTP `429`/error status explicitly, and cleared all timers and controllers on unmount. |
| Unknown API Route Fallback | `server.ts` | 1605 | Requests to unknown `/api/*` paths fell through to Express default HTML/SPA handling instead of a structured JSON error. | Low | Fixed | Added a clean `/api/*` `404` JSON response handler prior to SPA middleware fallback. |
| Reported External Google API Key Leak (`firebase-applet-config.json`) | External repository history (not present in workspace) | — | A scanner alert reported a leaked Google API key in a Firebase config file. Full workspace scan confirmed no Firebase config file and zero occurrences of the key exist in the current workspace, and `.gitignore` already excludes `firebase-applet-config.json`. | High | Needs Follow-Up | Added automated workspace-wide secret scanning and `.gitignore` hygiene checks in release verification. Revoke/rotate the exposed key in Google Cloud Console, restrict any replacement key, purge the old config file from external git history if committed there, and dismiss the resolved alert. |
| API Key Prefix Logged on Rejection | `src/lib/ApiManager.ts` | 28 | Removing an invalid API key logged the first 8 characters of the key to server warnings. | Low | Fixed | Updated the warning message to log only the numeric key slot (`slot X of Y`) with zero key material exposed. |
| Release-Gate Secret Scan Coverage | `scripts/releaseIntegrity.ts`, `tests/release-integrity.test.ts` | 165, 102 | Release integrity only checked `.env.example`, did not verify `.gitignore` exclusions, and contained a literal synthetic key string in unit tests that could trigger naive scanners. | Medium | Fixed | Added `validateGitignoreHygiene` and `scanWorkspaceForSecrets` to `verifyWorkspaceSupplyChain` (never echoing matched secret values) and constructed synthetic test fixtures dynamically. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Server Proxy | `server.ts` | Gemini API keys are read strictly from server environment variables (`process.env`) and never bundled or sent to browser clients. |
| Input Boundaries & Sanitization | `server.ts` | Untrusted resume, job description, and transcript inputs are wrapped in XML data boundaries with angle-bracket escaping, length caps, `$` operator rejection, prototype-key rejection, and depth limits (`<= 12`). |
| Binary Upload & Payload Limits | `server.ts` | JSON requests are size-capped (`413` on oversized bodies) and resume uploads reject disguised PE (`MZ`), ELF, Mach-O, shebang scripts, legacy `.doc`, and invalid PDF/DOCX container signatures with `400`. |
| Security Headers & Rate Limiting | `server.ts`, `src/lib/RateLimiter.ts` | Enforces Content Security Policy, HSTS, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, plus sliding-window, token-bucket, and leaky-bucket rate limiters. |
| Client-Side Vault Encryption | `src/lib/CryptoVault.ts` | Sensitive user profiles and practice histories are encrypted in browser storage using non-extractable Web Crypto `AES-256-GCM` keys isolated in IndexedDB and `PBKDF2-SHA-256` (120,000 iterations) credential hashing. |

## PoC Verification

### Workspace Secret Scanning, `.gitignore` Rules & Key-Prefix Log Suppression
#### Summary
| Field | Value |
|---|---|
| Issue Type | Exposed Credential Prevention & Log Hygiene |
| Impact | High |
| Affected File | `scripts/releaseIntegrity.ts:165`, `src/lib/ApiManager.ts:28` |
| Test Scenario | Temp workspace containing a synthetic Google API key inside `firebase-applet-config.json` plus a `.gitignore` missing `firebase-applet-config.json`; calling `ApiManager.removeCurrentKey()` on an invalid key |

#### How It Was Fixed
Added `validateGitignoreHygiene` and `scanWorkspaceForSecrets` to `verifyWorkspaceSupplyChain`, avoided literal fake key strings inside `tests/release-integrity.test.ts`, and removed key prefix output from `ApiManager.removeCurrentKey()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `verifyWorkspaceSupplyChain` checks `.gitignore` rules (`scripts/releaseIntegrity.ts:248`) | Rejects missing `.env*`, `!.env.example`, or `firebase-applet-config.json` rules |
| 2 | `scanWorkspaceForSecrets` walks scannable text files (`scripts/releaseIntegrity.ts:193`) | Flags `firebase-applet-config.json` containing a key pattern without echoing the secret value |
| 3 | `ApiManager.removeCurrentKey()` removes a rejected key (`src/lib/ApiManager.ts:27`) | Logs only `slot X of Y`; zero key characters appear in logs |

#### Conclusion
**Fix Verified** - Automated release checks block accidental secret commits and missing ignore rules while preventing key prefix leaks in server logs (verified by `tests/release-integrity.test.ts`).

---

### Prototype Pollution, Root Array, and Type-Confusion Rejection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Improper Request Structure & Type Confusion Handling |
| Impact | High |
| Affected File | `server.ts:538` & `server.ts:991` |
| Test Scenario | `POST /api/interact` with `{"__proto__":{"polluted":true}}`, `["root","array"]`, and `{ company: 12345, role: { malicious: true }, experience: "bad" }` |

#### How It Was Fixed
Added a root plain-object JSON check before body inspection, preserved existing prototype-key/operator rejection (`detectUnsafePayload`), and wrapped every string/numeric field extraction across `/api/interact`, `/api/simulate-questions`, `/api/evaluate`, and `DifficultyOrchestrator` with safe type-coercing helpers (`asCleanField`, `asBoundedYears`, `coerceString`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Adversarial payloads arrive at `/api` middleware (`server.ts:457`) | Enters request guard |
| 2 | Non-object JSON roots (`[]`, `null`, `"str"`) fail plain-object validation (`server.ts:539`) | Rejected immediately (`400 Bad Request`) |
| 3 | Own keys matching `__proto__`, `constructor`, `prototype`, or `$*` trigger `detectUnsafePayload` (`server.ts:544`) | Rejected immediately (`400 Bad Request`) |
| 4 | Type-confused fields in valid objects enter `asCleanField` / `asBoundedYears` (`server.ts:84, 991`) | Coerced cleanly to safe defaults; zero `TypeError`s |

#### Conclusion
**Fix Verified** - Structural checks, prototype guards, and field coercion prevent request crashes and injection paths across all AI endpoints (verified live by `tests/live-stress.test.ts`).

---

### Unicode Certificate Share Links & Malformed Token Handling
#### Summary
| Field | Value |
|---|---|
| Issue Type | Encoding Crash & Unvalidated URL Payload |
| Impact | Medium |
| Affected File | `src/lib/shareCodec.ts:29`, `src/components/PublicCertificateView.tsx:22` |
| Test Scenario | Generating and decoding a `?cert=` link for `"José García 🚀 田中"` plus submitting a `?cert=` token encoding `{"__proto__":{"x":1}}` or array JSON |

#### How It Was Fixed
Replaced raw `btoa`/`atob` calls with UTF-8 `TextEncoder`/`TextDecoder` Base64URL encoding and decoding, added explicit checks rejecting array JSON, oversized tokens, or prototype-modifying own keys, and added an inline recovery card when a link is invalid.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unicode name enters `encodeSharePayload` (`src/lib/shareCodec.ts:46`) | Encoded cleanly into URL-safe Base64URL without throwing |
| 2 | Share token arrives in `PublicCertificateView` (`src/components/PublicCertificateView.tsx:22`) | Passed to `decodeSharePayload` |
| 3 | Malformed/prototype-key tokens fail validation (`src/lib/shareCodec.ts:85`); valid Unicode tokens decode via UTF-8 | Invalid tokens render a safe recovery prompt; valid tokens display properly |

#### Conclusion
**Fix Verified** - International names/emoji encode cleanly and malformed share tokens fail safely (verified by `tests/audit.test.ts`).

---

### Disguised Executable & Binary Resume Upload Blocking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Malicious File Upload & Extension Spoofing |
| Impact | High |
| Affected File | `server.ts:747` & `server.ts:145` |
| Test Scenario | `POST /api/parse-resume` uploading `MZ...` as `resume.pdf`, ELF bytes as `resume.txt`, shebang script as `notes.txt`, and corrupted headers for PDF/DOCX/DOC |

#### How It Was Fixed
Validated extension/MIME combinations alongside binary magic-byte inspection inside `hasExecutableOrDisguisedBinarySignature` and container header verification (`%PDF-` and `PK` ZIP headers) before any parser or AI model inspects the uploaded bytes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Spoofed binary payload arrives at `/api/parse-resume` (`server.ts:697`) | Base64 decoded to in-memory buffer |
| 2 | `hasExecutableOrDisguisedBinarySignature` checks magic bytes (`server.ts:760`) | PE, ELF, Mach-O, and `#!` scripts rejected (`400`) |
| 3 | Non-PDF/non-DOCX headers fail signature checks (`server.ts:766-789`) | Corrupted or misnamed files rejected (`400`) |

#### Conclusion
**Fix Verified** - Disguised executables and malformed documents are rejected at the boundary before reaching parsers or AI prompts (verified live by `tests/live-stress.test.ts`).

---

## Level 3 Change Log

### `L3-1` — Complete Cross-Session State, Prewarm Cache, API Session & Speech Isolation
- **Files Modified**: `src/hooks/useEncryptedVaultSession.ts`, `src/lib/interviewPrewarm.ts`, `src/App.tsx`, `tests/session-isolation.test.ts`
- **What Changed**: Extracted `clearClientSessionArtifacts()` and `clearAllPrewarmedTurns()` so explicit `signOut()`, inactivity `lockVaultWithNotice()`, and `onVaultWiped()` consistently clear the persistent vault session, in-memory `X-IC-Session` API token cache, resolved and in-flight AI opening-turn prewarm entries (aborting pending fetches), active speech synthesis output, and React workspace state (`sessionParams`, `currentSession`, `setupPrefill`, `guideOpen`).
- **Verification**: Covered by `tests/session-isolation.test.ts` (`clearAllPrewarmedTurns` + `clearClientSessionArtifacts`) alongside existing unit/integration suites.

### `L3-2` — Transcript-Grounded `/api/evaluate` Fallback Schema & Idempotent Analytics Persistence
- **Files Modified / Created**: `src/server/evaluationFallback.ts`, `src/server/routes/interviewRoutes.ts`, `src/lib/prepAnalytics.ts`, `src/components/ResultsView.tsx`, `src/types.ts`, `tests/evaluation-fallback.test.ts`
- **What Changed**: Replaced the legacy hardcoded `83/100` `/api/evaluate` fallback object with a deterministic transcript-grounded analyzer returning the canonical `NormalizedEvaluationOutput` shape (`skillScores`, `questionReviews`, `overallSummary`, `crackProbability`, `studyTopics`) plus `fallback: true` and `warning`. Surfaced the offline rubric banner with a `Retry Live AI Evaluation` trigger in `ResultsView`, prevented empty 0-answer scorecards from polluting history, enforced `session.id` idempotency with in-place fallback-to-live upgrades in `buildUpdatedUserAfterEvaluation`, and eliminated integer rounding drift when `scoreHistory` matches `totalInterviews`.
- **Verification**: Covered by `tests/evaluation-fallback.test.ts` alongside full `compile_applet`, `lint_applet`, and `npm test` runs.

### `L3-3` — Serialized `CryptoVault` Async Operations & Per-Account Deletion Control
- **Files Modified / Created**: `src/lib/CryptoVault.ts`, `src/components/SecurityView.tsx`, `src/App.tsx`, `tests/vault-concurrency.test.ts`
- **What Changed**: Introduced a FIFO promise-chain mutex (`withVaultLock`) serializing all public `CryptoVault` read-modify-write, rotation, session, and wipe operations to prevent concurrent index lost updates. Implemented `deleteVaultUser(email)` (with `deleteKeyFromIDB` cleanup and active session eviction) and exposed a confirmed **Delete Current Account** control in `SecurityView` alongside global wipe.
- **Verification**: Covered by `tests/vault-concurrency.test.ts` (`compile_applet`, `lint_applet`, `npm test`).

### `L3-4` — Server Quota Circuit Breaker, Correlation Tracing, Cookie Partitioning & Graceful Shutdown
- **Files Modified / Created**: `src/server/aiService.ts`, `src/server/securityMiddleware.ts`, `src/server/routes/interviewRoutes.ts`, `src/server/routes/coachingRoutes.ts`, `server.ts`, `tests/server-reliability.test.ts`
- **What Changed**: Added a SHA-256-fingerprinted Gemini quota cooldown map (`AiQuotaCircuitOpenError`, `getAiCircuitStatus`) that short-circuits outbound upstream calls across endpoints when all configured keys enter a 429 cooldown window and emits standard `Retry-After` headers. Added `X-Request-Id` correlation middleware (sanitizing caller IDs and logging 5xx metadata as structured JSON without secrets/bodies), a lightweight `GET /api/health` readiness probe, strict `req.socket.remoteAddress` loopback checks (preventing `Host: localhost` rate-limit spoofing), `Partitioned` on HTTPS `SameSite=None; Secure` session cookies, and clean `SIGTERM`/`SIGINT` HTTP/Vite server shutdown handling.
- **Verification**: Covered by `tests/server-reliability.test.ts` alongside `compile_applet`, `lint_applet`, and `npm test`.

### `L3-5` — TypeScript `strict: true`, React Type Definitions & `aiSchemas` Type Hardening
- **Files Modified**: `tsconfig.json`, `package.json`, `src/lib/aiSchemas.ts`, `src/App.tsx`, `src/components/LearnerView.tsx`, `src/components/ErrorBoundary.tsx`, `tests/server-reliability.test.ts`
- **What Changed**: Enabled `"strict": true` in `tsconfig.json`, installed missing `@types/react` and `@types/react-dom` dev dependencies so JSX and React hooks are statically type-checked instead of defaulting to `any`, replaced all 9 `Record<string, any>` predicates in `src/lib/aiSchemas.ts` with `Record<string, unknown>`, preserved component prop inference through `lazyNamed` in `src/App.tsx`, fixed discriminated union narrowing in `LearnerView.tsx`, removed the `Component` cast workaround in `ErrorBoundary.tsx`, and typed the mock response object in `tests/server-reliability.test.ts`.
- **Verification**: Full strict `tsc --noEmit` (`lint_applet`), production bundle (`compile_applet`), and `npm test` passing cleanly.

### `L3-6` — Curated AI Adversarial Evaluation Harness & SSRF/Zero-Width Sanitization Hardening
- **Files Modified / Created**: `src/server/payloadGuards.ts`, `src/lib/DifficultyOrchestrator.ts`, `tests/ai-eval-harness.test.ts`
- **What Changed**: Created a curated AI adversarial regression suite (`tests/ai-eval-harness.test.ts`) validating prompt injection & zero-width delimiter escape neutralization, malformed/polluted JSON recovery, rubric boundary clamping, and tier calibration monotonicity across `0–25+` years and guardrails. During harness authoring, discovered and fixed zero-width delimiter bypasses (`\u200B–\u200D`, `\uFEFF`) in `sanitizeForPrompt` / `coerceString` and hardened `isSafeHttpsExternalUrl` against embedded URL credentials, IPv4-mapped IPv6 addresses (`::ffff:...`), IPv6 link-local/ULA/unspecified (`fe80::`, `fc00::/7`, `::`), and CGNAT (`100.64.0.0/10`) SSRF vectors.
- **Verification**: Full strict `tsc --noEmit` (`lint_applet`), production bundle (`compile_applet`), and `npm test` passing cleanly.

### `L3-7` — Fingerprint-Cached AI Coaching Insights (`TD-08` Cost & Workflow Optimization)
- **Files Modified / Created**: `src/types.ts`, `src/lib/prepAnalytics.ts`, `src/components/SuggestionsView.tsx`, `src/App.tsx`, `tests/insights-cache.test.ts`
- **What Changed**: Added `CachedInsightsEntry` (`User.cachedInsights`) stored inside the encrypted `CryptoVault` user profile alongside `computeInsightsFingerprint(user)` and `resolveValidCachedInsights(user)`. Updated `SuggestionsView` to key its lifecycle on `fingerprint` (avoiding infinite re-fetch loops when persisting `cachedInsights`), reuse matching insights without issuing duplicate `/api/insights` Gemini requests on repeated visits, and invalidate automatically whenever interviews or resume profiles change (while preserving manual `Refresh Insights`).
- **Verification**: Covered by `tests/insights-cache.test.ts` alongside strict `lint_applet`, `compile_applet`, and `npm test`.

### `L3-8` — Extracted `useResumeUpload` Hook from `SetupView.tsx` with Abort & Race Protection (`TD-07`)
- **Files Modified / Created**: `src/hooks/useResumeUpload.ts`, `src/components/SetupView.tsx`, `tests/resume-upload.test.ts`
- **What Changed**: Extracted resume validation, Base64 encoding, `/api/parse-resume` upload lifecycle, and diagnostic log streaming from `SetupView.tsx` into `src/hooks/useResumeUpload.ts`. Added monotonic upload generation counters and persistent `AbortController` cleanup so superseding uploads, clicking `Remove`, or unmounting `SetupView` immediately cancels in-flight requests and prevents stale writes.
- **Verification**: Covered by `tests/resume-upload.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-9` — Extracted `useLiveTurnController` Hook with Atomic Turn Rollback & Abort Cancellation
- **Files Modified / Created**: `src/hooks/useLiveTurnController.ts`, `src/components/LiveInterviewView.tsx`, `tests/live-turn-controller.test.ts`
- **What Changed**: Extracted the opening-question loader, `/api/interact` retry transport, and candidate turn submission state machine from `LiveInterviewView.tsx` into `src/hooks/useLiveTurnController.ts` (~500 lines removed from the view component). Fixed optimistic `turnCount` drift on failed or errored turn submissions via `computeOptimisticTurnCommit` / `computeTurnRollback`, and chained a session-level `AbortController` through `executeInteractWithRetry` and `sleepWithAbort` so `Discard`, `End & Evaluate`, timer auto-complete, or unmount immediately abort both active HTTP requests and retry backoff sleeps.
- **Verification**: Covered by `tests/live-turn-controller.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-10` — Supply-Chain Lockfile Consolidation & Deterministic Release Gate (`verify:release`)
- **Files Modified / Created / Removed**: Removed stale `bun.lock`, synced `package-lock.json`, updated `package.json`, created `scripts/releaseIntegrity.ts`, `scripts/verify-release.ts`, and `tests/release-integrity.test.ts`
- **What Changed**: Removed the conflicting orphaned `bun.lock` and synchronized `package-lock.json` so `@types/react` and `@types/react-dom` match `package.json` with verified integrity checksums. Added `scripts/releaseIntegrity.ts` and `npm run verify:release` (`scripts/verify-release.ts`) to validate single-lockfile governance, `package.json` ↔ `package-lock.json` parity, `.env.example` credential hygiene, strict TypeScript linting, full test execution, and production bundle compilation in one deterministic command.
- **Verification**: Covered by `tests/release-integrity.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.

### `L3-11` — Portable Privacy Data Export & Backward-Compatible Vault Schema Normalization
- **Files Modified / Created**: `src/lib/CryptoVault.ts`, `src/components/SecurityView.tsx`, `tests/privacy-export.test.ts`
- **What Changed**: Added `normalizeVaultUserRecord` (applied automatically on isolated profile load to repair legacy partial profiles and strip unexpected credential fields), `buildPortableUserArchive` (`schemaVersion: 1` deep-cloned export), and `exportVaultUserData` under `withVaultLock`. Added an **Export My Data (JSON)** control to `SecurityView` using `sanitizeDownloadFilename` so users can download a complete portable copy of their profile, resume, scheduled sessions, and interview transcripts without exposing password hashes, salts, or encryption keys.
- **Verification**: Covered by `tests/privacy-export.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-12` — History Filtering, Sorting, Filtered CSV Export & Atomic Bulk Archive Pruning
- **Files Modified / Created**: `src/lib/prepAnalytics.ts`, `src/components/HistoryView.tsx`, `src/App.tsx`, `tests/history-workflows.test.ts`
- **What Changed**: Added `filterAndSortPastSessions` (supporting company/role/topic/resume search, readiness band filtering, and chronological/score sorting), `buildHistoryCsv` (with spreadsheet formula-injection neutralization aligned with filtered results), and `removePastSessionsFromUser` (atomically recomputing `totalInterviews`, `scoreHistory`, `averageScore`, `companiesInterviewed`, `loginStreak`, and invalidating `cachedInsights`). Wired multi-select bulk deletion, single-session removal, readiness filters, and sort controls into `HistoryView` with inline confirmations.
- **Verification**: Covered by `tests/history-workflows.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-13` — Preserve `bookmarkedQuestionIds` & Nullable `cachedInsights` Across Vault Normalization & Export
- **Files Modified**: `src/lib/CryptoVault.ts`, `tests/privacy-export.test.ts`
- **What Changed**: Updated `normalizeVaultUserRecord`, `PortableUserArchive`, and `buildPortableUserArchive` so `user.bookmarkedQuestionIds` (deduplicated non-empty strings) and `cachedInsights: null` round-trip cleanly across `loadIsolatedAccountProfile` decryption and portable privacy JSON exports without stripping saved Question Bank bookmarks.
- **Verification**: Covered by `tests/privacy-export.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-15` — Bounded Per-Configuration Simulation Cache & `Retry-After` Cooldown Handling
- **Files Modified / Created**: `src/lib/simulationCache.ts`, `src/components/SimulationView.tsx`, `src/hooks/useEncryptedVaultSession.ts`, `tests/simulation-cache.test.ts`, `tests/session-isolation.test.ts`
- **What Changed**: Added a user- and resume-scoped bounded LRU simulation cache (`createSimulationCacheStore`, max 12 entries, 15-minute TTL) that reuses matching question sets without issuing duplicate `/api/simulate-questions` requests, excludes offline `fallback: true` responses from caching, supports an explicit **Generate Fresh Set** bypass, honors `Retry-After` headers/bodies with live cooldown countdowns, and clears all cached prompts/cooldowns on sign-out via `clearClientSessionArtifacts`. Also guarded stale aborted requests with a monotonic request counter so out-of-order responses never overwrite newer configurations.
- **Verification**: Covered by `tests/simulation-cache.test.ts` and `tests/session-isolation.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-16` — Bounded Topic-Scoped Auto-Learner Cache, Race Guards & `Retry-After` Cooldowns
- **Files Modified / Created**: `src/lib/learnerCache.ts`, `src/components/LearnerView.tsx`, `src/hooks/useEncryptedVaultSession.ts`, `tests/learner-cache.test.ts`, `tests/session-isolation.test.ts`
- **What Changed**: Added a normalized user- and topic-scoped bounded LRU learning module cache (`createLearnerCacheStore`, max 16 entries, 20-minute TTL) with defensive array/object cloning and invalid-payload rejection. Wired instant cache hits, an explicit **Refresh Module** bypass, monotonic `requestIdRef` guards against rapid topic switches, and live `Retry-After` cooldown countdowns into `LearnerView.tsx`, and added `clearLearnerCache()` to `clearClientSessionArtifacts()` for cross-session isolation.
- **Verification**: Covered by `tests/learner-cache.test.ts` and `tests/session-isolation.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-17` — Bounded Year 5026 Horizon Dossier Cache, Race Guards & `Retry-After` Cooldowns
- **Files Modified / Created**: `src/lib/horizonCache.ts`, `src/components/HorizonLabView.tsx`, `src/hooks/useEncryptedVaultSession.ts`, `tests/horizon-cache.test.ts`, `tests/session-isolation.test.ts`
- **What Changed**: Added a normalized user- and topic-scoped bounded LRU Horizon dossier cache (`createHorizonCacheStore`, max 12 entries, 30-minute TTL) with defensive cloning and required-field validation. Wired instant dossier cache reuse, an explicit **Refresh Dossier** bypass, monotonic `dossierRequestIdRef` guards, and live `Retry-After` cooldown countdowns into `HorizonLabView.tsx`, and added `clearHorizonCache()` to `clearClientSessionArtifacts()`.
- **Verification**: Covered by `tests/horizon-cache.test.ts` and `tests/session-isolation.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-18` — `Retry-After` Cooldowns & Stale-Request Protection for Career Insights (`SuggestionsView.tsx`)
- **Files Modified / Created**: `src/lib/insightsCooldown.ts`, `src/components/SuggestionsView.tsx`, `src/hooks/useEncryptedVaultSession.ts`, `tests/insights-cooldown.test.ts`, `tests/session-isolation.test.ts`
- **What Changed**: Added `createInsightsCooldownTracker` and bounded `Retry-After` parsing (`src/lib/insightsCooldown.ts`), wired monotonic `requestIdRef` stale-response protection and live `Retry in Ns` cooldown countdowns into `SuggestionsView.tsx` (preserving previously loaded insights under an inline alert banner when manual refreshes fail), and added `clearInsightsCooldown()` to `clearClientSessionArtifacts()`.
- **Verification**: Covered by `tests/insights-cooldown.test.ts` and `tests/session-isolation.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-19` — Persistent Encrypted Question Bank Outline Notes & Archive Export
- **Files Modified**: `src/types.ts`, `src/lib/CryptoVault.ts`, `src/components/QuestionBankView.tsx`, `tests/privacy-export.test.ts`
- **What Changed**: Added optional `questionNotes?: Record<string, string>` to `User`, implemented `normalizeQuestionNotes` (rejecting prototype keys, bounding key/note count and length, and pruning blank drafts), preserved/exported `questionNotes` across `normalizeVaultUserRecord` and `buildPortableUserArchive`, and wired debounced + blur/unmount-flushed persistence into `QuestionBankView.tsx` with account-switch isolation.
- **Verification**: Covered by `tests/privacy-export.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-20` — Session-Keyed Evaluation Cache, Abortable Backoff & `Retry-After` Cooldowns (`ResultsView.tsx`)
- **Files Modified / Created**: `src/lib/evaluationCache.ts`, `src/components/ResultsView.tsx`, `src/hooks/useEncryptedVaultSession.ts`, `tests/evaluation-cache.test.ts`, `tests/session-isolation.test.ts`
- **What Changed**: Added a bounded session-keyed LRU evaluation cache (`createEvaluationCacheStore`, max 8 entries, 60-minute TTL, excluding offline `fallback: true` scorecards) alongside `sleepWithAbort` and `Retry-After` cooldown tracking (`src/lib/evaluationCache.ts`). Wired cache reuse, monotonic `requestIdRef` race guards, abortable `700ms` retry backoff, live `Retry in Ns` countdowns, and fallback-preserving live retries into `ResultsView.tsx`, and added `clearEvaluationCache()` to `clearClientSessionArtifacts()`.
- **Verification**: Covered by `tests/evaluation-cache.test.ts` and `tests/session-isolation.test.ts` alongside `compile_applet`, strict `lint_applet`, and `npm test`.

### `L3-21` — `SetupView` Prefill / Prewarm Synchronization & Full Release Integrity Gate
- **Files Modified / Created**: `src/lib/setupConfig.ts`, `src/components/SetupView.tsx`, `tests/setup-config.test.ts`
- **What Changed**: Extracted pure configuration builders, prop-synchronization, and launch-normalization helpers (`buildInitialSetupConfig`, `syncSetupConfigWithExternalProps`, `finalizeSetupConfigForLaunch`, `isSetupConfigPrewarmReady`) in `src/lib/setupConfig.ts`. Wired `SetupView.tsx` to synchronize late-hydrated or cleared `savedResume` profiles and updated `prefillConfig` props without wiping unrelated selections, bound `focusTopics` inputs to `300` characters, clamp `experience` to `0..25`, normalize launch configs, and guard prewarm calls against quota cooldowns.
- **Verification**: Covered by `tests/setup-config.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.

### `L3-22` — Scheduled Practice Normalization, Vault Hardening & RFC-5545 `.ics` Calendar Export
- **Files Modified / Created**: `src/lib/scheduleManager.ts`, `src/lib/CryptoVault.ts`, `src/components/CalendarWidget.tsx`, `tests/schedule-manager.test.ts`, `tests/privacy-export.test.ts`
- **What Changed**: Created `src/lib/scheduleManager.ts` to validate, sanitize, deduplicate, chronologically sort, and bound (`60` max) `scheduledSessions`, safely format time labels without `"Invalid Date"`, and generate RFC-5545 compliant `.ics` calendar invites with CRLF-injection escaping. Wired `normalizeScheduledSessions` into `CryptoVault.ts` (`normalizeVaultUserRecord` + `buildPortableUserArchive`) and upgraded `CalendarWidget.tsx` with validated scheduling, chronological session display, and per-session `.ics` invite downloads.
- **Verification**: Covered by `tests/schedule-manager.test.ts` and `tests/privacy-export.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.

### `L3-23` — Schema-Verified Portable Vault Backup Restore & Atomic Merge (`SecurityView.tsx` + `CryptoVault.ts`)
- **Files Modified**: `src/lib/CryptoVault.ts`, `src/components/SecurityView.tsx`, `src/App.tsx`, `tests/privacy-export.test.ts`
- **What Changed**: Implemented `mergePortableArchiveIntoUser` and mutex-protected `importVaultUserData` in `src/lib/CryptoVault.ts` to strictly validate `PortableUserArchive` schema v1 exports, block prototype-polluting keys (`__proto__`, `constructor`, `prototype`), normalize sessions/schedules/notes/bookmarks/resume profiles, upgrade fallback sessions in-place when matching live evaluations exist, recompute analytics & practice streaks, and preserve account identity (`id`, `email`, `authProvider`). Wired an **Import Backup (JSON)** control with 5 MB file bounds and live vault state refresh into `SecurityView.tsx` and `App.tsx`.
- **Verification**: Covered by expanded `tests/privacy-export.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.

### `L3-24` — Resilient Certificate Sharing, Credential Fingerprint & PNG Export Recovery
- **Files Modified / Created**: `src/lib/shareCodec.ts`, `src/components/CertificateView.tsx`, `src/components/PublicCertificateView.tsx`, `tests/certificate-sharing.test.ts`
- **What Changed**: Added `buildPublicCertShareUrl`, deterministic `computeCertificateFingerprint` (`IC-XXXX-XXXX-XXXX` verification codes), and `copyTextWithFallback` (graceful fallback when `Permissions-Policy` blocks async Clipboard writes) in `src/lib/shareCodec.ts`. Upgraded `CertificateView.tsx` and `PublicCertificateView.tsx` to display matching Credential IDs across private/public certificates, reveal an inline selectable copy link bar when clipboard APIs are blocked, synchronize `dark`/`light` classes consistently, and surface inline PNG export error recovery with unmount guards.
- **Verification**: Covered by `tests/certificate-sharing.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-25` — Clean TTS Speech Sanitization, Chrome Sentence Chunking & Timer Cleanup (`useSpeechSynthesis.ts` + `speechUtils.ts`)
- **Files Modified / Created**: `src/lib/speechUtils.ts`, `src/hooks/useSpeechSynthesis.ts`, `tests/speech-utils.test.ts`
- **What Changed**: Created `src/lib/speechUtils.ts` with `sanitizeSpeechText` (stripping markdown links, headings, emphasis, fenced code blocks, and inline backticks while preserving readable identifiers like `snake_case`), `splitSpeechSentences` (subdividing long compound clauses within safe browser TTS utterance limits), and `pickSpeechVoice`. Refactored `src/hooks/useSpeechSynthesis.ts` to use `splitSpeechSentences` and `pickSpeechVoice`, guard `window.speechSynthesis` checks safely across environments, skip empty speakable text cleanly, and track/clear all scheduled timers in `stopSpeech()` and hook unmount.
- **Verification**: Covered by `tests/speech-utils.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-26` — SpeechRecognition Delta Hardening, Word-Boundary Transcript Merging & Atomic Exit Locks (`LiveInterviewView.tsx` + `liveTranscript.ts`)
- **Files Modified / Created**: `src/lib/liveTranscript.ts`, `src/components/LiveInterviewView.tsx`, `tests/live-transcript.test.ts`
- **What Changed**: Created `src/lib/liveTranscript.ts` with `extractSpeechRecognitionDelta` (safely guarding sparse/null recognition alternatives), `mergeTranscriptSegment` (joining manual typing and speech recognition deltas on clean word boundaries within `12,000`-char answer bounds), `clampLiveScratchpad` (`16,000`-char bound), `hasLiveSubmittableAnswer`, and `shouldScheduleAutoSubmit`. Wired these into `src/components/LiveInterviewView.tsx`, updated the silence auto-submit timer to reset cleanly when editing the scratchpad, guarded `window.SpeechRecognition` setup, and consolidated `Discard`, `End & Evaluate`, and timer auto-completion under a single `hasTerminatedRef` + `cleanupBeforeExit` lock so recognition, TTS, webcam tracks, and timers cannot double-fire on exit.
- **Verification**: Covered by `tests/live-transcript.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-27` — Pure Session Lifecycle Rules & Side-Effect-Free Vault State Updates (`useEncryptedVaultSession.ts` + `App.tsx`)
- **Files Modified / Created**: `src/lib/vaultSessionRules.ts`, `src/hooks/useEncryptedVaultSession.ts`, `src/App.tsx`, `tests/vault-session-rules.test.ts`
- **What Changed**: Extracted deterministic session lifetime (`isRememberedSessionValid`), inactivity warning/lock (`computeInactivityStatus`), and theme resolution helpers (`resolveThemeForUser`, `resolveNextColorMode`) into `src/lib/vaultSessionRules.ts`. Refactored `src/hooks/useEncryptedVaultSession.ts` to keep `userRef` and `colorModeRef` synchronously aligned so `handleUpdateUser`, `handleToggleColorMode`, and `handleThemeChange` execute DOM updates, `localStorage` writes, and `updateVaultUser` encryption saves cleanly outside React state updater functions. Also added unmount timer cleanup for shortcut announcements and guarded `window.speechSynthesis` checks in `src/App.tsx`.
- **Verification**: Covered by `tests/vault-session-rules.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-28` — Dashboard Score Progression, Live Practice Streaks & Ergonomic Daily Goal Editing (`DashboardView.tsx` + `DailyGoalTracker.tsx` + `Badges.tsx`)
- **Files Modified / Created**: `src/lib/prepAnalytics.ts`, `src/components/DailyGoalTracker.tsx`, `src/components/Badges.tsx`, `src/components/DashboardView.tsx`, `tests/dashboard-metrics.test.ts`
- **What Changed**: Added `clampDailyGoal`, `getEffectivePracticeStreak`, `getEffectiveScoreHistory`, and `getFirstDisplayName` in `src/lib/prepAnalytics.ts`. Fixed `DailyGoalTracker.tsx` so users can freely clear and type new single/double-digit daily session goals with `Enter`/`Escape`/Cancel support before clamping to `1..20`. Upgraded `Badges.tsx` to derive live calendar-day streaks and milestone progression dynamically from `pastSessions` and `scoreHistory`, and updated `DashboardView.tsx` with safe first-name fallbacks, legacy score-curve reconstruction, `%` tooltip formatting, and `prefers-reduced-motion` support.
- **Verification**: Covered by `tests/dashboard-metrics.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-29` — Modular Resume Quality Engine, Expanded Role-Gap Heuristics & Timer Cleanup (`ResumeQualityChecker.tsx` + `resumeQuality.ts`)
- **Files Modified / Created**: `src/lib/resumeQuality.ts`, `src/components/ResumeQualityChecker.tsx`, `tests/resume-quality.test.ts`
- **What Changed**: Extracted `extractMetricsCount`, `analyzeResumeQuality`, and `buildResumeChecklistMarkdown` into `src/lib/resumeQuality.ts`. Expanded role and round gap detection to cover Full-Stack, ML/AI, SRE/DevOps/Cloud, and Behavioural tracks with deduplicated focus topics and control-character sanitization in downloaded Markdown checklists. Refactored `ResumeQualityChecker.tsx` to use the pure module and clean up notice and `URL.revokeObjectURL` timers on unmount.
- **Verification**: Covered by `tests/resume-quality.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-30` — Keyboard Shortcut IME/Input Guards & Accessible Modal Focus Management (`useKeyPress.ts` + `GuideModal.tsx`)
- **Files Modified / Created**: `src/lib/keyboardShortcuts.ts`, `src/hooks/useKeyPress.ts`, `src/components/GuideModal.tsx`, `tests/keyboard-shortcuts.test.ts`
- **What Changed**: Created `src/lib/keyboardShortcuts.ts` (`isEditableEventTarget`, `hasSystemModifierKey`, `shouldIgnoreShortcutEvent`, `findMatchingShortcutBinding`) to block shortcuts during IME composition (`isComposing` / `keyCode === 229`), key repeats, system modifier chords, and editable inputs/ARIA textbox roles. Updated `src/hooks/useKeyPress.ts` to delegate filtering/matching cleanly with `window` guards and `normalizedKeysRef`. Upgraded `src/components/GuideModal.tsx` to capture and restore prior focus safely on open/close, focus the close button via cleaned-up `requestAnimationFrame`, support `ArrowRight`/`ArrowLeft` tab navigation, and update Auto-Send silence calibration copy.
- **Verification**: Covered by `tests/keyboard-shortcuts.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-31` — Auth Form Validation, Password Entropy Semantics & Unmount/Concurrency Hardening (`AuthView.tsx` + `authFormRules.ts`)
- **Files Modified / Created**: `src/lib/authFormRules.ts`, `src/components/AuthView.tsx`, `tests/auth-form-rules.test.ts`
- **What Changed**: Created `src/lib/authFormRules.ts` (`normalizeAuthEmail`, `isValidAuthEmail`, `sanitizeDisplayName`, `evaluatePasswordStrength`, `validateAuthFormSubmission`) to enforce valid email syntax, 6-character minimum length feedback prior to entropy scoring, display-name control-character stripping, and registration password matching. Updated `src/components/AuthView.tsx` to track and clear all choreographed unlock timers on unmount, lock concurrent login/demo submissions, guard post-unmount state updates, reset mode toggles cleanly, and add accessible `role="progressbar"` strength meter attributes, `autoComplete` hints, and inline password-mismatch indicators.
- **Verification**: Covered by `tests/auth-form-rules.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-32` — Question Bank Pure Filtering, Outline-Preserving Prefill & Per-Card Draft Sync (`QuestionBankView.tsx` + `questionBank.ts`)
- **Files Modified / Created**: `src/lib/questionBank.ts`, `src/components/QuestionBankView.tsx`, `tests/question-bank.test.ts`
- **What Changed**: Created `src/lib/questionBank.ts` (`levelToExperienceYears`, `getBookmarkedCountInBank`, `filterBankQuestions`, `buildQuestionFocusTopics`, `buildQuestionLaunchPrefill`, `pickNextRandomQuestion`) so long prompts no longer crowd out candidate approach outlines past `SetupView`'s `MAX_FOCUS_TOPICS_LENGTH` (`300`), saved-tab counts match actual bank entries, search matches categories as well as hints, and consecutive Random Drill clicks avoid immediate repeats. Refactored `src/components/QuestionBankView.tsx` to scope draft-saving state per card (`savingQuestionId`) with `role="status" aria-live="polite"`, update `latestNotesRef` synchronously before debouncing, eliminate stale `onUpdateUser` closures inside timers, and resync externally updated `questionNotes` (e.g., vault backup import) when no local edit is pending.
- **Verification**: Covered by `tests/question-bank.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-33` — Safe History Date Formatting, Modal Focus Restoration & Download Timer Cleanup (`HistoryView.tsx` + `prepAnalytics.ts`)
- **Files Modified**: `src/lib/prepAnalytics.ts`, `src/components/HistoryView.tsx`, `tests/history-workflows.test.ts`
- **What Changed**: Added `formatSafeSessionDate` in `src/lib/prepAnalytics.ts` using `Intl.DateTimeFormat` with strict invalid-date guards and replaced unguarded `date-fns` `format(parseISO(...))` calls in `src/components/HistoryView.tsx` so malformed or legacy timestamps can never throw `RangeError: Invalid time value` and crash the view. Upgraded the History session detail dialog to capture/restore `document.activeElement` strictly on open/close, focus the close button via cleaned-up `requestAnimationFrame`, handle `Escape` with `preventDefault()`, clamp skill bar percentages with `clampScore`, defer and clean up `URL.revokeObjectURL` timers on unmount, respect `useReducedMotion`, and add a Clear filters action in the empty-filter state.
- **Verification**: Covered by expanded `tests/history-workflows.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-34` — Cycle-Safe Temporal Lineage Engine & Non-Destructive D3 Updates (`TemporalDatabaseD3.tsx` + `temporalGraph.ts`)
- **Files Modified / Created**: `src/lib/temporalGraph.ts`, `src/components/TemporalDatabaseD3.tsx`, `tests/temporal-graph.test.ts`
- **What Changed**: Created `src/lib/temporalGraph.ts` (`getDefaultTemporalNodeId`, `filterTemporalNodes`, `resolveSelectedTemporalNode`, and cycle-safe BFS `computeTemporalLineage` guarding against cyclic or dangling prerequisite IDs). Refactored `src/components/TemporalDatabaseD3.tsx` to split D3 SVG structure creation from in-place highlight/visibility/selection updates so hovering, focusing, searching, or selecting nodes never tears down the SVG DOM or drops keyboard focus; also added keyboard `focus`/`blur` lineage previews, `activeEraMode` selection sync, and a Clear filters button in the empty-search state.
- **Verification**: Covered by `tests/temporal-graph.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-35` — Auto-Learner Topic Hardening, Safe URL Validation & Account-Switch Isolation (`LearnerView.tsx` + `learnerUtils.ts`)
- **Files Modified / Created**: `src/lib/learnerUtils.ts`, `src/components/LearnerView.tsx`, `tests/learner-utils.test.ts`
- **What Changed**: Created `src/lib/learnerUtils.ts` (`normalizeLearnerTopic`, `buildLearnerQuickTopics`, `resolveSafeLearnerResourceUrl`, `buildLearnerPracticeFocusTopics`) to collapse whitespace, deduplicate quick-topic pills case-insensitively, restrict external reading links to clean `https:` URLs (rejecting `http:`, `javascript:`, embedded credentials, and non-dotted hosts), and bound `Practice` prefill topics to `MAX_FOCUS_TOPICS_LENGTH`. Hardened `src/components/LearnerView.tsx` to guard empty and IME-composing Enter submissions, track `loadedTopic` independently from draft input (for Refresh, search fallbacks, and Practice handoff), clear expired cooldown errors automatically, re-check abort guards after `await res.json()` on error responses, reset cached state on `user?.id` account switches, and respect `useReducedMotion`.
- **Verification**: Covered by `tests/learner-utils.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-36` — Simulation Stuck-Spinner Fix, Resume-State Sync & Prompt Sanitization (`SimulationView.tsx` + `simulationCache.ts`)
- **Files Modified**: `src/lib/simulationCache.ts`, `src/components/SimulationView.tsx`, `tests/simulation-cache.test.ts`
- **What Changed**: Added `sanitizeSimulationQuestions` in `src/lib/simulationCache.ts` to filter blank/non-string items, normalize whitespace, and bound prompt count (`10`) and length (`600` chars). Fixed `src/components/SimulationView.tsx` so changing filters mid-request increments `requestIdRef`, clears `loading`, and cancels in-flight requests cleanly (eliminating a stuck spinner bug); scoped cooldown error auto-clearing strictly to quota cooldown errors; synced `useResume` and `experience` across account switches and resume removal; clamped experience slider values with `clampExperienceYears`; and normalized `focusTopics` on Practice handoff.
- **Verification**: Covered by expanded `tests/simulation-cache.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-37` — Insights Payload Sanitization, Account-Switch Isolation & Cooldown Scoping (`SuggestionsView.tsx` + `prepAnalytics.ts`)
- **Files Modified**: `src/lib/prepAnalytics.ts`, `src/components/SuggestionsView.tsx`, `tests/insights-cache.test.ts`
- **What Changed**: Added `sanitizeInsightsData` in `src/lib/prepAnalytics.ts` to strip malformed/blank entries, normalize whitespace, bound list counts (`10` strengths/weaknesses, `6` study plan items) and field lengths, reject empty/error payloads, and normalize cached insights inside `resolveValidCachedInsights`. Hardened `src/components/SuggestionsView.tsx` to sanitize live `/api/insights` responses, isolate cached state and in-flight writes across `user.id` account switches, scope cooldown-expiry error clearing strictly to quota cooldown errors via `isCooldownErrorRef`, clear `abortRef` cleanly on cancel/completion, omit empty section cards, normalize `focusTopics` with `normalizeFocusTopics` on Practice handoff, guard missing resume metadata, and respect `useReducedMotion`.
- **Verification**: Covered by expanded `tests/insights-cache.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-38` — Evaluation Normalization, Session-Switch Resets & Accessible Tab Navigation (`ResultsView.tsx` + `evaluationCache.ts`)
- **Files Modified**: `src/lib/evaluationCache.ts`, `src/components/ResultsView.tsx`, `tests/evaluation-cache.test.ts`
- **What Changed**: Added `normalizeEvaluationResult` in `src/lib/evaluationCache.ts` to clamp `overallScore`, `skillScores`, and Q&A ratings into `0..100`, drop blank/invalid `questionReviews`, and trim/filter `improvements` and `studyTopics` before caching or display. Hardened `src/components/ResultsView.tsx` to reset `savedModeRef`, `evaluation`, error state, active tab, expanded review index, and export status whenever `cacheKey` changes; scope cooldown-expiry error clearing strictly to quota cooldown errors via `isCooldownErrorRef`; clear `activeAbortRef` cleanly; honor `useReducedMotion` in `AnimatedScoreNumber` and `CircularCompetencyRing`; add keyboard `ArrowRight`/`ArrowLeft`/`Home`/`End` navigation with `aria-controls`/`tabpanel` roles on the summary tabs; clamp Q&A ratings and PDF skill rows; and render clear empty-state copy on the Roadmap tab.
- **Verification**: Covered by expanded `tests/evaluation-cache.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-39` — Live Certificate Milestones, Account-Switch Reset & Export Safety (`CertificateView.tsx` + `certificates.ts`)
- **Files Modified / Created**: `src/lib/certificates.ts`, `src/components/CertificateView.tsx`, `tests/certificates.test.ts`
- **What Changed**: Created `src/lib/certificates.ts` (`resolveCertificateRecipientName`, `formatCertificateIssueDate`, `buildCertificateMilestones`) reusing `getEffectivePracticeStreak`, `getEffectiveScoreHistory`, and `clampScore` so certificate unlocks reflect live calendar-day streaks and fallback `pastSessions` scores rather than stale stored `loginStreak` or unguarded `scoreHistory`. Refactored `src/components/CertificateView.tsx` to clear selected previews and copy timers on `user.id` changes or when a milestone locks again, guard duplicate PNG exports, sanitize recipient names, and add accessible `role="progressbar"` attributes.
- **Verification**: Covered by `tests/certificates.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-40` — Security Audit Race Protection, Rotation Error Handling & Deferred Export Cleanup (`SecurityView.tsx` + `securityStatus.ts`)
- **Files Modified / Created**: `src/lib/securityStatus.ts`, `src/components/SecurityView.tsx`, `tests/security-status.test.ts`
- **What Changed**: Created `src/lib/securityStatus.ts` (`MAX_BACKUP_FILE_BYTES`, `evaluateSecurityPosture`, `validateBackupFileSize`, `formatBackupImportSummary`) to centralize posture checks, reject empty/oversized backups, and format pluralized restore summaries. Hardened `src/components/SecurityView.tsx` with `auditRequestIdRef` to eliminate stale audit overwrites, caught `rotateVaultKey` failures into a visible `role="alert"` banner, deferred and unmount-cleaned `URL.revokeObjectURL` timers on JSON export, serialized all vault mutation actions via `anyMutationActive`, guarded export/import callbacks across `currentUserEmail` changes, and reset confirmations/status banners on account switch.
- **Verification**: Covered by `tests/security-status.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-41` — Strict Calendar Date Validation & Scheduler Hardening (`CalendarWidget.tsx` + `scheduleManager.ts`)
- **Files Modified**: `src/lib/scheduleManager.ts`, `src/components/CalendarWidget.tsx`, `tests/schedule-manager.test.ts`
- **What Changed**: Added strict UTC calendar round-trip validation (`isValidCalendarDateParts`) in `src/lib/scheduleManager.ts` so impossible rollover dates (e.g., `2026-02-29`, `2026-02-31`, `2026-04-31`) are rejected while valid leap-year dates (`2024-02-29`) pass. Hardened `src/components/CalendarWidget.tsx` to display inline `role="alert"` feedback when time validation fails, switch month buttons to functional state updates, memoize normalized scheduled sessions, reset the schedule form across `user.id` account switches, track and clean up `URL.revokeObjectURL` timers on unmount for `.ics` downloads, and clamp displayed completed session scores with `clampScore`.
- **Verification**: Covered by expanded `tests/schedule-manager.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-42` — Header Menu Keyboard Accessibility, Active-Route Semantics & Focus Restoration (`AppHeader.tsx` + `keyboardShortcuts.ts`)
- **Files Modified**: `src/lib/keyboardShortcuts.ts`, `src/components/layout/AppHeader.tsx`, `tests/keyboard-shortcuts.test.ts`
- **What Changed**: Added pure `getNextMenuFocusIndex` helper in `src/lib/keyboardShortcuts.ts` for roving keyboard navigation (`ArrowDown`, `ArrowUp`, `Home`, `End`) with wrap-around and safe empty/invalid guards. Hardened `src/components/layout/AppHeader.tsx` with `aria-current="page"` on active desktop/mobile navigation and Security buttons, `aria-controls` on the theme and mobile menu triggers, upgraded theme options to `role="menuitemradio"` with `aria-checked` and active `<Check />` feedback via `normalizeThemeVariant`, added initial active-item focus (`requestAnimationFrame` with cleanup), `ArrowDown`/`ArrowUp` menu opening from the theme button, sequential `Escape` dismissal with focus restoration to the triggering button, `pointerdown`/`focusout` outside dismissal for the theme menu, automatic menu dismissal on `user.id` or `view` changes, and a trimmed `'Candidate'` fallback for missing display names.
- **Verification**: Covered by expanded `tests/keyboard-shortcuts.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-43` — Live Answer & Scratchpad IME Composition Submit Guards (`LiveMediaTranscriptPane.tsx`, `LiveInterviewView.tsx` & `keyboardShortcuts.ts`)
- **Files Modified**: `src/lib/keyboardShortcuts.ts`, `src/components/live/LiveMediaTranscriptPane.tsx`, `src/components/LiveInterviewView.tsx`, `tests/keyboard-shortcuts.test.ts`
- **What Changed**: Extracted `isComposingShortcutEvent` (`isComposing || keyCode === 229`) and added `isSubmitShortcutEvent` in `src/lib/keyboardShortcuts.ts` (blocking IME composition, key-repeat floods, and `Alt` modifier chords on `Ctrl/Cmd+Enter`), reusing `isComposingShortcutEvent` inside `shouldIgnoreShortcutEvent`. Applied `isSubmitShortcutEvent` to both live interview submission shortcuts (`LiveMediaTranscriptPane.tsx` response textarea and `LiveInterviewView.tsx` scratchpad editor) and guarded scratchpad `Tab` indentation against active IME composition.
- **Verification**: Covered by expanded `tests/keyboard-shortcuts.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-44` — Public Certificate Download Deduplication & Busy-State Polish (`PublicCertificateView.tsx`)
- **Files Modified**: `src/components/PublicCertificateView.tsx`
- **What Changed**: Added synchronous `isDownloadingRef` deduplication in `handleDownload` to prevent rapid double-clicks from spawning overlapping PNG renders, rejected empty image output into the inline `role="alert"` error banner, disabled the color-mode toggle mid-capture so the rendered PNG matches its captured background, added `aria-busy` and disabled visual states on the Download PNG button, and labeled the initial loading spinner with `role="status"` and `aria-label`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-45` — Safe Achievement Badge Calculations & Certificate Unlock Parity (`Badges.tsx` + `certificates.ts`)
- **Files Modified**: `src/lib/certificates.ts`, `src/components/Badges.tsx`, `tests/certificates.test.ts`
- **What Changed**: Added `buildAchievementBadgesSummary` in `src/lib/certificates.ts` reusing `safeNonNegativeCount`, `getEffectivePracticeStreak`, `getEffectiveScoreHistory`, `clampScore(Math.round(...))`, and `buildCertificateMilestones`. Fixed `src/components/Badges.tsx` to eliminate invalid/negative/`NaN`/fractional interview count displays (e.g., `-2/10`, `NaN/10`) and fixed the certificate CTA mismatch where users with 10–12 interviews were shown "View Unlocked Certificates" despite certificates unlocking at 13 interviews.
- **Verification**: Covered by expanded `tests/certificates.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-46` — Daily Goal Tracker Account-Switch Reset, Focus Flow & IME Guard (`DailyGoalTracker.tsx`)
- **Files Modified**: `src/components/DailyGoalTracker.tsx`
- **What Changed**: Reset edit state and draft value when `user.id` or `goal` changes, moved focus to the numeric input on edit and restored focus to "Edit Goal" on Save/Cancel, guarded `Enter`/`Escape` with `isComposingShortcutEvent` (plus `stopPropagation()` on `Escape`), skipped redundant `onUpdateGoal` saves when the clamped goal is unchanged, and added accessible `role="progressbar"` attributes.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-47` — Diagnostic Logs Safe Copy, Timer Cleanup & Accessible Filtering (`ResumeDiagnosticLogs.tsx`)
- **Files Modified**: `src/components/ResumeDiagnosticLogs.tsx`
- **What Changed**: Replaced direct `navigator.clipboard.writeText` with `copyTextWithFallback` and inline copy-failed feedback, cleared copy timeout handles on unmount or log reset, changed Copy Trace to copy the currently visible filtered entries (disabled when empty), reset `filterMode` and copy state when logs are cleared, added `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation plus `aria-controls`/`tabpanel` roles on filter tabs and collapse toggle, disabled Clear during active parsing, and scoped auto-scrolling to `visibleLogs.length`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-48` — Error Boundary Recovery, Repeat-Crash Guidance & Accessibility (`ErrorBoundary.tsx`)
- **Files Modified**: `src/components/ErrorBoundary.tsx`
- **What Changed**: Added accessible `role="alert"`, `aria-labelledby`, and `aria-describedby` semantics, moved focus to the recovery heading when an error occurs, marked decorative icons `aria-hidden`, added optional `resetKey` and `onReset` recovery hooks, guarded `window.location.reload()`, and promoted Reload Page with clearer guidance if a view crashes again immediately after Reset View.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-49` — Horizon Lab Search Guards, Account-Switch Isolation & Accessible Tabs (`HorizonLabView.tsx`)
- **Files Modified**: `src/components/HorizonLabView.tsx`
- **What Changed**: Guarded the Horizon Lab research input Enter shortcut with `!e.nativeEvent.repeat`, `!isComposingShortcutEvent(e.nativeEvent)`, `!loadingDossier`, and non-empty topic checks; aligned input length with the backend `120`-character cap; disabled research submit buttons when the topic is blank; isolated dossier state and aborted in-flight requests on `user.id` account switches; scoped cooldown-expiry error clearing strictly to quota cooldown errors via `isCooldownErrorRef`; cleared `dossierAbortRef` cleanly on abort/completion; and upgraded the section tabs with roving `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation (reusing `getNextMenuFocusIndex`) plus `aria-controls`/`tabpanel` semantics.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-50` — Horizon Lab Dossier Payload Sanitization (`horizonCache.ts` + `HorizonLabView.tsx`)
- **Files Modified**: `src/lib/horizonCache.ts`, `src/components/HorizonLabView.tsx`, `tests/horizon-cache.test.ts`
- **What Changed**: Added `sanitizeHorizonDossier` in `src/lib/horizonCache.ts` to reject malformed or incomplete dossier objects, strip control characters, normalize whitespace, cap field lengths (`topic` 120, titles 160, narratives 1200, cells 400, questions 500) and list counts (`6` comparison rows, `8` frontier questions), and filter invalid array entries. Wired `sanitizeHorizonDossier` into both `createHorizonCacheStore.set` and live `/api/horizon-research` responses in `src/components/HorizonLabView.tsx`, showing a clear inline error if a live response is incomplete.
- **Verification**: Covered by expanded `tests/horizon-cache.test.ts` alongside `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-51` — Platform Guide Modal Focus Trap, Scroll Lock & Tab Navigation (`GuideModal.tsx`)
- **Files Modified**: `src/components/GuideModal.tsx`
- **What Changed**: Stabilized `onClose` via ref so parent re-renders never prematurely restore focus outside the open dialog, added a `Tab`/`Shift+Tab` focus trap and background body scroll lock while open, stopped `Escape` propagation cleanly, skipped focus restoration when navigating away via `jumpTo`, reset body scroll position when changing sections, and upgraded section tabs with roving `tabIndex`, `ArrowRight`/`ArrowLeft`/`Home`/`End` navigation moving focus to the active tab, `aria-controls`/`tabpanel` roles, and `aria-hidden` decorative icons.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-52` — Temporal Database Graph Keyboard, Focus, Resize & Cleanup Hardening (`TemporalDatabaseD3.tsx`)
- **Files Modified**: `src/components/TemporalDatabaseD3.tsx`
- **What Changed**: Changed the SVG container from `role="img"` to `role="group"` so interactive nodes remain exposed to assistive technology, added roving `tabindex` with `ArrowRight`/`ArrowLeft`/`ArrowDown`/`ArrowUp`/`Home`/`End` navigation (ordered chronologically by epoch and domain, reusing shared `keyboardShortcuts` helpers) plus `Escape` hover reset and IME/modifier/repeat guards, captured and restored keyboard focus across SVG rebuilds inside Effect cleanup before DOM removal, used safe node lookup instead of interpolated attribute selectors, throttled `ResizeObserver` updates via `requestAnimationFrame` with initial width measurement and full cleanup, cleared D3 listeners on teardown, cleared stale hover state when era or filters hide a node, marked filtered-out nodes `aria-hidden`/`aria-disabled`/`pointer-events: none`, added native `<title>` tooltips for truncated labels, wired `Escape` to clear search input, added `aria-pressed` on visible nodes and `role="group"` on domain filters, and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-53` — Question Bank Tabs, Outline Flushing & Filter State Hardening (`QuestionBankView.tsx`)
- **Files Modified**: `src/components/QuestionBankView.tsx`
- **What Changed**: Fixed the Saved Bookmarks empty state to distinguish zero bookmarks from filters matching none, reset `expandedTipsId` and `lastDrillIdRef` on `user.id` account switches, flushed pending outline draft notes before collapsing/switching prep panels or launching a practice session, added `Escape` clearing in search (with IME guard) and `Escape` close/focus-restore in outline editors, upgraded All/Saved views to an accessible `role="tablist"` with roving `tabIndex`, `ArrowRight`/`ArrowLeft`/`Home`/`End` keyboard navigation (reusing shared `keyboardShortcuts` helpers), and `role="tabpanel"` linkage, wired `aria-controls` on Prep & Outline toggles, disabled bookmark buttons when read-only (`!onUpdateUser`), added `role="status"` on the filtered count, and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-54` — History View State Resets, Modal Focus Trap & Deletion Guards (`HistoryView.tsx`)
- **Files Modified**: `src/components/HistoryView.tsx`
- **What Changed**: Reset open modal, selections, confirmations, and filters on `user.id` account switches, closed open session detail modals and reset bulk-delete confirmations (via a pure effect using `selectedIdsRef`) when sessions are removed externally, added synchronous `isDeletingRef` + disabled states to prevent duplicate deletion requests, hardened the session detail modal with a `Tab`/`Shift+Tab` focus trap, background body scroll lock, IME-safe sequential `Escape` (cancelling inline delete confirmation first), and skipped focus restoration when navigating away or deleting the open session, added `Escape` clearing in search, surfaced inline filtered counts and Clear filters controls whenever filters are active, added `role="progressbar"` semantics to skill bars, and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-55` — Learner View Account Isolation, Payload Validation & Accessibility (`LearnerView.tsx`)
- **Files Modified**: `src/components/LearnerView.tsx`
- **What Changed**: Reset topic, loaded topic, cooldown error tracking, request ID, and abort refs when `user.id` switches so private topics or stale requests never carry across accounts; cleared `abortRef` cleanly in `finally` and unmount cleanup; rejected incomplete live `/api/learner` responses when `setCachedLearnerModule` rejects them instead of rendering malformed modules; added a cooldown-aware Retry button to the error banner; hardened the search input `Enter` shortcut with shared IME, repeat, and system-modifier guards plus `Escape` clearing; normalized quick-topic `aria-pressed` comparison and wrapped quick topics in a labeled `role="group"`; added `role="status"` on loading state, `sr-only` new-tab hints on external links, `aria-hidden` on decorative icons/bullets, `padStart(2, '0')` prompt numbering, safe `lastUpdated` fallback, and hid empty module sections.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-56` — Suggestions View Refetch Stability, Account Guards & Accessibility (`SuggestionsView.tsx`)
- **Files Modified**: `src/components/SuggestionsView.tsx`
- **What Changed**: Stabilized `onUpdateUser` via ref so parent re-renders never abort or re-trigger in-flight `/api/insights` calls; checked `startedUserId` consistently in `catch` and `finally`, invalidated `requestIdRef` and cleared `abortRef` on `user.id` switches, defaulted blank candidate names to `'Candidate'`, disabled Retry buttons while loading, added `flex-wrap` to the error banner for narrow screens, added `aria-busy` on Refresh Insights and `role="status"` on loading state, formatted focus indices with `padStart(2, '0')` and `tabular-nums`, and marked decorative icons and bullets `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-57` — Simulation View Account Resets, Request Guards & Accessibility (`SimulationView.tsx`)
- **Files Modified**: `src/components/SimulationView.tsx`
- **What Changed**: Reset experience fallback (`3` when no resume), `useResume`, and stale error messages on `user.id` switches and cache-key misses; added `loading` duplicate-call and `startedUserId` checks in `handleGenerate` plus `abortRef` cleanup in `finally` and unmount teardown; switched configuration updates to functional `setConfig` updaters; linked Difficulty Calibration buttons with `role="group"`/`aria-labelledby`; added `aria-busy` on Generate, `role="status"` on loading state, `focus-within` border styling on the resume toggle, `padStart(2, '0')` prompt numbering with `tabular-nums`, and `aria-hidden` on decorative icons and arrows.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-58` — Certificate View Export Guards, Copy Feedback & Accessibility (`CertificateView.tsx`)
- **Files Modified**: `src/components/CertificateView.tsx`
- **What Changed**: Added synchronous `isDownloadingRef` duplicate-export guard, rejected empty/invalid `toPng` data URLs, checked account and selected-certificate identity after async PNG export and clipboard copy, cleared `copiedUrl` when clipboard fallback triggers, cleared `copyTimerRef` on expiry, added IME-safe `Escape` back navigation from preview with focus restoration to the triggering card button (also used by the Back button), added `aria-busy` and disabled cursor styling on Download PNG, `role="status"` on the manual share box, `sr-only` new-tab hint on Share Credential, and `aria-hidden` on decorative icons and spinner.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-59` — Session Setup View State Guards, Dropzone Polish & Accessibility (`SetupView.tsx`)
- **Files Modified**: `src/components/SetupView.tsx`
- **What Changed**: Reused `clampExperienceYears` in `handleParsedResume` and the experience slider handler to prevent `NaN` values, guarded displayed resume years with `Number.isFinite`, added synchronous `isStartingRef` and `isLaunching` guards in `handleStart` (including checking `parsing`, safe `speechSynthesis` unlock try/catch, and `aria-busy`/disabled cursor styling on Launch), converted remaining stale `setConfig` writes to functional updaters, normalized tailored focus-topic chips via `normalizeFocusTopics` with `aria-pressed` state, hardened the resume dropzone keyboard handler with shared IME/repeat/system-modifier guards, prevented `onDragLeave` child-element flicker, added `aria-busy` and `focus-visible` ring styling on the dropzone, linked preset/round-type/difficulty/suggested-topic groups with `role="group"` and labels, added `focus-within` border styling on the Bar-Raiser toggle, and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-60` — Results View Callback Stability, PDF Export Guards & Accessibility (`ResultsView.tsx`)
- **Files Modified**: `src/components/ResultsView.tsx`
- **What Changed**: Stabilized `session` and `onSaveScore` via refs so parent re-renders with new inline callbacks never abort or restart in-flight `/api/evaluate` requests; aborted active requests, invalidated `requestIdRef`, cleared `exportResetTimerRef`, and reset download state on `cacheKey` switches; matched live/fallback `savedModeRef` semantics on cache hits; added synchronous `isDownloadingRef` duplicate-export protection and `cacheKey`/mount checks after dynamically importing the PDF exporter; hardened summary tab keyboard navigation with shared IME, repeat, and system-modifier guards plus `getNextMenuFocusIndex`; wired Q&A accordion `aria-controls` and `role="region"` panels; removed the static `aria-label` that masked dynamic PDF button state and added `aria-busy`, disabled cursor styling, and an `sr-only` status announcer; added `role="status"` on the loading screen, guarded `session.experience` with `Number.isFinite` and `evaluation.deepDive` as a non-empty string, and marked decorative icons and the loading spinner `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-61` — Security View Mutation Locks, Timer Cleanup, Confirmation Escape & Accessibility (`SecurityView.tsx`)
- **Files Modified**: `src/components/SecurityView.tsx`
- **What Changed**: Added a synchronous `isMutatingRef` lock alongside `anyMutationActive` across key rotation, export, import, account deletion, and vault wipe so rapid double-clicks cannot race; added `catch` handlers with clear error banners to account deletion and vault wipe; cleared `rotateTimerRef` and `exportTimerRef` on account switches, unmount, and timeout expiry; guarded async status updates and timer resets against account switches (`currentUserEmailRef`); disabled `Re-Run Live Audit` while mutations run and disabled `Cancel` buttons while delete/wipe execute; added IME-safe `Escape` cancellation for inline delete/wipe confirmations with focus restoration to the triggering buttons; added `flex-wrap` on the wipe confirmation row; added `aria-busy` and disabled cursor styling on action buttons; and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-62` — Dashboard View Numeric Guards, Chart Accessibility & Reduced Motion (`DashboardView.tsx`)
- **Files Modified**: `src/components/DashboardView.tsx`
- **What Changed**: Reused `clampScore` across chart data, competency bars, and average score display; guarded `formatTimeSpent`, `getRankInfo`, `totalInterviews`, `averageScore`, resume skills/projects counts, bookmark counts, and companies count against `NaN`, negative, or missing values; memoized Score Progression chart data and added a descriptive `role="img"` `aria-label` summary, `minWidth={0}` on `ResponsiveContainer`, safe null-handling in the chart `Tooltip`, and `isAnimationActive={!prefersReducedMotion}` on the `Area`; added `role="progressbar"` semantics to the Readiness Tier and Competency Breakdown bars; honored `prefersReducedMotion` on Readiness Tier animation and progress transitions; reused `handleLaunch` for `CalendarWidget`; added `focus-visible` ring styling on studio tool buttons; and marked decorative icons and icon containers `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-63` — Calendar Widget Draft Resets, Escape Handling & Accessibility (`CalendarWidget.tsx`)
- **Files Modified**: `src/components/CalendarWidget.tsx`
- **What Changed**: Reset draft schedule form fields (`company`, `role`, `type`, `time`) and focus-restore flags on `user.id` switches; added IME-safe `Escape` closing for the schedule form with focus restoration to the `Schedule Session` toggle (also restored after saving); wired `aria-expanded`/`aria-controls` on the form toggle and `aria-invalid` on the time input; guarded add/delete actions and disabled Schedule/Save/Add/Delete buttons when `!onUpdateUser`; wrapped `.ics` export in a `try/catch` that surfaces errors visibly; guarded `pastSessions` with `Array.isArray` and completed session scores with `Number.isFinite`; enriched day button labels with today/completed/scheduled status and `aria-current="date"`; added `aria-live="polite"` on the month label and `role="group"` on the calendar grid; added `focus-visible` focus rings and `flex-wrap` on empty-state actions; and marked decorative icons and dots `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-64` — Resume Quality Checker State Resets, Download Error Handling & Tablist Accessibility (`ResumeQualityChecker.tsx`)
- **Files Modified**: `src/components/ResumeQualityChecker.tsx`
- **What Changed**: Reset filter selection to `all`, cleared download notices, and cancelled notice timers when the resume changes, clears, or enters scanning (`parsing`); replaced the boolean notice with `downloadStatus` (`idle`/`saved`/`error`), guarded `handleDownloadChecklist` when unavailable, wrapped `Blob`/object-URL anchor download in `try/catch` with safe cleanup and error feedback, and cleared transient notices on re-scan; upgraded the filter segmented control to a full WAI-ARIA tablist with roving `tabIndex`, `id`/`aria-controls`, matching `role="tabpanel"`, and IME/repeat/modifier-safe keyboard navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End` via shared `getNextMenuFocusIndex`); removed the static `aria-label` that masked dynamic download status text, added an `sr-only` `role="status"` live announcer for checklist download and re-scan updates, and added `role="status"` on the scanning state box; added defensive guards for `alerts`, `recommendedTopics`, `metricsCount`, and `verbCount`; added `focus-visible` ring styling on interactive buttons; and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-65` — Resume Diagnostic Logs Copy Race Guards, Safe Formatting & Tablist Accessibility (`ResumeDiagnosticLogs.tsx`)
- **Files Modified**: `src/components/ResumeDiagnosticLogs.tsx`
- **What Changed**: Reused shared IME, repeat, and system-modifier guards plus `getNextMenuFocusIndex` for filter tab keyboard navigation; generated unique ARIA IDs with `useId` and linked tabs to `role="tabpanel"` via `aria-labelledby`; added `copyRequestIdRef` race protection and `try/catch` error handling around `copyTextWithFallback`; reset copy status when switching filters or clearing logs and guarded clear while `parsing`; added defensive `Array.isArray` and field-type guards when rendering and formatting log entries, plus singular/plural issue count grammar; added an `sr-only` `role="status"` live announcer for copy status, scoped `aria-live` on the feed to active parsing so tab switches are not noisy, made the scrollable log feed keyboard-focusable (`tabIndex={0}`), added `focus-visible` rings on interactive controls, and marked remaining decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-66` — Auth View Submission Lock, Mode Guards & Accessibility (`AuthView.tsx`)
- **Files Modified**: `src/components/AuthView.tsx`
- **What Changed**: Added a synchronous `isSubmittingRef` lock alongside `loadingAction` across email submit, guest demo, and quick-connect actions so rapid double-clicks cannot trigger parallel vault operations; cleared `forgotTimerRef` when starting any auth action; disabled mode toggles (`Forgot password?`, `Local Demo Mode`, `Create one / Sign in / Back to Sign In`) and password visibility toggles while an auth action is running; reset password visibility flags when switching modes and cleared stale errors when toggling Local Demo Mode; added `aria-busy` on the form and auth action buttons plus `disabled:cursor-not-allowed`; linked password strength and confirm-password mismatch messages via `aria-describedby` (with `role="alert"` on mismatch); added `aria-pressed` to password visibility toggles and the matching `aria-label` on the mobile theme toggle; added `focus-visible` focus rings across interactive controls; and marked decorative icons and quick-connect avatar badges `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-67` — Live Interview Media/Speech Lifecycle Guards, Mic Recovery Notice & Accessibility (`LiveInterviewView.tsx`)
- **Files Modified**: `src/components/LiveInterviewView.tsx`
- **What Changed**: Guarded initial countdown seconds and silence patience against invalid calibration numbers and paused the interview timer during `openingError`; added unmount/termination guards on `onFinishSpeaking`, speech-recognition auto-restart, and late webcam stream resolution (stopping orphaned tracks when the camera is turned off or the view exits); surfaced dismissible `micNotice` alerts when speech recognition disables the microphone (`not-allowed`, `audio-capture`, or `network`) and cleared them when toggling the mic; prevented `Tab` key interception with system modifiers (`hasSystemModifierKey`), read the live `target.value`, and clamped caret positioning after indentation; honored `prefersReducedMotion` on transcript auto-scrolling and alert transitions; added `role="timer"` (`aria-live="off"`) with a descriptive remaining-time label, `focus-visible` focus rings on header action buttons, and `aria-hidden` on decorative header icons and containers.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-68` — Live Interviewer Stage Avatar Recovery, Single Live Region & Reduced Motion (`LiveInterviewerStage.tsx`)
- **Files Modified**: `src/components/live/LiveInterviewerStage.tsx`
- **What Changed**: Tracked `failedAvatarSrc` per portrait URL so switching interviewer voice gender retries the new portrait instead of staying stuck on fallback initials; aligned `statusIndicator` with `openingError` when no opening question is loaded; guarded `turnCount`, `roundType`, and empty question text; consolidated duplicate mobile and desktop `role="status"` live regions into a single `sr-only` announcer and surfaced the turn count on mobile; honored `prefersReducedMotion` on the speaking equalizer bars; added `disabled:cursor-not-allowed`, muted-state tooltip copy, `aria-busy` on follow-up thinking and retry controls, `focus-visible` rings on action buttons, and `aria-hidden` on decorative icons, equalizer bars, avatar fallback, and loading skeletons.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-69` — Live Media & Transcript Input Bounds, Log Semantics & Accessibility (`LiveMediaTranscriptPane.tsx`)
- **Files Modified**: `src/components/live/LiveMediaTranscriptPane.tsx`
- **What Changed**: Added `maxLength={MAX_LIVE_ANSWER_CHARS}`, `aria-describedby` linking to the shortcut/auto-send hint, and a near-limit character counter on the answer textarea; guarded `devices`, `history`, and `silencePatienceMs` against invalid values; added `role="alert"` on the camera error fallback card; added `disabled:opacity-40`, `disabled:cursor-not-allowed`, `flex-wrap`, and `focus-visible` rings across camera, mic, hint, and send controls; upgraded the scrollable conversation transcript to a keyboard-focusable `role="log"` region with `aria-live="polite"`, `aria-label`, and safe word wrapping (`whitespace-pre-wrap break-words`) for long messages, scratchpads, and drafts; and marked decorative icons and overlays `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-70` — Live Scratchpad & Controls Tablist, Length Bounds & Focus Restoration (`LiveScratchpadControlsPane.tsx`)
- **Files Modified**: `src/components/live/LiveScratchpadControlsPane.tsx`
- **What Changed**: Upgraded the `Code Pad` / `Architecture Notes` segmented control to a full WAI-ARIA tablist with unique IDs (`useId`), roving `tabIndex`, `aria-controls`, linked `role="tabpanel"`, and IME/repeat/modifier-safe keyboard arrow navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End` via shared `getNextMenuFocusIndex`); added `maxLength={MAX_LIVE_SCRATCHPAD_CHARS}`, `aria-describedby` linking to the line/character counter, and a near-limit indicator on the scratchpad textarea; clamped inserted snippet templates with `clampLiveScratchpad` and disabled them at the limit; restored focus to the textarea after clearing scratchpad content; guarded `scratchpadText` and `silencePatienceMs` against invalid values; removed misleading `aria-pressed` semantics from the voice-gender cycle button in favor of a clear `aria-label`; grouped Session Controls with `role="group"`; added `focus-visible` rings across all controls; and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-71` — Live Resume Drawer Empty-State Guards, Escape Close & Accessibility (`LiveResumeDrawer.tsx`)
- **Files Modified**: `src/components/live/LiveResumeDrawer.tsx`
- **What Changed**: Guarded `skills`, `projects`, and `tailoredAngles` with `Array.isArray` and non-empty string filters plus `"None parsed"` empty-state fallbacks; added fallback header labels when candidate name or filename is blank; added `role="region"` with `aria-labelledby` (`useId`), IME/repeat/modifier-safe `Escape` closing when focus is inside the drawer, `useReducedMotion` transitions, truncation/wrapping safety for long names and text, a `focus-visible` ring on the close button, and `aria-hidden` on decorative icons.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-72` — Live Audio Waveform Telemetry Guards, Pause Consistency & Accessibility (`AudioWaveformVisualizer.tsx`)
- **Files Modified**: `src/components/live/AudioWaveformVisualizer.tsx`
- **What Changed**: Clamped `rmsLevel` safely to `[0, 1]` with finite checks and added fallback labels for blank or paused `dbLabel` values; zeroed the meter bar while `isThinking`, `isSpeaking`, or `paused` so it matches paused status copy; honored `useReducedMotion` on the level meter bar transition; wrapped the widget in `role="region"` with `aria-label`, added a discrete `sr-only` `role="status"` announcer that skips rapid voice-level flicker, expanded `min-w-[4rem]` for longer labels like `Unavailable`, added `min-w-0` overflow guards, and marked decorative icons `aria-hidden`.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-73` — Practice History Error Handling, Data Guards & Modal Safety (`HistoryView.tsx`)
- **Files Modified**: `src/components/HistoryView.tsx`
- **What Changed**: Added inline dismissible `actionNotice` banners (`role="alert"`/`role="status"`) and `try/catch` error handling for both session deletion and CSV/Markdown Blob exports (with safe cleanup and timer cancellation on unmount/account switch); guarded `pastSessions`, `improvements`, `studyTopics`, scores (`normalizeScore` clamped to `0–100`), and blank company/role/outcome strings; locked modal close, Escape, backdrop click, and row checkboxes while deletion is active (`aria-busy`); added `hasSystemModifierKey` and repeat guards on Escape handlers; honored `prefersReducedMotion` on modal backdrop/dialog transitions; added `focus-visible` rings, `disabled:cursor-not-allowed`, `aria-hidden` bullets, and `break-words`/`min-w-0` overflow safety.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-74` — Question Bank Save Error Handling, Outline Counter & Keyboard Polish (`QuestionBankView.tsx`)
- **Files Modified**: `src/components/QuestionBankView.tsx`
- **What Changed**: Added `try/catch` error handling with a dismissible `role="alert"` banner for outline saves, bookmarks, and unmount flushes; added `aria-describedby` helper copy and a near-limit character counter (`>= 1200` / `1500`) on the approach outline textarea; guarded `bookmarkedQuestionIds`, `tips`, and `timesAsked` (with singular/plural grammar); added repeat and modifier-key guards on tab navigation and Escape handlers; disabled `Random Drill` when empty; added `flex-wrap`, `min-w-0`/`break-words`, `aria-hidden` hint bullets, and `focus-visible` rings across all controls.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-75` — Quick Guide Modal Keyboard Safety, Unique ARIA IDs & Focus Polish (`GuideModal.tsx`)
- **Files Modified**: `src/components/GuideModal.tsx`
- **What Changed**: Added unique `useId`-based ARIA relationships for the dialog title, tabs, and tabpanel; guarded `initialSection` with `resolveGuideSection` falling back to `'workflow'`; added IME, system-modifier, and repeat guards on both `Escape` and arrow-key tab navigation; scrolled newly focused tabs into view on narrow screens; made the scrollable tabpanel keyboard-focusable (`tabIndex={0}`); reset `skipRestoreFocusRef` on cleanup; added `focus-visible` rings, `min-w-0`/`break-words` guards, and `aria-hidden` on decorative icons.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-76` — Question Generator Request Lock, Cancel Escape Hatch & Accessibility (`SimulationView.tsx`)
- **Files Modified**: `src/components/SimulationView.tsx`
- **What Changed**: Added synchronous `isGeneratingRef` lock to block rapid double-click duplicate requests; added a `Cancel` button during active generation that aborts cleanly and announces cancellation; resynced `cooldownSeconds` on configuration changes; added a discrete `sr-only` `role="status"` announcer for generated/cached/canceled states; replaced the masking `aria-label` on the experience slider with `aria-valuetext` pairing years and tier; added blank resume filename fallback; replaced internal API copy (`no extra API call`) with `Cached locally`; added `flex-wrap`, `min-w-0`/`break-words`, and `focus-visible` rings across all controls.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-77` — Insights & Suggestions Request Guards, Cache Safety & Accessibility (`SuggestionsView.tsx`)
- **Files Modified**: `src/components/SuggestionsView.tsx`
- **What Changed**: Added synchronous `isFetchingRef` lock on user-triggered refreshes and retries, a `Cancel` button during active loading, and a discrete `sr-only` `role="status"` announcer; safely caught sync/async rejections when persisting cached insights in the background; resynced `cooldownSeconds` on account changes; added `Array.isArray` and blank-string guards across `scoreHistory`, `pastSessions`, `improvements`, resume `skills`/`fileName`, and insight sections plus an empty-content fallback state; and added `min-w-0`/`break-words` overflow protection and `focus-visible` rings across all controls.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-78` — Documentation & Project Reference Synchronization (`README.md`)
- **Files Modified**: `README.md`
- **What Changed**: Updated the Live Studio breakdown to reflect modular `src/components/live/` components; corrected the `SimulationView.tsx` description to AI Question Simulation (5 tailored prompts with local caching, cooldowns, and cancel support); documented `ResumeQualityChecker.tsx`, `ResumeDiagnosticLogs.tsx`, and updated `SuggestionsView.tsx`, `QuestionBankView.tsx`, and `HistoryView.tsx` details; synced the API Reference table to all 10 live endpoints (including `/api/session`, rate-limit-exempt `/api/health`, `/api/security-status`, `/api/simulate-questions`, and updated `/api/insights` keys); refreshed the Project Structure tree (`scripts/verify-release.ts`, `tests/`, `src/server/`, new `src/lib/` helpers, `src/components/layout/`, `src/components/live/`, and `ErrorBoundary.tsx`); and added `npm test`, `npm run verify:release`, and a Testing & Verification summary to the development commands section.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test`, and `npm run verify:release`.
### `L3-79` — Secret-Scan Release Gates, `.gitignore` Verification & Key Log Hardening (`releaseIntegrity.ts`, `ApiManager.ts`, `release-integrity.test.ts`)
- **Files Modified**: `scripts/releaseIntegrity.ts`, `src/lib/ApiManager.ts`, `tests/release-integrity.test.ts`
- **What Changed**: Audited the full workspace for the reported Google API key leak in `firebase-applet-config.json` (confirmed zero matches and no Firebase config file exist in the current workspace, and `.gitignore` already excludes it). Hardened `ApiManager.removeCurrentKey()` so it logs only the key slot index rather than key prefix characters; added `validateGitignoreHygiene` and `scanWorkspaceForSecrets` to `verifyWorkspaceSupplyChain` (reporting filenames and pattern labels without echoing matched values); assembled synthetic key test fixtures dynamically; and added unit tests covering both new checks.
- **Verification**: Verified via `compile_applet`, strict `lint_applet`, `npm test` (`138/138`), and `npm run verify:release` (`138/138`).





