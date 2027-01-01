import { useState, useEffect, useRef, useCallback } from 'react';
import { ChatMessage, InterviewConfig, InterviewPhase } from '../types';
import {
  DifficultyOrchestrator,
  TierShiftDirection,
} from '../lib/DifficultyOrchestrator';
import {
  PrewarmedTurnResult,
  clearPrewarmedOpeningTurn,
  getPrewarmSnapshot,
  markQuotaCooldown,
  peekOrStartPrewarmedOpeningTurn,
} from '../lib/interviewPrewarm';
import { apiFetch } from '../lib/sessionToken';
import { ConnectionPhase } from '../components/live/LiveInterviewerStage';

export type TurnLifecycleState =
  | 'loading-opening'
  | 'opening-error'
  | 'ready'
  | 'submitting-turn'
  | 'closed';

export interface InteractRequestPayload {
  company: string;
  role: string;
  type: InterviewConfig['type'];
  difficulty: InterviewConfig['difficulty'];
  experience: number;
  resumeProfile: InterviewConfig['resumeProfile'] | null;
  startWithResume: boolean;
  strictMode: boolean;
  focusTopics: string;
  history: ChatMessage[];
}

export interface TurnSubmissionStateSnapshot {
  previousHistory: ChatMessage[];
  previousTurnCount: number;
  restoredAnswerText?: string;
}

export interface OptimisticTurnCommitResult {
  nextHistory: ChatMessage[];
  nextTurnCount: number;
  snapshot: TurnSubmissionStateSnapshot;
}

export interface RollbackTurnState {
  history: ChatMessage[];
  turnCount: number;
  answerText?: string;
}

export interface ExecuteInteractOptions {
  payload: InteractRequestPayload;
  signal?: AbortSignal;
  maxAttempts?: number;
  timeoutMs?: number;
  backoffMs?: number;
  fetchFn?: (input: string, init?: RequestInit) => Promise<Response>;
  onQuotaExceeded?: () => void;
  onLog?: (event: string, meta?: Record<string, unknown>) => void;
}

export function getNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'AbortError';
}

function createAbortError(): Error {
  if (typeof DOMException === 'function') {
    return new DOMException('Request aborted', 'AbortError');
  }
  const err = new Error('Request aborted');
  err.name = 'AbortError';
  return err;
}

export function isErrorTurnPayload(data: PrewarmedTurnResult | null): boolean {
  if (!data || typeof data.text !== 'string' || !data.text.trim()) return true;
  return Boolean(
    data.error ||
      data.quotaExceeded ||
      data.text.includes('having a technical issue') ||
      data.text.includes('high load') ||
      data.text.includes('API key is missing') ||
      data.text.includes('Gemini API Key')
  );
}

export function computeOptimisticTurnCommit(
  previousHistory: ChatMessage[],
  previousTurnCount: number,
  candidateMessage: ChatMessage,
  rawSpoken: string,
  hasTextOverride: boolean
): OptimisticTurnCommitResult {
  const nextHistory = [...previousHistory, candidateMessage];
  return {
    nextHistory,
    nextTurnCount: previousTurnCount + 1,
    snapshot: {
      previousHistory,
      previousTurnCount,
      ...(!hasTextOverride ? { restoredAnswerText: rawSpoken } : {}),
    },
  };
}

export function computeTurnRollback(
  snapshot: TurnSubmissionStateSnapshot
): RollbackTurnState {
  return {
    history: snapshot.previousHistory,
    turnCount: snapshot.previousTurnCount,
    ...(snapshot.restoredAnswerText !== undefined
      ? { answerText: snapshot.restoredAnswerText }
      : {}),
  };
}

export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function executeInteractWithRetry({
  payload,
  signal,
  maxAttempts = 2,
  timeoutMs = 24000,
  backoffMs = 450,
  fetchFn = apiFetch,
  onQuotaExceeded = () => markQuotaCooldown(),
  onLog,
}: ExecuteInteractOptions): Promise<PrewarmedTurnResult> {
  const safeMaxAttempts = Number.isFinite(maxAttempts)
    ? Math.max(1, Math.floor(maxAttempts))
    : 1;
  const safeTimeoutMs = Number.isFinite(timeoutMs) ? Math.max(100, timeoutMs) : 24000;
  const safeBackoffMs = Number.isFinite(backoffMs) ? Math.max(0, backoffMs) : 450;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < safeMaxAttempts; attempt++) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    const started = getNowMs();
    const attemptController = new AbortController();
    let timedOut = false;

    const onParentAbort = () => attemptController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, safeTimeoutMs);

    try {
      onLog?.('Dispatching /api/interact request', {
        attempt: attempt + 1,
        historyLength: Array.isArray(payload.history) ? payload.history.length : 0,
      });
      const res = await fetchFn('/api/interact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: attemptController.signal,
      });

      const durationMs = Math.round(getNowMs() - started);
      const textResponse = await res.text();
      try {
        const rawParsed: unknown = JSON.parse(textResponse);
        if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
          onLog?.('Received non-object /api/interact JSON', {
            status: res.status,
            durationMs,
          });
          return {
            error: true,
            text: "I'm having trouble connecting to the server. Please try again.",
          };
        }
        const parsed = rawParsed as PrewarmedTurnResult;
        onLog?.('Received /api/interact response', {
          status: res.status,
          durationMs,
          phase: parsed.phase,
          difficultyTier: parsed.difficultyTier,
          hasError: Boolean(parsed.error),
        });
        if (res.status === 429 || parsed.quotaExceeded) {
          onQuotaExceeded();
          return { ...parsed, error: true, quotaExceeded: true };
        }
        if (!res.ok) {
          const safeErrorText =
            typeof parsed.text === 'string' && parsed.text.trim()
              ? parsed.text
              : 'Unable to reach the AI interviewer right now. Please retry.';
          return {
            ...parsed,
            error: true,
            text: safeErrorText,
          };
        }
        return parsed;
      } catch {
        onLog?.('Failed parsing /api/interact JSON', {
          status: res.status,
          durationMs,
        });
        return {
          error: true,
          text: "I'm having trouble connecting to the server. Please try again.",
        };
      }
    } catch (err: unknown) {
      // Immediate exit without retrying if the caller/session aborted this controller
      if (signal?.aborted && !timedOut) {
        throw isAbortError(err) ? err : createAbortError();
      }

      lastErr = err;
      onLog?.('Network error on /api/interact', {
        attempt: attempt + 1,
        message: err instanceof Error ? err.message : String(err),
      });
      if (attempt < safeMaxAttempts - 1) {
        await sleepWithAbort(safeBackoffMs, signal);
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }
  throw lastErr || new Error('Connection timed out');
}

interface SpeechRecognitionControl {
  stop(): void;
  abort(): void;
}

export interface UseLiveTurnControllerOptions {
  config: InterviewConfig;
  strictModeRef: React.RefObject<boolean>;
  isUnmountedRef: React.RefObject<boolean>;
  isThinkingRef: React.MutableRefObject<boolean>;
  recognitionRef: React.RefObject<SpeechRecognitionControl | null>;
  isMicOnRef: React.RefObject<boolean>;
  isRecognizingRef: React.MutableRefObject<boolean>;
  answerTextRef: React.RefObject<string>;
  setAnswerText: React.Dispatch<React.SetStateAction<string>>;
  persistedTranscriptRef: React.MutableRefObject<string>;
  scratchpadTextRef: React.RefObject<string>;
  scratchpadModeRef: React.RefObject<'code' | 'notes'>;
  attachScratchpadRef: React.RefObject<boolean>;
  silenceTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  speakText: (text: string) => void;
  stopSpeech: () => void;
  logTransition: (event: string, meta?: Record<string, unknown>) => void;
}

export function useLiveTurnController({
  config,
  strictModeRef,
  isUnmountedRef,
  isThinkingRef,
  recognitionRef,
  isMicOnRef,
  isRecognizingRef,
  answerTextRef,
  setAnswerText,
  persistedTranscriptRef,
  scratchpadTextRef,
  scratchpadModeRef,
  attachScratchpadRef,
  silenceTimerRef,
  speakText,
  stopSpeech,
  logTransition,
}: UseLiveTurnControllerOptions) {
  const initialPlan = DifficultyOrchestrator.orchestrate({
    company: config.company,
    role: config.role,
    experienceYears: config.experience,
    roundType: config.type,
    userDifficulty: config.difficulty,
    strictMode: Boolean(config.strictMode),
  });

  const [baseTier] = useState<number>(initialPlan.baseTier);
  const [activeTier, setActiveTier] = useState<number>(initialPlan.tier);
  const [peakTier, setPeakTier] = useState<number>(initialPlan.tier);
  const [tierShift, setTierShift] = useState<TierShiftDirection>('steady');
  const [interviewPhase, setInterviewPhase] = useState<InterviewPhase>('Warm-Up');
  const [turnLifecycle, setTurnLifecycle] =
    useState<TurnLifecycleState>('loading-opening');

  const [connectionPhase, setConnectionPhase] = useState<ConnectionPhase>(() => {
    const snap = getPrewarmSnapshot(config);
    return snap.exists && snap.status === 'resolved'
      ? 'preparing-to-start'
      : 'waiting-for-connection';
  });

  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(true);
  const [openingError, setOpeningError] = useState<string | null>(null);
  const [turnCount, setTurnCount] = useState(1);
  const [errorToast, setErrorToast] = useState('');

  const mountTimestampRef = useRef<number>(getNowMs());
  const historyRef = useRef<ChatMessage[]>([]);
  const turnCountRef = useRef<number>(1);
  const isSubmittingRef = useRef(false);
  const turnLifecycleRef = useRef<TurnLifecycleState>('loading-opening');
  const errorToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryPromoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTurnAbortRef = useRef<AbortController | null>(null);
  const openingPromiseRef = useRef<Promise<PrewarmedTurnResult | null> | null>(
    null
  );

  useEffect(() => {
    turnLifecycleRef.current = turnLifecycle;
  }, [turnLifecycle]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    turnCountRef.current = turnCount;
  }, [turnCount]);

  const showTimedErrorToast = useCallback(
    (message: string, durationMs = 5000) => {
      setErrorToast(message);
      if (errorToastTimerRef.current) {
        clearTimeout(errorToastTimerRef.current);
      }
      errorToastTimerRef.current = setTimeout(() => {
        if (!isUnmountedRef.current) setErrorToast('');
      }, durationMs);
    },
    [isUnmountedRef]
  );

  const abortActiveRequests = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (errorToastTimerRef.current) {
      clearTimeout(errorToastTimerRef.current);
      errorToastTimerRef.current = null;
    }
    if (retryPromoteTimerRef.current) {
      clearTimeout(retryPromoteTimerRef.current);
      retryPromoteTimerRef.current = null;
    }
    if (activeTurnAbortRef.current) {
      activeTurnAbortRef.current.abort();
      activeTurnAbortRef.current = null;
    }
    clearPrewarmedOpeningTurn(config);
    turnLifecycleRef.current = 'closed';
    setTurnLifecycle('closed');
  }, [config, silenceTimerRef]);

  useEffect(() => {
    return () => {
      if (errorToastTimerRef.current) {
        clearTimeout(errorToastTimerRef.current);
        errorToastTimerRef.current = null;
      }
      if (retryPromoteTimerRef.current) {
        clearTimeout(retryPromoteTimerRef.current);
        retryPromoteTimerRef.current = null;
      }
      if (activeTurnAbortRef.current) {
        activeTurnAbortRef.current.abort();
        activeTurnAbortRef.current = null;
      }
    };
  }, []);

  const buildInteractPayload = useCallback(
    (currentHistory: ChatMessage[]): InteractRequestPayload => ({
      company: config.company,
      role: config.role,
      type: config.type,
      difficulty: config.difficulty,
      experience: config.experience,
      resumeProfile: config.resumeProfile || null,
      startWithResume: config.startWithResume !== false,
      strictMode: Boolean(strictModeRef.current),
      focusTopics: config.focusTopics || '',
      history: currentHistory,
    }),
    [config, strictModeRef]
  );

  const postInteractWithRetry = useCallback(
    async (
      currentHistory: ChatMessage[],
      maxAttempts = 2
    ): Promise<PrewarmedTurnResult> => {
      activeTurnAbortRef.current?.abort();
      const controller = new AbortController();
      activeTurnAbortRef.current = controller;
      try {
        return await executeInteractWithRetry({
          payload: buildInteractPayload(currentHistory),
          signal: controller.signal,
          maxAttempts,
          onLog: logTransition,
        });
      } finally {
        if (activeTurnAbortRef.current === controller) {
          activeTurnAbortRef.current = null;
        }
      }
    },
    [buildInteractPayload, logTransition]
  );

  const syncAdaptiveTierFromResponse = useCallback(
    (
      data: {
        difficultyTier?: number;
        tierShift?: TierShiftDirection;
        phase?: InterviewPhase;
      },
      currentHistory: ChatMessage[]
    ) => {
      const localPlan = DifficultyOrchestrator.orchestrate({
        company: config.company,
        role: config.role,
        experienceYears: config.experience,
        roundType: config.type,
        userDifficulty: config.difficulty,
        strictMode: Boolean(strictModeRef.current),
        history: currentHistory,
      });
      const resolvedTier =
        typeof data.difficultyTier === 'number'
          ? data.difficultyTier
          : localPlan.tier;
      setActiveTier(resolvedTier);
      setPeakTier((prev) => Math.max(prev, resolvedTier));
      setTierShift(data.tierShift || localPlan.tierShift);
      setInterviewPhase(data.phase || localPlan.phase);
    },
    [config, strictModeRef]
  );

  const speakTextRef = useRef(speakText);
  speakTextRef.current = speakText;
  const postInteractWithRetryRef = useRef(postInteractWithRetry);
  postInteractWithRetryRef.current = postInteractWithRetry;
  const syncAdaptiveTierFromResponseRef = useRef(syncAdaptiveTierFromResponse);
  syncAdaptiveTierFromResponseRef.current = syncAdaptiveTierFromResponse;
  const logTransitionRef = useRef(logTransition);
  logTransitionRef.current = logTransition;

  // StrictMode-safe opening question loader
  useEffect(() => {
    let cancelled = false;
    const prewarmSnap = getPrewarmSnapshot(config);

    if (historyRef.current.length > 0) {
      setIsThinking(false);
      isThinkingRef.current = false;
      setConnectionPhase('active');
      setTurnLifecycle('ready');
      logTransitionRef.current(
        'History already populated; skipping opening fetch',
        { historyLength: historyRef.current.length }
      );
      return () => {
        cancelled = true;
      };
    }

    const initialConnState: ConnectionPhase =
      prewarmSnap.exists && prewarmSnap.status === 'resolved'
        ? 'preparing-to-start'
        : 'waiting-for-connection';
    setConnectionPhase(initialConnState);
    setTurnLifecycle('loading-opening');
    logTransitionRef.current(`State transition -> ${initialConnState}`, {
      prewarmStatus: prewarmSnap.status,
      prewarmAgeMs: prewarmSnap.ageMs,
    });

    const stagePromotionTimer = setTimeout(() => {
      if (
        !cancelled &&
        isThinkingRef.current &&
        historyRef.current.length === 0
      ) {
        setConnectionPhase((prev) => {
          if (prev === 'waiting-for-connection') {
            logTransitionRef.current('State transition -> preparing-to-start', {
              reason: 'Opening turn generation in progress',
            });
            return 'preparing-to-start';
          }
          return prev;
        });
      }
    }, 1200);

    if (!openingPromiseRef.current) {
      const fetchStart = getNowMs();
      logTransitionRef.current('Initiating shared openingPromiseRef', {
        prewarmExists: prewarmSnap.exists,
        prewarmStatus: prewarmSnap.status,
      });
      openingPromiseRef.current = (async () => {
        try {
          const prewarmed = await peekOrStartPrewarmedOpeningTurn(config);
          if (
            prewarmed &&
            prewarmed.text &&
            !isErrorTurnPayload(prewarmed)
          ) {
            logTransitionRef.current('Prewarmed opening turn succeeded', {
              waitMs: Math.round(getNowMs() - fetchStart),
              phase: prewarmed.phase,
            });
            return prewarmed;
          }
          logTransitionRef.current(
            'Prewarmed opening turn unusable; falling back to direct POST',
            {
              prewarmError: prewarmed?.error,
              prewarmText: prewarmed?.text?.slice(0, 60),
            }
          );
        } catch (err: unknown) {
          logTransitionRef.current(
            'Prewarm await threw; falling back to direct POST',
            {
              error: err instanceof Error ? err.message : String(err),
            }
          );
        }
        return postInteractWithRetryRef.current([]);
      })();
    } else {
      logTransitionRef.current(
        'Re-attached cleanly to existing openingPromiseRef'
      );
    }

    openingPromiseRef.current
      .then((data) => {
        clearTimeout(stagePromotionTimer);
        if (cancelled || isUnmountedRef.current) {
          logTransitionRef.current(
            'Opening promise settled after effect cleanup; ignored cleanly'
          );
          return;
        }
        clearPrewarmedOpeningTurn(config);

        if (isErrorTurnPayload(data)) {
          openingPromiseRef.current = null;
          const msg =
            data?.text ||
            'Could not generate the opening question. Click Retry below to start.';
          logTransitionRef.current(
            'State transition -> error (invalid/error opening payload)',
            {
              message: msg,
              quotaExceeded: data?.quotaExceeded,
            }
          );
          setConnectionPhase('error');
          setTurnLifecycle('opening-error');
          setOpeningError(msg);
          setErrorToast(msg);
          setIsThinking(false);
          isThinkingRef.current = false;
          return;
        }

        const totalArrivalMs = Math.round(
          getNowMs() - mountTimestampRef.current
        );
        logTransitionRef.current(
          'State transition -> active (first question arrived)',
          {
            firstQuestionArrivalMs: totalArrivalMs,
            difficultyTier: data?.difficultyTier,
            phase: data?.phase,
            questionPreview: data?.text?.slice(0, 80),
          }
        );

        setConnectionPhase('active');
        setTurnLifecycle('ready');
        setOpeningError(null);
        setErrorToast('');
        syncAdaptiveTierFromResponseRef.current(data!, []);
        const questionText = data!.text!.trim();
        const aiMessage: ChatMessage = {
          role: 'interviewer',
          text: questionText,
          phase: data?.phase || 'Warm-Up',
        };
        setHistory((prev) => {
          const next = prev.length === 0 ? [aiMessage] : prev;
          historyRef.current = next;
          return next;
        });
        setIsThinking(false);
        isThinkingRef.current = false;
        speakTextRef.current(questionText);
      })
      .catch((err: unknown) => {
        clearTimeout(stagePromotionTimer);
        if (cancelled || isUnmountedRef.current || isAbortError(err)) return;
        openingPromiseRef.current = null;
        clearPrewarmedOpeningTurn(config);
        const msg =
          'Connection timed out while preparing the opening question. Click Retry to start.';
        logTransitionRef.current(
          'State transition -> error (opening promise rejected)',
          {
            error: err instanceof Error ? err.message : String(err),
          }
        );
        setConnectionPhase('error');
        setTurnLifecycle('opening-error');
        setOpeningError(msg);
        setErrorToast(msg);
        setIsThinking(false);
        isThinkingRef.current = false;
      });

    return () => {
      cancelled = true;
      clearTimeout(stagePromotionTimer);
    };
  }, [config, isUnmountedRef]);

  const retryOpeningQuestion = useCallback(async () => {
    if (turnLifecycleRef.current === 'closed') return;
    if (retryPromoteTimerRef.current) {
      clearTimeout(retryPromoteTimerRef.current);
      retryPromoteTimerRef.current = null;
    }
    const retryStarted = getNowMs();
    logTransition('User triggered Retry Opening Question');
    clearPrewarmedOpeningTurn(config);
    openingPromiseRef.current = null;
    setOpeningError(null);
    setErrorToast('');
    setConnectionPhase('waiting-for-connection');
    turnLifecycleRef.current = 'loading-opening';
    setTurnLifecycle('loading-opening');
    setIsThinking(true);
    isThinkingRef.current = true;

    const timerId = setTimeout(() => {
      if (
        retryPromoteTimerRef.current === timerId &&
        !isUnmountedRef.current &&
        isThinkingRef.current &&
        turnLifecycleRef.current === 'loading-opening'
      ) {
        setConnectionPhase('preparing-to-start');
      }
    }, 900);
    retryPromoteTimerRef.current = timerId;

    const clearRetryTimer = () => {
      if (retryPromoteTimerRef.current === timerId) {
        clearTimeout(timerId);
        retryPromoteTimerRef.current = null;
      }
    };

    const isSessionClosed = () => turnLifecycleRef.current === 'closed';
    try {
      const data = await postInteractWithRetry([]);
      clearRetryTimer();
      if (isUnmountedRef.current || isSessionClosed()) return;
      if (isErrorTurnPayload(data)) {
        const msg =
          typeof data?.text === 'string' && data.text.trim()
            ? data.text
            : 'Still unable to reach the AI interviewer. Please retry.';
        logTransition('Retry failed with error payload', {
          retryElapsedMs: Math.round(getNowMs() - retryStarted),
          msg,
        });
        setConnectionPhase('error');
        turnLifecycleRef.current = 'opening-error';
        setTurnLifecycle('opening-error');
        setOpeningError(msg);
        setErrorToast(msg);
        setIsThinking(false);
        isThinkingRef.current = false;
        return;
      }

      logTransition('Retry succeeded -> active', {
        retryElapsedMs: Math.round(getNowMs() - retryStarted),
        phase: data.phase,
        difficultyTier: data.difficultyTier,
      });
      setConnectionPhase('active');
      turnLifecycleRef.current = 'ready';
      setTurnLifecycle('ready');
      syncAdaptiveTierFromResponse(data, []);
      const questionText = data.text!.trim();
      const initialHistory: ChatMessage[] = [
        {
          role: 'interviewer',
          text: questionText,
          phase: data.phase || 'Warm-Up',
        },
      ];
      setHistory(initialHistory);
      historyRef.current = initialHistory;
      setIsThinking(false);
      isThinkingRef.current = false;
      speakText(questionText);
    } catch (err: unknown) {
      clearRetryTimer();
      if (
        isUnmountedRef.current ||
        isSessionClosed() ||
        isAbortError(err)
      ) {
        return;
      }
      logTransition('Retry request threw error', {
        retryElapsedMs: Math.round(getNowMs() - retryStarted),
        error: err instanceof Error ? err.message : String(err),
      });
      const msg = 'Connection interrupted while loading the opening question.';
      setConnectionPhase('error');
      turnLifecycleRef.current = 'opening-error';
      setTurnLifecycle('opening-error');
      setOpeningError(msg);
      setErrorToast(msg);
      setIsThinking(false);
      isThinkingRef.current = false;
    }
  }, [
    config,
    isUnmountedRef,
    logTransition,
    postInteractWithRetry,
    speakText,
    syncAdaptiveTierFromResponse,
  ]);

  const submitCandidateInteraction = useCallback(
    async (textOverride?: string) => {
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }

      if (
        isSubmittingRef.current ||
        isThinkingRef.current ||
        turnLifecycleRef.current === 'closed'
      ) {
        return;
      }

      const rawCandidate = textOverride ?? answerTextRef.current;
      const rawSpoken = typeof rawCandidate === 'string' ? rawCandidate : '';
      const trimmedSpoken = rawSpoken.trim();
      const attachedNotes =
        !textOverride &&
        attachScratchpadRef.current &&
        typeof scratchpadTextRef.current === 'string'
          ? scratchpadTextRef.current.trim()
          : '';
      const currentMode = scratchpadModeRef.current;

      if (!trimmedSpoken && !attachedNotes) return;

      stopSpeech();
      isSubmittingRef.current = true;

      if (isMicOnRef.current && isRecognizingRef.current) {
        try {
          recognitionRef.current?.stop();
        } catch {
          // ignore
        }
        isRecognizingRef.current = false;
      }

      const previousHistory = historyRef.current;
      const previousTurnCount = turnCountRef.current;
      const currentMessage: ChatMessage = {
        role: 'candidate',
        text:
          trimmedSpoken ||
          `Shared ${currentMode === 'code' ? 'code' : 'notes'} in scratchpad.`,
        ...(attachedNotes
          ? { scratchpad: attachedNotes, scratchpadMode: currentMode }
          : {}),
      };

      const optimistic = computeOptimisticTurnCommit(
        previousHistory,
        previousTurnCount,
        currentMessage,
        rawSpoken,
        Boolean(textOverride)
      );

      logTransition('Submitting candidate turn', {
        turnNumber: optimistic.nextTurnCount,
        spokenLength: trimmedSpoken.length,
        hasScratchpad: Boolean(attachedNotes),
        scratchpadMode: attachedNotes ? currentMode : undefined,
      });

      setHistory(optimistic.nextHistory);
      historyRef.current = optimistic.nextHistory;
      setTurnCount(optimistic.nextTurnCount);
      turnCountRef.current = optimistic.nextTurnCount;
      setTurnLifecycle('submitting-turn');

      if (!textOverride) {
        setAnswerText('');
        persistedTranscriptRef.current = '';
      }
      setIsThinking(true);
      isThinkingRef.current = true;
      setErrorToast('');

      const applyRollback = () => {
        const restored = computeTurnRollback(optimistic.snapshot);
        setHistory(restored.history);
        historyRef.current = restored.history;
        setTurnCount(restored.turnCount);
        turnCountRef.current = restored.turnCount;
        if (restored.answerText !== undefined) {
          setAnswerText(restored.answerText);
          persistedTranscriptRef.current = restored.answerText;
        }
      };

      try {
        const data = await postInteractWithRetry(optimistic.nextHistory);
        if (isUnmountedRef.current) return;

        if (isErrorTurnPayload(data)) {
          applyRollback();
          setTurnLifecycle('ready');
          showTimedErrorToast(
            data.text || 'API connection failed. Please try submitting again.',
            5000
          );
        } else {
          syncAdaptiveTierFromResponse(data, optimistic.nextHistory);
          const replyText = (
            data.text || 'Walk me through how that behaves under edge cases.'
          ).trim();
          const aiMessage: ChatMessage = {
            role: 'interviewer',
            text: replyText,
            phase: data.phase,
          };
          const updated = [...optimistic.nextHistory, aiMessage];
          setHistory(updated);
          historyRef.current = updated;
          setTurnLifecycle('ready');
          speakText(replyText);
        }
      } catch (e: unknown) {
        if (isUnmountedRef.current || isAbortError(e)) return;
        console.warn(
          '[LiveInterview] Interaction request failed:',
          e instanceof Error ? e.message : e
        );
        applyRollback();
        setTurnLifecycle('ready');
        showTimedErrorToast(
          'Temporary network interruption. Your answer and scratchpad are preserved—please click Send Response.',
          6000
        );
      } finally {
        isSubmittingRef.current = false;
        if (!isUnmountedRef.current) {
          setIsThinking(false);
          isThinkingRef.current = false;
        }
      }
    },
    [
      attachScratchpadRef,
      isMicOnRef,
      isRecognizingRef,
      isUnmountedRef,
      logTransition,
      persistedTranscriptRef,
      postInteractWithRetry,
      recognitionRef,
      scratchpadModeRef,
      scratchpadTextRef,
      setAnswerText,
      showTimedErrorToast,
      silenceTimerRef,
      speakText,
      stopSpeech,
      syncAdaptiveTierFromResponse,
      answerTextRef,
    ]
  );

  const handleStuck = useCallback(() => {
    void submitCandidateInteraction(
      "I'm unsure about that detail. Could you give me a quick hint or narrow down the constraint?"
    );
  }, [submitCandidateInteraction]);

  const repeatLastAudio = useCallback(() => {
    if (!Array.isArray(historyRef.current)) return;
    const lastMsg = [...historyRef.current]
      .reverse()
      .find(
        (msg) =>
          msg?.role === 'interviewer' &&
          typeof msg.text === 'string' &&
          Boolean(msg.text.trim())
      );
    if (lastMsg) {
      speakText(lastMsg.text);
    }
  }, [speakText]);

  return {
    baseTier,
    activeTier,
    peakTier,
    tierShift,
    interviewPhase,
    turnLifecycle,
    connectionPhase,
    history,
    historyRef,
    isThinking,
    isSubmittingRef,
    openingError,
    turnCount,
    errorToast,
    retryOpeningQuestion,
    submitCandidateInteraction,
    handleStuck,
    repeatLastAudio,
    abortActiveRequests,
  };
}
