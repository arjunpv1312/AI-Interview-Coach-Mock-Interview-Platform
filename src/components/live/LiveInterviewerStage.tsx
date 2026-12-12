import { useState } from 'react';
import { ChatMessage, InterviewPhase } from '../../types';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCcw,
  Square,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { motion } from 'motion/react';
import maleInterviewerImg from '../../assets/images/interviewer_male_1794822328504.jpg';
import femaleInterviewerImg from '../../assets/images/interviewer_female_1794822328889.jpg';

export type ConnectionPhase =
  | 'waiting-for-connection'
  | 'preparing-to-start'
  | 'active'
  | 'error';

interface LiveInterviewerStageProps {
  company: string;
  roundType: string;
  voiceGender: 'male' | 'female';
  voiceEnabled: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  isMicOn: boolean;
  turnCount: number;
  interviewPhase: InterviewPhase;
  connectionPhase: ConnectionPhase;
  openingError: string | null;
  latestInterviewerMessage?: ChatMessage;
  onStopSpeech: () => void;
  onReplayAudio: () => void;
  onRetryOpening: () => void;
}

export function LiveInterviewerStage({
  company,
  roundType,
  voiceGender,
  voiceEnabled,
  isThinking,
  isSpeaking,
  isMicOn,
  turnCount,
  interviewPhase,
  connectionPhase,
  openingError,
  latestInterviewerMessage,
  onStopSpeech,
  onReplayAudio,
  onRetryOpening,
}: LiveInterviewerStageProps) {
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const interviewerAvatar =
    voiceGender === 'male' ? maleInterviewerImg : femaleInterviewerImg;

  const statusIndicator = (() => {
    if (connectionPhase === 'error' && !latestInterviewerMessage) {
      return {
        label: 'Connection failed',
        icon: <WifiOff size={13} />,
        toneClass:
          'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/35',
      };
    }
    if (!latestInterviewerMessage && isThinking) {
      return connectionPhase === 'preparing-to-start'
        ? {
            label: 'Preparing to start...',
            icon: <Loader2 size={13} className="animate-spin" />,
            toneClass:
              'text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/35',
          }
        : {
            label: 'Waiting for connection',
            icon: <Wifi size={13} />,
            toneClass:
              'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/35',
          };
    }
    if (isThinking) {
      return {
        label: 'Reviewing your answer...',
        icon: <Loader2 size={13} className="animate-spin" />,
        toneClass:
          'text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/35',
      };
    }
    if (isSpeaking) {
      return {
        label: `Interviewer speaking · ${interviewPhase}`,
        icon: <Volume2 size={13} />,
        toneClass:
          'text-purple-700 dark:text-purple-300 bg-purple-500/10 border-purple-500/35',
      };
    }
    return {
      label: `Live · ${interviewPhase}`,
      icon: <CheckCircle2 size={13} />,
      toneClass:
        'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/35',
    };
  })();

  const statusHeadline = isThinking
    ? !latestInterviewerMessage
      ? connectionPhase === 'preparing-to-start'
        ? 'Preparing to start...'
        : 'Waiting for connection'
      : 'Preparing Follow-Up'
    : openingError
      ? 'Could Not Load Opening Question'
      : isSpeaking
        ? 'Interviewer Speaking'
        : `${company} Interviewer`;

  const statusSubline = isThinking
    ? !latestInterviewerMessage
      ? connectionPhase === 'preparing-to-start'
        ? `Calibrating your ${roundType.toLowerCase()} opening question...`
        : `Establishing connection to ${company} interviewer...`
      : 'Evaluating your answer and scratchpad notes...'
    : openingError
      ? 'The AI interviewer did not respond in time. Retry below to start without losing your setup.'
      : isSpeaking
        ? 'Listening aloud — you can start typing or writing in the scratchpad anytime.'
        : isMicOn
          ? 'Speak naturally or draft code & architecture notes in the scratchpad.'
          : 'Microphone muted · Type your answer or use the scratchpad.';

  return (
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
                alt={`${company} Interviewer`}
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
                <Loader2 size={22} className="text-violet-400 animate-spin" />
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

          <div className="sm:hidden space-y-1">
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${statusIndicator.toneClass}`}
            >
              {statusIndicator.icon}
              <span>{statusIndicator.label}</span>
            </div>
            <div className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
              {statusSubline}
            </div>
          </div>
        </div>

        {/* Question Display / Startup Status / Retry Recovery Card */}
        <div className="flex-1 min-w-0 space-y-3 w-full">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="hidden sm:flex flex-col gap-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-base font-bold text-[#140f1f] dark:text-white">
                  {statusHeadline}
                </h3>
                <div
                  role="status"
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 ${statusIndicator.toneClass}`}
                >
                  {statusIndicator.icon}
                  <span>{statusIndicator.label}</span>
                </div>
                <span className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
                  · Turn {turnCount}
                </span>
              </div>
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                {statusSubline}
              </p>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {isSpeaking && (
                <button
                  type="button"
                  onClick={onStopSpeech}
                  className="px-3 py-1.5 bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/40 rounded-xl text-violet-800 dark:text-violet-300 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Square size={12} className="fill-current" />
                  <span>Stop Voice</span>
                </button>
              )}
              <button
                type="button"
                onClick={onReplayAudio}
                disabled={isThinking || !voiceEnabled || !latestInterviewerMessage}
                className="px-3 py-1.5 bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] disabled:opacity-40 border border-[#e4ddf5] dark:border-[#26193f] rounded-xl text-[#140f1f] dark:text-white text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCcw size={13} />
                <span>Replay Audio</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-4 sm:p-5">
            {isThinking && !latestInterviewerMessage ? (
              <div className="space-y-3" aria-busy="true">
                <div className="flex items-center gap-2 text-xs font-medium text-violet-700 dark:text-violet-300">
                  <Loader2 size={14} className="animate-spin" />
                  <span>
                    {connectionPhase === 'preparing-to-start'
                      ? 'Preparing to start... Drafting a calibrated opening question.'
                      : 'Waiting for connection... Attaching to interviewer session.'}
                  </span>
                </div>
                <div className="space-y-2">
                  <div className="h-4 bg-[#efeafd] dark:bg-[#170f28] rounded w-3/4" />
                  <div className="h-4 bg-[#efeafd] dark:bg-[#170f28] rounded w-1/2" />
                </div>
              </div>
            ) : openingError && !latestInterviewerMessage ? (
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <AlertCircle
                    size={18}
                    className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
                  />
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-rose-800 dark:text-rose-200">
                      Opening question failed to load
                    </div>
                    <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-300">
                      {openingError}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRetryOpening}
                  className="amoled-btn-primary text-white px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  <RefreshCcw size={13} />
                  <span>Retry Opening Question</span>
                </button>
              </div>
            ) : isThinking && latestInterviewerMessage ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-violet-700 dark:text-violet-300">
                  <Loader2 size={13} className="animate-spin" />
                  <span>Evaluating your response and preparing follow-up...</span>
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
  );
}
