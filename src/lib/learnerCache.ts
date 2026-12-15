import { LearnerModuleData } from '../types';
import { parseSimulationRetryAfterSeconds } from './simulationCache';

export interface CachedLearnerEntry {
  module: LearnerModuleData;
  cachedAtMs: number;
}

export const LEARNER_CACHE_MAX_ENTRIES = 16;
export const LEARNER_CACHE_TTL_MS = 20 * 60 * 1000;
const MIN_COOLDOWN_SECONDS = 1;
const MAX_COOLDOWN_SECONDS = 300;
const DEFAULT_LEARNER_TOPIC = 'Software Engineering Interviews';

export function normalizeLearnerTopic(rawTopic: string | null | undefined): string {
  const collapsed = (rawTopic || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return collapsed || DEFAULT_LEARNER_TOPIC;
}

export function buildLearnerCacheKey(
  userId: string | null | undefined,
  rawTopic: string | null | undefined
): string {
  const normalizedUser = (userId || 'anon').trim() || 'anon';
  const normalizedTopic = normalizeLearnerTopic(rawTopic).toLowerCase();
  return JSON.stringify({
    userId: normalizedUser,
    topic: normalizedTopic,
  });
}

export function parseLearnerRetryAfterSeconds(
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

function cloneLearnerModule(module: LearnerModuleData): LearnerModuleData {
  return {
    title: module.title,
    lastUpdated: module.lastUpdated,
    trends: [...(module.trends || [])],
    resources: (module.resources || []).map((r) => ({ ...r })),
    newQuestions: (module.newQuestions || []).map((q) => ({ ...q })),
  };
}

export function createLearnerCacheStore(options?: {
  maxEntries?: number;
  ttlMs?: number;
}) {
  const maxEntries = Math.max(
    1,
    Math.floor(options?.maxEntries ?? LEARNER_CACHE_MAX_ENTRIES)
  );
  const ttlMs = Math.max(
    1000,
    Math.floor(options?.ttlMs ?? LEARNER_CACHE_TTL_MS)
  );
  const cache = new Map<string, CachedLearnerEntry>();
  let cooldownUntilMs = 0;

  return {
    get(key: string, nowMs = Date.now()): CachedLearnerEntry | null {
      const entry = cache.get(key);
      if (!entry) return null;
      if (nowMs - entry.cachedAtMs > ttlMs) {
        cache.delete(key);
        return null;
      }
      cache.delete(key);
      cache.set(key, entry);
      return {
        module: cloneLearnerModule(entry.module),
        cachedAtMs: entry.cachedAtMs,
      };
    },
    set(
      key: string,
      module: LearnerModuleData | null | undefined,
      nowMs = Date.now()
    ): boolean {
      if (!module || typeof module.title !== 'string' || !module.title.trim()) {
        return false;
      }
      const hasContent =
        (Array.isArray(module.trends) && module.trends.length > 0) ||
        (Array.isArray(module.newQuestions) && module.newQuestions.length > 0);
      if (!hasContent) return false;

      if (cache.has(key)) {
        cache.delete(key);
      } else if (cache.size >= maxEntries) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
          cache.delete(oldestKey);
        }
      }

      cache.set(key, {
        module: cloneLearnerModule(module),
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

const sharedLearnerCache = createLearnerCacheStore();

export function getCachedLearnerModule(
  key: string,
  nowMs?: number
): CachedLearnerEntry | null {
  return sharedLearnerCache.get(key, nowMs);
}

export function setCachedLearnerModule(
  key: string,
  module: LearnerModuleData | null | undefined,
  nowMs?: number
): boolean {
  return sharedLearnerCache.set(key, module, nowMs);
}

export function engageLearnerCooldown(
  seconds: number,
  nowMs?: number
): number {
  return sharedLearnerCache.engageCooldown(seconds, nowMs);
}

export function getLearnerCooldownRemainingSeconds(nowMs?: number): number {
  return sharedLearnerCache.getCooldownRemainingSeconds(nowMs);
}

export function clearLearnerCache(): void {
  sharedLearnerCache.clear();
}
