import { useId, useState } from 'react';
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
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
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
  const headingId = useId();
  const prefersReducedMotion = useReducedMotion();
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const interviewerAvatar =
    voiceGender === 'male' ? maleInterviewerImg : femaleInterviewerImg;
  const avatarLoadError = failedAvatarSrc === interviewerAvatar;
  const safeCompany =
    typeof company === 'string' && company.trim() ? company.trim() : 'Company';
  const safeTurnCount =
    Number.isFinite(turnCount) && turnCount >= 0 ? Math.floor(turnCount) : 0;
  const safeRoundLabel =
    typeof roundType === 'string' && roundType.trim()
      ? roundType.trim().toLowerCase()
      : 'interview';
  const safeInterviewPhase =
    typeof interviewPhase === 'string' && interviewPhase.trim()
      ? interviewPhase.trim()
      : 'Active';
  const safeOpeningError =
    typeof openingError === 'string' && openingError.trim()
      ? openingError.trim()
      : null;
  const latestQuestionText =
    typeof latestInterviewerMessage?.text === 'string' &&
    latestInterviewerMessage.text.trim()
      ? latestInterviewerMessage.text.trim()
      : '';
  const hasLatestQuestion = Boolean(latestQuestionText);
  const hasOpeningFailure =
    (connectionPhase === 'error' || Boolean(safeOpeningError)) &&
    !hasLatestQuestion;
  const spinnerClass = prefersReducedMotion ? '' : 'animate-spin';

  const runSafeAction = (action: () => void, fallbackMessage: string) => {
    setActionError(null);
    try {
      action();
    } catch {
      setActionError(fallbackMessage);
    }
  };

  const statusIndicator = (() => {
    if (hasOpeningFailure) {
      return {
        label: 'Connection failed',
        icon: <WifiOff size={13} aria-hidden="true" className="shrink-0" />,
        toneClass:
          'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/35',
      };
    }
    if (!hasLatestQuestion && isThinking) {
      return connectionPhase === 'preparing-to-start'
        ? {
            label: 'Preparing to start...',
            icon: (
              <Loader2
                size={13}
                aria-hidden="true"
                className={`shrink-0 ${spinnerClass}`}
              />
            ),
            toneClass:
              'text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/35',
          }
        : {
            label: 'Waiting for connection',
            icon: <Wifi size={13} aria-hidden="true" className="shrink-0" />,
            toneClass:
              'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/35',
          };
    }
    if (isThinking) {
      return {
        label: 'Reviewing your answer...',
        icon: (
          <Loader2
            size={13}
            aria-hidden="true"
            className={`shrink-0 ${spinnerClass}`}
          />
        ),
        toneClass:
          'text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/35',
      };
    }
    if (isSpeaking) {
      return {
        label: `Interviewer speaking · ${safeInterviewPhase}`,
        icon: <Volume2 size={13} aria-hidden="true" className="shrink-0" />,
        toneClass:
          'text-purple-700 dark:text-purple-300 bg-purple-500/10 border-purple-500/35',
      };
    }
    return {
      label: `Live · ${safeInterviewPhase}`,
      icon: <CheckCircle2 size={13} aria-hidden="true" className="shrink-0" />,
      toneClass:
        'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/35',
    };
  })();

  const statusHeadline = isThinking
    ? !hasLatestQuestion
      ? connectionPhase === 'preparing-to-start'
        ? 'Preparing to start...'
        : 'Waiting for connection'
      : 'Preparing Follow-Up'
    : hasOpeningFailure
      ? 'Could Not Load Opening Question'
      : isSpeaking
        ? 'Interviewer Speaking'
        : `${safeCompany} Interviewer`;

  const statusSubline = isThinking
    ? !hasLatestQuestion
      ? connectionPhase === 'preparing-to-start'
        ? `Calibrating your ${safeRoundLabel} opening question...`
        : `Establishing connection to ${safeCompany} interviewer...`
      : 'Evaluating your answer and scratchpad notes...'
    : hasOpeningFailure
      ? 'The AI interviewer did not respond in time. Retry below to start without losing your setup.'
      : isSpeaking
        ? 'Listening aloud — you can start typing or writing in the scratchpad anytime.'
        : isMicOn
          ? 'Speak naturally or draft code & architecture notes in the scratchpad.'
          : 'Microphone muted · Type your answer or use the scratchpad.';

  return (
    <section
      aria-labelledby={headingId}
      className="amoled-surface rounded-2xl p-4 sm:p-6 min-w-0"
    >
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusIndicator.label}
      </span>

      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 sm:gap-x-5 items-start">
        {/* Compact Interviewer Portrait */}
        <div className="relative w-16 h-16 sm:w-20 sm:h-20 sm:row-span-2 rounded-2xl bg-black border border-violet-500/35 overflow-hidden shadow-lg shadow-violet-950/20 shrink-0">
          {!avatarLoadError ? (
            <img
              src={interviewerAvatar}
              alt={`${safeCompany} Interviewer`}
              referrerPolicy="no-referrer"
              onError={() => setFailedAvatarSrc(interviewerAvatar)}
              className={`w-full h-full object-cover transition-transform duration-300 ${
                isThinking
                  ? 'opacity-45 grayscale'
                  : isSpeaking
                    ? 'scale-105 opacity-95'
                    : 'opacity-90'
              }`}
            />
          ) : (
            <div
              aria-hidden="true"
              className="w-full h-full flex items-center justify-center bg-gradient-to-br from-violet-950 to-black text-violet-300 font-bold text-lg"
            >
              IC
            </div>
          )}

          {isThinking && (
            <div
              aria-hidden="true"
              className="absolute inset-0 flex items-center justify-center bg-black/55"
            >
              <Loader2
                size={22}
                aria-hidden="true"
                className={`text-violet-400 ${spinnerClass}`}
              />
            </div>
          )}

          {isSpeaking && !isThinking && (
            <div
              aria-hidden="true"
              className="absolute bottom-1.5 inset-x-1.5 flex gap-1 items-center justify-center bg-black/80 py-1 rounded-lg border border-violet-500/35"
            >
              {[1, 2, 3, 4].map((i) => (
                <motion.div
                  key={i}
                  className="w-0.5 rounded-full bg-violet-400"
                  style={
                    prefersReducedMotion
                      ? { height: i % 2 === 0 ? '10px' : '6px' }
                      : undefined
                  }
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : { height: ['4px', '11px', '5px', '12px', '4px'] }
                  }
                  transition={
                    prefersReducedMotion
                      ? undefined
                      : {
                          duration: 0.9,
                          repeat: Infinity,
                          ease: 'easeInOut',
                          delay: i * 0.12,
                          repeatType: 'mirror',
                        }
                  }
                />
              ))}
            </div>
          )}
        </div>

        {/* Single Accessible Header & Audio Controls */}
        <div className="min-w-0 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id={headingId}
                className="text-sm sm:text-base font-bold text-[#140f1f] dark:text-white break-words min-w-0"
              >
                {statusHeadline}
              </h2>
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-xs font-semibold max-w-full break-words ${statusIndicator.toneClass}`}
              >
                {statusIndicator.icon}
                <span className="min-w-0 break-words">
                  {statusIndicator.label}
                </span>
              </div>
              <span className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums whitespace-nowrap">
                · Turn {safeTurnCount}
              </span>
            </div>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] break-words">
              {statusSubline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {isSpeaking && (
              <button
                type="button"
                onClick={() =>
                  runSafeAction(
                    onStopSpeech,
                    'Unable to stop interviewer audio right now. Try muting voice output above.'
                  )
                }
                className="px-3 py-1.5 bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/40 rounded-xl text-violet-800 dark:text-violet-300 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <Square size={12} aria-hidden="true" className="fill-current" />
                <span>Stop Voice</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                runSafeAction(
                  onReplayAudio,
                  'Unable to replay interviewer audio right now. Please try again.'
                )
              }
              disabled={isThinking || !voiceEnabled || !hasLatestQuestion}
              title={
                !voiceEnabled
                  ? 'Voice output is muted'
                  : !hasLatestQuestion
                    ? 'No question ready to replay'
                    : undefined
              }
              className="px-3 py-1.5 bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] disabled:opacity-40 disabled:cursor-not-allowed border border-[#e4ddf5] dark:border-[#26193f] rounded-xl text-[#140f1f] dark:text-white text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <RefreshCcw size={13} aria-hidden="true" />
              <span>Replay Audio</span>
            </button>
          </div>
        </div>

        {/* Question Display / Startup Status / Retry Recovery Card */}
        <div className="col-span-2 sm:col-span-1 min-w-0 space-y-3">
          {actionError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle
                  size={15}
                  aria-hidden="true"
                  className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400"
                />
                <span className="min-w-0 break-words">{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Dismiss audio action error"
                className="p-0.5 rounded-md hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-3.5 sm:p-5 min-w-0">
            {isThinking && !hasLatestQuestion ? (
              <div className="space-y-3" aria-busy="true">
                <div className="flex items-center gap-2 text-xs font-medium text-violet-700 dark:text-violet-300 min-w-0">
                  <Loader2
                    size={14}
                    aria-hidden="true"
                    className={`shrink-0 ${spinnerClass}`}
                  />
                  <span className="min-w-0 break-words">
                    {connectionPhase === 'preparing-to-start'
                      ? 'Preparing to start... Drafting a calibrated opening question.'
                      : 'Waiting for connection... Attaching to interviewer session.'}
                  </span>
                </div>
                <div aria-hidden="true" className="space-y-2">
                  <div className="h-4 bg-[#efeafd] dark:bg-[#170f28] rounded w-3/4" />
                  <div className="h-4 bg-[#efeafd] dark:bg-[#170f28] rounded w-1/2" />
                </div>
              </div>
            ) : hasOpeningFailure ? (
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AlertCircle
                    size={18}
                    aria-hidden="true"
                    className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
                  />
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-bold text-rose-800 dark:text-rose-200 break-words">
                      Opening question failed to load
                    </div>
                    <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 break-words">
                      {safeOpeningError ||
                        'Unable to reach the interviewer right now. Retry below without losing your setup.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    runSafeAction(
                      onRetryOpening,
                      'Unable to retry the opening question right now. Please try again.'
                    )
                  }
                  disabled={isThinking}
                  aria-busy={isThinking}
                  className="amoled-btn-primary text-white px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                >
                  <RefreshCcw size={13} aria-hidden="true" />
                  <span>Retry Opening Question</span>
                </button>
              </div>
            ) : isThinking && hasLatestQuestion ? (
              <div className="space-y-2" aria-busy="true">
                <div className="flex items-center gap-2 text-xs font-medium text-violet-700 dark:text-violet-300 min-w-0">
                  <Loader2
                    size={13}
                    aria-hidden="true"
                    className={`shrink-0 ${spinnerClass}`}
                  />
                  <span className="min-w-0 break-words">
                    Evaluating your response and preparing follow-up...
                  </span>
                </div>
                <p className="text-sm text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
                  Previous: {latestQuestionText}
                </p>
              </div>
            ) : (
              <p className="text-base sm:text-lg font-medium text-[#140f1f] dark:text-white leading-relaxed break-words">
                {latestQuestionText ||
                  'Waiting for the next interviewer question...'}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
