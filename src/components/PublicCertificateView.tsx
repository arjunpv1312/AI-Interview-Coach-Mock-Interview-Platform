import React, { useId, useRef, useState, useEffect } from 'react';
import {
  Award,
  DownloadCloud,
  Moon,
  Sun,
  AlertTriangle,
  AlertCircle,
  X,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { Logo } from './Logo';
import {
  computeCertificateFingerprint,
  decodeSharePayload,
  PublicCertPayload,
  sanitizeDownloadFilename,
} from '../lib/shareCodec';

export function PublicCertificateView({ onExit }: { onExit?: () => void }) {
  const certTitleId = useId();
  const [certData, setCertData] = useState<PublicCertPayload | null>(null);
  const [invalidLink, setInvalidLink] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ic_color_mode') !== 'light';
    } catch {
      return true;
    }
  });
  const certificateRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef(true);
  const isDownloadingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
    try {
      localStorage.setItem('ic_color_mode', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [isDark]);

  const handleReturnToApp = () => {
    if (onExit) {
      onExit();
    } else {
      window.location.assign('/');
    }
  };

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const decoded = decodeSharePayload(params.get('cert'));
      if (!decoded) {
        setInvalidLink(true);
        return;
      }
      setCertData(decoded);
    } catch {
      setInvalidLink(true);
    }
  }, []);

  useEffect(() => {
    if (!certData) return;
    const prevTitle = document.title;
    const name = certData.name?.trim() || 'Candidate';
    const title = certData.title?.trim() || 'Technical Track';
    document.title = `${name} — ${title} | InterviewCoach`;
    return () => {
      document.title = prevTitle;
    };
  }, [certData]);

  const safeName =
    typeof certData?.name === 'string' && certData.name.trim()
      ? certData.name.trim()
      : 'Candidate';
  const safeTitle =
    typeof certData?.title === 'string' && certData.title.trim()
      ? certData.title.trim()
      : 'Technical Track';
  const safeDate =
    typeof certData?.date === 'string' && certData.date.trim()
      ? certData.date.trim()
      : 'Recorded';

  const handleDownload = async () => {
    if (!certificateRef.current || !certData || isDownloadingRef.current) return;
    isDownloadingRef.current = true;
    setDownloadError('');
    setStatusMessage('Generating certificate image.');
    try {
      setDownloading(true);
      const dataUrl = await toPng(certificateRef.current, {
        pixelRatio: 2,
        backgroundColor: isDark ? '#000000' : '#ffffff',
      });
      if (!isMountedRef.current) return;
      if (!dataUrl) {
        throw new Error('Empty certificate image');
      }
      const link = document.createElement('a');
      link.download = `Certificate_${sanitizeDownloadFilename(safeTitle)}_${sanitizeDownloadFilename(safeName, 'Candidate')}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setStatusMessage('Certificate PNG download started.');
    } catch {
      if (isMountedRef.current) {
        const message = 'Could not generate the certificate PNG. Please try again.';
        setDownloadError(message);
        setStatusMessage(message);
      }
    } finally {
      isDownloadingRef.current = false;
      if (isMountedRef.current) {
        setDownloading(false);
      }
    }
  };

  if (invalidLink) {
    return (
      <main className="min-h-screen bg-white dark:bg-black flex items-center justify-center p-6">
        <div className="max-w-md w-full amoled-surface rounded-2xl p-8 text-center space-y-5 border border-[#e4ddf5] dark:border-[#26193f]">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <AlertTriangle size={24} aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-[#140f1f] dark:text-white">
              Invalid or Expired Certificate Link
            </h1>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
              This credential link appears incomplete or corrupted. Request a
              fresh share link from the certificate holder or open
              InterviewCoach to continue practicing.
            </p>
          </div>
          <button
            type="button"
            onClick={handleReturnToApp}
            className="w-full py-3 rounded-xl amoled-btn-primary text-white text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            Go to InterviewCoach
          </button>
        </div>
      </main>
    );
  }

  if (!certData) {
    return (
      <div
        role="status"
        aria-label="Loading certificate"
        className="min-h-screen bg-white dark:bg-black flex items-center justify-center"
      >
        <div
          aria-hidden="true"
          className="w-9 h-9 border-2 border-violet-500/25 rounded-full border-t-violet-600 dark:border-t-violet-400 animate-spin"
        />
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-white dark:bg-black flex flex-col items-center justify-center p-4 py-8 sm:py-12 relative overflow-hidden transition-colors">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>

      <div className="w-full max-w-4xl flex justify-end mb-4 relative z-20">
        <button
          type="button"
          onClick={() => setIsDark((prev) => !prev)}
          disabled={downloading}
          aria-label={`Switch to ${isDark ? 'White' : 'Black'} Mode`}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-[#f5f3ff] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          {isDark ? (
            <>
              <Sun size={14} aria-hidden="true" className="text-violet-400" />
              <span>White Mode</span>
            </>
          ) : (
            <>
              <Moon size={14} aria-hidden="true" className="text-violet-700" />
              <span>Black Mode</span>
            </>
          )}
        </button>
      </div>

      <div className="w-full max-w-4xl space-y-8 relative z-10 min-w-0">
        <div className="text-center space-y-3">
          <div className="inline-flex justify-center w-14 h-14 rounded-2xl bg-[#faf8ff] dark:bg-[#08050f] border border-violet-500/35 overflow-hidden mb-1">
            <Logo />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#140f1f] dark:text-white tracking-tight">
            Verified Achievement
          </h1>
          <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
            Earned through structured technical mock practice on InterviewCoach.
          </p>
        </div>

        <article
          aria-labelledby={certTitleId}
          className="bg-white dark:bg-black p-3 md:p-5 rounded-3xl overflow-hidden shadow-2xl relative border-2 border-violet-500/45 mx-auto min-w-0"
          ref={certificateRef}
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
                  id={certTitleId}
                  className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-violet-700 via-purple-600 to-violet-800 dark:from-violet-300 dark:via-purple-300 dark:to-violet-400 break-words"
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
                <div className="border-b border-violet-500/35 pb-2 inline-block px-4 sm:px-10 max-w-full">
                  <h3 className="text-2xl md:text-3xl font-bold text-[#140f1f] dark:text-white break-words">
                    {safeName}
                  </h3>
                </div>
              </div>

              <div className="max-w-xl mx-auto">
                <p className="text-[#362f47] dark:text-[#d8d0ea] text-sm md:text-base leading-relaxed break-words">
                  Has successfully earned the{' '}
                  <strong className="text-[#140f1f] dark:text-white">
                    {safeTitle}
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
                    {safeDate}
                  </p>
                </div>
                <div className="text-left sm:text-center space-y-1 min-w-0">
                  <p className="text-[#5a5170] dark:text-[#a69cbe] text-xs font-medium">
                    Credential ID
                  </p>
                  <p className="text-xs font-mono font-semibold text-violet-700 dark:text-violet-300 tabular-nums break-all">
                    {computeCertificateFingerprint(certData)}
                  </p>
                </div>
                <div className="text-left sm:text-right space-y-1 min-w-0">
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

        {downloadError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex flex-wrap items-center justify-center gap-2"
          >
            <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
            <span className="break-words">{downloadError}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setDownloadError('')}
              className="p-1 rounded-md hover:bg-rose-500/15 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-4">
          <button
            type="button"
            onClick={handleReturnToApp}
            className="px-5 py-3 rounded-xl bg-[#faf8ff] dark:bg-[#08050f] hover:bg-[#f2ecfc] dark:hover:bg-[#120b24] text-[#140f1f] dark:text-[#d8d0ea] text-xs font-semibold transition-colors border border-[#e4ddf5] dark:border-[#26193f] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            Open InterviewCoach
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            aria-busy={downloading}
            className="px-5 py-3 rounded-xl amoled-btn-primary text-white text-xs font-bold transition-all flex gap-2 items-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            {downloading ? (
              <div
                aria-hidden="true"
                className="w-4 h-4 border-2 border-white/50 border-t-white rounded-full animate-spin"
              />
            ) : (
              <DownloadCloud size={16} aria-hidden="true" />
            )}
            <span>{downloading ? 'Downloading...' : 'Download PNG'}</span>
          </button>
        </div>
      </div>
    </main>
  );
}
