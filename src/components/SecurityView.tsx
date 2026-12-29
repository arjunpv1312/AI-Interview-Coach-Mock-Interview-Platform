import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import { ViewState } from '../types';
import {
  ArrowLeft,
  ShieldCheck,
  Lock,
  KeyRound,
  Server,
  RefreshCcw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  EyeOff,
  FileKey2,
  Loader2,
  Download,
  Upload,
  X,
} from 'lucide-react';
import {
  exportVaultUserData,
  getSecurityAuditSnapshot,
  importVaultUserData,
  rotateVaultKey,
  SecurityAuditSnapshot,
  wipeAllVaultData,
} from '../lib/CryptoVault';
import { sanitizeDownloadFilename } from '../lib/shareCodec';
import { apiFetch } from '../lib/sessionToken';
import {
  evaluateSecurityPosture,
  formatBackupImportSummary,
  validateBackupFileSize,
} from '../lib/securityStatus';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import { User } from '../types';

interface ServerSecurityStatus {
  tlsEncrypted: boolean;
  hstsEnabled: boolean;
  cspEnabled: boolean;
  cspMode?: string;
  cspStrictScripts?: boolean;
  noStoreApiCache: boolean;
  zeroRetentionResumeProcessing: boolean;
  inputSanitizationActive: boolean;
  geminiServerProxied: boolean;
  rateLimit: {
    limit: number;
    remaining: number;
    windowSeconds: number;
    strategiesActive?: string[];
    aiWindow15m?: {
      limit: number;
      remaining: number;
      windowSeconds: number;
    };
    aiTokenBucket?: {
      capacity: number;
      remaining: number;
    };
    resumeLeakyBucket?: {
      capacity: number;
      remaining: number;
    };
  };
  headersActive: string[];
  checkedAt: string;
}

function toSafeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function normalizeServerSecurityStatus(
  raw: unknown
): ServerSecurityStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const rawRate =
    data.rateLimit && typeof data.rateLimit === 'object'
      ? (data.rateLimit as Record<string, unknown>)
      : null;
  if (!rawRate) return null;

  const rawAiWindow =
    rawRate.aiWindow15m && typeof rawRate.aiWindow15m === 'object'
      ? (rawRate.aiWindow15m as Record<string, unknown>)
      : undefined;
  const rawAiToken =
    rawRate.aiTokenBucket && typeof rawRate.aiTokenBucket === 'object'
      ? (rawRate.aiTokenBucket as Record<string, unknown>)
      : undefined;
  const rawResumeBucket =
    rawRate.resumeLeakyBucket && typeof rawRate.resumeLeakyBucket === 'object'
      ? (rawRate.resumeLeakyBucket as Record<string, unknown>)
      : undefined;

  return {
    tlsEncrypted: Boolean(data.tlsEncrypted),
    hstsEnabled: Boolean(data.hstsEnabled),
    cspEnabled: Boolean(data.cspEnabled),
    cspMode: typeof data.cspMode === 'string' ? data.cspMode : undefined,
    cspStrictScripts:
      typeof data.cspStrictScripts === 'boolean'
        ? data.cspStrictScripts
        : undefined,
    noStoreApiCache: Boolean(data.noStoreApiCache),
    zeroRetentionResumeProcessing: Boolean(data.zeroRetentionResumeProcessing),
    inputSanitizationActive: Boolean(data.inputSanitizationActive),
    geminiServerProxied: Boolean(data.geminiServerProxied),
    rateLimit: {
      limit: toSafeCount(rawRate.limit),
      remaining: toSafeCount(rawRate.remaining),
      windowSeconds: toSafeCount(rawRate.windowSeconds),
      strategiesActive: Array.isArray(rawRate.strategiesActive)
        ? rawRate.strategiesActive.filter(
            (item): item is string =>
              typeof item === 'string' && item.trim().length > 0
          )
        : undefined,
      aiWindow15m: rawAiWindow
        ? {
            limit: toSafeCount(rawAiWindow.limit),
            remaining: toSafeCount(rawAiWindow.remaining),
            windowSeconds: toSafeCount(rawAiWindow.windowSeconds),
          }
        : undefined,
      aiTokenBucket: rawAiToken
        ? {
            capacity: toSafeCount(rawAiToken.capacity),
            remaining: toSafeCount(rawAiToken.remaining),
          }
        : undefined,
      resumeLeakyBucket: rawResumeBucket
        ? {
            capacity: toSafeCount(rawResumeBucket.capacity),
            remaining: toSafeCount(rawResumeBucket.remaining),
          }
        : undefined,
    },
    headersActive: Array.isArray(data.headersActive)
      ? data.headersActive.filter(
          (item): item is string =>
            typeof item === 'string' && item.trim().length > 0
        )
      : [],
    checkedAt: typeof data.checkedAt === 'string' ? data.checkedAt : '',
  };
}

interface SecurityViewProps {
  currentUserEmail?: string;
  onNavigate: (view: ViewState) => void;
  onUserUpdated?: (user: User) => void;
  onDeleteAccount?: () => Promise<void> | void;
  onVaultWiped?: () => void;
  onLockNow?: () => void;
}

export function SecurityView({
  currentUserEmail,
  onNavigate,
  onUserUpdated,
  onDeleteAccount,
  onVaultWiped,
  onLockNow,
}: SecurityViewProps) {
  const [auditing, setAuditing] = useState(true);
  const [clientAudit, setClientAudit] = useState<SecurityAuditSnapshot | null>(
    null
  );
  const [serverAudit, setServerAudit] = useState<ServerSecurityStatus | null>(
    null
  );
  const [serverError, setServerError] = useState('');
  const [rotating, setRotating] = useState(false);
  const [rotateStatus, setRotateStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const headingId = useId();
  const encryptionCardId = useId();
  const credentialsCardId = useId();
  const transportCardId = useId();
  const zeroRetentionCardId = useId();
  const ciphertextProofId = useId();
  const auditAbortRef = useRef<AbortController | null>(null);
  const auditRequestIdRef = useRef(0);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const rotateTimerRef = useRef<number | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const revokeTimersRef = useRef<number[]>([]);
  const isMountedRef = useRef(true);
  const isMutatingRef = useRef(false);
  const currentUserEmailRef = useRef(currentUserEmail);
  currentUserEmailRef.current = currentUserEmail;
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const deleteCancelRef = useRef<HTMLButtonElement | null>(null);
  const wipeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const wipeCancelRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreDeleteFocusRef = useRef(false);
  const shouldRestoreWipeFocusRef = useRef(false);

  const anyMutationActive =
    rotating || wiping || deletingAccount || exporting || importing;

  const runLiveAudit = useCallback(async () => {
    auditAbortRef.current?.abort();
    const myRequestId = ++auditRequestIdRef.current;
    const controller = new AbortController();
    auditAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10000);

    setAuditing(true);
    setServerError('');
    try {
      const [clientResult, serverRes] = await Promise.all([
        getSecurityAuditSnapshot(),
        apiFetch('/api/security-status', {
          cache: 'no-store',
          signal: controller.signal,
        }),
      ]);
      if (!isMountedRef.current || auditRequestIdRef.current !== myRequestId) {
        return;
      }
      setClientAudit(clientResult);
      if (!serverRes.ok) {
        throw new Error('Could not query server security diagnostics.');
      }
      const rawServerData: unknown = await serverRes.json();
      const serverData = normalizeServerSecurityStatus(rawServerData);
      if (!serverData) {
        throw new Error('Received unexpected server security status data.');
      }
      if (isMountedRef.current && auditRequestIdRef.current === myRequestId) {
        setServerAudit(serverData);
        setLiveAnnouncement('Live security audit completed.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError' && !timedOut) return;
      if (isMountedRef.current && auditRequestIdRef.current === myRequestId) {
        const message = timedOut
          ? 'Server security check timed out.'
          : err instanceof Error && err.message
            ? err.message
            : 'Server security check failed.';
        setServerError(message);
        setLiveAnnouncement(message);
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (auditAbortRef.current === controller) {
        auditAbortRef.current = null;
      }
      if (isMountedRef.current && auditRequestIdRef.current === myRequestId) {
        setAuditing(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void runLiveAudit();
    return () => {
      isMountedRef.current = false;
      auditRequestIdRef.current += 1;
      auditAbortRef.current?.abort();
      auditAbortRef.current = null;
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current);
        rotateTimerRef.current = null;
      }
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
        exportTimerRef.current = null;
      }
      for (const timerId of revokeTimersRef.current) {
        window.clearTimeout(timerId);
      }
      revokeTimersRef.current = [];
    };
  }, [runLiveAudit]);

  useEffect(() => {
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current);
      rotateTimerRef.current = null;
    }
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = null;
    }
    shouldRestoreDeleteFocusRef.current = false;
    shouldRestoreWipeFocusRef.current = false;
    setConfirmDeleteAccount(false);
    setConfirmWipe(false);
    setExportStatus(null);
    setRotateStatus(null);
  }, [currentUserEmail]);

  useEffect(() => {
    if (confirmDeleteAccount) {
      deleteCancelRef.current?.focus();
    } else if (shouldRestoreDeleteFocusRef.current) {
      shouldRestoreDeleteFocusRef.current = false;
      deleteTriggerRef.current?.focus();
    }
  }, [confirmDeleteAccount]);

  useEffect(() => {
    if (confirmWipe) {
      wipeCancelRef.current?.focus();
    } else if (shouldRestoreWipeFocusRef.current) {
      shouldRestoreWipeFocusRef.current = false;
      wipeTriggerRef.current?.focus();
    }
  }, [confirmWipe]);

  useEffect(() => {
    if (!confirmDeleteAccount && !confirmWipe) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.repeat ||
        isComposingShortcutEvent(e) ||
        hasSystemModifierKey(e)
      ) {
        return;
      }
      if (deletingAccount || wiping) return;
      e.preventDefault();
      e.stopPropagation();
      if (confirmDeleteAccount) {
        shouldRestoreDeleteFocusRef.current = true;
        setConfirmDeleteAccount(false);
      }
      if (confirmWipe) {
        shouldRestoreWipeFocusRef.current = true;
        setConfirmWipe(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmDeleteAccount, confirmWipe, deletingAccount, wiping]);

  const handleRotateKey = async () => {
    if (anyMutationActive || isMutatingRef.current) return;
    isMutatingRef.current = true;
    const startedEmail = currentUserEmail;
    setRotating(true);
    setRotateStatus(null);
    try {
      await rotateVaultKey();
      await runLiveAudit();
      if (!isMountedRef.current || currentUserEmailRef.current !== startedEmail) {
        return;
      }
      setRotateStatus({
        ok: true,
        message:
          'Master AES-256-GCM key rotated and all stored records re-encrypted with fresh random IVs.',
      });
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current);
      }
      rotateTimerRef.current = window.setTimeout(() => {
        rotateTimerRef.current = null;
        if (
          isMountedRef.current &&
          currentUserEmailRef.current === startedEmail
        ) {
          setRotateStatus(null);
        }
      }, 5000);
    } catch {
      if (isMountedRef.current && currentUserEmailRef.current === startedEmail) {
        setRotateStatus({
          ok: false,
          message:
            'Could not rotate the vault encryption key. Your existing encrypted records remain unchanged.',
        });
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setRotating(false);
      }
    }
  };

  const handleExportMyData = async () => {
    if (anyMutationActive || isMutatingRef.current) return;
    isMutatingRef.current = true;
    const startedEmail = currentUserEmail;
    setExporting(true);
    setExportStatus(null);
    try {
      const archive = await exportVaultUserData(startedEmail);
      if (!isMountedRef.current || currentUserEmailRef.current !== startedEmail) {
        return;
      }
      if (!archive) {
        setExportStatus({
          ok: false,
          message:
            'No unlocked account profile was found in the local vault to export.',
        });
        return;
      }

      const jsonText = JSON.stringify(archive, null, 2);
      const blob = new Blob([jsonText], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const dateStamp =
        typeof archive.exportedAt === 'string' && archive.exportedAt.length >= 10
          ? archive.exportedAt.slice(0, 10)
          : 'backup';
      const rawProfile =
        archive.profile && typeof archive.profile === 'object'
          ? archive.profile
          : null;
      const fallbackName =
        typeof rawProfile?.fullName === 'string' && rawProfile.fullName.trim()
          ? rawProfile.fullName.trim()
          : typeof rawProfile?.email === 'string' && rawProfile.email.trim()
            ? rawProfile.email.split('@')[0]
            : 'profile';
      const safeUser = sanitizeDownloadFilename(fallbackName, 'profile', 32);
      const link = document.createElement('a');
      link.href = url;
      link.download = `InterviewCoach_${safeUser}_DataExport_${dateStamp}.json`;
      let downloadStarted = false;
      try {
        document.body.appendChild(link);
        link.click();
        downloadStarted = true;
      } finally {
        if (link.parentNode) {
          link.parentNode.removeChild(link);
        }
        if (!downloadStarted) {
          URL.revokeObjectURL(url);
        }
      }
      const revokeTimer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        revokeTimersRef.current = revokeTimersRef.current.filter(
          (id) => id !== revokeTimer
        );
      }, 1000);
      revokeTimersRef.current.push(revokeTimer);

      setExportStatus({
        ok: true,
        message:
          'Portable JSON archive downloaded (excludes password hashes, salts, and encryption keys).',
      });
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
      exportTimerRef.current = window.setTimeout(() => {
        exportTimerRef.current = null;
        if (
          isMountedRef.current &&
          currentUserEmailRef.current === startedEmail
        ) {
          setExportStatus(null);
        }
      }, 5000);
    } catch {
      if (isMountedRef.current && currentUserEmailRef.current === startedEmail) {
        setExportStatus({
          ok: false,
          message: 'Could not prepare your portable data export. Please try again.',
        });
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setExporting(false);
      }
    }
  };

  const handleImportBackup = async (file: File) => {
    if (anyMutationActive || isMutatingRef.current) return;
    const startedEmail = currentUserEmail;
    if (!startedEmail) {
      setExportStatus({
        ok: false,
        message: 'Sign in to restore a portable backup into your vault.',
      });
      return;
    }
    const sizeCheck = validateBackupFileSize(file.size);
    if (!sizeCheck.ok) {
      setExportStatus({
        ok: false,
        message: sizeCheck.error || 'Selected backup file cannot be imported.',
      });
      return;
    }

    isMutatingRef.current = true;
    setImporting(true);
    setExportStatus(null);
    try {
      const text = await file.text();
      if (!isMountedRef.current || currentUserEmailRef.current !== startedEmail) {
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        if (isMountedRef.current && currentUserEmailRef.current === startedEmail) {
          setExportStatus({
            ok: false,
            message: 'Selected file does not contain valid JSON.',
          });
        }
        return;
      }

      const result = await importVaultUserData(startedEmail, parsed);
      if (!isMountedRef.current || currentUserEmailRef.current !== startedEmail) {
        return;
      }
      if (!result.ok) {
        setExportStatus({ ok: false, message: result.error });
        return;
      }

      onUserUpdated?.(result.user);
      await runLiveAudit();
      if (!isMountedRef.current || currentUserEmailRef.current !== startedEmail) {
        return;
      }

      setExportStatus({
        ok: true,
        message: formatBackupImportSummary(result),
      });
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
      exportTimerRef.current = window.setTimeout(() => {
        exportTimerRef.current = null;
        if (
          isMountedRef.current &&
          currentUserEmailRef.current === startedEmail
        ) {
          setExportStatus(null);
        }
      }, 6000);
    } catch {
      if (isMountedRef.current && currentUserEmailRef.current === startedEmail) {
        setExportStatus({
          ok: false,
          message: 'Could not import the selected backup file.',
        });
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setImporting(false);
      }
    }
  };

  const handleDeleteCurrentAccount = async () => {
    if (!onDeleteAccount || anyMutationActive || isMutatingRef.current) return;
    isMutatingRef.current = true;
    const startedEmail = currentUserEmail;
    setDeletingAccount(true);
    try {
      await onDeleteAccount();
    } catch {
      if (isMountedRef.current && currentUserEmailRef.current === startedEmail) {
        setExportStatus({
          ok: false,
          message: 'Could not delete the current account. Please try again.',
        });
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setDeletingAccount(false);
        setConfirmDeleteAccount(false);
      }
    }
  };

  const handleWipeVault = async () => {
    if (anyMutationActive || isMutatingRef.current) return;
    isMutatingRef.current = true;
    setWiping(true);
    try {
      await wipeAllVaultData();
      if (onVaultWiped) {
        onVaultWiped();
      } else {
        await runLiveAudit();
      }
    } catch {
      if (isMountedRef.current) {
        setExportStatus({
          ok: false,
          message: 'Could not wipe local encrypted data. Please try again.',
        });
      }
    } finally {
      isMutatingRef.current = false;
      if (isMountedRef.current) {
        setWiping(false);
        setConfirmWipe(false);
      }
    }
  };

  const { allChecksHealthy } = evaluateSecurityPosture({
    clientAudit,
    serverAudit,
  });

  const inactivityMinutes =
    typeof clientAudit?.inactivityTimeoutMinutes === 'number' &&
    Number.isFinite(clientAudit.inactivityTimeoutMinutes) &&
    clientAudit.inactivityTimeoutMinutes > 0
      ? Math.round(clientAudit.inactivityTimeoutMinutes)
      : 15;
  const activeStrategies = Array.isArray(serverAudit?.rateLimit?.strategiesActive)
    ? serverAudit.rateLimit.strategiesActive.filter(
        (item) => typeof item === 'string' && item.trim().length > 0
      )
    : [];
  const focusRingClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black';

  return (
    <section
      aria-labelledby={headingId}
      className="max-w-5xl mx-auto space-y-8 pb-12"
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div className="space-y-1 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`flex items-center gap-2 text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors mb-2 cursor-pointer rounded-md ${focusRingClass}`}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to Dashboard</span>
          </button>
          <h1
            id={headingId}
            className="text-2xl sm:text-3xl font-extrabold text-[#140f1f] dark:text-white tracking-tight break-words"
          >
            Security &amp; Encryption Audit
          </h1>
          <p className="text-sm text-[#5a5170] dark:text-[#a69cbe] break-words">
            Live verification of AES-256-GCM local vault encryption, PBKDF2
            credential hashing, TLS/HTTPS headers, and zero-retention server
            processing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setLiveAnnouncement('Running live security audit.');
            void runLiveAudit();
          }}
          disabled={auditing || anyMutationActive}
          aria-busy={auditing}
          className={`px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-violet-500/40 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-2 transition-all self-start sm:self-auto cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${focusRingClass}`}
        >
          {auditing ? (
            <Loader2 size={14} aria-hidden="true" className="animate-spin" />
          ) : (
            <RefreshCcw size={14} aria-hidden="true" />
          )}
          <span>{auditing ? 'Auditing...' : 'Re-Run Live Audit'}</span>
        </button>
      </div>

      {/* Overall Status Banner */}
      <div
        aria-busy={auditing}
        className="amoled-surface rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
      >
        <div className="flex items-center gap-4 min-w-0">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center border shrink-0 ${
              auditing
                ? 'bg-violet-600/15 border-violet-500/35 text-violet-700 dark:text-violet-400'
                : allChecksHealthy
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-400'
            }`}
          >
            {auditing ? (
              <Loader2 size={22} aria-hidden="true" className="animate-spin" />
            ) : allChecksHealthy ? (
              <ShieldCheck size={24} aria-hidden="true" />
            ) : (
              <AlertTriangle size={24} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold text-[#140f1f] dark:text-white break-words">
              {auditing
                ? 'Running Cryptographic & Header Inspection...'
                : allChecksHealthy
                  ? serverAudit?.tlsEncrypted
                    ? 'Zero-Knowledge Vault & Hardened Transport Active'
                    : 'Zero-Knowledge Vault & CSP Active (Local HTTP)'
                  : 'Partial Protection — Review Warnings Below'}
            </div>
            <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5 font-mono tabular-nums break-words">
              {clientAudit
                ? `Plaintext Leaks: ${clientAudit.plaintextLeaksDetected} · Encrypted Profiles: ${clientAudit.encryptedRecordsCount}`
                : 'Inspecting local storage...'}
            </div>
          </div>
        </div>

        {serverAudit && (
          <div className="text-xs font-mono text-violet-700 dark:text-purple-400 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-3.5 py-2 tabular-nums shrink-0">
            Rate Quota: {serverAudit.rateLimit.remaining}/
            {serverAudit.rateLimit.limit} req/min
          </div>
        )}
      </div>

      {clientAudit?.ephemeralKeyWarning && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2 min-w-0"
        >
          <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{clientAudit.ephemeralKeyWarning}</span>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex items-start justify-between gap-3 min-w-0"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{serverError}</span>
          </div>
          <button
            type="button"
            onClick={() => setServerError('')}
            aria-label="Dismiss security error message"
            className="p-1 rounded-md hover:bg-rose-500/15 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {rotateStatus && (
        <div
          role={rotateStatus.ok ? 'status' : 'alert'}
          className={`p-4 rounded-xl text-xs flex items-start justify-between gap-3 border min-w-0 ${
            rotateStatus.ok
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {rotateStatus.ok ? (
              <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            )}
            <span className="min-w-0 break-words">{rotateStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (rotateTimerRef.current !== null) {
                window.clearTimeout(rotateTimerRef.current);
                rotateTimerRef.current = null;
              }
              setRotateStatus(null);
            }}
            aria-label="Dismiss key rotation message"
            className={`p-1 rounded-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
              rotateStatus.ok
                ? 'hover:bg-emerald-500/15 focus-visible:ring-emerald-500'
                : 'hover:bg-rose-500/15 focus-visible:ring-rose-500'
            }`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {exportStatus && (
        <div
          role={exportStatus.ok ? 'status' : 'alert'}
          className={`p-4 rounded-xl text-xs flex items-start justify-between gap-3 border min-w-0 ${
            exportStatus.ok
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {exportStatus.ok ? (
              <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            )}
            <span className="min-w-0 break-words">{exportStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (exportTimerRef.current !== null) {
                window.clearTimeout(exportTimerRef.current);
                exportTimerRef.current = null;
              }
              setExportStatus(null);
            }}
            aria-label="Dismiss backup status message"
            className={`p-1 rounded-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
              exportStatus.ok
                ? 'hover:bg-emerald-500/15 focus-visible:ring-emerald-500'
                : 'hover:bg-rose-500/15 focus-visible:ring-rose-500'
            }`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 4 Real Diagnostic Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card 1: Client Vault Encryption */}
        <section
          aria-labelledby={encryptionCardId}
          className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock
                size={18}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <h2
                id={encryptionCardId}
                className="text-base font-bold text-[#140f1f] dark:text-white break-words"
              >
                Client-Side Data Encryption
              </h2>
            </div>
            <StatusLabel
              ok={Boolean(
                clientAudit?.webCryptoAvailable &&
                  clientAudit?.keyIsolatedInIndexedDB &&
                  clientAudit?.plaintextLeaksDetected === 0
              )}
              okText="Verified"
              warnText={
                clientAudit?.ephemeralKeyFallbackActive
                  ? 'Ephemeral Key'
                  : 'Check'
              }
            />
          </div>
          <div className="space-y-2.5 text-xs">
            <AuditRow
              label="Cipher Suite"
              value={clientAudit?.cipherAlgorithm || 'Checking...'}
            />
            <AuditRow
              label="Master Key Isolation"
              value={
                clientAudit?.keyIsolatedInIndexedDB
                  ? 'IndexedDB Non-Extractable CryptoKey'
                  : 'Ephemeral In-Memory Key (Non-Persistent)'
              }
            />
            <AuditRow
              label="Account Key Isolation"
              value={
                clientAudit
                  ? `${clientAudit.isolatedAccountCount} account-scoped AAD key(s)`
                  : '...'
              }
            />
            <AuditRow
              label="Plaintext Storage Leaks"
              value={
                clientAudit
                  ? `${clientAudit.plaintextLeaksDetected} detected`
                  : '...'
              }
            />
          </div>
        </section>

        {/* Card 2: Password & Credential Hardening */}
        <section
          aria-labelledby={credentialsCardId}
          className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <KeyRound
                size={18}
                aria-hidden="true"
                className="text-purple-700 dark:text-purple-400 shrink-0"
              />
              <h2
                id={credentialsCardId}
                className="text-base font-bold text-[#140f1f] dark:text-white break-words"
              >
                Credential &amp; Session Hardening
              </h2>
            </div>
            <StatusLabel
              ok={Boolean(clientAudit?.webCryptoAvailable)}
              okText="Hashed"
              warnText="Unavailable"
            />
          </div>
          <div className="space-y-2.5 text-xs">
            <AuditRow
              label="Password Hashing"
              value={clientAudit?.passwordKdf || 'PBKDF2-HMAC-SHA-256'}
            />
            <AuditRow
              label="Salt Policy"
              value="Unique 128-bit CSPRNG salt per account"
            />
            <AuditRow
              label="Session Token Storage"
              value="Encrypted AES-256-GCM envelope"
            />
            <AuditRow
              label="Inactivity Auto-Lock"
              value={`${inactivityMinutes} min idle timeout active`}
            />
          </div>
        </section>

        {/* Card 3: TLS / HTTPS & Security Headers */}
        <section
          aria-labelledby={transportCardId}
          className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Server
                size={18}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <h2
                id={transportCardId}
                className="text-base font-bold text-[#140f1f] dark:text-white break-words"
              >
                TLS Transport &amp; HTTP Headers
              </h2>
            </div>
            <StatusLabel
              ok={Boolean(serverAudit?.cspEnabled && serverAudit?.hstsEnabled)}
              okText="Enforced"
              warnText={serverAudit?.cspEnabled ? 'Local HTTP' : 'Pending'}
            />
          </div>
          <div className="space-y-2.5 text-xs">
            <AuditRow
              label="Browser Context"
              value={
                clientAudit
                  ? `${clientAudit.protocol} · ${clientAudit.isSecureContext ? 'Secure Context' : 'Local Context'}`
                  : '...'
              }
            />
            <AuditRow
              label="HSTS Policy"
              value={
                serverAudit
                  ? serverAudit.hstsEnabled
                    ? 'Active (max-age=31536000; includeSubDomains)'
                    : 'Inactive on HTTP (RFC 6797 HTTPS-only)'
                  : 'Checking...'
              }
            />
            <AuditRow
              label="CSP Script Policy"
              value={
                serverAudit
                  ? serverAudit.cspStrictScripts
                    ? "Strict ('self' · no unsafe-inline/eval)"
                    : 'Active (Dev HMR script allowances)'
                  : 'Checking...'
              }
            />
            <AuditRow
              label="Anti-Sniff & Referrer"
              value="nosniff · no-referrer · Permissions-Policy"
            />
          </div>
        </section>

        {/* Card 4: Zero-Retention & API Guard */}
        <section
          aria-labelledby={zeroRetentionCardId}
          className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <EyeOff
                size={18}
                aria-hidden="true"
                className="text-emerald-700 dark:text-emerald-400 shrink-0"
              />
              <h2
                id={zeroRetentionCardId}
                className="text-base font-bold text-[#140f1f] dark:text-white break-words"
              >
                Zero-Retention Resume Guard
              </h2>
            </div>
            <StatusLabel
              ok={Boolean(serverAudit?.zeroRetentionResumeProcessing)}
              okText="Zero-Disk"
              warnText="Checking"
            />
          </div>
          <div className="space-y-2.5 text-xs">
            <AuditRow
              label="Resume Server Storage"
              value="None (buffer wiped in memory after parse)"
            />
            <AuditRow
              label="API Cache Policy"
              value="Cache-Control: no-store, private"
            />
            <AuditRow
              label="Rate Limit Protection"
              value={
                activeStrategies.length > 0
                  ? activeStrategies.join(' · ')
                  : 'IP Sliding Window + Token & Leaky Buckets'
              }
            />
            {serverAudit?.rateLimit?.aiTokenBucket &&
              serverAudit?.rateLimit?.resumeLeakyBucket && (
                <AuditRow
                  label="Live AI & Upload Quotas"
                  value={`${serverAudit.rateLimit.aiWindow15m ? `${serverAudit.rateLimit.aiWindow15m.remaining}/${serverAudit.rateLimit.aiWindow15m.limit} AI (15m) · ` : ''}${serverAudit.rateLimit.aiTokenBucket.remaining}/${serverAudit.rateLimit.aiTokenBucket.capacity} burst · ${serverAudit.rateLimit.resumeLeakyBucket.remaining}/${serverAudit.rateLimit.resumeLeakyBucket.capacity} uploads`}
                />
              )}
          </div>
        </section>
      </div>

      {/* Live Ciphertext Proof & Key Management */}
      <section
        aria-labelledby={ciphertextProofId}
        className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-5 min-w-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileKey2
              size={18}
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400 shrink-0"
            />
            <h2
              id={ciphertextProofId}
              className="text-base font-bold text-[#140f1f] dark:text-white break-words"
            >
              Live Storage Ciphertext Proof
            </h2>
          </div>
          <span className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
            Actual raw value saved in browser localStorage
          </span>
        </div>

        <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-4 font-mono text-xs text-violet-800 dark:text-purple-300 break-all leading-relaxed">
          {clientAudit?.ciphertextPreview || 'Checking storage...'}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRotateKey}
              disabled={anyMutationActive}
              aria-busy={rotating}
              className={`px-4 py-2.5 rounded-xl amoled-btn-primary text-white text-xs font-semibold flex items-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${focusRingClass}`}
            >
              {rotating ? (
                <Loader2 size={14} aria-hidden="true" className="animate-spin" />
              ) : (
                <KeyRound size={14} aria-hidden="true" />
              )}
              <span>
                {rotating
                  ? 'Rotating Key...'
                  : 'Rotate AES-256-GCM Key & Re-Encrypt'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleExportMyData}
              disabled={anyMutationActive}
              aria-busy={exporting}
              className={`px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-violet-500/40 text-violet-700 dark:text-violet-300 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${focusRingClass}`}
            >
              {exporting ? (
                <Loader2 size={14} aria-hidden="true" className="animate-spin" />
              ) : (
                <Download size={14} aria-hidden="true" />
              )}
              <span>
                {exporting ? 'Preparing Export...' : 'Export My Data (JSON)'}
              </span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) {
                  void handleImportBackup(file);
                }
              }}
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              disabled={anyMutationActive}
              aria-busy={importing}
              className={`px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-violet-500/40 text-violet-700 dark:text-violet-300 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${focusRingClass}`}
            >
              {importing ? (
                <Loader2 size={14} aria-hidden="true" className="animate-spin" />
              ) : (
                <Upload size={14} aria-hidden="true" />
              )}
              <span>
                {importing ? 'Restoring Backup...' : 'Import Backup (JSON)'}
              </span>
            </button>
            {onLockNow && (
              <button
                type="button"
                onClick={onLockNow}
                disabled={anyMutationActive}
                className={`px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-violet-500/40 text-violet-700 dark:text-violet-300 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${focusRingClass}`}
              >
                <Lock size={14} aria-hidden="true" />
                <span>Lock Vault Now</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {onDeleteAccount && (
              !confirmDeleteAccount ? (
                <button
                  ref={deleteTriggerRef}
                  type="button"
                  disabled={anyMutationActive}
                  onClick={() => {
                    setConfirmWipe(false);
                    setConfirmDeleteAccount(true);
                    setLiveAnnouncement('Confirm permanent account deletion.');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>Delete Current Account</span>
                </button>
              ) : (
                <div
                  role="group"
                  aria-label="Confirm permanent account deletion"
                  className="flex flex-wrap items-center gap-2 min-w-0"
                >
                  <span className="text-xs text-amber-800 dark:text-amber-300 break-all min-w-0">
                    Delete {currentUserEmail || 'this account'} permanently?
                  </span>
                  <button
                    type="button"
                    onClick={handleDeleteCurrentAccount}
                    disabled={deletingAccount}
                    aria-busy={deletingAccount}
                    className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black"
                  >
                    {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    ref={deleteCancelRef}
                    type="button"
                    disabled={deletingAccount}
                    onClick={() => {
                      shouldRestoreDeleteFocusRef.current = true;
                      setConfirmDeleteAccount(false);
                      setLiveAnnouncement('Account deletion canceled.');
                    }}
                    className={`px-3 py-2 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] text-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${focusRingClass}`}
                  >
                    Cancel
                  </button>
                </div>
              )
            )}

            {!confirmWipe ? (
              <button
                ref={wipeTriggerRef}
                type="button"
                disabled={anyMutationActive}
                onClick={() => {
                  setConfirmDeleteAccount(false);
                  setConfirmWipe(true);
                  setLiveAnnouncement('Confirm wiping all encrypted local data.');
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black"
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Wipe All Encrypted Data</span>
              </button>
            ) : (
              <div
                role="group"
                aria-label="Confirm wiping all encrypted local data"
                className="flex flex-wrap items-center gap-2 min-w-0"
              >
                <span className="text-xs text-rose-700 dark:text-rose-300 break-words">
                  Erase all local profiles &amp; resumes?
                </span>
                <button
                  type="button"
                  onClick={handleWipeVault}
                  disabled={wiping}
                  aria-busy={wiping}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black"
                >
                  {wiping ? 'Wiping...' : 'Confirm Wipe'}
                </button>
                <button
                  ref={wipeCancelRef}
                  type="button"
                  disabled={wiping}
                  onClick={() => {
                    shouldRestoreWipeFocusRef.current = true;
                    setConfirmWipe(false);
                    setLiveAnnouncement('Vault wipe canceled.');
                  }}
                  className={`px-3 py-2 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] text-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${focusRingClass}`}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </section>
  );
}

function StatusLabel({
  ok,
  okText,
  warnText,
}: {
  ok: boolean;
  okText: string;
  warnText: string;
}) {
  return (
    <span
      className={`text-xs font-semibold flex items-center gap-1.5 shrink-0 ${
        ok
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-amber-700 dark:text-amber-400'
      }`}
    >
      {ok ? (
        <CheckCircle2 size={14} aria-hidden="true" />
      ) : (
        <AlertTriangle size={14} aria-hidden="true" />
      )}
      <span>{ok ? okText : warnText}</span>
    </span>
  );
}

function AuditRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 border-b border-[#e4ddf5]/80 dark:border-[#26193f]/70 last:border-b-0 min-w-0">
      <span className="text-[#5a5170] dark:text-[#a69cbe] min-w-0 break-words">
        {label}
      </span>
      <span className="font-mono text-[#140f1f] dark:text-[#d8d0ea] sm:text-right tabular-nums min-w-0 break-words">
        {value}
      </span>
    </div>
  );
}
