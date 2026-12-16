import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickSpeechVoice,
  sanitizeSpeechText,
  splitSpeechSentences,
  type SpeechVoiceCandidate,
} from '../src/lib/speechUtils';

test('sanitizeSpeechText strips markdown syntax while keeping readable prose and snake_case identifiers', () => {
  const raw = `
## Architecture Walkthrough

- Discuss **system throughput** and *latency* budgets
> Focus on \`user_id\` sharding with [partitioning guide](https://example.com/docs).

\`\`\`ts
const user_id = shardKey(request);
\`\`\`
`;

  const cleaned = sanitizeSpeechText(raw);
  assert.equal(
    cleaned,
    'Architecture Walkthrough Discuss system throughput and latency budgets Focus on user_id sharding with partitioning guide. code snippet'
  );
  assert.ok(cleaned.includes('user_id'));
  assert.ok(!cleaned.includes('https://example.com/docs'));
  assert.ok(!cleaned.includes('**'));
  assert.ok(!cleaned.includes('`'));
});

test('splitSpeechSentences splits multi-sentence text and subdivides long compound clauses safely under Chrome TTS limits', () => {
  assert.deepEqual(splitSpeechSentences('   \n\t  '), []);
  assert.deepEqual(splitSpeechSentences('```js\nconst a = 1;\n```', 240), [
    'code snippet',
  ]);

  const longClause =
    'Walk me through how your distributed cache invalidation layer handles hot-key contention, network partitions across availability zones, stale read mitigation during failover, and backpressure propagation to upstream API gateways.';
  const chunks = splitSpeechSentences(longClause, 120);

  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length > 0 && chunk.length <= 120);
  }
  assert.ok(chunks[chunks.length - 1].endsWith('gateways.'));

  const multi = splitSpeechSentences(
    '**Nice summary.** Next, explain how `retry_budget` prevents cascading retries!'
  );
  assert.deepEqual(multi, [
    'Nice summary.',
    'Next, explain how retry_budget prevents cascading retries!',
  ]);
});

test('pickSpeechVoice honors male/female English voice preferences and falls back gracefully', () => {
  const voices: SpeechVoiceCandidate[] = [
    { name: 'French Default', lang: 'fr-FR' },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
    { name: 'Google UK English Male', lang: 'en-GB' },
    { name: 'Alex Standard', lang: 'en-US' },
  ];

  assert.equal(pickSpeechVoice(voices, 'male')?.name, 'Google UK English Male');
  assert.equal(
    pickSpeechVoice(voices, 'female')?.name,
    'Microsoft Zira - English (United States)'
  );

  const nonKeywordVoices: SpeechVoiceCandidate[] = [
    { name: 'Deutsch', lang: 'de-DE' },
    { name: 'Generic British', lang: 'en-GB' },
    { name: 'Generic US', lang: 'en-US' },
  ];
  assert.equal(pickSpeechVoice(nonKeywordVoices, 'male')?.name, 'Generic US');
  assert.equal(
    pickSpeechVoice([{ name: 'Deutsch', lang: 'de-DE' }], 'female')?.name,
    'Deutsch'
  );
  assert.equal(pickSpeechVoice([], 'male'), null);
});
