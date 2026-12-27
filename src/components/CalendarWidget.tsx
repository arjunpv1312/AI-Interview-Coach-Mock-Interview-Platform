import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  Building,
  Target,
  CheckCircle2,
  Plus,
  Trash2,
  PlayCircle,
  X,
  Download,
} from 'lucide-react';
import { User, ScheduledSession, ViewState } from '../types';
import { COMPANIES, ROLES } from '../data';
import { generateSecureId } from '../lib/CryptoVault';
import { clampScore, toLocalDateKey } from '../lib/prepAnalytics';
import { sanitizeDownloadFilename } from '../lib/shareCodec';
import {
  MAX_SCHEDULED_SESSIONS,
  addScheduledSession,
  buildLocalScheduleTimestamp,
  buildScheduledSessionIcs,
  formatScheduledTimeLabel,
  normalizeScheduledSessions,
  removeScheduledSession,
} from '../lib/scheduleManager';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';

interface CalendarWidgetProps {
  user: User;
  onNavigate: (view: ViewState) => void;
  onUpdateUser?: (props: Partial<User>) => void;
  onLaunchSession?: (prefill: {
    company: string;
    role: string;
    type: string;
  }) => void;
}

export function CalendarWidget({
  user,
  onNavigate,
  onUpdateUser,
  onLaunchSession,
}: CalendarWidgetProps) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [newCompany, setNewCompany] = useState('Google');
  const [newRole, setNewRole] = useState('Software Engineer');
  const [newType, setNewType] = useState('Technical');
  const [newTime, setNewTime] = useState('18:00');
  const [formError, setFormError] = useState('');
  const revokeTimersRef = useRef<number[]>([]);
  const scheduleToggleRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreToggleFocusRef = useRef(false);

  useEffect(() => {
    return () => {
      for (const timerId of revokeTimersRef.current) {
        window.clearTimeout(timerId);
      }
      revokeTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    shouldRestoreToggleFocusRef.current = false;
    setShowScheduleForm(false);
    setNewCompany('Google');
    setNewRole('Software Engineer');
    setNewType('Technical');
    setNewTime('18:00');
    setFormError('');
  }, [user.id]);

  useEffect(() => {
    if (!showScheduleForm && shouldRestoreToggleFocusRef.current) {
      shouldRestoreToggleFocusRef.current = false;
      scheduleToggleRef.current?.focus();
    }
  }, [showScheduleForm]);

  useEffect(() => {
    if (!showScheduleForm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.repeat ||
        isComposingShortcutEvent(e) ||
        hasSystemModifierKey(e)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      shouldRestoreToggleFocusRef.current = true;
      setShowScheduleForm(false);
      setFormError('');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showScheduleForm]);

  const daysInMonth = (year: number, month: number) =>
    new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = (year: number, month: number) =>
    new Date(year, month, 1).getDay();

  const prevMonth = () => {
    setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const nextMonth = () => {
    setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const scheduledSessions = useMemo(
    () => normalizeScheduledSessions(user.scheduledSessions),
    [user.scheduledSessions]
  );
  const pastSessionsList = useMemo(
    () => (Array.isArray(user.pastSessions) ? user.pastSessions : []),
    [user.pastSessions]
  );
  const selectedDateStr = toLocalDateKey(selectedDate) || '';
  const isAtScheduleCap = scheduledSessions.length >= MAX_SCHEDULED_SESSIONS;

  const handleAddSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateUser || isAtScheduleCap) return;
    const isoDate = buildLocalScheduleTimestamp(selectedDateStr, newTime);
    if (!isoDate) {
      setFormError('Please select a valid date and time (HH:MM) before saving.');
      return;
    }
    setFormError('');
    const newSession: ScheduledSession = {
      id: generateSecureId('sched'),
      date: isoDate,
      company: newCompany,
      role: newRole,
      type: newType,
    };
    const updated = addScheduledSession(scheduledSessions, newSession);
    onUpdateUser({ scheduledSessions: updated });
    shouldRestoreToggleFocusRef.current = true;
    setShowScheduleForm(false);
  };

  const handleDeleteScheduled = (id: string) => {
    if (!onUpdateUser) return;
    const updated = removeScheduledSession(scheduledSessions, id);
    onUpdateUser({ scheduledSessions: updated });
  };

  const handleDownloadIcs = (session: ScheduledSession) => {
    try {
      const icsContent = buildScheduledSessionIcs(session);
      const blob = new Blob([icsContent], {
        type: 'text/calendar;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const datePart = sanitizeDownloadFilename(
        toLocalDateKey(session.date) || 'session',
        'session'
      );
      const companyPart = sanitizeDownloadFilename(session.company, 'Interview');
      link.download = `InterviewCoach_${companyPart}_${datePart}.ics`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      const timerId = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        revokeTimersRef.current = revokeTimersRef.current.filter(
          (id) => id !== timerId
        );
      }, 1000);
      revokeTimersRef.current.push(timerId);
    } catch {
      setFormError('Could not download the calendar invite. Please try again.');
    }
  };

  const renderCalendar = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const days = daysInMonth(year, month);
    const firstDay = firstDayOfMonth(year, month);
    const todayKey = toLocalDateKey(new Date());

    const blankCount = firstDay === 0 ? 6 : firstDay - 1;
    const blanks = Array.from({ length: blankCount }, (_, i) => (
      <div key={`blank-${i}`} className="h-9" />
    ));

    const daysArray = Array.from({ length: days }, (_, i) => {
      const day = i + 1;
      const dateObj = new Date(year, month, day);
      const dateStr = toLocalDateKey(dateObj) || '';

      const hasPast = pastSessionsList.some(
        (s) => toLocalDateKey(s.date) === dateStr
      );
      const hasUpcoming = scheduledSessions.some(
        (s) => toLocalDateKey(s.date) === dateStr
      );

      const isSelected = selectedDateStr === dateStr;
      const isToday = todayKey === dateStr;
      const labelParts = [`Select ${dateObj.toDateString()}`];
      if (isToday) labelParts.push('today');
      if (hasPast) labelParts.push('has completed sessions');
      if (hasUpcoming) labelParts.push('has scheduled sessions');

      return (
        <button
          type="button"
          key={day}
          aria-label={labelParts.join(', ')}
          aria-pressed={isSelected}
          aria-current={isToday ? 'date' : undefined}
          onClick={() => {
            setSelectedDate(dateObj);
            setShowScheduleForm(false);
            setFormError('');
          }}
          className={`h-9 w-9 flex items-center justify-center rounded-xl text-xs font-mono tabular-nums transition-all relative mx-auto cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
            isSelected
              ? 'bg-violet-600 text-white font-bold'
              : 'hover:bg-[#f3effb] dark:hover:bg-[#120b1f] text-[#362f47] dark:text-[#d8d0ea]'
          } ${isToday && !isSelected ? 'border border-violet-500/60' : ''}`}
        >
          <span>{day}</span>
          {(hasPast || hasUpcoming) && (
            <span aria-hidden="true" className="absolute bottom-1 flex gap-1">
              {hasPast && (
                <span className="w-1 h-1 rounded-full bg-emerald-500" />
              )}
              {hasUpcoming && (
                <span className="w-1 h-1 rounded-full bg-violet-400" />
              )}
            </span>
          )}
        </button>
      );
    });

    const totalSlots = [...blanks, ...daysArray];
    const rows: React.ReactNode[][] = [];
    for (let i = 0; i < totalSlots.length; i += 7) {
      rows.push(totalSlots.slice(i, i + 7));
    }

    return rows.map((row, i) => (
      <div key={`row-${i}`} className="grid grid-cols-7 gap-1">
        {row}
      </div>
    ));
  };

  const selectedPast = pastSessionsList.filter(
    (s) => toLocalDateKey(s.date) === selectedDateStr
  );
  const selectedUpcoming = scheduledSessions.filter(
    (s) => toLocalDateKey(s.date) === selectedDateStr
  );
  const hasEvents = selectedPast.length > 0 || selectedUpcoming.length > 0;

  return (
    <div className="amoled-surface rounded-2xl overflow-hidden flex flex-col md:flex-row min-h-[400px]">
      {/* Left Calendar Grid */}
      <div className="w-full md:w-[340px] border-b md:border-b-0 md:border-r border-[#e4ddf5] dark:border-[#26193f] p-6 flex flex-col bg-[#faf8ff] dark:bg-black/50">
        <div className="flex w-full items-center justify-between mb-5">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="p-1.5 hover:bg-[#f3effb] dark:hover:bg-[#120b1f] rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 transition-colors cursor-pointer"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <div
            id="calendar-month-label"
            aria-live="polite"
            className="text-sm font-bold text-[#140f1f] dark:text-white"
          >
            {currentDate.toLocaleString('default', { month: 'long' })}{' '}
            {currentDate.getFullYear()}
          </div>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="p-1.5 hover:bg-[#f3effb] dark:hover:bg-[#120b1f] rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 transition-colors cursor-pointer"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>

        <div
          aria-hidden="true"
          className="grid grid-cols-7 gap-1 w-full text-center text-[11px] font-semibold text-[#5a5170] dark:text-[#a69cbe] mb-2"
        >
          <div>Mo</div>
          <div>Tu</div>
          <div>We</div>
          <div>Th</div>
          <div>Fr</div>
          <div>Sa</div>
          <div>Su</div>
        </div>

        <div
          role="group"
          aria-labelledby="calendar-month-label"
          className="w-full flex-1 space-y-1"
        >
          {renderCalendar()}
        </div>

        <div className="flex items-center justify-between pt-4 mt-4 border-t border-[#e4ddf5] dark:border-[#26193f] text-xs text-[#5a5170] dark:text-[#a69cbe]">
          <span>Emerald mark: Completed</span>
          <span>Violet mark: Scheduled</span>
        </div>
      </div>

      {/* Right Event & Scheduler Panel */}
      <div className="flex-1 p-6 overflow-y-auto flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-[#e4ddf5] dark:border-[#26193f]">
          <div className="flex items-center gap-2.5 text-[#140f1f] dark:text-white">
            <CalendarIcon
              size={18}
              aria-hidden="true"
              className="text-violet-700 dark:text-violet-400"
            />
            <h3 className="text-base font-bold">
              {selectedDate.toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            </h3>
          </div>
          <button
            ref={scheduleToggleRef}
            type="button"
            disabled={!onUpdateUser}
            aria-expanded={showScheduleForm}
            aria-controls="calendar-schedule-form"
            onClick={() => {
              setShowScheduleForm((prev) => !prev);
              setFormError('');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-violet-400/50 text-xs font-semibold text-violet-700 dark:text-violet-300 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {showScheduleForm ? (
              <X size={14} aria-hidden="true" />
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
            <span>{showScheduleForm ? 'Cancel' : 'Schedule Session'}</span>
          </button>
        </div>

        {showScheduleForm && (
          <form
            id="calendar-schedule-form"
            onSubmit={handleAddSchedule}
            className="mb-5 p-4 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-3"
          >
            <div className="text-xs font-bold text-[#140f1f] dark:text-white">
              Add Practice Session to Encrypted Vault ({selectedDateStr})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                aria-label="Scheduled company"
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
                className="bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-lg px-3 py-2 text-xs text-[#140f1f] dark:text-white outline-none focus:border-violet-500"
              >
                {COMPANIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                aria-label="Scheduled role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                className="bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-lg px-3 py-2 text-xs text-[#140f1f] dark:text-white outline-none focus:border-violet-500"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                aria-label="Scheduled round type"
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className="bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-lg px-3 py-2 text-xs text-[#140f1f] dark:text-white outline-none focus:border-violet-500"
              >
                <option value="Technical">Technical</option>
                <option value="System Design">System Design</option>
                <option value="Behavioural">Behavioural</option>
              </select>
              <input
                aria-label="Scheduled time"
                aria-invalid={Boolean(formError)}
                type="time"
                value={newTime}
                onChange={(e) => {
                  setNewTime(e.target.value);
                  if (formError) setFormError('');
                }}
                className="bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-lg px-3 py-2 text-xs text-[#140f1f] dark:text-white font-mono outline-none focus:border-violet-500"
              />
            </div>
            {formError && (
              <p
                role="alert"
                className="text-xs text-rose-700 dark:text-rose-400"
              >
                {formError}
              </p>
            )}
            <button
              type="submit"
              disabled={!onUpdateUser || isAtScheduleCap}
              className="amoled-btn-primary text-white text-xs font-bold px-4 py-2 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAtScheduleCap
                ? `Schedule limit reached (${MAX_SCHEDULED_SESSIONS})`
                : 'Save Scheduled Session'}
            </button>
          </form>
        )}

        {!hasEvents && !showScheduleForm ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
            <CalendarIcon
              size={36}
              aria-hidden="true"
              className="mb-3 text-violet-700 dark:text-violet-400"
            />
            <p className="text-sm font-semibold text-[#140f1f] dark:text-white">
              No sessions recorded for this date
            </p>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-1 max-w-xs">
              Schedule a practice session on this date or launch a live mock
              interview right now.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
              <button
                type="button"
                disabled={!onUpdateUser}
                onClick={() => {
                  setFormError('');
                  setShowScheduleForm(true);
                }}
                className="px-4 py-2 rounded-xl bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#140f1f] dark:text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Add to Schedule
              </button>
              <button
                type="button"
                onClick={() => onNavigate('setup')}
                className="px-4 py-2 rounded-xl amoled-btn-primary text-xs font-semibold text-white cursor-pointer"
              >
                Start Live Now
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {formError && !showScheduleForm && (
              <p
                role="alert"
                className="text-xs text-rose-700 dark:text-rose-400"
              >
                {formError}
              </p>
            )}
            {selectedUpcoming.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-purple-700 dark:text-purple-400">
                  <Clock size={14} aria-hidden="true" />
                  <span>Scheduled Practice</span>
                </div>
                {selectedUpcoming.map((session) => (
                  <div
                    key={session.id}
                    className="p-4 rounded-xl border border-violet-500/35 bg-white dark:bg-black flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        aria-hidden="true"
                        className="p-2 rounded-lg bg-violet-100 dark:bg-violet-600/20 text-violet-700 dark:text-violet-400 shrink-0"
                      >
                        <Building size={16} aria-hidden="true" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-[#140f1f] dark:text-white">
                          {session.company}
                        </div>
                        <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
                          {session.role} · {session.type} ·{' '}
                          <span className="font-mono tabular-nums text-violet-700 dark:text-violet-300">
                            {formatScheduledTimeLabel(session.date)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchSession
                            ? onLaunchSession({
                                company: session.company,
                                role: session.role,
                                type: session.type,
                              })
                            : onNavigate('setup')
                        }
                        className="px-3 py-1.5 rounded-lg amoled-btn-primary text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <PlayCircle size={13} aria-hidden="true" />
                        <span>Launch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadIcs(session)}
                        aria-label={`Export ${session.company} calendar invite`}
                        title="Download .ics calendar invite"
                        className="p-1.5 rounded-lg bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-violet-700 dark:hover:text-violet-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 transition-colors cursor-pointer"
                      >
                        <Download size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={!onUpdateUser}
                        onClick={() => handleDeleteScheduled(session.id)}
                        aria-label={`Delete scheduled ${session.company} session`}
                        className="p-1.5 rounded-lg bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-rose-700 dark:hover:text-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Remove scheduled session"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedPast.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>Completed Sessions</span>
                </div>
                {selectedPast.map((session) => (
                  <div
                    key={session.id}
                    className="p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold text-[#140f1f] dark:text-white">
                          {session.company}
                        </div>
                        <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
                          {session.role} · {session.crackProbability}
                        </div>
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <Target size={13} aria-hidden="true" />
                        <span>
                          {Number.isFinite(Number(session.score))
                            ? clampScore(Math.round(Number(session.score)))
                            : 0}
                          %
                        </span>
                      </div>
                    </div>
                    {session.overallSummary && (
                      <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed line-clamp-2">
                        {session.overallSummary}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
