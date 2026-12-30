import React, { useState, useEffect, useId, useRef, useCallback } from 'react';
import { ChatMessage, InterviewConfig } from '../types';
import {
  getCompanyPlaybook,
  getLevelCalibration,
} from '../lib/interviewPlaybooks';
import { getPrewarmSnapshot } from '../lib/interviewPrewarm';
import { useSpeechSynthesis } from '../hooks/useSpeechSynthesis';
import { useAudioVisualizer } from '../hooks/useAudioVisualizer';
import { getNowMs, useLiveTurnController } from '../hooks/useLiveTurnController';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
  isSubmitShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  clampLiveScratchpad,
  extractSpeechRecognitionDelta,
  hasLiveSubmittableAnswer,
  MAX_LIVE_ANSWER_CHARS,
  mergeTranscriptSegment,
  shouldScheduleAutoSubmit,
} from '../lib/liveTranscript';
import { LiveInterviewerStage } from './live/LiveInterviewerStage';
import { LiveResumeDrawer } from './live/LiveResumeDrawer';
import { LiveMediaTranscriptPane } from './live/LiveMediaTranscriptPane';
import { LiveScratchpadControlsPane } from './live/LiveScratchpadControlsPane';
import { Building2, Clock } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface SpeechRecognitionAlternativeLike {
  transcript?: string | null;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike | null;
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

export function LiveInterviewView({
  config,
  onComplete,
  onCancel,
}: LiveInterviewViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const headingId = useId();
  const playbook = getCompanyPlaybook(config.company);
  const calibration = getLevelCalibration(config.experience, config.difficulty);
  const silencePatienceMs =
    Number.isFinite(calibration.silencePatienceMs) &&
    calibration.silencePatienceMs > 0
      ? calibration.silencePatienceMs
      : 4000;
  const initialSeconds =
    Number.isFinite(calibration.recommendedMinutes) &&
    calibration.recommendedMinutes > 0
      ? Math.round(calibration.recommendedMinutes * 60)
      : 1800;

  const [timeLeft, setTimeLeft] = useState(initialSeconds);
  const [answerText, setAnswerText] = useState('');
  const [scratchpadMode, setScratchpadMode] = useState<'code' | 'notes'>(() =>
    config.type === 'System Design' || config.type === 'Behavioural'
      ? 'notes'
      : 'code'
  );
  const [scratchpadText, setScratchpadText] = useState('');
  const [attachScratchpad, setAttachScratchpad] = useState(true);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [webcamError, setWebcamError] = useState(false);
  const [webcamErrorMessage, setWebcamErrorMessage] = useState('');
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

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
  const strictModeRef = useRef(Boolean(config.strictMode));
  const isMicOnRef = useRef(true);
  const isThinkingRef = useRef(true);
  const isRecognizingRef = useRef(false);
  const answerTextRef = useRef('');
  const scratchpadTextRef = useRef('');
  const scratchpadModeRef = useRef<'code' | 'notes'>(scratchpadMode);
  const attachScratchpadRef = useRef(true);
  const persistedTranscriptRef = useRef('');
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcriptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const liveTranscriptEndRef = useRef<HTMLDivElement>(null);
  const visualizerCanvasRef = useRef<HTMLCanvasElement>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const cameraEnabledRef = useRef(true);
  const isUnmountedRef = useRef(false);
  const hasTerminatedRef = useRef(false);
  const announcedFiveMinRef = useRef(false);
  const announcedOneMinRef = useRef(false);

  const stopRecognition = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec && isRecognizingRef.current) {
      try {
        rec.abort();
      } catch {
        // ignore abort failure
      }
    }
    isRecognizingRef.current = false;
  }, []);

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
          !isUnmountedRef.current &&
          !hasTerminatedRef.current &&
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

  const {
    baseTier,
    activeTier,
    peakTier,
    tierShift,
    interviewPhase,
    connectionPhase,
    history,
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
  } = useLiveTurnController({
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
  });

  useEffect(() => {
    isUnmountedRef.current = false;
    logTransition('Mounted live interview workspace', {
      prewarm: getPrewarmSnapshot(config),
    });
    return () => {
      isUnmountedRef.current = true;
      logTransition('Unmounted live interview workspace');
    };
  }, [config, logTransition]);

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
    } catch (err: unknown) {
      console.warn('[LiveInterview] Error enumerating camera devices:', {
        name: err instanceof Error ? err.name : 'UnknownError',
      });
    }
  }, []);

  useEffect(() => {
    void refreshVideoDevices();
    return () => {
      stopWebcamStream();
    };
  }, [refreshVideoDevices, stopWebcamStream]);

  useEffect(() => {
    cameraEnabledRef.current = cameraEnabled;
    if (!cameraEnabled) {
      stopWebcamStream();
    }
  }, [cameraEnabled, stopWebcamStream]);

  const handleWebcamError = (err: string | DOMException) => {
    console.warn('[LiveInterview] Webcam error:', {
      name:
        typeof err === 'string'
          ? 'MediaError'
          : err?.name || 'UnknownMediaError',
    });
    stopWebcamStream();
    setWebcamError(true);
    const msg =
      typeof err === 'string'
        ? err
        : err?.message || err?.name || 'Could not start video source';
    setWebcamErrorMessage(msg);
  };

  const handleWebcamSuccess = (stream: MediaStream) => {
    if (
      isUnmountedRef.current ||
      hasTerminatedRef.current ||
      !cameraEnabledRef.current
    ) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop failure
        }
      });
      return;
    }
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

  useEffect(() => {
    if (transcriptTextareaRef.current) {
      transcriptTextareaRef.current.scrollTop =
        transcriptTextareaRef.current.scrollHeight;
    }
    if (liveTranscriptEndRef.current) {
      liveTranscriptEndRef.current.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'end',
      });
    }
  }, [answerText, history, prefersReducedMotion]);

  useEffect(() => {
    isMicOnRef.current = isMicOn;
    isThinkingRef.current = isThinking;
    isSpeakingRef.current = isSpeaking;

    if (recognitionRef.current) {
      if (
        !isUnmountedRef.current &&
        !hasTerminatedRef.current &&
        isMicOn &&
        !isThinking &&
        !isSpeaking
      ) {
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

  // Silence detection for auto-submit (active typing or scratchpad edits reset countdown)
  useEffect(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }

    if (
      shouldScheduleAutoSubmit({
        autoSubmitEnabled,
        isMicOn,
        isThinking,
        isSpeaking,
        isSubmitting: isSubmittingRef.current,
        hasTerminated: hasTerminatedRef.current,
        historyLength: history.length,
        answerText,
      })
    ) {
      silenceTimerRef.current = setTimeout(() => {
        if (
          !isUnmountedRef.current &&
          !hasTerminatedRef.current &&
          shouldScheduleAutoSubmit({
            autoSubmitEnabled,
            isMicOn: isMicOnRef.current,
            isThinking: isThinkingRef.current,
            isSpeaking: isSpeakingRef.current,
            isSubmitting: isSubmittingRef.current,
            hasTerminated: hasTerminatedRef.current,
            historyLength: history.length,
            answerText: answerTextRef.current,
          })
        ) {
          submitCandidateInteraction();
        }
      }, silencePatienceMs);
    }

    return () => {
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
    };
  }, [
    answerText,
    attachScratchpad,
    autoSubmitEnabled,
    history.length,
    isMicOn,
    isSpeaking,
    isSubmittingRef,
    isThinking,
    scratchpadText,
    silencePatienceMs,
    submitCandidateInteraction,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const extWindow = window as ExtendedWindow;
    const SpeechRecognitionCtor =
      extWindow.SpeechRecognition || extWindow.webkitSpeechRecognition;
    if (SpeechRecognitionCtor) {
      const recognition = new SpeechRecognitionCtor();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (isSpeakingRef.current || hasTerminatedRef.current) return;

        const { finalDelta, interimDelta } = extractSpeechRecognitionDelta(
          event.results,
          event.resultIndex
        );
        if (!finalDelta && !interimDelta) return;

        const merged = mergeTranscriptSegment(
          persistedTranscriptRef.current,
          finalDelta,
          interimDelta
        );
        persistedTranscriptRef.current = merged.persisted;
        setAnswerText(merged.displayText);
      };

      recognition.onend = () => {
        isRecognizingRef.current = false;
        if (
          !isUnmountedRef.current &&
          !hasTerminatedRef.current &&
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
        if (isUnmountedRef.current || hasTerminatedRef.current) return;
        if (event.error === 'not-allowed') {
          setIsMicOn(false);
          setMicNotice(
            'Microphone access was blocked. Allow microphone permission in your browser or continue typing your answer.'
          );
        } else if (event.error === 'audio-capture') {
          setIsMicOn(false);
          setMicNotice(
            'No working microphone was detected. Check your input device or type your answer instead.'
          );
        } else if (event.error === 'network') {
          setIsMicOn(false);
          setMicNotice(
            'Speech recognition lost its network connection. Toggle the microphone to retry or continue typing.'
          );
        }
      };

      if (
        !hasTerminatedRef.current &&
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
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      stopSpeech();
    };
  }, [isSpeakingRef, stopSpeech]);

  useEffect(() => {
    if (openingError || hasTerminatedRef.current) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [openingError]);

  const cleanupBeforeExit = useCallback(() => {
    hasTerminatedRef.current = true;
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    abortActiveRequests();
    stopRecognition();
    stopSpeech();
    stopWebcamStream();
  }, [abortActiveRequests, stopRecognition, stopSpeech, stopWebcamStream]);

  useEffect(() => {
    if (openingError || hasTerminatedRef.current) return;
    if (timeLeft <= 300 && timeLeft > 60 && !announcedFiveMinRef.current) {
      announcedFiveMinRef.current = true;
      setLiveAnnouncement('Five minutes remaining in the interview.');
    } else if (timeLeft <= 60 && timeLeft > 0 && !announcedOneMinRef.current) {
      announcedOneMinRef.current = true;
      setLiveAnnouncement('One minute remaining in the interview.');
    }
  }, [openingError, timeLeft]);

  const safeComplete = useCallback(
    (
      nextHistory: ChatMessage[],
      tierMeta: { baseTier: number; finalTier: number; peakTier: number }
    ) => {
      try {
        onComplete(nextHistory, tierMeta);
      } catch {
        hasTerminatedRef.current = false;
        setMicNotice(
          'Could not finish and evaluate this session. Please try again.'
        );
      }
    },
    [onComplete]
  );

  const safeCancel = useCallback(() => {
    try {
      onCancel();
    } catch {
      hasTerminatedRef.current = false;
      setMicNotice('Could not discard this session. Please try again.');
    }
  }, [onCancel]);

  useEffect(() => {
    if (
      timeLeft === 0 &&
      !openingError &&
      !isThinking &&
      !hasTerminatedRef.current
    ) {
      cleanupBeforeExit();
      safeComplete(Array.isArray(history) ? history : [], {
        baseTier,
        finalTier: activeTier,
        peakTier,
      });
    }
  }, [
    activeTier,
    baseTier,
    cleanupBeforeExit,
    history,
    isThinking,
    openingError,
    peakTier,
    safeComplete,
    timeLeft,
  ]);

  const formatTime = (seconds: number) => {
    const safeSeconds =
      typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
        ? Math.floor(seconds)
        : 0;
    const mins = Math.floor(safeSeconds / 60);
    const secs = safeSeconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleScratchpadKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (isComposingShortcutEvent(e.nativeEvent)) return;
    if (e.key === 'Tab' && !hasSystemModifierKey(e.nativeEvent)) {
      e.preventDefault();
      const target = e.currentTarget;
      const currentValue = target.value;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = clampLiveScratchpad(
        currentValue.substring(0, start) + '  ' + currentValue.substring(end)
      );
      const nextCaret = Math.min(start + 2, updated.length);
      setScratchpadText(updated);
      requestAnimationFrame(() => {
        if (!isUnmountedRef.current && !hasTerminatedRef.current) {
          target.selectionStart = target.selectionEnd = nextCaret;
        }
      });
    } else if (
      isSubmitShortcutEvent(e.nativeEvent) &&
      !isThinking &&
      history.length > 0 &&
      hasLiveSubmittableAnswer(answerText, scratchpadText, attachScratchpad)
    ) {
      e.preventDefault();
      submitCandidateInteraction();
    }
  };

  const safeHistory = Array.isArray(history) ? history : [];
  const safeCompany =
    typeof config.company === 'string' && config.company.trim()
      ? config.company.trim()
      : 'Target Company';
  const safeRole =
    typeof config.role === 'string' && config.role.trim()
      ? config.role.trim()
      : 'Interview Role';
  const resume = config.resumeProfile;
  const safeResumeFileName =
    typeof resume?.fileName === 'string' && resume.fileName.trim()
      ? resume.fileName.trim()
      : 'Uploaded Resume';
  const safeArchetypeLabel =
    typeof playbook?.archetype === 'string' && playbook.archetype.trim()
      ? playbook.archetype.split('·')[0].trim() || 'Adaptive'
      : 'Adaptive';
  const latestInterviewerMessage = [...safeHistory]
    .reverse()
    .find((msg) => msg.role === 'interviewer');

  const hasSubmittableContent = hasLiveSubmittableAnswer(
    answerText,
    scratchpadText,
    attachScratchpad
  );

  return (
    <section
      aria-labelledby={headingId}
      className="w-full max-w-7xl mx-auto min-h-[calc(100vh-2rem)] flex flex-col gap-5 pb-6 min-w-0"
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top Studio Header Bar */}
      <div className="amoled-surface rounded-2xl p-4 sm:px-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 min-w-0">
        <div className="flex items-start sm:items-center gap-4 min-w-0 w-full lg:w-auto">
          <div
            aria-hidden="true"
            className="w-11 h-11 rounded-xl bg-violet-100 dark:bg-violet-600/20 border border-violet-300 dark:border-violet-500/35 flex items-center justify-center shrink-0"
          >
            <Building2
              className="text-violet-700 dark:text-violet-400"
              size={22}
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <h1
              id={headingId}
              className="text-lg font-bold text-[#140f1f] dark:text-white tracking-tight break-words"
            >
              {safeCompany} · {safeRole}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5 min-w-0">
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
                  <span className="text-purple-700 dark:text-purple-400 font-medium break-all sm:break-words min-w-0">
                    Resume Active ({safeResumeFileName})
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto justify-between lg:justify-end min-w-0">
          <div
            role="timer"
            aria-live="off"
            aria-label={`Time remaining: ${formatTime(timeLeft)}`}
            className="flex items-center gap-2 bg-white dark:bg-black px-3.5 py-2 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] shrink-0"
          >
            <Clock
              size={15}
              aria-hidden="true"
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (hasTerminatedRef.current) return;
                cleanupBeforeExit();
                safeCancel();
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => {
                if (hasTerminatedRef.current) return;
                cleanupBeforeExit();
                safeComplete(safeHistory, {
                  baseTier,
                  finalTier: activeTier,
                  peakTier,
                });
              }}
              className="amoled-btn-primary text-white px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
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
        {(errorToast || micNotice) && !openingError && (
          <motion.div
            role="alert"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-3 text-xs font-medium min-w-0"
          >
            <span className="flex-1 min-w-0 break-words text-left sm:text-center">
              {errorToast || micNotice}
            </span>
            {!errorToast && micNotice && (
              <button
                type="button"
                onClick={() => setMicNotice(null)}
                className="rounded px-1.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                Dismiss
              </button>
            )}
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
            const bounded = value.slice(0, MAX_LIVE_ANSWER_CHARS);
            setAnswerText(bounded);
            persistedTranscriptRef.current = bounded;
          }}
          onToggleMic={() => {
            setMicNotice(null);
            const next = !isMicOn;
            setIsMicOn(next);
            setLiveAnnouncement(
              next ? 'Microphone enabled.' : 'Microphone muted.'
            );
          }}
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
          archetypeLabel={safeArchetypeLabel}
          onScratchpadModeChange={setScratchpadMode}
          onScratchpadTextChange={(value) =>
            setScratchpadText(clampLiveScratchpad(value))
          }
          onScratchpadKeyDown={handleScratchpadKeyDown}
          onToggleAttachScratchpad={setAttachScratchpad}
          onToggleVoiceEnabled={() => {
            const next = !voiceEnabled;
            setVoiceEnabled(next);
            setLiveAnnouncement(
              next ? 'Interviewer voice enabled.' : 'Interviewer voice muted.'
            );
          }}
          onToggleVoiceGender={() => {
            const next = voiceGender === 'female' ? 'male' : 'female';
            setVoiceGender(next);
            setLiveAnnouncement(`Switched interviewer voice to ${next}.`);
          }}
          onToggleAutoSubmit={() => {
            const next = !autoSubmitEnabled;
            setAutoSubmitEnabled(next);
            setLiveAnnouncement(
              next ? 'Auto-submit enabled.' : 'Auto-submit paused.'
            );
          }}
          onToggleCamera={() => {
            const next = !cameraEnabled;
            setCameraEnabled(next);
            setLiveAnnouncement(next ? 'Camera enabled.' : 'Camera turned off.');
          }}
          onToggleTranscript={() => {
            const next = !showTranscript;
            setShowTranscript(next);
            setLiveAnnouncement(
              next ? 'Transcript shown.' : 'Transcript hidden.'
            );
          }}
          onToggleStrictMode={() => {
            const next = !strictMode;
            setStrictMode(next);
            setLiveAnnouncement(
              next ? 'Strict mode enabled.' : 'Strict mode disabled.'
            );
          }}
          onToggleResumeDrawer={() => {
            const next = !showResumeDrawer;
            setShowResumeDrawer(next);
            setLiveAnnouncement(
              next ? 'Resume drawer opened.' : 'Resume drawer closed.'
            );
          }}
        />
      </div>
    </section>
  );
}
