import React, { useEffect, useRef, useState } from 'react';
import { Target, CheckCircle2 } from 'lucide-react';
import { User } from '../types';
import { isComposingShortcutEvent } from '../lib/keyboardShortcuts';
import { clampDailyGoal, countSessionsOnLocalDate } from '../lib/prepAnalytics';

interface DailyGoalTrackerProps {
  user: User;
  onUpdateGoal: (goal: number) => void;
}

export function DailyGoalTracker({
  user,
  onUpdateGoal,
}: DailyGoalTrackerProps) {
  const goal = clampDailyGoal(user.dailyGoal ?? 1, 1);
  const [isEditing, setIsEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState(() => String(goal));
  const inputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const shouldRestoreFocusRef = useRef(false);

  useEffect(() => {
    setIsEditing(false);
    setGoalDraft(String(goal));
  }, [user.id, goal]);

  useEffect(() => {
    shouldRestoreFocusRef.current = false;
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
    const newGoal = clampDailyGoal(goalDraft, goal);
    if (newGoal !== goal) {
      onUpdateGoal(newGoal);
    }
    setGoalDraft(String(newGoal));
    shouldRestoreFocusRef.current = true;
    setIsEditing(false);
  };

  const handleCancel = () => {
    setGoalDraft(String(goal));
    shouldRestoreFocusRef.current = true;
    setIsEditing(false);
  };

  const completedToday = countSessionsOnLocalDate(user.pastSessions, new Date());
  const progress = Math.min((completedToday / goal) * 100, 100);
  const isGoalReached = completedToday >= goal;

  return (
    <div className="amoled-surface rounded-2xl p-6 flex flex-col justify-between">
      <div className="flex justify-between items-start gap-4">
        <div className="flex items-center gap-3">
          <div
            className={`p-2.5 rounded-xl border ${
              isGoalReached
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-400'
                : 'bg-violet-100 dark:bg-violet-600/20 border-violet-300 dark:border-violet-500/35 text-violet-700 dark:text-violet-400'
            }`}
          >
            {isGoalReached ? <CheckCircle2 size={18} /> : <Target size={18} />}
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#140f1f] dark:text-white">
              Daily Practice Goal
            </h3>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
              Mock interviews completed today
            </p>
          </div>
        </div>

        {isEditing ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              aria-label="Daily practice session goal (1 to 20)"
              value={goalDraft}
              onChange={(e) =>
                setGoalDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))
              }
              onKeyDown={(e) => {
                if (isComposingShortcutEvent(e.nativeEvent)) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCancel();
                }
              }}
              className="w-14 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-lg text-[#140f1f] dark:text-white text-center text-xs font-mono tabular-nums py-1.5 outline-none focus:border-violet-500"
            />
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1.5 amoled-btn-primary text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="px-2.5 py-1.5 rounded-lg border border-[#e4ddf5] dark:border-[#26193f] text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            ref={editButtonRef}
            type="button"
            onClick={() => {
              setGoalDraft(String(goal));
              setIsEditing(true);
            }}
            className="text-xs font-medium text-violet-700 dark:text-violet-400 hover:text-purple-600 dark:hover:text-purple-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            Edit Goal
          </button>
        )}
      </div>

      <div className="mt-5 space-y-2.5">
        <div className="flex items-baseline justify-between">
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
              / {goal} sessions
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
              : `${goal - completedToday} remaining today`}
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
            className={`h-full rounded-full transition-all duration-700 ${
              isGoalReached
                ? 'bg-emerald-500'
                : 'bg-gradient-to-r from-violet-600 to-purple-400'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
