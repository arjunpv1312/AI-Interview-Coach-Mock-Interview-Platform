import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampLiveScratchpad,
  extractSpeechRecognitionDelta,
  hasLiveSubmittableAnswer,
  MAX_LIVE_ANSWER_CHARS,
  MAX_LIVE_SCRATCHPAD_CHARS,
  mergeTranscriptSegment,
  shouldScheduleAutoSubmit,
} from '../src/lib/liveTranscript';

test('extractSpeechRecognitionDelta handles missing alternatives and separates final/interim chunks', () => {
  const results = [
    { isFinal: true, 0: { transcript: 'ignored old final' } },
    { isFinal: true, 0: { transcript: '  First   we partition ' } },
    { isFinal: false, 0: null },
    { isFinal: false, 0: { transcript: '  by tenant id ' } },
  ];

  const delta = extractSpeechRecognitionDelta(results, 1);
  assert.deepEqual(delta, {
    finalDelta: 'First we partition',
    interimDelta: 'by tenant id',
  });
});

test('mergeTranscriptSegment preserves word boundaries when combining manual typing and dictation', () => {
  // User typed without trailing space, then spoke an interim clause
  const step1 = mergeTranscriptSegment("Let's shard by", '', 'user id');
  assert.equal(step1.persisted, "Let's shard by");
  assert.equal(step1.displayText, "Let's shard by user id");

  // Browser finalizes spoken phrase and starts a new interim tail
  const step2 = mergeTranscriptSegment(
    step1.persisted,
    'user id and shard key.',
    'Then replicate'
  );
  assert.equal(step2.persisted, "Let's shard by user id and shard key. ");
  assert.equal(
    step2.displayText,
    "Let's shard by user id and shard key. Then replicate"
  );

  // Oversized text is safely capped at MAX_LIVE_ANSWER_CHARS
  const longBase = 'x'.repeat(MAX_LIVE_ANSWER_CHARS - 3);
  const capped = mergeTranscriptSegment(longBase, 'extra tokens', '');
  assert.ok(capped.persisted.length <= MAX_LIVE_ANSWER_CHARS);
});

test('shouldScheduleAutoSubmit and hasLiveSubmittableAnswer gate silence submission safely', () => {
  assert.equal(
    shouldScheduleAutoSubmit({
      autoSubmitEnabled: true,
      isMicOn: true,
      isThinking: false,
      isSpeaking: false,
      isSubmitting: false,
      hasTerminated: false,
      historyLength: 1,
      answerText: 'I would use consistent hashing.',
    }),
    true
  );

  // Short hesitation or muted/thinking/terminated states do not schedule auto-submit
  assert.equal(
    shouldScheduleAutoSubmit({
      autoSubmitEnabled: true,
      isMicOn: true,
      isThinking: false,
      isSpeaking: false,
      historyLength: 1,
      answerText: 'Yes.',
    }),
    false
  );
  assert.equal(
    shouldScheduleAutoSubmit({
      autoSubmitEnabled: true,
      isMicOn: true,
      isThinking: false,
      isSpeaking: false,
      hasTerminated: true,
      historyLength: 1,
      answerText: 'Completed full explanation.',
    }),
    false
  );

  assert.equal(hasLiveSubmittableAnswer('', 'function lru() {}', true), true);
  assert.equal(hasLiveSubmittableAnswer('', 'function lru() {}', false), false);
  assert.equal(
    clampLiveScratchpad('a'.repeat(MAX_LIVE_SCRATCHPAD_CHARS + 50)).length,
    MAX_LIVE_SCRATCHPAD_CHARS
  );
});
