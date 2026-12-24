import { ScheduledSession } from '../types';

export const MAX_SCHEDULED_SESSIONS = 60;
const DEFAULT_DURATION_MINUTES = 45;

function cleanSingleLineText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function isValidCalendarDateParts(
  year: number,
  month: number,
  day: number
): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

export function isValidScheduleDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const datePrefix = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
  if (datePrefix) {
    const year = Number(datePrefix[1]);
    const month = Number(datePrefix[2]);
    const day = Number(datePrefix[3]);
    if (!isValidCalendarDateParts(year, month, day)) {
      return false;
    }
  }
  return !Number.isNaN(Date.parse(trimmed));
}

export function buildLocalScheduleTimestamp(
  dateKey: string,
  timeHHMM: string
): string | null {
  const cleanDate = dateKey.trim();
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanDate);
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (!isValidCalendarDateParts(year, month, day)) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(timeHHMM.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  const candidate = `${cleanDate}T${match[1]}:${match[2]}:00`;
  return isValidScheduleDateString(candidate) ? candidate : null;
}

export function normalizeScheduledSession(
  raw: unknown
): ScheduledSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const id = cleanSingleLineText(rec.id, 120);
  const dateRaw = typeof rec.date === 'string' ? rec.date.trim() : '';
  const company = cleanSingleLineText(rec.company, 100);
  const role = cleanSingleLineText(rec.role, 100);
  const type = cleanSingleLineText(rec.type, 60) || 'Technical';

  if (!id || !company || !role || !isValidScheduleDateString(dateRaw)) {
    return null;
  }

  return {
    id,
    date: dateRaw,
    company,
    role,
    type,
  };
}

export function normalizeScheduledSessions(raw: unknown): ScheduledSession[] {
  if (!Array.isArray(raw)) return [];
  const deduped = new Map<string, ScheduledSession>();
  for (const item of raw) {
    const normalized = normalizeScheduledSession(item);
    if (!normalized) continue;
    deduped.set(normalized.id, normalized);
  }
  return Array.from(deduped.values())
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    .slice(0, MAX_SCHEDULED_SESSIONS);
}

export function addScheduledSession(
  existing: ScheduledSession[] | undefined,
  candidate: ScheduledSession
): ScheduledSession[] {
  const base = normalizeScheduledSessions(existing);
  const cleanCandidate = normalizeScheduledSession(candidate);
  if (!cleanCandidate) return base;
  return normalizeScheduledSessions([...base, cleanCandidate]);
}

export function removeScheduledSession(
  existing: ScheduledSession[] | undefined,
  id: string
): ScheduledSession[] {
  const target = id.trim();
  return normalizeScheduledSessions(existing).filter((s) => s.id !== target);
}

export function formatScheduledTimeLabel(dateStr: string): string {
  if (!isValidScheduleDateString(dateStr)) return 'Scheduled';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    return 'All day';
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return 'Scheduled';
  return parsed.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeIcsText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

export function buildScheduledSessionIcs(
  session: ScheduledSession,
  durationMinutes = DEFAULT_DURATION_MINUTES
): string {
  const safeDuration =
    Number.isFinite(durationMinutes) && durationMinutes >= 15
      ? Math.min(180, Math.round(durationMinutes))
      : DEFAULT_DURATION_MINUTES;

  const normalized = normalizeScheduledSession(session) || {
    id: cleanSingleLineText(session.id, 120) || 'sched-session',
    date: new Date().toISOString(),
    company: cleanSingleLineText(session.company, 100) || 'Interview',
    role: cleanSingleLineText(session.role, 100) || 'Candidate',
    type: cleanSingleLineText(session.type, 60) || 'Technical',
  };

  const parsedStart = new Date(normalized.date);
  const start = Number.isNaN(parsedStart.getTime()) ? new Date() : parsedStart;
  const end = new Date(start.getTime() + safeDuration * 60_000);
  const stamp = formatIcsUtcTimestamp(new Date());

  const uidSafe = normalized.id.replace(/[^a-zA-Z0-9._-]/g, '-');
  const summary = escapeIcsText(
    `${normalized.company} ${normalized.type} Mock Interview (${normalized.role})`
  );
  const description = escapeIcsText(
    `Practice session scheduled in InterviewCoach for ${normalized.company} — ${normalized.role} (${normalized.type} round).`
  );

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//InterviewCoach//Practice Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uidSafe}@interviewcoach.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${formatIcsUtcTimestamp(start)}`,
    `DTEND:${formatIcsUtcTimestamp(end)}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
