import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { InsightsData, InterviewConfig, User, ViewState } from '../types';
import {
  computeInsightsFingerprint,
  resolveValidCachedInsights,
  sanitizeInsightsData,
} from '../lib/prepAnalytics';
import { normalizeFocusTopics } from '../lib/setupConfig';
import { apiFetch } from '../lib/sessionToken';
import {
  engageInsightsCooldown,
  getInsightsCooldownRemainingSeconds,
  parseInsightsRetryAfterSeconds,
} from '../lib/insightsCooldown';
import {
  ArrowLeft,
  Sparkles,
  AlertCircle,
  RefreshCcw,
  TrendingUp,
  TrendingDown,
  BookOpen,
  FileText,
  PlayCircle,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

interface SuggestionsViewProps {
  user: User;
  onNavigate: (view: ViewState) => void;
  onUpdateUser?: (updates: Partial<User>) => Promise<void> | void;
  onLaunchTopic?: (prefill: Partial<InterviewConfig>) => void;
}

export function SuggestionsView({
  user,
  onNavigate,
  onUpdateUser,
  onLaunchTopic,
}: SuggestionsViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const fingerprint = useMemo(() => computeInsightsFingerprint(user), [user]);
  const initialCached = resolveValidCachedInsights(user);

  const [loading, setLoading] = useState(!initialCached);
  const [data, setData] = useState<InsightsData | null>(
    initialCached ? initialCached.data : null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getInsightsCooldownRemainingSeconds()
  );
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);
  const isCooldownErrorRef = useRef(false);
  const lastUserIdRef = useRef(user.id);
  const userRef = useRef(user);
  userRef.current = user;
  const onUpdateUserRef = useRef(onUpdateUser);
  onUpdateUserRef.current = onUpdateUser;

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timerId = window.setInterval(() => {
      const remaining = getInsightsCooldownRemainingSeconds();
      setCooldownSeconds(remaining);
      if (remaining === 0 && isCooldownErrorRef.current) {
        isCooldownErrorRef.current = false;
        setErrorMessage(null);
      }
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [cooldownSeconds]);

  const fetchInsights = useCallback(async () => {
    const activeCooldown = getInsightsCooldownRemainingSeconds();
    if (activeCooldown > 0) {
      setCooldownSeconds(activeCooldown);
      isCooldownErrorRef.current = true;
      setErrorMessage(
        `AI quota cooldown active. Please retry in ${activeCooldown}s.`
      );
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const myRequestId = ++requestIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 25000);

    const currentUser = userRef.current;
    const startedUserId = currentUser.id;
    const activeFingerprint = computeInsightsFingerprint(currentUser);

    setLoading(true);
    isCooldownErrorRef.current = false;
    setErrorMessage(null);

    try {
      const userDetails = `
        Name: ${currentUser.fullName || 'Candidate'}
        Total Interviews: ${currentUser.totalInterviews}
        Average Score: ${currentUser.averageScore}
        Score Trajectory: ${currentUser.scoreHistory ? currentUser.scoreHistory.join(', ') : 'None'}
      `;

      let historyStr =
        'No past sessions yet. Focus guidance on the candidate resume and core interview readiness.';
      if (currentUser.pastSessions && currentUser.pastSessions.length > 0) {
        historyStr = currentUser.pastSessions
          .slice(0, 5)
          .map(
            (s) =>
              `Session [${s.company} - ${s.role}]: Score ${s.score}. Improvements: ${s.improvements?.join(', ')}`
          )
          .join('\n');
      }

      const res = await apiFetch('/api/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userDetails,
          historyStr,
          resumeProfile: currentUser.resumeProfile || null,
        }),
        signal: controller.signal,
      });

      const result = await res.json().catch(() => null);
      if (
        !isMountedRef.current ||
        requestIdRef.current !== myRequestId ||
        userRef.current.id !== startedUserId
      ) {
        return;
      }

      if (
        res.status === 429 ||
        (res.status === 503 && Boolean(result?.quotaExceeded))
      ) {
        const retrySeconds = engageInsightsCooldown(
          parseInsightsRetryAfterSeconds(
            res.headers.get('Retry-After'),
            result?.retryAfterSeconds,
            30
          )
        );
        setCooldownSeconds(retrySeconds);
        isCooldownErrorRef.current = true;
        throw new Error(
          `AI quota cooldown active. Retry available in ${retrySeconds}s.`
        );
      }

      if (!res.ok || !result || result.error) {
        const msg =
          typeof result?.message === 'string' && result.message.trim()
            ? result.message
            : typeof result?.error === 'string' && result.error.trim()
              ? result.error
              : 'Could not generate coaching insights right now.';
        throw new Error(msg);
      }

      const sanitized = sanitizeInsightsData(result);
      if (!sanitized) {
        throw new Error('Could not generate coaching insights right now.');
      }

      if (
        isMountedRef.current &&
        requestIdRef.current === myRequestId &&
        userRef.current.id === startedUserId
      ) {
        setData(sanitized);
        isCooldownErrorRef.current = false;
        setErrorMessage(null);
        void onUpdateUserRef.current?.({
          cachedInsights: {
            fingerprint: activeFingerprint,
            generatedAt: new Date().toISOString(),
            data: sanitized,
          },
        });
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError' && !timedOut) return;
      if (
        isMountedRef.current &&
        requestIdRef.current === myRequestId &&
        userRef.current.id === startedUserId
      ) {
        setErrorMessage(
          timedOut
            ? 'Insights request timed out. Please retry.'
            : err instanceof Error && err.message
              ? err.message
              : 'Could not generate coaching insights right now.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (
        isMountedRef.current &&
        requestIdRef.current === myRequestId &&
        userRef.current.id === startedUserId
      ) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const accountChanged = lastUserIdRef.current !== user.id;
    lastUserIdRef.current = user.id;
    const validCached = resolveValidCachedInsights(userRef.current);
    if (validCached && validCached.fingerprint === fingerprint) {
      abortRef.current?.abort();
      abortRef.current = null;
      requestIdRef.current += 1;
      setData(validCached.data);
      isCooldownErrorRef.current = false;
      setErrorMessage(null);
      setLoading(false);
    } else {
      if (accountChanged) {
        abortRef.current?.abort();
        abortRef.current = null;
        requestIdRef.current += 1;
        setData(null);
        isCooldownErrorRef.current = false;
        setErrorMessage(null);
      }
      void fetchInsights();
    }
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [user.id, fingerprint, fetchInsights]);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div className="flex items-center gap-4">
          <button
            type="button"
            aria-label="Back to Dashboard"
            onClick={() => onNavigate('dashboard')}
            className="p-2.5 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 rounded-xl text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#140f1f] dark:text-white flex items-center gap-2.5">
              <Sparkles
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400"
                size={24}
              />
              <span>AI Career Coach</span>
            </h1>
            <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
              Actionable coaching synthesized from your encrypted score history
              {user.resumeProfile
                ? ` and active resume (${user.resumeProfile.fileName})`
                : ''}
              .
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchInsights()}
          disabled={loading || cooldownSeconds > 0}
          aria-busy={loading}
          className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-black hover:bg-[#f6f3fd] dark:hover:bg-[#120b24] border border-violet-500/40 text-violet-700 dark:text-violet-300 text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <RefreshCcw
            size={14}
            aria-hidden="true"
            className={loading ? 'animate-spin' : ''}
          />
          <span>
            {cooldownSeconds > 0
              ? `Retry in ${cooldownSeconds}s`
              : 'Refresh Insights'}
          </span>
        </button>
      </div>

      {user.resumeProfile && (
        <div className="amoled-surface rounded-2xl p-4 flex items-center gap-3 text-xs text-[#362f47] dark:text-[#d8d0ea]">
          <FileText
            size={16}
            aria-hidden="true"
            className="text-violet-700 dark:text-purple-400 shrink-0"
          />
          <span>
            Resume-grounded coaching active for{' '}
            <strong className="text-[#140f1f] dark:text-white">
              {user.resumeProfile.candidateName || user.fullName || 'Candidate'}
            </strong>
            {Array.isArray(user.resumeProfile.skills) &&
            user.resumeProfile.skills.length > 0
              ? ` · ${user.resumeProfile.skills.slice(0, 6).join(', ')}`
              : ''}
          </span>
        </div>
      )}

      {loading ? (
        <div
          role="status"
          className="amoled-surface rounded-2xl h-64 flex flex-col items-center justify-center space-y-3"
        >
          <div
            aria-hidden="true"
            className="w-9 h-9 border-2 border-violet-500/25 border-t-violet-600 dark:border-t-violet-400 rounded-full animate-spin"
          />
          <p className="text-xs font-medium text-violet-700 dark:text-violet-300">
            Analyzing interview patterns and resume alignment...
          </p>
        </div>
      ) : errorMessage && !data ? (
        <div
          role="alert"
          className="bg-rose-500/10 border border-rose-500/30 p-6 rounded-2xl flex flex-wrap items-center justify-between gap-4 text-rose-700 dark:text-rose-300"
        >
          <div className="flex items-center gap-3 min-w-0">
            <AlertCircle size={24} aria-hidden="true" className="shrink-0" />
            <div>
              <h3 className="font-bold text-sm">Analysis Unavailable</h3>
              <p className="text-xs opacity-80">{errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading || cooldownSeconds > 0}
            onClick={() => void fetchInsights()}
            className="px-4 py-2 rounded-lg bg-white dark:bg-black border border-rose-500/40 text-xs font-semibold text-[#140f1f] dark:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            {cooldownSeconds > 0 ? `Retry in ${cooldownSeconds}s` : 'Retry'}
          </button>
        </div>
      ) : data ? (
        <div className="space-y-6">
          {errorMessage && (
            <div
              role="alert"
              className="bg-rose-500/10 border border-rose-500/30 p-4 rounded-xl flex flex-wrap items-center justify-between gap-3 text-rose-700 dark:text-rose-300"
            >
              <div className="flex items-center gap-2.5 text-xs font-medium">
                <AlertCircle size={16} aria-hidden="true" className="shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                disabled={loading || cooldownSeconds > 0}
                onClick={() => void fetchInsights()}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-black border border-rose-500/40 text-xs font-semibold text-[#140f1f] dark:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : 'Retry'}
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {data.strengths.length > 0 && (
          <motion.div
            initial={prefersReducedMotion ? false : { y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={prefersReducedMotion ? { duration: 0 } : undefined}
            className="amoled-surface rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
              <TrendingUp size={18} aria-hidden="true" />
              <span>Core Strengths</span>
            </h2>
            <ul className="space-y-3 text-sm text-[#362f47] dark:text-[#d8d0ea]">
              {data.strengths.map((str: string, i: number) => (
                <li key={i} className="flex gap-2.5 leading-relaxed">
                  <span
                    aria-hidden="true"
                    className="text-emerald-700 dark:text-emerald-400 font-bold"
                  >
                    •
                  </span>
                  <span>{str}</span>
                </li>
              ))}
            </ul>
          </motion.div>
          )}

          {data.weaknesses.length > 0 && (
          <motion.div
            initial={prefersReducedMotion ? false : { y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={
              prefersReducedMotion ? { duration: 0 } : { delay: 0.05 }
            }
            className="amoled-surface rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-rose-700 dark:text-rose-400 flex items-center gap-2">
              <TrendingDown size={18} aria-hidden="true" />
              <span>Priority Growth Areas</span>
            </h2>
            <ul className="space-y-3 text-sm text-[#362f47] dark:text-[#d8d0ea]">
              {data.weaknesses.map((wk: string, i: number) => (
                <li key={i} className="flex gap-2.5 leading-relaxed">
                  <span
                    aria-hidden="true"
                    className="text-rose-700 dark:text-rose-400 font-bold"
                  >
                    •
                  </span>
                  <span>{wk}</span>
                </li>
              ))}
            </ul>
          </motion.div>
          )}

          {data.studyPlan.length > 0 && (
          <motion.div
            initial={prefersReducedMotion ? false : { y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={
              prefersReducedMotion ? { duration: 0 } : { delay: 0.1 }
            }
            className="md:col-span-2 amoled-surface rounded-2xl p-6 space-y-5"
          >
            <h2 className="text-base font-bold text-violet-700 dark:text-violet-400 flex items-center gap-2">
              <BookOpen size={18} aria-hidden="true" />
              <span>Targeted Study Plan</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {data.studyPlan.map((plan, i: number) => {
                const normalizedTopic = normalizeFocusTopics(plan.topic);
                return (
                <div
                  key={i}
                  className="bg-white dark:bg-black p-5 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="text-xs font-mono tabular-nums text-violet-700 dark:text-violet-400">
                      {String(i + 1).padStart(2, '0')}. Focus Area
                    </div>
                    <h3 className="font-bold text-[#140f1f] dark:text-white text-base">
                      {plan.topic}
                    </h3>
                    {plan.reason && (
                      <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                        {plan.reason}
                      </p>
                    )}
                    {plan.actionableSteps && (
                      <div className="pt-2 border-t border-[#e4ddf5] dark:border-[#26193f] text-xs text-violet-700 dark:text-purple-300 leading-relaxed">
                        <span className="block text-[11px] font-semibold text-[#5a5170] dark:text-[#a69cbe] mb-1">
                          Recommended Action
                        </span>
                        {plan.actionableSteps}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchTopic
                        ? onLaunchTopic(
                            normalizedTopic
                              ? { focusTopics: normalizedTopic }
                              : {}
                          )
                        : onNavigate('setup')
                    }
                    className="w-full py-2 rounded-lg bg-[#f6f3fd] dark:bg-[#0c0717] hover:bg-[#ece4fb] dark:hover:bg-[#170d2e] border border-violet-500/35 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <PlayCircle size={14} aria-hidden="true" />
                    <span>Practice This Focus</span>
                  </button>
                </div>
                );
              })}
            </div>
          </motion.div>
          )}

          {data.overallAdvice && (
          <motion.div
            initial={prefersReducedMotion ? false : { y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={
              prefersReducedMotion ? { duration: 0 } : { delay: 0.15 }
            }
            className="md:col-span-2 amoled-surface rounded-2xl p-6 bg-gradient-to-r from-[#f6f1ff] via-white to-[#f9f5ff] dark:from-[#0e071c] dark:via-black dark:to-[#120724] border-violet-500/30"
          >
            <h2 className="text-sm font-bold text-violet-700 dark:text-violet-400 mb-2">
              Coach Recommendation
            </h2>
            <p className="text-base text-[#140f1f] dark:text-[#f5f3ff] leading-relaxed">
              {data.overallAdvice}
            </p>
          </motion.div>
          )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
