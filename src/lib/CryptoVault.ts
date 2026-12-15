import { User } from '../types';

export interface VaultEnvelope {
  v: 1 | 2;
  alg: 'AES-256-GCM';
  iv: string;
  ct: string;
  aad?: string;
  updatedAt: string;
}

export interface PasswordHashRecord {
  alg: 'PBKDF2-SHA-256';
  iterations: number;
  salt: string;
  hash: string;
}

export interface VaultUserRecord {
  passwordHash?: PasswordHashRecord;
  user: User;
}

interface VaultIndexEntry {
  passwordHash?: PasswordHashRecord;
  authProvider?: User['authProvider'];
  email: string;
  /** Legacy v1 inline payload, automatically migrated to isolated per-account storage. */
  user?: User;
  /** Legacy v1 plaintext field, immediately converted to PBKDF2 hash and stripped. */
  password?: string;
}

type VaultIndexMap = Record<string, VaultIndexEntry>;
export type VaultUsersMap = Record<string, VaultUserRecord>;

export interface VaultSession {
  email: string;
  timestamp: number;
  lastActivityAt?: number;
}

export interface SecurityAuditSnapshot {
  webCryptoAvailable: boolean;
  cipherAlgorithm: string;
  keyIsolatedInIndexedDB: boolean;
  accountIsolationActive: boolean;
  isolatedAccountCount: number;
  ephemeralKeyFallbackActive: boolean;
  ephemeralKeyWarning: string | null;
  isSecureContext: boolean;
  protocol: string;
  plaintextLeaksDetected: number;
  encryptedRecordsCount: number;
  passwordKdf: string;
  inactivityTimeoutMinutes: number;
  ciphertextPreview: string;
  lastCheckedAt: string;
}

export interface PortableUserArchive {
  schemaVersion: 1;
  exportedAt: string;
  application: 'InterviewCoach';
  profile: {
    id: string;
    email: string;
    fullName: string;
    joinDate: string;
    authProvider?: User['authProvider'];
    totalInterviews: number;
    averageScore: number;
    scoreHistory: number[];
    timeSpentSeconds: number;
    companiesInterviewed: string[];
    loginStreak?: number;
    dailyGoal?: number;
    themePreference?: User['themePreference'];
    colorMode?: User['colorMode'];
  };
  resumeProfile: User['resumeProfile'];
  bookmarkedQuestionIds: string[];
  questionNotes: Record<string, string>;
  pastSessions: NonNullable<User['pastSessions']>;
  scheduledSessions: NonNullable<User['scheduledSessions']>;
  cachedInsights?: User['cachedInsights'];
}

export const INACTIVITY_LOCK_TIMEOUT_MS = 15 * 60 * 1000;

const VAULT_USERS_KEY = 'ic_vault_users';
const VAULT_SESSION_KEY = 'ic_vault_session';
const VAULT_ACCOUNT_PREFIX = 'ic_vault_acct_';
const LEGACY_USERS_KEY = 'usersDB';
const LEGACY_AUTH_KEY = 'authData';

const INDEX_AAD = 'ic-vault:index:v2';
const SESSION_AAD = 'ic-vault:session:v2';

const IDB_NAME = 'InterviewCopilotVaultDB';
const IDB_STORE = 'crypto_keys';
const IDB_KEY_ID = 'master_aes_gcm_key';
const PBKDF2_ITERATIONS = 120000;

let inMemoryFallbackKey: CryptoKey | null = null;
const inMemoryAccountKeys = new Map<string, CryptoKey>();
let keyStoredInIdb = false;
let ephemeralFallbackReason: string | null = null;
let lastSessionExpiredByInactivity = false;
let vaultLockChain: Promise<void> = Promise.resolve();

function withVaultLock<T>(task: () => Promise<T>): Promise<T> {
  const run = vaultLockChain.then(task, task);
  vaultLockChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function assertWebCrypto(): Crypto {
  if (
    typeof crypto === 'undefined' ||
    typeof crypto.subtle === 'undefined' ||
    typeof crypto.getRandomValues !== 'function'
  ) {
    throw new Error(
      'WebCrypto AES-256-GCM requires a secure browser context (HTTPS or localhost).'
    );
  }
  return crypto;
}

function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn(`[CryptoVault] localStorage write failed for "${key}":`, err);
    return false;
  }
}

export function generateSecureId(prefix = ''): string {
  const c = assertWebCrypto();
  let core: string;
  if (typeof c.randomUUID === 'function') {
    core = c.randomUUID().replace(/-/g, '').slice(0, 12);
  } else {
    const arr = new Uint8Array(6);
    c.getRandomValues(arr);
    core = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return prefix ? `${prefix}-${core}` : core;
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.byteLength));
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function computeAccountKeyId(email: string): Promise<string> {
  const c = assertWebCrypto();
  const digest = await c.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(normalizeEmail(email))
  );
  const hex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return hex.slice(0, 32);
}

async function getAccountStorageKey(email: string): Promise<{
  storageKey: string;
  idbKeyId: string;
  aad: string;
}> {
  const hashId = await computeAccountKeyId(email);
  return {
    storageKey: `${VAULT_ACCOUNT_PREFIX}${hashId}`,
    idbKeyId: `acct_key_${hashId}`,
    aad: `ic-vault:acct:v2:${hashId}`,
  };
}

function openKeyDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function readKeyFromIDB(keyId = IDB_KEY_ID): Promise<CryptoKey | null> {
  try {
    const db = await openKeyDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(keyId);
      getReq.onsuccess = () => {
        db.close();
        resolve((getReq.result as CryptoKey) || null);
      };
      getReq.onerror = () => {
        db.close();
        reject(getReq.error);
      };
    });
  } catch {
    return null;
  }
}

async function writeKeyToIDB(
  key: CryptoKey,
  keyId = IDB_KEY_ID
): Promise<boolean> {
  try {
    const db = await openKeyDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const putReq = store.put(key, keyId);
      putReq.onsuccess = () => {
        db.close();
        resolve(true);
      };
      putReq.onerror = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    return false;
  }
}

async function deleteKeyFromIDB(keyId: string): Promise<void> {
  try {
    const db = await openKeyDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const delReq = store.delete(keyId);
      delReq.onsuccess = () => {
        db.close();
        resolve();
      };
      delReq.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore IDB delete failures
  }
}

async function generateMasterKey(): Promise<CryptoKey> {
  const c = assertWebCrypto();
  return c.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // Non-extractable: JavaScript cannot export raw key bytes
    ['encrypt', 'decrypt']
  );
}

function recordEphemeralFallback(reason: string): void {
  keyStoredInIdb = false;
  if (!ephemeralFallbackReason) {
    ephemeralFallbackReason = reason;
    console.warn(`[CryptoVault] ${reason}`);
  }
}

export function getVaultStorageWarning(): string | null {
  return ephemeralFallbackReason;
}

async function getOrCreateMasterKey(): Promise<CryptoKey> {
  const existing = await readKeyFromIDB(IDB_KEY_ID);
  if (existing) {
    keyStoredInIdb = true;
    ephemeralFallbackReason = null;
    return existing;
  }
  if (inMemoryFallbackKey) {
    return inMemoryFallbackKey;
  }
  const fresh = await generateMasterKey();
  const saved = await writeKeyToIDB(fresh, IDB_KEY_ID);
  if (saved) {
    keyStoredInIdb = true;
    ephemeralFallbackReason = null;
  } else {
    inMemoryFallbackKey = fresh;
    recordEphemeralFallback(
      'IndexedDB key storage is unavailable or blocked. Vault keys are held in memory for this tab only and will not persist after reload.'
    );
  }
  return fresh;
}

async function getOrCreateAccountKey(idbKeyId: string): Promise<CryptoKey> {
  const existing = await readKeyFromIDB(idbKeyId);
  if (existing) {
    return existing;
  }
  const cached = inMemoryAccountKeys.get(idbKeyId);
  if (cached) {
    return cached;
  }
  const fresh = await generateMasterKey();
  const saved = await writeKeyToIDB(fresh, idbKeyId);
  if (!saved) {
    inMemoryAccountKeys.set(idbKeyId, fresh);
    recordEphemeralFallback(
      'IndexedDB key storage is unavailable or blocked. Account encryption keys are held in memory for this tab only and will not persist after reload.'
    );
  }
  return fresh;
}

async function encryptWithKey<T>(
  data: T,
  key: CryptoKey,
  aad?: string
): Promise<string> {
  const c = assertWebCrypto();
  const iv = c.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const params: AesGcmParams = { name: 'AES-GCM', iv };
  if (aad) {
    params.additionalData = new TextEncoder().encode(aad);
  }
  const cipherBuffer = await c.subtle.encrypt(params, key, encoded);
  const envelope: VaultEnvelope = {
    v: aad ? 2 : 1,
    alg: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    ...(aad ? { aad } : {}),
    updatedAt: new Date().toISOString(),
  };
  return JSON.stringify(envelope);
}

async function decryptWithKey<T>(
  rawEnvelope: string | null,
  fallback: T,
  key: CryptoKey,
  expectedAad?: string
): Promise<T> {
  if (!rawEnvelope) return fallback;
  try {
    const c = assertWebCrypto();
    const envelope = JSON.parse(rawEnvelope) as VaultEnvelope;
    if (
      !envelope ||
      envelope.alg !== 'AES-256-GCM' ||
      !envelope.iv ||
      !envelope.ct
    ) {
      return fallback;
    }

    if (expectedAad && envelope.v === 2 && envelope.aad !== expectedAad) {
      return fallback;
    }

    const iv = base64ToBytes(envelope.iv);
    const ct = base64ToBytes(envelope.ct);
    const params: AesGcmParams = { name: 'AES-GCM', iv };
    // Enforce AAD authentication for v2 envelopes; allow v1 migration envelopes without AAD
    if (envelope.v === 2 && expectedAad) {
      params.additionalData = new TextEncoder().encode(expectedAad);
    }

    const plainBuffer = await c.subtle.decrypt(params, key, ct);
    const jsonStr = new TextDecoder().decode(plainBuffer);
    return JSON.parse(jsonStr) as T;
  } catch {
    return fallback;
  }
}

export async function encryptPayload<T>(
  data: T,
  aad?: string
): Promise<string> {
  const key = await getOrCreateMasterKey();
  return encryptWithKey(data, key, aad);
}

export async function decryptPayload<T>(
  rawEnvelope: string | null,
  fallback: T,
  expectedAad?: string
): Promise<T> {
  if (!rawEnvelope) return fallback;
  const key = await getOrCreateMasterKey();
  return decryptWithKey(rawEnvelope, fallback, key, expectedAad);
}

export async function hashPassword(
  password: string
): Promise<PasswordHashRecord> {
  const c = assertWebCrypto();
  const salt = c.getRandomValues(new Uint8Array(16));
  const keyMaterial = await c.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await c.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    alg: 'PBKDF2-SHA-256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(new Uint8Array(derivedBits)),
  };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyPassword(
  password: string,
  record: { passwordHash?: PasswordHashRecord }
): Promise<boolean> {
  if (!record.passwordHash || record.passwordHash.alg !== 'PBKDF2-SHA-256') {
    return false;
  }
  const c = assertWebCrypto();
  const salt = base64ToBytes(record.passwordHash.salt);
  const keyMaterial = await c.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await c.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: record.passwordHash.iterations || PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const candidateHash = bytesToBase64(new Uint8Array(derivedBits));
  return constantTimeEqual(candidateHash, record.passwordHash.hash);
}

async function saveIsolatedAccountProfile(user: User): Promise<boolean> {
  const { storageKey, idbKeyId, aad } = await getAccountStorageKey(user.email);
  const key = await getOrCreateAccountKey(idbKeyId);
  const encrypted = await encryptWithKey(user, key, aad);
  if (safeSetItem(storageKey, encrypted)) {
    return true;
  }
  const compactedUser: User = {
    ...user,
    pastSessions: Array.isArray(user.pastSessions)
      ? user.pastSessions.slice(-12).map((s) => ({
          ...s,
          overallSummary:
            typeof s.overallSummary === 'string'
              ? s.overallSummary.slice(0, 240)
              : s.overallSummary,
        }))
      : user.pastSessions,
  };
  const compactedEncrypted = await encryptWithKey(compactedUser, key, aad);
  return safeSetItem(storageKey, compactedEncrypted);
}

const MAX_QUESTION_NOTES = 200;
const MAX_QUESTION_NOTE_CHARS = 1500;
const DISALLOWED_NOTE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function normalizeQuestionNotes(
  rawNotes: unknown
): Record<string, string> | undefined {
  if (!rawNotes || typeof rawNotes !== 'object' || Array.isArray(rawNotes)) {
    return undefined;
  }
  const cleanNotes: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(rawNotes)) {
    if (count >= MAX_QUESTION_NOTES) break;
    const key = rawKey.trim();
    if (
      !key ||
      key.length > 80 ||
      DISALLOWED_NOTE_KEYS.has(key) ||
      typeof rawVal !== 'string'
    ) {
      continue;
    }
    const trimmed = rawVal.trim();
    if (!trimmed) continue;
    cleanNotes[key] = rawVal.slice(0, MAX_QUESTION_NOTE_CHARS);
    count += 1;
  }
  return cleanNotes;
}

export function normalizeVaultUserRecord(raw: unknown): User | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const email =
    typeof rec.email === 'string' ? normalizeEmail(rec.email) : '';
  if (!email) return null;

  const scoreHistory = Array.isArray(rec.scoreHistory)
    ? rec.scoreHistory.filter(
        (n): n is number => typeof n === 'number' && Number.isFinite(n)
      )
    : [];
  const companiesInterviewed = Array.isArray(rec.companiesInterviewed)
    ? rec.companiesInterviewed.filter(
        (c): c is string => typeof c === 'string' && c.trim().length > 0
      )
    : [];
  const pastSessions = Array.isArray(rec.pastSessions)
    ? (rec.pastSessions as NonNullable<User['pastSessions']>)
    : [];
  const scheduledSessions = Array.isArray(rec.scheduledSessions)
    ? (rec.scheduledSessions as NonNullable<User['scheduledSessions']>)
    : [];
  const bookmarkedQuestionIds = Array.isArray(rec.bookmarkedQuestionIds)
    ? Array.from(
        new Set(
          rec.bookmarkedQuestionIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      )
    : undefined;
  const questionNotes = normalizeQuestionNotes(rec.questionNotes);

  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `user-${email}`,
    email,
    fullName:
      typeof rec.fullName === 'string' && rec.fullName.trim()
        ? rec.fullName
        : 'Candidate',
    joinDate:
      typeof rec.joinDate === 'string' && rec.joinDate
        ? rec.joinDate
        : new Date(0).toISOString(),
    totalInterviews:
      typeof rec.totalInterviews === 'number' &&
      Number.isFinite(rec.totalInterviews) &&
      rec.totalInterviews >= 0
        ? rec.totalInterviews
        : pastSessions.length,
    averageScore:
      typeof rec.averageScore === 'number' && Number.isFinite(rec.averageScore)
        ? rec.averageScore
        : 0,
    scoreHistory,
    timeSpentSeconds:
      typeof rec.timeSpentSeconds === 'number' &&
      Number.isFinite(rec.timeSpentSeconds) &&
      rec.timeSpentSeconds >= 0
        ? rec.timeSpentSeconds
        : 0,
    companiesInterviewed,
    pastSessions,
    scheduledSessions,
    ...(typeof rec.loginStreak === 'number' && Number.isFinite(rec.loginStreak)
      ? { loginStreak: rec.loginStreak }
      : {}),
    ...(typeof rec.dailyGoal === 'number' && Number.isFinite(rec.dailyGoal)
      ? { dailyGoal: rec.dailyGoal }
      : {}),
    ...(typeof rec.themePreference === 'string'
      ? { themePreference: rec.themePreference as User['themePreference'] }
      : {}),
    ...(rec.colorMode === 'dark' || rec.colorMode === 'light'
      ? { colorMode: rec.colorMode }
      : {}),
    resumeProfile:
      rec.resumeProfile && typeof rec.resumeProfile === 'object'
        ? (rec.resumeProfile as User['resumeProfile'])
        : null,
    ...(typeof rec.authProvider === 'string'
      ? { authProvider: rec.authProvider as User['authProvider'] }
      : {}),
    ...(bookmarkedQuestionIds !== undefined ? { bookmarkedQuestionIds } : {}),
    ...(questionNotes !== undefined ? { questionNotes } : {}),
    ...(rec.cachedInsights === null
      ? { cachedInsights: null }
      : rec.cachedInsights && typeof rec.cachedInsights === 'object'
        ? { cachedInsights: rec.cachedInsights as User['cachedInsights'] }
        : {}),
  };
}

async function loadIsolatedAccountProfile(email: string): Promise<User | null> {
  const { storageKey, idbKeyId, aad } = await getAccountStorageKey(email);
  const raw = localStorage.getItem(storageKey);
  if (!raw) return null;
  const key = await getOrCreateAccountKey(idbKeyId);
  const decrypted = await decryptWithKey<User | null>(raw, null, key, aad);
  return normalizeVaultUserRecord(decrypted);
}

async function readAndNormalizeVaultIndex(): Promise<VaultIndexMap> {
  const raw = localStorage.getItem(VAULT_USERS_KEY);
  if (!raw) return {};
  const parsed = await decryptPayload<VaultIndexMap>(raw, {}, INDEX_AAD);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }

  let dirty = false;
  const cleanIndex: VaultIndexMap = {};

  for (const [rawEmail, entry] of Object.entries(parsed)) {
    if (!entry || typeof entry !== 'object') continue;
    const normalized = normalizeEmail(entry.email || rawEmail);
    if (!normalized) continue;

    let passwordHash = entry.passwordHash;
    if (!passwordHash && typeof entry.password === 'string' && entry.password) {
      passwordHash = await hashPassword(entry.password);
      dirty = true;
    }
    if ('password' in entry) {
      dirty = true;
    }

    if (entry.user && typeof entry.user === 'object') {
      const migratedUser: User = { ...entry.user, email: normalized };
      const existingIsolated = await loadIsolatedAccountProfile(normalized);
      if (!existingIsolated) {
        await saveIsolatedAccountProfile(migratedUser);
      }
      dirty = true;
    }

    cleanIndex[normalized] = {
      email: normalized,
      passwordHash,
      authProvider: entry.authProvider || entry.user?.authProvider,
    };
  }

  if (dirty) {
    safeSetItem(
      VAULT_USERS_KEY,
      await encryptPayload(cleanIndex, INDEX_AAD)
    );
  }
  return cleanIndex;
}

async function saveVaultIndex(index: VaultIndexMap): Promise<void> {
  safeSetItem(VAULT_USERS_KEY, await encryptPayload(index, INDEX_AAD));
}

async function migrateLegacyStorageIfPresent(): Promise<void> {
  try {
    const legacyUsersRaw = localStorage.getItem(LEGACY_USERS_KEY);
    if (legacyUsersRaw) {
      const parsedLegacy: unknown = JSON.parse(legacyUsersRaw);
      if (
        parsedLegacy &&
        typeof parsedLegacy === 'object' &&
        !Array.isArray(parsedLegacy)
      ) {
        const legacyUsers = parsedLegacy as Record<string, any>;
        const index = await readAndNormalizeVaultIndex();
        for (const [rawEmail, rec] of Object.entries(legacyUsers)) {
          if (!rec || typeof rec !== 'object' || !rec.user) continue;
          const normalized = normalizeEmail(rawEmail);
          if (!normalized) continue;
          const passwordHash =
            rec.passwordHash ||
            (typeof rec.password === 'string' && rec.password
              ? await hashPassword(rec.password)
              : undefined);
          const cleanUser: User = { ...rec.user, email: normalized };
          await saveIsolatedAccountProfile(cleanUser);
          index[normalized] = {
            email: normalized,
            passwordHash,
            authProvider: cleanUser.authProvider,
          };
        }
        await saveVaultIndex(index);
      }
      localStorage.removeItem(LEGACY_USERS_KEY);
    }

    const legacyAuthRaw = localStorage.getItem(LEGACY_AUTH_KEY);
    if (legacyAuthRaw) {
      const legacyAuth = JSON.parse(legacyAuthRaw) as VaultSession;
      if (legacyAuth && typeof legacyAuth === 'object' && legacyAuth.email) {
        safeSetItem(
          VAULT_SESSION_KEY,
          await encryptPayload(legacyAuth, SESSION_AAD)
        );
      }
      localStorage.removeItem(LEGACY_AUTH_KEY);
    }
  } catch {
    localStorage.removeItem(LEGACY_USERS_KEY);
    localStorage.removeItem(LEGACY_AUTH_KEY);
  }
}

async function initializeVaultUnlocked(): Promise<void> {
  await getOrCreateMasterKey();
  await migrateLegacyStorageIfPresent();
  await readAndNormalizeVaultIndex();
}

export async function initializeVault(): Promise<void> {
  return withVaultLock(() => initializeVaultUnlocked());
}

async function getVaultUsersUnlocked(): Promise<VaultUsersMap> {
  await initializeVaultUnlocked();
  const index = await readAndNormalizeVaultIndex();
  const out: VaultUsersMap = {};
  for (const [email, entry] of Object.entries(index)) {
    const profile = await loadIsolatedAccountProfile(email);
    if (profile) {
      out[email] = {
        passwordHash: entry.passwordHash,
        user: profile,
      };
    }
  }
  return out;
}

export async function getVaultUsers(): Promise<VaultUsersMap> {
  return withVaultLock(() => getVaultUsersUnlocked());
}

export async function saveVaultUsers(users: VaultUsersMap): Promise<void> {
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const index: VaultIndexMap = {};
    for (const [rawEmail, rec] of Object.entries(users)) {
      if (!rec || !rec.user) continue;
      const email = normalizeEmail(rec.user.email || rawEmail);
      const cleanUser: User = { ...rec.user, email };
      await saveIsolatedAccountProfile(cleanUser);
      index[email] = {
        email,
        passwordHash: rec.passwordHash,
        authProvider: cleanUser.authProvider,
      };
    }
    await saveVaultIndex(index);
  });
}

export async function getVaultUser(email: string): Promise<User | null> {
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const isolated = await loadIsolatedAccountProfile(normalized);
    if (isolated) return isolated;

    const index = await readAndNormalizeVaultIndex();
    if (index[normalized]) {
      return loadIsolatedAccountProfile(normalized);
    }
    return null;
  });
}

export async function updateVaultUser(user: User): Promise<void> {
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const normalized = normalizeEmail(user.email);
    if (!normalized) return;
    const cleanUser: User = { ...user, email: normalized };
    await saveIsolatedAccountProfile(cleanUser);

    const index = await readAndNormalizeVaultIndex();
    const existing = index[normalized];
    index[normalized] = {
      email: normalized,
      passwordHash: existing?.passwordHash,
      authProvider: cleanUser.authProvider || existing?.authProvider,
    };
    await saveVaultIndex(index);
  });
}

export async function registerVaultUser(
  user: User,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  const normalizedEmail = normalizeEmail(user.email);
  if (!normalizedEmail) {
    return { ok: false, error: 'Please provide a valid email address.' };
  }
  if (!password || password.length < 6) {
    return {
      ok: false,
      error: 'Password must be at least 6 characters long.',
    };
  }

  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const index = await readAndNormalizeVaultIndex();
    if (index[normalizedEmail]) {
      return { ok: false, error: 'Account already exists. Sign in instead.' };
    }

    const cleanUser: User = {
      ...user,
      email: normalizedEmail,
      authProvider: 'email',
    };
    const passwordHash = await hashPassword(password);
    await saveIsolatedAccountProfile(cleanUser);
    index[normalizedEmail] = {
      email: normalizedEmail,
      passwordHash,
      authProvider: 'email',
    };
    await saveVaultIndex(index);
    return { ok: true };
  });
}

export async function authenticateVaultUser(
  email: string,
  password: string
): Promise<{ ok: boolean; user?: User; error?: string }> {
  const normalizedEmail = normalizeEmail(email);
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const index = await readAndNormalizeVaultIndex();
    const entry = index[normalizedEmail];
    if (!entry) {
      return {
        ok: false,
        error: 'Account not found. Switch to Create Account or use Instant Local Demo.',
      };
    }
    if (entry.authProvider && entry.authProvider !== 'email') {
      return {
        ok: false,
        error: `This local profile uses "${entry.authProvider}" quick-start access. Use that option instead.`,
      };
    }
    const valid = await verifyPassword(password, entry);
    if (!valid) {
      return {
        ok: false,
        error: 'Incorrect password. Try again or create a separate demo profile.',
      };
    }
    const userProfile = await loadIsolatedAccountProfile(normalizedEmail);
    if (!userProfile) {
      return {
        ok: false,
        error:
          'Encrypted account profile could not be decrypted with the current vault key.',
      };
    }
    return { ok: true, user: userProfile };
  });
}

export async function ensureFederatedOrDemoUser(
  user: User,
  secretToken?: string
): Promise<{ ok: boolean; user?: User; error?: string }> {
  const normalizedEmail = normalizeEmail(user.email);
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const index = await readAndNormalizeVaultIndex();
    const existing = index[normalizedEmail];
    if (existing) {
      const existingProvider = existing.authProvider;
      if (
        existingProvider === 'email' ||
        existingProvider !== user.authProvider
      ) {
        return {
          ok: false,
          error:
            'This email belongs to a password-protected account. Please sign in with your password.',
        };
      }
      const profile = await loadIsolatedAccountProfile(normalizedEmail);
      if (profile) {
        return { ok: true, user: profile };
      }
    }

    const cleanUser: User = { ...user, email: normalizedEmail };
    const runtimeSecret =
      secretToken && secretToken.trim()
        ? secretToken
        : `${generateSecureId('fed')}${generateSecureId()}`;
    const passwordHash = await hashPassword(runtimeSecret);
    await saveIsolatedAccountProfile(cleanUser);
    index[normalizedEmail] = {
      email: normalizedEmail,
      passwordHash,
      authProvider: cleanUser.authProvider,
    };
    await saveVaultIndex(index);
    return { ok: true, user: cleanUser };
  });
}

export async function deleteVaultUser(email: string): Promise<boolean> {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return false;
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    const index = await readAndNormalizeVaultIndex();
    const existed = Boolean(index[normalizedEmail]);

    const { storageKey, idbKeyId } = await getAccountStorageKey(normalizedEmail);
    localStorage.removeItem(storageKey);
    inMemoryAccountKeys.delete(idbKeyId);
    await deleteKeyFromIDB(idbKeyId);

    if (existed) {
      delete index[normalizedEmail];
      await saveVaultIndex(index);
    }

    const activeSession = await getVaultSessionUnlocked();
    if (activeSession && normalizeEmail(activeSession.email) === normalizedEmail) {
      clearVaultSession();
    }
    return existed;
  });
}

export function isVaultSessionInactive(
  session: VaultSession,
  now = Date.now()
): boolean {
  const lastActive = session.lastActivityAt ?? session.timestamp;
  return now - lastActive >= INACTIVITY_LOCK_TIMEOUT_MS;
}

export function consumeInactivityLockFlag(): boolean {
  const flag = lastSessionExpiredByInactivity;
  lastSessionExpiredByInactivity = false;
  return flag;
}

export async function saveVaultSession(email: string): Promise<void> {
  return withVaultLock(async () => {
    const now = Date.now();
    lastSessionExpiredByInactivity = false;
    const session: VaultSession = {
      email: normalizeEmail(email),
      timestamp: now,
      lastActivityAt: now,
    };
    safeSetItem(VAULT_SESSION_KEY, await encryptPayload(session, SESSION_AAD));
  });
}

export async function touchVaultSessionActivity(): Promise<void> {
  return withVaultLock(async () => {
    const raw = localStorage.getItem(VAULT_SESSION_KEY);
    if (!raw) return;
    const session = await decryptPayload<VaultSession | null>(
      raw,
      null,
      SESSION_AAD
    );
    if (!session) return;
    if (isVaultSessionInactive(session)) {
      clearVaultSession();
      lastSessionExpiredByInactivity = true;
      return;
    }
    const updated: VaultSession = {
      ...session,
      lastActivityAt: Date.now(),
    };
    safeSetItem(VAULT_SESSION_KEY, await encryptPayload(updated, SESSION_AAD));
  });
}

async function getVaultSessionUnlocked(): Promise<VaultSession | null> {
  await initializeVaultUnlocked();
  const raw = localStorage.getItem(VAULT_SESSION_KEY);
  const session = await decryptPayload<VaultSession | null>(
    raw,
    null,
    SESSION_AAD
  );
  if (!session) return null;
  if (isVaultSessionInactive(session)) {
    clearVaultSession();
    lastSessionExpiredByInactivity = true;
    return null;
  }
  return session;
}

export async function getVaultSession(): Promise<VaultSession | null> {
  return withVaultLock(() => getVaultSessionUnlocked());
}

export function clearVaultSession(): void {
  localStorage.removeItem(VAULT_SESSION_KEY);
  localStorage.removeItem(LEGACY_AUTH_KEY);
}

export async function rotateVaultKey(): Promise<void> {
  return withVaultLock(async () => {
    const users = await getVaultUsersUnlocked();
    const session = await getVaultSessionUnlocked();
    const index = await readAndNormalizeVaultIndex();

    const freshMasterKey = await generateMasterKey();
    const masterSaved = await writeKeyToIDB(freshMasterKey, IDB_KEY_ID);
    if (masterSaved) {
      keyStoredInIdb = true;
      ephemeralFallbackReason = null;
      inMemoryFallbackKey = null;
    } else {
      inMemoryFallbackKey = freshMasterKey;
      recordEphemeralFallback(
        'IndexedDB key storage is unavailable or blocked. Rotated vault keys are held in memory for this tab only.'
      );
    }

    for (const [email, rec] of Object.entries(users)) {
      const { storageKey, idbKeyId, aad } = await getAccountStorageKey(email);
      const freshAccountKey = await generateMasterKey();
      const saved = await writeKeyToIDB(freshAccountKey, idbKeyId);
      if (!saved) {
        inMemoryAccountKeys.set(idbKeyId, freshAccountKey);
      } else {
        inMemoryAccountKeys.delete(idbKeyId);
      }
      const encryptedProfile = await encryptWithKey(rec.user, freshAccountKey, aad);
      safeSetItem(storageKey, encryptedProfile);
    }

    await saveVaultIndex(index);
    if (session) {
      const encryptedSession = await encryptPayload(session, SESSION_AAD);
      safeSetItem(VAULT_SESSION_KEY, encryptedSession);
    }
  });
}

export async function wipeAllVaultData(): Promise<void> {
  return withVaultLock(async () => {
    const keysToRemove: string[] = [
      VAULT_USERS_KEY,
      VAULT_SESSION_KEY,
      LEGACY_USERS_KEY,
      LEGACY_AUTH_KEY,
    ];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(VAULT_ACCOUNT_PREFIX)) {
          keysToRemove.push(k);
        }
      }
    } catch {
      // ignore enumeration error
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }

    inMemoryFallbackKey = null;
    inMemoryAccountKeys.clear();
    keyStoredInIdb = false;
    ephemeralFallbackReason = null;

    try {
      if (typeof indexedDB !== 'undefined') {
        await new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(IDB_NAME);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        });
      }
    } catch {
      // ignore cleanup error
    }
  });
}

export async function getSecurityAuditSnapshot(): Promise<SecurityAuditSnapshot> {
  return withVaultLock(async () => {
    await initializeVaultUnlocked();

    let plaintextLeaks = 0;
    if (localStorage.getItem(LEGACY_USERS_KEY)) plaintextLeaks++;
    if (localStorage.getItem(LEGACY_AUTH_KEY)) plaintextLeaks++;

    const rawUsers = localStorage.getItem(VAULT_USERS_KEY);
    let ciphertextPreview = 'No encrypted records stored yet (vault ready)';
    let encryptedCount = 0;
    let isolatedCount = 0;

    if (rawUsers) {
      try {
        const parsed = JSON.parse(rawUsers) as VaultEnvelope;
        if (parsed.alg === 'AES-256-GCM' && parsed.ct) {
          ciphertextPreview = `alg=${parsed.alg} v=${parsed.v || 1} iv=${parsed.iv} ct=${parsed.ct.slice(0, 64)}...`;
        } else {
          plaintextLeaks++;
        }
      } catch {
        plaintextLeaks++;
      }
      const index = await readAndNormalizeVaultIndex();
      encryptedCount = Object.keys(index).length;

      for (const email of Object.keys(index)) {
        const { storageKey } = await getAccountStorageKey(email);
        const rawAcct = localStorage.getItem(storageKey);
        if (!rawAcct) continue;
        try {
          const parsedAcct = JSON.parse(rawAcct) as VaultEnvelope;
          if (parsedAcct.alg === 'AES-256-GCM' && parsedAcct.ct) {
            isolatedCount++;
          } else {
            plaintextLeaks++;
          }
        } catch {
          plaintextLeaks++;
        }
      }
    }

    const hasWindow = typeof window !== 'undefined';

    return {
      webCryptoAvailable:
        typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined',
      cipherAlgorithm: 'AES-256-GCM (96-bit random IV + AAD)',
      keyIsolatedInIndexedDB: keyStoredInIdb,
      accountIsolationActive: true,
      isolatedAccountCount: isolatedCount,
      ephemeralKeyFallbackActive: Boolean(ephemeralFallbackReason),
      ephemeralKeyWarning: ephemeralFallbackReason,
      isSecureContext: hasWindow ? Boolean(window.isSecureContext) : false,
      protocol: hasWindow
        ? window.location.protocol.replace(':', '').toUpperCase()
        : 'NODE',
      plaintextLeaksDetected: plaintextLeaks,
      encryptedRecordsCount: encryptedCount,
      passwordKdf: `PBKDF2-HMAC-SHA-256 (${PBKDF2_ITERATIONS.toLocaleString()} iterations)`,
      inactivityTimeoutMinutes: INACTIVITY_LOCK_TIMEOUT_MS / 60000,
      ciphertextPreview,
      lastCheckedAt: new Date().toISOString(),
    };
  });
}

export function buildPortableUserArchive(
  rawUser: User,
  exportedAt = new Date().toISOString()
): PortableUserArchive {
  const user = normalizeVaultUserRecord(rawUser) ?? rawUser;
  const pastSessions = structuredClone(user.pastSessions ?? []);
  const scheduledSessions = structuredClone(user.scheduledSessions ?? []);
  const resumeProfile = user.resumeProfile
    ? structuredClone(user.resumeProfile)
    : null;
  const cachedInsights = user.cachedInsights
    ? structuredClone(user.cachedInsights)
    : undefined;

  return {
    schemaVersion: 1,
    exportedAt,
    application: 'InterviewCoach',
    profile: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      joinDate: user.joinDate,
      ...(user.authProvider ? { authProvider: user.authProvider } : {}),
      totalInterviews: user.totalInterviews,
      averageScore: user.averageScore,
      scoreHistory: [...(user.scoreHistory ?? [])],
      timeSpentSeconds: user.timeSpentSeconds ?? 0,
      companiesInterviewed: [...(user.companiesInterviewed ?? [])],
      ...(user.loginStreak !== undefined
        ? { loginStreak: user.loginStreak }
        : {}),
      ...(user.dailyGoal !== undefined ? { dailyGoal: user.dailyGoal } : {}),
      ...(user.themePreference
        ? { themePreference: user.themePreference }
        : {}),
      ...(user.colorMode ? { colorMode: user.colorMode } : {}),
    },
    resumeProfile,
    bookmarkedQuestionIds: [...(user.bookmarkedQuestionIds ?? [])],
    questionNotes: { ...(normalizeQuestionNotes(user.questionNotes) ?? {}) },
    pastSessions,
    scheduledSessions,
    ...(cachedInsights ? { cachedInsights } : {}),
  };
}

export async function exportVaultUserData(
  email?: string
): Promise<PortableUserArchive | null> {
  return withVaultLock(async () => {
    await initializeVaultUnlocked();
    let targetEmail = email ? normalizeEmail(email) : '';
    if (!targetEmail) {
      const session = await getVaultSessionUnlocked();
      targetEmail = session ? normalizeEmail(session.email) : '';
    }
    if (!targetEmail) return null;

    const user = await loadIsolatedAccountProfile(targetEmail);
    if (!user) return null;
    return buildPortableUserArchive(user);
  });
}
