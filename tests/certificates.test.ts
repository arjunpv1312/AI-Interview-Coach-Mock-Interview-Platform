import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCertificateMilestones,
  formatCertificateIssueDate,
  resolveCertificateRecipientName,
} from '../src/lib/certificates';
import type { PastSession } from '../src/types';

function makeSession(id: string, date: string, score: number): PastSession {
  return {
    id,
    date,
    company: 'Acme',
    role: 'SWE',
    score,
    crackProbability: score >= 80 ? 'Highly Likely' : 'Possible',
  };
}

test('resolveCertificateRecipientName strips control chars, collapses spaces, and falls back safely', () => {
  assert.equal(resolveCertificateRecipientName(null), 'Candidate');
  assert.equal(resolveCertificateRecipientName('   \t\n  '), 'Candidate');
  assert.equal(
    resolveCertificateRecipientName('  Ariana\n\tShah\u0007  '),
    'Ariana Shah'
  );
});

test('formatCertificateIssueDate handles invalid Date gracefully', () => {
  const valid = formatCertificateIssueDate(new Date('2026-12-19T12:00:00Z'));
  assert.match(valid, /2026/);
  const fallback = formatCertificateIssueDate(new Date('not-a-date'));
  assert.ok(fallback.length > 0);
});

test('buildCertificateMilestones derives live streaks and scores and clamps corrupt values', () => {
  // Stale loginStreak=9 must NOT unlock Consistency Champion when pastSessions has a gap
  const ref = new Date('2026-12-19T12:00:00Z');
  const staleUser = buildCertificateMilestones(
    {
      totalInterviews: -4,
      scoreHistory: [],
      loginStreak: 9,
      pastSessions: [
        makeSession('s1', '2026-12-10T10:00:00Z', 94),
        makeSession('s2', '2026-12-09T10:00:00Z', 82),
      ],
    },
    ref
  );

  const dedicated = staleUser.find((m) => m.id === 'dedicated-13')!;
  const top = staleUser.find((m) => m.id === 'top-performer')!;
  const streak = staleUser.find((m) => m.id === 'streak-7')!;

  assert.equal(dedicated.progress, '0/13');
  assert.equal(dedicated.progressPercent, 0);
  assert.equal(dedicated.isUnlocked, false);

  // High score should still be derived from pastSessions when scoreHistory is empty
  assert.equal(top.progress, 'High Score: 94');
  assert.equal(top.progressPercent, 100);
  assert.equal(top.isUnlocked, true);

  // Gap breaks live streak despite stale loginStreak=9
  assert.equal(streak.progress, '0/7');
  assert.equal(streak.isUnlocked, false);

  // Seven consecutive calendar days unlocks Consistency Champion and caps progress at 100%
  const activeSessions = Array.from({ length: 7 }, (_, idx) => {
    const day = 19 - idx;
    return makeSession(`d-${idx}`, `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`, 120);
  });
  const unlockedUser = buildCertificateMilestones(
    {
      totalInterviews: 25,
      scoreHistory: [120, Number.NaN],
      loginStreak: 1,
      pastSessions: activeSessions,
    },
    ref
  );

  assert.equal(unlockedUser.find((m) => m.id === 'dedicated-13')!.isUnlocked, true);
  assert.equal(unlockedUser.find((m) => m.id === 'master-20')!.isUnlocked, true);
  assert.equal(unlockedUser.find((m) => m.id === 'top-performer')!.progress, 'High Score: 100');
  assert.equal(unlockedUser.find((m) => m.id === 'streak-7')!.isUnlocked, true);
  assert.equal(unlockedUser.find((m) => m.id === 'streak-7')!.progressPercent, 100);
});
