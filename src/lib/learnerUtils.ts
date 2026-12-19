import { MAX_FOCUS_TOPICS_LENGTH } from './setupConfig';

export const MAX_LEARNER_TOPIC_LENGTH = 100;

export function normalizeLearnerTopic(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LEARNER_TOPIC_LENGTH);
}

export function buildLearnerQuickTopics(
  resumeSkills: readonly string[] | undefined,
  defaultTopics: readonly string[],
  maxCount = 6
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw: string) => {
    if (result.length >= maxCount) return;
    const normalized = normalizeLearnerTopic(raw);
    if (!normalized) return;
    const key = normalized.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(normalized);
  };

  for (const skill of (resumeSkills || []).slice(0, 4)) {
    pushUnique(skill);
  }
  for (const topic of defaultTopics) {
    pushUnique(topic);
  }
  return result;
}

export function resolveSafeLearnerResourceUrl(
  rawUrl: string | undefined,
  resourceName: string,
  topic: string
): string {
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl.trim());
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        parsed.hostname.includes('.')
      ) {
        return parsed.toString();
      }
    } catch {
      // Fall through to safe search URL
    }
  }
  const safeQuery = `${resourceName || ''} ${topic || ''} engineering documentation`
    .replace(/\s+/g, ' ')
    .trim();
  return `https://www.google.com/search?q=${encodeURIComponent(safeQuery)}`;
}

export function buildLearnerPracticeFocusTopics(
  topic: string,
  question: string
): string {
  const cleanTopic = normalizeLearnerTopic(topic);
  const cleanQuestion = (question || '').replace(/\s+/g, ' ').trim();
  const combined = cleanTopic ? `${cleanTopic}: ${cleanQuestion}` : cleanQuestion;
  if (combined.length <= MAX_FOCUS_TOPICS_LENGTH) {
    return combined;
  }
  return `${combined.slice(0, MAX_FOCUS_TOPICS_LENGTH - 1).trimEnd()}…`;
}
