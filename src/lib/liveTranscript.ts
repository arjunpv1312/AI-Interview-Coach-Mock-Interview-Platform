export interface SpeechRecognitionAlternativeCandidate {
  transcript?: string | null;
}

export interface SpeechRecognitionResultCandidate {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeCandidate | null;
}

export const MAX_LIVE_ANSWER_CHARS = 12000;
export const MAX_LIVE_SCRATCHPAD_CHARS = 16000;

export function extractSpeechRecognitionDelta(
  results: ArrayLike<SpeechRecognitionResultCandidate | null | undefined>,
  resultIndex: number
): { finalDelta: string; interimDelta: string } {
  const start = Number.isFinite(resultIndex) && resultIndex >= 0 ? Math.floor(resultIndex) : 0;
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let i = start; i < results.length; i++) {
    const result = results[i];
    const transcript = result?.[0]?.transcript;
    if (typeof transcript !== 'string') continue;
    const cleaned = transcript.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    if (result?.isFinal) {
      finalParts.push(cleaned);
    } else {
      interimParts.push(cleaned);
    }
  }

  return {
    finalDelta: finalParts.join(' '),
    interimDelta: interimParts.join(' '),
  };
}

function joinWithWordBoundary(prefix: string, addition: string): string {
  const cleanAddition = addition.replace(/\s+/g, ' ').trim();
  if (!cleanAddition) return prefix;
  if (!prefix) return cleanAddition;
  const needsSpace = !/\s$/.test(prefix);
  const combined = needsSpace ? `${prefix} ${cleanAddition}` : `${prefix}${cleanAddition}`;
  return combined.length > MAX_LIVE_ANSWER_CHARS
    ? combined.slice(0, MAX_LIVE_ANSWER_CHARS)
    : combined;
}

export function mergeTranscriptSegment(
  persistedDraft: string,
  finalDelta: string,
  interimDelta: string
): { persisted: string; displayText: string } {
  let nextPersisted = persistedDraft.slice(0, MAX_LIVE_ANSWER_CHARS);
  if (finalDelta.trim()) {
    const mergedFinal = joinWithWordBoundary(nextPersisted, finalDelta);
    nextPersisted = mergedFinal.endsWith(' ') || mergedFinal.length >= MAX_LIVE_ANSWER_CHARS
      ? mergedFinal
      : `${mergedFinal} `;
  }

  const displayText = interimDelta.trim()
    ? joinWithWordBoundary(nextPersisted, interimDelta)
    : nextPersisted;

  return {
    persisted: nextPersisted,
    displayText,
  };
}

export function clampLiveScratchpad(text: string): string {
  if (typeof text !== 'string') return '';
  return text.length > MAX_LIVE_SCRATCHPAD_CHARS
    ? text.slice(0, MAX_LIVE_SCRATCHPAD_CHARS)
    : text;
}

export function hasLiveSubmittableAnswer(
  answerText: string,
  scratchpadText: string,
  attachScratchpad: boolean
): boolean {
  return (
    answerText.trim().length > 0 ||
    (attachScratchpad && scratchpadText.trim().length > 0)
  );
}

export interface AutoSubmitEligibilityInput {
  autoSubmitEnabled: boolean;
  isMicOn: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  isSubmitting?: boolean;
  hasTerminated?: boolean;
  historyLength: number;
  answerText: string;
}

export function shouldScheduleAutoSubmit(input: AutoSubmitEligibilityInput): boolean {
  if (!input.autoSubmitEnabled || !input.isMicOn) return false;
  if (input.isThinking || input.isSpeaking || input.isSubmitting || input.hasTerminated) {
    return false;
  }
  if (input.historyLength <= 0) return false;
  return input.answerText.trim().length > 5;
}
