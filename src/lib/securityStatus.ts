export const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024;

export interface SecurityPostureInput {
  clientAudit: {
    webCryptoAvailable: boolean;
    keyIsolatedInIndexedDB: boolean;
    ephemeralKeyFallbackActive?: boolean;
    plaintextLeaksDetected: number;
  } | null;
  serverAudit: {
    cspEnabled: boolean;
    tlsEncrypted: boolean;
    hstsEnabled: boolean;
    zeroRetentionResumeProcessing: boolean;
  } | null;
}

export interface SecurityPostureResult {
  transportSecureOrLocal: boolean;
  allChecksHealthy: boolean;
}

export function evaluateSecurityPosture(
  input: SecurityPostureInput
): SecurityPostureResult {
  const { clientAudit, serverAudit } = input;
  const transportSecureOrLocal = Boolean(
    serverAudit &&
      serverAudit.cspEnabled &&
      (!serverAudit.tlsEncrypted || serverAudit.hstsEnabled)
  );
  const allChecksHealthy = Boolean(
    clientAudit &&
      clientAudit.webCryptoAvailable &&
      clientAudit.keyIsolatedInIndexedDB &&
      !clientAudit.ephemeralKeyFallbackActive &&
      clientAudit.plaintextLeaksDetected === 0 &&
      serverAudit &&
      transportSecureOrLocal &&
      serverAudit.zeroRetentionResumeProcessing
  );

  return { transportSecureOrLocal, allChecksHealthy };
}

export function validateBackupFileSize(sizeBytes: number): {
  ok: boolean;
  error?: string;
} {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: 'Selected backup file is empty.' };
  }
  if (sizeBytes > MAX_BACKUP_FILE_BYTES) {
    return { ok: false, error: 'Backup file exceeds the 5 MB safety limit.' };
  }
  return { ok: true };
}

export interface ImportSummaryCounts {
  importedSessions: number;
  importedScheduled: number;
  importedBookmarks: number;
  importedNotes: number;
  restoredResume: boolean;
}

export function formatBackupImportSummary(counts: ImportSummaryCounts): string {
  const summaryParts = [
    counts.importedSessions > 0
      ? `${counts.importedSessions} session${counts.importedSessions === 1 ? '' : 's'}`
      : null,
    counts.importedScheduled > 0
      ? `${counts.importedScheduled} scheduled slot${counts.importedScheduled === 1 ? '' : 's'}`
      : null,
    counts.importedBookmarks > 0
      ? `${counts.importedBookmarks} bookmark${counts.importedBookmarks === 1 ? '' : 's'}`
      : null,
    counts.importedNotes > 0
      ? `${counts.importedNotes} note${counts.importedNotes === 1 ? '' : 's'}`
      : null,
    counts.restoredResume ? '1 resume profile' : null,
  ].filter(Boolean);

  return summaryParts.length > 0
    ? `Encrypted backup merged: ${summaryParts.join(', ')} restored.`
    : 'Backup verified against your encrypted vault (all items were already up to date).';
}
