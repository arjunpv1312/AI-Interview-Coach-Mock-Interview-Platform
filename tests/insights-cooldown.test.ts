import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearInsightsCooldown,
  createInsightsCooldownTracker,
  engageInsightsCooldown,
  getInsightsCooldownRemainingSeconds,
  parseInsightsRetryAfterSeconds,
} from '../src/lib/insightsCooldown';

test('parseInsightsRetryAfterSeconds respects body precedence, header fallback, and bounds', () => {
  assert.equal(parseInsightsRetryAfterSeconds('50', undefined, 30), 50);
  assert.equal(parseInsightsRetryAfterSeconds('50', 12, 30), 12);
  assert.equal(parseInsightsRetryAfterSeconds(null, 600, 30), 300);
  assert.equal(parseInsightsRetryAfterSeconds('bad', 0, 30), 1);
});

test('insights cooldown tracker enforces bounded window, countdown ticks, and sign-out clear', () => {
  clearInsightsCooldown();
  const tracker = createInsightsCooldownTracker();
  const t0 = 12_000_000;

  assert.equal(tracker.engage(25, t0), 25);
  assert.equal(tracker.getRemainingSeconds(t0 + 4_100), 21);
  assert.equal(tracker.getRemainingSeconds(t0 + 25_001), 0);

  tracker.engage(15, t0);
  tracker.clear();
  assert.equal(tracker.getRemainingSeconds(t0 + 100), 0);

  engageInsightsCooldown(19, t0);
  assert.equal(getInsightsCooldownRemainingSeconds(t0 + 2_100), 17);
  clearInsightsCooldown();
  assert.equal(getInsightsCooldownRemainingSeconds(t0 + 2_100), 0);
});
