export type AudioInputStatus =
  | 'listening'
  | 'muted'
  | 'paused'
  | 'connecting'
  | 'denied'
  | 'unsupported';

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Computes normalized RMS audio amplitude [0..1] from Web Audio time-domain bytes
 * (0..255 centered around 128). Includes mild perceptual gain curve so quiet speech
 * remains responsive without clipping.
 */
export function computeRmsLevel(timeDomainBytes: ArrayLike<number>): number {
  const len = timeDomainBytes?.length ?? 0;
  if (len <= 0) return 0;

  let sumSquares = 0;
  for (let i = 0; i < len; i++) {
    const sample = (Number(timeDomainBytes[i]) - 128) / 128;
    if (Number.isFinite(sample)) {
      sumSquares += sample * sample;
    }
  }
  const rms = Math.sqrt(sumSquares / len);
  // Apply gentle perceptual curve so normal speech hits ~0.35 - 0.85
  return clampUnit(Math.pow(rms * 2.4, 0.85));
}

/**
 * Formats normalized RMS [0..1] into readable dBFS string using tabular-friendly spacing.
 */
export function formatSignalDb(rmsLevel: number): string {
  const clamped = clampUnit(rmsLevel);
  if (clamped < 0.008) return 'Quiet';
  const db = Math.max(-60, Math.min(0, Math.round(20 * Math.log10(clamped))));
  return `${db} dB`;
}

export interface WaveformBarsState {
  bars: number[];
  peaks: number[];
}

/**
 * Maps frequency + time-domain energy into a center-balanced array of smoothed bar heights [0..1]
 * with smooth exponential rise/decay and slowly decaying peak-hold caps.
 */
export function updateWaveformBars(
  prevState: WaveformBarsState | null,
  frequencyBytes: ArrayLike<number>,
  rmsLevel: number,
  options: {
    barCount?: number;
    timeSec?: number;
    isPaused?: boolean;
    reducedMotion?: boolean;
  } = {}
): WaveformBarsState {
  const barCount = Math.max(8, Math.min(64, Math.floor(options.barCount ?? 32)));
  const timeSec = options.timeSec ?? 0;
  const isPaused = Boolean(options.isPaused);
  const reducedMotion = Boolean(options.reducedMotion);

  const prevBars =
    prevState && prevState.bars.length === barCount
      ? prevState.bars
      : new Array<number>(barCount).fill(0.08);
  const prevPeaks =
    prevState && prevState.peaks.length === barCount
      ? prevState.peaks
      : new Array<number>(barCount).fill(0.08);

  const freqLen = frequencyBytes?.length ?? 0;
  const half = Math.ceil(barCount / 2);
  const nextBars = new Array<number>(barCount);
  const nextPeaks = new Array<number>(barCount);
  const safeRms = clampUnit(rmsLevel);

  for (let i = 0; i < barCount; i++) {
    // Symmetric bell weight peaking near center bars for studio console aesthetics
    const distFromCenter = Math.abs(i - (barCount - 1) / 2) / Math.max(1, half);
    const envelope = 1 - 0.42 * distFromCenter;

    let target = 0.08;
    if (isPaused) {
      target = 0.06;
    } else if (freqLen > 0) {
      // Sample lower-to-mid voice bins symmetrically around the center
      const binRatio = distFromCenter;
      const maxVoiceBin = Math.max(1, Math.floor(freqLen * 0.72));
      const binIndex = Math.min(
        freqLen - 1,
        Math.floor(binRatio * maxVoiceBin)
      );
      const binEnergy = clampUnit(Number(frequencyBytes[binIndex] ?? 0) / 255);
      const idleWave = reducedMotion
        ? 0.08
        : 0.08 + 0.04 * (0.5 + 0.5 * Math.sin(timeSec * 3.1 + i * 0.45));
      const voiceLift = (binEnergy * 0.65 + safeRms * 0.6) * envelope;
      target = clampUnit(Math.max(idleWave, voiceLift));
    }

    const smoothing = target > prevBars[i] ? 0.42 : 0.2;
    const smoothed = clampUnit(
      prevBars[i] + (target - prevBars[i]) * (reducedMotion ? 0.5 : smoothing)
    );
    nextBars[i] = smoothed;

    const decayedPeak = Math.max(0.08, prevPeaks[i] - 0.012);
    nextPeaks[i] = clampUnit(Math.max(smoothed, decayedPeak));
  }

  return {
    bars: nextBars,
    peaks: nextPeaks,
  };
}
