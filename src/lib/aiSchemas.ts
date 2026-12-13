export const DANGEROUS_OBJECT_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const STRICT_BASE64_REGEX =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripControlChars(
  input: string,
  preserveNewlines = true
): string {
  if (preserveNewlines) {
    return input.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  }
  return input.replace(/[\u0000-\u001f\u007f]/g, ' ');
}

export function clampBoundedString(
  value: unknown,
  fallback = '',
  maxLen = 500,
  preserveNewlines = true
): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = stripControlChars(value, preserveNewlines)
    .slice(0, maxLen)
    .trim();
  return cleaned || fallback;
}

export function normalizeStringArray(
  value: unknown,
  maxItems = 10,
  maxItemLen = 200,
  dedupeCaseInsensitive = false
): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (out.length >= maxItems) break;
    const cleaned = clampBoundedString(item, '', maxItemLen, false);
    if (!cleaned) continue;
    if (dedupeCaseInsensitive) {
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(cleaned);
  }
  return out;
}

export function clampInteger(
  value: unknown,
  fallback: number,
  min = 0,
  max = 100
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function sanitizeUploadFileName(rawName: unknown): string {
  if (typeof rawName !== 'string') return 'resume';
  const normalized = stripControlChars(rawName, false)
    .replace(/\\/g, '/')
    .split('/')
    .pop();
  const safe = (normalized || '')
    .replace(/[^A-Za-z0-9._ -]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return safe || 'resume';
}

export type Base64ValidationResult =
  | { ok: true; cleaned: string; error?: never }
  | { ok: false; error: string; cleaned?: never };

export function extractAndValidateBase64(
  rawBase64: unknown
): Base64ValidationResult {
  if (typeof rawBase64 !== 'string') {
    return { ok: false, error: 'Base64 resume payload must be a string.' };
  }
  let stripped = rawBase64.trim();
  const markerIdx = stripped.indexOf('base64,');
  if (markerIdx !== -1) {
    stripped = stripped.slice(markerIdx + 7);
  }
  stripped = stripped.replace(/\s+/g, '');
  if (!stripped) {
    return { ok: false, error: 'Resume file payload is empty.' };
  }
  if (stripped.length > 11_500_000) {
    return { ok: false, error: 'Resume file exceeds the 8 MB upload limit.' };
  }
  if (stripped.length % 4 !== 0 || !STRICT_BASE64_REGEX.test(stripped)) {
    return {
      ok: false,
      error: 'Malformed Base64 resume encoding rejected.',
    };
  }
  return { ok: true, cleaned: stripped };
}

export function safeJsonParseWithSanitizer<T>(raw: string, fallback: T): T {
  try {
    const bounded = String(raw || '').slice(0, 80_000);
    const fencedMatch = bounded.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    let candidate = bounded;
    if (fencedMatch && fencedMatch[1]) {
      candidate = fencedMatch[1];
    } else {
      const firstBrace = bounded.indexOf('{');
      const lastBrace = bounded.lastIndexOf('}');
      const firstBracket = bounded.indexOf('[');
      const lastBracket = bounded.lastIndexOf(']');
      if (
        firstBracket !== -1 &&
        lastBracket > firstBracket &&
        (firstBrace === -1 || firstBracket < firstBrace)
      ) {
        candidate = bounded.slice(firstBracket, lastBracket + 1);
      } else if (firstBrace !== -1 && lastBrace > firstBrace) {
        candidate = bounded.slice(firstBrace, lastBrace + 1);
      }
    }
    return JSON.parse(candidate, (key, val) => {
      if (DANGEROUS_OBJECT_KEYS.has(key)) {
        return undefined;
      }
      return val;
    }) as T;
  } catch {
    return fallback;
  }
}

export interface NormalizedResumeFields {
  candidateName: string;
  headline: string;
  yearsExperience: number;
  rawSummary: string;
  skills: string[];
  projects: { name: string; techStack: string[]; highlights: string }[];
  experience: { role: string; company: string; duration: string; impact: string }[];
  tailoredAngles: string[];
}

export function normalizeResumeProfileOutput(
  parsed: unknown
): NormalizedResumeFields | null {
  if (!isPlainObject(parsed)) return null;

  const rawYears =
    typeof parsed.yearsExperience === 'number' && Number.isFinite(parsed.yearsExperience)
      ? parsed.yearsExperience
      : Number.isFinite(Number(parsed.yearsExperience))
        ? Number(parsed.yearsExperience)
        : 2;
  const yearsExperience = Math.min(50, Math.max(0, Math.round(rawYears * 10) / 10));

  const skills = normalizeStringArray(parsed.skills, 24, 60, true);
  const rawSummary = clampBoundedString(parsed.rawSummary, '', 1200, true);

  if (skills.length === 0 && !rawSummary) {
    return null;
  }

  const projects = Array.isArray(parsed.projects)
    ? parsed.projects
        .slice(0, 6)
        .filter((p): p is Record<string, unknown> => isPlainObject(p))
        .map((p) => ({
          name: clampBoundedString(p.name, 'Key Project', 120, false),
          techStack: normalizeStringArray(p.techStack, 10, 40, true),
          highlights: clampBoundedString(p.highlights, '', 500, true),
        }))
        .filter((p) => p.name || p.highlights)
    : [];

  const experience = Array.isArray(parsed.experience)
    ? parsed.experience
        .slice(0, 6)
        .filter((e): e is Record<string, unknown> => isPlainObject(e))
        .map((e) => ({
          role: clampBoundedString(e.role, 'Engineer', 100, false),
          company: clampBoundedString(e.company, 'Company', 100, false),
          duration: clampBoundedString(e.duration, '', 60, false),
          impact: clampBoundedString(e.impact, '', 500, true),
        }))
        .filter((e) => e.role || e.company || e.impact)
    : [];

  const tailoredAngles = normalizeStringArray(parsed.tailoredAngles, 5, 280, false);

  return {
    candidateName: clampBoundedString(parsed.candidateName, 'Candidate', 100, false),
    headline: clampBoundedString(parsed.headline, 'Software Candidate', 160, false),
    yearsExperience,
    rawSummary,
    skills,
    projects,
    experience,
    tailoredAngles,
  };
}

export function normalizeSimulateQuestionsOutput(parsed: unknown): string[] | null {
  const source = Array.isArray(parsed)
    ? parsed
    : isPlainObject(parsed) && Array.isArray(parsed.questions)
      ? parsed.questions
      : null;
  if (!source) return null;
  const cleaned = normalizeStringArray(source, 5, 500, true).filter(
    (q) => q.length >= 12
  );
  return cleaned.length > 0 ? cleaned : null;
}

export interface NormalizedEvaluationOutput {
  crackProbability: 'Highly Likely' | 'Possible' | 'Needs Work';
  overallScore: number;
  overallSummary: string;
  speakingSkills: string;
  technicalSkills: string;
  deepDive: string;
  skillScores: {
    technicalDepth: number;
    resumeAlignment: number;
    systemArchitecture: number;
    communication: number;
    problemSolving: number;
  };
  questionReviews: {
    question: string;
    candidateAnswer: string;
    rating: number;
    verdict: 'Strong' | 'Partial' | 'Needs Depth';
    feedback: string;
    idealAnswer: string;
  }[];
  improvements: string[];
  studyTopics: string[];
}

export function normalizeEvaluateOutput(
  parsed: unknown
): NormalizedEvaluationOutput | null {
  if (
    !isPlainObject(parsed) ||
    typeof parsed.overallScore !== 'number' ||
    !Number.isFinite(parsed.overallScore)
  ) {
    return null;
  }

  const overallScore = clampInteger(parsed.overallScore, 0, 0, 100);
  const rawProb = clampBoundedString(parsed.crackProbability, '', 40, false).toLowerCase();
  const crackProbability: 'Highly Likely' | 'Possible' | 'Needs Work' =
    rawProb.includes('high') || rawProb.includes('strong')
      ? 'Highly Likely'
      : rawProb.includes('possible') || rawProb.includes('moderate')
        ? 'Possible'
        : rawProb.includes('need') || rawProb.includes('low')
          ? 'Needs Work'
          : overallScore >= 80
            ? 'Highly Likely'
            : overallScore >= 60
              ? 'Possible'
              : 'Needs Work';

  const rawSkills = isPlainObject(parsed.skillScores) ? parsed.skillScores : {};

  const questionReviews = Array.isArray(parsed.questionReviews)
    ? parsed.questionReviews
        .slice(0, 20)
        .filter((item): item is Record<string, unknown> => isPlainObject(item))
        .map((item) => {
          const rating = clampInteger(item.rating, overallScore, 0, 100);
          const rawVerdict = clampBoundedString(item.verdict, '', 30, false).toLowerCase();
          const verdict: 'Strong' | 'Partial' | 'Needs Depth' =
            rawVerdict === 'strong'
              ? 'Strong'
              : rawVerdict === 'partial'
                ? 'Partial'
                : rawVerdict === 'needs depth'
                  ? 'Needs Depth'
                  : rating >= 80
                    ? 'Strong'
                    : rating >= 60
                      ? 'Partial'
                      : 'Needs Depth';
          return {
            question: clampBoundedString(item.question, 'Interview Question', 600, true),
            candidateAnswer: clampBoundedString(item.candidateAnswer, '', 1500, true),
            rating,
            verdict,
            feedback: clampBoundedString(
              item.feedback,
              'Clarify system constraints and measurable impact.',
              900,
              true
            ),
            idealAnswer: clampBoundedString(
              item.idealAnswer,
              'Anchor your answer with concrete architecture trade-offs and metrics.',
              1200,
              true
            ),
          };
        })
    : [];

  return {
    crackProbability,
    overallScore,
    overallSummary: clampBoundedString(
      parsed.overallSummary,
      'Evaluation completed.',
      1500,
      true
    ),
    speakingSkills: clampBoundedString(
      parsed.speakingSkills,
      'Assessed during the interview loop.',
      800,
      true
    ),
    technicalSkills: clampBoundedString(
      parsed.technicalSkills,
      'Assessed during the interview loop.',
      800,
      true
    ),
    deepDive: clampBoundedString(
      parsed.deepDive,
      'Review the competency breakdown and Q&A critiques above.',
      2500,
      true
    ),
    skillScores: {
      technicalDepth: clampInteger(rawSkills.technicalDepth, overallScore, 0, 100),
      resumeAlignment: clampInteger(rawSkills.resumeAlignment, overallScore, 0, 100),
      systemArchitecture: clampInteger(rawSkills.systemArchitecture, overallScore, 0, 100),
      communication: clampInteger(rawSkills.communication, overallScore, 0, 100),
      problemSolving: clampInteger(rawSkills.problemSolving, overallScore, 0, 100),
    },
    questionReviews,
    improvements: normalizeStringArray(parsed.improvements, 8, 280, true),
    studyTopics: normalizeStringArray(parsed.studyTopics, 8, 120, true),
  };
}

export function normalizeInsightsOutput(parsed: unknown): {
  strengths: string[];
  weaknesses: string[];
  studyPlan: { topic: string; reason: string; actionableSteps: string }[];
  overallAdvice: string;
} | null {
  if (!isPlainObject(parsed)) return null;
  const hasStrengths = Array.isArray(parsed.strengths) && parsed.strengths.length > 0;
  const hasAdvice = typeof parsed.overallAdvice === 'string' && parsed.overallAdvice.trim().length > 0;
  if (!hasStrengths && !hasAdvice) return null;

  const studyPlan = Array.isArray(parsed.studyPlan)
    ? parsed.studyPlan
        .slice(0, 5)
        .filter((item): item is Record<string, unknown> => isPlainObject(item))
        .map((item) => ({
          topic: clampBoundedString(item.topic, 'Focused Practice', 120, false),
          reason: clampBoundedString(item.reason, '', 400, true),
          actionableSteps: clampBoundedString(item.actionableSteps, '', 500, true),
        }))
        .filter((item) => item.topic)
    : [];

  return {
    strengths: normalizeStringArray(parsed.strengths, 6, 300, true),
    weaknesses: normalizeStringArray(parsed.weaknesses, 6, 300, true),
    studyPlan,
    overallAdvice: clampBoundedString(
      parsed.overallAdvice,
      'Continue deliberate mock practice targeting your lowest-scoring competency.',
      1200,
      true
    ),
  };
}

export function normalizeLearnerOutput(
  parsed: unknown,
  safeTopic: string,
  sanitizeHttpsUrl: (raw: unknown) => string
): {
  title: string;
  lastUpdated: string;
  trends: string[];
  resources: { name: string; url: string }[];
  newQuestions: { question: string; concept: string }[];
} | null {
  if (!isPlainObject(parsed)) return null;
  const hasTitle = typeof parsed.title === 'string' && parsed.title.trim().length > 0;
  const hasTrends = Array.isArray(parsed.trends) && parsed.trends.length > 0;
  if (!hasTitle && !hasTrends) return null;

  const resources = Array.isArray(parsed.resources)
    ? parsed.resources
        .slice(0, 8)
        .filter((r): r is Record<string, unknown> => isPlainObject(r))
        .map((r) => ({
          name: clampBoundedString(r.name, 'Documentation', 140, false),
          url: sanitizeHttpsUrl(r.url),
        }))
    : [];

  const newQuestions = Array.isArray(parsed.newQuestions)
    ? parsed.newQuestions
        .slice(0, 8)
        .filter((q): q is Record<string, unknown> => isPlainObject(q))
        .map((q) => ({
          question: clampBoundedString(q.question, '', 400, true),
          concept: clampBoundedString(q.concept, 'Core Concept', 120, false),
        }))
        .filter((q) => q.question.length > 0)
    : [];

  return {
    title: clampBoundedString(parsed.title, safeTopic, 140, false),
    lastUpdated: clampBoundedString(
      parsed.lastUpdated,
      new Date().toLocaleDateString(),
      60,
      false
    ),
    trends: normalizeStringArray(parsed.trends, 8, 280, true),
    resources,
    newQuestions,
  };
}

export function normalizeHorizonDossierOutput(
  parsed: unknown,
  cleanTopic: string
): {
  topic: string;
  eraTitle: string;
  substrateShift: string;
  algorithmBreakthrough: string;
  applicationForm: string;
  humanAiSymbiosis: string;
  paradigmComparisons: { dimension: string; year2026: string; year5026: string }[];
  frontierInterviewQuestions: { question: string; whyItMatters: string }[];
} | null {
  if (!isPlainObject(parsed)) return null;
  const hasEra = typeof parsed.eraTitle === 'string' && parsed.eraTitle.trim().length > 0;
  const hasSubstrate =
    typeof parsed.substrateShift === 'string' && parsed.substrateShift.trim().length > 0;
  if (!hasEra && !hasSubstrate) return null;

  const paradigmComparisons = Array.isArray(parsed.paradigmComparisons)
    ? parsed.paradigmComparisons
        .slice(0, 6)
        .filter((c): c is Record<string, unknown> => isPlainObject(c))
        .map((c) => ({
          dimension: clampBoundedString(c.dimension, 'Dimension', 100, false),
          year2026: clampBoundedString(c.year2026, '', 360, true),
          year5026: clampBoundedString(c.year5026, '', 360, true),
        }))
        .filter((c) => c.year2026 || c.year5026)
    : [];

  const frontierInterviewQuestions = Array.isArray(parsed.frontierInterviewQuestions)
    ? parsed.frontierInterviewQuestions
        .slice(0, 6)
        .filter((q): q is Record<string, unknown> => isPlainObject(q))
        .map((q) => ({
          question: clampBoundedString(q.question, '', 500, true),
          whyItMatters: clampBoundedString(q.whyItMatters, '', 400, true),
        }))
        .filter((q) => q.question.length > 0)
    : [];

  return {
    topic: cleanTopic,
    eraTitle: clampBoundedString(
      parsed.eraTitle,
      `Year 5026 Projection · ${cleanTopic}`,
      180,
      false
    ),
    substrateShift: clampBoundedString(parsed.substrateShift, '', 1200, true),
    algorithmBreakthrough: clampBoundedString(
      parsed.algorithmBreakthrough,
      '',
      1200,
      true
    ),
    applicationForm: clampBoundedString(parsed.applicationForm, '', 1200, true),
    humanAiSymbiosis: clampBoundedString(parsed.humanAiSymbiosis, '', 1200, true),
    paradigmComparisons,
    frontierInterviewQuestions,
  };
}
