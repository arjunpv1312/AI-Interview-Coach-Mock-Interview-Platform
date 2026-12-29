import React, { useEffect, useId, useRef, useState } from 'react';
import { Target, CheckCircle2, AlertCircle } from 'lucide-react';
import { User } from '../types';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import { clampDailyGoal, countSessionsOnLocalDate } from '../lib/prepAnalytics';

interface DailyGoalTrackerProps {
  user: User;
  onUpdateGoal: (goal: number) => void;
}

export function DailyGoalTracker({
  user,
  onUpdateGoal,
}: DailyGoalTrackerProps) {
  const headingId = useId();
  const goal = clampDailyGoal(user.dailyGoal ?? 1, 1);
  const [isEditing, setIsEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState(() => String(goal));
  const [statusMessage, setStatusMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const shouldRestoreFocusRef = useRef(false);

  useEffect(() => {
    setIsEditing(false);
    setGoalDraft(String(goal));
    setSaveError('');
  }, [user.id, goal]);

  useEffect(() => {
    shouldRestoreFocusRef.current = false;
    setStatusMessage('');
    setSaveError('');
  }, [user.id]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false;
      editButtonRef.current?.focus();
    }
  }, [isEditing]);

  const handleSave = () => {
    setSaveError('');
    const trimmed = goalDraft.trim();
    if (!trimmed) {
      setGoalDraft(String(goal));
      setStatusMessage(`Daily goal unchanged at ${goal} ${goal === 1 ? 'session' : 'sessions'}.`);
      shouldRestoreFocusRef.current = true;
      setIsEditing(false);
      return;
    }
    const parsed = Number(trimmed);
    const newGoal = clampDailyGoal(parsed, goal);
    if (newGoal !== goal) {
      try {
        onUpdateGoal(newGoal);
      } catch {
        const msg = 'Could not save your daily goal. Please try again.';
        setSaveError(msg);
        setStatusMessage(msg);
        return;
      }
      const unit = newGoal === 1 ? 'session' : 'sessions';
      const clampedNote =
        Number.isFinite(parsed) && parsed !== newGoal
          ? ' (adjusted to allowed range 1 to 20)'
          : '';
      setStatusMessage(`Daily goal updated to ${newGoal} ${unit}${clampedNote}.`);
    } else {
      const unit = goal === 1 ? 'session' : 'sessions';
      setStatusMessage(`Daily goal unchanged at ${goal} ${unit}.`);
    }
    setGoalDraft(String(newGoal));
    shouldRestoreFocusRef.current = true;
    setIsEditing(false);
  };

  const handleCancel = () => {
    setSaveError('');
    setGoalDraft(String(goal));
    setStatusMessage('Goal edit canceled.');
    shouldRestoreFocusRef.current = true;
    setIsEditing(false);
  };

  const rawCompleted = Array.isArray(user.pastSessions)
    ? countSessionsOnLocalDate(user.pastSessions, new Date())
    : 0;
  const completedToday =
    Number.isFinite(rawCompleted) && rawCompleted >= 0
      ? Math.floor(rawCompleted)
      : 0;
  const progress = Math.max(0, Math.min((completedToday / goal) * 100, 100));
  const isGoalReached = completedToday >= goal;
  const remaining = Math.max(0, goal - completedToday);

  return (
    <section
      aria-labelledby={headingId}
      className="amoled-surface rounded-2xl p-5 sm:p-6 flex flex-col justify-between min-w-0"
    >
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage}
      </div>

      <div className="flex flex-wrap justify-between items-start gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`shrink-0 p-2.5 rounded-xl border ${
              isGoalReached
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-400'
                : 'bg-violet-100 dark:bg-violet-600/20 border-violet-300 dark:border-violet-500/35 text-violet-700 dark:text-violet-400'
            }`}
          >
            {isGoalReached ? (
              <CheckCircle2 size={18} aria-hidden="true" />
            ) : (
              <Target size={18} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h3
              id={headingId}
              className="text-sm font-bold text-[#140f1f] dark:text-white break-words"
            >
              Daily Practice Goal
            </h3>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] break-words">
              Mock interviews completed today
            </p>
          </div>
        </div>

        {isEditing ? (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              maxLength={2}
              aria-label="Daily practice session goal (1 to 20)"
              value={goalDraft}
              onChange={(e) =>
                setGoalDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))
              }
              onKeyDown={(e) => {
                if (
                  e.nativeEvent.repeat ||
                  isComposingShortcutEvent(e.nativeEvent) ||
                  hasSystemModifierKey(e.nativeEvent)
                ) {
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCancel();
                }
              }}
              className="w-14 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-lg text-[#140f1f] dark:text-white text-center text-xs font-mono tabular-nums py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:border-violet-500"
            />
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1.5 amoled-btn-primary text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              Save
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="px-2.5 py-1.5 rounded-lg border border-[#e4ddf5] dark:border-[#26193f] text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            ref={editButtonRef}
            type="button"
            onClick={() => {
              setSaveError('');
              setGoalDraft(String(goal));
              setIsEditing(true);
            }}
            className="text-xs font-medium text-violet-700 dark:text-violet-400 hover:text-purple-600 dark:hover:text-purple-300 rounded-md px-1 py-0.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            Edit Goal
          </button>
        )}
      </div>

      {saveError && (
        <div
          role="alert"
          className="mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2"
        >
          <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
          <span className="break-words">{saveError}</span>
        </div>
      )}

      <div className="mt-5 space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
            <span
              className={`text-2xl font-bold ${
                isGoalReached
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-[#140f1f] dark:text-white'
              }`}
            >
              {completedToday}
            </span>
            <span className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
              / {goal} {goal === 1 ? 'session' : 'sessions'}
            </span>
          </div>
          <span
            className={`text-xs font-medium ${
              isGoalReached
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[#5a5170] dark:text-[#a69cbe]'
            }`}
          >
            {isGoalReached
              ? 'Target achieved'
              : `${remaining} remaining today`}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Daily practice goal progress"
          aria-valuemin={0}
          aria-valuemax={goal}
          aria-valuenow={Math.min(completedToday, goal)}
          className="w-full h-2.5 bg-[#f3effb] dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-full overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-700 motion-reduce:transition-none ${
              isGoalReached
                ? 'bg-emerald-500'
                : 'bg-gradient-to-r from-violet-600 to-purple-400'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </section>
  );
}
