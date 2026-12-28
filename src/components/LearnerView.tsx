import React, { useState, useEffect, useRef, useCallback, useId, useMemo } from 'react';
import {
  InterviewConfig,
  LearnerModuleData,
  User,
  ViewState,
} from '../types';
import { apiFetch } from '../lib/sessionToken';
import {
  buildLearnerCacheKey,
  engageLearnerCooldown,
  getCachedLearnerModule,
  getLearnerCooldownRemainingSeconds,
  parseLearnerRetryAfterSeconds,
  setCachedLearnerModule,
} from '../lib/learnerCache';
import {
  MAX_LEARNER_TOPIC_LENGTH,
  buildLearnerPracticeFocusTopics,
  buildLearnerQuickTopics,
  normalizeLearnerTopic,
  resolveSafeLearnerResourceUrl,
} from '../lib/learnerUtils';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  ArrowLeft,
  BookOpen,
  Search,
  Sparkles,
  RefreshCcw,
  ExternalLink,
  Code2,
  Cpu,
  PlayCircle,
} from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';

interface LearnerViewProps {
  user?: User | null;
  onNavigate: (view: ViewState) => void;
  onPracticeConcept?: (prefill: Partial<InterviewConfig>) => void;
}

type LearnerModuleState =
  | (LearnerModuleData & { error?: undefined })
  | { error: string; title?: undefined };

const DEFAULT_TOPICS = [
  'System Design',
  'Distributed Caching',
  'React Concurrency',
  'SQL Indexing & Query Plans',
  'LLM Architecture',
];

export function LearnerView({
  user,
  onNavigate,
  onPracticeConcept,
}: LearnerViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const titleId = useId();
  const [topic, setTopic] = useState('System Design');
  const [loadedTopic, setLoadedTopic] = useState('System Design');
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getLearnerCooldownRemainingSeconds()
  );
  const [data, setData] = useState<LearnerModuleState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);
  const isCooldownErrorRef = useRef(false);
  const userIdRef = useRef<string | undefined>(user?.id);
  const loadedTopicRef = useRef('System Design');

  const safeResumeSkills = Array.isArray(user?.resumeProfile?.skills)
    ? user.resumeProfile.skills
    : undefined;
  const quickTopics = useMemo(
    () => buildLearnerQuickTopics(safeResumeSkills, DEFAULT_TOPICS, 6),
    [safeResumeSkills]
  );

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timerId = window.setInterval(() => {
      const remaining = getLearnerCooldownRemainingSeconds();
      setCooldownSeconds(remaining);
      if (remaining === 0 && isCooldownErrorRef.current) {
        isCooldownErrorRef.current = false;
        setData(null);
      }
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [cooldownSeconds]);

  const fetchModule = useCallback(
    async (rawTopic: string, forceRefresh = false) => {
      const cleanTopic = normalizeLearnerTopic(rawTopic);
      if (!cleanTopic) {
        return;
      }

      const cacheKey = buildLearnerCacheKey(user?.id, cleanTopic);
      isCooldownErrorRef.current = false;

      if (!forceRefresh) {
        const cached = getCachedLearnerModule(cacheKey);
        if (cached) {
          abortRef.current?.abort();
          inFlightKeyRef.current = null;
          requestIdRef.current += 1;
          loadedTopicRef.current = cleanTopic;
          setLoadedTopic(cleanTopic);
          setLoading(false);
          setData(cached.module);
          setFromCache(true);
          setStatusMessage(`Loaded cached learning module for ${cleanTopic}.`);
          return;
        }
      }

      const activeCooldown = getLearnerCooldownRemainingSeconds();
      if (activeCooldown > 0) {
        setCooldownSeconds(activeCooldown);
        setFromCache(false);
        isCooldownErrorRef.current = true;
        setData({
          error: `AI quota cooldown active. Please retry in ${activeCooldown}s.`,
        });
        setStatusMessage(`Cooldown active. Retry available in ${activeCooldown} seconds.`);
        return;
      }

      const flightKey = `${cacheKey}:${forceRefresh ? 'refresh' : 'load'}`;
      if (inFlightKeyRef.current === flightKey && abortRef.current) {
        return;
      }

      abortRef.current?.abort();
      const myRequestId = ++requestIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      inFlightKeyRef.current = flightKey;
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 25000);

      loadedTopicRef.current = cleanTopic;
      setLoadedTopic(cleanTopic);
      setLoading(true);
      setFromCache(false);
      setStatusMessage(`Synthesizing learning module for ${cleanTopic}.`);
      try {
        const res = await apiFetch('/api/learner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: cleanTopic }),
          signal: controller.signal,
        });
        if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
          return;
        }
        if (!res.ok) {
          const errPayload = await res.json().catch(() => null);
          if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
            return;
          }
          if (
            res.status === 429 ||
            (res.status === 503 && Boolean(errPayload?.quotaExceeded))
          ) {
            const retrySeconds = engageLearnerCooldown(
              parseLearnerRetryAfterSeconds(
                res.headers.get('Retry-After'),
                errPayload?.retryAfterSeconds,
                30
              )
            );
            isCooldownErrorRef.current = true;
            setCooldownSeconds(retrySeconds);
            setData({
              error: `AI quota cooldown active. Retry available in ${retrySeconds}s.`,
            });
            setStatusMessage(`Cooldown active. Retry available in ${retrySeconds} seconds.`);
          } else {
            const message =
              errPayload?.error ||
              'Unable to load learning module right now.';
            setData({ error: message });
            setStatusMessage(message);
          }
          return;
        }
        const json = await res.json();
        if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
          return;
        }
        if (!setCachedLearnerModule(cacheKey, json)) {
          setData({
            error: 'Received an incomplete learning module. Please retry.',
          });
          setStatusMessage('Received an incomplete learning module.');
          return;
        }
        setData(json);
        setFromCache(false);
        setStatusMessage(`Loaded learning module for ${cleanTopic}.`);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError' && !timedOut) {
          return;
        }
        if (isMountedRef.current && requestIdRef.current === myRequestId) {
          const message = timedOut
            ? 'Learning module request timed out. Please retry.'
            : 'Unable to load learning module right now.';
          setData({ error: message });
          setStatusMessage(message);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (abortRef.current === controller) {
          abortRef.current = null;
          inFlightKeyRef.current = null;
        }
        if (isMountedRef.current && requestIdRef.current === myRequestId) {
          setLoading(false);
        }
      }
    },
    [user?.id]
  );

  const handleCancelLoading = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightKeyRef.current = null;
    requestIdRef.current += 1;
    setLoading(false);
    setStatusMessage('Learning module request canceled.');
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const accountChanged = userIdRef.current !== user?.id;
    if (accountChanged) {
      userIdRef.current = user?.id;
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightKeyRef.current = null;
      requestIdRef.current += 1;
      isCooldownErrorRef.current = false;
      loadedTopicRef.current = 'System Design';
      setTopic('System Design');
      setLoadedTopic('System Design');
      setCooldownSeconds(getLearnerCooldownRemainingSeconds());
      setLoading(false);
      setData(null);
      setFromCache(false);
      setStatusMessage('');
    }
    void fetchModule(loadedTopicRef.current, false);
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightKeyRef.current = null;
    };
  }, [fetchModule, user?.id]);

  const normalizedDraftTopic = normalizeLearnerTopic(topic);
  const moduleData = data && !('error' in data) ? data : null;
  const safeTitle =
    typeof moduleData?.title === 'string' && moduleData.title.trim()
      ? moduleData.title.trim()
      : loadedTopic || 'Learning Module';
  const safeLastUpdated =
    typeof moduleData?.lastUpdated === 'string' && moduleData.lastUpdated.trim()
      ? moduleData.lastUpdated.trim()
      : '';
  const safeTrends = Array.isArray(moduleData?.trends)
    ? moduleData.trends
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
    : [];
  const safeResources = Array.isArray(moduleData?.resources)
    ? moduleData.resources
        .filter(
          (r): r is { name: string; url?: string } =>
            Boolean(r) &&
            typeof r === 'object' &&
            typeof r.name === 'string' &&
            r.name.trim().length > 0
        )
        .map((r) => ({ ...r, name: r.name.trim() }))
    : [];
  const safeQuestions = Array.isArray(moduleData?.newQuestions)
    ? moduleData.newQuestions
        .filter(
          (q): q is { concept: string; question: string } =>
            Boolean(q) &&
            typeof q === 'object' &&
            typeof q.question === 'string' &&
            q.question.trim().length > 0
        )
        .map((q) => ({
          concept:
            typeof q.concept === 'string' && q.concept.trim()
              ? q.concept.trim()
              : 'Core Concept',
          question: q.question.trim(),
        }))
    : [];
  const hasModuleContent =
    safeTrends.length > 0 || safeResources.length > 0 || safeQuestions.length > 0;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            aria-label="Back to Dashboard"
            onClick={() => onNavigate('dashboard')}
            className="p-2.5 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 rounded-xl text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#140f1f] dark:text-white flex items-center gap-2.5 break-words">
              <Cpu
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
                size={24}
              />
              <span>Auto-Learner Curriculum</span>
            </h1>
            <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
              Explore modern system architecture trends, technical resources,
              and targeted interview drills.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('horizon')}
          className="px-4 py-2.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-2 self-start md:self-auto cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <Sparkles size={14} aria-hidden="true" />
          <span>Explore Year 5026 Horizon Lab</span>
        </button>
      </div>

      <div className="amoled-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              size={18}
              aria-hidden="true"
              className="absolute left-4 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe]"
            />
            <input
              type="text"
              aria-label="Search curriculum concept"
              maxLength={MAX_LEARNER_TOPIC_LENGTH}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Search any concept (e.g. Distributed Locks, GraphQL Federation, Kafka)..."
              className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-3 pl-11 pr-4 text-sm text-[#140f1f] dark:text-white placeholder:text-[#5a5170] dark:placeholder:text-[#a69cbe] focus:outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 transition-colors"
              onKeyDown={(e) => {
                if (isComposingShortcutEvent(e.nativeEvent)) return;
                if (e.key === 'Escape' && topic) {
                  e.stopPropagation();
                  setTopic('');
                  return;
                }
                if (
                  e.key === 'Enter' &&
                  !e.nativeEvent.repeat &&
                  !hasSystemModifierKey(e.nativeEvent) &&
                  !loading &&
                  cooldownSeconds <= 0 &&
                  normalizedDraftTopic
                ) {
                  void fetchModule(normalizedDraftTopic, false);
                }
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => void fetchModule(normalizedDraftTopic, false)}
            disabled={loading || cooldownSeconds > 0 || !normalizedDraftTopic}
            className="flex items-center justify-center gap-2 amoled-btn-primary text-white px-6 py-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            {loading ? (
              <RefreshCcw size={16} aria-hidden="true" className="animate-spin" />
            ) : (
              <Sparkles size={16} aria-hidden="true" />
            )}
            <span>
              {loading
                ? 'Generating...'
                : cooldownSeconds > 0
                  ? `Retry in ${cooldownSeconds}s`
                  : 'Generate Module'}
            </span>
          </button>
        </div>

        <div
          role="group"
          aria-label="Quick topic suggestions"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs text-[#5a5170] dark:text-[#a69cbe] mr-1">
            Quick topics:
          </span>
          {quickTopics.map((qt) => {
            const isSelected =
              normalizedDraftTopic.toLowerCase() === qt.toLowerCase();
            return (
              <button
                type="button"
                key={qt}
                aria-pressed={isSelected}
                onClick={() => {
                  setTopic(qt);
                  void fetchModule(qt, false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  isSelected
                    ? 'bg-violet-600/15 border-violet-500 text-violet-700 dark:text-violet-300'
                    : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                {qt}
              </button>
            );
          })}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {loading ? (
          <motion.div
            key="loading"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            role="status"
            className="amoled-surface rounded-2xl py-16 px-4 flex flex-col items-center justify-center space-y-3 text-center"
          >
            <div
              aria-hidden="true"
              className="w-10 h-10 border-2 border-violet-500/25 border-t-violet-600 dark:border-t-violet-400 rounded-full animate-spin"
            />
            <p className="text-xs font-medium text-violet-700 dark:text-violet-300 break-words max-w-full">
              Synthesizing industry curriculum for {loadedTopic}...
            </p>
            <button
              type="button"
              onClick={handleCancelLoading}
              className="mt-1 px-4 py-1.5 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              Cancel
            </button>
          </motion.div>
        ) : data && 'error' in data && data.error !== undefined ? (
          <motion.div
            key="error"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            role="alert"
            className="bg-rose-500/10 border border-rose-500/30 p-6 rounded-2xl text-center space-y-3"
          >
            <p className="text-rose-700 dark:text-rose-300 text-sm font-medium break-words">
              {data.error}
            </p>
            <button
              type="button"
              disabled={loading || cooldownSeconds > 0}
              onClick={() => void fetchModule(loadedTopic, false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-black border border-rose-500/40 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:border-rose-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <RefreshCcw size={13} aria-hidden="true" />
              <span>
                {cooldownSeconds > 0 ? `Retry in ${cooldownSeconds}s` : 'Retry'}
              </span>
            </button>
          </motion.div>
        ) : moduleData ? (
          <motion.section
            key="content"
            aria-labelledby={titleId}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4ddf5] dark:border-[#26193f] pb-3">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="text-xl font-bold text-[#140f1f] dark:text-white break-words"
                >
                  {safeTitle}
                </h2>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-mono mt-0.5 break-words">
                  {safeLastUpdated
                    ? `Updated ${safeLastUpdated}`
                    : 'Current snapshot'}
                  {fromCache ? ' · Cached locally' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchModule(loadedTopic, true)}
                disabled={loading || cooldownSeconds > 0}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md px-1.5 py-1"
              >
                <RefreshCcw size={13} aria-hidden="true" />
                <span>
                  {cooldownSeconds > 0
                    ? `Wait ${cooldownSeconds}s`
                    : 'Refresh Module'}
                </span>
              </button>
            </div>

            {!hasModuleContent ? (
              <div className="amoled-surface rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
                  No curriculum items were returned for this topic. Try refreshing
                  or searching a broader concept.
                </p>
                <button
                  type="button"
                  disabled={loading || cooldownSeconds > 0}
                  onClick={() => void fetchModule(loadedTopic, true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-xs font-semibold text-violet-700 dark:text-violet-300 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <RefreshCcw size={13} aria-hidden="true" />
                  <span>
                    {cooldownSeconds > 0
                      ? `Wait ${cooldownSeconds}s`
                      : 'Refresh Module'}
                  </span>
                </button>
              </div>
            ) : null}

            {(safeTrends.length > 0 || safeResources.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {safeTrends.length > 0 && (
                  <div className="amoled-surface rounded-2xl p-6 space-y-4 min-w-0">
                    <h3 className="text-base font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                      <Sparkles size={17} aria-hidden="true" className="shrink-0" />
                      <span>Key Industry Patterns</span>
                    </h3>
                    <ul className="space-y-3 text-sm text-[#362f47] dark:text-[#d8d0ea]">
                      {safeTrends.map((t: string, i: number) => (
                        <li key={i} className="flex gap-2.5 leading-relaxed min-w-0">
                          <span
                            aria-hidden="true"
                            className="text-emerald-700 dark:text-emerald-400 font-bold shrink-0"
                          >
                            •
                          </span>
                          <span className="break-words min-w-0">{t}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {safeResources.length > 0 && (
                  <div className="amoled-surface rounded-2xl p-6 space-y-4 min-w-0">
                    <h3 className="text-base font-bold text-violet-700 dark:text-violet-400 flex items-center gap-2">
                      <BookOpen size={17} aria-hidden="true" className="shrink-0" />
                      <span>Recommended Reading</span>
                    </h3>
                    <ul className="space-y-3">
                      {safeResources.map((r, i: number) => {
                        const href = resolveSafeLearnerResourceUrl(
                          r.url,
                          r.name,
                          loadedTopic
                        );
                        return (
                          <li key={i} className="min-w-0">
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-start gap-2.5 text-sm text-[#362f47] dark:text-[#d8d0ea] hover:text-violet-700 dark:hover:text-violet-300 transition-colors rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 min-w-0"
                            >
                              <ExternalLink
                                size={15}
                                aria-hidden="true"
                                className="text-violet-700 dark:text-violet-400 mt-1 shrink-0"
                              />
                              <span className="break-words min-w-0">
                                {r.name}
                                <span className="sr-only"> (opens in a new tab)</span>
                              </span>
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {safeQuestions.length > 0 && (
              <div className="amoled-surface rounded-2xl p-6 space-y-4">
                <h3 className="text-base font-bold text-violet-700 dark:text-purple-400 flex items-center gap-2">
                  <Code2 size={18} aria-hidden="true" className="shrink-0" />
                  <span>Curated Interview Prompts</span>
                </h3>
                <div className="space-y-3">
                  {safeQuestions.map((q, i: number) => (
                    <div
                      key={i}
                      className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="text-xs font-mono tabular-nums text-violet-700 dark:text-violet-400 break-words">
                          {String(i + 1).padStart(2, '0')}. {q.concept}
                        </div>
                        <p className="text-[#140f1f] dark:text-white font-semibold text-base break-words">
                          {q.question}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onPracticeConcept
                            ? onPracticeConcept({
                                focusTopics: buildLearnerPracticeFocusTopics(
                                  loadedTopic,
                                  q.question
                                ),
                              })
                            : onNavigate('setup')
                        }
                        className="px-4 py-2 rounded-xl amoled-btn-primary text-xs font-bold text-white flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap self-start sm:self-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                      >
                        <PlayCircle size={14} aria-hidden="true" />
                        <span>Practice</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.section>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
