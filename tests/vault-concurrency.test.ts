import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticateVaultUser,
  deleteVaultUser,
  getSecurityAuditSnapshot,
  getVaultSession,
  getVaultUser,
  getVaultUsers,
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

function makeUser(email: string, fullName: string): User {
  return {
    id: `usr-${email.split('@')[0]}`,
    email,
    fullName,
    joinDate: '2026-12-13T00:00:00.000Z',
    totalInterviews: 0,
    averageScore: 0,
    authProvider: 'email',
  };
}

test('CryptoVault serializes concurrent registrations and updates without losing index entries', async () => {
  const { storage } = createMemoryStorage();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = storage;

  try {
    await wipeAllVaultData();

    const emails = [
      'alice@concurrent.test',
      'bob@concurrent.test',
      'carol@concurrent.test',
      'dave@concurrent.test',
    ];

    const regResults = await Promise.all(
      emails.map((email, idx) =>
        registerVaultUser(makeUser(email, `Candidate ${idx}`), `StrongPass!${idx}9`)
      )
    );
    assert.ok(regResults.every((r) => r.ok));

    // Fire concurrent profile mutations across all accounts simultaneously
    await Promise.all(
      emails.map((email, idx) =>
        updateVaultUser({
          ...makeUser(email, `Updated Candidate ${idx}`),
          totalInterviews: idx + 1,
          averageScore: 70 + idx * 5,
        })
      )
    );

    const allUsers = await getVaultUsers();
    assert.equal(Object.keys(allUsers).length, emails.length);
    for (let idx = 0; idx < emails.length; idx++) {
      const rec = allUsers[emails[idx]];
      assert.ok(rec, `Missing persisted vault index record for ${emails[idx]}`);
      assert.equal(rec.user.fullName, `Updated Candidate ${idx}`);
      assert.equal(rec.user.totalInterviews, idx + 1);
      assert.equal(rec.user.averageScore, 70 + idx * 5);
    }

    await wipeAllVaultData();
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

test('deleteVaultUser removes only target account ciphertext, index entry, and active session while preserving other accounts', async () => {
  const { store, storage } = createMemoryStorage();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = storage;

  try {
    await wipeAllVaultData();

    await registerVaultUser(makeUser('alice@delete.test', 'Alice Delete'), 'AlicePass!123');
    await registerVaultUser(makeUser('bob@delete.test', 'Bob Keep'), 'BobPass!1234');
    await saveVaultSession('alice@delete.test');

    const acctKeysBefore = Array.from(store.keys()).filter((k) =>
      k.startsWith('ic_vault_acct_')
    );
    assert.equal(acctKeysBefore.length, 2);
    assert.ok(await getVaultSession());

    const deleted = await deleteVaultUser('alice@delete.test');
    assert.equal(deleted, true);
    assert.equal(await deleteVaultUser('nonexistent@delete.test'), false);

    // Alice's profile, isolated ciphertext, and active session must all be gone
    assert.equal(await getVaultUser('alice@delete.test'), null);
    assert.equal(await getVaultSession(), null);
    const acctKeysAfter = Array.from(store.keys()).filter((k) =>
      k.startsWith('ic_vault_acct_')
    );
    assert.equal(acctKeysAfter.length, 1);

    // Bob's isolated profile and password authentication remain completely intact
    const bobAuth = await authenticateVaultUser('bob@delete.test', 'BobPass!1234');
    assert.equal(bobAuth.ok, true);
    assert.equal(bobAuth.user?.fullName, 'Bob Keep');

    const snapshot = await getSecurityAuditSnapshot();
    assert.equal(snapshot.encryptedRecordsCount, 1);
    assert.equal(snapshot.isolatedAccountCount, 1);
    assert.equal(snapshot.plaintextLeaksDetected, 0);

    await wipeAllVaultData();
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});
