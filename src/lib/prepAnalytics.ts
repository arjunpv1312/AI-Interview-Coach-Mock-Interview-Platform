import { InterviewConfig, PastSession, SkillScores, ThemeVariant, User } from '../types';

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

function clampScore(value: unknown): number {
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
