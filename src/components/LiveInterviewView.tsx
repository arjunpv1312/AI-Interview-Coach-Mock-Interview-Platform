import React, { useState, useEffect, useRef, useCallback } from 'react';
import Webcam from 'react-webcam';
import { ChatMessage, InterviewConfig } from '../types';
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
  markQuotaCooldown,
  peekOrStartPrewarmedOpeningTurn,
} from '../lib/interviewPrewarm';
import {
  Clock,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Building2,
  RefreshCcw,
  Camera,
  HelpCircle,
  Send,
  AlertCircle,
  Volume2,
  VolumeX,
  FileText,
  MessageSquare,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  X,
  Loader2,
  Square,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import maleInterviewerImg from '../assets/images/interviewer_male_1794822328504.jpg';
import femaleInterviewerImg from '../assets/images/interviewer_female_1794822328889.jpg';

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

  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [timeLeft, setTimeLeft] = useState(
    () => calibration.recommendedMinutes * 60
  );
  const [answerText, setAnswerText] = useState('');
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
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceGender, setVoiceGender] = useState<'male' | 'female'>('female');
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const historyRef = useRef<ChatMessage[]>([]);
  const strictModeRef = useRef(Boolean(config.strictMode));
  const isMicOnRef = useRef(true);
  const voiceEnabledRef = useRef(true);
  const isThinkingRef = useRef(true);
  const isSpeakingRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const isRecognizingRef = useRef(false);
  const answerTextRef = useRef('');
  const persistedTranscriptRef = useRef('');
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcriptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const liveTranscriptEndRef = useRef<HTMLDivElement>(null);
  const visualizerCanvasRef = useRef<HTMLCanvasElement>(null);

  const recognitionRef = useRef<any>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speakingSessionRef = useRef(0);
  const openingPromiseRef = useRef<Promise<PrewarmedTurnResult | null> | null>(
    null
  );
  const isUnmountedRef = useRef(false);
  const hasAutoCompletedRef = useRef(false);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    strictModeRef.current = strictMode;
  }, [strictMode]);

  useEffect(() => {
    const getDevices = async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices)
          return;
        const mediaDevices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = mediaDevices.filter(
          (device) => device.kind === 'videoinput' && Boolean(device.deviceId)
        );
        setDevices(videoDevices);
        if (videoDevices.length > 0 && videoDevices[0].deviceId) {
          setSelectedDeviceId(videoDevices[0].deviceId);
        }
      } catch (err) {
        console.warn('Error enumerating devices:', err);
      }
    };
    getDevices();
  }, []);

  const handleWebcamError = (err: any) => {
    console.warn('Webcam Error: ', err);
    setWebcamError(true);
    const msg =
      typeof err === 'string'
        ? err
        : err?.message || err?.name || 'Could not start video source';
    setWebcamErrorMessage(msg);
  };

  const handleWebcamSuccess = () => {
    setWebcamError(false);
    setWebcamErrorMessage('');
  };

  const retryWebcam = () => {
    setWebcamError(false);
    setWebcamErrorMessage('');
    setSelectedDeviceId('');
    setCameraEnabled(true);
  };

  const getSelectedVoice = (gender: 'male' | 'female') => {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) return null;

    const findVoice = (keywords: string[]) =>
      voices.find(
        (v) =>
          v.lang.startsWith('en') &&
          keywords.some((k) => v.name.toLowerCase().includes(k.toLowerCase()))
      );

    if (gender === 'male') {
      return (
        findVoice([
          'Guy',
          'David',
          'Mark',
          'Daniel',
          'Alex',
          'Google UK English Male',
        ]) ||
        voices.find((v) => v.lang.startsWith('en-US')) ||
        voices[0]
      );
    }

    return (
      findVoice([
        'Aria',
        'Jenny',
        'Samantha',
        'Google US English',
        'Google UK English Female',
        'Zira',
      ]) ||
      voices.find((v) => v.lang.startsWith('en-US')) ||
      voices.find((v) => v.lang.startsWith('en')) ||
      voices[0]
    );
  };

  const stopSpeech = useCallback(() => {
    speakingSessionRef.current++;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    isSpeakingRef.current = false;
  }, []);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled) {
      stopSpeech();
    }
  }, [voiceEnabled, stopSpeech]);

  const speakText = useCallback(
    (text: string) => {
      stopSpeech();
      if (!voiceEnabledRef.current || !('speechSynthesis' in window) || !text) {
        return;
      }
      const currentSession = speakingSessionRef.current;

      if (recognitionRef.current && isRecognizingRef.current) {
        try {
          recognitionRef.current.abort();
          isRecognizingRef.current = false;
        } catch {
          // ignore
        }
      }
      setIsSpeaking(true);
      isSpeakingRef.current = true;

      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      setTimeout(() => {
        if (
          isUnmountedRef.current ||
          speakingSessionRef.current !== currentSession ||
          !text ||
          !voiceEnabledRef.current
        ) {
          setIsSpeaking(false);
          isSpeakingRef.current = false;
          return;
        }

        const sentences =
          text
            .match(/[^.!?]+[.!?]+|[^.!?]+/g)
            ?.filter((s) => s.trim().length > 0) || [text];
        let currentIndex = 0;

        const finishSpeaking = () => {
          if (speakingSessionRef.current !== currentSession) return;
          setIsSpeaking(false);
          isSpeakingRef.current = false;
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
        };

        const speakNext = () => {
          if (
            isUnmountedRef.current ||
            speakingSessionRef.current !== currentSession ||
            !voiceEnabledRef.current
          ) {
            setIsSpeaking(false);
            isSpeakingRef.current = false;
            return;
          }

          if (currentIndex >= sentences.length) {
            finishSpeaking();
            return;
          }

          const sentence = sentences[currentIndex];
          const utterance = new SpeechSynthesisUtterance(sentence.trim());
          utteranceRef.current = utterance;
          const voice = getSelectedVoice(voiceGender);
          if (voice) utterance.voice = voice;

          utterance.volume = 1.0;
          utterance.rate = 1.02;
          utterance.pitch = 1.0;

          let started = false;
          let fallbackTimeout: ReturnType<typeof setTimeout>;
          let startWatchdog: ReturnType<typeof setTimeout>;

          utterance.onstart = () => {
            started = true;
            clearTimeout(startWatchdog);
          };

          utterance.onend = () => {
            clearTimeout(fallbackTimeout);
            clearTimeout(startWatchdog);
            if (speakingSessionRef.current !== currentSession) return;
            currentIndex++;
            speakNext();
          };

          utterance.onerror = (e: any) => {
            clearTimeout(fallbackTimeout);
            clearTimeout(startWatchdog);
            if (speakingSessionRef.current !== currentSession) return;
            if (e.error === 'canceled' || e.error === 'interrupted') return;
            if (e.error === 'not-allowed') {
              finishSpeaking();
              return;
            }
            currentIndex++;
            speakNext();
          };

          try {
            window.speechSynthesis.speak(utterance);
          } catch {
            finishSpeaking();
            return;
          }

          // If browser blocks autoplay or TTS engine stalls silently, release speaking state quickly
          startWatchdog = setTimeout(() => {
            if (!started && speakingSessionRef.current === currentSession) {
              clearTimeout(fallbackTimeout);
              window.speechSynthesis.cancel();
              finishSpeaking();
            }
          }, 1800);

          const estimatedDuration = Math.max(
            5000,
            sentence.split(/\s+/).length * 800 + 5000
          );
          fallbackTimeout = setTimeout(() => {
            clearTimeout(startWatchdog);
            if (speakingSessionRef.current !== currentSession) return;
            window.speechSynthesis.cancel();
            currentIndex++;
            speakNext();
          }, estimatedDuration);
        };

        speakNext();
      }, 50);
    },
    [stopSpeech, voiceGender]
  );

  useEffect(() => {
    const loadVoices = () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.getVoices();
      }
    };
    loadVoices();
    if (
      'speechSynthesis' in window &&
      speechSynthesis.onvoiceschanged !== undefined
    ) {
      speechSynthesis.onvoiceschanged = loadVoices;
    }
    return () => {
      if (
        'speechSynthesis' in window &&
        speechSynthesis.onvoiceschanged === loadVoices
      ) {
        speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  // Audio Visualizer (Violet stroke)
  useEffect(() => {
    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let animationFrameId: number;
    let isActive = true;

    const initAudio = async () => {
      if (!isMicOn || isThinking || isSpeaking) {
        if (visualizerCanvasRef.current) {
          const ctx = visualizerCanvasRef.current.getContext('2d');
          if (ctx)
            ctx.clearRect(
              0,
              0,
              visualizerCanvasRef.current.width,
              visualizerCanvasRef.current.height
            );
        }
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!isActive) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        audioContext = new (window.AudioContext ||
          (window as any).webkitAudioContext)();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 64;

        source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const draw = () => {
          if (!isActive) return;
          animationFrameId = requestAnimationFrame(draw);

          const canvas = visualizerCanvasRef.current;
          if (!canvas || !analyser) return;

          const canvasCtx = canvas.getContext('2d');
          if (!canvasCtx) return;

          const WIDTH = canvas.width;
          const HEIGHT = canvas.height;

          analyser.getByteTimeDomainData(dataArray);

          canvasCtx.clearRect(0, 0, WIDTH, HEIGHT);
          canvasCtx.lineWidth = 2;
          canvasCtx.strokeStyle = '#a855f7';
          canvasCtx.beginPath();

          const sliceWidth = (WIDTH * 1.0) / bufferLength;
          let x = 0;

          let maxVal = 0;
          for (let i = 0; i < bufferLength; i++) {
            const v = Math.abs(dataArray[i] / 128.0 - 1);
            if (v > maxVal) maxVal = v;
          }

          const scale = maxVal > 0.8 ? 0.8 / maxVal : 1;

          for (let i = 0; i < bufferLength; i++) {
            const v = dataArray[i] / 128.0;
            const y = HEIGHT / 2 + (v - 1) * scale * HEIGHT;

            if (i === 0) canvasCtx.moveTo(x, y);
            else canvasCtx.lineTo(x, y);

            x += sliceWidth;
          }

          canvasCtx.lineTo(WIDTH, HEIGHT / 2);
          canvasCtx.stroke();
        };

        draw();
      } catch {
        // mic unavailable
      }
    };

    initAudio();

    return () => {
      isActive = false;
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (source) source.disconnect();
      if (audioContext && audioContext.state !== 'closed') audioContext.close();
      if (stream) stream.getTracks().forEach((track) => track.stop());
    };
  }, [isMicOn, isThinking, isSpeaking]);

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
      let lastErr: any = null;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 22000);
        try {
          const res = await fetch('/api/interact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildInteractPayload(currentHistory)),
            signal: controller.signal,
          });
          clearTimeout(timer);
          const textResponse = await res.text();
          try {
            const parsed = JSON.parse(textResponse) as PrewarmedTurnResult;
            if (res.status === 429 || parsed?.quotaExceeded) {
              markQuotaCooldown();
              return parsed;
            }
            if (!res.ok && !parsed?.text) {
              return {
                error: true,
                text: 'Unable to reach the AI interviewer right now. Please retry.',
              };
            }
            return parsed;
          } catch {
            return {
              error: true,
              text: "I'm having trouble connecting to the server. Please try again.",
            };
          }
        } catch (err) {
          clearTimeout(timer);
          lastErr = err;
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 450));
          }
        }
      }
      throw lastErr || new Error('Connection timed out');
    },
    [buildInteractPayload]
  );

  const syncAdaptiveTierFromResponse = useCallback(
    (
      data: {
        difficultyTier?: number;
        tierShift?: TierShiftDirection;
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

  // StrictMode-safe opening question loader (shares single in-flight promise across double-invocation)
  useEffect(() => {
    let cancelled = false;

    if (historyRef.current.length > 0) {
      setIsThinking(false);
      isThinkingRef.current = false;
      return () => {
        cancelled = true;
      };
    }

    if (!openingPromiseRef.current) {
      openingPromiseRef.current = (async () => {
        try {
          const prewarmed = await peekOrStartPrewarmedOpeningTurn(config);
          if (prewarmed && prewarmed.text && !isErrorResponsePayload(prewarmed)) {
            return prewarmed;
          }
        } catch {
          // fall through to direct request
        }
        return postInteractWithRetryRef.current([]);
      })();
    }

    openingPromiseRef.current
      .then((data) => {
        if (cancelled || isUnmountedRef.current) return;
        clearPrewarmedOpeningTurn(config);

        if (isErrorResponsePayload(data)) {
          openingPromiseRef.current = null;
          const msg =
            data?.text ||
            'Could not generate the opening question. Click Retry below to start.';
          setOpeningError(msg);
          setErrorToast(msg);
          setIsThinking(false);
          isThinkingRef.current = false;
          return;
        }

        setOpeningError(null);
        setErrorToast('');
        syncAdaptiveTierFromResponseRef.current(data!, []);
        const questionText = data!.text!.trim();
        const aiMessage: ChatMessage = {
          role: 'interviewer',
          text: questionText,
        };
        setHistory((prev) => (prev.length === 0 ? [aiMessage] : prev));
        setIsThinking(false);
        isThinkingRef.current = false;
        speakTextRef.current(questionText);
      })
      .catch((err: any) => {
        if (cancelled || isUnmountedRef.current) return;
        openingPromiseRef.current = null;
        clearPrewarmedOpeningTurn(config);
        console.warn('Initial prompt fetch failed:', err?.message || err);
        const msg =
          'Connection timed out while preparing the opening question. Click Retry to start.';
        setOpeningError(msg);
        setErrorToast(msg);
        setIsThinking(false);
        isThinkingRef.current = false;
      });

    return () => {
      cancelled = true;
    };
  }, [config]);

  const retryOpeningQuestion = async () => {
    clearPrewarmedOpeningTurn(config);
    openingPromiseRef.current = null;
    setOpeningError(null);
    setErrorToast('');
    setIsThinking(true);
    isThinkingRef.current = true;

    try {
      const data = await postInteractWithRetry([]);
      if (isUnmountedRef.current) return;
      if (isErrorResponsePayload(data)) {
        const msg =
          data?.text || 'Still unable to reach the AI interviewer. Please retry.';
        setOpeningError(msg);
        setErrorToast(msg);
        setIsThinking(false);
        isThinkingRef.current = false;
        return;
      }
      syncAdaptiveTierFromResponse(data, []);
      const questionText = data.text!.trim();
      setHistory([{ role: 'interviewer', text: questionText }]);
      setIsThinking(false);
      isThinkingRef.current = false;
      speakText(questionText);
    } catch {
      if (isUnmountedRef.current) return;
      const msg = 'Connection interrupted while loading the opening question.';
      setOpeningError(msg);
      setErrorToast(msg);
      setIsThinking(false);
      isThinkingRef.current = false;
    }
  };

  useEffect(() => {
    const interval = setInterval(() => {
      if (
        window.speechSynthesis &&
        window.speechSynthesis.speaking &&
        !window.speechSynthesis.paused
      ) {
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }
    }, 10000);
    return () => clearInterval(interval);
  }, []);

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
      } else {
        if (isRecognizingRef.current) {
          try {
            recognitionRef.current.abort();
            isRecognizingRef.current = false;
          } catch {
            // ignore
          }
        }
      }
    }
  }, [isMicOn, isThinking, isSpeaking]);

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

      const finalAnswer = textOverride ?? answerTextRef.current;
      if (!finalAnswer.trim()) return;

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
        text: finalAnswer.trim(),
      };
      const newHistory = [...previousHistory, currentMessage];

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
            setAnswerText(finalAnswer);
            persistedTranscriptRef.current = finalAnswer;
          }
          setErrorToast(
            data.text || 'API connection failed. Please try submitting again.'
          );
          setTimeout(() => setErrorToast(''), 5000);
        } else {
          syncAdaptiveTierFromResponse(data, newHistory);
          const replyText = (
            data.text || 'Could you elaborate a bit further on that?'
          ).trim();
          const aiMessage: ChatMessage = {
            role: 'interviewer',
            text: replyText,
          };
          const updated = [...newHistory, aiMessage];
          setHistory(updated);
          historyRef.current = updated;
          speakText(replyText);
        }
      } catch (e: any) {
        if (isUnmountedRef.current) return;
        console.warn('Interaction request failed:', e?.message || e);
        setHistory(previousHistory);
        historyRef.current = previousHistory;
        if (!textOverride) {
          setAnswerText(finalAnswer);
          persistedTranscriptRef.current = finalAnswer;
        }
        setErrorToast(
          'Temporary network interruption. Your answer is preserved—please click Send Response.'
        );
        setTimeout(() => setErrorToast(''), 6000);
      } finally {
        isSubmittingRef.current = false;
        if (!isUnmountedRef.current) {
          setIsThinking(false);
          isThinkingRef.current = false;
        }
      }
    },
    [postInteractWithRetry, speakText, stopSpeech, syncAdaptiveTierFromResponse]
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
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event: any) => {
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

      recognition.onerror = (event: any) => {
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
  }, [stopSpeech]);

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
  ]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleStuck = () => {
    submitCandidateInteraction(
      "I'm unsure about that specific detail. Could you give me a quick hint or reframe the question?"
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

  const toggleCameraFacing = () => {
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const interviewerAvatar =
    voiceGender === 'male' ? maleInterviewerImg : femaleInterviewerImg;
  const resume = config.resumeProfile;
  const latestInterviewerMessage = [...history]
    .reverse()
    .find((msg) => msg.role === 'interviewer');

  const statusHeadline = isThinking
    ? history.length === 0
      ? `Starting ${config.company} Interview`
      : 'Preparing Follow-Up'
    : openingError
      ? 'Connection Interrupted'
      : isSpeaking
        ? 'Interviewer Speaking'
        : 'Your Turn to Answer';

  const statusSubline = isThinking
    ? history.length === 0
      ? `Preparing your opening ${config.type.toLowerCase()} question...`
      : 'Reviewing your answer to ask the next question...'
    : openingError
      ? 'Click Retry Opening Question to start your session.'
      : isSpeaking
        ? 'Listen to the question or begin typing your answer anytime.'
        : isMicOn
          ? 'Microphone active · Speak naturally or edit your draft below.'
          : 'Microphone muted · Type your response below.';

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
                {calibration.tier} Level ({calibration.yearsDisplay})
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

      {/* Active Interviewer Prompt Stage — Featured Focal Anchor */}
      <section
        aria-label="Current Interviewer Question"
        className="amoled-surface rounded-2xl p-5 sm:p-6"
      >
        <div className="flex flex-col sm:flex-row items-start gap-5">
          {/* Compact Interviewer Portrait */}
          <div className="flex items-center gap-4 shrink-0">
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-black border border-violet-500/35 overflow-hidden shadow-lg shadow-violet-950/20 shrink-0">
              {!avatarLoadError ? (
                <img
                  src={interviewerAvatar}
                  alt={`${config.company} Interviewer`}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarLoadError(true)}
                  className={`w-full h-full object-cover transition-transform duration-300 ${
                    isThinking
                      ? 'opacity-45 grayscale'
                      : isSpeaking
                        ? 'scale-105 opacity-95'
                        : 'opacity-90'
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-violet-950 to-black text-violet-300 font-bold text-lg">
                  IC
                </div>
              )}

              {isThinking && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                  <Loader2
                    size={22}
                    className="text-violet-400 animate-spin"
                  />
                </div>
              )}

              {isSpeaking && !isThinking && (
                <div className="absolute bottom-1.5 inset-x-1.5 flex gap-1 items-center justify-center bg-black/80 py-1 rounded-lg border border-violet-500/35">
                  {[1, 2, 3, 4].map((i) => (
                    <motion.div
                      key={i}
                      className="w-0.5 rounded-full bg-violet-400"
                      animate={{ height: ['4px', '11px', '5px', '12px', '4px'] }}
                      transition={{
                        duration: 0.9,
                        repeat: Infinity,
                        ease: 'easeInOut',
                        delay: i * 0.12,
                        repeatType: 'mirror',
                      }}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="sm:hidden">
              <div className="text-base font-bold text-[#140f1f] dark:text-white">
                {statusHeadline}
              </div>
              <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
                {statusSubline}
              </div>
            </div>
          </div>

          {/* Question Display / Loading / Retry */}
          <div className="flex-1 min-w-0 space-y-3 w-full">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="hidden sm:block">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-base font-bold text-[#140f1f] dark:text-white">
                    {statusHeadline}
                  </h3>
                  <span className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
                    · Turn {turnCount}
                  </span>
                </div>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
                  {statusSubline}
                </p>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {isSpeaking && (
                  <button
                    type="button"
                    onClick={stopSpeech}
                    className="px-3 py-1.5 bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/40 rounded-xl text-violet-800 dark:text-violet-300 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Square size={12} className="fill-current" />
                    <span>Stop Voice</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={repeatLastAudio}
                  disabled={
                    isThinking || !voiceEnabled || !latestInterviewerMessage
                  }
                  className="px-3 py-1.5 bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] disabled:opacity-40 border border-[#e4ddf5] dark:border-[#26193f] rounded-xl text-[#140f1f] dark:text-white text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCcw size={13} />
                  <span>Replay Audio</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-4">
              {isThinking && !latestInterviewerMessage ? (
                <div className="space-y-2.5 animate-pulse" aria-busy="true">
                  <div className="h-4 bg-[#efeafd] dark:bg-[#170f28] rounded w-3/4" />
                  <div className="h-4 bg-[#efeafd] dark:bg-[#170f28] rounded w-1/2" />
                </div>
              ) : openingError && !latestInterviewerMessage ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-rose-700 dark:text-rose-300">
                    <AlertCircle size={16} className="shrink-0 mt-0.5" />
                    <span>{openingError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={retryOpeningQuestion}
                    className="amoled-btn-primary text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                  >
                    <RefreshCcw size={13} />
                    <span>Retry Opening Question</span>
                  </button>
                </div>
              ) : isThinking && latestInterviewerMessage ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-violet-700 dark:text-violet-300">
                    <Loader2 size={13} className="animate-spin" />
                    <span>Generating follow-up question...</span>
                  </div>
                  <p className="text-sm text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                    Previous: {latestInterviewerMessage.text}
                  </p>
                </div>
              ) : (
                <p className="text-base sm:text-lg font-medium text-[#140f1f] dark:text-white leading-relaxed">
                  {latestInterviewerMessage?.text}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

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

      {/* Resume Context Drawer */}
      <AnimatePresence>
        {showResumeDrawer && resume && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="amoled-surface rounded-2xl p-5 border-violet-500/35"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#140f1f] dark:text-white">
                <FileText
                  size={16}
                  className="text-violet-700 dark:text-violet-400"
                />
                <span>
                  Active Resume Reference · {resume.candidateName} (
                  {resume.fileName})
                </span>
              </div>
              <button
                type="button"
                aria-label="Close resume drawer"
                onClick={() => setShowResumeDrawer(false)}
                className="p-1 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
                <div className="font-semibold text-violet-700 dark:text-violet-400">
                  Core Skills
                </div>
                <p className="text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                  {resume.skills.slice(0, 12).join(' · ') || 'None parsed'}
                </p>
              </div>
              <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
                <div className="font-semibold text-purple-700 dark:text-purple-400">
                  Highlighted Projects
                </div>
                <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                  {resume.projects.slice(0, 3).map((p, idx) => (
                    <li key={idx} className="truncate">
                      · {p.name}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
                <div className="font-semibold text-violet-700 dark:text-violet-300">
                  Targeted Probe Angles
                </div>
                <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                  {resume.tailoredAngles.slice(0, 2).map((angle, idx) => (
                    <li key={idx} className="line-clamp-2">
                      · {angle}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main 2-Column Studio Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Conversation Log & Session Controls (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          {showTranscript && (
            <div className="amoled-surface rounded-2xl p-5 flex-1 flex flex-col gap-3 min-h-[280px]">
              <div className="flex items-center justify-between pb-2 border-b border-[#e4ddf5] dark:border-[#26193f]">
                <span className="text-xs font-bold text-[#140f1f] dark:text-white flex items-center gap-2">
                  <MessageSquare
                    size={14}
                    className="text-violet-700 dark:text-violet-400"
                  />
                  <span>Conversation Transcript</span>
                </span>
                <span className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
                  {history.length} message{history.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto max-h-[340px] pr-1 flex flex-col gap-3 custom-scrollbar">
                {history.length === 0 ? (
                  <div className="my-auto py-8 text-center text-xs text-[#5a5170] dark:text-[#a69cbe] space-y-1">
                    {isThinking ? (
                      <p>
                        Connecting to {config.company} interviewer and preparing
                        your first prompt...
                      </p>
                    ) : (
                      <p>
                        Waiting for the opening question to start the transcript.
                      </p>
                    )}
                  </div>
                ) : (
                  history.map((msg, i) => (
                    <div
                      key={i}
                      className={`flex flex-col gap-1 ${
                        msg.role === 'interviewer' ? 'items-start' : 'items-end'
                      }`}
                    >
                      <span
                        className={`text-[11px] font-semibold ${
                          msg.role === 'interviewer'
                            ? 'text-violet-700 dark:text-violet-400'
                            : 'text-[#5a5170] dark:text-[#a69cbe]'
                        }`}
                      >
                        {msg.role === 'interviewer' ? 'Interviewer' : 'You'}
                      </span>
                      <div
                        className={`p-3 rounded-xl text-xs sm:text-sm leading-relaxed max-w-[92%] ${
                          msg.role === 'interviewer'
                            ? 'bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-[#e9e4f5]'
                            : 'bg-violet-600/12 border border-violet-500/35 text-[#140f1f] dark:text-violet-100'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  ))
                )}

                {!isThinking && answerText.trim() && (
                  <div className="flex flex-col gap-1 items-end opacity-80">
                    <span className="text-[11px] font-semibold text-[#5a5170] dark:text-[#a69cbe]">
                      You (Draft)
                    </span>
                    <div className="p-3 rounded-xl text-xs sm:text-sm leading-relaxed max-w-[92%] bg-violet-600/10 border border-violet-500/25 text-[#140f1f] dark:text-violet-100">
                      {answerText}
                    </div>
                  </div>
                )}
                <div ref={liveTranscriptEndRef} className="h-1 w-full shrink-0" />
              </div>
            </div>
          )}

          {/* Session Controls */}
          <div className="amoled-surface rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-[#140f1f] dark:text-white">
                <SlidersHorizontal
                  size={14}
                  className="text-violet-700 dark:text-violet-400"
                />
                <span>Session Controls</span>
              </div>
              <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                {playbook.archetype.split('·')[0].trim()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ToggleButton
                active={voiceEnabled}
                onClick={() => setVoiceEnabled((v) => !v)}
                icon={voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                label={voiceEnabled ? 'AI Voice: On' : 'AI Voice: Muted'}
              />

              <ToggleButton
                active={voiceGender === 'male'}
                onClick={() =>
                  setVoiceGender((g) => (g === 'female' ? 'male' : 'female'))
                }
                icon={<UserCheck size={14} />}
                label={
                  voiceGender === 'female' ? 'Voice: Female' : 'Voice: Male'
                }
              />

              <ToggleButton
                active={autoSubmitEnabled}
                onClick={() => setAutoSubmitEnabled((v) => !v)}
                icon={<RefreshCcw size={14} />}
                label={
                  autoSubmitEnabled
                    ? `Auto-Send: ${Math.round(silencePatienceMs / 1000)}s`
                    : 'Auto-Send: Off'
                }
              />

              <ToggleButton
                active={cameraEnabled}
                onClick={() => setCameraEnabled((v) => !v)}
                icon={
                  cameraEnabled ? <Video size={14} /> : <VideoOff size={14} />
                }
                label={cameraEnabled ? 'Camera: On' : 'Audio Only'}
              />

              <ToggleButton
                active={showTranscript}
                onClick={() => setShowTranscript((v) => !v)}
                icon={<MessageSquare size={14} />}
                label="Transcript"
              />

              <ToggleButton
                active={strictMode}
                onClick={() => setStrictMode((v) => !v)}
                icon={<ShieldAlert size={14} />}
                label={strictMode ? 'Strict Follow-Ups: On' : 'Standard Rigor'}
              />

              {resume && (
                <ToggleButton
                  active={showResumeDrawer}
                  onClick={() => setShowResumeDrawer((v) => !v)}
                  icon={<FileText size={14} />}
                  label="Resume Context"
                />
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Candidate Stage & Unified Response Composer (7 cols) */}
        <div className="lg:col-span-7 amoled-surface rounded-2xl p-5 sm:p-6 flex flex-col gap-5 group/right">
          {/* Camera / Audio Focus Viewport */}
          <div className="flex-1 bg-[#140f1f] dark:bg-black rounded-xl overflow-hidden relative border border-[#e4ddf5] dark:border-[#26193f] min-h-[240px] flex items-center justify-center">
            {!cameraEnabled ? (
              <div className="flex flex-col items-center justify-center p-6 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-[#24173d] dark:bg-[#120b1f] border border-violet-500/35 flex items-center justify-center text-violet-300">
                  <Mic size={24} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">
                    Audio Focus Mode Active
                  </h4>
                  <p className="text-xs text-[#d8d0ea] dark:text-[#a69cbe] mt-1">
                    Camera feed is paused to minimize distraction. Enable Camera
                    in Session Controls anytime.
                  </p>
                </div>
              </div>
            ) : !webcamError ? (
              <>
                {/* @ts-ignore */}
                <Webcam
                  key={selectedDeviceId || facingMode}
                  audio={false}
                  videoConstraints={
                    selectedDeviceId
                      ? { deviceId: selectedDeviceId }
                      : { facingMode }
                  }
                  className="w-full h-full object-cover opacity-90"
                  mirrored={facingMode === 'user'}
                  onUserMedia={handleWebcamSuccess}
                  onUserMediaError={handleWebcamError}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />
              </>
            ) : (
              <div className="flex flex-col items-center justify-center p-6 text-center z-10 space-y-4 max-w-sm">
                <div className="w-14 h-14 bg-[#24173d] dark:bg-[#120b1f] border border-[#352459] rounded-2xl flex items-center justify-center text-amber-400 relative">
                  <VideoOff size={26} />
                  <AlertCircle
                    size={14}
                    className="absolute bottom-1.5 right-1.5 text-amber-400"
                  />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white mb-1">
                    Camera Stream Unavailable
                  </h4>
                  <p className="text-xs text-[#d8d0ea] leading-relaxed mb-1">
                    {webcamErrorMessage || 'Could not start video source.'}
                  </p>
                  <p className="text-[11px] text-[#a69cbe]">
                    Your voice and text interview continues normally.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={retryWebcam}
                  className="px-4 py-2 bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border border-violet-500/40 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCcw size={13} />
                  <span>Retry Camera</span>
                </button>
              </div>
            )}

            {/* Camera Device Controls */}
            {cameraEnabled && (
              <div className="absolute top-3 right-3 flex items-center gap-2 opacity-100 sm:opacity-0 sm:group-hover/right:opacity-100 focus-within:opacity-100 transition-opacity duration-200 z-30">
                {devices.length > 1 && (
                  <select
                    aria-label="Select camera device"
                    value={selectedDeviceId}
                    onChange={(e) => {
                      setSelectedDeviceId(e.target.value);
                      setWebcamError(false);
                    }}
                    className="bg-black/90 text-white text-xs font-medium border border-[#26193f] rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-violet-500"
                  >
                    {devices.map((device, idx) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => {
                    toggleCameraFacing();
                    setWebcamError(false);
                  }}
                  aria-label="Flip camera orientation"
                  className="p-2 bg-black/90 hover:bg-violet-600 rounded-xl border border-[#26193f] text-white transition-all flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                  title="Flip Camera"
                >
                  <Camera size={14} />
                  <span>Flip</span>
                </button>
              </div>
            )}

            {/* Active Audio Waveform */}
            {isMicOn && !isThinking && !isSpeaking && (
              <div className="absolute bottom-3 right-3 flex items-center gap-3 bg-black/85 px-3.5 py-2 rounded-xl border border-[#26193f] z-20">
                <canvas
                  ref={visualizerCanvasRef}
                  width={60}
                  height={20}
                  className="opacity-95"
                />
                <span className="text-[11px] font-mono font-semibold text-purple-300">
                  MIC LIVE
                </span>
              </div>
            )}
          </div>

          {/* Unified Response Composer & Attached Actions */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <label
                htmlFor="live-response-textarea"
                className="text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] flex items-center gap-2"
              >
                <Mic
                  size={14}
                  className="text-violet-700 dark:text-violet-400"
                />
                <span>Your Response</span>
              </label>
              <span className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
                {autoSubmitEnabled
                  ? `Auto-send after ${Math.round(silencePatienceMs / 1000)}s silence · Ctrl+Enter`
                  : 'Manual mode · Ctrl+Enter to send'}
              </span>
            </div>

            <textarea
              id="live-response-textarea"
              ref={transcriptTextareaRef}
              value={answerText}
              onChange={(e) => {
                setAnswerText(e.target.value);
                persistedTranscriptRef.current = e.target.value;
              }}
              onKeyDown={(e) => {
                if (
                  (e.ctrlKey || e.metaKey) &&
                  e.key === 'Enter' &&
                  !isThinking &&
                  answerText.trim() &&
                  history.length > 0
                ) {
                  e.preventDefault();
                  submitCandidateInteraction();
                }
              }}
              disabled={isThinking || history.length === 0}
              placeholder={
                isThinking && history.length === 0
                  ? 'Preparing your opening question...'
                  : isThinking
                    ? 'Reviewing your answer...'
                    : history.length === 0
                      ? 'Retry loading the opening question above to begin...'
                      : isMicOn
                        ? 'Speak into your microphone or type your response here...'
                        : 'Microphone muted. Type your response here...'
              }
              className="w-full h-32 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-4 text-[#140f1f] dark:text-[#f5f3ff] text-sm leading-relaxed focus:border-violet-500 focus:outline-none resize-none disabled:opacity-50"
            />

            {/* Bottom Mic & Submit Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-black rounded-xl px-4 py-3 border border-[#e4ddf5] dark:border-[#26193f]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-pressed={isMicOn}
                  onClick={() => setIsMicOn(!isMicOn)}
                  disabled={isThinking}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isMicOn
                      ? 'bg-violet-600/15 text-violet-700 dark:text-violet-300 border-violet-500/40 hover:bg-violet-600/25'
                      : 'bg-[#faf8ff] dark:bg-[#120b1f] text-[#362f47] dark:text-[#d8d0ea] border-[#e4ddf5] dark:border-[#26193f] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  {isMicOn ? <Mic size={13} /> : <MicOff size={13} />}
                  <span>{isMicOn ? 'Mute Mic' : 'Enable Mic'}</span>
                </button>

                <div className="text-xs font-medium hidden sm:block">
                  {isThinking ? (
                    <span className="text-violet-700 dark:text-violet-400">
                      {history.length === 0
                        ? 'Preparing opening question...'
                        : 'Analyzing response...'}
                    </span>
                  ) : isSpeaking ? (
                    <span className="text-purple-700 dark:text-purple-400">
                      Interviewer speaking (you can type anytime)
                    </span>
                  ) : isMicOn ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Listening via microphone
                    </span>
                  ) : (
                    <span className="text-[#5a5170] dark:text-[#a69cbe]">
                      Text input active
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={handleStuck}
                  disabled={isThinking || history.length === 0}
                  className="px-3.5 py-2 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <HelpCircle size={14} />
                  <span>Request Hint</span>
                </button>

                <button
                  type="button"
                  onClick={() => submitCandidateInteraction()}
                  disabled={
                    isThinking || !answerText.trim() || history.length === 0
                  }
                  className="px-5 py-2 amoled-btn-primary text-white disabled:opacity-40 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send size={14} />
                  <span>Send Response</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ToggleButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
        active
          ? 'bg-violet-600/15 border-violet-500/50 text-violet-800 dark:text-violet-300'
          : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
