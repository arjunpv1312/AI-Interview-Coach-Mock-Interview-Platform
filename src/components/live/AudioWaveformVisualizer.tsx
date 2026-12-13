import type { RefObject } from 'react';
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
  const { status, rmsLevel, dbLabel } = telemetry;
  const isSpeechDetected =
    isMicOn && status === 'listening' && rmsLevel > 0.08 && !isThinking && !isSpeaking;

  const stateMeta = (() => {
    if (!isMicOn || status === 'muted') {
      return {
        label: 'Microphone muted',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <MicOff size={14} className="shrink-0" />,
      };
    }
    if (status === 'denied') {
      return {
        label: 'Microphone access blocked',
        toneClass: 'text-amber-700 dark:text-amber-300',
        icon: <MicOff size={14} className="shrink-0" />,
      };
    }
    if (status === 'unsupported') {
      return {
        label: 'Microphone unavailable',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <MicOff size={14} className="shrink-0" />,
      };
    }
    if (isThinking) {
      return {
        label: 'Paused while reviewing',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <Volume2 size={14} className="shrink-0" />,
      };
    }
    if (isSpeaking || status === 'paused') {
      return {
        label: 'Paused while interviewer speaks',
        toneClass: 'text-[#5a5170] dark:text-[#a69cbe]',
        icon: <Volume2 size={14} className="shrink-0" />,
      };
    }
    if (status === 'connecting') {
      return {
        label: 'Connecting microphone',
        toneClass: 'text-violet-700 dark:text-violet-300',
        icon: <Mic size={14} className="shrink-0" />,
      };
    }
    if (isSpeechDetected) {
      return {
        label: 'Voice detected',
        toneClass: 'text-emerald-700 dark:text-emerald-300',
        icon: <Mic size={14} className="shrink-0" />,
      };
    }
    return {
      label: 'Listening for speech',
      toneClass: 'text-violet-700 dark:text-violet-300',
      icon: <Mic size={14} className="shrink-0" />,
    };
  })();

  const normalizedLevel = isMicOn && status === 'listening' ? rmsLevel : 0;

  return (
    <div className="bg-white dark:bg-black rounded-xl border border-[#e4ddf5] dark:border-[#26193f] px-3.5 py-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div
          className={`flex items-center gap-2 text-xs font-semibold min-w-0 ${stateMeta.toneClass}`}
        >
          {stateMeta.icon}
          <span className="truncate">{stateMeta.label}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div
            aria-hidden="true"
            className="w-14 h-1.5 rounded-full bg-[#efeafd] dark:bg-[#170f28] overflow-hidden"
          >
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-75 ${
                isSpeechDetected
                  ? 'bg-emerald-500'
                  : 'bg-violet-600 dark:bg-violet-400'
              }`}
              style={{ transform: `scaleX(${Math.max(0.04, normalizedLevel)})` }}
            />
          </div>
          <span className="font-mono text-[11px] font-medium text-[#5a5170] dark:text-[#a69cbe] tabular-nums w-16 text-right whitespace-nowrap">
            {dbLabel}
          </span>
        </div>
      </div>

      <div className="w-full h-10 flex items-center">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Live microphone waveform visualizer: ${stateMeta.label}, signal ${dbLabel}`}
          className="w-full h-10 block"
        />
      </div>
    </div>
  );
}
