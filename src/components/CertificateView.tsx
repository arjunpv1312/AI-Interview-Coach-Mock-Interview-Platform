import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { User, ViewState } from '../types';
import {
  ArrowLeft,
  Download,
  Award,
  Share2,
  Lock,
  CheckCircle2,
  ChevronRight,
  Info,
  Copy,
  Check,
  AlertCircle,
  X,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import {
  buildPublicCertShareUrl,
  computeCertificateFingerprint,
  copyTextWithFallback,
  sanitizeDownloadFilename,
} from '../lib/shareCodec';
import {
  buildCertificateMilestones,
  CertificateMilestone,
  formatCertificateIssueDate,
  resolveCertificateRecipientName,
} from '../lib/certificates';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';

function normalizeProgressPercent(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

interface CertificateViewProps {
  user: User;
  onNavigate: (view: ViewState) => void;
}

export function CertificateView({ user, onNavigate }: CertificateViewProps) {
  const [selectedCert, setSelectedCert] =
    useState<CertificateMilestone | null>(null);
  const certificateRef = useRef<HTMLElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const isDownloadingRef = useRef(false);
  const userIdRef = useRef(user.id);
  userIdRef.current = user.id;
  const selectedCertIdRef = useRef<string | null>(selectedCert?.id ?? null);
  selectedCertIdRef.current = selectedCert?.id ?? null;
  const previewButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lastPreviewCertIdRef = useRef<string | null>(null);
  const certHeadingId = useId();
  const [downloading, setDownloading] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [manualShareUrl, setManualShareUrl] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const issueDate = useMemo(() => formatCertificateIssueDate(), []);
  const recipientName = useMemo(
    () => resolveCertificateRecipientName(user.fullName),
    [user.fullName]
  );

  const clearCopyTimer = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearCopyTimer();
    };
  }, []);

  const certificates = useMemo(() => {
    const raw = buildCertificateMilestones(user);
    return Array.isArray(raw) ? raw : [];
  }, [user]);

  const closePreview = () => {
    const restoreId = lastPreviewCertIdRef.current;
    clearCopyTimer();
    setSelectedCert(null);
    setManualShareUrl(null);
    setActionError('');
    setCopiedUrl(false);
    setStatusMessage('Returned to achievement certificates list.');
    if (restoreId) {
      requestAnimationFrame(() => {
        previewButtonRefs.current[restoreId]?.focus();
      });
    }
  };

  useEffect(() => {
    clearCopyTimer();
    lastPreviewCertIdRef.current = null;
    setSelectedCert(null);
    setManualShareUrl(null);
    setActionError('');
    setCopiedUrl(false);
    setStatusMessage('');
  }, [user.id]);

  useEffect(() => {
    if (!selectedCert) return;
    const latest = certificates.find((c) => c.id === selectedCert.id);
    if (!latest || !latest.isUnlocked) {
      clearCopyTimer();
      lastPreviewCertIdRef.current = null;
      setSelectedCert(null);
      setManualShareUrl(null);
      setActionError('');
      setCopiedUrl(false);
      setStatusMessage('');
    }
  }, [certificates, selectedCert]);

  useEffect(() => {
    if (!selectedCert) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isComposingShortcutEvent(e) || hasSystemModifierKey(e)) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePreview();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCert]);

  const getCertPayload = (cert: CertificateMilestone) => ({
    name: recipientName,
    title: cert.title.trim() || 'Achievement Certificate',
    date: issueDate,
  });

  const getPublicCertUrl = (cert: CertificateMilestone): string => {
    try {
      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : '';
      if (!origin) return '';
      return buildPublicCertShareUrl(origin, getCertPayload(cert));
    } catch {
      return '';
    }
  };

  const selectedCertTitle = selectedCert
    ? selectedCert.title.trim() || 'Achievement Certificate'
    : '';

  const publicCertUrl = selectedCert ? getPublicCertUrl(selectedCert) : '';

  const credentialId = selectedCert
    ? computeCertificateFingerprint(getCertPayload(selectedCert))
    : '';

  const handleDownload = async () => {
    if (!certificateRef.current || !selectedCert || isDownloadingRef.current) {
      return;
    }
    const startedUserId = user.id;
    const startedCert = selectedCert;
    isDownloadingRef.current = true;
    setActionError('');
    try {
      setDownloading(true);
      setStatusMessage('Generating certificate PNG.');
      const isDark = document.documentElement.classList.contains('dark');
      const dataUrl = await toPng(certificateRef.current, {
        pixelRatio: 2,
        backgroundColor: isDark ? '#000000' : '#ffffff',
      });
      if (
        !isMountedRef.current ||
        userIdRef.current !== startedUserId ||
        selectedCertIdRef.current !== startedCert.id
      ) {
        return;
      }
      if (!dataUrl || !dataUrl.startsWith('data:image/png')) {
        throw new Error('Generated certificate PNG was empty.');
      }
      const safeTitle = startedCert.title.trim() || 'Achievement Certificate';
      const link = document.createElement('a');
      link.download = `Certificate_${sanitizeDownloadFilename(safeTitle)}_${sanitizeDownloadFilename(recipientName, 'Candidate')}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setStatusMessage('Certificate PNG downloaded.');
    } catch {
      if (
        isMountedRef.current &&
        userIdRef.current === startedUserId &&
        selectedCertIdRef.current === startedCert.id
      ) {
        const msg =
          'Could not generate the certificate PNG. Try again or use a share link.';
        setActionError(msg);
        setStatusMessage(msg);
      }
    } finally {
      isDownloadingRef.current = false;
      if (isMountedRef.current) {
        setDownloading(false);
      }
    }
  };

  const handleCopyShareLink = async () => {
    if (!selectedCert) return;
    const startedUserId = user.id;
    const startedCertId = selectedCert.id;
    setActionError('');
    try {
      const shareUrl = getPublicCertUrl(selectedCert);
      if (!shareUrl) {
        throw new Error('Share URL unavailable.');
      }
      const result = await copyTextWithFallback(shareUrl);
      if (
        !isMountedRef.current ||
        userIdRef.current !== startedUserId ||
        selectedCertIdRef.current !== startedCertId
      ) {
        return;
      }
      if (result.ok) {
        setManualShareUrl(null);
        setCopiedUrl(true);
        setStatusMessage('Certificate share link copied to clipboard.');
        clearCopyTimer();
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          if (isMountedRef.current) setCopiedUrl(false);
        }, 2200);
        return;
      }
      clearCopyTimer();
      setCopiedUrl(false);
      setManualShareUrl(shareUrl);
      setStatusMessage(
        'Clipboard access was blocked. Copy the verification link manually.'
      );
    } catch {
      if (
        isMountedRef.current &&
        userIdRef.current === startedUserId &&
        selectedCertIdRef.current === startedCertId
      ) {
        clearCopyTimer();
        setCopiedUrl(false);
        const msg =
          'Could not create a shareable link for this certificate. Try downloading the PNG instead.';
        setActionError(msg);
        setStatusMessage(msg);
      }
    }
  };

  const linkedInHref =
    selectedCert && publicCertUrl
      ? `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(
          `I just unlocked the "${selectedCertTitle}" certificate on InterviewCoach! ${publicCertUrl}`
        )}`
      : '';

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            aria-label={selectedCert ? 'Back to Certificates' : 'Back to Dashboard'}
            onClick={() => {
              if (selectedCert) {
                closePreview();
              } else {
                onNavigate('dashboard');
              }
            }}
            className="shrink-0 p-2.5 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 rounded-xl text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#140f1f] dark:text-white flex items-center gap-2.5 min-w-0">
              <Award
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
                size={24}
              />
              <span className="break-words">
                {selectedCert
                  ? 'Certificate Preview'
                  : 'Achievement Certificates'}
              </span>
            </h1>
            <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
              Download verified milestone credentials from your encrypted
              practice history.
            </p>
          </div>
        </div>

        {selectedCert && (
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              disabled={!publicCertUrl}
              className="flex items-center gap-2 bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-[#d8d0ea] px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              {copiedUrl ? (
                <Check
                  size={15}
                  aria-hidden="true"
                  className="text-emerald-700 dark:text-emerald-400"
                />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              <span>{copiedUrl ? 'Link Copied' : 'Copy Share Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={downloading}
              aria-busy={downloading}
              className="flex items-center gap-2 amoled-btn-primary text-white px-5 py-2.5 rounded-xl text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              {downloading ? (
                <div
                  aria-hidden="true"
                  className="w-4 h-4 border-2 border-white/50 border-t-white rounded-full animate-spin"
                />
              ) : (
                <Download size={15} aria-hidden="true" />
              )}
              <span>{downloading ? 'Generating...' : 'Download PNG'}</span>
            </button>
            {linkedInHref ? (
              <a
                href={linkedInHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 bg-[#140f1f] hover:bg-violet-950 dark:bg-violet-950/70 dark:hover:bg-violet-900/80 border border-violet-500/40 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
              >
                <Share2 size={15} aria-hidden="true" />
                <span>
                  Share Credential
                  <span className="sr-only"> (opens in a new tab)</span>
                </span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="flex items-center gap-2 bg-[#140f1f]/60 border border-violet-500/30 text-white/70 px-4 py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Share2 size={15} aria-hidden="true" />
                <span>Share Credential</span>
              </button>
            )}
          </div>
        )}
      </div>

      {!selectedCert ? (
        <div className="space-y-6">
          <div className="amoled-surface rounded-2xl p-5 flex items-start gap-4">
            <Info
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400 shrink-0 mt-0.5"
              size={20}
            />
            <p className="text-xs sm:text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
              Complete mock interviews, score 90+, and sustain your practice
              streak to unlock exportable achievement certificates stored locally
              in your encrypted profile.
            </p>
          </div>

          {certificates.length === 0 ? (
            <div className="amoled-surface rounded-2xl p-8 text-center space-y-2">
              <Award
                aria-hidden="true"
                size={28}
                className="mx-auto text-violet-700/70 dark:text-violet-400/70"
              />
              <p className="text-sm font-semibold text-[#140f1f] dark:text-white">
                No certificates available yet
              </p>
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                Complete practice sessions to start tracking milestone
                credentials.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {certificates.map((cert) => {
                const safeProgress = normalizeProgressPercent(
                  cert.progressPercent
                );
                const safeTitle =
                  cert.title.trim() || 'Achievement Certificate';
                return (
                  <div
                    key={cert.id}
                    className={`amoled-surface rounded-2xl overflow-hidden flex flex-col justify-between transition-colors min-w-0 ${
                      cert.isUnlocked ? 'border-violet-500/45' : ''
                    }`}
                  >
                    <div className="p-6 space-y-4 min-w-0">
                      <div className="flex justify-between items-start gap-3">
                        <div
                          className={`w-12 h-12 shrink-0 rounded-xl border flex items-center justify-center ${
                            cert.isUnlocked
                              ? 'bg-violet-600/15 border-violet-500/35 text-violet-700 dark:text-violet-400'
                              : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe]'
                          }`}
                        >
                          {cert.isUnlocked ? (
                            <CheckCircle2 size={24} aria-hidden="true" />
                          ) : (
                            <Lock size={22} aria-hidden="true" />
                          )}
                        </div>
                        <span
                          className={`text-xs font-mono tabular-nums break-words text-right ${
                            cert.isUnlocked
                              ? 'text-violet-700 dark:text-purple-400 font-semibold'
                              : 'text-[#5a5170] dark:text-[#a69cbe]'
                          }`}
                        >
                          {cert.isUnlocked ? 'Unlocked' : cert.progress}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <h3 className="text-xl font-bold text-[#140f1f] dark:text-white break-words">
                          {safeTitle}
                        </h3>
                        <p className="text-xs text-violet-700 dark:text-violet-300 font-medium mt-0.5 break-words">
                          {cert.subtitle}
                        </p>
                        <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed mt-3 break-words">
                          {cert.description}
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-2">
                        <div className="flex justify-between gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe] font-mono tabular-nums">
                          <span>Progress</span>
                          <span>{cert.progress}</span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={`${safeTitle} progress`}
                          aria-valuenow={safeProgress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-2 w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-full overflow-hidden"
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-700 ${
                              cert.isUnlocked
                                ? 'bg-gradient-to-r from-violet-600 to-purple-500'
                                : 'bg-violet-500/40'
                            }`}
                            style={{ width: `${safeProgress}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {cert.isUnlocked ? (
                      <button
                        ref={(el) => {
                          previewButtonRefs.current[cert.id] = el;
                        }}
                        type="button"
                        onClick={() => {
                          clearCopyTimer();
                          lastPreviewCertIdRef.current = cert.id;
                          setManualShareUrl(null);
                          setActionError('');
                          setCopiedUrl(false);
                          setSelectedCert(cert);
                          setStatusMessage(`Opened preview for ${safeTitle}.`);
                        }}
                        className="w-full py-3.5 px-6 flex items-center justify-between text-xs font-bold bg-violet-600/10 hover:bg-violet-600/20 text-violet-700 dark:text-violet-300 border-t border-[#e4ddf5] dark:border-[#26193f] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500"
                      >
                        <span>Preview &amp; Export Certificate</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="w-full py-3.5 px-6 flex items-center justify-center text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] bg-[#f8f5ff] dark:bg-black/60 border-t border-[#e4ddf5] dark:border-[#26193f]">
                        <Lock
                          size={14}
                          aria-hidden="true"
                          className="mr-2 shrink-0"
                        />
                        <span>Complete target milestone to unlock</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-4">
          {actionError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle
                  size={15}
                  aria-hidden="true"
                  className="shrink-0 mt-0.5"
                />
                <span className="break-words">{actionError}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss error message"
                onClick={() => setActionError('')}
                className="shrink-0 p-1 rounded-lg hover:bg-rose-500/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}

          {manualShareUrl && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-[#faf8ff] dark:bg-[#08050f] border border-violet-500/40 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="text-xs font-semibold text-violet-700 dark:text-violet-300 min-w-0 break-words">
                  Clipboard access was blocked by the browser — select and copy
                  your verification link below:
                </div>
                <button
                  type="button"
                  aria-label="Dismiss share link banner"
                  onClick={() => setManualShareUrl(null)}
                  className="shrink-0 p-1 rounded-lg text-violet-700 dark:text-violet-300 hover:bg-violet-500/15 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <input
                type="text"
                readOnly
                value={manualShareUrl}
                aria-label="Certificate share URL"
                onFocus={(e) => e.currentTarget.select()}
                className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-lg px-3 py-2 text-xs font-mono text-[#140f1f] dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:border-violet-500"
              />
            </div>
          )}

          <article
            ref={certificateRef}
            aria-labelledby={certHeadingId}
            className="bg-white dark:bg-black p-3 md:p-5 rounded-3xl overflow-hidden shadow-2xl relative border-2 border-violet-500/45"
          >
            <div className="border border-violet-500/25 rounded-2xl p-6 sm:p-8 md:p-14 relative overflow-hidden bg-gradient-to-b from-[#f8f5ff] to-white dark:from-[#0c0518] dark:to-black">
              <div className="text-center relative z-10 space-y-7 min-w-0">
                <div className="flex justify-center">
                  <div className="w-20 h-20 bg-violet-600/15 rounded-2xl flex items-center justify-center border border-violet-500/40 text-violet-700 dark:text-violet-400">
                    <Award size={40} aria-hidden="true" />
                  </div>
                </div>

                <div className="space-y-2">
                  <h2
                    id={certHeadingId}
                    className="text-3xl md:text-4xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-violet-700 via-purple-600 to-violet-800 dark:from-violet-300 dark:via-purple-300 dark:to-violet-400 break-words"
                  >
                    Certificate of Achievement
                  </h2>
                  <p className="text-violet-700 dark:text-purple-400/90 text-xs md:text-sm font-semibold">
                    Technical Interview Readiness &amp; Engineering Excellence
                  </p>
                </div>

                <div className="py-4 space-y-3">
                  <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm">
                    This credential recognizes that
                  </p>
                  <div className="border-b border-violet-500/35 pb-2 inline-block max-w-full px-4 sm:px-10">
                    <h3 className="text-2xl md:text-3xl font-bold text-[#140f1f] dark:text-white break-words">
                      {recipientName}
                    </h3>
                  </div>
                </div>

                <div className="max-w-xl mx-auto">
                  <p className="text-[#362f47] dark:text-[#d8d0ea] text-sm md:text-base leading-relaxed break-words">
                    Has successfully earned the{' '}
                    <strong className="text-[#140f1f] dark:text-white">
                      {selectedCertTitle}
                    </strong>{' '}
                    distinction through structured mock interviews, demonstrating
                    clear technical communication and problem-solving rigor.
                  </p>
                </div>

                <div className="flex flex-wrap justify-between items-end gap-4 pt-10 px-2 sm:px-4 md:px-10 border-t border-[#e4ddf5] dark:border-[#26193f] mt-8">
                  <div className="text-left space-y-1 min-w-0">
                    <p className="text-[#5a5170] dark:text-[#a69cbe] text-xs font-medium">
                      Issue Date
                    </p>
                    <p className="text-[#140f1f] dark:text-[#d8d0ea] text-sm font-bold font-mono tabular-nums break-words">
                      {issueDate}
                    </p>
                  </div>
                  <div className="text-center space-y-1 min-w-0">
                    <p className="text-[#5a5170] dark:text-[#a69cbe] text-xs font-medium">
                      Credential ID
                    </p>
                    <p className="text-xs font-mono font-semibold text-violet-700 dark:text-violet-300 tabular-nums break-all">
                      {credentialId}
                    </p>
                  </div>
                  <div className="text-right space-y-1 min-w-0">
                    <p className="text-[#5a5170] dark:text-[#a69cbe] text-xs font-medium">
                      Issued By
                    </p>
                    <div className="text-lg text-violet-700 dark:text-violet-300 font-bold border-b border-[#e4ddf5] dark:border-[#26193f] pb-1">
                      InterviewCoach
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
