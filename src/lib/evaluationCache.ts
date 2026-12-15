import { EvaluationResult } from '../types';
import { isValidEvaluationScore } from './prepAnalytics';
import { parseSimulationRetryAfterSeconds } from './simulationCache';

export interface CachedEvaluationEntry {
  evaluation: EvaluationResult;
  cachedAtMs: number;
}

export const EVALUATION_CACHE_MAX_ENTRIES = 8;
export const EVALUATION_CACHE_TTL_MS = 60 * 60 * 1000;
const MIN_COOLDOWN_SECONDS = 1;
const MAX_COOLDOWN_SECONDS = 300;

export function buildEvaluationCacheKey(
  sessionId: string,
  historyLength: number
): string {
  const cleanId = (sessionId || '').trim() || 'session';
  const count = Math.max(
    0,
    Math.floor(Number.isFinite(historyLength) ? historyLength : 0)
  );
  return `${cleanId}:${count}`;
}

export function parseEvaluationRetryAfterSeconds(
  retryAfterHeader: string | null | undefined,
  bodyRetryAfterSeconds: unknown,
  fallbackSeconds = 30
): number {
  return parseSimulationRetryAfterSeconds(
    retryAfterHeader,
    bodyRetryAfterSeconds,
    fallbackSeconds
  );
}

export function sleepWithAbort(
  delayMs: number,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, delayMs));

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function cloneEvaluationResult(evalResult: EvaluationResult): EvaluationResult {
  return structuredClone(evalResult);
}

export function createEvaluationCacheStore(options?: {
  maxEntries?: number;
  ttlMs?: number;
}) {
  const maxEntries = Math.max(
    1,
    Math.floor(options?.maxEntries ?? EVALUATION_CACHE_MAX_ENTRIES)
  );
  const ttlMs = Math.max(
    1000,
    Math.floor(options?.ttlMs ?? EVALUATION_CACHE_TTL_MS)
  );
  const cache = new Map<string, CachedEvaluationEntry>();
  let cooldownUntilMs = 0;

  return {
    get(key: string, nowMs = Date.now()): CachedEvaluationEntry | null {
      const entry = cache.get(key);
      if (!entry) return null;
      if (nowMs - entry.cachedAtMs > ttlMs) {
        cache.delete(key);
        return null;
      }
      cache.delete(key);
      cache.set(key, entry);
      return {
        evaluation: cloneEvaluationResult(entry.evaluation),
        cachedAtMs: entry.cachedAtMs,
      };
    },
    set(
      key: string,
      evaluation: (EvaluationResult & { fallback?: boolean }) | null | undefined,
      nowMs = Date.now()
    ): boolean {
      if (!isValidEvaluationScore(evaluation)) return false;
      // Only cache live AI evaluations so offline fallbacks remain upgradeable on retry
      if (evaluation.fallback) return false;

      if (cache.has(key)) {
        cache.delete(key);
      } else if (cache.size >= maxEntries) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
          cache.delete(oldestKey);
        }
      }

      cache.set(key, {
        evaluation: cloneEvaluationResult(evaluation),
        cachedAtMs: nowMs,
      });
      return true;
    },
    engageCooldown(seconds: number, nowMs = Date.now()): number {
      const bounded = Math.max(
        MIN_COOLDOWN_SECONDS,
        Math.min(MAX_COOLDOWN_SECONDS, Math.ceil(seconds))
      );
      cooldownUntilMs = Math.max(cooldownUntilMs, nowMs + bounded * 1000);
      return bounded;
    },
    getCooldownRemainingSeconds(nowMs = Date.now()): number {
      if (cooldownUntilMs <= nowMs) return 0;
      return Math.ceil((cooldownUntilMs - nowMs) / 1000);
    },
    size(): number {
      return cache.size;
    },
    clear(): void {
      cache.clear();
      cooldownUntilMs = 0;
    },
  };
}

const sharedEvaluationCache = createEvaluationCacheStore();

export function getCachedEvaluation(
  key: string,
  nowMs?: number
): CachedEvaluationEntry | null {
  return sharedEvaluationCache.get(key, nowMs);
}

export function setCachedEvaluation(
  key: string,
  evaluation: (EvaluationResult & { fallback?: boolean }) | null | undefined,
  nowMs?: number
): boolean {
  return sharedEvaluationCache.set(key, evaluation, nowMs);
}

export function engageEvaluationCooldown(
  seconds: number,
  nowMs?: number
): number {
  return sharedEvaluationCache.engageCooldown(seconds, nowMs);
}

export function getEvaluationCooldownRemainingSeconds(nowMs?: number): number {
  return sharedEvaluationCache.getCooldownRemainingSeconds(nowMs);
}

export function clearEvaluationCache(): void {
  sharedEvaluationCache.clear();
}
