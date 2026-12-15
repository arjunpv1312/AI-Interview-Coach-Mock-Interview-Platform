import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEvaluationCacheKey,
  clearEvaluationCache,
  createEvaluationCacheStore,
  engageEvaluationCooldown,
  getCachedEvaluation,
  getEvaluationCooldownRemainingSeconds,
  parseEvaluationRetryAfterSeconds,
  setCachedEvaluation,
  sleepWithAbort,
} from '../src/lib/evaluationCache';
import type { EvaluationResult } from '../src/types';

function sampleEvaluation(score: number, fallback = false): EvaluationResult {
  return {
    overallScore: score,
    crackProbability: score >= 80 ? 'Highly Likely' : 'Possible',
    skillScores: {
      technicalDepth: score,
      resumeAlignment: score - 2,
      systemArchitecture: score - 4,
      communication: score + 2,
      problemSolving: score,
    },
    questionReviews: [
      {
        question: 'Design a multi-region lock manager.',
        candidateAnswer: 'Used leases and fencing tokens.',
        rating: score,
        verdict: score >= 80 ? 'Strong' : 'Partial',
        feedback: 'Clear explanation of fencing tokens.',
        idealAnswer: 'Include lease renewal jitter bounds.',
      },
    ],
    overallSummary: 'Strong architectural clarity.',
    speakingSkills: 'Clear and structured explanations.',
    technicalSkills: 'Deep mastery of consensus protocols.',
    deepDive: 'Handled network partitions cleanly.',
    improvements: ['Deepen tail-latency budgeting'],
    studyTopics: ['Fencing Tokens'],
    ...(fallback ? { fallback: true, warning: 'Offline evaluation' } : {}),
  };
}

test('createEvaluationCacheStore caches live scorecards, skips fallback results, and enforces LRU/TTL bounds', () => {
  const store = createEvaluationCacheStore({ maxEntries: 2, ttlMs: 12_000 });
  const t0 = 3_000_000;

  assert.equal(buildEvaluationCacheKey(' sess-1 ', 6.9), 'sess-1:6');

  // Fallback evaluations must never be cached so user can upgrade to live scoring
  assert.equal(store.set('sess-fb:4', sampleEvaluation(72, true), t0), false);
  assert.equal(store.size(), 0);

  assert.equal(store.set('sess-1:4', sampleEvaluation(88), t0), true);
  assert.equal(store.set('sess-2:4', sampleEvaluation(92), t0 + 100), true);

  // Touch sess-1 and verify cloned copy protects stored cache
  const hit = store.get('sess-1:4', t0 + 200);
  assert.equal(hit?.evaluation.overallScore, 88);
  hit?.evaluation.studyTopics?.push('Mutated');
  assert.equal(
    store.get('sess-1:4', t0 + 250)?.evaluation.studyTopics?.length,
    1
  );

  // Inserting sess-3 evicts least-recently-used sess-2
  assert.equal(store.set('sess-3:6', sampleEvaluation(85), t0 + 300), true);
  assert.equal(store.size(), 2);
  assert.equal(store.get('sess-2:4', t0 + 350), null);
  assert.equal(store.get('sess-1:4', t0 + 350)?.evaluation.overallScore, 88);

  // TTL expiry evicts cleanly
  assert.equal(store.get('sess-1:4', t0 + 15_000), null);
});

test('evaluation cooldown and sleepWithAbort honor Retry-After bounds, immediate abort, and clearEvaluationCache', async () => {
  clearEvaluationCache();

  assert.equal(parseEvaluationRetryAfterSeconds('40', undefined, 30), 40);
  assert.equal(parseEvaluationRetryAfterSeconds('40', 15, 30), 15);
  assert.equal(parseEvaluationRetryAfterSeconds(null, 500, 30), 300);

  const now = 4_000_000;
  engageEvaluationCooldown(22, now);
  assert.equal(getEvaluationCooldownRemainingSeconds(now + 4_100), 18);
  assert.equal(getEvaluationCooldownRemainingSeconds(now + 22_001), 0);

  setCachedEvaluation('sess-live:4', sampleEvaluation(90), now);
  assert.equal(
    getCachedEvaluation('sess-live:4', now + 50)?.evaluation.overallScore,
    90
  );

  const ac = new AbortController();
  const sleepPromise = sleepWithAbort(5_000, ac.signal);
  setTimeout(() => ac.abort(), 15);
  await assert.rejects(sleepPromise, { name: 'AbortError' });

  clearEvaluationCache();
  assert.equal(getCachedEvaluation('sess-live:4', now + 50), null);
  assert.equal(getEvaluationCooldownRemainingSeconds(now + 50), 0);
});
