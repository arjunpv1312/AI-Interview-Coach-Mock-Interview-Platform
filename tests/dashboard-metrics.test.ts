import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDailyGoal,
  getEffectivePracticeStreak,
  getEffectiveScoreHistory,
  getFirstDisplayName,
} from '../src/lib/prepAnalytics';

test('clampDailyGoal accepts empty/invalid drafts via fallback and clamps valid values to 1..20', () => {
  assert.equal(clampDailyGoal('', 3), 3);
  assert.equal(clampDailyGoal('abc', 4), 4);
  assert.equal(clampDailyGoal('0', 4), 1);
  assert.equal(clampDailyGoal('5', 1), 5);
  assert.equal(clampDailyGoal('42', 1), 20);
  assert.equal(clampDailyGoal(0, 2), 1);
});

test('getEffectivePracticeStreak reflects elapsed idle days cleanly and falls back when sessions are empty', () => {
  const ref = new Date('2026-12-16T12:00:00');
  const staleUser = {
    loginStreak: 5,
    pastSessions: [
      { id: 's1', date: '2026-12-10T10:00:00', company: 'Stripe', role: 'SWE', score: 85, crackProbability: 'High' },
    ],
  };
  assert.equal(getEffectivePracticeStreak(staleUser, ref), 0);

  const activeUser = {
    loginStreak: 1,
    pastSessions: [
      { id: 's2', date: '2026-12-16T09:00:00', company: 'Stripe', role: 'SWE', score: 88, crackProbability: 'High' },
      { id: 's1', date: '2026-12-15T09:00:00', company: 'Stripe', role: 'SWE', score: 82, crackProbability: 'High' },
    ],
  };
  assert.equal(getEffectivePracticeStreak(activeUser, ref), 2);
  assert.equal(getEffectivePracticeStreak({ loginStreak: 3, pastSessions: [] }, ref), 3);
});

test('getEffectiveScoreHistory and getFirstDisplayName handle legacy profiles and blank names safely', () => {
  assert.deepEqual(
    getEffectiveScoreHistory({
      scoreHistory: [],
      pastSessions: [
        { id: 's2', date: '2026-12-16T10:00:00', company: 'Google', role: 'SWE', score: 91, crackProbability: 'High' },
        { id: 's1', date: '2026-12-15T10:00:00', company: 'Meta', role: 'SWE', score: 78, crackProbability: 'Moderate' },
      ],
    }),
    [78, 91]
  );
  assert.equal(getFirstDisplayName('  Priya Nair  '), 'Priya');
  assert.equal(getFirstDisplayName('   '), 'Candidate');
  assert.equal(getFirstDisplayName(null), 'Candidate');
});
