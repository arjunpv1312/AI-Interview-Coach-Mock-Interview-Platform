import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampUnit,
  computeRmsLevel,
  formatSignalDb,
  updateWaveformBars,
} from '../src/lib/audioWaveform';

test('audioWaveform clampUnit and computeRmsLevel handle silence, active sine energy, and malformed values', () => {
  assert.equal(clampUnit(Number.NaN), 0);
  assert.equal(clampUnit(-0.5), 0);
  assert.equal(clampUnit(2.4), 1);
  assert.equal(clampUnit(0.42), 0.42);

  assert.equal(computeRmsLevel([]), 0);
  assert.equal(computeRmsLevel([128, 128, 128, 128]), 0);

  // Full-scale square oscillation around center (0 & 255)
  const loud = computeRmsLevel([0, 255, 0, 255, 0, 255]);
  assert.equal(loud, 1);

  // Moderate speech oscillation around center
  const speech = computeRmsLevel([128, 160, 128, 96, 128, 158, 128, 98]);
  assert.ok(speech > 0.25 && speech < 0.85, `Expected moderate RMS, got ${speech}`);
});

test('audioWaveform formatSignalDb returns readable dBFS labels across quiet and active levels', () => {
  assert.equal(formatSignalDb(0), 'Quiet');
  assert.equal(formatSignalDb(0.002), 'Quiet');
  assert.equal(formatSignalDb(1), '0 dB');
  assert.equal(formatSignalDb(0.5), '-6 dB');
  assert.equal(formatSignalDb(0.01), '-40 dB');
});

test('audioWaveform updateWaveformBars creates center-weighted smoothed bars with decaying peak hold', () => {
  const freqBins = [210, 180, 140, 90, 40, 10, 0, 0];
  const step1 = updateWaveformBars(null, freqBins, 0.65, {
    barCount: 24,
    timeSec: 1.2,
  });

  assert.equal(step1.bars.length, 24);
  assert.equal(step1.peaks.length, 24);
  for (let i = 0; i < step1.bars.length; i++) {
    assert.ok(step1.bars[i] >= 0 && step1.bars[i] <= 1);
    assert.ok(step1.peaks[i] >= step1.bars[i]);
  }
  // Center bar energy should meet or exceed outer edge bar energy under balanced profile
  assert.ok(step1.bars[12] >= step1.bars[0]);

  // Dropping input cleanly triggers exponential bar decay while peaks hold slightly above bars
  const step2 = updateWaveformBars(step1, new Array(8).fill(0), 0, {
    barCount: 24,
    timeSec: 1.3,
    isPaused: true,
  });
  assert.ok(step2.bars[12] < step1.bars[12]);
  assert.ok(step2.peaks[12] > step2.bars[12]);
});
