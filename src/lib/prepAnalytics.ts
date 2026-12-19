import {
  CachedInsightsEntry,
  EvaluationResult,
  InsightsData,
  InterviewConfig,
  PastSession,
  SkillScores,
  StudyPlanItem,
  ThemeVariant,
  User,
} from '../types';

const ACTIVE_THEME_VARIANTS = new Set<ThemeVariant>([
  'obsidian-violet',
  'amethyst',
  'orchid',
  'carbon-plum',
  'horizon-photonic',
  'horizon-chronos',
]);

export function normalizeThemeVariant(variant?: string | null): ThemeVariant {
  if (variant && ACTIVE_THEME_VARIANTS.has(variant as ThemeVariant)) {
    return variant as ThemeVariant;
  }
  return 'obsidian-violet';
}

export interface CompetencyBreakdown {
  sampleCount: number;
  averages: SkillScores | null;
  weakest: { key: keyof SkillScores; label: string; score: number } | null;
  strongest: { key: keyof SkillScores; label: string; score: number } | null;
  recurringTopics: string[];
}

const COMPETENCY_LABELS: { key: keyof SkillScores; label: string }[] = [
  { key: 'technicalDepth', label: 'Technical Depth' },
  { key: 'resumeAlignment', label: 'Resume Alignment' },
  { key: 'systemArchitecture', label: 'System Architecture' },
  { key: 'communication', label: 'Communication' },
  { key: 'problemSolving', label: 'Problem Solving' },
];

export function computeCompetencyAverages(
  pastSessions?: PastSession[]
): CompetencyBreakdown {
  const sessions = Array.isArray(pastSessions) ? pastSessions : [];
  const scoredSessions = sessions.filter((s) => s && s.skillScores);

  const topicCounts = new Map<string, { raw: string; count: number }>();
  for (const s of sessions) {
    for (const topic of s.studyTopics || []) {
      const cleaned = typeof topic === 'string' ? topic.trim() : '';
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      const existing = topicCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        topicCounts.set(key, { raw: cleaned, count: 1 });
      }
    }
  }

  const recurringTopics = Array.from(topicCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map((item) => item.raw);

  if (scoredSessions.length === 0) {
    return {
      sampleCount: 0,
      averages: null,
      weakest: null,
      strongest: null,
      recurringTopics,
    };
  }

  const totals: SkillScores = {
    technicalDepth: 0,
    resumeAlignment: 0,
    systemArchitecture: 0,
    communication: 0,
    problemSolving: 0,
  };

  for (const session of scoredSessions) {
    const scores = session.skillScores!;
    totals.technicalDepth += clampScore(scores.technicalDepth);
    totals.resumeAlignment += clampScore(scores.resumeAlignment);
    totals.systemArchitecture += clampScore(scores.systemArchitecture);
    totals.communication += clampScore(scores.communication);
    totals.problemSolving += clampScore(scores.problemSolving);
  }

  const count = scoredSessions.length;
  const averages: SkillScores = {
    technicalDepth: Math.round(totals.technicalDepth / count),
    resumeAlignment: Math.round(totals.resumeAlignment / count),
    systemArchitecture: Math.round(totals.systemArchitecture / count),
    communication: Math.round(totals.communication / count),
    problemSolving: Math.round(totals.problemSolving / count),
  };

  let weakest: CompetencyBreakdown['weakest'] = null;
  let strongest: CompetencyBreakdown['strongest'] = null;

  for (const { key, label } of COMPETENCY_LABELS) {
    const score = averages[key];
    if (!weakest || score < weakest.score) {
      weakest = { key, label, score };
    }
    if (!strongest || score > strongest.score) {
      strongest = { key, label, score };
    }
  }

  return {
    sampleCount: count,
    averages,
    weakest,
    strongest,
    recurringTopics,
  };
}

export function clampScore(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, num));
}

export interface RecommendedDrill {
  title: string;
  reason: string;
  prefill: Partial<InterviewConfig>;
}

export function buildRecommendedDrill(user: User): RecommendedDrill {
  const resume = user.resumeProfile;
  const exp =
    typeof resume?.yearsExperience === 'number'
      ? Math.max(0, Math.min(25, Math.round(resume.yearsExperience)))
      : 3;

  const breakdown = computeCompetencyAverages(user.pastSessions);
  const latestSession =
    Array.isArray(user.pastSessions) && user.pastSessions.length > 0
      ? user.pastSessions[0]
      : null;

  if (breakdown.weakest && latestSession) {
    const { key, label, score } = breakdown.weakest;
    const roundType =
      key === 'systemArchitecture'
        ? 'System Design'
        : key === 'communication'
          ? 'Behavioural'
          : 'Technical';

    const focusList =
      breakdown.recurringTopics.length > 0
        ? breakdown.recurringTopics.slice(0, 3).join(', ')
        : latestSession.improvements?.slice(0, 2).join('; ') || label;

    const difficulty =
      latestSession.score >= 82 ? 'Hard' : latestSession.score >= 60 ? 'Medium' : 'Easy';

    return {
      title: `Strengthen ${label}`,
      reason: `Lowest cross-session average (${score}%) — focus on ${focusList} with ${latestSession.company}.`,
      prefill: {
        company: latestSession.company || 'Google',
        role: latestSession.role || 'Software Engineer',
        type: roundType,
        experience: exp,
        difficulty,
        focusTopics: focusList,
      },
    };
  }

  if (latestSession) {
    const focus =
      latestSession.studyTopics?.slice(0, 3).join(', ') ||
      latestSession.improvements?.[0] ||
      'Deep follow-up and trade-offs';
    return {
      title: `Targeted Follow-Up · ${latestSession.company}`,
      reason: `Based on your ${latestSession.score}% session, drill ${focus}.`,
      prefill: {
        company: latestSession.company,
        role: latestSession.role,
        type: 'Technical',
        experience: exp,
        difficulty: latestSession.score >= 80 ? 'Hard' : 'Medium',
        focusTopics: focus,
      },
    };
  }

  if (resume && (resume.tailoredAngles.length > 0 || resume.projects.length > 0)) {
    const angle =
      resume.tailoredAngles[0] ||
      `Deep dive on ${resume.projects[0].name}: architecture, bottlenecks, and metrics`;
    const topSkills = resume.skills.slice(0, 3).join(', ');
    return {
      title: 'Resume Anchor Opening Drill',
      reason: `Uses your uploaded resume (${resume.fileName}) to test ownership on ${topSkills || 'your flagship projects'}.`,
      prefill: {
        company: 'Google',
        role: exp >= 5 ? 'Senior Software Engineer' : 'Software Engineer',
        type: 'Technical',
        experience: exp,
        difficulty: 'Medium',
        focusTopics: angle,
        startWithResume: true,
      },
    };
  }

  return {
    title: 'Core Production Readiness Drill',
    reason: 'Calibrated 20-minute loop testing structured problem decomposition and clean trade-offs.',
    prefill: {
      company: 'Google',
      role: 'Software Engineer',
      type: 'Technical',
      experience: exp,
      difficulty: 'Medium',
      focusTopics: 'Clean complexity, edge cases, and practical system trade-offs',
    },
  };
}

function sanitizeMarkdownText(value: unknown, fallback = 'N/A'): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || fallback;
}

export function buildMarkdownSessionReport(session: PastSession): string {
  const company = sanitizeMarkdownText(session.company, 'Company');
  const role = sanitizeMarkdownText(session.role, 'Role');
  const dateStr = session.date ? session.date.slice(0, 10) : 'Unknown Date';
  const probability = sanitizeMarkdownText(session.crackProbability, 'Unknown');
  const summary = sanitizeMarkdownText(
    session.overallSummary,
    'Summary details were not recorded for this session.'
  );

  const lines: string[] = [
    `# InterviewCoach Session Brief — ${company} (${role})`,
    '',
    `- Date: ${dateStr}`,
    `- Score: ${clampScore(session.score)}/100`,
    `- Outcome Signal: ${probability}`,
    `- Resume Used: ${sanitizeMarkdownText(session.resumeUsed, 'None')}`,
    '',
    '## Executive Summary',
    '',
    summary,
  ];

  if (session.skillScores) {
    lines.push('', '## Competency Breakdown', '');
    for (const { key, label } of COMPETENCY_LABELS) {
      lines.push(`- **${label}**: ${clampScore(session.skillScores[key])}%`);
    }
  }

  if (session.improvements && session.improvements.length > 0) {
    lines.push('', '## Priority Improvements', '');
    session.improvements.forEach((item) => {
      lines.push(`- [ ] ${sanitizeMarkdownText(item)}`);
    });
  }

  if (session.studyTopics && session.studyTopics.length > 0) {
    lines.push('', '## Study Topics to Drill Next', '');
    session.studyTopics.forEach((topic) => {
      lines.push(`- ${sanitizeMarkdownText(topic)}`);
    });
  }

  return `${lines.join('\n')}\n`;
}

export function toLocalDateKey(dateInput: Date | string | number): string | null {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function countSessionsOnLocalDate(
  sessions?: Array<{ date?: string }>,
  referenceDate: Date | string | number = new Date()
): number {
  const targetKey = toLocalDateKey(referenceDate);
  if (!targetKey || !Array.isArray(sessions)) return 0;
  let count = 0;
  for (const s of sessions) {
    if (s && typeof s.date === 'string' && toLocalDateKey(s.date) === targetKey) {
      count += 1;
    }
  }
  return count;
}

export function calculatePracticeStreak(
  sessions?: Array<{ date?: string }>,
  referenceDate: Date = new Date()
): number {
  const list = Array.isArray(sessions) ? sessions : [];
  const practicedDays = new Set<string>();
  for (const s of list) {
    if (!s || typeof s.date !== 'string') continue;
    const key = toLocalDateKey(s.date);
    if (key) practicedDays.add(key);
  }
  if (practicedDays.size === 0) return 0;

  const refNoon = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    12,
    0,
    0,
    0
  );
  const todayKey = toLocalDateKey(refNoon);
  if (!todayKey) return 0;

  let cursor = new Date(refNoon);
  if (!practicedDays.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
    const yesterdayKey = toLocalDateKey(cursor);
    if (!yesterdayKey || !practicedDays.has(yesterdayKey)) {
      return 0;
    }
  }

  let streak = 0;
  while (true) {
    const key = toLocalDateKey(cursor);
    if (!key || !practicedDays.has(key)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function isValidEvaluationScore(
  score: unknown
): score is EvaluationResult {
  if (!score || typeof score !== 'object' || Array.isArray(score)) {
    return false;
  }
  const candidate = score as { error?: unknown; overallScore?: unknown };
  if (candidate.error) return false;
  return (
    typeof candidate.overallScore === 'number' &&
    Number.isFinite(candidate.overallScore)
  );
}

function computeExactAverage(
  scoreHistory: number[],
  fallbackPrevTotal: number,
  fallbackPrevAvg: number,
  fallbackNewScore: number,
  newTotal: number
): number {
  if (newTotal <= 0) return 0;
  if (scoreHistory.length === newTotal) {
    const sum = scoreHistory.reduce((acc, s) => acc + clampScore(s), 0);
    return Math.round(sum / newTotal);
  }
  return Math.round(
    (fallbackPrevAvg * fallbackPrevTotal + fallbackNewScore) / newTotal
  );
}

export function buildUpdatedUserAfterEvaluation(
  latestUser: User,
  session: {
    id: string;
    startTime: string;
    company: string;
    role: string;
    resumeProfile?: { fileName?: string } | null;
  } | null,
  score: (EvaluationResult & { fallback?: boolean }) | unknown,
  nowMs = Date.now()
): User | null {
  if (!isValidEvaluationScore(score)) {
    return null;
  }

  const scoreNum = clampScore(Math.round(score.overallScore));
  const isFallbackEval = Boolean((score as { fallback?: unknown }).fallback);
  const updatedSessions = [...(latestUser.pastSessions || [])];
  const updatedScoreHistory = [...(latestUser.scoreHistory || [])];
  const companies = [...(latestUser.companiesInterviewed || [])];

  if (session) {
    const existingIdx = updatedSessions.findIndex((s) => s.id === session.id);
    if (existingIdx !== -1) {
      const existing = updatedSessions[existingIdx];
      // Prevent duplicate saves; only upgrade in place when replacing a fallback scorecard with a live one
      if (!existing.isFallback || isFallbackEval) {
        return null;
      }

      updatedSessions[existingIdx] = {
        ...existing,
        score: scoreNum,
        crackProbability:
          typeof score.crackProbability === 'string' && score.crackProbability.trim()
            ? score.crackProbability
            : existing.crackProbability || 'Unknown',
        overallSummary: score.overallSummary,
        improvements: score.improvements,
        studyTopics: score.studyTopics,
        skillScores: score.skillScores,
        isFallback: false,
      };

      const prevTotal = Math.max(1, latestUser.totalInterviews || updatedSessions.length);
      if (updatedScoreHistory.length > 0) {
        const expectedChronoIdx = updatedScoreHistory.length - 1 - existingIdx;
        if (
          expectedChronoIdx >= 0 &&
          expectedChronoIdx < updatedScoreHistory.length &&
          updatedScoreHistory[expectedChronoIdx] === existing.score
        ) {
          updatedScoreHistory[expectedChronoIdx] = scoreNum;
        } else {
          const fallbackMatchIdx = updatedScoreHistory.lastIndexOf(existing.score);
          if (fallbackMatchIdx !== -1) {
            updatedScoreHistory[fallbackMatchIdx] = scoreNum;
          }
        }
      }

      const upgradedAvg = computeExactAverage(
        updatedScoreHistory,
        prevTotal,
        latestUser.averageScore || 0,
        scoreNum,
        prevTotal
      );

      return {
        ...latestUser,
        averageScore: upgradedAvg,
        scoreHistory: updatedScoreHistory,
        pastSessions: updatedSessions,
      };
    }
  }

  const prevTotal = Math.max(0, latestUser.totalInterviews || 0);
  const newTotal = prevTotal + 1;
  updatedScoreHistory.push(scoreNum);

  const newAvg = computeExactAverage(
    updatedScoreHistory,
    prevTotal,
    latestUser.averageScore || 0,
    scoreNum,
    newTotal
  );

  let updatedTimeSpent = latestUser.timeSpentSeconds || 0;

  if (session) {
    const startMs = new Date(session.startTime).getTime();
    if (Number.isFinite(startMs) && nowMs >= startMs) {
      updatedTimeSpent += Math.min(4 * 60 * 60, (nowMs - startMs) / 1000);
    }

    if (session.company && !companies.includes(session.company)) {
      companies.push(session.company);
    }

    updatedSessions.unshift({
      id: session.id,
      date: session.startTime,
      company: session.company,
      role: session.role,
      score: scoreNum,
      crackProbability:
        typeof score.crackProbability === 'string' && score.crackProbability.trim()
          ? score.crackProbability
          : 'Unknown',
      overallSummary: score.overallSummary,
      improvements: score.improvements,
      studyTopics: score.studyTopics,
      resumeUsed: session.resumeProfile?.fileName || undefined,
      skillScores: score.skillScores,
      isFallback: isFallbackEval,
    });
  }

  const streakReference = new Date(nowMs);
  const loginStreak = calculatePracticeStreak(
    updatedSessions.length > 0
      ? updatedSessions
      : [{ date: streakReference.toISOString() }],
    streakReference
  );

  return {
    ...latestUser,
    totalInterviews: newTotal,
    averageScore: newAvg,
    scoreHistory: updatedScoreHistory,
    loginStreak,
    timeSpentSeconds: updatedTimeSpent,
    companiesInterviewed: companies,
    pastSessions: updatedSessions,
  };
}

function stableFnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeInsightsFingerprint(user: User): string {
  const topSessions = (Array.isArray(user.pastSessions) ? user.pastSessions : [])
    .slice(0, 5)
    .map((s) => ({
      id: s.id,
      score: s.score,
      company: s.company,
      role: s.role,
      isFallback: Boolean(s.isFallback),
      improvements: Array.isArray(s.improvements) ? s.improvements.slice(0, 5) : [],
    }));

  const resume = user.resumeProfile
    ? {
        id: user.resumeProfile.id,
        uploadedAt: user.resumeProfile.uploadedAt,
        yearsExperience: user.resumeProfile.yearsExperience,
        skills: Array.isArray(user.resumeProfile.skills)
          ? user.resumeProfile.skills.slice(0, 20)
          : [],
        rawSummary:
          typeof user.resumeProfile.rawSummary === 'string'
            ? user.resumeProfile.rawSummary.slice(0, 240)
            : '',
      }
    : null;

  const canonical = JSON.stringify({
    fullName: user.fullName || '',
    totalInterviews: user.totalInterviews || 0,
    averageScore: user.averageScore || 0,
    scoreHistory: Array.isArray(user.scoreHistory) ? user.scoreHistory : [],
    topSessions,
    resume,
  });

  return `ins_${stableFnv1aHash(canonical)}_${canonical.length}`;
}

export const INSIGHTS_MAX_LIST_ITEMS = 10;
export const INSIGHTS_MAX_PLAN_ITEMS = 6;
export const INSIGHTS_MAX_ITEM_CHARS = 400;
export const INSIGHTS_MAX_TOPIC_CHARS = 160;
export const INSIGHTS_MAX_STEPS_CHARS = 600;
export const INSIGHTS_MAX_ADVICE_CHARS = 1200;

function cleanInsightsText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

export function sanitizeInsightsData(raw: unknown): InsightsData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const source = raw as Record<string, unknown>;
  if ('error' in source && source.error) {
    return null;
  }

  const strengths: string[] = [];
  if (Array.isArray(source.strengths)) {
    for (const item of source.strengths) {
      const cleaned = cleanInsightsText(item, INSIGHTS_MAX_ITEM_CHARS);
      if (cleaned) strengths.push(cleaned);
      if (strengths.length >= INSIGHTS_MAX_LIST_ITEMS) break;
    }
  }

  const weaknesses: string[] = [];
  if (Array.isArray(source.weaknesses)) {
    for (const item of source.weaknesses) {
      const cleaned = cleanInsightsText(item, INSIGHTS_MAX_ITEM_CHARS);
      if (cleaned) weaknesses.push(cleaned);
      if (weaknesses.length >= INSIGHTS_MAX_LIST_ITEMS) break;
    }
  }

  const studyPlan: StudyPlanItem[] = [];
  if (Array.isArray(source.studyPlan)) {
    for (const item of source.studyPlan) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const plan = item as Record<string, unknown>;
      const topic = cleanInsightsText(plan.topic, INSIGHTS_MAX_TOPIC_CHARS);
      if (!topic) continue;
      const reason = cleanInsightsText(plan.reason, INSIGHTS_MAX_ITEM_CHARS);
      const actionableSteps = cleanInsightsText(
        plan.actionableSteps,
        INSIGHTS_MAX_STEPS_CHARS
      );
      studyPlan.push({ topic, reason, actionableSteps });
      if (studyPlan.length >= INSIGHTS_MAX_PLAN_ITEMS) break;
    }
  }

  const overallAdvice = cleanInsightsText(
    source.overallAdvice,
    INSIGHTS_MAX_ADVICE_CHARS
  );

  if (
    strengths.length === 0 &&
    weaknesses.length === 0 &&
    studyPlan.length === 0 &&
    !overallAdvice
  ) {
    return null;
  }

  return {
    strengths,
    weaknesses,
    studyPlan,
    overallAdvice,
  };
}

export function resolveValidCachedInsights(
  user: User
): CachedInsightsEntry | null {
  const cached = user.cachedInsights;
  if (!cached || typeof cached !== 'object') return null;
  if (
    typeof cached.fingerprint !== 'string' ||
    cached.fingerprint !== computeInsightsFingerprint(user)
  ) {
    return null;
  }
  const sanitized = sanitizeInsightsData(cached.data);
  if (!sanitized) {
    return null;
  }
  return {
    fingerprint: cached.fingerprint,
    generatedAt:
      typeof cached.generatedAt === 'string' ? cached.generatedAt : '',
    data: sanitized,
  };
}

export type HistorySortMode = 'newest' | 'oldest' | 'highest' | 'lowest';
export type HistoryReadinessFilter = 'all' | 'strong' | 'moderate' | 'needs-work';

export function filterAndSortPastSessions(
  sessions: PastSession[] | undefined,
  options: {
    query?: string;
    readiness?: HistoryReadinessFilter;
    sort?: HistorySortMode;
  } = {}
): PastSession[] {
  const list = Array.isArray(sessions) ? sessions : [];
  const q = (options.query || '').trim().toLowerCase();
  const readiness = options.readiness || 'all';
  const sort = options.sort || 'newest';

  const filtered = list.filter((s) => {
    if (!s) return false;
    const score = clampScore(s.score);
    if (readiness === 'strong' && score < 80) return false;
    if (readiness === 'moderate' && (score < 60 || score >= 80)) return false;
    if (readiness === 'needs-work' && score >= 60) return false;

    if (!q) return true;
    const topicMatch = Array.isArray(s.studyTopics)
      ? s.studyTopics.some((t) => String(t).toLowerCase().includes(q))
      : false;
    return (
      s.company.toLowerCase().includes(q) ||
      s.role.toLowerCase().includes(q) ||
      Boolean(s.resumeUsed && s.resumeUsed.toLowerCase().includes(q)) ||
      topicMatch
    );
  });

  const toTimeMs = (dateStr: string | undefined): number => {
    if (!dateStr) return 0;
    const ms = Date.parse(dateStr);
    return Number.isFinite(ms) ? ms : 0;
  };

  return [...filtered].sort((a, b) => {
    if (sort === 'highest') {
      const diff = clampScore(b.score) - clampScore(a.score);
      return diff !== 0 ? diff : toTimeMs(b.date) - toTimeMs(a.date);
    }
    if (sort === 'lowest') {
      const diff = clampScore(a.score) - clampScore(b.score);
      return diff !== 0 ? diff : toTimeMs(b.date) - toTimeMs(a.date);
    }
    if (sort === 'oldest') {
      return toTimeMs(a.date) - toTimeMs(b.date);
    }
    return toTimeMs(b.date) - toTimeMs(a.date);
  });
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\0/g, '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildHistoryCsv(sessions: PastSession[]): string {
  const headers = ['Date', 'Company', 'Role', 'Score', 'Probability', 'Resume'];
  const rows = sessions.map((session) => [
    escapeCsvCell(
      session.date ? session.date.replace('T', ' ').slice(0, 19) : 'Unknown Date'
    ),
    escapeCsvCell(session.company),
    escapeCsvCell(session.role),
    escapeCsvCell(clampScore(session.score)),
    escapeCsvCell(session.crackProbability),
    escapeCsvCell(session.resumeUsed || 'None'),
  ]);
  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function removePastSessionsFromUser(
  user: User,
  sessionIds: ReadonlySet<string> | string[]
): User | null {
  const removeSet =
    sessionIds instanceof Set ? sessionIds : new Set(sessionIds);
  if (removeSet.size === 0 || !Array.isArray(user.pastSessions)) {
    return null;
  }

  const remaining = user.pastSessions.filter((s) => !removeSet.has(s.id));
  if (remaining.length === user.pastSessions.length) {
    return null;
  }

  // pastSessions is stored newest-first; scoreHistory is chronological (oldest -> newest)
  const scoreHistory = [...remaining]
    .reverse()
    .map((s) => clampScore(Math.round(s.score)));

  const averageScore =
    scoreHistory.length > 0
      ? Math.round(
          scoreHistory.reduce((acc, s) => acc + s, 0) / scoreHistory.length
        )
      : 0;

  const companiesSet = new Set<string>();
  const companiesInterviewed: string[] = [];
  for (const s of [...remaining].reverse()) {
    if (s.company && !companiesSet.has(s.company)) {
      companiesSet.add(s.company);
      companiesInterviewed.push(s.company);
    }
  }

  return {
    ...user,
    totalInterviews: remaining.length,
    averageScore,
    scoreHistory,
    companiesInterviewed,
    pastSessions: remaining,
    loginStreak: calculatePracticeStreak(remaining),
    cachedInsights: undefined,
  };
}

export function clampDailyGoal(
  rawInput: string | number,
  fallback = 1
): number {
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback)
      ? Math.max(1, Math.min(20, Math.round(fallback)))
      : 1;
  const parsed =
    typeof rawInput === 'number'
      ? Math.round(rawInput)
      : parseInt(String(rawInput).trim(), 10);
  if (!Number.isFinite(parsed)) {
    return safeFallback;
  }
  return Math.max(1, Math.min(20, parsed));
}

export function getEffectivePracticeStreak(
  user: Pick<User, 'pastSessions' | 'loginStreak'>,
  referenceDate: Date = new Date()
): number {
  if (Array.isArray(user.pastSessions) && user.pastSessions.length > 0) {
    return calculatePracticeStreak(user.pastSessions, referenceDate);
  }
  const stored = Number(user.loginStreak || 0);
  return Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0;
}

export function getEffectiveScoreHistory(
  user: Pick<User, 'scoreHistory' | 'pastSessions'>
): number[] {
  if (Array.isArray(user.scoreHistory) && user.scoreHistory.length > 0) {
    return user.scoreHistory.map((score) => clampScore(Math.round(score)));
  }
  if (Array.isArray(user.pastSessions) && user.pastSessions.length > 0) {
    return [...user.pastSessions]
      .reverse()
      .map((s) => clampScore(Math.round(s.score)));
  }
  return [];
}

export function getFirstDisplayName(fullName?: string | null): string {
  if (typeof fullName !== 'string') return 'Candidate';
  const cleaned = fullName.trim();
  if (!cleaned) return 'Candidate';
  return cleaned.split(/\s+/)[0] || 'Candidate';
}

export function formatSafeSessionDate(
  rawDate?: string | null,
  options: { includeTime?: boolean; fallback?: string } = {}
): string {
  const { includeTime = false, fallback = 'Unknown Date' } = options;
  if (typeof rawDate !== 'string') return fallback;
  const trimmed = rawDate.trim();
  if (!trimmed) return fallback;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return fallback;
  try {
    return new Intl.DateTimeFormat(
      'en-US',
      includeTime
        ? {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          }
        : {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }
    ).format(parsed);
  } catch {
    return fallback;
  }
}
