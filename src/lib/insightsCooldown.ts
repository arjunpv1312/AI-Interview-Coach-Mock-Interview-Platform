import { parseSimulationRetryAfterSeconds } from './simulationCache';

const MIN_COOLDOWN_SECONDS = 1;
const MAX_COOLDOWN_SECONDS = 300;

export function parseInsightsRetryAfterSeconds(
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

export function createInsightsCooldownTracker() {
  let cooldownUntilMs = 0;

  return {
    engage(seconds: number, nowMs = Date.now()): number {
      const bounded = Math.max(
        MIN_COOLDOWN_SECONDS,
        Math.min(MAX_COOLDOWN_SECONDS, Math.ceil(seconds))
      );
      cooldownUntilMs = Math.max(cooldownUntilMs, nowMs + bounded * 1000);
      return bounded;
    },
    getRemainingSeconds(nowMs = Date.now()): number {
      if (cooldownUntilMs <= nowMs) return 0;
      return Math.ceil((cooldownUntilMs - nowMs) / 1000);
    },
    clear(): void {
      cooldownUntilMs = 0;
    },
  };
}

const sharedInsightsCooldown = createInsightsCooldownTracker();

export function engageInsightsCooldown(
  seconds: number,
  nowMs?: number
): number {
  return sharedInsightsCooldown.engage(seconds, nowMs);
}

export function getInsightsCooldownRemainingSeconds(nowMs?: number): number {
  return sharedInsightsCooldown.getRemainingSeconds(nowMs);
}

export function clearInsightsCooldown(): void {
  sharedInsightsCooldown.clear();
}
