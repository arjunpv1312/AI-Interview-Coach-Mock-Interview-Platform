import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

interface UseSpeechSynthesisOptions {
  voiceEnabled: boolean;
  voiceGender: 'male' | 'female';
  isUnmountedRef: MutableRefObject<boolean>;
  onFinishSpeaking?: () => void;
  onBeforeSpeak?: () => void;
}

function getSelectedVoice(gender: 'male' | 'female'): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null;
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
  const onFinishSpeakingRef = useRef(onFinishSpeaking);
  onFinishSpeakingRef.current = onFinishSpeaking;
  const onBeforeSpeakRef = useRef(onBeforeSpeak);
  onBeforeSpeakRef.current = onBeforeSpeak;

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

  // Chrome/Safari keepalive for long utterances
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

  const speakText = useCallback(
    (text: string) => {
      stopSpeech();
      if (!voiceEnabledRef.current || !('speechSynthesis' in window) || !text) {
        return;
      }
      const currentSession = speakingSessionRef.current;

      onBeforeSpeakRef.current?.();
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

          utterance.onerror = (e: SpeechSynthesisErrorEvent) => {
            clearTimeout(fallbackTimeout);
            clearTimeout(startWatchdog);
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
            finishSpeaking();
            return;
          }

          startWatchdog = setTimeout(() => {
            if (!started && speakingSessionRef.current === currentSession) {
              clearTimeout(fallbackTimeout);
              console.info(
                '[LiveInterview] TTS start watchdog released speaking lock'
              );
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
    [isUnmountedRef, stopSpeech, voiceGender]
  );

  return {
    isSpeaking,
    isSpeakingRef,
    speakText,
    stopSpeech,
  };
}
