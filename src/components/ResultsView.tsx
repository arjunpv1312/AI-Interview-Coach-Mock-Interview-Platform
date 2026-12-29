import React, { useEffect, useId, useState, useRef, useCallback } from 'react';
import {
  EvaluationResult,
  InterviewSession,
  QuestionReview,
  SkillScores,
} from '../types';
import { DifficultyOrchestrator } from '../lib/DifficultyOrchestrator';
import { clampScore, isValidEvaluationScore } from '../lib/prepAnalytics';
import { apiFetch } from '../lib/sessionToken';
import {
  buildEvaluationCacheKey,
  engageEvaluationCooldown,
  getCachedEvaluation,
  getEvaluationCooldownRemainingSeconds,
  normalizeEvaluationResult,
  parseEvaluationRetryAfterSeconds,
  setCachedEvaluation,
  sleepWithAbort,
} from '../lib/evaluationCache';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  RefreshCcw,
  Target,
  MessageCircle,
  Code2,
  Award,
  BookOpen,
  Download,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  BarChart3,
  ListChecks,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import {
  motion,
  useMotionValue,
  useTransform,
  animate,
  useReducedMotion,
} from 'motion/react';

function safeRoundedScore(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return clampScore(Math.round(fallback));
  return clampScore(Math.round(num));
}

function AnimatedScoreNumber({
  score,
  reducedMotion,
}: {
  score: number;
  reducedMotion: boolean;
}) {
  const target = safeRoundedScore(score);
  const count = useMotionValue(reducedMotion ? target : 0);
  const rounded = useTransform(count, Math.round);

  useEffect(() => {
    if (reducedMotion) {
      count.set(target);
      return;
    }
    const animation = animate(count, target, {
      duration: 1.2,
      ease: 'easeOut',
    });
    return animation.stop;
  }, [target, count, reducedMotion]);

  const colorClass =
    score >= 80
      ? 'text-emerald-700 dark:text-emerald-400'
      : score >= 60
        ? 'text-violet-700 dark:text-violet-400'
        : 'text-rose-700 dark:text-rose-400';

  return (
    <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
      <motion.span className={`text-5xl font-extrabold ${colorClass}`}>
        {rounded}
      </motion.span>
      <span className="text-lg font-semibold text-[#5a5170] dark:text-[#a69cbe]">
        / 100
      </span>
    </div>
  );
}

const CircularCompetencyRing: React.FC<{
  label: string;
  value: number;
  index: number;
  reducedMotion: boolean;
}> = ({ label, value, index, reducedMotion }) => {
  const clamped = safeRoundedScore(value);
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;
  const staggerDelay = reducedMotion ? 0 : index * 0.09;

  const strokeClass =
    clamped >= 80
      ? 'stroke-emerald-700 dark:stroke-emerald-400'
      : clamped >= 60
        ? 'stroke-violet-700 dark:stroke-violet-400'
        : 'stroke-rose-700 dark:stroke-rose-400';

  const statusLabel =
    clamped >= 80 ? 'Strong' : clamped >= 60 ? 'Proficient' : 'Needs Focus';

  const badgeTextColor =
    clamped >= 80
      ? 'text-emerald-700 dark:text-emerald-400'
      : clamped >= 60
        ? 'text-violet-700 dark:text-violet-300'
        : 'text-rose-700 dark:text-rose-400';

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : {
              duration: 0.45,
              delay: staggerDelay,
              ease: [0.16, 1, 0.3, 1],
            }
      }
      role="progressbar"
      aria-label={`${label}: ${clamped} percent`}
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      className="flex flex-col items-center justify-between p-4 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-center gap-2.5"
    >
      <div className="relative w-24 h-24 flex items-center justify-center">
        <svg className="w-24 h-24 -rotate-90" viewBox="0 0 88 88" aria-hidden="true">
          <circle
            cx="44"
            cy="44"
            r={radius}
            fill="none"
            strokeWidth="7"
            className="stroke-[#ede9fe] dark:stroke-[#1d1330]"
          />
          <motion.circle
            cx="44"
            cy="44"
            r={radius}
            fill="none"
            strokeWidth="7"
            className={strokeClass}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={
              reducedMotion ? false : { strokeDashoffset: circumference }
            }
            animate={{ strokeDashoffset: targetOffset }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : {
                    duration: 0.85,
                    delay: staggerDelay + 0.08,
                    ease: [0.16, 1, 0.3, 1],
                  }
            }
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-extrabold font-mono tabular-nums text-[#140f1f] dark:text-white">
            {clamped}%
          </span>
        </div>
      </div>

      <div className="space-y-0.5 min-w-0">
        <div className="text-xs font-bold text-[#140f1f] dark:text-white leading-snug break-words">
          {label}
        </div>
        <div className={`text-[11px] font-semibold ${badgeTextColor}`}>
          {statusLabel}
        </div>
      </div>
    </motion.div>
  );
}

interface ResultsViewProps {
  session: InterviewSession;
  onRetake: () => void;
  onDashboard: () => void;
  onSaveScore?: (score: EvaluationResult) => void;
}

type SummaryTab = 'scorecard' | 'qa' | 'roadmap';

export function ResultsView({
  session,
  onRetake,
  onDashboard,
  onSaveScore,
}: ResultsViewProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const idPrefix = useId();
  const [loading, setLoading] = useState(true);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getEvaluationCooldownRemainingSeconds()
  );
  const [activeTab, setActiveTab] = useState<SummaryTab>('scorecard');
  const [expandedReviewIdx, setExpandedReviewIdx] = useState<number | null>(0);
  const [downloading, setDownloading] = useState(false);
  const [exportStatus, setExportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const savedModeRef = useRef<'none' | 'fallback' | 'live'>('none');
  const activeAbortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const evaluationRef = useRef<EvaluationResult | null>(evaluation);
  evaluationRef.current = evaluation;
  const exportResetTimerRef = useRef<number | null>(null);
  const isDownloadingRef = useRef(false);
  const isMountedRef = useRef(true);
  const isCooldownErrorRef = useRef(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const onSaveScoreRef = useRef(onSaveScore);
  onSaveScoreRef.current = onSaveScore;

  const safeHistory = Array.isArray(session.history) ? session.history : [];
  const cacheKey = buildEvaluationCacheKey(session.id, safeHistory.length);
  const lastCacheKeyRef = useRef(cacheKey);

  const hasCandidateAnswers = safeHistory.some(
    (msg) =>
      msg?.role === 'candidate' &&
      ((typeof msg.text === 'string' && msg.text.trim().length > 0) ||
        (typeof msg.scratchpad === 'string' && msg.scratchpad.trim().length > 0))
  );

  const tabId = (tab: SummaryTab) => `${idPrefix}-tab-${tab}`;
  const panelId = (tab: SummaryTab) => `${idPrefix}-panel-${tab}`;
  const qaTriggerId = (idx: number) => `${idPrefix}-qa-trigger-${idx}`;
  const qaPanelId = (idx: number) => `${idPrefix}-qa-panel-${idx}`;

  const tryPersistScore = (
    saveScore: ((score: EvaluationResult) => void) | undefined,
    result: EvaluationResult,
    mode: 'live' | 'fallback'
  ) => {
    if (!saveScore) return;
    try {
      saveScore(result);
      savedModeRef.current = mode;
    } catch (err) {
      console.warn('Could not persist interview evaluation:', {
        name: err instanceof Error ? err.name : 'Error',
      });
    }
  };

  useEffect(() => {
    return () => {
      if (exportResetTimerRef.current !== null) {
        window.clearTimeout(exportResetTimerRef.current);
        exportResetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timerId = window.setInterval(() => {
      const remaining = getEvaluationCooldownRemainingSeconds();
      setCooldownSeconds(remaining);
      if (remaining === 0 && isCooldownErrorRef.current) {
        isCooldownErrorRef.current = false;
        setEvaluationError(null);
      }
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (lastCacheKeyRef.current === cacheKey) return;
    lastCacheKeyRef.current = cacheKey;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    requestIdRef.current += 1;
    if (exportResetTimerRef.current !== null) {
      window.clearTimeout(exportResetTimerRef.current);
      exportResetTimerRef.current = null;
    }
    isDownloadingRef.current = false;
    savedModeRef.current = 'none';
    isCooldownErrorRef.current = false;
    setEvaluation(null);
    setEvaluationError(null);
    setCooldownSeconds(getEvaluationCooldownRemainingSeconds());
    setActiveTab('scorecard');
    setExpandedReviewIdx(0);
    setDownloading(false);
    setExportStatus('idle');
  }, [cacheKey]);

  const fetchEvaluation = useCallback(
    async (forceRefresh = false) => {
      const activeSession = sessionRef.current;
      const saveScore = onSaveScoreRef.current;
      if (!forceRefresh) {
        const cached = getCachedEvaluation(cacheKey);
        if (cached) {
          activeAbortRef.current?.abort();
          activeAbortRef.current = null;
          requestIdRef.current += 1;
          const normalizedCached = normalizeEvaluationResult(cached.evaluation);
          setEvaluation(normalizedCached);
          isCooldownErrorRef.current = false;
          setEvaluationError(null);
          setLoading(false);
          const isCachedFallback = Boolean(normalizedCached.fallback);
          if (
            saveScore &&
            hasCandidateAnswers &&
            isValidEvaluationScore(normalizedCached)
          ) {
            if (!isCachedFallback && savedModeRef.current !== 'live') {
              tryPersistScore(saveScore, normalizedCached, 'live');
            } else if (isCachedFallback && savedModeRef.current === 'none') {
              tryPersistScore(saveScore, normalizedCached, 'fallback');
            }
          }
          return;
        }
      }

      const activeCooldown = getEvaluationCooldownRemainingSeconds();
      if (activeCooldown > 0) {
        setCooldownSeconds(activeCooldown);
        isCooldownErrorRef.current = true;
        setEvaluationError(
          `AI quota cooldown active. Retry available in ${activeCooldown}s.`
        );
        setLoading(false);
        return;
      }

      activeAbortRef.current?.abort();
      const myRequestId = ++requestIdRef.current;
      setLoading(true);
      isCooldownErrorRef.current = false;
      setEvaluationError(null);

      const defaultFailureMessage =
        'Evaluation could not reach the AI engine. Your interview transcript is preserved—please click Retry Evaluation.';

      try {
        let res: Response | null = null;
        let lastStatus = 0;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
            return;
          }
          const controller = new AbortController();
          activeAbortRef.current = controller;
          let timedOut = false;
          const timer = window.setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, 25000);
          try {
            res = await apiFetch('/api/evaluate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                company: activeSession.company,
                role: activeSession.role,
                type: activeSession.type,
                difficulty: activeSession.difficulty,
                experience: activeSession.experience ?? 3,
                finalTier: activeSession.finalTier,
                peakTier: activeSession.peakTier,
                resumeProfile: activeSession.resumeProfile || null,
                history: Array.isArray(activeSession.history)
                  ? activeSession.history
                  : [],
              }),
              signal: controller.signal,
            });
            window.clearTimeout(timer);
            lastStatus = res.status;
            if (!res.ok) {
              if (attempt === 0 && res.status === 502) {
                await sleepWithAbort(700, controller.signal);
                continue;
              }
            }
            break;
          } catch (err: unknown) {
            window.clearTimeout(timer);
            if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
              return;
            }
            if (err instanceof Error && err.name === 'AbortError' && !timedOut) {
              return;
            }
            if (attempt === 1) throw err;
            await sleepWithAbort(700, controller.signal);
          }
        }

        if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
          return;
        }

        if (!res) {
          if (!evaluationRef.current) setEvaluation(null);
          setEvaluationError(defaultFailureMessage);
          return;
        }

        type EvaluationApiPayload = Partial<EvaluationResult> & {
          error?: unknown;
          message?: unknown;
          quotaExceeded?: unknown;
          retryAfterSeconds?: unknown;
        };
        const textResponse = await res.text();
        let data: EvaluationApiPayload | null = null;
        try {
          data = JSON.parse(textResponse) as EvaluationApiPayload;
        } catch {
          data = null;
        }

        if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
          return;
        }

        if (
          lastStatus === 429 ||
          (lastStatus === 503 && Boolean(data?.quotaExceeded))
        ) {
          const retrySeconds = engageEvaluationCooldown(
            parseEvaluationRetryAfterSeconds(
              res.headers.get('Retry-After'),
              data?.retryAfterSeconds,
              30
            )
          );
          setCooldownSeconds(retrySeconds);
          isCooldownErrorRef.current = true;
          setEvaluationError(
            `AI quota cooldown active. Retry available in ${retrySeconds}s.`
          );
          return;
        }

        if (!res.ok || !isValidEvaluationScore(data)) {
          const failureMsg =
            typeof data?.message === 'string' && data.message.trim()
              ? data.message
              : typeof data?.error === 'string' && data.error.trim()
                ? data.error
                : defaultFailureMessage;
          if (!evaluationRef.current) {
            setEvaluation(null);
          }
          isCooldownErrorRef.current = false;
          setEvaluationError(failureMsg);
          return;
        }

        const normalizedData = normalizeEvaluationResult(data);
        setCachedEvaluation(cacheKey, normalizedData);
        setEvaluation(normalizedData);
        isCooldownErrorRef.current = false;
        setEvaluationError(null);
        const isFallbackResponse = Boolean(normalizedData.fallback);
        const currentSaveScore = onSaveScoreRef.current;
        if (
          currentSaveScore &&
          hasCandidateAnswers &&
          isValidEvaluationScore(normalizedData)
        ) {
          if (!isFallbackResponse && savedModeRef.current !== 'live') {
            tryPersistScore(currentSaveScore, normalizedData, 'live');
          } else if (isFallbackResponse && savedModeRef.current === 'none') {
            tryPersistScore(currentSaveScore, normalizedData, 'fallback');
          }
        }
      } catch (e: unknown) {
        if (!isMountedRef.current || requestIdRef.current !== myRequestId) {
          return;
        }
        if (e instanceof Error && e.name === 'AbortError') {
          return;
        }
        console.warn('Evaluation fetch failed:', e instanceof Error ? e.message : e);
        if (!evaluationRef.current) {
          setEvaluation(null);
        }
        isCooldownErrorRef.current = false;
        setEvaluationError(defaultFailureMessage);
      } finally {
        if (requestIdRef.current === myRequestId) {
          activeAbortRef.current = null;
        }
        if (isMountedRef.current && requestIdRef.current === myRequestId) {
          setLoading(false);
        }
      }
    },
    [hasCandidateAnswers, cacheKey]
  );

  useEffect(() => {
    isMountedRef.current = true;
    void fetchEvaluation(false);
    return () => {
      isMountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, [fetchEvaluation]);

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center min-h-[60vh] gap-5"
      >
        <div
          aria-hidden="true"
          className="w-11 h-11 border-2 border-violet-500/20 border-t-violet-600 dark:border-t-violet-400 rounded-full animate-spin"
        />
        <div className="text-lg font-semibold text-[#140f1f] dark:text-white">
          Generating Executive Interview Scorecard...
        </div>
        <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm">
          Scoring technical depth, resume alignment, and per-question answers.
        </p>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="max-w-3xl mx-auto py-10 space-y-6">
        <div
          role="alert"
          className="amoled-surface rounded-2xl p-6 sm:p-8 border border-amber-500/40 space-y-5"
        >
          <div className="flex items-start gap-3 text-amber-800 dark:text-amber-300">
            <AlertTriangle size={22} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-lg font-bold text-[#140f1f] dark:text-white">
                Executive Scorecard Unavailable
              </h1>
              <p className="text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                {evaluationError ||
                  'AI scoring is temporarily unavailable. No failed or 0% score was saved to your history.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={cooldownSeconds > 0}
              onClick={() => void fetchEvaluation(true)}
              className="px-4 py-2.5 rounded-xl amoled-btn-primary text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              <RefreshCcw size={14} aria-hidden="true" />
              <span>
                {cooldownSeconds > 0
                  ? `Retry in ${cooldownSeconds}s`
                  : 'Retry Evaluation'}
              </span>
            </button>
            <button
              type="button"
              onClick={onRetake}
              className="px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              New Session
            </button>
            <button
              type="button"
              onClick={onDashboard}
              className="px-4 py-2.5 rounded-xl bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#5a5170] dark:text-[#a69cbe] flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Dashboard</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const overallScore = safeRoundedScore(evaluation.overallScore);
  const skillScores: SkillScores = evaluation.skillScores || {
    technicalDepth: overallScore,
    resumeAlignment: session.resumeProfile ? overallScore : 70,
    systemArchitecture: Math.max(0, overallScore - 4),
    communication: Math.min(100, overallScore + 5),
    problemSolving: overallScore,
  };

  const skillRows = [
    { label: 'Technical Depth', value: safeRoundedScore(skillScores.technicalDepth) },
    { label: 'Resume Alignment', value: safeRoundedScore(skillScores.resumeAlignment) },
    { label: 'System Architecture', value: safeRoundedScore(skillScores.systemArchitecture) },
    { label: 'Communication Clarity', value: safeRoundedScore(skillScores.communication) },
    { label: 'Problem Solving', value: safeRoundedScore(skillScores.problemSolving) },
  ];

  const questionReviews: QuestionReview[] =
    Array.isArray(evaluation.questionReviews) &&
    evaluation.questionReviews.length > 0
      ? evaluation.questionReviews
      : (() => {
          const pairs: QuestionReview[] = [];
          for (let i = 0; i < safeHistory.length; i++) {
            if (safeHistory[i]?.role === 'interviewer') {
              const nextMsg = safeHistory[i + 1];
              if (nextMsg && nextMsg.role === 'candidate') {
                pairs.push({
                  question: safeHistory[i].text || 'Interview Question',
                  candidateAnswer: nextMsg.text || 'No response recorded.',
                  rating: overallScore,
                  verdict:
                    overallScore >= 80
                      ? 'Strong'
                      : overallScore >= 60
                        ? 'Partial'
                        : 'Needs Depth',
                  feedback:
                    'Review how clearly you explained concrete metrics and trade-offs.',
                  idealAnswer:
                    'Anchor your response with system constraints, trade-offs made, and measurable outcomes.',
                });
              }
            }
          }
          return pairs;
        })();

  const safeImprovements = Array.isArray(evaluation.improvements)
    ? evaluation.improvements.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      )
    : [];
  const safeStudyTopics = Array.isArray(evaluation.studyTopics)
    ? evaluation.studyTopics.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      )
    : [];
  const companyLabel = session.company?.trim() || 'Interview';
  const roleLabel = session.role?.trim() || 'Candidate';
  const typeLabel = session.type?.trim() || 'Practice';
  const difficultyLabel = session.difficulty?.trim() || 'Standard';
  const resumeFileLabel =
    session.resumeProfile?.fileName?.trim() || 'Uploaded resume';
  const verdictLabel = evaluation.crackProbability?.trim() || 'Evaluated';

  const verdictColor =
    verdictLabel === 'Highly Likely'
      ? 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
      : verdictLabel === 'Possible'
        ? 'text-violet-700 dark:text-violet-300 border-violet-500/40 bg-violet-500/10'
        : 'text-rose-700 dark:text-rose-400 border-rose-500/40 bg-rose-500/10';

  const tierDisplay = (() => {
    const base =
      session.baseTier ??
      DifficultyOrchestrator.orchestrate({
        company: session.company,
        role: session.role,
        experienceYears: session.experience ?? 3,
        roundType: session.type,
        userDifficulty: session.difficulty,
      }).baseTier;
    const peak = session.peakTier ?? session.finalTier ?? base;
    return peak !== base ? `Tier ${base}→${peak}/10` : `Tier ${peak}/10`;
  })();

  const handleDownloadPDF = async () => {
    if (isDownloadingRef.current) return;
    isDownloadingRef.current = true;
    const startedCacheKey = cacheKey;
    try {
      setDownloading(true);
      setExportStatus('idle');
      const { downloadEvaluationSummaryPdf } = await import(
        '../lib/pdfEvaluationExport'
      );
      if (
        !isMountedRef.current ||
        lastCacheKeyRef.current !== startedCacheKey
      ) {
        return;
      }
      downloadEvaluationSummaryPdf({
        session,
        evaluation,
        skillRows,
        questionReviews,
        tierDisplay,
      });
      if (
        !isMountedRef.current ||
        lastCacheKeyRef.current !== startedCacheKey
      ) {
        return;
      }
      setExportStatus('success');
      if (exportResetTimerRef.current !== null) {
        window.clearTimeout(exportResetTimerRef.current);
      }
      exportResetTimerRef.current = window.setTimeout(() => {
        exportResetTimerRef.current = null;
        if (
          isMountedRef.current &&
          lastCacheKeyRef.current === startedCacheKey
        ) {
          setExportStatus('idle');
        }
      }, 3000);
    } catch (error) {
      console.error('Failed to export PDF summary', {
        name: error instanceof Error ? error.name : 'Error',
      });
      if (
        isMountedRef.current &&
        lastCacheKeyRef.current === startedCacheKey
      ) {
        setExportStatus('error');
      }
    } finally {
      if (lastCacheKeyRef.current === startedCacheKey) {
        isDownloadingRef.current = false;
      }
      if (
        isMountedRef.current &&
        lastCacheKeyRef.current === startedCacheKey
      ) {
        setDownloading(false);
      }
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-14">

      {(evaluation.fallback ||
        evaluation.warning ||
        evaluationError ||
        !hasCandidateAnswers) && (
        <div
          role="status"
          className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed min-w-0">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
            <div className="break-words min-w-0">
              {evaluationError ||
                evaluation.warning ||
                (!hasCandidateAnswers
                  ? 'No candidate answers were recorded in this session, so this scorecard was omitted from permanent practice history.'
                  : 'Evaluation generated via offline transcript rubric.')}
            </div>
          </div>
          {evaluation.fallback && (
            <button
              type="button"
              disabled={cooldownSeconds > 0}
              onClick={() => void fetchEvaluation(true)}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-amber-500/50 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              <RefreshCcw size={13} aria-hidden="true" />
              <span>
                {cooldownSeconds > 0
                  ? `Wait ${cooldownSeconds}s`
                  : 'Retry Live AI Evaluation'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Executive Summary Banner */}
      <div className="amoled-surface rounded-2xl p-5 sm:p-6 md:p-8 min-w-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe]">
              <span className="break-words">{companyLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="break-words">{roleLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="break-words">{typeLabel}</span>
              {typeof session.experience === 'number' &&
                Number.isFinite(session.experience) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {session.experience >= 25
                      ? '25+ yrs'
                      : `${session.experience} yrs`}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-violet-700 dark:text-violet-300 font-medium">
                {tierDisplay}
              </span>
              <span aria-hidden="true">·</span>
              <span className="break-words">{difficultyLabel}</span>
              {session.resumeProfile && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-violet-700 dark:text-violet-300 font-medium break-words">
                    Resume: {resumeFileLabel}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-[#140f1f] dark:text-white tracking-tight [text-wrap:balance]">
              Post-Interview Executive Summary
            </h1>
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${verdictColor}`}
            >
              <Award size={14} aria-hidden="true" className="shrink-0" />
              <span>Hire Readiness: {verdictLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-6 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-2xl px-6 py-4">
            <div>
              <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-medium mb-1">
                Overall Score
              </div>
              <AnimatedScoreNumber
                score={overallScore}
                reducedMotion={prefersReducedMotion}
              />
            </div>
          </div>
        </div>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-6 mt-6 border-t border-[#e4ddf5] dark:border-[#26193f]">
          {/* Tab Switcher */}
          <div
            role="tablist"
            aria-label="Interview summary views"
            onKeyDown={(e) => {
              if (
                isComposingShortcutEvent(e.nativeEvent) ||
                e.repeat ||
                hasSystemModifierKey(e.nativeEvent)
              ) {
                return;
              }
              const order: SummaryTab[] = ['scorecard', 'qa', 'roadmap'];
              const mappedKey =
                e.key === 'ArrowRight'
                  ? 'ArrowDown'
                  : e.key === 'ArrowLeft'
                    ? 'ArrowUp'
                    : e.key;
              const nextIdx = getNextMenuFocusIndex(
                order.indexOf(activeTab),
                mappedKey,
                order.length
              );
              if (nextIdx !== null) {
                e.preventDefault();
                setActiveTab(order[nextIdx]);
                const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                tabs[nextIdx]?.focus();
                tabs[nextIdx]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
              }
            }}
            className="flex flex-wrap items-center gap-1.5 p-1 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl"
          >
            <button
              id={tabId('scorecard')}
              type="button"
              role="tab"
              aria-selected={activeTab === 'scorecard'}
              aria-controls={panelId('scorecard')}
              tabIndex={activeTab === 'scorecard' ? 0 : -1}
              onClick={() => setActiveTab('scorecard')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                activeTab === 'scorecard'
                  ? 'amoled-btn-primary text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              <BarChart3 size={14} aria-hidden="true" />
              <span>Executive Scorecard</span>
            </button>

            <button
              id={tabId('qa')}
              type="button"
              role="tab"
              aria-selected={activeTab === 'qa'}
              aria-controls={panelId('qa')}
              tabIndex={activeTab === 'qa' ? 0 : -1}
              onClick={() => setActiveTab('qa')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                activeTab === 'qa'
                  ? 'amoled-btn-primary text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              <MessageCircle size={14} aria-hidden="true" />
              <span>Q&amp;A Breakdown ({questionReviews.length})</span>
            </button>

            <button
              id={tabId('roadmap')}
              type="button"
              role="tab"
              aria-selected={activeTab === 'roadmap'}
              aria-controls={panelId('roadmap')}
              tabIndex={activeTab === 'roadmap' ? 0 : -1}
              onClick={() => setActiveTab('roadmap')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                activeTab === 'roadmap'
                  ? 'amoled-btn-primary text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              <ListChecks size={14} aria-hidden="true" />
              <span>Action Plan &amp; Deep Dive</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span role="status" aria-live="polite" className="sr-only">
              {downloading
                ? 'Generating PDF summary'
                : exportStatus === 'success'
                  ? 'PDF summary saved'
                  : exportStatus === 'error'
                    ? 'PDF export failed'
                    : ''}
            </span>
            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={downloading}
              aria-busy={downloading}
              title="Export complete scorecard, competency metrics, Q&A breakdown, and action plan as a formatted PDF"
              className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black ${
                exportStatus === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : exportStatus === 'error'
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300'
                    : 'bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border-[#e4ddf5] dark:border-[#26193f] text-violet-700 dark:text-violet-300'
              }`}
            >
              {downloading ? (
                <Loader2 size={14} aria-hidden="true" className="animate-spin" />
              ) : exportStatus === 'success' ? (
                <CheckCircle2 size={14} aria-hidden="true" />
              ) : exportStatus === 'error' ? (
                <AlertTriangle size={14} aria-hidden="true" />
              ) : (
                <Download size={14} aria-hidden="true" />
              )}
              <span>
                {downloading
                  ? 'Generating PDF...'
                  : exportStatus === 'success'
                    ? 'PDF Summary Saved'
                    : exportStatus === 'error'
                      ? 'Export Failed — Retry'
                      : 'Export PDF Summary'}
              </span>
            </button>
            <button
              type="button"
              onClick={onRetake}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-white flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              <RefreshCcw size={14} aria-hidden="true" />
              <span>New Session</span>
            </button>
            <button
              type="button"
              onClick={onDashboard}
              className="px-3.5 py-2 rounded-xl bg-violet-600/12 hover:bg-violet-600/20 border border-violet-500/40 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Dashboard</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tab 1: Executive Scorecard with Staggered Circular Rings */}
      {activeTab === 'scorecard' && (
        <div
          id={panelId('scorecard')}
          role="tabpanel"
          aria-labelledby={tabId('scorecard')}
          tabIndex={0}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
        >
          <div className="lg:col-span-7 amoled-surface rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
                Competency Breakdown
              </h2>
              <span className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-mono tabular-nums">
                0–100 Scale
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {skillRows.map((skill, idx) => (
                <CircularCompetencyRing
                  key={skill.label}
                  label={skill.label}
                  value={skill.value}
                  index={idx}
                  reducedMotion={prefersReducedMotion}
                />
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="amoled-surface rounded-2xl p-6 space-y-3 min-w-0">
              <div className="flex items-center gap-2 text-violet-700 dark:text-violet-400">
                <Target size={18} aria-hidden="true" className="shrink-0" />
                <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
                  Executive Takeaway
                </h2>
              </div>
              <p className="text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                {evaluation.overallSummary?.trim() ||
                  'No overall summary was returned for this session.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
              <div className="amoled-surface rounded-2xl p-5 space-y-2 min-w-0">
                <div className="flex items-center gap-2 text-purple-700 dark:text-purple-400 text-sm font-semibold">
                  <MessageCircle size={16} aria-hidden="true" className="shrink-0" />
                  <span>Communication</span>
                </div>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
                  {evaluation.speakingSkills?.trim() ||
                    'No communication feedback was returned for this session.'}
                </p>
              </div>
              <div className="amoled-surface rounded-2xl p-5 space-y-2 min-w-0">
                <div className="flex items-center gap-2 text-violet-700 dark:text-violet-400 text-sm font-semibold">
                  <Code2 size={16} aria-hidden="true" className="shrink-0" />
                  <span>Technical Accuracy</span>
                </div>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
                  {evaluation.technicalSkills?.trim() ||
                    'No technical accuracy feedback was returned for this session.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Question-by-Question Review */}
      {activeTab === 'qa' && (
        <div
          id={panelId('qa')}
          role="tabpanel"
          aria-labelledby={tabId('qa')}
          tabIndex={0}
          className="space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
        >
          {questionReviews.length === 0 ? (
            <div className="amoled-surface rounded-2xl p-10 text-center space-y-4">
              <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
                Complete at least one Q&amp;A turn during the interview to inspect
                question-by-question feedback.
              </p>
              <button
                type="button"
                onClick={onRetake}
                className="px-4 py-2 rounded-xl amoled-btn-primary text-white text-xs font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
              >
                Start New Session
              </button>
            </div>
          ) : (
            questionReviews.map((item, idx) => {
              const isOpen = expandedReviewIdx === idx;
              const verdictText = item.verdict?.trim() || 'Reviewed';
              const verdictStyle =
                verdictText === 'Strong'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : verdictText === 'Partial'
                    ? 'text-violet-700 dark:text-violet-400'
                    : 'text-rose-700 dark:text-rose-400';

              return (
                <div
                  key={idx}
                  className="amoled-surface rounded-2xl overflow-hidden min-w-0"
                >
                  <button
                    id={qaTriggerId(idx)}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={qaPanelId(idx)}
                    onClick={() =>
                      setExpandedReviewIdx(isOpen ? null : idx)
                    }
                    className="w-full p-5 flex items-start justify-between gap-4 text-left hover:bg-[#f3effb]/60 dark:hover:bg-[#120b1f]/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe]">
                        <span className="font-mono text-violet-700 dark:text-violet-400 font-semibold">
                          Q{idx + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${verdictStyle}`}>
                          {verdictText}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#140f1f] dark:text-white font-semibold">
                          {safeRoundedScore(item.rating)}/100
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-[#140f1f] dark:text-white leading-snug break-words">
                        {item.question?.trim() || 'Interview Question'}
                      </h3>
                    </div>
                    <div className="text-[#5a5170] dark:text-[#a69cbe] shrink-0 pt-1">
                      {isOpen ? (
                        <ChevronUp size={18} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={18} aria-hidden="true" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div
                      id={qaPanelId(idx)}
                      role="region"
                      aria-labelledby={qaTriggerId(idx)}
                      className="px-5 pb-6 pt-3 border-t border-[#e4ddf5] dark:border-[#26193f] space-y-4 text-sm"
                    >
                      <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-4 space-y-1 min-w-0">
                        <div className="text-xs font-semibold text-[#5a5170] dark:text-[#a69cbe]">
                          Your Response
                        </div>
                        <p className="text-[#140f1f] dark:text-[#e9e4f5] leading-relaxed text-xs sm:text-sm whitespace-pre-wrap break-words">
                          {item.candidateAnswer?.trim() || 'No response recorded.'}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-4 space-y-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                            <AlertTriangle size={14} aria-hidden="true" className="shrink-0" />
                            <span>Interviewer Critique</span>
                          </div>
                          <p className="text-xs sm:text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                            {item.feedback?.trim() ||
                              'No specific critique was returned for this answer.'}
                          </p>
                        </div>

                        <div className="bg-[#f3effb] dark:bg-[#120b1f] border border-violet-300 dark:border-violet-500/35 rounded-xl p-4 space-y-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
                            <CheckCircle2 size={14} aria-hidden="true" className="shrink-0" />
                            <span>Ideal Benchmark Answer</span>
                          </div>
                          <p className="text-xs sm:text-sm text-[#24173d] dark:text-violet-100 leading-relaxed break-words">
                            {item.idealAnswer?.trim() ||
                              'No benchmark answer was returned for this question.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 3: Action Plan & Deep Dive */}
      {activeTab === 'roadmap' && (
        <div
          id={panelId('roadmap')}
          role="tabpanel"
          aria-labelledby={tabId('roadmap')}
          tabIndex={0}
          className="space-y-6 outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="amoled-surface rounded-2xl p-6 space-y-4 min-w-0">
              <h2 className="text-base font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
                <AlertTriangle size={17} aria-hidden="true" className="text-amber-700 dark:text-amber-400 shrink-0" />
                <span>Priority Improvements</span>
              </h2>
              {safeImprovements.length > 0 ? (
                <ul className="space-y-3">
                  {safeImprovements.map((imp: string, i: number) => (
                    <li
                      key={i}
                      className="flex gap-3 text-sm text-[#362f47] dark:text-[#d8d0ea] bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 min-w-0"
                    >
                      <span className="font-mono text-xs font-bold text-violet-700 dark:text-violet-400 pt-0.5 tabular-nums shrink-0">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed break-words min-w-0">{imp}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
                  No specific improvement items were returned for this session.
                </p>
              )}
            </div>

            <div className="amoled-surface rounded-2xl p-6 space-y-4 min-w-0">
              <h2 className="text-base font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
                <BookOpen size={17} aria-hidden="true" className="text-violet-700 dark:text-violet-400 shrink-0" />
                <span>Targeted Study Topics</span>
              </h2>
              {safeStudyTopics.length > 0 ? (
                <ul className="space-y-3">
                  {safeStudyTopics.map((topic: string, i: number) => (
                    <li
                      key={i}
                      className="flex gap-3 text-sm text-[#362f47] dark:text-[#d8d0ea] bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 min-w-0"
                    >
                      <span className="font-mono text-xs font-bold text-purple-700 dark:text-purple-400 pt-0.5 tabular-nums shrink-0">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed break-words min-w-0">{topic}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
                  No follow-up study topics were recorded for this session.
                </p>
              )}
            </div>
          </div>

          <div className="amoled-surface rounded-2xl p-6 md:p-8 space-y-4 min-w-0">
            <div className="flex items-center gap-2.5 pb-3 border-b border-[#e4ddf5] dark:border-[#26193f]">
              <Target aria-hidden="true" className="text-violet-700 dark:text-violet-400 shrink-0" size={20} />
              <h2 className="text-lg font-bold text-[#140f1f] dark:text-white">
                Comprehensive Deep-Dive Analysis
              </h2>
            </div>
            <div className="space-y-3 text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
              {typeof evaluation.deepDive === 'string' && evaluation.deepDive.trim() ? (
                evaluation.deepDive
                  .split('\n')
                  .map((paragraph: string, idx: number) =>
                    paragraph.trim() ? <p key={idx}>{paragraph}</p> : null
                  )
              ) : (
                <p className="text-[#5a5170] dark:text-[#a69cbe]">
                  No detailed deep-dive narrative available for this session.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
