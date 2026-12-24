import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BACKUP_FILE_BYTES,
  evaluateSecurityPosture,
  formatBackupImportSummary,
  validateBackupFileSize,
} from '../src/lib/securityStatus';

test('evaluateSecurityPosture enforces client key isolation, plaintext checks, CSP, and HSTS on TLS', () => {
  const healthyHttps = evaluateSecurityPosture({
    clientAudit: {
      webCryptoAvailable: true,
      keyIsolatedInIndexedDB: true,
      ephemeralKeyFallbackActive: false,
      plaintextLeaksDetected: 0,
    },
    serverAudit: {
      cspEnabled: true,
      tlsEncrypted: true,
      hstsEnabled: true,
      zeroRetentionResumeProcessing: true,
    },
  });
  assert.deepEqual(healthyHttps, {
    transportSecureOrLocal: true,
    allChecksHealthy: true,
  });

  // Local HTTP without HSTS is allowed when CSP is active
  const healthyLocal = evaluateSecurityPosture({
    clientAudit: {
      webCryptoAvailable: true,
      keyIsolatedInIndexedDB: true,
      plaintextLeaksDetected: 0,
    },
    serverAudit: {
      cspEnabled: true,
      tlsEncrypted: false,
      hstsEnabled: false,
      zeroRetentionResumeProcessing: true,
    },
  });
  assert.equal(healthyLocal.allChecksHealthy, true);

  // TLS without HSTS must fail healthy check
  const missingHsts = evaluateSecurityPosture({
    clientAudit: {
      webCryptoAvailable: true,
      keyIsolatedInIndexedDB: true,
      plaintextLeaksDetected: 0,
    },
    serverAudit: {
      cspEnabled: true,
      tlsEncrypted: true,
      hstsEnabled: false,
      zeroRetentionResumeProcessing: true,
    },
  });
  assert.deepEqual(missingHsts, {
    transportSecureOrLocal: false,
    allChecksHealthy: false,
  });

  // Ephemeral key fallback or plaintext leak must fail healthy check
  assert.equal(
    evaluateSecurityPosture({
      clientAudit: {
        webCryptoAvailable: true,
        keyIsolatedInIndexedDB: true,
        ephemeralKeyFallbackActive: true,
        plaintextLeaksDetected: 0,
      },
      serverAudit: {
        cspEnabled: true,
        tlsEncrypted: false,
        hstsEnabled: false,
        zeroRetentionResumeProcessing: true,
      },
    }).allChecksHealthy,
    false
  );
  assert.equal(
    evaluateSecurityPosture({
      clientAudit: {
        webCryptoAvailable: true,
        keyIsolatedInIndexedDB: true,
        plaintextLeaksDetected: 1,
      },
      serverAudit: {
        cspEnabled: true,
        tlsEncrypted: false,
        hstsEnabled: false,
        zeroRetentionResumeProcessing: true,
      },
    }).allChecksHealthy,
    false
  );
});

test('validateBackupFileSize rejects empty, invalid, and oversized files', () => {
  assert.equal(validateBackupFileSize(0).ok, false);
  assert.equal(validateBackupFileSize(-10).ok, false);
  assert.equal(validateBackupFileSize(Number.NaN).ok, false);
  assert.equal(validateBackupFileSize(MAX_BACKUP_FILE_BYTES + 1).ok, false);
  assert.deepEqual(validateBackupFileSize(MAX_BACKUP_FILE_BYTES), { ok: true });
  assert.deepEqual(validateBackupFileSize(1024), { ok: true });
});

test('formatBackupImportSummary pluralizes restored counts and handles no-op backups', () => {
  assert.equal(
    formatBackupImportSummary({
      importedSessions: 0,
      importedScheduled: 0,
      importedBookmarks: 0,
      importedNotes: 0,
      restoredResume: false,
    }),
    'Backup verified against your encrypted vault (all items were already up to date).'
  );

  assert.equal(
    formatBackupImportSummary({
      importedSessions: 1,
      importedScheduled: 2,
      importedBookmarks: 1,
      importedNotes: 3,
      restoredResume: true,
    }),
    'Encrypted backup merged: 1 session, 2 scheduled slots, 1 bookmark, 3 notes, 1 resume profile restored.'
  );
});
