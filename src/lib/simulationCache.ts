import { ResumeProfile } from '../types';

export interface SimulationCacheKeyInput {
  userId?: string | null;
  company: string;
  role: string;
  experience: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  useResume: boolean;
  resumeProfile?: ResumeProfile | null;
}

export interface CachedSimulationSet {
  questions: string[];
  difficultyTier?: number;
  tierLabel?: string;
  cachedAtMs: number;
}

export const SIMULATION_CACHE_MAX_ENTRIES = 12;
export const SIMULATION_CACHE_TTL_MS = 15 * 60 * 1000;
export const SIMULATION_MAX_QUESTIONS = 10;
export const SIMULATION_MAX_QUESTION_CHARS = 600;
const MIN_RETRY_AFTER_SECONDS = 1;
const MAX_RETRY_AFTER_SECONDS = 300;

export function sanitizeSimulationQuestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: string[] = [];
  for (const item of raw) {
    if (cleaned.length >= SIMULATION_MAX_QUESTIONS) break;
    if (typeof item !== 'string') continue;
    const text = item.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    cleaned.push(
      text.length > SIMULATION_MAX_QUESTION_CHARS
        ? `${text.slice(0, SIMULATION_MAX_QUESTION_CHARS - 1).trimEnd()}…`
        : text
    );
  }
  return cleaned;
}

export function buildResumeCacheToken(
  useResume: boolean,
  resumeProfile?: ResumeProfile | null
): string {
  if (!useResume || !resumeProfile) return 'none';
  const id = (resumeProfile.id || resumeProfile.fileName || 'resume').trim();
  const uploadedAt = (resumeProfile.uploadedAt || '').trim();
  const skillCount = Array.isArray(resumeProfile.skills)
    ? resumeProfile.skills.length
    : 0;
  return `${id}:${uploadedAt}:${skillCount}`;
}

export function buildSimulationCacheKey(
  input: SimulationCacheKeyInput
): string {
  const clampedYears = Math.max(
    0,
    Math.min(25, Math.round(Number.isFinite(input.experience) ? input.experience : 3))
  );
  return JSON.stringify({
    userId: (input.userId || 'anon').trim() || 'anon',
    company: input.company.trim(),
    role: input.role.trim(),
    experience: clampedYears,
    difficulty: input.difficulty,
    resume: buildResumeCacheToken(input.useResume, input.resumeProfile),
  });
}

export function parseSimulationRetryAfterSeconds(
  retryAfterHeader: string | null | undefined,
  bodyRetryAfterSeconds: unknown,
  fallbackSeconds = 30
): number {
  const fromBody =
    typeof bodyRetryAfterSeconds === 'number' &&
    Number.isFinite(bodyRetryAfterSeconds)
      ? Math.ceil(bodyRetryAfterSeconds)
      : NaN;

  const trimmedHeader =
    typeof retryAfterHeader === 'string' ? retryAfterHeader.trim() : '';
  const fromHeader = /^\d+$/.test(trimmedHeader)
    ? parseInt(trimmedHeader, 10)
    : NaN;

  const candidate = Number.isFinite(fromBody)
    ? fromBody
    : Number.isFinite(fromHeader)
      ? fromHeader
      : fallbackSeconds;

  return Math.max(
    MIN_RETRY_AFTER_SECONDS,
    Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(candidate))
  );
}

export function createSimulationCacheStore(options?: {
  maxEntries?: number;
  ttlMs?: number;
}) {
  const maxEntries = Math.max(
    1,
    Math.floor(options?.maxEntries ?? SIMULATION_CACHE_MAX_ENTRIES)
  );
  const ttlMs = Math.max(
    1000,
    Math.floor(options?.ttlMs ?? SIMULATION_CACHE_TTL_MS)
  );
  const cache = new Map<string, CachedSimulationSet>();
  let cooldownUntilMs = 0;

  return {
    get(key: string, nowMs = Date.now()): CachedSimulationSet | null {
      const entry = cache.get(key);
      if (!entry) return null;
      if (nowMs - entry.cachedAtMs > ttlMs) {
        cache.delete(key);
        return null;
      }
      // Refresh LRU insertion position
      cache.delete(key);
      cache.set(key, entry);
      return {
        ...entry,
        questions: [...entry.questions],
      };
    },
    set(
      key: string,
      value: {
        questions: string[];
        difficultyTier?: number;
        tierLabel?: string;
        fallback?: boolean;
      },
      nowMs = Date.now()
    ): boolean {
      if (value.fallback) return false;
      const cleanQuestions = sanitizeSimulationQuestions(value.questions);
      if (cleanQuestions.length === 0) return false;

      if (cache.has(key)) {
        cache.delete(key);
      } else if (cache.size >= maxEntries) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
          cache.delete(oldestKey);
        }
      }

      cache.set(key, {
        questions: cleanQuestions,
        difficultyTier: value.difficultyTier,
        tierLabel: value.tierLabel,
        cachedAtMs: nowMs,
      });
      return true;
    },
    engageCooldown(seconds: number, nowMs = Date.now()): number {
      const boundedSeconds = Math.max(
        MIN_RETRY_AFTER_SECONDS,
        Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(seconds))
      );
      cooldownUntilMs = Math.max(cooldownUntilMs, nowMs + boundedSeconds * 1000);
      return boundedSeconds;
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

const sharedSimulationCache = createSimulationCacheStore();

export function getCachedSimulation(
  key: string,
  nowMs?: number
): CachedSimulationSet | null {
  return sharedSimulationCache.get(key, nowMs);
}

export function setCachedSimulation(
  key: string,
  value: {
    questions: string[];
    difficultyTier?: number;
    tierLabel?: string;
    fallback?: boolean;
  },
  nowMs?: number
): boolean {
  return sharedSimulationCache.set(key, value, nowMs);
}

export function engageSimulationCooldown(
  seconds: number,
  nowMs?: number
): number {
  return sharedSimulationCache.engageCooldown(seconds, nowMs);
}

export function getSimulationCooldownRemainingSeconds(nowMs?: number): number {
  return sharedSimulationCache.getCooldownRemainingSeconds(nowMs);
}

export function clearSimulationCache(): void {
  sharedSimulationCache.clear();
}
