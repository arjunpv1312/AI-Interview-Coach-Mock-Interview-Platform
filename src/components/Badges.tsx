import React, { useId, useMemo } from 'react';
import { User, ViewState } from '../types';
import {
  AchievementBadgeId,
  buildAchievementBadgesSummary,
} from '../lib/certificates';
import {
  Award,
  Star,
  Flame,
  Trophy,
  TrendingUp,
  CheckCircle2,
} from 'lucide-react';

interface BadgesProps {
  user: User;
  onNavigate: (view: ViewState) => void;
}

const BADGE_ICONS: Record<AchievementBadgeId, typeof Award> = {
  'first-interview': Star,
  'ten-sessions': Award,
  'seven-day-streak': Flame,
  'improvement-streak': TrendingUp,
  'top-performer': Trophy,
};

export function Badges({ user, onNavigate }: BadgesProps) {
  const headingId = useId();
  const { badges, hasUnlockedCertificate } = useMemo(() => {
    const summary = buildAchievementBadgesSummary(user);
    return {
      badges: Array.isArray(summary?.badges) ? summary.badges : [],
      hasUnlockedCertificate: Boolean(summary?.hasUnlockedCertificate),
    };
  }, [user]);

  return (
    <section
      aria-labelledby={headingId}
      className="amoled-surface rounded-2xl p-5 sm:p-6 w-full min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="shrink-0 p-2 bg-violet-100 dark:bg-violet-600/20 border border-violet-300 dark:border-violet-500/35 rounded-xl text-violet-700 dark:text-violet-400">
            <Award size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id={headingId}
              className="text-base font-bold text-[#140f1f] dark:text-white break-words"
            >
              Milestones &amp; Credentials
            </h2>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] break-words">
              Earned automatically from your encrypted interview history
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('certificate')}
          className="flex items-center gap-2 bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] text-violet-700 dark:text-violet-300 border border-violet-400/50 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
        >
          <Award size={15} aria-hidden="true" className="shrink-0" />
          <span>
            {hasUnlockedCertificate
              ? 'View Unlocked Certificates'
              : 'Certificate Milestones'}
          </span>
        </button>
      </div>

      {badges.length === 0 ? (
        <div className="rounded-xl border border-[#e4ddf5] dark:border-[#26193f] bg-[#faf8ff] dark:bg-black/60 p-6 text-center">
          <p className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
            Complete practice sessions to start tracking milestone badges.
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {badges.map((badge) => {
            const Icon = BADGE_ICONS[badge.id] ?? Award;
            const title = badge.title.trim() || 'Achievement Badge';
            const statusText =
              badge.statusText.trim() ||
              (badge.active ? 'Unlocked' : 'In progress');
            return (
              <li
                key={badge.id}
                className={`flex flex-col gap-3 p-4 rounded-xl border transition-colors min-w-0 ${
                  badge.active
                    ? 'bg-white dark:bg-black border-violet-500/45'
                    : 'bg-[#faf8ff] dark:bg-black/60 border-[#e4ddf5] dark:border-[#26193f]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className={`shrink-0 p-2.5 rounded-xl border ${
                      badge.active
                        ? 'bg-violet-100 dark:bg-violet-600/20 border-violet-300 dark:border-violet-500/35 text-violet-700 dark:text-violet-400'
                        : 'bg-white dark:bg-[#08050f] border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe]'
                    }`}
                  >
                    <Icon size={18} aria-hidden="true" />
                  </div>
                  <span
                    className={`text-xs font-mono tabular-nums flex items-center gap-1 min-w-0 break-words ${
                      badge.active
                        ? 'text-purple-700 dark:text-purple-400 font-semibold'
                        : 'text-[#5a5170] dark:text-[#a69cbe]'
                    }`}
                  >
                    {badge.active && (
                      <CheckCircle2
                        size={12}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                    )}
                    <span className="sr-only">
                      {badge.active ? 'Earned: ' : 'Not yet earned: '}
                    </span>
                    <span>{statusText}</span>
                  </span>
                </div>

                <div className="min-w-0">
                  <h3
                    className={`text-sm font-bold break-words ${
                      badge.active
                        ? 'text-[#140f1f] dark:text-white'
                        : 'text-[#362f47] dark:text-[#d8d0ea]'
                    }`}
                  >
                    {title}
                  </h3>
                  <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-1 leading-relaxed break-words">
                    {badge.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
