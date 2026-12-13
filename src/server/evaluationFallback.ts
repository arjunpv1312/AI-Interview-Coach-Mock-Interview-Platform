import { normalizeEvaluateOutput, type NormalizedEvaluationOutput } from '../lib/aiSchemas';
import { sanitizeForPrompt } from './payloadGuards';

export interface TranscriptTurnInput {
  role: 'interviewer' | 'candidate';
  text: string;
  scratchpad?: string;
  scratchpadMode?: 'code' | 'notes';
}

export interface DeterministicFallbackInput {
  company: string;
  role: string;
  roundType: string;
  difficulty: string;
  tier: number;
  tierLabel: string;
  quotaExceeded: boolean;
  resumeSkills?: string[];
  history: TranscriptTurnInput[];
}

export interface FallbackEvaluationResponse extends NormalizedEvaluationOutput {
  fallback: true;
  warning: string;
}

const TECHNICAL_SIGNALS = [
  'latency',
  'throughput',
  'cache',
  'caching',
  'redis',
  'index',
  'shard',
  'sharding',
  'partition',
  'replica',
  'replication',
  'consistent',
  'consistency',
  'idempoten',
  'queue',
  'kafka',
  'async',
  'backpressure',
  'complexity',
  'o(n)',
  'o(log',
  'o(1)',
  'mutex',
  'lock',
  'failover',
  'timeout',
  'retry',
  'backoff',
  'circuit breaker',
  'metric',
  'observability',
  'telemetry',
  'test',
  'rollback',
  'schema',
  'acid',
  'cap',
  'quorum',
  'rate limit',
  'token bucket',
  'database',
  'postgres',
  'sql',
  'api',
  'grpc',
  'http',
  'encrypt',
  'auth',
  'thread',
  'concurren',
  'memory',
];

const TRADEOFF_SIGNALS = [
  'trade-off',
  'tradeoff',
  'alternative',
  'instead',
  'bottleneck',
  'failure',
  'edge case',
  'constraint',
  'scale',
  'because',
  'however',
  'versus',
  'downside',
  'mitigat',
  'fallback',
];

const ARCHITECTURE_SIGNALS = [
  'service',
  'queue',
  'worker',
  'load balancer',
  'cdn',
  'shard',
  'partition',
  'replica',
  'cache',
  'database',
  'event',
  'stream',
  'storage',
  'gateway',
  'region',
  'availability',
  'durability',
];

const QUANTIFIER_REGEX = /\b\d+(?:\.\d+)?\s*(?:%|ms|s|sec|seconds|rps|qps|kb|mb|gb|tb|x|k|m)?\b/gi;

function countKeywordHits(textLower: string, keywords: string[]): number {
  let hits = 0;
  for (const kw of keywords) {
    if (textLower.includes(kw)) {
      hits += 1;
    }
  }
  return hits;
}

function clampScore(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function scoreSingleAnswer(
  answerText: string,
  scratchpadText: string,
  resumeSkillsLower: string[]
): {
  rating: number;
  techScore: number;
  archScore: number;
  commScore: number;
  problemScore: number;
  resumeScore: number;
  feedback: string;
} {
  const combined = `${answerText} ${scratchpadText}`.trim();
  const lower = combined.toLowerCase();
  const words = combined ? combined.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  const isLowEffortPhrase =
    wordCount <= 8 &&
    /\b(idk|don'?t know|no idea|pass|skip|not sure|none|n\/a|ok|yes|no)\b/i.test(
      lower
    );

  const techHits = countKeywordHits(lower, TECHNICAL_SIGNALS);
  const archHits = countKeywordHits(lower, ARCHITECTURE_SIGNALS);
  const tradeoffHits = countKeywordHits(lower, TRADEOFF_SIGNALS);
  const quantMatches = lower.match(QUANTIFIER_REGEX)?.length ?? 0;
  const resumeHits = resumeSkillsLower.filter(
    (skill) => skill.length >= 2 && lower.includes(skill)
  ).length;
  const hasScratchpad = scratchpadText.trim().length >= 20;

  // Communication scales with coherent length and structure up to a realistic cap
  let commScore = clampScore(
    18 + Math.min(48, wordCount * 0.95) + (tradeoffHits > 0 ? 12 : 0) + (quantMatches > 0 ? 8 : 0),
    12,
    92
  );
  let techScore = clampScore(
    15 +
      Math.min(35, wordCount * 0.45) +
      Math.min(32, techHits * 7) +
      (hasScratchpad ? 12 : 0),
    10,
    94
  );
  let archScore = clampScore(
    14 +
      Math.min(28, wordCount * 0.35) +
      Math.min(36, archHits * 8) +
      Math.min(14, tradeoffHits * 6),
    10,
    93
  );
  let problemScore = clampScore(
    15 +
      Math.min(30, wordCount * 0.4) +
      Math.min(28, tradeoffHits * 9) +
      Math.min(12, quantMatches * 4) +
      (hasScratchpad ? 10 : 0),
    10,
    93
  );
  const resumeScore =
    resumeSkillsLower.length > 0
      ? clampScore(25 + Math.min(40, wordCount * 0.4) + Math.min(30, resumeHits * 10), 15, 92)
      : clampScore((techScore + commScore) / 2, 15, 88);

  if (isLowEffortPhrase) {
    commScore = Math.min(commScore, 24);
    techScore = Math.min(techScore, 20);
    archScore = Math.min(archScore, 18);
    problemScore = Math.min(problemScore, 20);
  } else if (wordCount < 12 && !hasScratchpad) {
    commScore = Math.min(commScore, 48);
    techScore = Math.min(techScore, 45);
    archScore = Math.min(archScore, 42);
    problemScore = Math.min(problemScore, 44);
  }

  const rating = clampScore(
    techScore * 0.3 + commScore * 0.25 + problemScore * 0.25 + archScore * 0.2,
    8,
    93
  );

  const missing: string[] = [];
  if (quantMatches === 0) missing.push('concrete latency, scale, or impact numbers');
  if (tradeoffHits === 0) missing.push('explicit trade-offs or failure-mode reasoning');
  if (techHits < 2) missing.push('deeper technical specifics');

  const feedback = isLowEffortPhrase
    ? 'Response was too brief to demonstrate technical depth; structure your answer around constraints, implementation choices, and trade-offs.'
    : missing.length > 0
      ? `Add ${missing.join(' and ')} to strengthen this response.`
      : 'Solid structure with technical terminology, quantitative framing, and trade-off awareness.';

  return {
    rating,
    techScore,
    archScore,
    commScore,
    problemScore,
    resumeScore,
    feedback,
  };
}

export function buildDeterministicFallbackEvaluation(
  input: DeterministicFallbackInput
): FallbackEvaluationResponse {
  const company = sanitizeForPrompt(input.company, 80) || 'Target Company';
  const role = sanitizeForPrompt(input.role, 100) || 'Software Engineer';
  const roundType = sanitizeForPrompt(input.roundType, 40) || 'Technical';
  const resumeSkillsLower = (input.resumeSkills || [])
    .map((s) => (typeof s === 'string' ? s.trim().toLowerCase() : ''))
    .filter((s) => s.length >= 2)
    .slice(0, 30);

  const pairs: Array<{
    question: string;
    answer: string;
    scratchpad: string;
  }> = [];

  for (let i = 0; i < input.history.length; i++) {
    const msg = input.history[i];
    if (!msg) continue;
    if (msg.role === 'interviewer') {
      const next = input.history[i + 1];
      if (next && next.role === 'candidate') {
        const answer = (next.text || '').trim();
        const scratchpad = (next.scratchpad || '').trim();
        if (answer || scratchpad) {
          pairs.push({
            question: msg.text || `${roundType} Interview Question`,
            answer,
            scratchpad,
          });
        }
        i += 1;
      }
    } else if (msg.role === 'candidate') {
      const answer = (msg.text || '').trim();
      const scratchpad = (msg.scratchpad || '').trim();
      if (answer || scratchpad) {
        pairs.push({
          question: `${roundType} Response`,
          answer,
          scratchpad,
        });
      }
    }
  }

  const warning = input.quotaExceeded
    ? 'Live AI quota limit reached — scorecard computed by deterministic offline transcript analyzer. Retry once quota resets for deep model commentary.'
    : 'Live AI evaluation is temporarily unreachable — scorecard computed by deterministic offline transcript analyzer.';

  if (pairs.length === 0) {
    const emptyNormalized = normalizeEvaluateOutput({
      crackProbability: 'Needs Work',
      overallScore: 0,
      overallSummary: `No spoken or scratchpad candidate responses were recorded for this ${company} ${role} session, so a passing readiness score cannot be awarded.`,
      speakingSkills: 'No spoken candidate turns were captured during the session.',
      technicalSkills: 'No technical explanation or scratchpad code was submitted.',
      deepDive:
        'The transcript contained zero candidate turns. Complete at least one to two interview Q&A exchanges (via microphone, text input, or scratchpad) to receive an accurate rubric assessment.',
      skillScores: {
        technicalDepth: 0,
        resumeAlignment: 0,
        systemArchitecture: 0,
        communication: 0,
        problemSolving: 0,
      },
      questionReviews: [],
      improvements: [
        'Submit at least one complete spoken or typed answer before ending the session.',
        'Include scratchpad notes or code when walking through architecture or implementation questions.',
      ],
      studyTopics: [`${company} ${role} Core Patterns`, `${roundType} Interview Structure`],
    })!;

    return {
      ...emptyNormalized,
      fallback: true,
      warning,
    };
  }

  const scoredPairs = pairs.map((p) => ({
    ...p,
    metrics: scoreSingleAnswer(p.answer, p.scratchpad, resumeSkillsLower),
  }));

  const avg = (selector: (m: (typeof scoredPairs)[number]['metrics']) => number) =>
    clampScore(
      scoredPairs.reduce((sum, item) => sum + selector(item.metrics), 0) /
        scoredPairs.length
    );

  // Brief 1-turn sessions receive a conservative coverage cap so 1 short reply doesn't inflate final readiness
  const coverageFactor = pairs.length === 1 ? 0.88 : 1;

  const technicalDepth = clampScore(avg((m) => m.techScore) * coverageFactor);
  const resumeAlignment = clampScore(avg((m) => m.resumeScore) * coverageFactor);
  const systemArchitecture = clampScore(avg((m) => m.archScore) * coverageFactor);
  const communication = clampScore(avg((m) => m.commScore) * coverageFactor);
  const problemSolving = clampScore(avg((m) => m.problemScore) * coverageFactor);

  const overallScore = clampScore(
    technicalDepth * 0.25 +
      problemSolving * 0.25 +
      systemArchitecture * 0.2 +
      communication * 0.2 +
      resumeAlignment * 0.1
  );

  const crackProbability: 'Highly Likely' | 'Possible' | 'Needs Work' =
    overallScore >= 80
      ? 'Highly Likely'
      : overallScore >= 60
        ? 'Possible'
        : 'Needs Work';

  const questionReviews = scoredPairs.map((item) => {
    const combinedAnswer = item.scratchpad
      ? `${item.answer || '[Submitted via scratchpad]'}\n\n[Scratchpad]: ${item.scratchpad.slice(0, 450)}`
      : item.answer;
    const verdict: 'Strong' | 'Partial' | 'Needs Depth' =
      item.metrics.rating >= 80
        ? 'Strong'
        : item.metrics.rating >= 60
          ? 'Partial'
          : 'Needs Depth';
    return {
      question: item.question,
      candidateAnswer: combinedAnswer,
      rating: item.metrics.rating,
      verdict,
      feedback: item.metrics.feedback,
      idealAnswer: `For a Tier ${input.tier}/10 (${input.tierLabel}) ${company} ${role} bar, define clear constraints, justify the primary architecture/algorithmic choice against rejected alternatives, and state measurable latency/reliability bounds.`,
    };
  });

  const improvements: string[] = [];
  if (pairs.length < 3) {
    improvements.push(
      `Complete 3+ multi-turn follow-ups (recorded ${pairs.length}) to calibrate depth across edge cases.`
    );
  }
  if (technicalDepth < 72 || systemArchitecture < 72) {
    improvements.push(
      'Explain failure modes, concurrency bottlenecks, and storage/caching trade-offs in explicit detail.'
    );
  }
  if (communication < 72) {
    improvements.push(
      'Lead answers with a concise structural outline before walking through implementation details.'
    );
  }
  if (problemSolving < 75) {
    improvements.push(
      'Quantify constraints, complexity bounds, and rollback/testing safeguards while reasoning.'
    );
  }
  if (improvements.length < 2) {
    improvements.push(
      'Practice defending alternative designs under strict latency and partial-outage assumptions.'
    );
  }

  const normalized = normalizeEvaluateOutput({
    crackProbability,
    overallScore,
    overallSummary: `Offline transcript assessment across ${pairs.length} Q&A turn${pairs.length === 1 ? '' : 's'} for ${company} (${role}, Tier ${input.tier}/10) scored ${overallScore}/100 (${crackProbability}).`,
    speakingSkills:
      communication >= 75
        ? 'Responses were structured and detailed across the recorded turns.'
        : 'Some answers were brief; expand with clear step-by-step rationale and measurable outcomes.',
    technicalSkills:
      technicalDepth >= 75
        ? 'Demonstrated consistent engineering vocabulary and trade-off awareness in responses.'
        : 'Technical explanations would benefit from deeper implementation specifics, complexity analysis, and failure-handling detail.',
    deepDive: `Deterministic rubric evaluated ${pairs.length} candidate turn${pairs.length === 1 ? '' : 's'} calibrated to ${company} ${role} (${roundType}, Tier ${input.tier}/10). Communication scored ${communication}%, Technical Depth ${technicalDepth}%, System Architecture ${systemArchitecture}%, Problem Solving ${problemSolving}%, and Resume Alignment ${resumeAlignment}%. Retry live AI evaluation once service quota recovers for model-level line critiques.`,
    skillScores: {
      technicalDepth,
      resumeAlignment,
      systemArchitecture,
      communication,
      problemSolving,
    },
    questionReviews,
    improvements: improvements.slice(0, 5),
    studyTopics: [
      `${roundType} Trade-Off Analysis`,
      'Failure-Mode Recovery & Observability',
      `${company} ${role} Scalability Patterns`,
    ],
  })!;

  return {
    ...normalized,
    fallback: true,
    warning,
  };
}
