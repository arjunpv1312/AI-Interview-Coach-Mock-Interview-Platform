import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChatMessage, InterviewConfig, InterviewPhase } from '../types';
import {
  getCompanyPlaybook,
  getLevelCalibration,
} from '../lib/interviewPlaybooks';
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
import { useSpeechSynthesis } from '../hooks/useSpeechSynthesis';
import { useAudioVisualizer } from '../hooks/useAudioVisualizer';
import {
  ConnectionPhase,
  LiveInterviewerStage,
} from './live/LiveInterviewerStage';
import { LiveResumeDrawer } from './live/LiveResumeDrawer';
import { LiveMediaTranscriptPane } from './live/LiveMediaTranscriptPane';
import { LiveScratchpadControlsPane } from './live/LiveScratchpadControlsPane';
import { Building2, Clock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type ExtendedWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

interface LiveInterviewViewProps {
  config: InterviewConfig;
  onComplete: (
    history: ChatMessage[],
    tierMeta?: { baseTier: number; finalTier: number; peakTier: number }
  ) => void;
  onCancel: () => void;
}

function getNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function LiveInterviewView({
  config,
  onComplete,
  onCancel,
}: LiveInterviewViewProps) {
  const playbook = getCompanyPlaybook(config.company);
  const calibration = getLevelCalibration(config.experience, config.difficulty);
  const silencePatienceMs = calibration.silencePatienceMs;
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

  const [connectionPhase, setConnectionPhase] = useState<ConnectionPhase>(() => {
    const snap = getPrewarmSnapshot(config);
    return snap.exists && snap.status === 'resolved'
      ? 'preparing-to-start'
      : 'waiting-for-connection';
  });

  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [timeLeft, setTimeLeft] = useState(
    () => calibration.recommendedMinutes * 60
  );
  const [answerText, setAnswerText] = useState('');
  const [scratchpadMode, setScratchpadMode] = useState<'code' | 'notes'>(() =>
    config.type === 'System Design' || config.type === 'Behavioural'
      ? 'notes'
      : 'code'
  );
  const [scratchpadText, setScratchpadText] = useState('');
  const [attachScratchpad, setAttachScratchpad] = useState(true);

  const [isThinking, setIsThinking] = useState(true);
  const [openingError, setOpeningError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [turnCount, setTurnCount] = useState(1);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [errorToast, setErrorToast] = useState('');
  const [webcamError, setWebcamError] = useState(false);
  const [webcamErrorMessage, setWebcamErrorMessage] = useState('');

  // Session Control Toggles
  const [isMicOn, setIsMicOn] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [autoSubmitEnabled, setAutoSubmitEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [showTranscript, setShowTranscript] = useState(true);
  const [showResumeDrawer, setShowResumeDrawer] = useState(false);
  const [strictMode, setStrictMode] = useState(Boolean(config.strictMode));
  const [voiceGender, setVoiceGender] = useState<'male' | 'female'>('female');

  const mountTimestampRef = useRef<number>(getNowMs());
  const historyRef = useRef<ChatMessage[]>([]);
  const strictModeRef = useRef(Boolean(config.strictMode));
  const isMicOnRef = useRef(true);
  const isThinkingRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const isRecognizingRef = useRef(false);
  const answerTextRef = useRef('');
  const scratchpadTextRef = useRef('');
  const scratchpadModeRef = useRef<'code' | 'notes'>(scratchpadMode);
  const attachScratchpadRef = useRef(true);
  const persistedTranscriptRef = useRef('');
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcriptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const liveTranscriptEndRef = useRef<HTMLDivElement>(null);
  const visualizerCanvasRef = useRef<HTMLCanvasElement>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const openingPromiseRef = useRef<Promise<PrewarmedTurnResult | null> | null>(
    null
  );
  const isUnmountedRef = useRef(false);
  const hasAutoCompletedRef = useRef(false);

  const { isSpeaking, isSpeakingRef, speakText, stopSpeech } =
    useSpeechSynthesis({
      voiceEnabled,
      voiceGender,
      isUnmountedRef,
      onBeforeSpeak: () => {
        if (recognitionRef.current && isRecognizingRef.current) {
          try {
            recognitionRef.current.abort();
            isRecognizingRef.current = false;
          } catch {
            // ignore
          }
        }
      },
      onFinishSpeaking: () => {
        if (
          recognitionRef.current &&
          isMicOnRef.current &&
          !isThinkingRef.current &&
          !isRecognizingRef.current
        ) {
          try {
            recognitionRef.current.start();
            isRecognizingRef.current = true;
          } catch {
            // ignore
          }
        }
      },
    });

  const audioTelemetry = useAudioVisualizer({
    isMicOn,
    visualizerCanvasRef,
    isThinkingRef,
    isSpeakingRef,
  });

  const logTransition = useCallback(
    (event: string, meta?: Record<string, unknown>) => {
      const elapsedMs = Math.round(getNowMs() - mountTimestampRef.current);
      console.info(`[LiveInterview] ${event}`, {
        tPlusMs: elapsedMs,
        company: config.company,
        role: config.role,
        type: config.type,
        ...meta,
      });
    },
    [config.company, config.role, config.type]
  );

  useEffect(() => {
    isUnmountedRef.current = false;
    logTransition('Mounted live interview workspace', {
      prewarm: getPrewarmSnapshot(config),
    });
    return () => {
      isUnmountedRef.current = true;
      if (errorToastTimerRef.current) {
        clearTimeout(errorToastTimerRef.current);
      }
      logTransition('Unmounted live interview workspace');
    };
  }, [config, logTransition]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    strictModeRef.current = strictMode;
  }, [strictMode]);

  useEffect(() => {
    scratchpadTextRef.current = scratchpadText;
  }, [scratchpadText]);

  useEffect(() => {
    scratchpadModeRef.current = scratchpadMode;
  }, [scratchpadMode]);

  useEffect(() => {
    attachScratchpadRef.current = attachScratchpad;
  }, [attachScratchpad]);

  const stopWebcamStream = useCallback(() => {
    const activeStream = webcamStreamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop failure
        }
      });
      webcamStreamRef.current = null;
    }
  }, []);

  const refreshVideoDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
        return;
      }
      const mediaDevices = await navigator.mediaDevices.enumerateDevices();
      if (isUnmountedRef.current) return;
      const videoDevices = mediaDevices.filter(
        (device) => device.kind === 'videoinput' && Boolean(device.deviceId)
      );
      setDevices(videoDevices);
      if (videoDevices.length > 0) {
        setSelectedDeviceId((prev) => {
          if (prev && videoDevices.some((d) => d.deviceId === prev)) {
            return prev;
          }
          return videoDevices[0].deviceId;
        });
      }
    } catch (err) {
      console.warn('[LiveInterview] Error enumerating camera devices:', err);
    }
  }, []);

  useEffect(() => {
    void refreshVideoDevices();
    return () => {
      stopWebcamStream();
    };
  }, [refreshVideoDevices, stopWebcamStream]);

  useEffect(() => {
    if (!cameraEnabled) {
      stopWebcamStream();
    }
  }, [cameraEnabled, stopWebcamStream]);

  const handleWebcamError = (err: string | DOMException) => {
    console.warn('[LiveInterview] Webcam error:', err);
    stopWebcamStream();
    setWebcamError(true);
    const msg =
      typeof err === 'string'
        ? err
        : err?.message || err?.name || 'Could not start video source';
    setWebcamErrorMessage(msg);
  };

  const handleWebcamSuccess = (stream: MediaStream) => {
    if (webcamStreamRef.current && webcamStreamRef.current !== stream) {
      stopWebcamStream();
    }
    webcamStreamRef.current = stream;
    setWebcamError(false);
    setWebcamErrorMessage('');
    void refreshVideoDevices();
  };

  const retryWebcam = () => {
    stopWebcamStream();
    setWebcamError(false);
    setWebcamErrorMessage('');
    setSelectedDeviceId('');
    setCameraEnabled(true);
  };

  const buildInteractPayload = useCallback(
    (currentHistory: ChatMessage[]) => ({
      company: config.company,
      role: config.role,
      type: config.type,
      difficulty: config.difficulty,
      experience: config.experience,
      resumeProfile: config.resumeProfile || null,
      startWithResume: config.startWithResume !== false,
      strictMode: strictModeRef.current,
      focusTopics: config.focusTopics || '',
      history: currentHistory,
    }),
    [config]
  );

  const postInteractWithRetry = useCallback(
    async (
      currentHistory: ChatMessage[],
      maxAttempts = 2
    ): Promise<PrewarmedTurnResult> => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const started = getNowMs();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 24000);
        try {
          logTransition('Dispatching /api/interact request', {
            attempt: attempt + 1,
            historyLength: currentHistory.length,
          });
          const res = await apiFetch('/api/interact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildInteractPayload(currentHistory)),
            signal: controller.signal,
          });
          clearTimeout(timer);
          const durationMs = Math.round(getNowMs() - started);
          const textResponse = await res.text();
          try {
            const parsed = JSON.parse(textResponse) as PrewarmedTurnResult;
            logTransition('Received /api/interact response', {
              status: res.status,
              durationMs,
              phase: parsed?.phase,
              difficultyTier: parsed?.difficultyTier,
              hasError: Boolean(parsed?.error),
            });
            if (res.status === 429 || parsed?.quotaExceeded) {
              markQuotaCooldown();
              return { ...parsed, error: true, quotaExceeded: true };
            }
            if (!res.ok) {
              return {
                ...parsed,
                error: true,
                text:
                  parsed?.text ||
                  'Unable to reach the AI interviewer right now. Please retry.',
              };
            }
            return parsed;
          } catch {
            logTransition('Failed parsing /api/interact JSON', {
              status: res.status,
              durationMs,
            });
            return {
              error: true,
              text: "I'm having trouble connecting to the server. Please try again.",
            };
          }
        } catch (err: unknown) {
          clearTimeout(timer);
          lastErr = err;
          logTransition('Network error on /api/interact', {
            attempt: attempt + 1,
            message: err instanceof Error ? err.message : String(err),
          });
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 450));
          }
        }
      }
      throw lastErr || new Error('Connection timed out');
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
        strictMode: strictModeRef.current,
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
    [config]
  );

  const isErrorResponsePayload = (data: PrewarmedTurnResult | null) => {
    if (!data || !data.text) return true;
    return Boolean(
      data.error ||
        data.quotaExceeded ||
        data.text.includes('having a technical issue') ||
        data.text.includes('high load') ||
        data.text.includes('API key is missing') ||
        data.text.includes('Gemini API Key')
    );
  };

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
            !isErrorResponsePayload(prewarmed)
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

        if (isErrorResponsePayload(data)) {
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
          setOpeningError(msg);
          setErrorToast(msg);
          setIsThinking(false);
          isThinkingRef.current = false;
          return;
        }

        const totalArrivalMs = Math.round(getNowMs() - mountTimestampRef.current);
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
        setOpeningError(null);
        setErrorToast('');
        syncAdaptiveTierFromResponseRef.current(data!, []);
        const questionText = data!.text!.trim();
        const aiMessage: ChatMessage = {
          role: 'interviewer',
          text: questionText,
          phase: data?.phase || 'Warm-Up',
        };
        setHistory((prev) => (prev.length === 0 ? [aiMessage] : prev));
        setIsThinking(false);
        isThinkingRef.current = false;
        speakTextRef.current(questionText);
      })
      .catch((err: unknown) => {
        clearTimeout(stagePromotionTimer);
        if (cancelled || isUnmountedRef.current) return;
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
        setOpeningError(msg);
        setErrorToast(msg);
        setIsThinking(false);
        isThinkingRef.current = false;
      });

    return () => {
      cancelled = true;
      clearTimeout(stagePromotionTimer);
    };
  }, [config]);

  const retryOpeningQuestion = async () => {
    const retryStarted = getNowMs();
    logTransition('User triggered Retry Opening Question');
    clearPrewarmedOpeningTurn(config);
    openingPromiseRef.current = null;
    setOpeningError(null);
    setErrorToast('');
    setConnectionPhase('waiting-for-connection');
    setIsThinking(true);
    isThinkingRef.current = true;

    const retryPromoteTimer = setTimeout(() => {
      if (!isUnmountedRef.current && isThinkingRef.current) {
        setConnectionPhase('preparing-to-start');
      }
    }, 900);

    try {
      const data = await postInteractWithRetry([]);
      clearTimeout(retryPromoteTimer);
      if (isUnmountedRef.current) return;
      if (isErrorResponsePayload(data)) {
        const msg =
          data?.text || 'Still unable to reach the AI interviewer. Please retry.';
        logTransition('Retry failed with error payload', {
          retryElapsedMs: Math.round(getNowMs() - retryStarted),
          msg,
        });
        setConnectionPhase('error');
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
      syncAdaptiveTierFromResponse(data, []);
      const questionText = data.text!.trim();
      setHistory([
        { role: 'interviewer', text: questionText, phase: data.phase || 'Warm-Up' },
      ]);
      setIsThinking(false);
      isThinkingRef.current = false;
      speakText(questionText);
    } catch (err: unknown) {
      clearTimeout(retryPromoteTimer);
      if (isUnmountedRef.current) return;
      logTransition('Retry request threw error', {
        retryElapsedMs: Math.round(getNowMs() - retryStarted),
        error: err instanceof Error ? err.message : String(err),
      });
      const msg = 'Connection interrupted while loading the opening question.';
      setConnectionPhase('error');
      setOpeningError(msg);
      setErrorToast(msg);
      setIsThinking(false);
      isThinkingRef.current = false;
    }
  };

  useEffect(() => {
    if (transcriptTextareaRef.current) {
      transcriptTextareaRef.current.scrollTop =
        transcriptTextareaRef.current.scrollHeight;
    }
    if (liveTranscriptEndRef.current) {
      liveTranscriptEndRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      });
    }
  }, [answerText, history]);

  useEffect(() => {
    isMicOnRef.current = isMicOn;
    isThinkingRef.current = isThinking;
    isSpeakingRef.current = isSpeaking;

    if (recognitionRef.current) {
      if (isMicOn && !isThinking && !isSpeaking) {
        if (!isRecognizingRef.current) {
          try {
            recognitionRef.current.start();
            isRecognizingRef.current = true;
          } catch {
            // ignore
          }
        }
      } else if (isRecognizingRef.current) {
        try {
          recognitionRef.current.abort();
          isRecognizingRef.current = false;
        } catch {
          // ignore
        }
      }
    }
  }, [isMicOn, isSpeaking, isSpeakingRef, isThinking]);

  useEffect(() => {
    answerTextRef.current = answerText;
  }, [answerText]);

  const submitCandidateInteraction = useCallback(
    async (textOverride?: string) => {
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }

      if (isSubmittingRef.current || isThinkingRef.current) return;

      const rawSpoken = textOverride ?? answerTextRef.current;
      const trimmedSpoken = rawSpoken.trim();
      const attachedNotes =
        !textOverride && attachScratchpadRef.current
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
      const currentMessage: ChatMessage = {
        role: 'candidate',
        text:
          trimmedSpoken ||
          `Shared ${currentMode === 'code' ? 'code' : 'notes'} in scratchpad.`,
        ...(attachedNotes
          ? { scratchpad: attachedNotes, scratchpadMode: currentMode }
          : {}),
      };
      const newHistory = [...previousHistory, currentMessage];

      logTransition('Submitting candidate turn', {
        turnNumber: turnCount + 1,
        spokenLength: trimmedSpoken.length,
        hasScratchpad: Boolean(attachedNotes),
        scratchpadMode: attachedNotes ? currentMode : undefined,
      });

      setHistory(newHistory);
      historyRef.current = newHistory;
      if (!textOverride) {
        setAnswerText('');
        persistedTranscriptRef.current = '';
      }
      setIsThinking(true);
      isThinkingRef.current = true;
      setTurnCount((prev) => prev + 1);
      setErrorToast('');

      try {
        const data = await postInteractWithRetry(newHistory);
        if (isUnmountedRef.current) return;

        if (isErrorResponsePayload(data)) {
          setHistory(previousHistory);
          historyRef.current = previousHistory;
          if (!textOverride) {
            setAnswerText(rawSpoken);
            persistedTranscriptRef.current = rawSpoken;
          }
          setErrorToast(
            data.text || 'API connection failed. Please try submitting again.'
          );
          if (errorToastTimerRef.current) {
            clearTimeout(errorToastTimerRef.current);
          }
          errorToastTimerRef.current = setTimeout(() => {
            if (!isUnmountedRef.current) setErrorToast('');
          }, 5000);
        } else {
          syncAdaptiveTierFromResponse(data, newHistory);
          const replyText = (
            data.text || 'Walk me through how that behaves under edge cases.'
          ).trim();
          const aiMessage: ChatMessage = {
            role: 'interviewer',
            text: replyText,
            phase: data.phase,
          };
          const updated = [...newHistory, aiMessage];
          setHistory(updated);
          historyRef.current = updated;
          speakText(replyText);
        }
      } catch (e: unknown) {
        if (isUnmountedRef.current) return;
        console.warn(
          '[LiveInterview] Interaction request failed:',
          e instanceof Error ? e.message : e
        );
        setHistory(previousHistory);
        historyRef.current = previousHistory;
        if (!textOverride) {
          setAnswerText(rawSpoken);
          persistedTranscriptRef.current = rawSpoken;
        }
        setErrorToast(
          'Temporary network interruption. Your answer and scratchpad are preserved—please click Send Response.'
        );
        if (errorToastTimerRef.current) {
          clearTimeout(errorToastTimerRef.current);
        }
        errorToastTimerRef.current = setTimeout(() => {
          if (!isUnmountedRef.current) setErrorToast('');
        }, 6000);
      } finally {
        isSubmittingRef.current = false;
        if (!isUnmountedRef.current) {
          setIsThinking(false);
          isThinkingRef.current = false;
        }
      }
    },
    [
      logTransition,
      postInteractWithRetry,
      speakText,
      stopSpeech,
      syncAdaptiveTierFromResponse,
      turnCount,
    ]
  );

  // Silence detection for auto-submit
  useEffect(() => {
    if (
      autoSubmitEnabled &&
      isMicOn &&
      answerText.trim() &&
      !isThinking &&
      !isSpeaking &&
      history.length > 0
    ) {
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = setTimeout(() => {
        if (
          !isThinkingRef.current &&
          !isSpeakingRef.current &&
          !isSubmittingRef.current &&
          answerTextRef.current.trim().length > 5
        ) {
          submitCandidateInteraction();
        }
      }, silencePatienceMs);
    }
    return () => {
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, [
    answerText,
    isMicOn,
    isThinking,
    isSpeaking,
    autoSubmitEnabled,
    silencePatienceMs,
    history.length,
    submitCandidateInteraction,
  ]);

  useEffect(() => {
    const extWindow = window as ExtendedWindow;
    const SpeechRecognitionCtor =
      extWindow.SpeechRecognition || extWindow.webkitSpeechRecognition;
    if (SpeechRecognitionCtor) {
      const recognition = new SpeechRecognitionCtor();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (isSpeakingRef.current) return;

        let finalStr = '';
        let interimStr = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalStr += event.results[i][0].transcript;
          } else {
            interimStr += event.results[i][0].transcript;
          }
        }

        if (finalStr) {
          persistedTranscriptRef.current += finalStr + ' ';
        }

        setAnswerText(persistedTranscriptRef.current + interimStr);
      };

      recognition.onend = () => {
        isRecognizingRef.current = false;
        if (
          recognitionRef.current === recognition &&
          isMicOnRef.current &&
          !isThinkingRef.current &&
          !isSpeakingRef.current
        ) {
          try {
            recognition.start();
            isRecognizingRef.current = true;
          } catch {
            // ignore
          }
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        isRecognizingRef.current = false;
        if (
          event.error === 'not-allowed' ||
          event.error === 'audio-capture' ||
          event.error === 'network'
        ) {
          setIsMicOn(false);
        }
      };

      if (
        isMicOnRef.current &&
        !isThinkingRef.current &&
        !isSpeakingRef.current
      ) {
        try {
          recognition.start();
          isRecognizingRef.current = true;
        } catch {
          // ignore
        }
      }
    }

    return () => {
      if (recognitionRef.current) {
        const rec = recognitionRef.current;
        rec.onresult = null;
        rec.onend = null;
        rec.onerror = null;
        try {
          rec.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        isRecognizingRef.current = false;
      }
      stopSpeech();
    };
  }, [isSpeakingRef, stopSpeech]);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (timeLeft === 0 && !isThinking && !hasAutoCompletedRef.current) {
      hasAutoCompletedRef.current = true;
      stopSpeech();
      stopWebcamStream();
      onComplete(history, { baseTier, finalTier: activeTier, peakTier });
    }
  }, [
    timeLeft,
    isThinking,
    history,
    onComplete,
    baseTier,
    activeTier,
    peakTier,
    stopSpeech,
    stopWebcamStream,
  ]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleStuck = () => {
    submitCandidateInteraction(
      "I'm unsure about that detail. Could you give me a quick hint or narrow down the constraint?"
    );
  };

  const repeatLastAudio = () => {
    const lastMsg = [...history]
      .reverse()
      .find((msg) => msg.role === 'interviewer');
    if (lastMsg) {
      speakText(lastMsg.text);
    }
  };

  const handleScratchpadKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated =
        scratchpadText.substring(0, start) +
        '  ' +
        scratchpadText.substring(end);
      setScratchpadText(updated);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    } else if (
      (e.ctrlKey || e.metaKey) &&
      e.key === 'Enter' &&
      !isThinking &&
      history.length > 0 &&
      (answerText.trim() || (attachScratchpad && scratchpadText.trim()))
    ) {
      e.preventDefault();
      submitCandidateInteraction();
    }
  };

  const resume = config.resumeProfile;
  const latestInterviewerMessage = [...history]
    .reverse()
    .find((msg) => msg.role === 'interviewer');

  const hasSubmittableContent =
    Boolean(answerText.trim()) ||
    Boolean(attachScratchpad && scratchpadText.trim());

  return (
    <div className="w-full max-w-7xl mx-auto min-h-[calc(100vh-2rem)] flex flex-col gap-5 pb-6">
      {/* Top Studio Header Bar */}
      <div className="amoled-surface rounded-2xl p-4 sm:px-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-violet-100 dark:bg-violet-600/20 border border-violet-300 dark:border-violet-500/35 flex items-center justify-center shrink-0">
            <Building2
              className="text-violet-700 dark:text-violet-400"
              size={22}
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#140f1f] dark:text-white tracking-tight truncate">
              {config.company} · {config.role}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
              <span>{config.type}</span>
              <span aria-hidden="true">·</span>
              <span>
                {calibration.tier} ({calibration.yearsDisplay})
              </span>
              <span aria-hidden="true">·</span>
              <span>{config.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-violet-700 dark:text-violet-300 font-medium">
                Tier {activeTier}/10
                {tierShift === 'up'
                  ? ' · Stepped Up'
                  : tierShift === 'down'
                    ? ' · Guided'
                    : ''}
              </span>
              {resume && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-purple-700 dark:text-purple-400 font-medium">
                    Resume Active ({resume.fileName})
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto justify-between lg:justify-end shrink-0">
          <div className="flex items-center gap-2 bg-white dark:bg-black px-3.5 py-2 rounded-xl border border-[#e4ddf5] dark:border-[#26193f]">
            <Clock
              size={15}
              className="text-violet-700 dark:text-violet-400"
            />
            <span
              className={`font-mono text-sm font-semibold tabular-nums ${
                timeLeft < 300
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-[#140f1f] dark:text-white'
              }`}
            >
              {formatTime(timeLeft)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                stopWebcamStream();
                onCancel();
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                stopWebcamStream();
                onComplete(history, {
                  baseTier,
                  finalTier: activeTier,
                  peakTier,
                });
              }}
              className="amoled-btn-primary text-white px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              End &amp; Evaluate
            </button>
          </div>
        </div>
      </div>

      <LiveInterviewerStage
        company={config.company}
        roundType={config.type}
        voiceGender={voiceGender}
        voiceEnabled={voiceEnabled}
        isThinking={isThinking}
        isSpeaking={isSpeaking}
        isMicOn={isMicOn}
        turnCount={turnCount}
        interviewPhase={interviewPhase}
        connectionPhase={connectionPhase}
        openingError={openingError}
        latestInterviewerMessage={latestInterviewerMessage}
        onStopSpeech={stopSpeech}
        onReplayAudio={repeatLastAudio}
        onRetryOpening={retryOpeningQuestion}
      />

      <AnimatePresence>
        {errorToast && !openingError && (
          <motion.div
            role="alert"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-center text-xs font-medium"
          >
            {errorToast}
          </motion.div>
        )}
      </AnimatePresence>

      <LiveResumeDrawer
        open={showResumeDrawer}
        resume={resume}
        onClose={() => setShowResumeDrawer(false)}
      />

      {/* Main Balanced Studio Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <LiveMediaTranscriptPane
          company={config.company}
          cameraEnabled={cameraEnabled}
          webcamError={webcamError}
          webcamErrorMessage={webcamErrorMessage}
          facingMode={facingMode}
          devices={devices}
          selectedDeviceId={selectedDeviceId}
          isMicOn={isMicOn}
          isThinking={isThinking}
          isSpeaking={isSpeaking}
          autoSubmitEnabled={autoSubmitEnabled}
          silencePatienceMs={silencePatienceMs}
          connectionPhase={connectionPhase}
          answerText={answerText}
          hasSubmittableContent={hasSubmittableContent}
          showTranscript={showTranscript}
          history={history}
          audioTelemetry={audioTelemetry}
          visualizerCanvasRef={visualizerCanvasRef}
          transcriptTextareaRef={transcriptTextareaRef}
          liveTranscriptEndRef={liveTranscriptEndRef}
          onWebcamSuccess={handleWebcamSuccess}
          onWebcamError={handleWebcamError}
          onRetryWebcam={retryWebcam}
          onSelectDevice={(deviceId) => {
            setSelectedDeviceId(deviceId);
            setWebcamError(false);
          }}
          onToggleCameraFacing={() => {
            setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
            setWebcamError(false);
          }}
          onAnswerChange={(value) => {
            setAnswerText(value);
            persistedTranscriptRef.current = value;
          }}
          onToggleMic={() => setIsMicOn((prev) => !prev)}
          onRequestHint={handleStuck}
          onSubmitAnswer={() => submitCandidateInteraction()}
        />

        <LiveScratchpadControlsPane
          scratchpadMode={scratchpadMode}
          scratchpadText={scratchpadText}
          attachScratchpad={attachScratchpad}
          voiceEnabled={voiceEnabled}
          voiceGender={voiceGender}
          autoSubmitEnabled={autoSubmitEnabled}
          silencePatienceMs={silencePatienceMs}
          cameraEnabled={cameraEnabled}
          showTranscript={showTranscript}
          strictMode={strictMode}
          hasResume={Boolean(resume)}
          showResumeDrawer={showResumeDrawer}
          archetypeLabel={playbook.archetype.split('·')[0].trim()}
          onScratchpadModeChange={setScratchpadMode}
          onScratchpadTextChange={setScratchpadText}
          onScratchpadKeyDown={handleScratchpadKeyDown}
          onToggleAttachScratchpad={setAttachScratchpad}
          onToggleVoiceEnabled={() => setVoiceEnabled((v) => !v)}
          onToggleVoiceGender={() =>
            setVoiceGender((g) => (g === 'female' ? 'male' : 'female'))
          }
          onToggleAutoSubmit={() => setAutoSubmitEnabled((v) => !v)}
          onToggleCamera={() => setCameraEnabled((v) => !v)}
          onToggleTranscript={() => setShowTranscript((v) => !v)}
          onToggleStrictMode={() => setStrictMode((v) => !v)}
          onToggleResumeDrawer={() => setShowResumeDrawer((v) => !v)}
        />
      </div>
    </div>
  );
}
