import { InterviewConfig, InterviewPhase } from '../types';
import { apiFetch } from './sessionToken';

export interface PrewarmedTurnResult {
  text?: string;
  error?: boolean;
  quotaExceeded?: boolean;
  difficultyTier?: number;
  baseTier?: number;
  tierLabel?: string;
  tierShift?: 'up' | 'down' | 'steady';
  adaptiveDelta?: number;
  phase?: InterviewPhase;
}

interface PrewarmEntry {
  promise: Promise<PrewarmedTurnResult | null>;
  startedAtMs: number;
  settledAtMs?: number;
  status: 'pending' | 'resolved' | 'failed';
  controller?: AbortController;
}

const prewarmCache = new Map<string, PrewarmEntry>();
const QUOTA_COOLDOWN_MS = 60_000;
let quotaCooldownUntil = 0;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function markQuotaCooldown(durationMs = QUOTA_COOLDOWN_MS): void {
  quotaCooldownUntil = Math.max(quotaCooldownUntil, Date.now() + durationMs);
  prewarmCache.clear();
  console.warn('[Prewarm] Quota cooldown engaged', {
    cooldownMs: durationMs,
    cooldownUntil: new Date(quotaCooldownUntil).toISOString(),
  });
}

export function isQuotaCooldownActive(): boolean {
  return Date.now() < quotaCooldownUntil;
}

export function getConfigPrewarmSignature(config: InterviewConfig): string {
  return JSON.stringify({
    company: config.company,
    role: config.role,
    type: config.type,
    experience: config.experience,
    difficulty: config.difficulty,
    strictMode: Boolean(config.strictMode),
    startWithResume: config.startWithResume !== false,
    focusTopics: (config.focusTopics || '').trim(),
    resumeId: config.resumeProfile?.id || 'none',
  });
}

export function getPrewarmSnapshot(config: InterviewConfig): {
  exists: boolean;
  status: 'none' | 'pending' | 'resolved' | 'failed';
  ageMs: number;
} {
  const signature = getConfigPrewarmSignature(config);
  const entry = prewarmCache.get(signature);
  if (!entry) {
    return { exists: false, status: 'none', ageMs: 0 };
  }
  return {
    exists: true,
    status: entry.status,
    ageMs: Math.round(nowMs() - entry.startedAtMs),
  };
}

export function prewarmOpeningTurn(
  config: InterviewConfig
): Promise<PrewarmedTurnResult | null> {
  if (!config.company || !config.role) {
    console.info('[Prewarm] Skipped prewarm: incomplete config');
    return Promise.resolve(null);
  }
  if (isQuotaCooldownActive()) {
    console.warn('[Prewarm] Skipped prewarm: quota cooldown active');
    return Promise.resolve(null);
  }

  const signature = getConfigPrewarmSignature(config);
  const existing = prewarmCache.get(signature);
  if (existing) {
    console.info('[Prewarm] Reusing existing prewarm entry', {
      company: config.company,
      role: config.role,
      status: existing.status,
      elapsedMs: Math.round(nowMs() - existing.startedAtMs),
    });
    return existing.promise;
  }

  // Keep cache bounded cleanly to the latest few configs
  if (prewarmCache.size > 4) {
    const oldestKey = prewarmCache.keys().next().value;
    if (oldestKey) prewarmCache.delete(oldestKey);
  }

  const startedAtMs = nowMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    console.warn('[Prewarm] Request timed out after 24000ms, aborting', {
      company: config.company,
      role: config.role,
    });
    controller.abort();
  }, 24000);

  console.info('[Prewarm] Starting opening question prewarm request', {
    company: config.company,
    role: config.role,
    type: config.type,
    difficulty: config.difficulty,
    hasResume: Boolean(config.resumeProfile),
  });

  const entry: PrewarmEntry = {
    startedAtMs,
    status: 'pending',
    promise: Promise.resolve(null),
    controller,
  };

  const requestPromise = apiFetch('/api/interact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      company: config.company,
      role: config.role,
      type: config.type,
      difficulty: config.difficulty,
      experience: config.experience,
      resumeProfile: config.resumeProfile || null,
      startWithResume: config.startWithResume !== false,
      strictMode: Boolean(config.strictMode),
      focusTopics: config.focusTopics || '',
      history: [],
    }),
    signal: controller.signal,
  })
    .then(async (res) => {
      clearTimeout(timeoutId);
      const elapsedMs = Math.round(nowMs() - startedAtMs);
      const raw = await res.text();
      let parsed: PrewarmedTurnResult;
      try {
        parsed = JSON.parse(raw) as PrewarmedTurnResult;
      } catch (parseErr) {
        entry.status = 'failed';
        entry.settledAtMs = nowMs();
        console.error('[Prewarm] Failed to parse server JSON response', {
          status: res.status,
          elapsedMs,
          parseErr,
        });
        prewarmCache.delete(signature);
        return {
          error: true,
          text: 'Server returned an unreadable response while preparing the opening question.',
        };
      }

      if (
        res.status === 429 ||
        parsed?.quotaExceeded ||
        parsed?.text?.includes('high load')
      ) {
        entry.status = 'failed';
        entry.settledAtMs = nowMs();
        console.warn('[Prewarm] Rate limit / quota response received', {
          status: res.status,
          elapsedMs,
          quotaExceeded: parsed?.quotaExceeded,
        });
        markQuotaCooldown();
        return { ...parsed, error: true, quotaExceeded: true };
      }

      if (!res.ok || parsed?.error || !parsed?.text) {
        entry.status = 'failed';
        entry.settledAtMs = nowMs();
        console.warn('[Prewarm] Opening response returned error or empty text', {
          status: res.status,
          elapsedMs,
          error: parsed?.error,
        });
        prewarmCache.delete(signature);
        return parsed?.text
          ? parsed
          : {
              error: true,
              text: 'Unable to reach the AI interviewer right now. Click Retry to start.',
            };
      }

      entry.status = 'resolved';
      entry.settledAtMs = nowMs();
      console.info('[Prewarm] Opening question prewarmed successfully', {
        elapsedMs,
        difficultyTier: parsed.difficultyTier,
        phase: parsed.phase,
        serverTiming: res.headers.get('Server-Timing') || undefined,
        preview: parsed.text.slice(0, 72),
      });
      return parsed;
    })
    .catch((err: unknown) => {
      clearTimeout(timeoutId);
      entry.status = 'failed';
      entry.settledAtMs = nowMs();
      console.error('[Prewarm] Network or abort failure', {
        elapsedMs: Math.round(nowMs() - startedAtMs),
        name: err instanceof Error ? err.name : undefined,
        message: err instanceof Error ? err.message : String(err),
      });
      prewarmCache.delete(signature);
      return null;
    });

  entry.promise = requestPromise;
  prewarmCache.set(signature, entry);
  return requestPromise;
}

/**
 * Returns an existing in-flight or resolved prewarmed opening turn without
 * evicting it early, ensuring React StrictMode double-mounts share the same call.
 */
export function peekOrStartPrewarmedOpeningTurn(
  config: InterviewConfig
): Promise<PrewarmedTurnResult | null> {
  if (isQuotaCooldownActive()) {
    console.warn('[Prewarm] peekOrStart skipped: quota cooldown active');
    return Promise.resolve({
      error: true,
      quotaExceeded: true,
      text: 'Rate limit active briefly. Wait a moment and click Retry Opening Question.',
    });
  }
  const signature = getConfigPrewarmSignature(config);
  const existing = prewarmCache.get(signature);
  if (existing) {
    console.info('[Prewarm] Live view attached to prewarmed call', {
      status: existing.status,
      ageMs: Math.round(nowMs() - existing.startedAtMs),
    });
    return existing.promise;
  }
  console.info('[Prewarm] No prewarm cache hit; initiating fresh opening call');
  return prewarmOpeningTurn(config);
}

export function clearPrewarmedOpeningTurn(config: InterviewConfig): void {
  const signature = getConfigPrewarmSignature(config);
  const existing = prewarmCache.get(signature);
  if (existing) {
    if (existing.status === 'pending') {
      existing.controller?.abort();
    }
    console.debug('[Prewarm] Cleared prewarm cache entry', {
      company: config.company,
      role: config.role,
    });
    prewarmCache.delete(signature);
  }
}

export function clearAllPrewarmedTurns(): void {
  if (prewarmCache.size === 0) return;
  for (const entry of prewarmCache.values()) {
    if (entry.status === 'pending') {
      entry.controller?.abort();
    }
  }
  prewarmCache.clear();
}
