import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ResumeProfile } from '../types';
import {
  analyzeResumeQuality,
  buildResumeChecklistMarkdown,
} from '../lib/resumeQuality';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Info,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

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
  const [filter, setFilter] = useState<'all' | 'alerts' | 'passed'>('all');
  const [scanTick, setScanTick] = useState(0);
  const [downloadedNotice, setDownloadedNotice] = useState(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revokeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const revokeTimers = revokeTimersRef.current;
    return () => {
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      for (const timer of revokeTimers) {
        clearTimeout(timer);
      }
      revokeTimers.clear();
    };
  }, []);

  const hasContent = Boolean(resume || (rawText && rawText.trim().length > 0));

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

  const alertItems = analysis.alerts.filter((a) => a.severity !== 'passed');
  const passedItems = analysis.alerts.filter((a) => a.severity === 'passed');

  const visibleAlerts =
    filter === 'alerts'
      ? alertItems
      : filter === 'passed'
        ? passedItems
        : analysis.alerts;

  const handleDownloadChecklist = () => {
    const { fileName, markdown } = buildResumeChecklistMarkdown({
      fileLabel: uploadedFileName || resume?.fileName || 'resume',
      targetRole,
      roundType,
      analysis,
    });

    const blob = new Blob([markdown], {
      type: 'text/markdown;charset=utf-8',
    });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    const revokeId = setTimeout(() => {
      revokeTimersRef.current.delete(revokeId);
      URL.revokeObjectURL(objectUrl);
    }, 1000);
    revokeTimersRef.current.add(revokeId);

    setDownloadedNotice(true);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setDownloadedNotice(false);
    }, 2500);
  };

  return (
    <section
      aria-label="Resume quality checker"
      className="amoled-surface rounded-2xl p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck
            size={18}
            className="text-violet-700 dark:text-violet-400 shrink-0"
          />
          <div>
            <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
              Resume Quality Checker
            </h2>
            {hasContent && !parsing && (
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums mt-0.5">
                {alertItems.length} Actionable Alert
                {alertItems.length === 1 ? '' : 's'} · {passedItems.length}{' '}
                Passed · {analysis.metricsCount} Metrics · {analysis.verbCount}{' '}
                Action Verbs
              </p>
            )}
          </div>
        </div>

        {hasContent && !parsing && (
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleDownloadChecklist}
              aria-label="Download resume improvement checklist"
              className="text-xs font-semibold text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Download size={13} />
              <span>
                {downloadedNotice ? 'Checklist Saved' : 'Download Checklist'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setScanTick((t) => t + 1)}
              aria-label="Re-scan resume quality"
              className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw size={13} />
              <span>Re-scan</span>
            </button>
          </div>
        )}
      </div>

      {parsing ? (
        <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe]">
          Scanning uploaded file for quantified metrics, ownership action verbs,
          and {targetRole} keyword alignment...
        </div>
      ) : !hasContent ? (
        <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
          Upload a PDF, DOCX, or TXT resume above for an instant pre-interview
          audit covering missing metrics, action verbs, project depth, and{' '}
          {targetRole} alignment.
        </div>
      ) : (
        <>
          {/* Filter Segmented Control */}
          <div
            role="tablist"
            aria-label="Filter quality checks"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#f3effb] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f]"
          >
            {(
              [
                { id: 'all', label: `All (${analysis.alerts.length})` },
                { id: 'alerts', label: `Alerts (${alertItems.length})` },
                { id: 'passed', label: `Passed (${passedItems.length})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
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
          {visibleAlerts.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe]">
              No items match this filter.
            </div>
          ) : (
            <div className="divide-y divide-[#e4ddf5] dark:divide-[#26193f] rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] overflow-hidden">
              {visibleAlerts.map((item) => {
                const isWarning = item.severity === 'warning';
                const isAdvisory = item.severity === 'advisory';
                return (
                  <div key={item.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#140f1f] dark:text-white">
                        {isWarning ? (
                          <AlertTriangle
                            size={14}
                            className="text-amber-600 dark:text-amber-400 shrink-0"
                          />
                        ) : isAdvisory ? (
                          <Info
                            size={14}
                            className="text-violet-700 dark:text-violet-400 shrink-0"
                          />
                        ) : (
                          <CheckCircle2
                            size={14}
                            className="text-emerald-600 dark:text-emerald-400 shrink-0"
                          />
                        )}
                        <span>{item.title}</span>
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
                    <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                      {item.detail}
                    </p>
                    <p className="text-[11px] text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                      Tip: {item.suggestion}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* One-click Focus Topic Helper */}
          {alertItems.length > 0 &&
            analysis.recommendedTopics.length > 0 &&
            onApplyFocusTopics && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                  Fill gap with focus drill:{' '}
                  <strong className="text-[#140f1f] dark:text-white font-medium">
                    {analysis.recommendedTopics.join(', ')}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onApplyFocusTopics(analysis.recommendedTopics.join(', '))
                  }
                  className="px-3 py-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles size={13} />
                  <span>Apply Focus Topics</span>
                </button>
              </div>
            )}
        </>
      )}
    </section>
  );
}
