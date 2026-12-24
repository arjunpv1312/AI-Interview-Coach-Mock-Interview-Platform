import React, { useEffect, useRef, useState } from 'react';
import { copyTextWithFallback } from '../lib/shareCodec';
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
  const [expanded, setExpanded] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'issues'>('all');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const scrollRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const issueLogs = logs.filter(
    (entry) => entry.level === 'error' || entry.level === 'warn'
  );
  const visibleLogs = filterMode === 'issues' ? issueLogs : logs;

  const latest = logs[logs.length - 1];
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

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearCopyTimer();
    };
  }, []);

  useEffect(() => {
    if (logs.length === 0) {
      clearCopyTimer();
      setCopyState('idle');
      setFilterMode('all');
    }
  }, [logs.length]);

  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleLogs.length, expanded]);

  const handleCopy = async () => {
    if (visibleLogs.length === 0) return;
    const text = visibleLogs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.stage}] ${l.message}${l.detail ? ` — ${l.detail}` : ''}`
      )
      .join('\n');
    clearCopyTimer();
    const result = await copyTextWithFallback(text);
    if (!isMountedRef.current) return;
    setCopyState(result.ok ? 'copied' : 'error');
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      if (isMountedRef.current) {
        setCopyState('idle');
      }
    }, 2200);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const order: Array<'all' | 'issues'> = ['all', 'issues'];
    const currentIndex = order.indexOf(filterMode);
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (currentIndex + 1) % order.length;
    else if (e.key === 'ArrowLeft')
      nextIndex = (currentIndex - 1 + order.length) % order.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = order.length - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    setFilterMode(order[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <section
      aria-label="Resume upload diagnostic logs"
      className="amoled-surface rounded-2xl p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Terminal
            size={18}
            className="text-violet-700 dark:text-violet-400 shrink-0"
          />
          <div>
            <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
              Upload Diagnostic Logs
            </h2>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums mt-0.5">
              Status: {statusLabel} · {logs.length} Event
              {logs.length === 1 ? '' : 's'}
              {issueLogs.length > 0 ? ` · ${issueLogs.length} Issue(s)` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls="resume-diagnostic-logs-panel"
          className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{expanded ? 'Collapse' : 'Expand'}</span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {expanded && (
        <div id="resume-diagnostic-logs-panel" className="space-y-4">
          {logs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter diagnostic logs"
                onKeyDown={handleTabKeyDown}
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#f3effb] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f]"
              >
                <button
                  ref={(el) => {
                    tabRefs.current[0] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'all'}
                  aria-controls="resume-diagnostic-logs-feed"
                  tabIndex={filterMode === 'all' ? 0 : -1}
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer tabular-nums whitespace-nowrap ${
                    filterMode === 'all'
                      ? 'bg-white dark:bg-black text-[#140f1f] dark:text-white shadow-sm'
                      : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  All ({logs.length})
                </button>
                <button
                  ref={(el) => {
                    tabRefs.current[1] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'issues'}
                  aria-controls="resume-diagnostic-logs-feed"
                  tabIndex={filterMode === 'issues' ? 0 : -1}
                  onClick={() => setFilterMode('issues')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer tabular-nums whitespace-nowrap ${
                    filterMode === 'issues'
                      ? 'bg-white dark:bg-black text-[#140f1f] dark:text-white shadow-sm'
                      : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  Errors &amp; Notices ({issueLogs.length})
                </button>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={visibleLogs.length === 0}
                  className="text-xs font-medium text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer whitespace-nowrap"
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
                  onClick={onClear}
                  disabled={parsing}
                  className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}

          <div
            id="resume-diagnostic-logs-feed"
            ref={scrollRef}
            role={logs.length > 0 ? 'tabpanel' : undefined}
            aria-live="polite"
            className="max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-black/80 border border-[#e4ddf5] dark:border-[#26193f] divide-y divide-[#e4ddf5]/70 dark:divide-[#26193f]/70"
          >
            {visibleLogs.length === 0 ? (
              <div className="p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                {logs.length === 0
                  ? 'No upload events yet. Upload a PDF, DOCX, or TXT file above to inspect validation, signature checks, timing, and error traces.'
                  : 'No warnings or errors recorded in the current upload trace.'}
              </div>
            ) : (
              visibleLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="px-3.5 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {entry.level === 'error' ? (
                        <AlertCircle
                          size={13}
                          className="text-rose-600 dark:text-rose-400 shrink-0"
                        />
                      ) : entry.level === 'warn' ? (
                        <AlertTriangle
                          size={13}
                          className="text-amber-600 dark:text-amber-400 shrink-0"
                        />
                      ) : entry.level === 'success' ? (
                        <CheckCircle2
                          size={13}
                          className="text-emerald-600 dark:text-emerald-400 shrink-0"
                        />
                      ) : (
                        <Terminal
                          size={13}
                          className="text-violet-700 dark:text-violet-400 shrink-0"
                        />
                      )}
                      <span className="font-mono font-semibold text-[#140f1f] dark:text-white truncate">
                        {entry.stage}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#5a5170] dark:text-[#a69cbe] tabular-nums shrink-0">
                      {entry.level.toUpperCase()} · {entry.timestamp}
                    </span>
                  </div>
                  <p className="text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                    {entry.message}
                  </p>
                  {entry.detail && (
                    <p className="font-mono text-[11px] text-[#5a5170] dark:text-[#a69cbe] break-words">
                      {entry.detail}
                    </p>
                  )}
                </div>
              ))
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
