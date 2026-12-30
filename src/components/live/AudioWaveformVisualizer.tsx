import type { RefObject } from 'react';
import { useReducedMotion } from 'motion/react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import type { AudioVisualizerTelemetry } from '../../hooks/useAudioVisualizer';

interface AudioWaveformVisualizerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  telemetry: AudioVisualizerTelemetry;
  isMicOn: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
}

export function AudioWaveformVisualizer({
  canvasRef,
  telemetry,
  isMicOn,
  isThinking,
  isSpeaking,
}: AudioWaveformVisualizerProps) {
  const prefersReducedMotion = useReducedMotion();
  const status =
    typeof telemetry?.status === 'string' ? telemetry.status : 'muted';
  const rawRms = telemetry?.rmsLevel;
  const safeRms =
    typeof rawRms === 'number' && Number.isFinite(rawRms)
      ? Math.min(1, Math.max(0, rawRms))
      : 0;
  const isActivelyListening =
    isMicOn && status === 'listening' && !isThinking && !isSpeaking;
  const isSpeechDetected = isActivelyListening && safeRms > 0.08;

  const stateMeta = (() => {
    if (!isMicOn || status === 'muted') {
      return {
        label: 'Microphone muted',
        fallbackDb: 'Muted',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <MicOff size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    if (status === 'denied') {
      return {
        label: 'Microphone access blocked',
        fallbackDb: 'Blocked',
        toneClass: 'text-amber-700 dark:text-amber-300',
        icon: <MicOff size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    if (status === 'unsupported') {
      return {
        label: 'Microphone unavailable',
        fallbackDb: 'Unavailable',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <MicOff size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    if (isThinking) {
      return {
        label: 'Paused while reviewing',
        fallbackDb: 'Paused',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <Volume2 size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    if (isSpeaking || status === 'paused') {
      return {
        label: 'Paused while interviewer speaks',
        fallbackDb: 'Paused',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <Volume2 size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    if (status === 'connecting') {
      return {
        label: 'Connecting microphone',
        fallbackDb: 'Connecting',
        toneClass: 'text-violet-700 dark:text-violet-300',
        icon: <Mic size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    if (isSpeechDetected) {
      return {
        label: 'Voice detected',
        fallbackDb: 'Active',
        toneClass: 'text-emerald-700 dark:text-emerald-300',
        icon: <Mic size={14} className="shrink-0" aria-hidden="true" />,
      };
    }
    return {
      label: 'Listening for speech',
      fallbackDb: 'Quiet',
      toneClass: 'text-violet-700 dark:text-violet-300',
      icon: <Mic size={14} className="shrink-0" aria-hidden="true" />,
    };
  })();

  const rawDbLabel = telemetry?.dbLabel;
  const trimmedDbLabel =
    typeof rawDbLabel === 'string' && rawDbLabel.trim().length > 0
      ? rawDbLabel.trim()
      : '';
  const safeDbLabel =
    !isMicOn ||
    status === 'muted' ||
    status === 'denied' ||
    status === 'unsupported' ||
    status === 'connecting' ||
    isThinking ||
    isSpeaking ||
    status === 'paused'
      ? stateMeta.fallbackDb
      : trimmedDbLabel || stateMeta.fallbackDb;

  const normalizedLevel = isActivelyListening ? safeRms : 0;
  const discreteStatus =
    isSpeechDetected ? 'Listening for speech' : stateMeta.label;

  return (
    <section
      aria-label="Microphone audio monitor"
      className="bg-white dark:bg-black rounded-xl border border-[#e4ddf5] dark:border-[#26193f] px-3.5 py-2.5 flex flex-col gap-2 min-w-0"
    >
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {discreteStatus}
      </span>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 min-w-0">
        <div
          className={`flex items-center gap-2 text-xs font-semibold min-w-0 ${stateMeta.toneClass}`}
        >
          {stateMeta.icon}
          <span className="min-w-0 break-words">{stateMeta.label}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 ml-auto">
          <div
            aria-hidden="true"
            className="w-14 h-1.5 rounded-full bg-[#efeafd] dark:bg-[#170f28] overflow-hidden"
          >
            <div
              className={`h-full w-full origin-left rounded-full ${
                prefersReducedMotion ? '' : 'transition-transform duration-75'
              } ${
                isSpeechDetected
                  ? 'bg-emerald-500'
                  : 'bg-violet-600 dark:bg-violet-400'
              }`}
              style={{ transform: `scaleX(${Math.max(0.04, normalizedLevel)})` }}
            />
          </div>
          <span className="font-mono text-[11px] font-medium text-[#5a5170] dark:text-[#a69cbe] tabular-nums min-w-[4rem] text-right whitespace-nowrap">
            {safeDbLabel}
          </span>
        </div>
      </div>

      <div className="w-full h-10 flex items-center min-w-0">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Live microphone waveform visualizer: ${stateMeta.label}, signal ${safeDbLabel}`}
          className="w-full h-10 block"
        />
      </div>
    </section>
  );
}
