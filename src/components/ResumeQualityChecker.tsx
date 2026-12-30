import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ResumeProfile } from '../types';
import {
  analyzeResumeQuality,
  buildResumeChecklistMarkdown,
} from '../lib/resumeQuality';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Info,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

type FilterTabId = 'all' | 'alerts' | 'passed';
type DownloadStatus = 'idle' | 'saved' | 'error';

const FILTER_TAB_IDS: readonly FilterTabId[] = ['all', 'alerts', 'passed'];

interface ResumeQualityCheckerProps {
  resume: ResumeProfile | null | undefined;
  rawText?: string | null;
  uploadedFileName?: string | null;
  uploadedFileSize?: number | null;
  parsing?: boolean;
  targetRole: string;
  roundType: string;
  onApplyFocusTopics?: (topics: string) => void;
}

export function ResumeQualityChecker({
  resume,
  rawText,
  uploadedFileName,
  uploadedFileSize,
  parsing = false,
  targetRole,
  roundType,
  onApplyFocusTopics,
}: ResumeQualityCheckerProps) {
  const baseId = useId();
  const [filter, setFilter] = useState<FilterTabId>('all');
  const [scanTick, setScanTick] = useState(0);
  const [downloadStatus, setDownloadStatus] = useState<DownloadStatus>('idle');
  const [topicsNotice, setTopicsNotice] = useState('');
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topicsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revokeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const tabRefs = useRef<Partial<Record<FilterTabId, HTMLButtonElement | null>>>({});

  const clearTopicsTimer = () => {
    if (topicsTimerRef.current !== null) {
      clearTimeout(topicsTimerRef.current);
      topicsTimerRef.current = null;
    }
  };

  const clearNoticeTimer = () => {
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  };

  useEffect(() => {
    const revokeTimers = revokeTimersRef.current;
    return () => {
      clearNoticeTimer();
      clearTopicsTimer();
      for (const timer of revokeTimers) {
        clearTimeout(timer);
      }
      revokeTimers.clear();
    };
  }, []);

  const hasContent = Boolean(resume || (rawText && rawText.trim().length > 0));
  const resumeIdentity = `${resume?.id ?? ''}|${uploadedFileName ?? ''}|${hasContent ? '1' : '0'}`;

  useEffect(() => {
    clearNoticeTimer();
    clearTopicsTimer();
    setFilter('all');
    setDownloadStatus('idle');
    setTopicsNotice('');
  }, [resumeIdentity, parsing]);

  const analysis = useMemo(
    () =>
      analyzeResumeQuality(
        resume,
        rawText,
        uploadedFileName,
        uploadedFileSize,
        targetRole,
        roundType
      ),
    [
      resume,
      rawText,
      uploadedFileName,
      uploadedFileSize,
      targetRole,
      roundType,
      scanTick,
    ]
  );

  const allAlerts = Array.isArray(analysis.alerts)
    ? analysis.alerts.filter((a) => Boolean(a && typeof a === 'object'))
    : [];
  const recommendedTopics = Array.isArray(analysis.recommendedTopics)
    ? analysis.recommendedTopics.filter(
        (topic): topic is string =>
          typeof topic === 'string' && topic.trim().length > 0
      )
    : [];
  const metricsCount =
    typeof analysis.metricsCount === 'number' &&
    Number.isFinite(analysis.metricsCount) &&
    analysis.metricsCount > 0
      ? Math.floor(analysis.metricsCount)
      : 0;
  const verbCount =
    typeof analysis.verbCount === 'number' &&
    Number.isFinite(analysis.verbCount) &&
    analysis.verbCount > 0
      ? Math.floor(analysis.verbCount)
      : 0;
  const safeTargetRole =
    typeof targetRole === 'string' && targetRole.trim().length > 0
      ? targetRole.trim()
      : 'target role';

  const alertItems = allAlerts.filter((a) => a.severity !== 'passed');
  const passedItems = allAlerts.filter((a) => a.severity === 'passed');

  const visibleAlerts =
    filter === 'alerts'
      ? alertItems
      : filter === 'passed'
        ? passedItems
        : allAlerts;

  const setTransientDownloadStatus = (status: DownloadStatus) => {
    clearNoticeTimer();
    setDownloadStatus(status);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setDownloadStatus('idle');
    }, 2500);
  };

  const handleDownloadChecklist = () => {
    if (parsing || !hasContent) return;

    let objectUrl: string | null = null;
    let link: HTMLAnchorElement | null = null;
    try {
      const { fileName, markdown } = buildResumeChecklistMarkdown({
        fileLabel: uploadedFileName || resume?.fileName || 'resume',
        targetRole,
        roundType,
        analysis,
      });

      const blob = new Blob([markdown], {
        type: 'text/markdown;charset=utf-8',
      });
      objectUrl = URL.createObjectURL(blob);
      link = document.createElement('a');
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();

      const urlToRevoke = objectUrl;
      const revokeId = setTimeout(() => {
        revokeTimersRef.current.delete(revokeId);
        URL.revokeObjectURL(urlToRevoke);
      }, 1000);
      revokeTimersRef.current.add(revokeId);
      objectUrl = null;

      setTransientDownloadStatus('saved');
    } catch {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      setTransientDownloadStatus('error');
    } finally {
      if (link && link.parentNode) {
        link.parentNode.removeChild(link);
      }
    }
  };

  const handleRescan = () => {
    clearNoticeTimer();
    clearTopicsTimer();
    setDownloadStatus('idle');
    setTopicsNotice('');
    setScanTick((t) => t + 1);
  };

  const handleApplyTopics = () => {
    if (!onApplyFocusTopics || recommendedTopics.length === 0) return;
    clearTopicsTimer();
    try {
      const joined = recommendedTopics.join(', ');
      onApplyFocusTopics(joined);
      setTopicsNotice(`Applied focus topics: ${joined}.`);
    } catch {
      setTopicsNotice('Could not apply focus topics. Please enter them manually.');
    }
    topicsTimerRef.current = setTimeout(() => {
      topicsTimerRef.current = null;
      setTopicsNotice('');
    }, 3000);
  };

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (
      e.repeat ||
      isComposingShortcutEvent(e.nativeEvent) ||
      hasSystemModifierKey(e.nativeEvent)
    ) {
      return;
    }

    const mappedKey =
      e.key === 'ArrowRight'
        ? 'ArrowDown'
        : e.key === 'ArrowLeft'
          ? 'ArrowUp'
          : e.key;

    if (
      mappedKey !== 'ArrowDown' &&
      mappedKey !== 'ArrowUp' &&
      mappedKey !== 'Home' &&
      mappedKey !== 'End'
    ) {
      return;
    }

    const nextIndex = getNextMenuFocusIndex(index, mappedKey, FILTER_TAB_IDS.length);
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTabId = FILTER_TAB_IDS[nextIndex];
    setFilter(nextTabId);
    tabRefs.current[nextTabId]?.focus();
  };

  const tabs: readonly { id: FilterTabId; label: string }[] = [
    { id: 'all', label: `All (${allAlerts.length})` },
    { id: 'alerts', label: `Alerts (${alertItems.length})` },
    { id: 'passed', label: `Passed (${passedItems.length})` },
  ];

  const downloadLabel =
    downloadStatus === 'saved'
      ? 'Checklist Saved'
      : downloadStatus === 'error'
        ? 'Download Failed'
        : 'Download Checklist';

  const statusAnnouncement =
    topicsNotice ||
    (downloadStatus === 'saved'
      ? 'Resume improvement checklist saved.'
      : downloadStatus === 'error'
        ? 'Could not download resume improvement checklist. Please try again.'
        : scanTick > 0
          ? `Resume quality re-scanned: ${alertItems.length} actionable alert${alertItems.length === 1 ? '' : 's'}, ${passedItems.length} passed.`
          : '');

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <ClipboardCheck
            size={18}
            aria-hidden="true"
            className="text-violet-700 dark:text-violet-400 shrink-0"
          />
          <div className="min-w-0">
            <h2
              id={`${baseId}-heading`}
              className="text-base font-bold text-[#140f1f] dark:text-white break-words"
            >
              Resume Quality Checker
            </h2>
            {hasContent && !parsing && (
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums mt-0.5 break-words">
                {alertItems.length} Actionable Alert
                {alertItems.length === 1 ? '' : 's'} · {passedItems.length}{' '}
                Passed · {metricsCount} Metric{metricsCount === 1 ? '' : 's'} ·{' '}
                {verbCount} Action Verb{verbCount === 1 ? '' : 's'}
              </p>
            )}
          </div>
        </div>

        {hasContent && !parsing && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadChecklist}
              className={`rounded-md px-1 py-0.5 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                downloadStatus === 'error'
                  ? 'text-rose-700 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-300'
                  : 'text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white'
              }`}
            >
              <Download size={13} aria-hidden="true" />
              <span>{downloadLabel}</span>
            </button>
            <button
              type="button"
              onClick={handleRescan}
              aria-label="Re-scan resume quality"
              className="rounded-md px-1 py-0.5 text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Re-scan</span>
            </button>
          </div>
        )}
      </div>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusAnnouncement}
      </div>

      {parsing ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] break-words"
        >
          Scanning uploaded file for quantified metrics, ownership action verbs,
          and {safeTargetRole} keyword alignment...
        </div>
      ) : !hasContent ? (
        <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
          Upload a PDF, DOCX, or TXT resume above for an instant pre-interview
          audit covering missing metrics, action verbs, project depth, and{' '}
          {safeTargetRole} alignment.
        </div>
      ) : (
        <>
          {/* Filter Segmented Control */}
          <div
            role="tablist"
            aria-label="Filter quality checks"
            className="inline-flex flex-wrap max-w-full items-center gap-1 p-1 rounded-lg bg-[#f3effb] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f]"
          >
            {tabs.map((tab, index) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`${baseId}-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`${baseId}-panel`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setFilter(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    active
                      ? 'bg-white dark:bg-black text-[#140f1f] dark:text-white shadow-sm'
                      : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Alerts List */}
          <div
            id={`${baseId}-panel`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${filter}`}
          >
            {visibleAlerts.length === 0 ? (
              <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe]">
                No items match this filter.
              </div>
            ) : (
              <ul className="divide-y divide-[#e4ddf5] dark:divide-[#26193f] rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] overflow-hidden">
                {visibleAlerts.map((item, idx) => {
                  const isWarning = item.severity === 'warning';
                  const isAdvisory = item.severity === 'advisory';
                  const titleText =
                    typeof item.title === 'string' && item.title.trim().length > 0
                      ? item.title.trim()
                      : 'Resume check';
                  const detailText =
                    typeof item.detail === 'string' ? item.detail.trim() : '';
                  const suggestionText =
                    typeof item.suggestion === 'string'
                      ? item.suggestion.trim()
                      : '';
                  return (
                    <li
                      key={item.id || `${idx}-${titleText}`}
                      className="p-3.5 space-y-1.5 min-w-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-start gap-2 text-xs font-semibold text-[#140f1f] dark:text-white min-w-0">
                          {isWarning ? (
                            <AlertTriangle
                              size={14}
                              aria-hidden="true"
                              className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                            />
                          ) : isAdvisory ? (
                            <Info
                              size={14}
                              aria-hidden="true"
                              className="text-violet-700 dark:text-violet-400 shrink-0 mt-0.5"
                            />
                          ) : (
                            <CheckCircle2
                              size={14}
                              aria-hidden="true"
                              className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                            />
                          )}
                          <span className="min-w-0 break-words">{titleText}</span>
                        </div>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            isWarning
                              ? 'text-amber-700 dark:text-amber-400'
                              : isAdvisory
                                ? 'text-violet-700 dark:text-violet-300'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isWarning
                            ? 'Action Needed'
                            : isAdvisory
                              ? 'Improve'
                              : 'Ready'}
                        </span>
                      </div>
                      {detailText && (
                        <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
                          {detailText}
                        </p>
                      )}
                      {suggestionText && (
                        <p className="text-[11px] text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                          Tip: {suggestionText}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* One-click Focus Topic Helper */}
          {alertItems.length > 0 &&
            recommendedTopics.length > 0 &&
            onApplyFocusTopics && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] min-w-0 break-words">
                  Fill gap with focus drill:{' '}
                  <strong className="text-[#140f1f] dark:text-white font-medium">
                    {recommendedTopics.join(', ')}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={handleApplyTopics}
                  className="px-3 py-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>Apply Focus Topics</span>
                </button>
              </div>
            )}
        </>
      )}
    </section>
  );
}
