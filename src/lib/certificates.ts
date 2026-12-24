import { User } from '../types';
import {
  clampScore,
  getEffectivePracticeStreak,
  getEffectiveScoreHistory,
} from './prepAnalytics';

export interface CertificateMilestone {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  isUnlocked: boolean;
  progress: string;
  progressPercent: number;
}

export function resolveCertificateRecipientName(
  fullName?: string | null
): string {
  if (typeof fullName !== 'string') return 'Candidate';
  const cleaned = fullName.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Candidate';
}

export function formatCertificateIssueDate(date: Date = new Date()): string {
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return safeDate.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function safeNonNegativeCount(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

function toProgressPercent(current: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((current / target) * 100)));
}

export function buildCertificateMilestones(
  user: Pick<User, 'totalInterviews' | 'scoreHistory' | 'pastSessions' | 'loginStreak'>,
  referenceDate: Date = new Date()
): CertificateMilestone[] {
  const totalInterviews = safeNonNegativeCount(user.totalInterviews);
  const scores = getEffectiveScoreHistory(user).map((score) =>
    clampScore(Math.round(score))
  );
  const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
  const streak = getEffectivePracticeStreak(user, referenceDate);

  return [
    {
      id: 'dedicated-13',
      title: 'Dedicated Candidate',
      subtitle: 'Completed 13 Interviews',
      description:
        'Awarded for sustained commitment to mastering technical and architectural interviews through consistent mock practice.',
      isUnlocked: totalInterviews >= 13,
      progress: `${totalInterviews}/13`,
      progressPercent: toProgressPercent(totalInterviews, 13),
    },
    {
      id: 'master-20',
      title: 'Master Interviewee',
      subtitle: 'Completed 20 Interviews',
      description:
        'An executive milestone recognizing deep readiness across system design, coding depth, and structured communication.',
      isUnlocked: totalInterviews >= 20,
      progress: `${totalInterviews}/20`,
      progressPercent: toProgressPercent(totalInterviews, 20),
    },
    {
      id: 'top-performer',
      title: 'Top Performer',
      subtitle: 'Achieved a Score of 90+',
      description:
        'Recognizes outstanding technical proficiency, resume storytelling clarity, and bar-raiser readiness in a scored round.',
      isUnlocked: highestScore >= 90,
      progress: `High Score: ${highestScore}`,
      progressPercent: toProgressPercent(highestScore, 90),
    },
    {
      id: 'streak-7',
      title: 'Consistency Champion',
      subtitle: '7-Day Practice Streak',
      description:
        'Awarded for disciplined daily execution across seven consecutive calendar days.',
      isUnlocked: streak >= 7,
      progress: `${streak}/7`,
      progressPercent: toProgressPercent(streak, 7),
    },
  ];
}

export type AchievementBadgeId =
  | 'first-interview'
  | 'ten-sessions'
  | 'seven-day-streak'
  | 'improvement-streak'
  | 'top-performer';

export interface AchievementBadge {
  id: AchievementBadgeId;
  title: string;
  description: string;
  active: boolean;
  statusText: string;
}

export interface AchievementBadgesSummary {
  badges: AchievementBadge[];
  hasUnlockedCertificate: boolean;
}

export function buildAchievementBadgesSummary(
  user: Pick<User, 'totalInterviews' | 'scoreHistory' | 'pastSessions' | 'loginStreak'>,
  referenceDate: Date = new Date()
): AchievementBadgesSummary {
  const totalInterviews = safeNonNegativeCount(user.totalInterviews);
  const scores = getEffectiveScoreHistory(user).map((score) =>
    clampScore(Math.round(score))
  );
  const streak = safeNonNegativeCount(
    getEffectivePracticeStreak(user, referenceDate)
  );
  const hasImprovementStreak =
    scores.length >= 2 && scores[scores.length - 1] > scores[scores.length - 2];
  const isTopPerformer = scores.some((score) => score >= 90);
  const hasUnlockedCertificate = buildCertificateMilestones(
    user,
    referenceDate
  ).some((milestone) => milestone.isUnlocked);

  const badges: AchievementBadge[] = [
    {
      id: 'first-interview',
      title: 'First Benchmark',
      description: 'Complete your first interview session',
      active: totalInterviews > 0,
      statusText: totalInterviews > 0 ? 'Unlocked' : '0/1',
    },
    {
      id: 'ten-sessions',
      title: 'Ten Rounds',
      description: 'Complete 10 interview sessions',
      active: totalInterviews >= 10,
      statusText: totalInterviews >= 10 ? 'Unlocked' : `${totalInterviews}/10`,
    },
    {
      id: 'seven-day-streak',
      title: '7-Day Streak',
      description: 'Practice across 7 consecutive calendar days',
      active: streak >= 7,
      statusText: streak >= 7 ? 'Unlocked' : `${streak}/7`,
    },
    {
      id: 'improvement-streak',
      title: 'Upward Trajectory',
      description: 'Surpass your previous session score',
      active: hasImprovementStreak,
      statusText: hasImprovementStreak ? 'Unlocked' : 'Pending',
    },
    {
      id: 'top-performer',
      title: 'Top Percentile',
      description: 'Achieve a score of 90+ in a round',
      active: isTopPerformer,
      statusText: isTopPerformer ? 'Unlocked' : '90+ Target',
    },
  ];

  return {
    badges,
    hasUnlockedCertificate,
  };
}

