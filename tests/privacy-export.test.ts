import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPortableUserArchive,
  exportVaultUserData,
  getVaultUser,
  importVaultUserData,
  mergePortableArchiveIntoUser,
  normalizeQuestionNotes,
  normalizeVaultUserRecord,
  registerVaultUser,
  saveVaultSession,
  updateVaultUser,
  wipeAllVaultData,
} from '../src/lib/CryptoVault';
import type { User } from '../src/types';

function createMemoryStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  return { store, storage };
}

test('normalizeVaultUserRecord repairs partial legacy profiles and strips unexpected credential fields', () => {
  assert.equal(normalizeVaultUserRecord(null), null);
  assert.equal(normalizeVaultUserRecord({ fullName: 'No Email' }), null);

  const legacyRaw = {
    id: 'usr-legacy-1',
    email: '  LegacyUser@Example.com ',
    fullName: 'Legacy Candidate',
    password: 'should-never-survive',
    passwordHash: { alg: 'PBKDF2-SHA-256', salt: 'secret-salt', hash: 'secret-hash' },
    vaultKey: 'internal-secret',
    totalInterviews: 1,
    averageScore: Number.NaN,
    scoreHistory: [88, 'bad-value', Infinity],
    pastSessions: [
      {
        id: 'sess-1',
        date: '2026-10-01T10:00:00.000Z',
        company: 'Stripe',
        role: 'Backend Engineer',
        score: 88,
        crackProbability: 'High',
      },
    ],
  };

  const normalized = normalizeVaultUserRecord(legacyRaw);
  assert.ok(normalized);
  assert.equal(normalized.email, 'legacyuser@example.com');
  assert.equal(normalized.averageScore, 0);
  assert.deepEqual(normalized.scoreHistory, [88]);
  assert.deepEqual(normalized.scheduledSessions, []);
  assert.deepEqual(normalized.companiesInterviewed, []);
  assert.equal(normalized.resumeProfile, null);
  assert.equal('password' in normalized, false);
  assert.equal('passwordHash' in normalized, false);
  assert.equal('vaultKey' in normalized, false);

  const sanitizedNotes = normalizeQuestionNotes({
    'q-101': 'Use consistent hashing with virtual nodes',
    'q-empty': '   ',
    __proto__: 'polluted',
    constructor: 'polluted',
  });
  assert.deepEqual(sanitizedNotes, {
    'q-101': 'Use consistent hashing with virtual nodes',
  });
  assert.equal(normalizeQuestionNotes(['not-an-object']), undefined);

  const withSchedule = normalizeVaultUserRecord({
    email: 'sched@example.com',
    scheduledSessions: [
      { id: 'bad', date: 'invalid-date', company: 'Google', role: 'SWE', type: 'Technical' },
      { id: 's-2', date: '2026-12-25T16:00:00', company: 'Meta', role: 'SWE', type: 'Technical' },
      { id: 's-1', date: '2026-12-24T09:00:00', company: 'Stripe', role: 'SWE', type: 'System Design' },
    ],
  });
  assert.deepEqual(
    withSchedule?.scheduledSessions?.map((s) => s.id),
    ['s-1', 's-2']
  );
});

test('buildPortableUserArchive constructs schemaVersion 1 export and isolates cloned session arrays', () => {
  const user: User = {
    id: 'usr-export-1',
    email: 'privacy@example.com',
    fullName: 'Ada Lovelace',
    joinDate: '2026-11-01T00:00:00.000Z',
    totalInterviews: 1,
    averageScore: 91,
    scoreHistory: [91],
    timeSpentSeconds: 900,
    companiesInterviewed: ['Anthropic'],
    pastSessions: [
      {
        id: 'sess-export-1',
        date: '2026-11-02T12:00:00.000Z',
        company: 'Anthropic',
        role: 'Systems Engineer',
        score: 91,
        crackProbability: 'Highly Likely',
      },
    ],
    scheduledSessions: [],
    resumeProfile: {
      id: 'res-1',
      fileName: 'ada_cv.pdf',
      uploadedAt: '2026-11-01T01:00:00.000Z',
      candidateName: 'Ada Lovelace',
      headline: 'Distributed Systems Engineer',
      yearsExperience: 6,
      skills: ['Rust', 'TypeScript'],
      projects: [],
      experience: [],
      tailoredAngles: ['Consensus'],
      rawSummary: 'Built fault-tolerant storage systems.',
    },
    authProvider: 'email',
  };

  const archive = buildPortableUserArchive(user, '2026-12-14T20:00:00.000Z');
  assert.equal(archive.schemaVersion, 1);
  assert.equal(archive.application, 'InterviewCoach');
  assert.equal(archive.exportedAt, '2026-12-14T20:00:00.000Z');
  assert.equal(archive.profile.email, 'privacy@example.com');
  assert.equal(archive.pastSessions.length, 1);
  assert.equal(archive.resumeProfile?.fileName, 'ada_cv.pdf');

  // Mutating exported archive must not mutate original User state
  archive.pastSessions.push({
    id: 'mutated',
    date: '2026-12-14T00:00:00.000Z',
    company: 'MutatedCo',
    role: 'Eng',
    score: 10,
    crackProbability: 'Low',
  });
  assert.equal(user.pastSessions?.length, 1);
});

test('exportVaultUserData exports decrypted archive for active user while excluding vault hashes and ciphertext metadata', async () => {
  const { storage } = createMemoryStorage();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = storage;

  try {
    await wipeAllVaultData();

    const user: User = {
      id: 'usr-vault-export',
      email: 'VaultExport@Example.com',
      fullName: 'Grace Hopper',
      joinDate: '2026-12-10T00:00:00.000Z',
      totalInterviews: 1,
      averageScore: 95,
      scoreHistory: [95],
      companiesInterviewed: ['Stripe'],
      pastSessions: [
        {
          id: 'sess-vault-1',
          date: '2026-12-12T10:00:00.000Z',
          company: 'Stripe',
          role: 'Staff Engineer',
          score: 95,
          crackProbability: 'Highly Likely',
        },
      ],
      authProvider: 'email',
    };

    const reg = await registerVaultUser(user, 'VeryStrongPassphrase!99');
    assert.equal(reg.ok, true);
    await saveVaultSession(user.email);

    await updateVaultUser({
      ...user,
      email: 'vaultexport@example.com',
      bookmarkedQuestionIds: ['q-101', 'q-204'],
      questionNotes: {
        'q-101': 'Partition key sharding + token bucket rate limit',
      },
      scheduledSessions: [
        {
          id: 'sched-1',
          date: '2026-12-20',
          company: 'Google',
          role: 'Staff SWE',
          type: 'System Design',
        },
      ],
    });

    const loaded = await getVaultUser(user.email);
    assert.ok(loaded);
    assert.deepEqual(loaded.bookmarkedQuestionIds, ['q-101', 'q-204']);
    assert.deepEqual(loaded.questionNotes, {
      'q-101': 'Partition key sharding + token bucket rate limit',
    });

    const exportedBySession = await exportVaultUserData();
    assert.ok(exportedBySession);
    assert.equal(exportedBySession.profile.email, 'vaultexport@example.com');
    assert.deepEqual(exportedBySession.bookmarkedQuestionIds, ['q-101', 'q-204']);
    assert.deepEqual(exportedBySession.questionNotes, {
      'q-101': 'Partition key sharding + token bucket rate limit',
    });
    assert.equal(exportedBySession.pastSessions.length, 1);
    assert.equal(exportedBySession.scheduledSessions.length, 1);

    const serialized = JSON.stringify(exportedBySession);
    assert.equal(serialized.includes('passwordHash'), false);
    assert.equal(serialized.includes('PBKDF2'), false);
    assert.equal(serialized.includes('AES-256-GCM'), false);
    assert.equal(serialized.includes('VeryStrongPassphrase'), false);

    assert.equal(await exportVaultUserData('nonexistent@example.com'), null);

    // Import exported archive into a separate freshly registered account without overwriting account identity
    const restoreUser: User = {
      id: 'usr-restore-target',
      email: 'restored@example.com',
      fullName: 'Restored Candidate',
      joinDate: '2026-12-15T00:00:00.000Z',
      totalInterviews: 0,
      averageScore: 0,
      scoreHistory: [],
      companiesInterviewed: [],
      pastSessions: [
        {
          id: 'sess-vault-1',
          date: '2026-12-12T10:00:00.000Z',
          company: 'Stripe',
          role: 'Staff Engineer',
          score: 70,
          crackProbability: 'Possible',
          isFallback: true,
        },
      ],
      authProvider: 'email',
    };
    const restoreReg = await registerVaultUser(restoreUser, 'AnotherStrongPass!88');
    assert.equal(restoreReg.ok, true);

    const restored = await importVaultUserData(
      'restored@example.com',
      exportedBySession
    );
    assert.equal(restored.ok, true);
    if (restored.ok) {
      assert.equal(restored.user.email, 'restored@example.com');
      assert.equal(restored.user.id, 'usr-restore-target');
      assert.equal(restored.importedSessions, 1); // upgraded fallback -> live
      assert.equal(restored.user.averageScore, 95);
      assert.equal(restored.importedScheduled, 1);
      assert.equal(restored.importedBookmarks, 2);
      assert.equal(restored.importedNotes, 1);
    }
  } finally {
    await wipeAllVaultData();
    if (prevStorage) {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    } else {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    }
  }
});

test('mergePortableArchiveIntoUser rejects prototype pollution and invalid backup schemas', () => {
  const baseUser: User = {
    id: 'usr-safe',
    email: 'safe@example.com',
    fullName: 'Safe Candidate',
    joinDate: '2026-12-01T00:00:00.000Z',
    totalInterviews: 0,
    averageScore: 0,
    pastSessions: [],
  };

  const polluted = JSON.parse(
    '{"schemaVersion":1,"application":"InterviewCoach","profile":{"email":"x"},"__proto__":{"polluted":true}}'
  ) as unknown;
  const resPolluted = mergePortableArchiveIntoUser(baseUser, polluted);
  assert.equal(resPolluted.ok, false);

  const wrongApp = mergePortableArchiveIntoUser(baseUser, {
    schemaVersion: 2,
    application: 'OtherApp',
    profile: {},
  });
  assert.equal(wrongApp.ok, false);
});

