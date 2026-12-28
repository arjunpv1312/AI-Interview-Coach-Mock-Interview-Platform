import React, { useEffect, useMemo, useRef, useState } from 'react';
import { mockQuestions, COMPANIES, ROLES } from '../data';
import { User, InterviewConfig, ExperienceTier, ViewState } from '../types';
import { normalizeQuestionNotes } from '../lib/CryptoVault';
import { getCompanyPlaybook } from '../lib/interviewPlaybooks';
import {
  buildQuestionLaunchPrefill,
  filterBankQuestions,
  getBookmarkedCountInBank,
  pickNextRandomQuestion,
} from '../lib/questionBank';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  Search,
  BookmarkPlus,
  BookmarkCheck,
  PlayCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Shuffle,
  RotateCcw,
  X,
} from 'lucide-react';

const MAX_OUTLINE_CHARS = 1500;

interface QuestionBankViewProps {
  user?: User | null;
  onNavigate: (v: ViewState) => void;
  onUpdateUser?: (props: Partial<User>) => void;
  onPracticeQuestion?: (prefill: Partial<InterviewConfig>) => void;
}

export function QuestionBankView({
  user,
  onNavigate,
  onUpdateUser,
  onPracticeQuestion,
}: QuestionBankViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCompany, setFilterCompany] = useState('');
  const [filterRole, setFilterRole] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterDiff, setFilterDiff] = useState('');
  const [filterLevel, setFilterLevel] = useState<'' | ExperienceTier>('');
  const [activeTab, setActiveTab] = useState<'all' | 'saved'>('all');
  const [expandedTipsId, setExpandedTipsId] = useState<string | null>(null);
  const [outlineNotes, setOutlineNotes] = useState<Record<string, string>>(
    () => user?.questionNotes ?? {}
  );
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestNotesRef = useRef<Record<string, string>>(outlineNotes);
  latestNotesRef.current = outlineNotes;
  const onUpdateUserRef = useRef(onUpdateUser);
  onUpdateUserRef.current = onUpdateUser;
  const userIdRef = useRef<string | undefined>(user?.id);
  const lastDrillIdRef = useRef<string | null>(null);
  const tabRefs = useRef<Partial<Record<'all' | 'saved', HTMLButtonElement | null>>>({});
  const prepButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const incomingNotes = user?.questionNotes ?? {};
    if (userIdRef.current !== user?.id) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      userIdRef.current = user?.id;
      lastDrillIdRef.current = null;
      latestNotesRef.current = incomingNotes;
      setOutlineNotes(incomingNotes);
      setSavingQuestionId(null);
      setActionError(null);
      setExpandedTipsId(null);
      return;
    }

    // Resync external updates (e.g. vault backup import) when no local debounce edit is pending.
    if (saveTimerRef.current === null) {
      const currentNorm = normalizeQuestionNotes(latestNotesRef.current) ?? {};
      const incomingNorm = normalizeQuestionNotes(incomingNotes) ?? {};
      if (JSON.stringify(currentNorm) !== JSON.stringify(incomingNorm)) {
        latestNotesRef.current = incomingNotes;
        setOutlineNotes(incomingNotes);
      }
    }
  }, [user?.id, user?.questionNotes]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        if (onUpdateUserRef.current) {
          try {
            onUpdateUserRef.current({
              questionNotes: normalizeQuestionNotes(latestNotesRef.current) ?? {},
            });
          } catch {
            // Avoid throwing during unmount cleanup.
          }
        }
      }
    };
  }, []);

  const persistOutlineNotes = (nextNotes: Record<string, string>) => {
    if (!onUpdateUserRef.current) return;
    try {
      const normalized = normalizeQuestionNotes(nextNotes) ?? {};
      onUpdateUserRef.current({ questionNotes: normalized });
      setActionError(null);
    } catch {
      setActionError('Could not save your approach outline. Please try again.');
    } finally {
      setSavingQuestionId(null);
    }
  };

  const handleOutlineChange = (questionId: string, value: string) => {
    const nextNotes = {
      ...latestNotesRef.current,
      [questionId]: value.slice(0, MAX_OUTLINE_CHARS),
    };
    latestNotesRef.current = nextNotes;
    setOutlineNotes(nextNotes);
    setActionError(null);
    if (!onUpdateUserRef.current) return;
    setSavingQuestionId(questionId);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      persistOutlineNotes(latestNotesRef.current);
    }, 450);
  };

  const flushOutlineNotes = () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      persistOutlineNotes(latestNotesRef.current);
    }
  };

  const bookmarkedIds = useMemo(
    () => (Array.isArray(user?.bookmarkedQuestionIds) ? user.bookmarkedQuestionIds : []),
    [user?.bookmarkedQuestionIds]
  );
  const savedInBankCount = useMemo(
    () => getBookmarkedCountInBank(mockQuestions, bookmarkedIds),
    [bookmarkedIds]
  );

  const toggleBookmark = (id: string) => {
    if (!onUpdateUser) return;
    try {
      const exists = bookmarkedIds.includes(id);
      const updated = exists
        ? bookmarkedIds.filter((item) => item !== id)
        : [...bookmarkedIds, id];
      onUpdateUser({ bookmarkedQuestionIds: updated });
      setActionError(null);
    } catch {
      setActionError('Could not update bookmark. Please try again.');
    }
  };

  const filtered = useMemo(
    () =>
      filterBankQuestions(mockQuestions, {
        tab: activeTab,
        bookmarkedIds,
        searchTerm,
        company: filterCompany,
        role: filterRole,
        category: filterCategory,
        difficulty: filterDiff,
        level: filterLevel,
      }),
    [
      activeTab,
      bookmarkedIds,
      searchTerm,
      filterCompany,
      filterRole,
      filterCategory,
      filterDiff,
      filterLevel,
    ]
  );

  const hasActiveFilters = Boolean(
    searchTerm ||
      filterCompany ||
      filterRole ||
      filterCategory ||
      filterDiff ||
      filterLevel
  );

  const clearFilters = () => {
    setSearchTerm('');
    setFilterCompany('');
    setFilterRole('');
    setFilterCategory('');
    setFilterDiff('');
    setFilterLevel('');
  };

  const toggleExpandedTips = (questionId: string) => {
    if (expandedTipsId === questionId) {
      flushOutlineNotes();
      setExpandedTipsId(null);
      return;
    }
    if (expandedTipsId !== null) {
      flushOutlineNotes();
    }
    setExpandedTipsId(questionId);
  };

  const TAB_ORDER: readonly ('all' | 'saved')[] = ['all', 'saved'];

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    currentTab: 'all' | 'saved'
  ) => {
    if (
      e.nativeEvent.repeat ||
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
          : e.key === 'Home' || e.key === 'End'
            ? e.key
            : null;
    if (!mappedKey) return;

    const currentIndex = TAB_ORDER.indexOf(currentTab);
    const nextIndex = getNextMenuFocusIndex(currentIndex, mappedKey, TAB_ORDER.length);
    if (nextIndex === null) return;
    const nextTab = TAB_ORDER[nextIndex];
    e.preventDefault();
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const launchQuestion = (q: (typeof mockQuestions)[number]) => {
    flushOutlineNotes();
    if (onPracticeQuestion) {
      onPracticeQuestion(buildQuestionLaunchPrefill(q, latestNotesRef.current[q.id]));
    } else {
      onNavigate('setup');
    }
  };

  const handleRandomDrill = () => {
    const pool = filtered.length > 0 ? filtered : mockQuestions;
    const chosen = pickNextRandomQuestion(pool, lastDrillIdRef.current);
    if (chosen) {
      lastDrillIdRef.current = chosen.id;
      launchQuestion(chosen);
    }
  };

  const selectedPlaybook = filterCompany
    ? getCompanyPlaybook(filterCompany)
    : null;

  const getDiffColor = (diff: string) => {
    if (diff === 'Easy') return 'text-emerald-700 dark:text-emerald-400';
    if (diff === 'Medium') return 'text-violet-700 dark:text-violet-400';
    return 'text-rose-700 dark:text-rose-400';
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div>
          <p className="text-xs font-medium text-violet-700 dark:text-violet-400 mb-1.5">
            Curated Technical Scenarios
          </p>
          <h1 className="text-3xl font-bold text-[#140f1f] dark:text-white flex items-center gap-3">
            <BookOpen
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400"
              size={26}
            />
            <span>Study Question Bank</span>
          </h1>
          <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
            Bookmark high-yield prompts to your encrypted vault or launch any
            scenario directly in the live studio.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={mockQuestions.length === 0}
            onClick={handleRandomDrill}
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-violet-200 transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <Shuffle size={14} aria-hidden="true" />
            <span>Random Drill</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('simulation')}
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-violet-200 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            AI Question Generator
          </button>
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className="flex items-center gap-2 px-5 py-2.5 amoled-btn-primary text-white text-xs font-bold rounded-xl transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <PlayCircle size={16} aria-hidden="true" />
            <span>Start Mock Interview</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 border bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300"
        >
          <span>{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
            className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 shrink-0"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Filters & Segmented Tabs */}
      <div className="amoled-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Question bank views"
            className="inline-flex items-center gap-1 p-1 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl w-fit"
          >
            <button
              ref={(el) => {
                tabRefs.current.all = el;
              }}
              id="question-bank-tab-all"
              type="button"
              role="tab"
              aria-selected={activeTab === 'all'}
              aria-controls="question-bank-panel"
              tabIndex={activeTab === 'all' ? 0 : -1}
              onClick={() => setActiveTab('all')}
              onKeyDown={(e) => handleTabKeyDown(e, 'all')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                activeTab === 'all'
                  ? 'bg-violet-600 text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              All Questions ({mockQuestions.length})
            </button>
            <button
              ref={(el) => {
                tabRefs.current.saved = el;
              }}
              id="question-bank-tab-saved"
              type="button"
              role="tab"
              aria-selected={activeTab === 'saved'}
              aria-controls="question-bank-panel"
              tabIndex={activeTab === 'saved' ? 0 : -1}
              onClick={() => setActiveTab('saved')}
              onKeyDown={(e) => handleTabKeyDown(e, 'saved')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                activeTab === 'saved'
                  ? 'bg-violet-600 text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              Saved Bookmarks ({savedInBankCount})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-violet-700 dark:text-violet-300 hover:underline flex items-center gap-1 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>Clear filters</span>
              </button>
            )}
            <div
              role="status"
              className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-mono tabular-nums"
            >
              Showing {filtered.length} of {mockQuestions.length} scenarios
            </div>
          </div>
        </div>

        <div className="relative">
          <Search
            aria-hidden="true"
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe]"
            size={18}
          />
          <input
            type="text"
            aria-label="Search questions by topic, company, role, or hint"
            placeholder="Search by topic, company, role, or hint (e.g. 'Rate limiter', 'KV cache', 'Google')..."
            className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-3 pl-11 pr-4 text-sm text-[#140f1f] dark:text-white placeholder:text-[#5a5170] dark:placeholder:text-[#a69cbe] focus:ring-2 focus:ring-violet-500 outline-none"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Escape' &&
                searchTerm &&
                !e.nativeEvent.repeat &&
                !isComposingShortcutEvent(e.nativeEvent) &&
                !hasSystemModifierKey(e.nativeEvent)
              ) {
                e.stopPropagation();
                setSearchTerm('');
              }
            }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            aria-label="Filter by category"
            className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-violet-100 text-xs rounded-xl p-3 outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            <option value="">All Categories</option>
            <option value="Technical">Technical</option>
            <option value="System Design">System Design</option>
            <option value="Behavioural">Behavioural</option>
          </select>
          <select
            aria-label="Filter by company"
            className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-violet-100 text-xs rounded-xl p-3 outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
            value={filterCompany}
            onChange={(e) => setFilterCompany(e.target.value)}
          >
            <option value="">All Companies</option>
            {COMPANIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by role"
            className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-violet-100 text-xs rounded-xl p-3 outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
          >
            <option value="">All Roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by career level"
            className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-violet-100 text-xs rounded-xl p-3 outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
            value={filterLevel}
            onChange={(e) =>
              setFilterLevel(e.target.value as '' | ExperienceTier)
            }
          >
            <option value="">All Career Levels</option>
            <option value="Entry">Entry (0-1y)</option>
            <option value="Mid-Level">Mid-Level (2-4y)</option>
            <option value="Senior">Senior (5-9y)</option>
            <option value="Staff">Staff (10-16y)</option>
            <option value="Principal">Principal (17-25+y)</option>
          </select>
          <select
            aria-label="Filter by difficulty"
            className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-violet-100 text-xs rounded-xl p-3 outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
            value={filterDiff}
            onChange={(e) => setFilterDiff(e.target.value)}
          >
            <option value="">All Difficulties</option>
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
        </div>

        {selectedPlaybook && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-violet-700 dark:text-violet-300">
                {selectedPlaybook.company} Real-World Pattern ·{' '}
                {selectedPlaybook.archetype}
              </span>
            </div>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
              {selectedPlaybook.cultureSummary}
            </p>
          </div>
        )}
      </div>

      {/* Grid */}
      <div
        id="question-bank-panel"
        role="tabpanel"
        aria-labelledby={
          activeTab === 'all' ? 'question-bank-tab-all' : 'question-bank-tab-saved'
        }
        className="grid grid-cols-1 lg:grid-cols-2 gap-5"
      >
        {filtered.map((q) => {
          const isSaved = bookmarkedIds.includes(q.id);
          const isExpanded = expandedTipsId === q.id;
          const safeTips = Array.isArray(q.tips)
            ? q.tips
                .filter((tip): tip is string => typeof tip === 'string')
                .map((tip) => tip.trim())
                .filter((tip) => tip.length > 0)
            : [];
          const noteValue = outlineNotes[q.id] || '';
          const noteLen = noteValue.length;
          const rawAsked = Number(q.timesAsked);
          const safeAsked =
            Number.isFinite(rawAsked) && rawAsked > 0 ? Math.round(rawAsked) : 0;
          return (
            <div
              key={q.id}
              className="amoled-surface rounded-2xl p-6 flex flex-col justify-between gap-5 hover:border-violet-500/50 transition-colors min-w-0"
            >
              <div className="space-y-3 min-w-0">
                {/* Quiet unboxed metadata line */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-violet-700 dark:text-violet-300">
                      {q.company}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{q.role}</span>
                    {q.level && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.level}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{q.category}</span>
                  </div>
                  <span
                    className={`font-mono font-semibold ${getDiffColor(
                      q.difficulty
                    )}`}
                  >
                    {q.difficulty}
                  </span>
                </div>

                {q.cultureFocus && (
                  <div className="text-[11px] font-medium text-[#5a5170] dark:text-[#a69cbe]">
                    Culture Focus: {q.cultureFocus}
                  </div>
                )}

                <h3 className="text-base font-bold text-[#140f1f] dark:text-white leading-snug break-words">
                  {q.text}
                </h3>

                {isExpanded && (
                  <div
                    id={`prep-panel-${q.id}`}
                    className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-3"
                  >
                    {safeTips.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-purple-400">
                          <Lightbulb size={13} aria-hidden="true" />
                          <span>Interviewer Hints &amp; Key Signals</span>
                        </div>
                        <ul className="space-y-1 text-xs text-[#362f47] dark:text-[#d8d0ea]">
                          {safeTips.map((tip, idx) => (
                            <li key={idx} className="flex gap-2">
                              <span aria-hidden="true" className="text-violet-700 dark:text-violet-400">
                                •
                              </span>
                              <span className="break-words">{tip}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="space-y-1.5 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={`outline-${q.id}`}
                          className="block text-[11px] font-semibold text-[#5a5170] dark:text-[#a69cbe]"
                        >
                          Draft Your Approach Outline (carried into Practice)
                        </label>
                        {onUpdateUser && (
                          <span
                            role="status"
                            aria-live="polite"
                            className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]"
                          >
                            {savingQuestionId === q.id
                              ? 'Saving draft...'
                              : noteValue.trim()
                                ? 'Saved to encrypted profile'
                                : ''}
                          </span>
                        )}
                      </div>
                      <textarea
                        id={`outline-${q.id}`}
                        aria-describedby={`outline-meta-${q.id}`}
                        rows={2}
                        maxLength={MAX_OUTLINE_CHARS}
                        value={noteValue}
                        onChange={(e) =>
                          handleOutlineChange(q.id, e.target.value)
                        }
                        onBlur={flushOutlineNotes}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'Escape' &&
                            !e.nativeEvent.repeat &&
                            !isComposingShortcutEvent(e.nativeEvent) &&
                            !hasSystemModifierKey(e.nativeEvent)
                          ) {
                            e.stopPropagation();
                            flushOutlineNotes();
                            setExpandedTipsId(null);
                            prepButtonRefs.current[q.id]?.focus();
                          }
                        }}
                        placeholder="Key invariants, complexity goal, or STAR outcome..."
                        className="w-full rounded-lg bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] px-3 py-2 text-xs text-[#140f1f] dark:text-white focus:ring-2 focus:ring-violet-500 outline-none resize-none"
                      />
                      <div
                        id={`outline-meta-${q.id}`}
                        className="flex items-center justify-between gap-2 text-[11px] text-[#5a5170] dark:text-[#a69cbe]"
                      >
                        <span>Press Escape to close and return focus.</span>
                        {noteLen >= 1200 && (
                          <span
                            className={`font-mono tabular-nums font-medium ${
                              noteLen >= 1450
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {noteLen}/{MAX_OUTLINE_CHARS}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#e4ddf5] dark:border-[#26193f]">
                <span className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-mono tabular-nums">
                  {safeAsked} {safeAsked === 1 ? 'candidate run' : 'candidate runs'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    ref={(el) => {
                      prepButtonRefs.current[q.id] = el;
                    }}
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`prep-panel-${q.id}`}
                    onClick={() => toggleExpandedTips(q.id)}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <span>{isExpanded ? 'Close Prep' : 'Prep & Outline'}</span>
                    {isExpanded ? (
                      <ChevronUp size={13} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={13} aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={isSaved}
                    disabled={!onUpdateUser}
                    onClick={() => toggleBookmark(q.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                      isSaved
                        ? 'bg-violet-600/15 border-violet-500/40 text-violet-700 dark:text-violet-300'
                        : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                    }`}
                    title={
                      !onUpdateUser
                        ? 'Sign in to save bookmarks'
                        : isSaved
                          ? 'Remove bookmark'
                          : 'Bookmark scenario'
                    }
                  >
                    {isSaved ? (
                      <BookmarkCheck size={14} aria-hidden="true" />
                    ) : (
                      <BookmarkPlus size={14} aria-hidden="true" />
                    )}
                    <span>{isSaved ? 'Saved' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => launchQuestion(q)}
                    className="px-3 py-1.5 rounded-lg amoled-btn-primary text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <PlayCircle size={14} aria-hidden="true" />
                    <span>Practice</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="col-span-1 lg:col-span-2 amoled-surface rounded-2xl py-12 px-6 text-center space-y-3">
            <p className="text-sm font-semibold text-[#362f47] dark:text-[#d8d0ea]">
              {activeTab === 'saved' && savedInBankCount === 0
                ? 'No bookmarked questions yet.'
                : activeTab === 'saved'
                  ? 'No saved bookmarks match your current filters.'
                  : 'No questions match your current filters.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="px-4 py-2 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  Reset Filters
                </button>
              )}
              {activeTab === 'saved' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className="px-4 py-2 rounded-xl bg-white dark:bg-black border border-violet-500/40 text-xs font-semibold text-violet-700 dark:text-violet-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  Browse All Questions
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
