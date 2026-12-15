import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLearnerCacheKey,
  clearLearnerCache,
  createLearnerCacheStore,
  engageLearnerCooldown,
  getCachedLearnerModule,
  getLearnerCooldownRemainingSeconds,
  normalizeLearnerTopic,
  parseLearnerRetryAfterSeconds,
  setCachedLearnerModule,
} from '../src/lib/learnerCache';

function sampleModule(title: string) {
  return {
    title,
    lastUpdated: '2026-12-14',
    trends: ['Deterministic consensus protocols'],
    resources: [{ name: 'MIT 6.5840', url: 'https://pdos.csail.mit.edu/' }],
    newQuestions: [
      {
        question: 'Compare Raft leader leases with ReadIndex under partitions.',
        concept: 'Linearizable Reads',
      },
    ],
  };
}

test('buildLearnerCacheKey normalizes whitespace/case and isolates accounts cleanly', () => {
  assert.equal(
    normalizeLearnerTopic('   Distributed    Caching   '),
    'Distributed Caching'
  );
  assert.equal(normalizeLearnerTopic('   '), 'Software Engineering Interviews');

  const k1 = buildLearnerCacheKey('user-a', '  System   Design ');
  const k2 = buildLearnerCacheKey('user-a', 'system design');
  const k3 = buildLearnerCacheKey('user-b', 'system design');

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test('createLearnerCacheStore enforces LRU eviction, TTL expiry, defensive cloning, and invalid payload rejection', () => {
  const store = createLearnerCacheStore({ maxEntries: 2, ttlMs: 10_000 });
  const t0 = 5_000_000;

  assert.equal(
    store.set('bad', {
      title: 'Empty',
      lastUpdated: '2026-12-14',
      trends: [],
      resources: [],
      newQuestions: [],
    }),
    false
  );
  assert.equal(store.set('m1', sampleModule('Module 1'), t0), true);
  assert.equal(store.set('m2', sampleModule('Module 2'), t0 + 100), true);

  // Touch m1 and verify defensive clone does not mutate stored copy
  const hit = store.get('m1', t0 + 200);
  assert.equal(hit?.module.title, 'Module 1');
  hit?.module.trends.push('Mutated local item');
  assert.equal(store.get('m1', t0 + 250)?.module.trends.length, 1);

  // Inserting m3 evicts least-recently-used m2
  assert.equal(store.set('m3', sampleModule('Module 3'), t0 + 300), true);
  assert.equal(store.size(), 2);
  assert.equal(store.get('m2', t0 + 350), null);
  assert.equal(store.get('m1', t0 + 350)?.module.title, 'Module 1');

  // Expired TTL entry is evicted cleanly
  assert.equal(store.get('m1', t0 + 12_000), null);
});

test('learner cooldown honors Retry-After bounds and clearLearnerCache wipes shared cache and cooldowns', () => {
  clearLearnerCache();

  assert.equal(parseLearnerRetryAfterSeconds('60', undefined, 30), 60);
  assert.equal(parseLearnerRetryAfterSeconds('60', 22, 30), 22);
  assert.equal(parseLearnerRetryAfterSeconds(null, 0, 30), 1);

  const now = 9_000_000;
  engageLearnerCooldown(20, now);
  assert.equal(getLearnerCooldownRemainingSeconds(now + 5_200), 15);
  assert.equal(getLearnerCooldownRemainingSeconds(now + 20_001), 0);

  setCachedLearnerModule('shared-topic', sampleModule('Kafka Streams'), now);
  assert.equal(
    getCachedLearnerModule('shared-topic', now + 50)?.module.title,
    'Kafka Streams'
  );

  clearLearnerCache();
  assert.equal(getCachedLearnerModule('shared-topic', now + 50), null);
  assert.equal(getLearnerCooldownRemainingSeconds(now + 50), 0);
});
