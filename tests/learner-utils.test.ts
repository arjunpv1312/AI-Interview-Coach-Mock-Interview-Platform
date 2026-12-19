import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LEARNER_TOPIC_LENGTH,
  buildLearnerPracticeFocusTopics,
  buildLearnerQuickTopics,
  normalizeLearnerTopic,
  resolveSafeLearnerResourceUrl,
} from '../src/lib/learnerUtils';
import { MAX_FOCUS_TOPICS_LENGTH } from '../src/lib/setupConfig';

test('normalizeLearnerTopic and buildLearnerQuickTopics collapse whitespace, cap length, and dedupe case-insensitively', () => {
  assert.equal(normalizeLearnerTopic('   Distributed   Caching\n'), 'Distributed Caching');
  assert.equal(normalizeLearnerTopic('   '), '');
  assert.equal(
    normalizeLearnerTopic('x'.repeat(150)).length,
    MAX_LEARNER_TOPIC_LENGTH
  );

  const topics = buildLearnerQuickTopics(
    ['system   design', 'Kubernetes', '  kubernetes  ', ''],
    ['System Design', 'Distributed Caching', 'React Concurrency', 'SQL Indexing'],
    5
  );
  assert.deepEqual(topics, [
    'system design',
    'Kubernetes',
    'Distributed Caching',
    'React Concurrency',
    'SQL Indexing',
  ]);
});

test('resolveSafeLearnerResourceUrl accepts clean HTTPS URLs and falls back on unsafe or malformed URLs', () => {
  assert.equal(
    resolveSafeLearnerResourceUrl(
      'https://martinfowler.com/articles/patterns-of-distributed-systems/',
      'Patterns',
      'Distributed Systems'
    ),
    'https://martinfowler.com/articles/patterns-of-distributed-systems/'
  );

  const unsafeInputs = [
    'javascript:alert(1)',
    'http://insecure.example.com/docs',
    'https://user:pass@example.com/secret',
    'https://localhost/internal',
    '',
    undefined,
  ];
  for (const input of unsafeInputs) {
    const resolved = resolveSafeLearnerResourceUrl(input, 'Raft Paper', 'Consensus');
    assert.ok(resolved.startsWith('https://www.google.com/search?q='));
    assert.ok(resolved.includes('Raft%20Paper'));
    assert.ok(resolved.includes('Consensus'));
  }
});

test('buildLearnerPracticeFocusTopics bounds prompt length cleanly inside setup focusTopics limit', () => {
  assert.equal(
    buildLearnerPracticeFocusTopics('Kafka', 'How do consumer groups rebalance?'),
    'Kafka: How do consumer groups rebalance?'
  );

  const longResult = buildLearnerPracticeFocusTopics(
    'Distributed Systems',
    'Explain consensus invariants under network partitions and clock skew '.repeat(8)
  );
  assert.equal(longResult.length, MAX_FOCUS_TOPICS_LENGTH);
  assert.ok(longResult.endsWith('…'));
});
