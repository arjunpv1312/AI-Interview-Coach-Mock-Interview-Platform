export type RateLimitStrategy =
  | 'fixed-window'
  | 'sliding-window'
  | 'token-bucket'
  | 'leaky-bucket'
  | 'ip-based';

export interface RateLimitDecision {
  allowed: boolean;
  strategy: RateLimitStrategy;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

function evictOldestIfNeeded<V>(map: Map<string, V>, maxEntries: number): void {
  if (map.size < maxEntries) return;
  const oldestKey = map.keys().next().value;
  if (oldestKey !== undefined) {
    map.delete(oldestKey);
  }
}

export function normalizeClientIp(rawIp: string | undefined): string {
  if (!rawIp || typeof rawIp !== 'string') return 'unknown';
  const cleaned = rawIp.split(',')[0].trim();
  if (cleaned.startsWith('::ffff:')) {
    return cleaned.slice(7);
  }
  return cleaned || 'unknown';
}

/**
 * 1. Fixed Window Counter (O(1) per key)
 * Allows up to `maxRequests` inside discrete `windowMs` intervals.
 */
export class FixedWindowLimiter {
  private readonly buckets = new Map<
    string,
    { count: number; windowStartMs: number }
  >();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly maxEntries = 5000
  ) {}

  consume(key: string, now = Date.now()): RateLimitDecision {
    const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
    const resetAtMs = windowStart + this.windowMs;
    let entry = this.buckets.get(key);

    if (!entry || entry.windowStartMs !== windowStart) {
      evictOldestIfNeeded(this.buckets, this.maxEntries);
      entry = { count: 0, windowStartMs: windowStart };
    } else {
      // Refresh LRU insertion order
      this.buckets.delete(key);
    }

    const allowed = entry.count < this.maxRequests;
    if (allowed) {
      entry.count++;
    }
    this.buckets.set(key, entry);

    return {
      allowed,
      strategy: 'fixed-window',
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - entry.count),
      resetAtMs,
      retryAfterSeconds: allowed
        ? 0
        : Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }
}

/**
 * 2. Sliding Window Counter (O(1) time & space)
 * Interpolates request density across the moving `windowMs` boundary
 * to prevent fixed-window boundary bursts.
 */
export class SlidingWindowLimiter {
  private readonly buckets = new Map<
    string,
    {
      currentWindowStart: number;
      currentCount: number;
      previousCount: number;
    }
  >();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly maxEntries = 5000
  ) {}

  private computeEstimate(
    entry: {
      currentWindowStart: number;
      currentCount: number;
      previousCount: number;
    },
    now: number
  ): { estimated: number; resetAtMs: number; currentWindow: number } {
    const currentWindow = Math.floor(now / this.windowMs) * this.windowMs;
    const resetAtMs = currentWindow + this.windowMs;

    if (entry.currentWindowStart === currentWindow) {
      const elapsedRatio = (now - currentWindow) / this.windowMs;
      const weight = Math.max(0, 1 - elapsedRatio);
      return {
        estimated: entry.previousCount * weight + entry.currentCount,
        resetAtMs,
        currentWindow,
      };
    }

    if (entry.currentWindowStart === currentWindow - this.windowMs) {
      const elapsedRatio = (now - currentWindow) / this.windowMs;
      const weight = Math.max(0, 1 - elapsedRatio);
      return {
        estimated: entry.currentCount * weight,
        resetAtMs,
        currentWindow,
      };
    }

    return { estimated: 0, resetAtMs, currentWindow };
  }

  consume(key: string, now = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key);
    const currentWindow = Math.floor(now / this.windowMs) * this.windowMs;

    let state: {
      currentWindowStart: number;
      currentCount: number;
      previousCount: number;
    };

    if (!existing) {
      evictOldestIfNeeded(this.buckets, this.maxEntries);
      state = {
        currentWindowStart: currentWindow,
        currentCount: 0,
        previousCount: 0,
      };
    } else if (existing.currentWindowStart === currentWindow) {
      this.buckets.delete(key);
      state = existing;
    } else if (existing.currentWindowStart === currentWindow - this.windowMs) {
      this.buckets.delete(key);
      state = {
        currentWindowStart: currentWindow,
        currentCount: 0,
        previousCount: existing.currentCount,
      };
    } else {
      this.buckets.delete(key);
      state = {
        currentWindowStart: currentWindow,
        currentCount: 0,
        previousCount: 0,
      };
    }

    const { estimated, resetAtMs } = this.computeEstimate(state, now);
    const allowed = estimated + 1 <= this.maxRequests;
    if (allowed) {
      state.currentCount++;
    }
    this.buckets.set(key, state);

    const postEstimated = allowed ? estimated + 1 : estimated;
    const remaining = Math.max(0, Math.floor(this.maxRequests - postEstimated));

    return {
      allowed,
      strategy: 'sliding-window',
      limit: this.maxRequests,
      remaining,
      resetAtMs,
      retryAfterSeconds: allowed
        ? 0
        : Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }

  peek(key: string, now = Date.now()): RateLimitDecision {
    const currentWindow = Math.floor(now / this.windowMs) * this.windowMs;
    const resetAtMs = currentWindow + this.windowMs;
    const entry = this.buckets.get(key);
    if (!entry) {
      return {
        allowed: true,
        strategy: 'sliding-window',
        limit: this.maxRequests,
        remaining: this.maxRequests,
        resetAtMs,
        retryAfterSeconds: 0,
      };
    }
    const { estimated } = this.computeEstimate(entry, now);
    const remaining = Math.max(0, Math.floor(this.maxRequests - estimated));
    return {
      allowed: remaining > 0,
      strategy: 'sliding-window',
      limit: this.maxRequests,
      remaining,
      resetAtMs,
      retryAfterSeconds:
        remaining > 0 ? 0 : Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }
}

/**
 * 3. Token Bucket (O(1) continuous refill)
 * Allows controlled short bursts up to `capacity` while enforcing a
 * steady sustained refill rate of `refillPerSecond` tokens/sec.
 */
export class TokenBucketLimiter {
  private readonly buckets = new Map<
    string,
    { tokens: number; lastRefillMs: number }
  >();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly maxEntries = 5000
  ) {}

  private refill(
    entry: { tokens: number; lastRefillMs: number },
    now: number
  ): { tokens: number; lastRefillMs: number } {
    const elapsedSec = Math.max(0, (now - entry.lastRefillMs) / 1000);
    const tokens = Math.min(
      this.capacity,
      entry.tokens + elapsedSec * this.refillPerSecond
    );
    return { tokens, lastRefillMs: now };
  }

  consume(key: string, cost = 1, now = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key);
    let state: { tokens: number; lastRefillMs: number };

    if (!existing) {
      evictOldestIfNeeded(this.buckets, this.maxEntries);
      state = { tokens: this.capacity, lastRefillMs: now };
    } else {
      this.buckets.delete(key);
      state = this.refill(existing, now);
    }

    const allowed = state.tokens >= cost;
    if (allowed) {
      state.tokens -= cost;
    }
    this.buckets.set(key, state);

    const deficit = Math.max(0, cost - state.tokens);
    const waitMs =
      deficit > 0 ? Math.ceil((deficit / this.refillPerSecond) * 1000) : 0;
    const fullRefillMs = Math.ceil(
      ((this.capacity - state.tokens) / this.refillPerSecond) * 1000
    );

    return {
      allowed,
      strategy: 'token-bucket',
      limit: this.capacity,
      remaining: Math.max(0, Math.floor(state.tokens)),
      resetAtMs: now + fullRefillMs,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(waitMs / 1000)),
    };
  }

  peek(key: string, now = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key);
    const state = existing
      ? this.refill(existing, now)
      : { tokens: this.capacity, lastRefillMs: now };
    const remaining = Math.max(0, Math.floor(state.tokens));
    const fullRefillMs = Math.ceil(
      ((this.capacity - state.tokens) / this.refillPerSecond) * 1000
    );
    return {
      allowed: remaining >= 1,
      strategy: 'token-bucket',
      limit: this.capacity,
      remaining,
      resetAtMs: now + fullRefillMs,
      retryAfterSeconds:
        remaining >= 1
          ? 0
          : Math.max(1, Math.ceil((1 - state.tokens) / this.refillPerSecond)),
    };
  }
}

/**
 * 4. Leaky Bucket (O(1) constant outflow smoothing)
 * Smooths heavy upload/compute traffic by draining water level at `leakPerSecond`
 * and rejecting excess requests when the queue reaches `capacity`.
 */
export class LeakyBucketLimiter {
  private readonly buckets = new Map<
    string,
    { level: number; lastLeakMs: number }
  >();

  constructor(
    private readonly capacity: number,
    private readonly leakPerSecond: number,
    private readonly maxEntries = 5000
  ) {}

  private leak(
    entry: { level: number; lastLeakMs: number },
    now: number
  ): { level: number; lastLeakMs: number } {
    const elapsedSec = Math.max(0, (now - entry.lastLeakMs) / 1000);
    const level = Math.max(0, entry.level - elapsedSec * this.leakPerSecond);
    return { level, lastLeakMs: now };
  }

  consume(key: string, units = 1, now = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key);
    let state: { level: number; lastLeakMs: number };

    if (!existing) {
      evictOldestIfNeeded(this.buckets, this.maxEntries);
      state = { level: 0, lastLeakMs: now };
    } else {
      this.buckets.delete(key);
      state = this.leak(existing, now);
    }

    const allowed = state.level + units <= this.capacity;
    if (allowed) {
      state.level += units;
    }
    this.buckets.set(key, state);

    const overflow = Math.max(0, state.level + units - this.capacity);
    const waitMs =
      overflow > 0 ? Math.ceil((overflow / this.leakPerSecond) * 1000) : 0;
    const drainMs = Math.ceil((state.level / this.leakPerSecond) * 1000);

    return {
      allowed,
      strategy: 'leaky-bucket',
      limit: this.capacity,
      remaining: Math.max(0, Math.floor(this.capacity - state.level)),
      resetAtMs: now + drainMs,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(waitMs / 1000)),
    };
  }

  peek(key: string, now = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key);
    const state = existing
      ? this.leak(existing, now)
      : { level: 0, lastLeakMs: now };
    const remaining = Math.max(0, Math.floor(this.capacity - state.level));
    const drainMs = Math.ceil((state.level / this.leakPerSecond) * 1000);
    return {
      allowed: remaining >= 1,
      strategy: 'leaky-bucket',
      limit: this.capacity,
      remaining,
      resetAtMs: now + drainMs,
      retryAfterSeconds: 0,
    };
  }
}
