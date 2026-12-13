import { useEffect, useState } from 'react';
import type { MutableRefObject, RefObject } from 'react';
import {
  AudioInputStatus,
  WaveformBarsState,
  computeRmsLevel,
  formatSignalDb,
  updateWaveformBars,
} from '../lib/audioWaveform';

type ExtendedAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

interface UseAudioVisualizerOptions {
  isMicOn: boolean;
  visualizerCanvasRef: RefObject<HTMLCanvasElement | null>;
  isThinkingRef: MutableRefObject<boolean>;
  isSpeakingRef: MutableRefObject<boolean>;
}

export interface AudioVisualizerTelemetry {
  status: AudioInputStatus;
  rmsLevel: number;
  peakLevel: number;
  dbLabel: string;
}

const DEFAULT_BAR_COUNT = 32;

function drawStudioWaveform(
  canvas: HTMLCanvasElement,
  barsState: WaveformBarsState,
  options: {
    rmsLevel: number;
    isPaused: boolean;
    isMutedOrBlocked: boolean;
  }
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr =
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const rect = canvas.getBoundingClientRect();
  const cssWidth = Math.max(120, Math.round(rect.width || canvas.clientWidth || 320));
  const cssHeight = Math.max(32, Math.round(rect.height || canvas.clientHeight || 44));

  const targetW = Math.round(cssWidth * dpr);
  const targetH = Math.round(cssHeight * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const isDark =
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark');

  const bars = barsState.bars;
  const peaks = barsState.peaks;
  const barCount = bars.length;

  // Subtle center reference axis
  const centerY = cssHeight / 2;
  ctx.strokeStyle = isDark
    ? 'rgba(167, 139, 250, 0.16)'
    : 'rgba(91, 33, 182, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, centerY);
  ctx.lineTo(cssWidth, centerY);
  ctx.stroke();

  if (barCount === 0) {
    ctx.restore();
    return;
  }

  const slotWidth = cssWidth / barCount;
  const barWidth = Math.max(2, Math.min(5, slotWidth * 0.56));
  const maxHalfHeight = Math.max(6, centerY - 3);
  const speechActive = options.rmsLevel > 0.08 && !options.isPaused && !options.isMutedOrBlocked;

  const gradient = ctx.createLinearGradient(0, 0, cssWidth, 0);
  if (options.isMutedOrBlocked) {
    gradient.addColorStop(0, isDark ? 'rgba(166, 156, 190, 0.28)' : 'rgba(90, 81, 112, 0.25)');
    gradient.addColorStop(1, isDark ? 'rgba(166, 156, 190, 0.28)' : 'rgba(90, 81, 112, 0.25)');
  } else if (options.isPaused) {
    gradient.addColorStop(0, isDark ? 'rgba(139, 92, 246, 0.35)' : 'rgba(109, 40, 217, 0.3)');
    gradient.addColorStop(1, isDark ? 'rgba(168, 85, 247, 0.35)' : 'rgba(124, 58, 237, 0.3)');
  } else if (speechActive) {
    gradient.addColorStop(0, '#6d28d9');
    gradient.addColorStop(0.5, '#a855f7');
    gradient.addColorStop(1, '#10b981');
  } else {
    gradient.addColorStop(0, isDark ? '#7c3aed' : '#5b21b6');
    gradient.addColorStop(0.5, isDark ? '#a855f7' : '#7c3aed');
    gradient.addColorStop(1, isDark ? '#7c3aed' : '#5b21b6');
  }

  ctx.fillStyle = gradient;

  for (let i = 0; i < barCount; i++) {
    const amplitude = bars[i];
    const barHalfHeight = Math.max(1.5, amplitude * maxHalfHeight);
    const x = i * slotWidth + (slotWidth - barWidth) / 2;
    const y = centerY - barHalfHeight;
    const totalHeight = barHalfHeight * 2;
    const radius = Math.min(barWidth / 2, totalHeight / 2);

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, barWidth, totalHeight, radius);
    } else {
      ctx.rect(x, y, barWidth, totalHeight);
    }
    ctx.fill();

    // Subtle peak-hold ticks during active listening
    const peak = peaks[i];
    if (!options.isMutedOrBlocked && !options.isPaused && peak > amplitude + 0.06 && peak > 0.2) {
      const peakOffset = Math.min(maxHalfHeight, peak * maxHalfHeight);
      ctx.fillStyle = isDark ? 'rgba(216, 180, 254, 0.72)' : 'rgba(91, 33, 182, 0.55)';
      ctx.fillRect(x, centerY - peakOffset - 1, barWidth, 1.5);
      ctx.fillRect(x, centerY + peakOffset - 0.5, barWidth, 1.5);
      ctx.fillStyle = gradient;
    }
  }

  ctx.restore();
}

export function useAudioVisualizer({
  isMicOn,
  visualizerCanvasRef,
  isThinkingRef,
  isSpeakingRef,
}: UseAudioVisualizerOptions): AudioVisualizerTelemetry {
  const [telemetry, setTelemetry] = useState<AudioVisualizerTelemetry>(() => ({
    status: isMicOn ? 'connecting' : 'muted',
    rmsLevel: 0,
    peakLevel: 0,
    dbLabel: isMicOn ? 'Quiet' : 'Muted',
  }));

  useEffect(() => {
    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let animationFrameId: number | null = null;
    let isActive = true;

    let barsState = updateWaveformBars(null, [], 0, {
      barCount: DEFAULT_BAR_COUNT,
      isPaused: true,
    });
    let smoothedPeak = 0;
    let lastUiUpdateAt = 0;
    let lastCommittedStatus: AudioInputStatus = isMicOn ? 'connecting' : 'muted';

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const drawStaticState = (isBlocked: boolean) => {
      const canvas = visualizerCanvasRef.current;
      if (!canvas) return;
      barsState = updateWaveformBars(null, [], 0, {
        barCount: DEFAULT_BAR_COUNT,
        isPaused: true,
        reducedMotion: true,
      });
      drawStudioWaveform(canvas, barsState, {
        rmsLevel: 0,
        isPaused: !isBlocked,
        isMutedOrBlocked: isBlocked,
      });
    };

    if (!isMicOn) {
      setTelemetry({
        status: 'muted',
        rmsLevel: 0,
        peakLevel: 0,
        dbLabel: 'Muted',
      });
      drawStaticState(true);
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setTelemetry({
        status: 'unsupported',
        rmsLevel: 0,
        peakLevel: 0,
        dbLabel: 'Text Mode',
      });
      drawStaticState(true);
      return;
    }

    setTelemetry({
      status: 'connecting',
      rmsLevel: 0,
      peakLevel: 0,
      dbLabel: 'Connecting',
    });

    const initAudio = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!isActive) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
          return;
        }

        const AudioContextCtor =
          window.AudioContext || (window as ExtendedAudioWindow).webkitAudioContext;
        if (!AudioContextCtor) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
          setTelemetry({
            status: 'unsupported',
            rmsLevel: 0,
            peakLevel: 0,
            dbLabel: 'Text Mode',
          });
          drawStaticState(true);
          return;
        }

        audioContext = new AudioContextCtor();
        if (audioContext.state === 'suspended') {
          void audioContext.resume().catch(() => {});
        }
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;

        source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);

        const timeData = new Uint8Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);

        const renderLoop = (nowMs: number) => {
          if (!isActive) return;
          animationFrameId = requestAnimationFrame(renderLoop);

          const isPausedForAi = isThinkingRef.current || isSpeakingRef.current;
          const nextStatus: AudioInputStatus = isPausedForAi ? 'paused' : 'listening';

          let rms = 0;
          if (!isPausedForAi && analyser) {
            analyser.getByteTimeDomainData(timeData);
            analyser.getByteFrequencyData(freqData);
            rms = computeRmsLevel(timeData);
          }

          smoothedPeak = Math.max(rms, Math.max(0, smoothedPeak - 0.015));

          barsState = updateWaveformBars(barsState, freqData, rms, {
            barCount: DEFAULT_BAR_COUNT,
            timeSec: nowMs / 1000,
            isPaused: isPausedForAi,
            reducedMotion,
          });

          const canvas = visualizerCanvasRef.current;
          if (canvas) {
            drawStudioWaveform(canvas, barsState, {
              rmsLevel: rms,
              isPaused: isPausedForAi,
              isMutedOrBlocked: false,
            });
          }

          if (nowMs - lastUiUpdateAt >= 65 || nextStatus !== lastCommittedStatus) {
            lastUiUpdateAt = nowMs;
            lastCommittedStatus = nextStatus;
            setTelemetry({
              status: nextStatus,
              rmsLevel: rms,
              peakLevel: smoothedPeak,
              dbLabel: isPausedForAi ? 'Paused' : formatSignalDb(rms),
            });
          }
        };

        animationFrameId = requestAnimationFrame(renderLoop);
      } catch (err: unknown) {
        if (stream) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
        }
        if (!isActive) return;
        const errName =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name: unknown }).name)
            : '';
        const denied =
          errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
        setTelemetry({
          status: denied ? 'denied' : 'unsupported',
          rmsLevel: 0,
          peakLevel: 0,
          dbLabel: denied ? 'Blocked' : 'Unavailable',
        });
        drawStaticState(true);
      }
    };

    void initAudio();

    return () => {
      isActive = false;
      if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
      if (source) {
        try {
          source.disconnect();
        } catch {
          // ignore disconnect race
        }
      }
      if (audioContext && audioContext.state !== 'closed') {
        void audioContext.close().catch(() => {});
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [isMicOn, isSpeakingRef, isThinkingRef, visualizerCanvasRef]);

  return telemetry;
}
