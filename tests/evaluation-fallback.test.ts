import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { apiManager } from '../src/lib/ApiManager';
import { normalizeEvaluateOutput } from '../src/lib/aiSchemas';
import { buildUpdatedUserAfterEvaluation } from '../src/lib/prepAnalytics';
import { buildDeterministicFallbackEvaluation } from '../src/server/evaluationFallback';
import { resetAiQuotaCircuitForTesting } from '../src/server/aiService';
import {
  apiErrorMiddleware,
  apiSecurityMiddleware,
  registerDiagnosticsRoutes,
} from '../src/server/securityMiddleware';
import { registerInterviewRoutes } from '../src/server/routes/interviewRoutes';
import type { User } from '../src/types';

test('buildDeterministicFallbackEvaluation grounds scores strictly in transcript evidence across empty, weak, and strong sessions', () => {
  // 1. Empty / zero candidate turns -> must NEVER award synthetic 83/100
  const emptyEval = buildDeterministicFallbackEvaluation({
    company: 'Stripe',
    role: 'Backend Engineer',
    roundType: 'System Design',
    difficulty: 'Hard',
    tier: 7,
    tierLabel: 'Senior / Staff',
    quotaExceeded: true,
    resumeSkills: ['Go', 'Postgres', 'Redis'],
    history: [{ role: 'interviewer', text: 'How would you design an idempotent ledger?' }],
  });

  assert.equal(emptyEval.fallback, true);
  assert.equal(emptyEval.overallScore, 0);
  assert.equal(emptyEval.crackProbability, 'Needs Work');
  assert.equal(emptyEval.skillScores.technicalDepth, 0);
  assert.equal(emptyEval.questionReviews.length, 0);
  assert.ok(emptyEval.warning.includes('quota'));
  assert.ok(normalizeEvaluateOutput(emptyEval));

  // 2. Weak / "idk" answer -> scores low, Needs Work
  const weakEval = buildDeterministicFallbackEvaluation({
    company: 'Google',
    role: 'SWE',
    roundType: 'Technical',
    difficulty: 'Medium',
    tier: 4,
    tierLabel: 'Mid-Level',
    quotaExceeded: false,
    history: [
      { role: 'interviewer', text: 'How do you prevent cache stampedes?' },
      { role: 'candidate', text: 'idk' },
    ],
  });

  assert.equal(weakEval.fallback, true);
  assert.ok(weakEval.overallScore <= 30, `Expected low score for "idk", got ${weakEval.overallScore}`);
  assert.equal(weakEval.crackProbability, 'Needs Work');
  assert.equal(weakEval.questionReviews.length, 1);
  assert.equal(weakEval.questionReviews[0].verdict, 'Needs Depth');

  // 3. Detailed multi-turn architectural + quantified + scratchpad + resume answer -> substantially higher
  const strongEval = buildDeterministicFallbackEvaluation({
    company: 'Stripe',
    role: 'Staff Backend Engineer',
    roundType: 'System Design',
    difficulty: 'Hard',
    tier: 7,
    tierLabel: 'Senior / Staff',
    quotaExceeded: false,
    resumeSkills: ['Redis', 'Postgres', 'Kafka'],
    history: [
      { role: 'interviewer', text: 'How would you scale a multi-region payment ledger?' },
      {
        role: 'candidate',
        text: 'We shard Postgres partitions by tenant_id, enforce idempotency keys via atomic transactions, and publish domain events to Kafka. Adding a Redis read-through cache cut p99 latency from 120ms to 18ms at 25000 rps. The main trade-off is eventual consistency on replica failover under partition constraints, which we mitigate with bounded quorum timeouts and retry backoff.',
        scratchpad: 'CREATE TABLE ledger_entries (idempotency_key TEXT PRIMARY KEY, amount_cents BIGINT NOT NULL);',
        scratchpadMode: 'code',
      },
      { role: 'interviewer', text: 'How do you observe and recover from downstream queue backpressure?' },
      {
        role: 'candidate',
        text: 'Instead of unbounded retries that trigger thundering herds, we add a circuit breaker, token-bucket rate limit, and dead-letter queue with rollback metrics and alerting when queue lag exceeds 5 seconds.',
      },
    ],
  });

  assert.equal(strongEval.fallback, true);
  assert.ok(
    strongEval.overallScore > weakEval.overallScore + 35,
    `Expected strong transcript (${strongEval.overallScore}) to far exceed weak (${weakEval.overallScore})`
  );
  assert.ok(strongEval.overallScore >= 65);
  assert.equal(strongEval.questionReviews.length, 2);
  assert.ok(strongEval.questionReviews[0].candidateAnswer.includes('[Scratchpad]:'));
  assert.ok(normalizeEvaluateOutput(strongEval));
});

test('buildUpdatedUserAfterEvaluation is idempotent by session.id, supports fallback-to-live upgrade, and avoids average rounding drift', () => {
  const baseUser: User = {
    id: 'u-eval-1',
    email: 'eval@example.com',
    fullName: 'Eval Tester',
    joinDate: '2026-12-01T00:00:00.000Z',
    totalInterviews: 0,
    averageScore: 0,
    scoreHistory: [],
    pastSessions: [],
  };

  // First save: offline fallback score 64
  const afterFallback = buildUpdatedUserAfterEvaluation(
    baseUser,
    {
      id: 'sess-retry-1',
      startTime: '2026-12-13T00:00:00.000Z',
      company: 'Stripe',
      role: 'SWE',
    },
    {
      overallScore: 64,
      crackProbability: 'Possible',
      overallSummary: 'Fallback summary',
      improvements: ['More metrics'],
      fallback: true,
    },
    Date.parse('2026-12-13T00:10:00.000Z')
  );
  assert.ok(afterFallback);
  assert.equal(afterFallback.totalInterviews, 1);
  assert.equal(afterFallback.averageScore, 64);
  assert.deepEqual(afterFallback.scoreHistory, [64]);
  assert.equal(afterFallback.pastSessions?.[0].isFallback, true);
  const initialTimeSpent = afterFallback.timeSpentSeconds;

  // Duplicate fallback save on same session.id -> must be ignored cleanly
  const dupFallback = buildUpdatedUserAfterEvaluation(
    afterFallback,
    {
      id: 'sess-retry-1',
      startTime: '2026-12-13T00:00:00.000Z',
      company: 'Stripe',
      role: 'SWE',
    },
    {
      overallScore: 64,
      crackProbability: 'Possible',
      overallSummary: 'Fallback summary',
      improvements: [],
      fallback: true,
    },
    Date.parse('2026-12-13T00:12:00.000Z')
  );
  assert.equal(dupFallback, null);

  // User clicks "Retry Live AI Evaluation" -> upgrades sess-retry-1 in place to 88
  const afterLiveUpgrade = buildUpdatedUserAfterEvaluation(
    afterFallback,
    {
      id: 'sess-retry-1',
      startTime: '2026-12-13T00:00:00.000Z',
      company: 'Stripe',
      role: 'SWE',
    },
    {
      overallScore: 88,
      crackProbability: 'Highly Likely',
      overallSummary: 'Live AI summary',
      improvements: ['Great answer'],
      fallback: false,
    },
    Date.parse('2026-12-13T00:15:00.000Z')
  );
  assert.ok(afterLiveUpgrade);
  assert.equal(afterLiveUpgrade.totalInterviews, 1);
  assert.equal(afterLiveUpgrade.averageScore, 88);
  assert.deepEqual(afterLiveUpgrade.scoreHistory, [88]);
  assert.equal(afterLiveUpgrade.pastSessions?.[0].score, 88);
  assert.equal(afterLiveUpgrade.pastSessions?.[0].isFallback, false);
  assert.equal(afterLiveUpgrade.timeSpentSeconds, initialTimeSpent);

  // Repeating the same live save -> completely idempotent (returns null)
  const dupLive = buildUpdatedUserAfterEvaluation(
    afterLiveUpgrade,
    {
      id: 'sess-retry-1',
      startTime: '2026-12-13T00:00:00.000Z',
      company: 'Stripe',
      role: 'SWE',
    },
    {
      overallScore: 88,
      crackProbability: 'Highly Likely',
      overallSummary: 'Live AI summary',
      improvements: [],
    },
    Date.parse('2026-12-13T00:16:00.000Z')
  );
  assert.equal(dupLive, null);

  // Drift check across consecutive uneven scores: [71, 82, 64, 91, 77] -> sum 385 / 5 = 77
  let driftUser: User = { ...baseUser };
  const sampleScores = [71, 82, 64, 91, 77];
  sampleScores.forEach((sc, idx) => {
    const next = buildUpdatedUserAfterEvaluation(
      driftUser,
      {
        id: `sess-drift-${idx}`,
        startTime: `2026-12-13T01:0${idx}:00.000Z`,
        company: 'Google',
        role: 'SWE',
      },
      { overallScore: sc, crackProbability: 'Possible', overallSummary: 'ok', improvements: [] },
      Date.parse(`2026-12-13T01:0${idx}:30.000Z`)
    );
    assert.ok(next);
    driftUser = next;
  });
  assert.equal(driftUser.averageScore, 77);
});

test('/api/evaluate returns canonical transcript-grounded fallback schema when upstream AI quota fails', async (t) => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  registerDiagnosticsRoutes(app);
  app.use('/api', apiSecurityMiddleware);
  registerInterviewRoutes(app);
  app.use(apiErrorMiddleware);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const prevFetch = globalThis.fetch;
  // Intercept outbound Gemini calls with a deterministic 429 ResourceExhausted while keeping local loopback test fetch live
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(baseUrl)) {
      return new Response(
        JSON.stringify({
          error: { code: 429, message: 'ResourceExhausted: Quota limit exceeded', status: 'RESOURCE_EXHAUSTED' },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return prevFetch(input, init);
  }) as typeof fetch;

  try {
    t.mock.method(apiManager, 'getCurrentKey', () => 'test-quota-key');
    t.mock.method(apiManager, 'getKeysLength', () => 1);
    t.mock.method(apiManager, 'nextKey', () => '');

    const sessionRes = await fetch(`${baseUrl}/api/session`);
    const { token } = (await sessionRes.json()) as { token: string };
    const cookiePair = (sessionRes.headers.get('set-cookie') || '').split(';')[0]?.trim() || '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-IC-Session': token,
      ...(cookiePair ? { Cookie: cookiePair } : {}),
    };

    // Empty transcript fallback check -> overallScore must be 0, NOT 83
    const emptyRes = await fetch(`${baseUrl}/api/evaluate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        company: 'Meta',
        role: 'SWE',
        type: 'Technical',
        difficulty: 'Medium',
        history: [{ role: 'interviewer', text: 'Tell me about caching.' }],
      }),
    });
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers.get('x-fallback-mode'), 'true');
    const emptyBody = (await emptyRes.json()) as Record<string, unknown>;
    assert.equal(emptyBody.fallback, true);
    assert.equal(emptyBody.overallScore, 0);
    assert.ok(normalizeEvaluateOutput(emptyBody));
    assert.equal('breakdown' in emptyBody, false);
  } finally {
    globalThis.fetch = prevFetch;
    resetAiQuotaCircuitForTesting();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
