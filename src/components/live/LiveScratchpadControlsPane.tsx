import React, { useEffect, useId, useRef, useState } from 'react';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../../lib/keyboardShortcuts';
import {
  clampLiveScratchpad,
  MAX_LIVE_SCRATCHPAD_CHARS,
} from '../../lib/liveTranscript';
import {
  AlertCircle,
  Code2,
  FileText,
  MessageSquare,
  RefreshCcw,
  ShieldAlert,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  UserCheck,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

type ScratchpadMode = 'code' | 'notes';
const SCRATCHPAD_MODE_ORDER: readonly ScratchpadMode[] = ['code', 'notes'];

const SCRATCHPAD_SNIPPETS: Record<
  ScratchpadMode,
  { label: string; content: string }[]
> = {
  code: [
    {
      label: 'Function + Complexity',
      content:
        '// Approach:\n// Time: O(n) | Space: O(1)\n\nfunction solve(input) {\n  \n}\n',
    },
    {
      label: 'Edge Cases',
      content:
        '// Edge cases to verify:\n// 1. Empty / null input\n// 2. Duplicates or bounds\n// 3. Concurrency / race conditions\n',
    },
  ],
  notes: [
    {
      label: 'System Design Outline',
      content:
        'Scale & Constraints:\n- QPS / Storage:\n- Latency SLA:\n\nCore Flow:\n1. API Gateway -> \n2. Storage / Cache -> \n\nFailure & Bottlenecks:\n- ',
    },
    {
      label: 'STAR Story Notes',
      content:
        'Situation: \nTask (My Role): \nAction (Exact Steps): \nResult (Metrics): \n',
    },
  ],
};

interface LiveScratchpadControlsPaneProps {
  scratchpadMode: 'code' | 'notes';
  scratchpadText: string;
  attachScratchpad: boolean;
  voiceEnabled: boolean;
  voiceGender: 'male' | 'female';
  autoSubmitEnabled: boolean;
  silencePatienceMs: number;
  cameraEnabled: boolean;
  showTranscript: boolean;
  strictMode: boolean;
  hasResume: boolean;
  showResumeDrawer: boolean;
  archetypeLabel: string;
  onScratchpadModeChange: (mode: 'code' | 'notes') => void;
  onScratchpadTextChange: (text: string) => void;
  onScratchpadKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onToggleAttachScratchpad: (checked: boolean) => void;
  onToggleVoiceEnabled: () => void;
  onToggleVoiceGender: () => void;
  onToggleAutoSubmit: () => void;
  onToggleCamera: () => void;
  onToggleTranscript: () => void;
  onToggleStrictMode: () => void;
  onToggleResumeDrawer: () => void;
}

export function LiveScratchpadControlsPane({
  scratchpadMode,
  scratchpadText,
  attachScratchpad,
  voiceEnabled,
  voiceGender,
  autoSubmitEnabled,
  silencePatienceMs,
  cameraEnabled,
  showTranscript,
  strictMode,
  hasResume,
  showResumeDrawer,
  archetypeLabel,
  onScratchpadModeChange,
  onScratchpadTextChange,
  onScratchpadKeyDown,
  onToggleAttachScratchpad,
  onToggleVoiceEnabled,
  onToggleVoiceGender,
  onToggleAutoSubmit,
  onToggleCamera,
  onToggleTranscript,
  onToggleStrictMode,
  onToggleResumeDrawer,
}: LiveScratchpadControlsPaneProps) {
  const baseId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const tabRefs = useRef<Partial<Record<ScratchpadMode, HTMLButtonElement | null>>>({});
  const announcementTimerRef = useRef<number | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [actionError, setActionError] = useState<{
    area: 'scratchpad' | 'controls';
    message: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (announcementTimerRef.current !== null) {
        window.clearTimeout(announcementTimerRef.current);
      }
    };
  }, []);

  const announce = (message: string) => {
    if (announcementTimerRef.current !== null) {
      window.clearTimeout(announcementTimerRef.current);
    }
    setLiveAnnouncement(message);
    announcementTimerRef.current = window.setTimeout(() => {
      setLiveAnnouncement('');
      announcementTimerRef.current = null;
    }, 3000);
  };

  const runSafeAction = (
    area: 'scratchpad' | 'controls',
    action: () => void,
    fallbackMessage: string
  ): boolean => {
    setActionError(null);
    try {
      action();
      return true;
    } catch {
      setActionError({ area, message: fallbackMessage });
      return false;
    }
  };

  const safeMode: ScratchpadMode = scratchpadMode === 'notes' ? 'notes' : 'code';
  const safeVoiceGender: 'male' | 'female' =
    voiceGender === 'male' ? 'male' : 'female';
  const safeArchetypeLabel =
    typeof archetypeLabel === 'string' && archetypeLabel.trim()
      ? archetypeLabel.trim()
      : 'Standard Interviewer';
  const safeText = typeof scratchpadText === 'string' ? scratchpadText : '';
  const scratchpadLines = safeText ? safeText.split('\n').length : 0;
  const atScratchpadLimit = safeText.length >= MAX_LIVE_SCRATCHPAD_CHARS;
  const nearScratchpadLimit =
    safeText.length >= MAX_LIVE_SCRATCHPAD_CHARS * 0.85;
  const patienceSeconds =
    Number.isFinite(silencePatienceMs) && silencePatienceMs > 0
      ? Math.max(1, Math.round(silencePatienceMs / 1000))
      : 4;

  const scratchpadHeadingId = `${baseId}-scratchpad-heading`;
  const controlsHeadingId = `${baseId}-controls-heading`;
  const codeTabId = `${baseId}-tab-code`;
  const notesTabId = `${baseId}-tab-notes`;
  const panelId = `${baseId}-panel`;
  const textareaId = `${baseId}-textarea`;
  const statsId = `${baseId}-stats`;
  const activeTabId = safeMode === 'code' ? codeTabId : notesTabId;

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (
      e.repeat ||
      isComposingShortcutEvent(e.nativeEvent) ||
      hasSystemModifierKey(e.nativeEvent)
    ) {
      return;
    }

    const mappedKey =
      e.key === 'ArrowRight'
        ? 'ArrowDown'
        : e.key === 'ArrowLeft'
          ? 'ArrowUp'
          : e.key;

    if (
      mappedKey !== 'ArrowDown' &&
      mappedKey !== 'ArrowUp' &&
      mappedKey !== 'Home' &&
      mappedKey !== 'End'
    ) {
      return;
    }

    const nextIndex = getNextMenuFocusIndex(
      index,
      mappedKey,
      SCRATCHPAD_MODE_ORDER.length
    );
    if (nextIndex === null) return;
    e.preventDefault();
    const nextMode = SCRATCHPAD_MODE_ORDER[nextIndex];
    if (
      runSafeAction(
        'scratchpad',
        () => onScratchpadModeChange(nextMode),
        'Unable to switch scratchpad mode right now.'
      )
    ) {
      tabRefs.current[nextMode]?.focus();
    }
  };

  const handleInsertSnippet = (label: string, content: string) => {
    const nextRaw = safeText.trim()
      ? `${safeText.trimEnd()}\n\n${content}`
      : content;
    const clamped = clampLiveScratchpad(nextRaw);
    const wasTruncated = clamped.length < nextRaw.length;
    const ok = runSafeAction(
      'scratchpad',
      () => onScratchpadTextChange(clamped),
      'Unable to insert template right now.'
    );
    if (ok) {
      announce(
        wasTruncated
          ? `Inserted ${label} template (scratchpad limit reached).`
          : `Inserted ${label} template.`
      );
    }
  };

  const handleClearScratchpad = () => {
    const ok = runSafeAction(
      'scratchpad',
      () => onScratchpadTextChange(''),
      'Unable to clear the scratchpad right now.'
    );
    if (ok) {
      announce('Scratchpad cleared.');
      textareaRef.current?.focus();
    }
  };

  return (
    <div className="lg:col-span-6 flex flex-col gap-5 min-w-0">
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {liveAnnouncement}
      </span>

      {/* Code & Notes Scratchpad */}
      <section
        aria-labelledby={scratchpadHeadingId}
        className="amoled-surface rounded-2xl p-4 sm:p-5 flex-1 flex flex-col gap-3.5 min-h-[380px] min-w-0"
      >
        <h2 id={scratchpadHeadingId} className="sr-only">
          Interview Scratchpad
        </h2>

        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#e4ddf5] dark:border-[#26193f] min-w-0">
          <div className="flex items-center gap-2 max-w-full min-w-0">
            <div
              role="tablist"
              aria-label="Scratchpad mode"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] max-w-full"
            >
              <button
                ref={(el) => {
                  tabRefs.current.code = el;
                }}
                id={codeTabId}
                type="button"
                role="tab"
                aria-selected={safeMode === 'code'}
                aria-controls={panelId}
                tabIndex={safeMode === 'code' ? 0 : -1}
                onClick={() =>
                  runSafeAction(
                    'scratchpad',
                    () => onScratchpadModeChange('code'),
                    'Unable to switch scratchpad mode right now.'
                  )
                }
                onKeyDown={(e) => handleTabKeyDown(e, 0)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  safeMode === 'code'
                    ? 'bg-violet-600/15 text-violet-800 dark:text-violet-300'
                    : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                <Code2 size={13} aria-hidden="true" />
                <span>Code Pad</span>
              </button>
              <button
                ref={(el) => {
                  tabRefs.current.notes = el;
                }}
                id={notesTabId}
                type="button"
                role="tab"
                aria-selected={safeMode === 'notes'}
                aria-controls={panelId}
                tabIndex={safeMode === 'notes' ? 0 : -1}
                onClick={() =>
                  runSafeAction(
                    'scratchpad',
                    () => onScratchpadModeChange('notes'),
                    'Unable to switch scratchpad mode right now.'
                  )
                }
                onKeyDown={(e) => handleTabKeyDown(e, 1)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  safeMode === 'notes'
                    ? 'bg-violet-600/15 text-violet-800 dark:text-violet-300'
                    : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                <StickyNote size={13} aria-hidden="true" />
                <span>Architecture Notes</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={attachScratchpad}
                onChange={(e) =>
                  runSafeAction(
                    'scratchpad',
                    () => onToggleAttachScratchpad(e.target.checked),
                    'Unable to update scratchpad attachment setting.'
                  )
                }
                className="w-3.5 h-3.5 accent-violet-600 rounded cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              />
              <span>Send with answer</span>
            </label>

            {safeText.trim() && (
              <button
                type="button"
                onClick={handleClearScratchpad}
                className="p-1.5 rounded-lg text-xs text-[#5a5170] dark:text-[#a69cbe] hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                aria-label="Clear scratchpad"
                title="Clear scratchpad"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          id={panelId}
          role="tabpanel"
          aria-labelledby={activeTabId}
          className="flex-1 flex flex-col gap-3.5 min-w-0"
        >
          {actionError?.area === 'scratchpad' && (
            <InlineErrorAlert
              message={actionError.message}
              dismissLabel="Dismiss scratchpad error"
              onDismiss={() => setActionError(null)}
            />
          )}

          {/* Quick Templates */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-[#5a5170] dark:text-[#a69cbe] font-medium">
                Insert:
              </span>
              {SCRATCHPAD_SNIPPETS[safeMode].map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  disabled={atScratchpadLimit}
                  onClick={() => handleInsertSnippet(tpl.label, tpl.content)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] hover:border-violet-500/50 hover:text-violet-700 dark:hover:text-violet-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
            <span
              id={statsId}
              className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                nearScratchpadLimit
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-[#5a5170] dark:text-[#a69cbe]'
              }`}
            >
              {scratchpadLines} ln · {safeText.length}
              {nearScratchpadLimit ? `/${MAX_LIVE_SCRATCHPAD_CHARS}` : ''} ch
            </span>
          </div>

          <textarea
            ref={textareaRef}
            id={textareaId}
            maxLength={MAX_LIVE_SCRATCHPAD_CHARS}
            aria-label={
              safeMode === 'code'
                ? 'Code scratchpad'
                : 'Architecture and interview notes scratchpad'
            }
            aria-describedby={statsId}
            value={safeText}
            onChange={(e) => onScratchpadTextChange(e.target.value)}
            onKeyDown={onScratchpadKeyDown}
            spellCheck={safeMode === 'notes'}
            placeholder={
              safeMode === 'code'
                ? '// Draft pseudocode, SQL, or solution code here...\n// Tab indents cleanly. Attached automatically when "Send with answer" is checked.'
                : 'Write system components, API contracts, latency estimates, edge cases, or STAR bullet points...\nAttached automatically when you submit your answer.'
            }
            className="flex-1 w-full min-h-[260px] bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 sm:p-4 font-mono text-xs sm:text-sm leading-relaxed text-[#140f1f] dark:text-[#f5f3ff] focus:border-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 resize-none"
          />
        </div>
      </section>

      {/* Session Controls */}
      <section
        aria-labelledby={controlsHeadingId}
        className="amoled-surface rounded-2xl p-4 sm:p-5 space-y-3 min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <h2
            id={controlsHeadingId}
            className="flex items-center gap-2 text-xs font-bold text-[#140f1f] dark:text-white shrink-0"
          >
            <SlidersHorizontal
              size={14}
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400 shrink-0"
            />
            <span>Session Controls</span>
          </h2>
          <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] break-words sm:truncate min-w-0">
            {safeArchetypeLabel}
          </span>
        </div>

        {actionError?.area === 'controls' && (
          <InlineErrorAlert
            message={actionError.message}
            dismissLabel="Dismiss session control error"
            onDismiss={() => setActionError(null)}
          />
        )}

        <div
          role="group"
          aria-label="Session controls"
          className="flex flex-wrap items-center gap-2"
        >
          <ToggleButton
            pressed={voiceEnabled}
            active={voiceEnabled}
            onClick={() =>
              runSafeAction(
                'controls',
                onToggleVoiceEnabled,
                'Unable to toggle AI voice right now.'
              )
            }
            icon={
              voiceEnabled ? (
                <Volume2 size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <VolumeX size={14} aria-hidden="true" className="shrink-0" />
              )
            }
            label={voiceEnabled ? 'AI Voice: On' : 'AI Voice: Muted'}
          />

          <ToggleButton
            active={safeVoiceGender === 'male'}
            ariaLabel={`Switch interviewer voice, currently ${safeVoiceGender}`}
            onClick={() =>
              runSafeAction(
                'controls',
                onToggleVoiceGender,
                'Unable to switch interviewer voice right now.'
              )
            }
            icon={<UserCheck size={14} aria-hidden="true" className="shrink-0" />}
            label={
              safeVoiceGender === 'female' ? 'Voice: Female' : 'Voice: Male'
            }
          />

          <ToggleButton
            pressed={autoSubmitEnabled}
            active={autoSubmitEnabled}
            onClick={() =>
              runSafeAction(
                'controls',
                onToggleAutoSubmit,
                'Unable to toggle auto-send right now.'
              )
            }
            icon={<RefreshCcw size={14} aria-hidden="true" className="shrink-0" />}
            label={
              autoSubmitEnabled
                ? `Auto-Send: ${patienceSeconds}s`
                : 'Auto-Send: Off'
            }
          />

          <ToggleButton
            pressed={cameraEnabled}
            active={cameraEnabled}
            onClick={() =>
              runSafeAction(
                'controls',
                onToggleCamera,
                'Unable to toggle camera mode right now.'
              )
            }
            icon={
              cameraEnabled ? (
                <Video size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <VideoOff size={14} aria-hidden="true" className="shrink-0" />
              )
            }
            label={cameraEnabled ? 'Camera: On' : 'Audio Only'}
          />

          <ToggleButton
            pressed={showTranscript}
            active={showTranscript}
            onClick={() =>
              runSafeAction(
                'controls',
                onToggleTranscript,
                'Unable to toggle transcript visibility right now.'
              )
            }
            icon={
              <MessageSquare size={14} aria-hidden="true" className="shrink-0" />
            }
            label="Transcript"
          />

          <ToggleButton
            pressed={strictMode}
            active={strictMode}
            onClick={() =>
              runSafeAction(
                'controls',
                onToggleStrictMode,
                'Unable to toggle follow-up rigor right now.'
              )
            }
            icon={<ShieldAlert size={14} aria-hidden="true" className="shrink-0" />}
            label={strictMode ? 'Strict Follow-Ups: On' : 'Standard Rigor'}
          />

          {hasResume && (
            <ToggleButton
              pressed={showResumeDrawer}
              active={showResumeDrawer}
              onClick={() =>
                runSafeAction(
                  'controls',
                  onToggleResumeDrawer,
                  'Unable to toggle resume context drawer right now.'
                )
              }
              icon={<FileText size={14} aria-hidden="true" className="shrink-0" />}
              label="Resume Context"
            />
          )}
        </div>
      </section>
    </div>
  );
}

function InlineErrorAlert({
  message,
  dismissLabel,
  onDismiss,
}: {
  message: string;
  dismissLabel: string;
  onDismiss: () => void;
}) {
  return (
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
        <span className="min-w-0 break-words">{message}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={dismissLabel}
        className="p-0.5 rounded-md hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function ToggleButton({
  active,
  pressed,
  ariaLabel,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  pressed?: boolean;
  ariaLabel?: string;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all flex items-center gap-1.5 max-w-full whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
        active
          ? 'bg-violet-600/15 border-violet-500/50 text-violet-800 dark:text-violet-300'
          : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
      }`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}
