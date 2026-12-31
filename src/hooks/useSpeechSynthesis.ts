import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { pickSpeechVoice, splitSpeechSentences } from '../lib/speechUtils';

interface UseSpeechSynthesisOptions {
  voiceEnabled: boolean;
  voiceGender: 'male' | 'female';
  isUnmountedRef: MutableRefObject<boolean>;
  onFinishSpeaking?: () => void;
  onBeforeSpeak?: () => void;
}

function hasSpeechSynthesis(): boolean {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && Boolean(window.speechSynthesis);
  } catch {
    return false;
  }
}

function safeCancelSpeech(): void {
  if (!hasSpeechSynthesis()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore restricted WebView / browser speech errors
  }
}

function getSelectedVoice(gender: 'male' | 'female'): SpeechSynthesisVoice | null {
  if (!hasSpeechSynthesis()) return null;
  try {
    return pickSpeechVoice(window.speechSynthesis.getVoices(), gender);
  } catch {
    return null;
  }
}

export function useSpeechSynthesis({
  voiceEnabled,
  voiceGender,
  isUnmountedRef,
  onFinishSpeaking,
  onBeforeSpeak,
}: UseSpeechSynthesisOptions) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const isSpeakingRef = useRef(false);
  const voiceEnabledRef = useRef(voiceEnabled);
  const speakingSessionRef = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const activeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const onFinishSpeakingRef = useRef(onFinishSpeaking);
  onFinishSpeakingRef.current = onFinishSpeaking;
  const onBeforeSpeakRef = useRef(onBeforeSpeak);
  onBeforeSpeakRef.current = onBeforeSpeak;

  const clearTimer = useCallback((timerId: ReturnType<typeof setTimeout> | undefined) => {
    if (!timerId) return;
    clearTimeout(timerId);
    activeTimersRef.current.delete(timerId);
  }, []);

  const scheduleTimer = useCallback((callback: () => void, delayMs: number) => {
    const timerId = setTimeout(() => {
      activeTimersRef.current.delete(timerId);
      callback();
    }, delayMs);
    activeTimersRef.current.add(timerId);
    return timerId;
  }, []);

  const stopSpeech = useCallback(() => {
    speakingSessionRef.current++;
    for (const timerId of activeTimersRef.current) {
      clearTimeout(timerId);
    }
    activeTimersRef.current.clear();
    utteranceRef.current = null;
    safeCancelSpeech();
    if (!isUnmountedRef.current) {
      setIsSpeaking(false);
    }
    isSpeakingRef.current = false;
  }, [isUnmountedRef]);

  useEffect(() => stopSpeech, [stopSpeech]);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled) {
      stopSpeech();
    }
  }, [voiceEnabled, stopSpeech]);

  useEffect(() => {
    if (!hasSpeechSynthesis()) return;
    const synth = window.speechSynthesis;
    const loadVoices = () => {
      if (!hasSpeechSynthesis()) return;
      try {
        synth.getVoices();
      } catch {
        // ignore restricted voice enumeration errors
      }
    };
    loadVoices();

    if (typeof synth.addEventListener === 'function' && typeof synth.removeEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices);
      return () => {
        try {
          synth.removeEventListener('voiceschanged', loadVoices);
        } catch {
          // ignore teardown errors
        }
      };
    }

    const previousHandler = synth.onvoiceschanged;
    synth.onvoiceschanged = loadVoices;
    return () => {
      if (hasSpeechSynthesis() && synth.onvoiceschanged === loadVoices) {
        synth.onvoiceschanged = previousHandler ?? null;
      }
    };
  }, []);

  // Chrome/Safari keepalive only while actively speaking long utterances
  useEffect(() => {
    if (!isSpeaking || !hasSpeechSynthesis()) return;
    const interval = setInterval(() => {
      if (!hasSpeechSynthesis()) return;
      try {
        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        }
      } catch {
        // ignore browser keepalive exceptions
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [isSpeaking]);

  const speakText = useCallback(
    (text: string) => {
      stopSpeech();
      if (
        !voiceEnabledRef.current ||
        !hasSpeechSynthesis() ||
        typeof text !== 'string' ||
        !text.trim()
      ) {
        return;
      }

      const sentences = splitSpeechSentences(text);
      if (sentences.length === 0) {
        return;
      }

      const currentSession = speakingSessionRef.current;

      try {
        onBeforeSpeakRef.current?.();
      } catch {
        // keep TTS resilient if caller callback throws
      }
      if (!isUnmountedRef.current) {
        setIsSpeaking(true);
      }
      isSpeakingRef.current = true;

      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // ignore resume failures
      }

      scheduleTimer(() => {
        if (
          isUnmountedRef.current ||
          speakingSessionRef.current !== currentSession ||
          !voiceEnabledRef.current
        ) {
          setIsSpeaking(false);
          isSpeakingRef.current = false;
          return;
        }

        let currentIndex = 0;

        const finishSpeaking = () => {
          if (speakingSessionRef.current !== currentSession) return;
          utteranceRef.current = null;
          isSpeakingRef.current = false;
          if (isUnmountedRef.current) return;
          setIsSpeaking(false);
          try {
            onFinishSpeakingRef.current?.();
          } catch {
            // do not rethrow after speaking lock is released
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
          let utterance: SpeechSynthesisUtterance;
          try {
            utterance = new SpeechSynthesisUtterance(sentence);
          } catch {
            finishSpeaking();
            return;
          }
          utteranceRef.current = utterance;
          const voice = getSelectedVoice(voiceGender === 'male' ? 'male' : 'female');
          if (voice) utterance.voice = voice;

          utterance.volume = 1.0;
          utterance.rate = 1.02;
          utterance.pitch = 1.0;

          let started = false;
          let fallbackTimeout: ReturnType<typeof setTimeout> | undefined;
          let startWatchdog: ReturnType<typeof setTimeout> | undefined;

          utterance.onstart = () => {
            started = true;
            clearTimer(startWatchdog);
          };

          utterance.onend = () => {
            clearTimer(fallbackTimeout);
            clearTimer(startWatchdog);
            if (speakingSessionRef.current !== currentSession) return;
            currentIndex++;
            speakNext();
          };

          utterance.onerror = (e: SpeechSynthesisErrorEvent) => {
            clearTimer(fallbackTimeout);
            clearTimer(startWatchdog);
            if (speakingSessionRef.current !== currentSession) return;
            // Intentional stopSpeech() bumps speakingSessionRef before canceling;
            // reaching here on cancel/interrupt means an external cancellation occurred.
            if (e.error === 'canceled' || e.error === 'interrupted') {
              finishSpeaking();
              return;
            }
            if (e.error === 'not-allowed') {
              console.warn('[LiveInterview] TTS blocked by autoplay policy');
              finishSpeaking();
              return;
            }
            currentIndex++;
            speakNext();
          };

          try {
            window.speechSynthesis.speak(utterance);
          } catch {
            clearTimer(fallbackTimeout);
            clearTimer(startWatchdog);
            finishSpeaking();
            return;
          }

          startWatchdog = scheduleTimer(() => {
            if (!started && speakingSessionRef.current === currentSession) {
              clearTimer(fallbackTimeout);
              console.info(
                '[LiveInterview] TTS start watchdog released speaking lock'
              );
              safeCancelSpeech();
              finishSpeaking();
            }
          }, 1800);

          const estimatedDuration = Math.max(
            5000,
            sentence.split(/\s+/).length * 800 + 5000
          );
          fallbackTimeout = scheduleTimer(() => {
            clearTimer(startWatchdog);
            if (speakingSessionRef.current !== currentSession) return;
            safeCancelSpeech();
            currentIndex++;
            speakNext();
          }, estimatedDuration);
        };

        speakNext();
      }, 50);
    },
    [clearTimer, isUnmountedRef, scheduleTimer, stopSpeech, voiceGender]
  );

  return {
    isSpeaking,
    isSpeakingRef,
    speakText,
    stopSpeech,
  };
}
