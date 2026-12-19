import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INSIGHTS_MAX_ADVICE_CHARS,
  INSIGHTS_MAX_ITEM_CHARS,
  INSIGHTS_MAX_LIST_ITEMS,
  INSIGHTS_MAX_PLAN_ITEMS,
  INSIGHTS_MAX_STEPS_CHARS,
  INSIGHTS_MAX_TOPIC_CHARS,
  computeInsightsFingerprint,
  resolveValidCachedInsights,
  sanitizeInsightsData,
} from '../src/lib/prepAnalytics';
import type { InsightsData, User } from '../src/types';

const SAMPLE_INSIGHTS: InsightsData = {
  strengths: ['Strong idempotency and failure-boundary reasoning'],
  weaknesses: ['Tighten explicit latency SLO framing'],
  studyPlan: [
    {
      topic: 'Backpressure & Queue Isolation',
      reason: 'Appeared across recent backend follow-ups',
      actionableSteps: 'Practice shedding load with token buckets and DLQs',
    },
  ],
  overallAdvice: 'Focus next loop on quantified operational metrics.',
};

function makeBaseUser(): User {
  return {
    id: 'u-cache-1',
    email: 'cache@example.com',
    fullName: 'Ariana Shah',
    joinDate: '2026-12-01T00:00:00.000Z',
    totalInterviews: 2,
    averageScore: 78,
    scoreHistory: [74, 82],
    pastSessions: [
      {
        id: 'sess-2',
        date: '2026-12-12T00:00:00.000Z',
        company: 'Stripe',
        role: 'Backend Engineer',
        score: 82,
        crackProbability: 'Highly Likely',
        improvements: ['Quantify p99 targets'],
      },
      {
        id: 'sess-1',
        date: '2026-12-10T00:00:00.000Z',
        company: 'Google',
        role: 'SWE',
        score: 74,
        crackProbability: 'Possible',
        improvements: ['Cover failure modes'],
      },
    ],
    resumeProfile: {
      id: 'res-1',
      fileName: 'ariana_resume.pdf',
      uploadedAt: '2026-12-01T00:00:00.000Z',
      candidateName: 'Ariana Shah',
      headline: 'Backend Systems Engineer',
      yearsExperience: 5,
      skills: ['TypeScript', 'PostgreSQL', 'Redis'],
      projects: [],
      experience: [],
      tailoredAngles: [],
      rawSummary: 'Built distributed payment pipelines.',
    },
  };
}

test('computeInsightsFingerprint ignores UI/cache fields and invalidates on analytics or resume changes', () => {
  const user = makeBaseUser();
  const baseFp = computeInsightsFingerprint(user);

  // Changing theme preference, daily goal, bookmarks, or storing cachedInsights MUST NOT change fingerprint
  const uiUpdatedUser: User = {
    ...user,
    themePreference: 'horizon-chronos',
    dailyGoal: 5,
    bookmarkedQuestionIds: ['q1', 'q2'],
    cachedInsights: {
      fingerprint: baseFp,
      generatedAt: '2026-12-13T00:45:00.000Z',
      data: SAMPLE_INSIGHTS,
    },
  };
  assert.equal(computeInsightsFingerprint(uiUpdatedUser), baseFp);

  // Completing a new session changes fingerprint immediately
  const withNewSession: User = {
    ...user,
    totalInterviews: 3,
    averageScore: 81,
    scoreHistory: [74, 82, 87],
    pastSessions: [
      {
        id: 'sess-3',
        date: '2026-12-13T00:30:00.000Z',
        company: 'OpenAI',
        role: 'Systems Engineer',
        score: 87,
        crackProbability: 'Highly Likely',
        improvements: ['KV cache sizing math'],
      },
      ...(user.pastSessions || []),
    ],
  };
  assert.notEqual(computeInsightsFingerprint(withNewSession), baseFp);

  // Removing or uploading a new resume changes fingerprint immediately
  const withoutResume: User = {
    ...user,
    resumeProfile: null,
  };
  assert.notEqual(computeInsightsFingerprint(withoutResume), baseFp);
});

test('resolveValidCachedInsights serves matching fingerprint entries and invalidates stale or malformed entries', () => {
  const user = makeBaseUser();
  const fp = computeInsightsFingerprint(user);

  // Valid cache hit
  const withCache: User = {
    ...user,
    cachedInsights: {
      fingerprint: fp,
      generatedAt: '2026-12-13T00:45:00.000Z',
      data: SAMPLE_INSIGHTS,
    },
  };
  const resolved = resolveValidCachedInsights(withCache);
  assert.ok(resolved);
  assert.equal(resolved.fingerprint, fp);
  assert.deepEqual(resolved.data, SAMPLE_INSIGHTS);

  // Stale cache after upgrading score / completing interview -> must return null
  const afterNewScore: User = {
    ...withCache,
    scoreHistory: [74, 82, 90],
    totalInterviews: 3,
  };
  assert.equal(resolveValidCachedInsights(afterNewScore), null);

  // Malformed data entry -> must return null
  const malformedCache: User = {
    ...user,
    cachedInsights: {
      fingerprint: fp,
      generatedAt: '2026-12-13T00:45:00.000Z',
      data: {} as InsightsData,
    },
  };
  assert.equal(resolveValidCachedInsights(malformedCache), null);
});

test('sanitizeInsightsData strips malformed entries, collapses whitespace, enforces bounds, and rejects empty/error payloads', () => {
  assert.equal(sanitizeInsightsData(null), null);
  assert.equal(sanitizeInsightsData([]), null);
  assert.equal(sanitizeInsightsData({ error: 'quota_exceeded' }), null);
  assert.equal(
    sanitizeInsightsData({
      strengths: ['   ', 42, null],
      weaknesses: [],
      studyPlan: [{ topic: '   ', reason: 'Missing topic' }, 'bad'],
      overallAdvice: '   ',
    }),
    null
  );

  const longText = 'x'.repeat(2000);
  const sanitized = sanitizeInsightsData({
    strengths: [
      '  Strong\n\tsystem   design  ',
      '',
      123,
      ...Array.from({ length: 15 }, (_, i) => `Strength ${i}: ${longText}`),
    ],
    weaknesses: ['  Needs\tclearer   SLOs ', null],
    studyPlan: [
      { topic: '   ', reason: 'Drop me', actionableSteps: 'No topic' },
      null,
      ...Array.from({ length: 8 }, (_, i) => ({
        topic: `  Topic  ${i}  ${longText} `,
        reason: `  Reason ${longText} `,
        actionableSteps: `  Step ${longText} `,
      })),
    ],
    overallAdvice: `  Focus   on   metrics ${longText} `,
  });

  assert.ok(sanitized);
  assert.equal(sanitized.strengths.length, INSIGHTS_MAX_LIST_ITEMS);
  assert.equal(sanitized.strengths[0], 'Strong system design');
  assert.equal(sanitized.strengths[1].length, INSIGHTS_MAX_ITEM_CHARS);
  assert.deepEqual(sanitized.weaknesses, ['Needs clearer SLOs']);
  assert.equal(sanitized.studyPlan.length, INSIGHTS_MAX_PLAN_ITEMS);
  assert.equal(sanitized.studyPlan[0].topic.length, INSIGHTS_MAX_TOPIC_CHARS);
  assert.equal(sanitized.studyPlan[0].reason.length, INSIGHTS_MAX_ITEM_CHARS);
  assert.equal(
    sanitized.studyPlan[0].actionableSteps.length,
    INSIGHTS_MAX_STEPS_CHARS
  );
  assert.equal(sanitized.overallAdvice.length, INSIGHTS_MAX_ADVICE_CHARS);
  assert.ok(sanitized.overallAdvice.startsWith('Focus on metrics '));
});
