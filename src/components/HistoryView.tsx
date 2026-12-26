import React, { useMemo, useRef, useState, useEffect } from 'react';
import { InterviewConfig, PastSession, User, ViewState } from '../types';
import {
  HistoryReadinessFilter,
  HistorySortMode,
  buildHistoryCsv,
  buildMarkdownSessionReport,
  clampScore,
  computeCompetencyAverages,
  filterAndSortPastSessions,
  formatSafeSessionDate,
  removePastSessionsFromUser,
} from '../lib/prepAnalytics';
import { sanitizeDownloadFilename } from '../lib/shareCodec';
import { isComposingShortcutEvent } from '../lib/keyboardShortcuts';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  Building2,
  Calendar,
  Download,
  X,
  Target,
  CheckCircle2,
  FileText,
  Search,
  Activity,
  PlayCircle,
  Trash2,
} from 'lucide-react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface HistoryViewProps {
  user: User;
  onNavigate: (v: ViewState) => void;
  onUpdateUser?: (updatedUser: User) => void | Promise<void>;
  onPracticeSession?: (prefill: Partial<InterviewConfig>) => void;
}

export function HistoryView({
  user,
  onNavigate,
  onUpdateUser,
  onPracticeSession,
}: HistoryViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [selectedSession, setSelectedSession] = useState<PastSession | null>(
    null
  );
  const [query, setQuery] = useState('');
  const [readinessFilter, setReadinessFilter] =
    useState<HistoryReadinessFilter>('all');
  const [sortMode, setSortMode] = useState<HistorySortMode>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmModalDelete, setConfirmModalDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isDeletingRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeModalButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const skipRestoreFocusRef = useRef(false);
  const confirmModalDeleteRef = useRef(confirmModalDelete);
  confirmModalDeleteRef.current = confirmModalDelete;
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const revokeTimersRef = useRef<Map<number, string>>(new Map());

  const pastSessions = useMemo(
    () => user.pastSessions || [],
    [user.pastSessions]
  );

  useEffect(() => {
    skipRestoreFocusRef.current = true;
    setSelectedSession(null);
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
    setConfirmModalDelete(false);
    setQuery('');
    setReadinessFilter('all');
    setSortMode('newest');
  }, [user.id]);

  useEffect(() => {
    const timers = revokeTimersRef.current;
    return () => {
      timers.forEach((url, id) => {
        window.clearTimeout(id);
        URL.revokeObjectURL(url);
      });
      timers.clear();
    };
  }, []);

  const isModalOpen = selectedSession !== null;
  useEffect(() => {
    setConfirmModalDelete(false);
  }, [selectedSession?.id]);

  useEffect(() => {
    if (!isModalOpen) return;

    skipRestoreFocusRef.current = false;
    previousFocusRef.current =
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            closeModalButtonRef.current?.focus();
          })
        : null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isComposingShortcutEvent(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmModalDeleteRef.current) {
          setConfirmModalDelete(false);
        } else {
          setSelectedSession(null);
        }
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (
        !skipRestoreFocusRef.current &&
        previousFocusRef.current &&
        previousFocusRef.current.isConnected
      ) {
        previousFocusRef.current.focus();
      }
      previousFocusRef.current = null;
      skipRestoreFocusRef.current = false;
    };
  }, [isModalOpen]);

  // Prune stale selections and close detail modal if sessions list shrinks
  useEffect(() => {
    const validIds = new Set(pastSessions.map((s) => s.id));
    const current = selectedIdsRef.current;
    if (current.size > 0) {
      let changed = false;
      const next = new Set<string>();
      for (const id of current) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      if (changed) {
        setSelectedIds(next);
        setConfirmBulkDelete(false);
      }
    }
    setSelectedSession((curr) => (curr && !validIds.has(curr.id) ? null : curr));
  }, [pastSessions]);

  const filteredSessions = useMemo(
    () =>
      filterAndSortPastSessions(pastSessions, {
        query,
        readiness: readinessFilter,
        sort: sortMode,
      }),
    [pastSessions, query, readinessFilter, sortMode]
  );

  const analytics = useMemo(
    () => computeCompetencyAverages(pastSessions),
    [pastSessions]
  );

  const bestScore = useMemo(() => {
    if (pastSessions.length === 0) return 0;
    return pastSessions.reduce((max, s) => Math.max(max, s.score || 0), 0);
  }, [pastSessions]);

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-700 dark:text-emerald-400';
    if (score >= 60) return 'text-violet-700 dark:text-violet-400';
    return 'text-rose-700 dark:text-rose-400';
  };

  const getProbColor = (prob: string) => {
    if (prob === 'Highly Likely' || prob === 'High') {
      return 'text-emerald-700 dark:text-emerald-400';
    }
    if (prob === 'Possible' || prob === 'Moderate') {
      return 'text-violet-700 dark:text-violet-400';
    }
    return 'text-rose-700 dark:text-rose-400';
  };

  const triggerBlobDownload = (content: string, mimeType: string, filename: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    const timerId = window.setTimeout(() => {
      revokeTimersRef.current.delete(timerId);
      URL.revokeObjectURL(url);
    }, 1000);
    revokeTimersRef.current.set(timerId, url);
  };

  const handleExportCSV = () => {
    if (!filteredSessions.length) return;
    triggerBlobDownload(
      buildHistoryCsv(filteredSessions),
      'text/csv;charset=utf-8;',
      'interview_history.csv'
    );
  };

  const toggleSelectSession = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setConfirmBulkDelete(false);
    setSelectedIds(new Set(filteredSessions.map((s) => s.id)));
  };

  const handleClearSelection = () => {
    setConfirmBulkDelete(false);
    setSelectedIds(new Set());
  };

  const handleDeleteIds = async (ids: ReadonlySet<string> | string[]) => {
    if (!onUpdateUser || isDeletingRef.current) return;
    const nextUser = removePastSessionsFromUser(user, ids);
    if (!nextUser) return;
    isDeletingRef.current = true;
    setIsDeleting(true);
    try {
      await onUpdateUser(nextUser);
      setConfirmBulkDelete(false);
      setConfirmModalDelete(false);
      setSelectedIds(new Set());
      const removeSet = ids instanceof Set ? ids : new Set(ids);
      if (selectedSession && removeSet.has(selectedSession.id)) {
        skipRestoreFocusRef.current = true;
        setSelectedSession(null);
      }
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  };

  const handleExportMarkdown = (session: PastSession) => {
    triggerBlobDownload(
      buildMarkdownSessionReport(session),
      'text/markdown;charset=utf-8;',
      `${sanitizeDownloadFilename(session.company, 'session')}-${sanitizeDownloadFilename(session.role, 'brief')}.md`
    );
  };

  const handlePracticeWeakestFromSession = (session: PastSession) => {
    const focus =
      session.studyTopics?.slice(0, 3).join(', ') ||
      session.improvements?.slice(0, 2).join('; ') ||
      'Deep trade-offs and edge-case verification';
    skipRestoreFocusRef.current = true;
    setSelectedSession(null);
    if (onPracticeSession) {
      onPracticeSession({
        company: session.company,
        role: session.role,
        difficulty: session.score >= 80 ? 'Hard' : 'Medium',
        focusTopics: focus,
      });
    } else {
      onNavigate('setup');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div>
          <p className="text-xs font-medium text-violet-700 dark:text-violet-400 mb-1.5">
            Encrypted Performance Log
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-[#140f1f] dark:text-white">
            Interview History
          </h1>
          <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
            Inspect past mock sessions, resume-grounded breakdowns, and score
            progression.
          </p>
        </div>
        {filteredSessions.length > 0 && (
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-2 bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] text-violet-700 dark:text-violet-300 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors border border-violet-500/40 cursor-pointer whitespace-nowrap self-start md:self-auto"
          >
            <Download size={15} aria-hidden="true" />
            <span>
              {filteredSessions.length < pastSessions.length
                ? `Export Filtered CSV (${filteredSessions.length})`
                : 'Export CSV'}
            </span>
          </button>
        )}
      </div>

      {pastSessions.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="amoled-surface rounded-2xl p-4">
              <div className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                Archived Rounds
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#140f1f] dark:text-white mt-0.5">
                {pastSessions.length}
              </div>
            </div>
            <div className="amoled-surface rounded-2xl p-4">
              <div className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                Peak Readiness Score
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {bestScore}%
              </div>
            </div>
            <div className="amoled-surface rounded-2xl p-4">
              <div className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                Top Focus Area
              </div>
              <div className="text-sm font-bold text-violet-700 dark:text-violet-300 mt-1 truncate">
                {analytics.weakest
                  ? `${analytics.weakest.label} (${analytics.weakest.score}%)`
                  : analytics.recurringTopics[0] || 'Keep practicing to detect patterns'}
              </div>
            </div>
          </div>

          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                size={16}
                aria-hidden="true"
                className="absolute left-4 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe]"
              />
              <input
                type="text"
                aria-label="Filter interview history"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Escape' &&
                    query &&
                    !isComposingShortcutEvent(e.nativeEvent)
                  ) {
                    e.stopPropagation();
                    setQuery('');
                  }
                }}
                placeholder="Filter by company, role, topic, or resume filename..."
                className="w-full bg-white dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-3 pl-11 pr-4 text-sm text-[#140f1f] dark:text-white placeholder:text-[#5a5170] dark:placeholder:text-[#a69cbe] focus:ring-2 focus:ring-violet-500 outline-none"
              />
            </div>

            <select
              aria-label="Filter by readiness band"
              value={readinessFilter}
              onChange={(e) =>
                setReadinessFilter(e.target.value as HistoryReadinessFilter)
              }
              className="bg-white dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-3 px-3.5 text-xs font-semibold text-[#140f1f] dark:text-white focus:ring-2 focus:ring-violet-500 outline-none cursor-pointer"
            >
              <option value="all">All Readiness</option>
              <option value="strong">Strong (80%+)</option>
              <option value="moderate">Moderate (60–79%)</option>
              <option value="needs-work">Needs Practice (&lt;60%)</option>
            </select>

            <select
              aria-label="Sort interview history"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as HistorySortMode)}
              className="bg-white dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-3 px-3.5 text-xs font-semibold text-[#140f1f] dark:text-white focus:ring-2 focus:ring-violet-500 outline-none cursor-pointer"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="highest">Highest Score</option>
              <option value="lowest">Lowest Score</option>
            </select>
          </div>

          {(query || readinessFilter !== 'all') && (
            <div className="flex items-center justify-between gap-3 text-xs text-[#5a5170] dark:text-[#a69cbe]">
              <span role="status" className="font-mono tabular-nums">
                Showing {filteredSessions.length} of {pastSessions.length} sessions
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setReadinessFilter('all');
                }}
                className="font-semibold text-violet-700 dark:text-violet-300 hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          )}

          {onUpdateUser && selectedIds.size > 0 && (
            <div className="amoled-surface rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border border-violet-500/40">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span
                  role="status"
                  className="font-semibold text-[#140f1f] dark:text-white"
                >
                  {selectedIds.size} selected
                </span>
                {filteredSessions.length > 0 &&
                  selectedIds.size < filteredSessions.length && (
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleSelectAllFiltered}
                      className="text-violet-700 dark:text-violet-300 font-semibold hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      Select all {filteredSessions.length} shown
                    </button>
                  )}
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleClearSelection}
                  className="text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white disabled:opacity-50 cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <div className="flex items-center gap-2">
                {!confirmBulkDelete ? (
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => setConfirmBulkDelete(true)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Delete Selected ({selectedIds.size})</span>
                  </button>
                ) : (
                  <>
                    <span
                      role="alert"
                      className="text-xs text-rose-700 dark:text-rose-300 font-medium"
                    >
                      Permanently remove {selectedIds.size} archived{' '}
                      {selectedIds.size === 1 ? 'session' : 'sessions'}?
                    </span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => handleDeleteIds(selectedIds)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmBulkDelete(false)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] text-xs disabled:opacity-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {pastSessions.length === 0 ? (
        <div className="amoled-surface rounded-2xl p-12 text-center">
          <div className="w-16 h-16 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-2xl flex items-center justify-center mx-auto mb-5 text-violet-700 dark:text-violet-400">
            <Activity size={28} aria-hidden="true" />
          </div>
          <h3 className="text-xl font-bold text-[#140f1f] dark:text-white mb-2">
            No completed interviews yet
          </h3>
          <p className="text-sm text-[#5a5170] dark:text-[#a69cbe] max-w-md mx-auto mb-7">
            Your AES-256-GCM encrypted interview archive will appear here as
            soon as you finish your first mock session.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className="amoled-btn-primary text-white px-6 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer"
          >
            Start Your First Interview
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSessions.map((session, i) => (
            <motion.div
              key={session.id || i}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={prefersReducedMotion ? { duration: 0 } : { delay: Math.min(i, 8) * 0.03 }}
              className={`amoled-surface rounded-2xl p-5 flex items-center gap-4 hover:border-violet-500/50 transition-colors ${
                selectedIds.has(session.id)
                  ? 'border-violet-500/60 bg-violet-500/5'
                  : ''
              }`}
            >
              {onUpdateUser && (
                <input
                  type="checkbox"
                  checked={selectedIds.has(session.id)}
                  onChange={() => toggleSelectSession(session.id)}
                  aria-label={`Select session ${session.company} ${session.role}`}
                  className="w-4 h-4 rounded border-[#e4ddf5] dark:border-[#3b2c5c] text-violet-600 focus:ring-violet-500 cursor-pointer shrink-0"
                />
              )}
              <button
                type="button"
                onClick={() => setSelectedSession(session)}
                className="flex-1 min-w-0 text-left flex flex-col md:flex-row gap-5 justify-between items-start md:items-center cursor-pointer"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-11 h-11 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl flex items-center justify-center text-violet-700 dark:text-violet-400 shrink-0">
                    <Building2 size={20} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#140f1f] dark:text-white truncate">
                      {session.company}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe] mt-1">
                      <span>{session.role}</span>
                      {session.resumeUsed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-violet-700 dark:text-violet-300">
                            Resume: {session.resumeUsed}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between md:justify-end gap-6 w-full md:w-auto pt-3 md:pt-0 border-t md:border-t-0 border-[#e4ddf5] dark:border-[#26193f]">
                  <div className="text-left md:text-right">
                    <div className="flex items-center gap-1.5 text-xs text-[#362f47] dark:text-[#d8d0ea] font-mono tabular-nums">
                      <Calendar
                        size={13}
                        aria-hidden="true"
                        className="text-[#5a5170] dark:text-[#a69cbe]"
                      />
                      <span>
                        {formatSafeSessionDate(session.date, {
                          fallback: 'Unknown Date',
                        })}
                      </span>
                    </div>
                    <div
                      className={`text-xs font-semibold mt-1 ${getProbColor(
                        session.crackProbability
                      )}`}
                    >
                      {session.crackProbability} Probability
                    </div>
                  </div>

                  <div className="h-9 w-px bg-[#e4ddf5] dark:bg-[#26193f] hidden md:block" />

                  <div className="text-right min-w-[64px]">
                    <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                      Score
                    </div>
                    <div
                      className={`text-2xl font-extrabold font-mono tabular-nums ${getScoreColor(
                        session.score
                      )}`}
                    >
                      {session.score}
                    </div>
                  </div>
                </div>
              </button>
            </motion.div>
          ))}

          {filteredSessions.length === 0 && (
            <div className="amoled-surface rounded-2xl p-8 text-center space-y-3">
              <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
                No sessions match your current filter
                {query ? ` ("${query}")` : ''}.
              </p>
              {(query || readinessFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setReadinessFilter('all');
                  }}
                  className="px-4 py-2 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-violet-700 dark:text-violet-300 hover:border-violet-500/50 cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Session Detail Modal */}
      <AnimatePresence>
        {selectedSession && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
            onClick={() => setSelectedSession(null)}
          >
            <motion.div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="history-modal-title"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 16 }}
              onClick={(e) => e.stopPropagation()}
              className="amoled-surface rounded-2xl p-6 md:p-8 max-w-2xl w-full shadow-2xl overflow-y-auto max-h-[90vh] relative custom-scrollbar"
            >
              <button
                ref={closeModalButtonRef}
                type="button"
                aria-label="Close session summary"
                onClick={() => setSelectedSession(null)}
                className="absolute top-4 right-4 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-2 rounded-lg transition-colors cursor-pointer"
              >
                <X size={18} aria-hidden="true" />
              </button>

              <div className="flex items-center gap-4 mb-6 pr-12">
                <div className="w-12 h-12 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl flex items-center justify-center text-violet-700 dark:text-violet-400 shrink-0">
                  <Building2 size={24} aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="history-modal-title"
                    className="text-2xl font-bold text-[#140f1f] dark:text-white"
                  >
                    {selectedSession.company}
                  </h2>
                  <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-0.5">
                    {selectedSession.role}
                    {selectedSession.resumeUsed
                      ? ` · Resume: ${selectedSession.resumeUsed}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
                <div className="bg-white dark:bg-black rounded-xl p-4 border border-[#e4ddf5] dark:border-[#26193f]">
                  <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mb-1">
                    Score
                  </div>
                  <div
                    className={`text-xl font-bold font-mono tabular-nums ${getScoreColor(
                      selectedSession.score
                    )}`}
                  >
                    {selectedSession.score}/100
                  </div>
                </div>
                <div className="bg-white dark:bg-black rounded-xl p-4 border border-[#e4ddf5] dark:border-[#26193f]">
                  <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mb-1">
                    Outcome
                  </div>
                  <div
                    className={`text-sm font-bold ${getProbColor(
                      selectedSession.crackProbability
                    )}`}
                  >
                    {selectedSession.crackProbability}
                  </div>
                </div>
                <div className="bg-white dark:bg-black rounded-xl p-4 border border-[#e4ddf5] dark:border-[#26193f] col-span-2">
                  <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mb-1">
                    Completed
                  </div>
                  <div className="text-sm text-[#140f1f] dark:text-[#d8d0ea] font-mono tabular-nums">
                    {formatSafeSessionDate(selectedSession.date, {
                      includeTime: true,
                      fallback: 'Unknown',
                    })}
                  </div>
                </div>
              </div>

              {selectedSession.skillScores && (
                <div className="mb-6 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-4 space-y-3">
                  <div className="text-xs font-bold text-violet-700 dark:text-violet-400">
                    Skill Dimension Breakdown
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      {
                        label: 'Technical Depth',
                        val: selectedSession.skillScores.technicalDepth,
                      },
                      {
                        label: 'Resume Alignment',
                        val: selectedSession.skillScores.resumeAlignment,
                      },
                      {
                        label: 'System Architecture',
                        val: selectedSession.skillScores.systemArchitecture,
                      },
                      {
                        label: 'Communication',
                        val: selectedSession.skillScores.communication,
                      },
                      {
                        label: 'Problem Solving',
                        val: selectedSession.skillScores.problemSolving,
                      },
                    ].map((s) => {
                      const pct = clampScore(Math.round(Number(s.val) || 0));
                      return (
                        <div key={s.label} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-[#362f47] dark:text-[#d8d0ea]">
                              {s.label}
                            </span>
                            <span className="font-mono tabular-nums text-violet-700 dark:text-violet-300">
                              {pct}%
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={s.label}
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="h-1.5 bg-[#f2ecfc] dark:bg-[#140e24] rounded-full overflow-hidden"
                          >
                            <div
                              className="h-full bg-gradient-to-r from-violet-600 to-purple-500 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-5">
                <div>
                  <h3 className="text-sm font-bold text-[#140f1f] dark:text-white mb-2 flex items-center gap-2">
                    <FileText
                      size={15}
                      aria-hidden="true"
                      className="text-violet-700 dark:text-violet-400"
                    />
                    <span>Executive Summary</span>
                  </h3>
                  <div className="bg-white dark:bg-black p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f]">
                    <p className="text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                      {selectedSession.overallSummary ||
                        'Summary details are not available for this session.'}
                    </p>
                  </div>
                </div>

                {selectedSession.improvements &&
                  selectedSession.improvements.length > 0 && (
                    <div>
                      <h3 className="text-sm flex items-center gap-2 font-bold text-violet-700 dark:text-purple-400 mb-2">
                        <Target size={15} aria-hidden="true" />
                        <span>Priority Improvements</span>
                      </h3>
                      <ul className="space-y-2 text-xs text-[#362f47] dark:text-[#d8d0ea] bg-white dark:bg-black p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f]">
                        {selectedSession.improvements.map((item, idx) => (
                          <li key={idx} className="flex gap-2.5">
                            <span className="text-violet-700 dark:text-violet-400 font-bold">
                              •
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                {selectedSession.studyTopics &&
                  selectedSession.studyTopics.length > 0 && (
                    <div>
                      <h3 className="text-sm flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-400 mb-2">
                        <CheckCircle2 size={15} aria-hidden="true" />
                        <span>Recommended Study Topics</span>
                      </h3>
                      <ul className="space-y-2 text-xs text-[#362f47] dark:text-[#d8d0ea] bg-white dark:bg-black p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f]">
                        {selectedSession.studyTopics.map((item, idx) => (
                          <li key={idx} className="flex gap-2.5">
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                              •
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-6 mt-6 border-t border-[#e4ddf5] dark:border-[#26193f]">
                <div>
                  {onUpdateUser && (
                    !confirmModalDelete ? (
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmModalDelete(true)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-700 dark:text-rose-300 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Remove Session</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleDeleteIds([selectedSession.id])}
                          className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isDeleting ? 'Removing...' : 'Confirm Remove'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmModalDelete(false)}
                          className="px-3 py-2 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black text-xs text-[#362f47] dark:text-[#d8d0ea] disabled:opacity-50 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleExportMarkdown(selectedSession)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] text-xs font-semibold text-[#140f1f] dark:text-[#d8d0ea] cursor-pointer"
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>Export Markdown Brief</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handlePracticeWeakestFromSession(selectedSession)
                    }
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl amoled-btn-primary text-white text-xs font-bold cursor-pointer"
                  >
                    <PlayCircle size={14} aria-hidden="true" />
                    <span>Practice Weakest Area</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
