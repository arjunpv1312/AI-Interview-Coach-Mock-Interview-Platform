import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuestionFocusTopics,
  buildQuestionLaunchPrefill,
  filterBankQuestions,
  getBookmarkedCountInBank,
  levelToExperienceYears,
  pickNextRandomQuestion,
} from '../src/lib/questionBank';
import { MAX_FOCUS_TOPICS_LENGTH } from '../src/lib/setupConfig';
import type { Question } from '../src/types';

const SAMPLE_QUESTIONS: Question[] = [
  {
    id: 'q1',
    text: 'Design a multi-region distributed rate limiter handling bursty API traffic across edge gateways.',
    company: 'Stripe',
    role: 'Backend Engineer',
    difficulty: 'Hard',
    category: 'System Design',
    level: 'Staff',
    cultureFocus: 'Operational reliability',
    tips: ['Discuss token bucket vs sliding window log', 'Address clock skew'],
  },
  {
    id: 'q2',
    text: 'Explain how you led a cross-team migration with conflicting deadlines.',
    company: 'Google',
    role: 'Software Engineer',
    difficulty: 'Medium',
    category: 'Behavioural',
    level: 'Senior',
    cultureFocus: 'Googleyness and leadership',
    tips: ['Use concrete STAR metrics'],
  },
  {
    id: 'q3',
    text: 'Implement an LRU cache with O(1) get and put operations.',
    company: 'Meta',
    role: 'Software Engineer',
    difficulty: 'Easy',
    category: 'Technical',
    level: 'Mid-Level',
    tips: ['Doubly linked list plus hash map'],
  },
];

test('filterBankQuestions and getBookmarkedCountInBank filter across facets, hints, and valid bank bookmarks', () => {
  assert.equal(
    getBookmarkedCountInBank(SAMPLE_QUESTIONS, ['q1', 'deleted-legacy-id', 'q3']),
    2
  );

  const byHint = filterBankQuestions(SAMPLE_QUESTIONS, {
    tab: 'all',
    bookmarkedIds: [],
    searchTerm: 'clock skew',
    company: '',
    role: '',
    category: '',
    difficulty: '',
    level: '',
  });
  assert.deepEqual(
    byHint.map((q) => q.id),
    ['q1']
  );

  const byCategorySearch = filterBankQuestions(SAMPLE_QUESTIONS, {
    tab: 'all',
    bookmarkedIds: [],
    searchTerm: 'behavioural',
    company: '',
    role: '',
    category: '',
    difficulty: '',
    level: '',
  });
  assert.deepEqual(
    byCategorySearch.map((q) => q.id),
    ['q2']
  );

  const savedOnly = filterBankQuestions(SAMPLE_QUESTIONS, {
    tab: 'saved',
    bookmarkedIds: ['q2', 'nonexistent'],
    searchTerm: '',
    company: '',
    role: '',
    category: '',
    difficulty: '',
    level: 'Senior',
  });
  assert.deepEqual(
    savedOnly.map((q) => q.id),
    ['q2']
  );
});

test('buildQuestionFocusTopics and buildQuestionLaunchPrefill preserve candidate outline within setup focusTopics budget', () => {
  assert.equal(levelToExperienceYears('Entry'), 0);
  assert.equal(levelToExperienceYears('Mid-Level'), 3);
  assert.equal(levelToExperienceYears('Senior'), 7);
  assert.equal(levelToExperienceYears('Staff'), 12);
  assert.equal(levelToExperienceYears('Principal'), 20);
  assert.equal(levelToExperienceYears(undefined), 3);

  const longPrompt =
    'Design a globally distributed, strongly consistent ledger service with idempotent retries, zero double-spending guarantees, multi-region failover, audit logs, backpressure handling, and sub-50ms p99 reads across three continents while supporting schema migrations.';
  const outline =
    'Use Raft per shard with idempotency keys in Postgres, outbox events to Kafka, and strict monotonic fencing tokens for failover safety.';

  const topics = buildQuestionFocusTopics(longPrompt, outline);
  assert.ok(topics.length <= MAX_FOCUS_TOPICS_LENGTH);
  assert.ok(topics.includes(' — Outline: '));
  assert.ok(topics.includes('Use Raft per shard'));

  const prefill = buildQuestionLaunchPrefill(SAMPLE_QUESTIONS[0], 'Token bucket + Redis Lua script');
  assert.equal(prefill.company, 'Stripe');
  assert.equal(prefill.experience, 12);
  assert.ok(prefill.focusTopics?.includes('Token bucket + Redis Lua script'));
});

test('pickNextRandomQuestion avoids repeating the last drilled question when alternatives exist', () => {
  assert.equal(pickNextRandomQuestion([], 'q1'), null);
  assert.equal(pickNextRandomQuestion([SAMPLE_QUESTIONS[0]], 'q1')?.id, 'q1');

  const next = pickNextRandomQuestion(SAMPLE_QUESTIONS, 'q1', () => 0);
  assert.equal(next?.id, 'q2');

  const nextAfterQ2 = pickNextRandomQuestion(SAMPLE_QUESTIONS, 'q2', () => 0.99);
  assert.equal(nextAfterQ2?.id, 'q3');
});
