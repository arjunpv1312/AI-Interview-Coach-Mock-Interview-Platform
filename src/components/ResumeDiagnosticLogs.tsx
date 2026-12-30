import React, { useEffect, useId, useRef, useState } from 'react';
import { copyTextWithFallback } from '../lib/shareCodec';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Terminal,
  Trash2,
} from 'lucide-react';

type LogFilterMode = 'all' | 'issues';
const LOG_FILTER_ORDER: readonly LogFilterMode[] = ['all', 'issues'];

export type DiagnosticLevel = 'info' | 'success' | 'warn' | 'error';

export interface DiagnosticLogEntry {
  id: string;
  timestamp: string;
  stage: string;
  level: DiagnosticLevel;
  message: string;
  detail?: string;
}

interface ResumeDiagnosticLogsProps {
  logs: DiagnosticLogEntry[];
  parsing: boolean;
  onClear: () => void;
}

export function ResumeDiagnosticLogs({
  logs,
  parsing,
  onClear,
}: ResumeDiagnosticLogsProps) {
  const baseId = useId();
  const [expanded, setExpanded] = useState(true);
  const [filterMode, setFilterMode] = useState<LogFilterMode>('all');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [actionNotice, setActionNotice] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const copyRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const safeLogs = Array.isArray(logs)
    ? logs.filter(
        (entry): entry is DiagnosticLogEntry =>
          Boolean(entry && typeof entry === 'object')
      )
    : [];
  const issueLogs = safeLogs.filter(
    (entry) => entry.level === 'error' || entry.level === 'warn'
  );
  const visibleLogs = filterMode === 'issues' ? issueLogs : safeLogs;

  const latest = safeLogs[safeLogs.length - 1];
  const statusLabel = parsing
    ? 'Parsing Active'
    : !latest
      ? 'Idle'
      : latest.level === 'error'
        ? 'Upload Failed'
        : latest.level === 'warn'
          ? 'Completed with Notice'
          : 'Ready';

  const clearCopyTimer = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  };

  const clearNoticeTimer = () => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  };

  const resetCopyState = () => {
    copyRequestIdRef.current += 1;
    clearCopyTimer();
    setCopyState('idle');
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      copyRequestIdRef.current += 1;
      clearCopyTimer();
      clearNoticeTimer();
    };
  }, []);

  useEffect(() => {
    if (safeLogs.length === 0) {
      resetCopyState();
      setFilterMode('all');
    }
  }, [safeLogs.length]);

  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleLogs.length, expanded]);

  const handleSelectFilter = (nextMode: LogFilterMode) => {
    if (nextMode === filterMode) return;
    resetCopyState();
    setFilterMode(nextMode);
  };

  const handleClear = () => {
    if (parsing) return;
    resetCopyState();
    clearNoticeTimer();
    setFilterMode('all');
    try {
      onClear();
      setActionNotice('Diagnostic logs cleared.');
    } catch {
      setActionNotice('Could not clear diagnostic logs.');
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      if (isMountedRef.current) {
        setActionNotice('');
      }
    }, 2200);
  };

  const handleCopy = async () => {
    if (visibleLogs.length === 0) return;
    const text = visibleLogs
      .map((l) => {
        const level =
          typeof l.level === 'string' && l.level.trim()
            ? l.level.trim().toUpperCase()
            : 'INFO';
        const timestamp =
          typeof l.timestamp === 'string' ? l.timestamp.trim() : '';
        const stage = typeof l.stage === 'string' ? l.stage.trim() : '';
        const message = typeof l.message === 'string' ? l.message.trim() : '';
        const detail =
          typeof l.detail === 'string' && l.detail.trim()
            ? ` — ${l.detail.trim()}`
            : '';
        const prefix = [
          timestamp ? `[${timestamp}]` : '',
          `[${level}]`,
          stage ? `[${stage}]` : '',
        ]
          .filter(Boolean)
          .join(' ');
        return `${prefix} ${message}${detail}`.trim();
      })
      .join('\n');

    const requestId = copyRequestIdRef.current + 1;
    copyRequestIdRef.current = requestId;
    clearCopyTimer();

    let ok = false;
    try {
      const result = await copyTextWithFallback(text);
      ok = Boolean(result.ok);
    } catch {
      ok = false;
    }

    if (!isMountedRef.current || copyRequestIdRef.current !== requestId) {
      return;
    }

    setCopyState(ok ? 'copied' : 'error');
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      if (isMountedRef.current && copyRequestIdRef.current === requestId) {
        setCopyState('idle');
      }
    }, 2200);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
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

    const currentIndex = LOG_FILTER_ORDER.indexOf(filterMode);
    const nextIndex = getNextMenuFocusIndex(
      currentIndex,
      mappedKey,
      LOG_FILTER_ORDER.length
    );
    if (nextIndex === null) return;
    e.preventDefault();
    handleSelectFilter(LOG_FILTER_ORDER[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  const panelId = `${baseId}-panel`;
  const headingId = `${baseId}-heading`;
  const feedId = `${baseId}-feed`;
  const allTabId = `${baseId}-tab-all`;
  const issuesTabId = `${baseId}-tab-issues`;
  const activeTabId = filterMode === 'issues' ? issuesTabId : allTabId;

  const statusAnnouncement =
    actionNotice ||
    (copyState === 'copied'
      ? 'Diagnostic trace copied to clipboard.'
      : copyState === 'error'
        ? 'Could not copy diagnostic trace.'
        : '');

  return (
    <section
      aria-labelledby={headingId}
      className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Terminal
            size={18}
            aria-hidden="true"
            className="text-violet-700 dark:text-violet-400 shrink-0"
          />
          <div className="min-w-0">
            <h2
              id={headingId}
              className="text-base font-bold text-[#140f1f] dark:text-white break-words"
            >
              Upload Diagnostic Logs
            </h2>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums mt-0.5 break-words">
              Status: {statusLabel} · {safeLogs.length} Event
              {safeLogs.length === 1 ? '' : 's'}
              {issueLogs.length > 0
                ? ` · ${issueLogs.length} Issue${issueLogs.length === 1 ? '' : 's'}`
                : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls={panelId}
          className="rounded-md px-1 py-0.5 text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <span>{expanded ? 'Collapse' : 'Expand'}</span>
          {expanded ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusAnnouncement}
      </div>

      {expanded && (
        <div id={panelId} className="space-y-4">
          {safeLogs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter diagnostic logs"
                onKeyDown={handleTabKeyDown}
                className="inline-flex flex-wrap max-w-full items-center gap-1 p-1 rounded-lg bg-[#f3effb] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f]"
              >
                <button
                  ref={(el) => {
                    tabRefs.current[0] = el;
                  }}
                  id={allTabId}
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'all'}
                  aria-controls={feedId}
                  tabIndex={filterMode === 'all' ? 0 : -1}
                  onClick={() => handleSelectFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer tabular-nums whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    filterMode === 'all'
                      ? 'bg-white dark:bg-black text-[#140f1f] dark:text-white shadow-sm'
                      : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  All ({safeLogs.length})
                </button>
                <button
                  ref={(el) => {
                    tabRefs.current[1] = el;
                  }}
                  id={issuesTabId}
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'issues'}
                  aria-controls={feedId}
                  tabIndex={filterMode === 'issues' ? 0 : -1}
                  onClick={() => handleSelectFilter('issues')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer tabular-nums whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    filterMode === 'issues'
                      ? 'bg-white dark:bg-black text-[#140f1f] dark:text-white shadow-sm'
                      : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  Errors &amp; Notices ({issueLogs.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={visibleLogs.length === 0}
                  className={`rounded-md px-1 py-0.5 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    copyState === 'error'
                      ? 'text-rose-700 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-300'
                      : 'text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white'
                  }`}
                >
                  <Copy size={13} aria-hidden="true" />
                  <span>
                    {copyState === 'copied'
                      ? 'Copied'
                      : copyState === 'error'
                        ? 'Copy failed'
                        : 'Copy Trace'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={parsing}
                  className="rounded-md px-1 py-0.5 text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}

          <div
            id={feedId}
            ref={scrollRef}
            role={safeLogs.length > 0 ? 'tabpanel' : undefined}
            aria-labelledby={safeLogs.length > 0 ? activeTabId : undefined}
            aria-live={parsing ? 'polite' : 'off'}
            tabIndex={visibleLogs.length > 0 ? 0 : undefined}
            className="max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-black/80 border border-[#e4ddf5] dark:border-[#26193f] divide-y divide-[#e4ddf5]/70 dark:divide-[#26193f]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {visibleLogs.length === 0 ? (
              <div className="p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
                {safeLogs.length === 0
                  ? 'No upload events yet. Upload a PDF, DOCX, or TXT file above to inspect validation, signature checks, timing, and error traces.'
                  : 'No warnings or errors recorded in the current upload trace.'}
              </div>
            ) : (
              <ul className="divide-y divide-[#e4ddf5]/70 dark:divide-[#26193f]/70">
                {visibleLogs.map((entry, idx) => {
                  const stageText =
                    typeof entry.stage === 'string' && entry.stage.trim()
                      ? entry.stage.trim()
                      : 'EVENT';
                  const levelText =
                    typeof entry.level === 'string' && entry.level.trim()
                      ? entry.level.trim().toUpperCase()
                      : 'INFO';
                  const timestampText =
                    typeof entry.timestamp === 'string'
                      ? entry.timestamp.trim()
                      : '';
                  const messageText =
                    typeof entry.message === 'string' ? entry.message.trim() : '';
                  const detailText =
                    typeof entry.detail === 'string' ? entry.detail.trim() : '';
                  return (
                    <li
                      key={entry.id || `${idx}-${stageText}`}
                      className="px-3.5 py-2.5 text-xs space-y-1 min-w-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {entry.level === 'error' ? (
                            <AlertCircle
                              size={13}
                              aria-hidden="true"
                              className="text-rose-600 dark:text-rose-400 shrink-0"
                            />
                          ) : entry.level === 'warn' ? (
                            <AlertTriangle
                              size={13}
                              aria-hidden="true"
                              className="text-amber-600 dark:text-amber-400 shrink-0"
                            />
                          ) : entry.level === 'success' ? (
                            <CheckCircle2
                              size={13}
                              aria-hidden="true"
                              className="text-emerald-600 dark:text-emerald-400 shrink-0"
                            />
                          ) : (
                            <Terminal
                              size={13}
                              aria-hidden="true"
                              className="text-violet-700 dark:text-violet-400 shrink-0"
                            />
                          )}
                          <span className="font-mono font-semibold text-[#140f1f] dark:text-white truncate">
                            {stageText}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#5a5170] dark:text-[#a69cbe] tabular-nums shrink-0">
                          {timestampText
                            ? `${levelText} · ${timestampText}`
                            : levelText}
                        </span>
                      </div>
                      {messageText && (
                        <p className="text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                          {messageText}
                        </p>
                      )}
                      {detailText && (
                        <p className="font-mono text-[11px] text-[#5a5170] dark:text-[#a69cbe] break-words">
                          {detailText}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <p className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
            Only file metadata, signature validation, timings, and safe error
            codes are logged locally—raw resume contents and API secrets are
            never recorded.
          </p>
        </div>
      )}
    </section>
  );
}
