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
