import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HorizonDossier,
  buildHorizonCacheKey,
  clearHorizonCache,
  createHorizonCacheStore,
  engageHorizonCooldown,
  getCachedHorizonDossier,
  getHorizonCooldownRemainingSeconds,
  normalizeHorizonTopic,
  parseHorizonRetryAfterSeconds,
  sanitizeHorizonDossier,
  setCachedHorizonDossier,
} from '../src/lib/horizonCache';

function sampleDossier(eraTitle: string): HorizonDossier {
  return {
    topic: 'Zero-Knowledge Identity',
    eraTitle,
    substrateShift: 'Reversible photonic verification fabrics',
    algorithmBreakthrough: 'Zero-copy proof-carrying routing',
    applicationForm: 'Ephemeral verifiable surfaces',
    humanAiSymbiosis: 'Threshold custodial keys with human attestation',
    paradigmComparisons: [
      {
        dimension: 'Identity Proof',
        year2026: 'JWT + OIDC tokens',
        year5026: 'Continuous lattice zero-knowledge attestation',
      },
    ],
    frontierInterviewQuestions: [
      {
        question: 'Design revocation for offline photonic proof meshes.',
        whyItMatters: 'Tests distributed state minimization.',
      },
    ],
  };
}

test('buildHorizonCacheKey normalizes topic whitespace/case and isolates users', () => {
  assert.equal(
    normalizeHorizonTopic('   Zero-Knowledge    Identity  '),
    'Zero-Knowledge Identity'
  );
  assert.equal(
    normalizeHorizonTopic('   '),
    'Ephemeral Semantic Web Applications & Self-Healing Algorithms in Year 5026'
  );

  const k1 = buildHorizonCacheKey('user-a', '  Zero-Knowledge   Identity ');
  const k2 = buildHorizonCacheKey('user-a', 'zero-knowledge identity');
  const k3 = buildHorizonCacheKey('user-b', 'zero-knowledge identity');

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test('createHorizonCacheStore enforces bounded LRU eviction, TTL expiry, defensive cloning, and validation', () => {
  const store = createHorizonCacheStore({ maxEntries: 2, ttlMs: 8_000 });
  const t0 = 7_000_000;

  assert.equal(
    store.set('invalid', {
      ...sampleDossier('Missing substrate'),
      substrateShift: '   ',
    }),
    false
  );

  assert.equal(store.set('d1', sampleDossier('Era 1'), t0), true);
  assert.equal(store.set('d2', sampleDossier('Era 2'), t0 + 100), true);

  // Touch d1 and mutate returned copy without affecting cached copy
  const hit = store.get('d1', t0 + 200);
  assert.equal(hit?.dossier.eraTitle, 'Era 1');
  hit?.dossier.paradigmComparisons.push({
    dimension: 'Mutated',
    year2026: 'a',
    year5026: 'b',
  });
  assert.equal(
    store.get('d1', t0 + 250)?.dossier.paradigmComparisons.length,
    1
  );

  // Inserting d3 evicts least-recently-used d2
  assert.equal(store.set('d3', sampleDossier('Era 3'), t0 + 300), true);
  assert.equal(store.size(), 2);
  assert.equal(store.get('d2', t0 + 350), null);
  assert.equal(store.get('d1', t0 + 350)?.dossier.eraTitle, 'Era 1');

  // Expired TTL entry is removed cleanly
  assert.equal(store.get('d1', t0 + 9_000), null);
});

test('horizon cooldown honors Retry-After bounds and clearHorizonCache purges cache and cooldown state', () => {
  clearHorizonCache();

  assert.equal(parseHorizonRetryAfterSeconds('45', undefined, 30), 45);
  assert.equal(parseHorizonRetryAfterSeconds('45', 14, 30), 14);
  assert.equal(parseHorizonRetryAfterSeconds(null, 450, 30), 300);

  const now = 11_000_000;
  engageHorizonCooldown(18, now);
  assert.equal(getHorizonCooldownRemainingSeconds(now + 3_100), 15);
  assert.equal(getHorizonCooldownRemainingSeconds(now + 18_001), 0);

  setCachedHorizonDossier('shared-dossier', sampleDossier('Photonic Era'), now);
  assert.equal(
    getCachedHorizonDossier('shared-dossier', now + 50)?.dossier.eraTitle,
    'Photonic Era'
  );

  clearHorizonCache();
  assert.equal(getCachedHorizonDossier('shared-dossier', now + 50), null);
  assert.equal(getHorizonCooldownRemainingSeconds(now + 50), 0);
});

test('sanitizeHorizonDossier rejects malformed inputs, strips control chars, filters bad rows, and caps sizes', () => {
  assert.equal(sanitizeHorizonDossier(null, 'Fallback'), null);
  assert.equal(sanitizeHorizonDossier([], 'Fallback'), null);
  assert.equal(
    sanitizeHorizonDossier({ eraTitle: '   ', substrateShift: 'Valid' }),
    null
  );
  assert.equal(
    sanitizeHorizonDossier({ eraTitle: 'Valid', substrateShift: '' }),
    null
  );

  const sanitized = sanitizeHorizonDossier(
    {
      topic: '   ',
      eraTitle: '  Photonic\n\tEra\u0007  ',
      substrateShift: `  ${'A'.repeat(1500)}  `,
      algorithmBreakthrough: 42,
      applicationForm: '  Ephemeral   surfaces ',
      humanAiSymbiosis: '  Shared   custody ',
      paradigmComparisons: [
        null,
        { dimension: 'Empty Row', year2026: '', year5026: '   ' },
        ...Array.from({ length: 9 }, (_, i) => ({
          dimension: `Dim ${i}`,
          year2026: `Old ${i}`,
          year5026: `New ${i}`,
        })),
      ],
      frontierInterviewQuestions: [
        'bad-row',
        { question: '   ', whyItMatters: 'Ignored' },
        ...Array.from({ length: 12 }, (_, i) => ({
          question: `Question ${i}`,
          whyItMatters: `Reason ${i}`,
        })),
      ],
    },
    'Optical Compute'
  );

  assert.ok(sanitized);
  assert.equal(sanitized.topic, 'Optical Compute');
  assert.equal(sanitized.eraTitle, 'Photonic Era');
  assert.equal(sanitized.substrateShift.length, 1200);
  assert.equal(sanitized.algorithmBreakthrough, '');
  assert.equal(sanitized.applicationForm, 'Ephemeral surfaces');
  assert.equal(sanitized.paradigmComparisons.length, 6);
  assert.equal(sanitized.paradigmComparisons[0].dimension, 'Dim 0');
  assert.equal(sanitized.frontierInterviewQuestions.length, 8);
  assert.equal(sanitized.frontierInterviewQuestions[0].question, 'Question 0');
});

