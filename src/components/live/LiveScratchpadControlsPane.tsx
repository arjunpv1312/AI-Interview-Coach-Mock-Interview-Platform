import React, { useId, useRef } from 'react';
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
} from 'lucide-react';

type ScratchpadMode = 'code' | 'notes';
const SCRATCHPAD_MODE_ORDER: readonly ScratchpadMode[] = ['code', 'notes'];

const SCRATCHPAD_SNIPPETS: Record<
  'code' | 'notes',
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

  const safeText = typeof scratchpadText === 'string' ? scratchpadText : '';
  const scratchpadLines = safeText ? safeText.split('\n').length : 0;
  const atScratchpadLimit = safeText.length >= MAX_LIVE_SCRATCHPAD_CHARS;
  const nearScratchpadLimit =
    safeText.length >= MAX_LIVE_SCRATCHPAD_CHARS * 0.85;
  const patienceSeconds =
    Number.isFinite(silencePatienceMs) && silencePatienceMs > 0
      ? Math.max(1, Math.round(silencePatienceMs / 1000))
      : 4;

  const codeTabId = `${baseId}-tab-code`;
  const notesTabId = `${baseId}-tab-notes`;
  const panelId = `${baseId}-panel`;
  const statsId = `${baseId}-stats`;
  const activeTabId = scratchpadMode === 'code' ? codeTabId : notesTabId;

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
    onScratchpadModeChange(nextMode);
    tabRefs.current[nextMode]?.focus();
  };

  const handleClearScratchpad = () => {
    onScratchpadTextChange('');
    textareaRef.current?.focus();
  };

  return (
    <div className="lg:col-span-6 flex flex-col gap-5">
      {/* Code & Notes Scratchpad */}
      <div className="amoled-surface rounded-2xl p-5 flex-1 flex flex-col gap-3.5 min-h-[380px]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#e4ddf5] dark:border-[#26193f]">
          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="Scratchpad mode"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f]"
            >
              <button
                ref={(el) => {
                  tabRefs.current.code = el;
                }}
                id={codeTabId}
                type="button"
                role="tab"
                aria-selected={scratchpadMode === 'code'}
                aria-controls={panelId}
                tabIndex={scratchpadMode === 'code' ? 0 : -1}
                onClick={() => onScratchpadModeChange('code')}
                onKeyDown={(e) => handleTabKeyDown(e, 0)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  scratchpadMode === 'code'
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
                aria-selected={scratchpadMode === 'notes'}
                aria-controls={panelId}
                tabIndex={scratchpadMode === 'notes' ? 0 : -1}
                onClick={() => onScratchpadModeChange('notes')}
                onKeyDown={(e) => handleTabKeyDown(e, 1)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  scratchpadMode === 'notes'
                    ? 'bg-violet-600/15 text-violet-800 dark:text-violet-300'
                    : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                <StickyNote size={13} aria-hidden="true" />
                <span>Architecture Notes</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={attachScratchpad}
                onChange={(e) => onToggleAttachScratchpad(e.target.checked)}
                className="w-3.5 h-3.5 accent-violet-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              />
              <span>Send with answer</span>
            </label>

            {safeText.trim() && (
              <button
                type="button"
                onClick={handleClearScratchpad}
                className="p-1.5 rounded-lg text-xs text-[#5a5170] dark:text-[#a69cbe] hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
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
          className="flex-1 flex flex-col gap-3.5"
        >
          {/* Quick Templates */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[#5a5170] dark:text-[#a69cbe] font-medium">
                Insert:
              </span>
              {SCRATCHPAD_SNIPPETS[scratchpadMode].map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  disabled={atScratchpadLimit}
                  onClick={() =>
                    onScratchpadTextChange(
                      clampLiveScratchpad(
                        safeText.trim()
                          ? `${safeText.trimEnd()}\n\n${tpl.content}`
                          : tpl.content
                      )
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] hover:border-violet-500/50 hover:text-violet-700 dark:hover:text-violet-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
            <span
              id={statsId}
              className={`font-mono text-[11px] tabular-nums ${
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
            id="live-scratchpad-textarea"
            maxLength={MAX_LIVE_SCRATCHPAD_CHARS}
            aria-label={
              scratchpadMode === 'code'
                ? 'Code scratchpad'
                : 'Architecture and interview notes scratchpad'
            }
            aria-describedby={statsId}
            value={safeText}
            onChange={(e) => onScratchpadTextChange(e.target.value)}
            onKeyDown={onScratchpadKeyDown}
            spellCheck={scratchpadMode === 'notes'}
            placeholder={
              scratchpadMode === 'code'
                ? '// Draft pseudocode, SQL, or solution code here...\n// Tab indents cleanly. Attached automatically when "Send with answer" is checked.'
                : 'Write system components, API contracts, latency estimates, edge cases, or STAR bullet points...\nAttached automatically when you submit your answer.'
            }
            className="flex-1 w-full min-h-[260px] bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-4 font-mono text-xs sm:text-sm leading-relaxed text-[#140f1f] dark:text-[#f5f3ff] focus:border-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 resize-none"
          />
        </div>
      </div>

      {/* Session Controls */}
      <div className="amoled-surface rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#140f1f] dark:text-white">
            <SlidersHorizontal
              size={14}
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400"
            />
            <span>Session Controls</span>
          </div>
          <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] truncate">
            {archetypeLabel}
          </span>
        </div>

        <div
          role="group"
          aria-label="Session controls"
          className="flex flex-wrap items-center gap-2"
        >
          <ToggleButton
            pressed={voiceEnabled}
            active={voiceEnabled}
            onClick={onToggleVoiceEnabled}
            icon={
              voiceEnabled ? (
                <Volume2 size={14} aria-hidden="true" />
              ) : (
                <VolumeX size={14} aria-hidden="true" />
              )
            }
            label={voiceEnabled ? 'AI Voice: On' : 'AI Voice: Muted'}
          />

          <ToggleButton
            active={voiceGender === 'male'}
            ariaLabel={`Switch interviewer voice, currently ${voiceGender}`}
            onClick={onToggleVoiceGender}
            icon={<UserCheck size={14} aria-hidden="true" />}
            label={voiceGender === 'female' ? 'Voice: Female' : 'Voice: Male'}
          />

          <ToggleButton
            pressed={autoSubmitEnabled}
            active={autoSubmitEnabled}
            onClick={onToggleAutoSubmit}
            icon={<RefreshCcw size={14} aria-hidden="true" />}
            label={
              autoSubmitEnabled
                ? `Auto-Send: ${patienceSeconds}s`
                : 'Auto-Send: Off'
            }
          />

          <ToggleButton
            pressed={cameraEnabled}
            active={cameraEnabled}
            onClick={onToggleCamera}
            icon={
              cameraEnabled ? (
                <Video size={14} aria-hidden="true" />
              ) : (
                <VideoOff size={14} aria-hidden="true" />
              )
            }
            label={cameraEnabled ? 'Camera: On' : 'Audio Only'}
          />

          <ToggleButton
            pressed={showTranscript}
            active={showTranscript}
            onClick={onToggleTranscript}
            icon={<MessageSquare size={14} aria-hidden="true" />}
            label="Transcript"
          />

          <ToggleButton
            pressed={strictMode}
            active={strictMode}
            onClick={onToggleStrictMode}
            icon={<ShieldAlert size={14} aria-hidden="true" />}
            label={strictMode ? 'Strict Follow-Ups: On' : 'Standard Rigor'}
          />

          {hasResume && (
            <ToggleButton
              pressed={showResumeDrawer}
              active={showResumeDrawer}
              onClick={onToggleResumeDrawer}
              icon={<FileText size={14} aria-hidden="true" />}
              label="Resume Context"
            />
          )}
        </div>
      </div>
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
      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
        active
          ? 'bg-violet-600/15 border-violet-500/50 text-violet-800 dark:text-violet-300'
          : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
