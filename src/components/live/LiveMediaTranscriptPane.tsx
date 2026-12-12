import type { RefObject } from 'react';
import Webcam from 'react-webcam';
import { ChatMessage } from '../../types';
import { ConnectionPhase } from './LiveInterviewerStage';
import {
  Camera,
  HelpCircle,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCcw,
  Send,
  VideoOff,
} from 'lucide-react';

interface LiveMediaTranscriptPaneProps {
  company: string;
  cameraEnabled: boolean;
  webcamError: boolean;
  webcamErrorMessage: string;
  facingMode: 'user' | 'environment';
  devices: MediaDeviceInfo[];
  selectedDeviceId: string;
  isMicOn: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  autoSubmitEnabled: boolean;
  silencePatienceMs: number;
  connectionPhase: ConnectionPhase;
  answerText: string;
  hasSubmittableContent: boolean;
  showTranscript: boolean;
  history: ChatMessage[];
  visualizerCanvasRef: RefObject<HTMLCanvasElement | null>;
  transcriptTextareaRef: RefObject<HTMLTextAreaElement | null>;
  liveTranscriptEndRef: RefObject<HTMLDivElement | null>;
  onWebcamSuccess: (stream: MediaStream) => void;
  onWebcamError: (err: string | DOMException) => void;
  onRetryWebcam: () => void;
  onSelectDevice: (deviceId: string) => void;
  onToggleCameraFacing: () => void;
  onAnswerChange: (value: string) => void;
  onToggleMic: () => void;
  onRequestHint: () => void;
  onSubmitAnswer: () => void;
}

export function LiveMediaTranscriptPane({
  company,
  cameraEnabled,
  webcamError,
  webcamErrorMessage,
  facingMode,
  devices,
  selectedDeviceId,
  isMicOn,
  isThinking,
  isSpeaking,
  autoSubmitEnabled,
  silencePatienceMs,
  connectionPhase,
  answerText,
  hasSubmittableContent,
  showTranscript,
  history,
  visualizerCanvasRef,
  transcriptTextareaRef,
  liveTranscriptEndRef,
  onWebcamSuccess,
  onWebcamError,
  onRetryWebcam,
  onSelectDevice,
  onToggleCameraFacing,
  onAnswerChange,
  onToggleMic,
  onRequestHint,
  onSubmitAnswer,
}: LiveMediaTranscriptPaneProps) {
  return (
    <div className="lg:col-span-6 flex flex-col gap-5">
      <div className="amoled-surface rounded-2xl p-5 flex flex-col gap-4 group/right">
        {/* Candidate Camera / Audio Focus Stage */}
        <div className="bg-[#140f1f] dark:bg-black rounded-xl overflow-hidden relative border border-[#e4ddf5] dark:border-[#26193f] h-56 sm:h-64 flex items-center justify-center">
          {!cameraEnabled ? (
            <div className="flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#24173d] dark:bg-[#120b1f] border border-violet-500/35 flex items-center justify-center text-violet-300">
                <Mic size={22} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">
                  Audio Focus Mode Active
                </h4>
                <p className="text-xs text-[#d8d0ea] dark:text-[#a69cbe] mt-1">
                  Camera feed is paused. Re-enable Camera in Session Controls anytime.
                </p>
              </div>
            </div>
          ) : !webcamError ? (
            <>
              <Webcam
                key={selectedDeviceId || facingMode}
                audio={false}
                disablePictureInPicture
                forceScreenshotSourceSize={false}
                imageSmoothing
                screenshotFormat="image/webp"
                screenshotQuality={0.92}
                videoConstraints={
                  selectedDeviceId
                    ? { deviceId: selectedDeviceId }
                    : { facingMode }
                }
                className="w-full h-full object-cover opacity-90"
                mirrored={facingMode === 'user'}
                onUserMedia={onWebcamSuccess}
                onUserMediaError={onWebcamError}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />
            </>
          ) : (
            <div className="flex flex-col items-center justify-center p-5 text-center z-10 space-y-3 max-w-sm">
              <div className="w-12 h-12 bg-[#24173d] dark:bg-[#120b1f] border border-[#352459] rounded-2xl flex items-center justify-center text-amber-400 relative">
                <VideoOff size={22} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white mb-1">
                  Camera Stream Unavailable
                </h4>
                <p className="text-xs text-[#d8d0ea] leading-relaxed">
                  {webcamErrorMessage || 'Audio and text responses work normally.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onRetryWebcam}
                className="px-3.5 py-1.5 bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border border-violet-500/40 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCcw size={12} />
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
                  onChange={(e) => onSelectDevice(e.target.value)}
                  className="bg-black/90 text-white text-xs font-medium border border-[#26193f] rounded-xl px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-violet-500"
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
                onClick={onToggleCameraFacing}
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
            <div className="absolute bottom-3 right-3 flex items-center gap-3 bg-black/85 px-3 py-1.5 rounded-xl border border-[#26193f] z-20">
              <canvas
                ref={visualizerCanvasRef}
                width={56}
                height={18}
                className="opacity-95"
              />
              <span className="text-[11px] font-mono font-semibold text-purple-300">
                MIC LIVE
              </span>
            </div>
          )}
        </div>

        {/* Spoken / Typed Answer Composer */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <label
              htmlFor="live-response-textarea"
              className="text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] flex items-center gap-2"
            >
              <Mic size={14} className="text-violet-700 dark:text-violet-400" />
              <span>Spoken &amp; Typed Explanation</span>
            </label>
            <span className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
              {autoSubmitEnabled
                ? `Auto-send after ${Math.round(silencePatienceMs / 1000)}s silence · Ctrl+Enter`
                : 'Manual mode · Ctrl+Enter'}
            </span>
          </div>

          <textarea
            id="live-response-textarea"
            ref={transcriptTextareaRef}
            value={answerText}
            onChange={(e) => onAnswerChange(e.target.value)}
            onKeyDown={(e) => {
              if (
                (e.ctrlKey || e.metaKey) &&
                e.key === 'Enter' &&
                !isThinking &&
                hasSubmittableContent &&
                history.length > 0
              ) {
                e.preventDefault();
                onSubmitAnswer();
              }
            }}
            disabled={isThinking || history.length === 0}
            placeholder={
              isThinking && history.length === 0
                ? connectionPhase === 'preparing-to-start'
                  ? 'Preparing to start...'
                  : 'Waiting for connection...'
                : isThinking
                  ? 'Evaluating your answer...'
                  : history.length === 0
                    ? 'Retry loading the opening question above to begin...'
                    : isMicOn
                      ? 'Speak naturally or explain your reasoning here (scratchpad attaches automatically)...'
                      : 'Microphone muted. Type your explanation here...'
            }
            className="w-full h-28 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 text-[#140f1f] dark:text-[#f5f3ff] text-sm leading-relaxed focus:border-violet-500 focus:outline-none resize-none disabled:opacity-50"
          />

          {/* Bottom Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-black rounded-xl px-3.5 py-2.5 border border-[#e4ddf5] dark:border-[#26193f]">
            <button
              type="button"
              aria-pressed={isMicOn}
              onClick={onToggleMic}
              disabled={isThinking}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                isMicOn
                  ? 'bg-violet-600/15 text-violet-700 dark:text-violet-300 border-violet-500/40 hover:bg-violet-600/25'
                  : 'bg-[#faf8ff] dark:bg-[#120b1f] text-[#362f47] dark:text-[#d8d0ea] border-[#e4ddf5] dark:border-[#26193f] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              {isMicOn ? <Mic size={13} /> : <MicOff size={13} />}
              <span>{isMicOn ? 'Mute Mic' : 'Enable Mic'}</span>
            </button>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onRequestHint}
                disabled={isThinking || history.length === 0}
                className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <HelpCircle size={13} />
                <span>Request Hint</span>
              </button>

              <button
                type="button"
                onClick={onSubmitAnswer}
                disabled={
                  isThinking || !hasSubmittableContent || history.length === 0
                }
                className="px-4 py-1.5 amoled-btn-primary text-white disabled:opacity-40 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Send size={13} />
                <span>Send Response</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Conversation Transcript */}
      {showTranscript && (
        <div className="amoled-surface rounded-2xl p-5 flex-1 flex flex-col gap-3 min-h-[220px]">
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

          <div className="flex-1 overflow-y-auto max-h-[260px] pr-1 flex flex-col gap-3 custom-scrollbar">
            {history.length === 0 ? (
              <div className="my-auto py-6 text-center text-xs text-[#5a5170] dark:text-[#a69cbe]">
                {isThinking
                  ? connectionPhase === 'preparing-to-start'
                    ? 'Preparing to start...'
                    : `Waiting for connection to ${company} interviewer...`
                  : 'Waiting for the opening question to start the transcript.'}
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
                    {msg.role === 'interviewer'
                      ? `Interviewer${msg.phase ? ` · ${msg.phase}` : ''}`
                      : 'You'}
                  </span>
                  <div
                    className={`p-3 rounded-xl text-xs sm:text-sm leading-relaxed max-w-[92%] space-y-2 ${
                      msg.role === 'interviewer'
                        ? 'bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-[#e9e4f5]'
                        : 'bg-violet-600/12 border border-violet-500/35 text-[#140f1f] dark:text-violet-100'
                    }`}
                  >
                    <p>{msg.text}</p>
                    {msg.scratchpad && (
                      <pre className="mt-1.5 p-2.5 rounded-lg bg-white/80 dark:bg-black/80 border border-[#e4ddf5] dark:border-[#26193f] font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap text-[#362f47] dark:text-[#d8d0ea]">
                        {msg.scratchpad}
                      </pre>
                    )}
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
    </div>
  );
}
