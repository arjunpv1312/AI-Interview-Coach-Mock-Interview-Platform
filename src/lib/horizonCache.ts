import { parseSimulationRetryAfterSeconds } from './simulationCache';

export interface HorizonDossier {
  topic: string;
  eraTitle: string;
  substrateShift: string;
  algorithmBreakthrough: string;
  applicationForm: string;
  humanAiSymbiosis: string;
  paradigmComparisons: {
    dimension: string;
    year2026: string;
    year5026: string;
  }[];
  frontierInterviewQuestions: {
    question: string;
    whyItMatters: string;
  }[];
}

export interface CachedHorizonEntry {
  dossier: HorizonDossier;
  cachedAtMs: number;
}

export const HORIZON_CACHE_MAX_ENTRIES = 12;
export const HORIZON_CACHE_TTL_MS = 30 * 60 * 1000;
const MIN_COOLDOWN_SECONDS = 1;
const MAX_COOLDOWN_SECONDS = 300;
const DEFAULT_HORIZON_TOPIC =
  'Ephemeral Semantic Web Applications & Self-Healing Algorithms in Year 5026';

export function normalizeHorizonTopic(
  rawTopic: string | null | undefined
): string {
  const collapsed = (rawTopic || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return collapsed || DEFAULT_HORIZON_TOPIC;
}

export function buildHorizonCacheKey(
  userId: string | null | undefined,
  rawTopic: string | null | undefined
): string {
  const normalizedUser = (userId || 'anon').trim() || 'anon';
  const normalizedTopic = normalizeHorizonTopic(rawTopic).toLowerCase();
  return JSON.stringify({
    userId: normalizedUser,
    topic: normalizedTopic,
  });
}

export function parseHorizonRetryAfterSeconds(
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

function cloneHorizonDossier(dossier: HorizonDossier): HorizonDossier {
  return {
    topic: dossier.topic,
    eraTitle: dossier.eraTitle,
    substrateShift: dossier.substrateShift,
    algorithmBreakthrough: dossier.algorithmBreakthrough,
    applicationForm: dossier.applicationForm,
    humanAiSymbiosis: dossier.humanAiSymbiosis,
    paradigmComparisons: (dossier.paradigmComparisons || []).map((row) => ({
      ...row,
    })),
    frontierInterviewQuestions: (dossier.frontierInterviewQuestions || []).map(
      (item) => ({ ...item })
    ),
  };
}

export function createHorizonCacheStore(options?: {
  maxEntries?: number;
  ttlMs?: number;
}) {
  const maxEntries = Math.max(
    1,
    Math.floor(options?.maxEntries ?? HORIZON_CACHE_MAX_ENTRIES)
  );
  const ttlMs = Math.max(
    1000,
    Math.floor(options?.ttlMs ?? HORIZON_CACHE_TTL_MS)
  );
  const cache = new Map<string, CachedHorizonEntry>();
  let cooldownUntilMs = 0;

  return {
    get(key: string, nowMs = Date.now()): CachedHorizonEntry | null {
      const entry = cache.get(key);
      if (!entry) return null;
      if (nowMs - entry.cachedAtMs > ttlMs) {
        cache.delete(key);
        return null;
      }
      cache.delete(key);
      cache.set(key, entry);
      return {
        dossier: cloneHorizonDossier(entry.dossier),
        cachedAtMs: entry.cachedAtMs,
      };
    },
    set(
      key: string,
      dossier: HorizonDossier | null | undefined,
      nowMs = Date.now()
    ): boolean {
      if (
        !dossier ||
        typeof dossier.eraTitle !== 'string' ||
        !dossier.eraTitle.trim() ||
        typeof dossier.substrateShift !== 'string' ||
        !dossier.substrateShift.trim()
      ) {
        return false;
      }

      if (cache.has(key)) {
        cache.delete(key);
      } else if (cache.size >= maxEntries) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
          cache.delete(oldestKey);
        }
      }

      cache.set(key, {
        dossier: cloneHorizonDossier(dossier),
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

const sharedHorizonCache = createHorizonCacheStore();

export function getCachedHorizonDossier(
  key: string,
  nowMs?: number
): CachedHorizonEntry | null {
  return sharedHorizonCache.get(key, nowMs);
}

export function setCachedHorizonDossier(
  key: string,
  dossier: HorizonDossier | null | undefined,
  nowMs?: number
): boolean {
  return sharedHorizonCache.set(key, dossier, nowMs);
}

export function engageHorizonCooldown(
  seconds: number,
  nowMs?: number
): number {
  return sharedHorizonCache.engageCooldown(seconds, nowMs);
}

export function getHorizonCooldownRemainingSeconds(nowMs?: number): number {
  return sharedHorizonCache.getCooldownRemainingSeconds(nowMs);
}

export function clearHorizonCache(): void {
  sharedHorizonCache.clear();
}
