import React, { useEffect, useRef, useState } from 'react';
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
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs.length, expanded]);

  const handleCopy = async () => {
    if (logs.length === 0) return;
    const text = logs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.stage}] ${l.message}${l.detail ? ` — ${l.detail}` : ''}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write unavailable in restricted context
    }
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
          className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{expanded ? 'Collapse' : 'Expand'}</span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {expanded && (
        <>
          {logs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter diagnostic logs"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#f3effb] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'all'}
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
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'issues'}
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
                  className="text-xs font-medium text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy size={13} />
                  <span>{copied ? 'Copied' : 'Copy Trace'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClear}
                  className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 size={13} />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}

          <div
            ref={scrollRef}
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
        </>
      )}
    </section>
  );
}
