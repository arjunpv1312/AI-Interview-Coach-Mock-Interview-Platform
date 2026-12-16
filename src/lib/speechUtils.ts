export interface SpeechVoiceCandidate {
  lang: string;
  name: string;
}

const MALE_VOICE_KEYWORDS = [
  'Guy',
  'David',
  'Mark',
  'Daniel',
  'Alex',
  'Google UK English Male',
];

const FEMALE_VOICE_KEYWORDS = [
  'Aria',
  'Jenny',
  'Samantha',
  'Google US English',
  'Google UK English Female',
  'Zira',
];

export function sanitizeSpeechText(raw: string): string {
  if (typeof raw !== 'string') return '';
  let text = raw
    // Replace fenced code blocks so TTS does not read syntax punctuation aloud
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    // Unwrap inline code and markdown links
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    // Remove markdown headings, blockquotes, and emphasis wrappers
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*]+)\*(?=\s|[.,!?]|$)/g, '$1$2')
    .replace(/__([^_]+)__/g, '$1');

  text = text
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

function splitLongClause(clause: string, maxChunkChars: number): string[] {
  const trimmed = clause.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChunkChars) return [trimmed];

  const out: string[] = [];
  let remaining = trimmed;

  while (remaining.length > maxChunkChars) {
    const windowSlice = remaining.slice(0, maxChunkChars);
    let splitIdx = Math.max(
      windowSlice.lastIndexOf('; '),
      windowSlice.lastIndexOf(', '),
      windowSlice.lastIndexOf(': ')
    );
    if (splitIdx >= Math.floor(maxChunkChars * 0.45)) {
      splitIdx += 1; // keep comma/semicolon with current spoken clause
    } else {
      splitIdx = windowSlice.lastIndexOf(' ');
      if (splitIdx < Math.floor(maxChunkChars * 0.35)) {
        splitIdx = maxChunkChars;
      }
    }
    const piece = remaining.slice(0, splitIdx).trim();
    if (piece) out.push(piece);
    remaining = remaining.slice(splitIdx).trim();
  }

  if (remaining) {
    out.push(remaining);
  }
  return out;
}

export function splitSpeechSentences(
  rawText: string,
  maxChunkChars = 240
): string[] {
  const clean = sanitizeSpeechText(rawText);
  if (!clean) return [];

  const boundedMax =
    Number.isFinite(maxChunkChars) && maxChunkChars >= 60
      ? Math.round(maxChunkChars)
      : 240;

  const rawSegments =
    clean.match(/[^.!?]+[.!?]+|[^.!?]+/g)?.filter((s) => s.trim().length > 0) || [
      clean,
    ];

  const chunks: string[] = [];
  for (const segment of rawSegments) {
    chunks.push(...splitLongClause(segment, boundedMax));
  }
  return chunks;
}

export function pickSpeechVoice<T extends SpeechVoiceCandidate>(
  voices: readonly T[],
  gender: 'male' | 'female'
): T | null {
  if (!voices || voices.length === 0) return null;

  const keywords =
    gender === 'male' ? MALE_VOICE_KEYWORDS : FEMALE_VOICE_KEYWORDS;

  const byKeyword = voices.find(
    (v) =>
      v.lang.toLowerCase().startsWith('en') &&
      keywords.some((k) => v.name.toLowerCase().includes(k.toLowerCase()))
  );
  if (byKeyword) return byKeyword;

  return (
    voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices[0] ||
    null
  );
}
