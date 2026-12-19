import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSimulationCacheKey,
  clearSimulationCache,
  createSimulationCacheStore,
  engageSimulationCooldown,
  getCachedSimulation,
  getSimulationCooldownRemainingSeconds,
  parseSimulationRetryAfterSeconds,
  sanitizeSimulationQuestions,
  setCachedSimulation,
} from '../src/lib/simulationCache';

test('buildSimulationCacheKey isolates users, clamps experience, and reacts to resume updates', () => {
  const resumeA = {
    id: 'res-1',
    fileName: 'cv.pdf',
    uploadedAt: '2026-12-01T10:00:00Z',
    candidateName: 'Alex Mercer',
    headline: 'Staff Backend Engineer',
    yearsExperience: 8,
    skills: ['Go', 'Kubernetes'],
    projects: [
      {
        name: 'Mesh Router',
        techStack: ['Go', 'Envoy'],
        highlights: 'Cut tail latency by 34%',
      },
    ],
    experience: [
      {
        role: 'Staff Engineer',
        company: 'CloudScale',
        duration: '2022–2026',
        impact: 'Led global control plane',
      },
    ],
    tailoredAngles: ['High-throughput control planes'],
    rawSummary: 'Staff backend',
  };
  const resumeB = {
    ...resumeA,
    uploadedAt: '2026-12-02T10:00:00Z',
    skills: ['Go', 'Kubernetes', 'Rust'],
  };

  const user1Key = buildSimulationCacheKey({
    userId: 'user-1',
    company: 'Google',
    role: 'Staff Engineer',
    experience: 30, // clamps to 25
    difficulty: 'Hard',
    useResume: true,
    resumeProfile: resumeA,
  });

  const user2Key = buildSimulationCacheKey({
    userId: 'user-2',
    company: 'Google',
    role: 'Staff Engineer',
    experience: 25,
    difficulty: 'Hard',
    useResume: true,
    resumeProfile: resumeA,
  });

  const updatedResumeKey = buildSimulationCacheKey({
    userId: 'user-1',
    company: 'Google',
    role: 'Staff Engineer',
    experience: 25,
    difficulty: 'Hard',
    useResume: true,
    resumeProfile: resumeB,
  });

  const noResumeKey = buildSimulationCacheKey({
    userId: 'user-1',
    company: 'Google',
    role: 'Staff Engineer',
    experience: 25,
    difficulty: 'Hard',
    useResume: false,
    resumeProfile: resumeA,
  });

  assert.notEqual(user1Key, user2Key);
  assert.notEqual(user1Key, updatedResumeKey);
  assert.notEqual(user1Key, noResumeKey);
  assert.equal(
    user1Key,
    buildSimulationCacheKey({
      userId: 'user-1',
      company: ' Google ',
      role: 'Staff Engineer',
      experience: 25,
      difficulty: 'Hard',
      useResume: true,
      resumeProfile: resumeA,
    })
  );
});

test('createSimulationCacheStore enforces bounded LRU eviction, TTL expiry, and rejects fallback entries', () => {
  const store = createSimulationCacheStore({ maxEntries: 2, ttlMs: 5_000 });
  const t0 = 1_000_000;

  // Fallback and empty results are never cached
  assert.equal(
    store.set(
      'fallback-key',
      { questions: ['Offline prompt 1'], fallback: true },
      t0
    ),
    false
  );
  assert.equal(store.set('empty-key', { questions: ['   '] }, t0), false);
  assert.equal(store.size(), 0);

  assert.equal(
    store.set('k1', { questions: ['Q1'], difficultyTier: 6 }, t0),
    true
  );
  assert.equal(
    store.set('k2', { questions: ['Q2'], difficultyTier: 7 }, t0 + 100),
    true
  );

  // Touch k1 so k2 becomes least-recently used
  assert.deepEqual(store.get('k1', t0 + 200)?.questions, ['Q1']);

  assert.equal(
    store.set('k3', { questions: ['Q3'], difficultyTier: 8 }, t0 + 300),
    true
  );
  assert.equal(store.size(), 2);
  assert.equal(store.get('k2', t0 + 350), null);
  assert.deepEqual(store.get('k1', t0 + 350)?.questions, ['Q1']);
  assert.deepEqual(store.get('k3', t0 + 350)?.questions, ['Q3']);

  // TTL expiry check
  assert.equal(store.get('k1', t0 + 6_000), null);
});

test('parseSimulationRetryAfterSeconds and shared cooldown track Retry-After bounds and clear cleanly', () => {
  clearSimulationCache();

  assert.equal(parseSimulationRetryAfterSeconds('45', undefined, 30), 45);
  assert.equal(parseSimulationRetryAfterSeconds('45', 18, 30), 18);
  assert.equal(parseSimulationRetryAfterSeconds(null, 999, 30), 300);
  assert.equal(parseSimulationRetryAfterSeconds('invalid', undefined, 25), 25);

  const now = 2_000_000;
  const engaged = engageSimulationCooldown(12, now);
  assert.equal(engaged, 12);
  assert.equal(getSimulationCooldownRemainingSeconds(now + 4_500), 8);
  assert.equal(getSimulationCooldownRemainingSeconds(now + 12_001), 0);

  setCachedSimulation('shared-k', { questions: ['Prompt A'] }, now);
  assert.ok(getCachedSimulation('shared-k', now + 100));

  clearSimulationCache();
  assert.equal(getCachedSimulation('shared-k', now + 100), null);
  assert.equal(getSimulationCooldownRemainingSeconds(now + 100), 0);
});

test('sanitizeSimulationQuestions drops non-string/blank items, collapses whitespace, and caps count and length', () => {
  assert.deepEqual(sanitizeSimulationQuestions(null), []);
  assert.deepEqual(
    sanitizeSimulationQuestions([
      '  Design   a  rate limiter\nwith Redis ',
      '',
      '   ',
      42,
      null,
      'x'.repeat(700),
      ...Array.from({ length: 12 }, (_, idx) => `Question ${idx}`),
    ]).length,
    10
  );

  const sanitized = sanitizeSimulationQuestions([
    '  Design   a  rate limiter\nwith Redis ',
    '   ',
    'x'.repeat(700),
  ]);
  assert.equal(sanitized[0], 'Design a rate limiter with Redis');
  assert.equal(sanitized[1].length, 600);
  assert.ok(sanitized[1].endsWith('…'));
});
