import { ExperienceTier, InterviewConfig, Question } from '../types';
import { MAX_FOCUS_TOPICS_LENGTH } from './setupConfig';

export interface QuestionBankFilters {
  tab: 'all' | 'saved';
  bookmarkedIds: readonly string[];
  searchTerm: string;
  company: string;
  role: string;
  category: string;
  difficulty: string;
  level: '' | ExperienceTier;
}

export function levelToExperienceYears(level?: ExperienceTier): number {
  switch (level) {
    case 'Entry':
      return 0;
    case 'Mid-Level':
      return 3;
    case 'Senior':
      return 7;
    case 'Staff':
      return 12;
    case 'Principal':
      return 20;
    default:
      return 3;
  }
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function truncateCleanly(value: string, maxLength: number): string {
  if (maxLength <= 0) return '';
  if (value.length <= maxLength) return value;
  if (maxLength <= 1) return '…';
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

export function getBookmarkedCountInBank(
  questions: readonly Question[],
  bookmarkedIds: readonly string[]
): number {
  if (questions.length === 0 || bookmarkedIds.length === 0) return 0;
  const savedSet = new Set(bookmarkedIds);
  let count = 0;
  for (const q of questions) {
    if (savedSet.has(q.id)) count += 1;
  }
  return count;
}

export function filterBankQuestions(
  questions: readonly Question[],
  filters: QuestionBankFilters
): Question[] {
  const savedSet = filters.tab === 'saved' ? new Set(filters.bookmarkedIds) : null;
  const needle = filters.searchTerm.trim().toLowerCase();

  return questions.filter((q) => {
    if (savedSet && !savedSet.has(q.id)) return false;
    if (needle) {
      const inText = q.text.toLowerCase().includes(needle);
      const inCompany = q.company.toLowerCase().includes(needle);
      const inRole = q.role.toLowerCase().includes(needle);
      const inCategory = q.category.toLowerCase().includes(needle);
      const inCulture = (q.cultureFocus || '').toLowerCase().includes(needle);
      const inTips = (q.tips || []).some((tip) =>
        tip.toLowerCase().includes(needle)
      );
      if (
        !inText &&
        !inCompany &&
        !inRole &&
        !inCategory &&
        !inCulture &&
        !inTips
      ) {
        return false;
      }
    }
    if (filters.company && q.company !== filters.company) return false;
    if (filters.role && q.role !== filters.role) return false;
    if (filters.category && q.category !== filters.category) return false;
    if (filters.difficulty && q.difficulty !== filters.difficulty) return false;
    if (filters.level && q.level !== filters.level) return false;
    return true;
  });
}

/**
 * Formats question + candidate outline to fit cleanly inside setup's focusTopics
 * character budget so the candidate's approach outline is never silently chopped off.
 */
export function buildQuestionFocusTopics(
  questionText: string,
  draftOutline?: string
): string {
  const cleanPrompt = collapseWhitespace(questionText || '');
  const cleanDraft = collapseWhitespace(draftOutline || '');

  if (!cleanDraft) {
    return truncateCleanly(cleanPrompt, MAX_FOCUS_TOPICS_LENGTH);
  }

  const separator = ' — Outline: ';
  const combined = `${cleanPrompt}${separator}${cleanDraft}`;
  if (combined.length <= MAX_FOCUS_TOPICS_LENGTH) {
    return combined;
  }

  const remainingForBoth = MAX_FOCUS_TOPICS_LENGTH - separator.length;
  const maxPromptBudget = Math.max(
    60,
    Math.min(120, Math.floor(remainingForBoth * 0.4))
  );
  const promptPart = truncateCleanly(cleanPrompt, maxPromptBudget);
  const draftBudget = Math.max(0, remainingForBoth - promptPart.length);
  const draftPart = truncateCleanly(cleanDraft, draftBudget);
  return `${promptPart}${separator}${draftPart}`;
}

export function buildQuestionLaunchPrefill(
  question: Question,
  draftOutline?: string
): Partial<InterviewConfig> {
  return {
    company: question.company,
    role: question.role,
    type: question.category,
    difficulty: question.difficulty,
    experience: levelToExperienceYears(question.level),
    focusTopics: buildQuestionFocusTopics(question.text, draftOutline),
  };
}

export function pickNextRandomQuestion(
  pool: readonly Question[],
  lastQuestionId?: string | null,
  randomFn: () => number = Math.random
): Question | null {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const candidates =
    lastQuestionId && pool.some((q) => q.id !== lastQuestionId)
      ? pool.filter((q) => q.id !== lastQuestionId)
      : pool;
  const raw = randomFn();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  return candidates[Math.floor(clamped * candidates.length)] ?? candidates[0];
}
