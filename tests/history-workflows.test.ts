import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoryCsv,
  filterAndSortPastSessions,
  formatSafeSessionDate,
  removePastSessionsFromUser,
} from '../src/lib/prepAnalytics';
import type { PastSession, User } from '../src/types';

const sampleSessions: PastSession[] = [
  {
    id: 's3',
    date: '2026-12-12T10:00:00.000Z',
    company: 'Stripe',
    role: 'Staff Backend Engineer',
    score: 92,
    crackProbability: 'Highly Likely',
    resumeUsed: 'stripe_cv.pdf',
    studyTopics: ['Idempotency Keys', 'Ledger Sharding'],
  },
  {
    id: 's2',
    date: '2026-12-10T10:00:00.000Z',
    company: 'Google',
    role: 'Senior SWE',
    score: 71,
    crackProbability: 'Possible',
    studyTopics: ['Graph BFS'],
  },
  {
    id: 's1',
    date: '2026-12-08T10:00:00.000Z',
    company: '=EVIL_CORP',
    role: 'Platform Engineer',
    score: 48,
    crackProbability: 'Low',
  },
];

test('filterAndSortPastSessions supports readiness bands, topic search, and deterministic sorting', () => {
  const strongOnly = filterAndSortPastSessions(sampleSessions, {
    readiness: 'strong',
  });
  assert.deepEqual(
    strongOnly.map((s) => s.id),
    ['s3']
  );

  const moderateOnly = filterAndSortPastSessions(sampleSessions, {
    readiness: 'moderate',
  });
  assert.deepEqual(
    moderateOnly.map((s) => s.id),
    ['s2']
  );

  const needsWorkOnly = filterAndSortPastSessions(sampleSessions, {
    readiness: 'needs-work',
  });
  assert.deepEqual(
    needsWorkOnly.map((s) => s.id),
    ['s1']
  );

  const topicSearch = filterAndSortPastSessions(sampleSessions, {
    query: 'sharding',
  });
  assert.deepEqual(
    topicSearch.map((s) => s.id),
    ['s3']
  );

  const highestFirst = filterAndSortPastSessions(sampleSessions, {
    sort: 'highest',
  });
  assert.deepEqual(
    highestFirst.map((s) => s.id),
    ['s3', 's2', 's1']
  );

  const lowestFirst = filterAndSortPastSessions(sampleSessions, {
    sort: 'lowest',
  });
  assert.deepEqual(
    lowestFirst.map((s) => s.id),
    ['s1', 's2', 's3']
  );

  const oldestFirst = filterAndSortPastSessions(sampleSessions, {
    sort: 'oldest',
  });
  assert.deepEqual(
    oldestFirst.map((s) => s.id),
    ['s1', 's2', 's3']
  );
});

test('buildHistoryCsv matches filtered slice and neutralizes spreadsheet formula prefixes', () => {
  const filtered = filterAndSortPastSessions(sampleSessions, {
    readiness: 'needs-work',
  });
  const csv = buildHistoryCsv(filtered);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('"\'=EVIL_CORP"'));
  assert.equal(csv.includes('Stripe'), false);
});

test('removePastSessionsFromUser atomically updates totalInterviews, averageScore, scoreHistory, companies, and invalidates cachedInsights', () => {
  const user: User = {
    id: 'usr-hist-1',
    email: 'hist@example.com',
    fullName: 'History Tester',
    joinDate: '2026-12-01T00:00:00.000Z',
    totalInterviews: 3,
    averageScore: 70,
    scoreHistory: [48, 71, 92],
    companiesInterviewed: ['=EVIL_CORP', 'Google', 'Stripe'],
    pastSessions: sampleSessions,
    cachedInsights: {
      fingerprint: 'stale-fp',
      generatedAt: '2026-12-12T12:00:00.000Z',
      data: {
        strengths: ['Strong API design'],
        weaknesses: ['Practice DP'],
        studyPlan: [],
        overallAdvice: 'Keep going',
      },
    },
  };

  // No matching ID -> null
  assert.equal(removePastSessionsFromUser(user, ['nonexistent']), null);

  // Remove the lowest outlier session 's1'
  const afterSingleDelete = removePastSessionsFromUser(user, ['s1']);
  assert.ok(afterSingleDelete);
  assert.equal(afterSingleDelete.totalInterviews, 2);
  assert.deepEqual(afterSingleDelete.scoreHistory, [71, 92]);
  assert.equal(afterSingleDelete.averageScore, 82); // Math.round((71 + 92)/2)
  assert.deepEqual(afterSingleDelete.companiesInterviewed, ['Google', 'Stripe']);
  assert.equal(afterSingleDelete.cachedInsights, undefined);

  // Bulk delete remaining sessions
  const afterAllDeleted = removePastSessionsFromUser(afterSingleDelete, [
    's2',
    's3',
  ]);
  assert.ok(afterAllDeleted);
  assert.equal(afterAllDeleted.totalInterviews, 0);
  assert.equal(afterAllDeleted.averageScore, 0);
  assert.deepEqual(afterAllDeleted.scoreHistory, []);
  assert.deepEqual(afterAllDeleted.companiesInterviewed, []);
});

test('formatSafeSessionDate formats valid ISO dates and falls back safely on malformed or missing dates', () => {
  assert.match(
    formatSafeSessionDate('2026-12-12T10:00:00.000Z'),
    /Dec 12, 2026/
  );
  assert.match(
    formatSafeSessionDate('2026-12-12T10:00:00.000Z', { includeTime: true }),
    /Dec 12, 2026.*:/
  );
  assert.equal(formatSafeSessionDate('not-a-real-date'), 'Unknown Date');
  assert.equal(
    formatSafeSessionDate('', { fallback: 'Unknown' }),
    'Unknown'
  );
  assert.equal(
    formatSafeSessionDate(null, { fallback: 'N/A' }),
    'N/A'
  );
});
