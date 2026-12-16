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
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function getSelectedVoice(gender: 'male' | 'female'): SpeechSynthesisVoice | null {
  if (!hasSpeechSynthesis()) return null;
  return pickSpeechVoice(window.speechSynthesis.getVoices(), gender);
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
    if (hasSpeechSynthesis()) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    isSpeakingRef.current = false;
  }, []);

  useEffect(() => stopSpeech, [stopSpeech]);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled) {
      stopSpeech();
    }
  }, [voiceEnabled, stopSpeech]);

  useEffect(() => {
    if (!hasSpeechSynthesis()) return;
    const loadVoices = () => {
      if (hasSpeechSynthesis()) {
        window.speechSynthesis.getVoices();
      }
    };
    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    return () => {
      if (
        hasSpeechSynthesis() &&
        window.speechSynthesis.onvoiceschanged === loadVoices
      ) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  // Chrome/Safari keepalive for long utterances
  useEffect(() => {
    if (!hasSpeechSynthesis()) return;
    const interval = setInterval(() => {
      if (
        hasSpeechSynthesis() &&
        window.speechSynthesis.speaking &&
        !window.speechSynthesis.paused
      ) {
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const speakText = useCallback(
    (text: string) => {
      stopSpeech();
      if (!voiceEnabledRef.current || !hasSpeechSynthesis() || !text) {
        return;
      }

      const sentences = splitSpeechSentences(text);
      if (sentences.length === 0) {
        return;
      }

      const currentSession = speakingSessionRef.current;

      onBeforeSpeakRef.current?.();
      setIsSpeaking(true);
      isSpeakingRef.current = true;

      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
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
          setIsSpeaking(false);
          isSpeakingRef.current = false;
          onFinishSpeakingRef.current?.();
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
          const utterance = new SpeechSynthesisUtterance(sentence);
          utteranceRef.current = utterance;
          const voice = getSelectedVoice(voiceGender);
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
            if (e.error === 'canceled' || e.error === 'interrupted') return;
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
              if (hasSpeechSynthesis()) {
                window.speechSynthesis.cancel();
              }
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
            if (hasSpeechSynthesis()) {
              window.speechSynthesis.cancel();
            }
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
