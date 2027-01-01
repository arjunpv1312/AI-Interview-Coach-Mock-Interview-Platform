import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatMessage } from '../src/types';
import {
  InteractRequestPayload,
  computeOptimisticTurnCommit,
  computeTurnRollback,
  executeInteractWithRetry,
  isAbortError,
  isErrorTurnPayload,
} from '../src/hooks/useLiveTurnController';

const basePayload: InteractRequestPayload = {
  company: 'Stripe',
  role: 'Backend Engineer',
  type: 'System Design',
  difficulty: 'Medium',
  experience: 4,
  resumeProfile: null,
  startWithResume: false,
  strictMode: false,
  focusTopics: '',
  history: [],
};

test('computeOptimisticTurnCommit and computeTurnRollback preserve history, turnCount, and spoken draft atomically', () => {
  const previousHistory: ChatMessage[] = [
    { role: 'interviewer', text: 'Design a rate limiter.' },
  ];
  const candidateMsg: ChatMessage = {
    role: 'candidate',
    text: 'I would start with a sliding window log.',
  };

  const commit = computeOptimisticTurnCommit(
    previousHistory,
    1,
    candidateMsg,
    'I would start with a sliding window log.',
    false
  );

  assert.equal(commit.nextTurnCount, 2);
  assert.equal(commit.nextHistory.length, 2);

  const rolledBack = computeTurnRollback(commit.snapshot);
  assert.equal(rolledBack.turnCount, 1);
  assert.deepEqual(rolledBack.history, previousHistory);
  assert.equal(
    rolledBack.answerText,
    'I would start with a sliding window log.'
  );

  // When textOverride is used (e.g. Request Hint button), spoken draft must NOT overwrite input box
  const hintCommit = computeOptimisticTurnCommit(
    previousHistory,
    2,
    { role: 'candidate', text: 'Hint please' },
    'Hint please',
    true
  );
  assert.equal(hintCommit.nextTurnCount, 3);
  const hintRollback = computeTurnRollback(hintCommit.snapshot);
  assert.equal(hintRollback.turnCount, 2);
  assert.equal(hintRollback.answerText, undefined);
});

test('isErrorTurnPayload rejects empty, flagged, quota-exceeded, and fallback error messages', () => {
  assert.equal(isErrorTurnPayload(null), true);
  assert.equal(isErrorTurnPayload({ text: '' }), true);
  assert.equal(isErrorTurnPayload({ text: '   \n\t  ' }), true);
  assert.equal(
    isErrorTurnPayload({ text: 42 as unknown as string }),
    true
  );
  assert.equal(isErrorTurnPayload({ text: 'ok', error: true }), true);
  assert.equal(isErrorTurnPayload({ text: 'ok', quotaExceeded: true }), true);
  assert.equal(
    isErrorTurnPayload({ text: 'Server under high load right now.' }),
    true
  );
  assert.equal(
    isErrorTurnPayload({
      text: 'Walk me through your storage sharding strategy.',
      phase: 'Warm-Up',
      difficultyTier: 6,
    }),
    false
  );
});

test('executeInteractWithRetry recovers on transient failure and triggers quota cooldown on 429', async () => {
  let attemptCount = 0;
  const okResult = await executeInteractWithRetry({
    payload: basePayload,
    backoffMs: 5,
    fetchFn: async () => {
      attemptCount++;
      if (attemptCount === 1) {
        throw new Error('ECONNRESET');
      }
      return new Response(
        JSON.stringify({
          text: 'How would you handle hot keys?',
          difficultyTier: 6,
          phase: 'Warm-Up',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(attemptCount, 2);
  assert.equal(okResult.error, undefined);
  assert.equal(okResult.text, 'How would you handle hot keys?');

  let quotaCalled = false;
  let quotaAttempts = 0;
  const quotaResult = await executeInteractWithRetry({
    payload: basePayload,
    backoffMs: 5,
    onQuotaExceeded: () => {
      quotaCalled = true;
    },
    fetchFn: async () => {
      quotaAttempts++;
      return new Response(JSON.stringify({ text: 'Rate limit hit' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(quotaCalled, true);
  assert.equal(quotaAttempts, 1);
  assert.equal(quotaResult.error, true);
  assert.equal(quotaResult.quotaExceeded, true);
});

test('executeInteractWithRetry aborts immediately during retry backoff without launching a second request', async () => {
  const controller = new AbortController();
  let calls = 0;

  const startedAt = Date.now();
  const pending = executeInteractWithRetry({
    payload: basePayload,
    signal: controller.signal,
    maxAttempts: 2,
    backoffMs: 5000,
    fetchFn: async () => {
      calls++;
      // Trigger abort right after first network failure enters retry backoff
      setTimeout(() => controller.abort(), 15);
      throw new Error('Transient socket drop');
    },
  });

  await assert.rejects(pending, (err: unknown) => isAbortError(err));
  const elapsedMs = Date.now() - startedAt;

  assert.equal(calls, 1);
  assert.ok(
    elapsedMs < 500,
    `Expected immediate abort during 5000ms backoff, took ${elapsedMs}ms`
  );
});

test('executeInteractWithRetry converts JSON null and array responses into structured error payloads', async () => {
  for (const body of ['null', '[]', '"oops"']) {
    const result = await executeInteractWithRetry({
      payload: basePayload,
      maxAttempts: 0,
      backoffMs: 1,
      fetchFn: async () =>
        new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(result.error, true);
    assert.equal(typeof result.text, 'string');
    assert.ok(result.text!.trim().length > 0);
  }
});
