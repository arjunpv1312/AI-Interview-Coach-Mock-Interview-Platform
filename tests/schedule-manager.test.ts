import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SCHEDULED_SESSIONS,
  addScheduledSession,
  buildLocalScheduleTimestamp,
  buildScheduledSessionIcs,
  formatScheduledTimeLabel,
  normalizeScheduledSessions,
  removeScheduledSession,
} from '../src/lib/scheduleManager';

test('normalizeScheduledSessions rejects corrupt items, deduplicates by id, sorts chronologically, and caps count', () => {
  const dirty: unknown[] = [
    null,
    'not-an-object',
    { id: '', date: '2026-12-20T12:00:00', company: 'Google', role: 'SWE', type: 'Technical' },
    { id: 'bad-date', date: 'not-a-date', company: 'Meta', role: 'SWE', type: 'Technical' },
    {
      id: 'later',
      date: '2026-12-21T18:30:00',
      company: 'Stripe\r\nEvil',
      role: 'Staff SWE',
      type: 'System Design',
    },
    {
      id: 'earlier',
      date: '2026-12-21T09:00:00',
      company: 'Anthropic',
      role: 'Research Engineer',
      type: 'Technical',
    },
    {
      id: 'earlier',
      date: '2026-12-21T08:15:00',
      company: 'Anthropic',
      role: 'Research Engineer',
      type: 'Technical',
    },
  ];

  const normalized = normalizeScheduledSessions(dirty);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].id, 'earlier');
  assert.equal(normalized[0].date, '2026-12-21T08:15:00');
  assert.equal(normalized[1].id, 'later');
  assert.equal(normalized[1].company, 'Stripe Evil');

  const overflow = Array.from({ length: MAX_SCHEDULED_SESSIONS + 10 }, (_, idx) => ({
    id: `s-${idx}`,
    date: `2026-12-${String((idx % 28) + 1).padStart(2, '0')}T10:00:00`,
    company: 'Google',
    role: 'SWE',
    type: 'Technical',
  }));
  assert.equal(normalizeScheduledSessions(overflow).length, MAX_SCHEDULED_SESSIONS);
});

test('schedule builders, mutations, and time labels handle valid and invalid inputs safely', () => {
  assert.equal(buildLocalScheduleTimestamp('2026-12-22', '09:45'), '2026-12-22T09:45:00');
  assert.equal(buildLocalScheduleTimestamp('2024-02-29', '08:00'), '2024-02-29T08:00:00');
  assert.equal(buildLocalScheduleTimestamp('2026-02-29', '08:00'), null);
  assert.equal(buildLocalScheduleTimestamp('2026-02-31', '09:45'), null);
  assert.equal(buildLocalScheduleTimestamp('2026-04-31', '09:45'), null);
  assert.equal(buildLocalScheduleTimestamp('bad', '09:45'), null);
  assert.equal(buildLocalScheduleTimestamp('2026-12-22', '25:99'), null);

  assert.equal(
    normalizeScheduledSessions([
      {
        id: 'rollover',
        date: '2026-02-31T10:00:00',
        company: 'Google',
        role: 'SWE',
        type: 'Technical',
      },
    ]).length,
    0
  );

  assert.equal(formatScheduledTimeLabel('2026-12-22'), 'All day');
  assert.equal(formatScheduledTimeLabel('invalid-date'), 'Scheduled');
  assert.notEqual(formatScheduledTimeLabel('2026-12-22T14:30:00'), 'Invalid Date');

  const afterLate = addScheduledSession([], {
    id: 'late',
    date: '2026-12-22T18:00:00',
    company: 'Google',
    role: 'SWE',
    type: 'Technical',
  });
  const afterEarly = addScheduledSession(afterLate, {
    id: 'early',
    date: '2026-12-22T08:00:00',
    company: 'Stripe',
    role: 'Staff SWE',
    type: 'System Design',
  });
  assert.deepEqual(
    afterEarly.map((s) => s.id),
    ['early', 'late']
  );

  const afterRemove = removeScheduledSession(afterEarly, 'early');
  assert.deepEqual(
    afterRemove.map((s) => s.id),
    ['late']
  );
});

test('buildScheduledSessionIcs produces escaped RFC-5545 calendar content with safe UTC bounds', () => {
  const ics = buildScheduledSessionIcs(
    {
      id: 'sched 1/test',
      date: '2026-12-22T14:00:00Z',
      company: 'Acme; Corp, LLC\r\nFAKE:HEADER',
      role: 'Staff\\Principal',
      type: 'System Design',
    },
    60
  );

  assert.ok(ics.includes('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('BEGIN:VEVENT\r\n'));
  assert.ok(ics.includes('UID:sched-1-test@interviewcoach.local\r\n'));
  assert.ok(ics.includes('DTSTART:20261222T140000Z\r\n'));
  assert.ok(ics.includes('DTEND:20261222T150000Z\r\n'));
  assert.ok(ics.includes('SUMMARY:Acme\\; Corp\\, LLC FAKE:HEADER System Design Mock Interview (Staff\\\\Principal)\r\n'));
  assert.equal(ics.includes('\r\nFAKE:HEADER'), false);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});
