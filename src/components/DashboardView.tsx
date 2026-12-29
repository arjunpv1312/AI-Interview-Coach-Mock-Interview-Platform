import React, { useMemo, useId } from 'react';
import { ColorMode, InterviewConfig, User, ViewState } from '../types';
import {
  PlayCircle,
  BookOpen,
  Video,
  Target,
  Clock,
  Building,
  FileText,
  Lightbulb,
  Brain,
  Sparkles,
  Calendar as CalendarIcon,
  CheckCircle2,
  Upload,
  HelpCircle,
  Award,
  ArrowRight,
  BookmarkCheck,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Badges } from './Badges';
import { Logo } from './Logo';
import { CalendarWidget } from './CalendarWidget';
import { DailyGoalTracker } from './DailyGoalTracker';
import {
  buildRecommendedDrill,
  clampScore,
  computeCompetencyAverages,
  getEffectiveScoreHistory,
  getFirstDisplayName,
} from '../lib/prepAnalytics';

interface DashboardViewProps {
  user: User;
  colorMode?: ColorMode;
  onOpenGuide?: () => void;
  onNavigate: (view: ViewState) => void;
  onUpdateUser?: (props: Partial<User>) => void;
  onLaunchPrefill?: (prefill: Partial<InterviewConfig>) => void;
}

export function DashboardView({
  user,
  colorMode = 'dark',
  onOpenGuide,
  onNavigate,
  onUpdateUser,
  onLaunchPrefill,
}: DashboardViewProps) {
  const isDark = colorMode === 'dark';
  const prefersReducedMotion = Boolean(useReducedMotion());
  const headingId = useId();
  const recommendedHeadingId = useId();
  const competencyHeadingId = useId();
  const scoreChartHeadingId = useId();
  const toolsHeadingId = useId();
  const tipsHeadingId = useId();
  const scheduleHeadingId = useId();
  const rawGradientId = useId();
  const scoreGradientId = `score-grad-${rawGradientId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const focusRingClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black';

  const formatTimeSpent = (seconds?: number) => {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
      return '0m';
    }
    const wholeSeconds = Math.floor(seconds);
    const h = Math.floor(wholeSeconds / 3600);
    const m = Math.floor((wholeSeconds % 3600) / 60);
    if (h > 0) {
      if (m > 0) return `${h}h ${m}m`;
      return `${h}h`;
    }
    return `${m}m`;
  };

  const getRankInfo = (interviews: number) => {
    const safeInterviews =
      typeof interviews === 'number' && Number.isFinite(interviews) && interviews > 0
        ? Math.floor(interviews)
        : 0;
    if (safeInterviews < 5)
      return {
        level: 1,
        rank: 'Foundation',
        next: 'Practitioner',
        max: 5,
        current: safeInterviews,
        color: 'text-[#362f47] dark:text-[#d8d0ea]',
        bg: 'bg-violet-600',
      };
    if (safeInterviews < 13)
      return {
        level: 2,
        rank: 'Practitioner',
        next: 'Specialist',
        max: 13,
        current: safeInterviews,
        color: 'text-violet-700 dark:text-violet-400',
        bg: 'bg-violet-600',
      };
    if (safeInterviews < 20)
      return {
        level: 3,
        rank: 'Specialist',
        next: 'Principal',
        max: 20,
        current: safeInterviews,
        color: 'text-purple-700 dark:text-purple-400',
        bg: 'bg-purple-600',
      };
    if (safeInterviews < 50)
      return {
        level: 4,
        rank: 'Principal',
        next: 'Distinguished',
        max: 50,
        current: safeInterviews,
        color: 'text-violet-800 dark:text-violet-300',
        bg: 'bg-violet-500',
      };
    return {
      level: 5,
      rank: 'Distinguished',
      next: 'Fellow',
      max: 100,
      current: Math.min(safeInterviews, 100),
      color: 'text-emerald-700 dark:text-emerald-400',
      bg: 'bg-emerald-500',
    };
  };

  const safeTotalInterviews =
    typeof user.totalInterviews === 'number' &&
    Number.isFinite(user.totalInterviews) &&
    user.totalInterviews > 0
      ? Math.floor(user.totalInterviews)
      : 0;
  const rankInfo = getRankInfo(safeTotalInterviews);
  const rankPercent = Math.min(
    100,
    Math.max(0, Math.round((rankInfo.current / rankInfo.max) * 100))
  );
  const resume = user.resumeProfile;
  const resumeFileName =
    typeof resume?.fileName === 'string' && resume.fileName.trim()
      ? resume.fileName.trim()
      : 'Uploaded Resume';
  const resumeCandidateName =
    typeof resume?.candidateName === 'string' && resume.candidateName.trim()
      ? resume.candidateName.trim()
      : 'Candidate';
  const resumeSkillCount = Array.isArray(resume?.skills)
    ? resume.skills.length
    : 0;
  const resumeProjectCount = Array.isArray(resume?.projects)
    ? resume.projects.length
    : 0;
  const savedCount = Array.isArray(user.bookmarkedQuestionIds)
    ? user.bookmarkedQuestionIds.length
    : 0;
  const companiesCount = Array.isArray(user.companiesInterviewed)
    ? user.companiesInterviewed.filter(
        (company) => typeof company === 'string' && company.trim().length > 0
      ).length
    : 0;

  const effectiveScoreHistory = useMemo(
    () => getEffectiveScoreHistory(user),
    [user]
  );

  const chartData = useMemo(
    () =>
      (Array.isArray(effectiveScoreHistory) ? effectiveScoreHistory : []).map(
        (score, i) => ({
          name: `#${i + 1}`,
          score: clampScore(Number(score)),
        })
      ),
    [effectiveScoreHistory]
  );

  const chartSummary = useMemo(() => {
    if (chartData.length === 0) return 'No interview score history yet.';
    const scores = chartData.map((d) => d.score);
    const min = Math.min(...scores);
    const max = Math.max(...scores);
    const latest = scores[scores.length - 1];
    return `Score progression across ${chartData.length} session${chartData.length === 1 ? '' : 's'}. Latest score ${latest} percent, ranging from ${min} to ${max} percent.`;
  }, [chartData]);

  const competencyBreakdown = useMemo(
    () => computeCompetencyAverages(user.pastSessions),
    [user.pastSessions]
  );
  const recommendedDrill = useMemo(() => buildRecommendedDrill(user), [user]);

  const handleLaunch = (prefill: Partial<InterviewConfig>) => {
    if (onLaunchPrefill) {
      onLaunchPrefill(prefill);
    } else {
      onNavigate('setup');
    }
  };

  const drillCompany =
    typeof recommendedDrill?.prefill?.company === 'string' &&
    recommendedDrill.prefill.company.trim()
      ? recommendedDrill.prefill.company.trim()
      : '';
  const drillRole =
    typeof recommendedDrill?.prefill?.role === 'string' &&
    recommendedDrill.prefill.role.trim()
      ? recommendedDrill.prefill.role.trim()
      : '';
  const drillContextLabel = [drillCompany, drillRole].filter(Boolean).join(' · ');

  return (
    <section
      aria-labelledby={headingId}
      className="max-w-6xl mx-auto space-y-8 pb-8"
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6 pb-4 border-b border-[#e4ddf5] dark:border-[#26193f]">
        <div className="flex items-center gap-4 sm:gap-5 min-w-0">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border border-violet-300 dark:border-violet-500/35 overflow-hidden shrink-0">
            <Logo />
          </div>
          <div className="min-w-0">
            <h1
              id={headingId}
              className="text-2xl sm:text-3xl font-extrabold text-[#140f1f] dark:text-white tracking-tight [text-wrap:balance] break-words"
            >
              Welcome back,{' '}
              <span className="bg-clip-text text-transparent bg-gradient-to-r from-violet-700 to-purple-500 dark:from-violet-400 dark:to-purple-300">
                {getFirstDisplayName(user.fullName)}
              </span>
            </h1>
            <p className="text-[#5a5170] dark:text-[#a69cbe] mt-1 text-sm sm:text-base break-words">
              Launch a resume-grounded mock interview or inspect your readiness
              metrics.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className={`flex items-center gap-2 bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-[#f5f3ff] px-4 py-3 rounded-xl font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap ${focusRingClass}`}
            >
              <HelpCircle
                size={17}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>Platform Guide</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className={`flex items-center gap-2 amoled-btn-primary text-white px-6 py-3 rounded-xl font-bold text-sm transition-all cursor-pointer whitespace-nowrap ${focusRingClass}`}
          >
            <PlayCircle size={18} aria-hidden="true" className="shrink-0" />
            <span>Start Practice</span>
          </button>
        </div>
      </div>

      {/* Resume Profile Banner */}
      <div className="amoled-surface rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 min-w-0">
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-violet-100 dark:bg-violet-600/20 border border-violet-300 dark:border-violet-500/35 flex items-center justify-center text-violet-700 dark:text-violet-400 shrink-0">
            <FileText size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            {resume ? (
              <>
                <div className="flex items-start sm:items-center gap-2 text-sm font-bold text-[#140f1f] dark:text-white min-w-0">
                  <CheckCircle2
                    size={15}
                    aria-hidden="true"
                    className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0"
                  />
                  <span className="min-w-0 break-all sm:break-words">
                    Active Resume: {resumeFileName}
                  </span>
                </div>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5 break-words">
                  {resumeCandidateName} · {resumeSkillCount}{' '}
                  {resumeSkillCount === 1 ? 'skill' : 'skills'} ·{' '}
                  {resumeProjectCount}{' '}
                  {resumeProjectCount === 1 ? 'project' : 'projects'} ready for
                  tailored opening questions
                </p>
              </>
            ) : (
              <>
                <div className="text-sm font-bold text-[#140f1f] dark:text-white">
                  No Resume Uploaded Yet
                </div>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5 break-words">
                  Upload a PDF, DOCX, or TXT resume in Session Setup so the AI
                  starts with questions from your real projects.
                </p>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('setup')}
          className={`px-4 py-2 rounded-xl bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] border border-violet-400/50 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-2 transition-colors shrink-0 cursor-pointer whitespace-nowrap ${focusRingClass}`}
        >
          <Upload size={14} aria-hidden="true" />
          <span>{resume ? 'Manage Resume' : 'Upload Resume'}</span>
        </button>
      </div>

      {/* Progress & Goals */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : undefined}
          className="amoled-surface rounded-2xl p-6"
        >
          <div className="flex justify-between items-end mb-2">
            <div>
              <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-medium mb-1">
                Readiness Tier
              </div>
              <div className={`text-2xl font-bold ${rankInfo.color}`}>
                Tier {rankInfo.level}: {rankInfo.rank}
              </div>
            </div>
            <div className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] text-right tabular-nums">
              <span className="text-[#140f1f] dark:text-white font-bold font-mono">
                {rankInfo.current}
              </span>{' '}
              / {rankInfo.max} to {rankInfo.next}
            </div>
          </div>
          <div
            role="progressbar"
            aria-label={`Readiness Tier ${rankInfo.level}: ${rankInfo.rank}, ${rankInfo.current} of ${rankInfo.max} toward ${rankInfo.next}`}
            aria-valuenow={rankInfo.current}
            aria-valuemin={0}
            aria-valuemax={rankInfo.max}
            className="h-2.5 w-full bg-[#f3effb] dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-full overflow-hidden mt-4"
          >
            <div
              className={`h-full rounded-full ${
                prefersReducedMotion ? '' : 'transition-all duration-700'
              } ${rankInfo.bg}`}
              style={{ width: `${rankPercent}%` }}
            />
          </div>
        </motion.div>

        <DailyGoalTracker
          user={user}
          onUpdateGoal={(goal) => onUpdateUser?.({ dailyGoal: goal })}
        />
      </div>

      {/* Recommended Next Drill + Competency Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section
          aria-labelledby={recommendedHeadingId}
          className="lg:col-span-5 amoled-surface rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5 min-w-0"
        >
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-violet-700 dark:text-violet-400 flex items-center gap-1.5">
                <Sparkles size={14} aria-hidden="true" />
                <span>Recommended Next Drill</span>
              </span>
              <span className="text-[11px] font-mono text-[#5a5170] dark:text-[#a69cbe] tabular-nums">
                {recommendedDrill?.prefill?.difficulty || 'Medium'} ·{' '}
                {recommendedDrill?.prefill?.type || 'Technical'}
              </span>
            </div>
            <h2
              id={recommendedHeadingId}
              className="text-lg font-bold text-[#140f1f] dark:text-white leading-snug break-words"
            >
              {recommendedDrill?.title || 'Targeted Mock Session'}
            </h2>
            <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
              {recommendedDrill?.reason ||
                'Practice a balanced set of interview questions matched to your current readiness tier.'}
            </p>
            {drillContextLabel && (
              <div className="text-xs text-[#362f47] dark:text-[#d8d0ea] font-medium break-words">
                {drillContextLabel}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleLaunch(recommendedDrill?.prefill || {})}
            className={`w-full py-2.5 px-4 rounded-xl amoled-btn-primary text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${focusRingClass}`}
          >
            <span>Configure &amp; Launch Drill</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>

        <section
          aria-labelledby={competencyHeadingId}
          className="lg:col-span-7 amoled-surface rounded-2xl p-5 sm:p-6 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2
                id={competencyHeadingId}
                className="text-base font-bold text-[#140f1f] dark:text-white break-words"
              >
                Competency Breakdown
              </h2>
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5 tabular-nums break-words">
                {competencyBreakdown.sampleCount > 0
                  ? `Averaged across ${competencyBreakdown.sampleCount} scored session${competencyBreakdown.sampleCount === 1 ? '' : 's'}`
                  : 'Complete a scored mock interview to populate live rubric averages'}
              </p>
            </div>
            {competencyBreakdown.weakest && (
              <span className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-300 font-semibold break-words">
                Focus: {competencyBreakdown.weakest.label} ({competencyBreakdown.weakest.score}%)
              </span>
            )}
          </div>

          {competencyBreakdown.averages ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 pt-1">
              {[
                {
                  label: 'Technical Depth',
                  val: competencyBreakdown.averages.technicalDepth,
                },
                {
                  label: 'Resume Alignment',
                  val: competencyBreakdown.averages.resumeAlignment,
                },
                {
                  label: 'System Architecture',
                  val: competencyBreakdown.averages.systemArchitecture,
                },
                {
                  label: 'Communication',
                  val: competencyBreakdown.averages.communication,
                },
                {
                  label: 'Problem Solving',
                  val: competencyBreakdown.averages.problemSolving,
                },
              ].map((item) => {
                const clampedVal = clampScore(Number(item.val));
                return (
                  <div key={item.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#362f47] dark:text-[#d8d0ea]">
                        {item.label}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-violet-700 dark:text-violet-300">
                        {clampedVal}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${item.label}: ${clampedVal} percent`}
                      aria-valuenow={clampedVal}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 bg-[#f3effb] dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-full overflow-hidden"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-violet-600 to-purple-500 rounded-full"
                        style={{ width: `${clampedVal}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-white dark:bg-black/60 border border-dashed border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
              Once you finish your first interview, your scores across Technical
              Depth, Resume Alignment, System Architecture, Communication, and
              Problem Solving will track here automatically.
            </div>
          )}
        </section>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={
            <Video
              className="text-violet-700 dark:text-violet-400"
              size={20}
            />
          }
          title="Mock Interviews"
          value={safeTotalInterviews.toString()}
        />
        <StatCard
          icon={
            <Target
              className="text-purple-700 dark:text-purple-400"
              size={20}
            />
          }
          title="Average Score"
          value={
            safeTotalInterviews > 0 && Number.isFinite(user.averageScore)
              ? `${clampScore(user.averageScore)}%`
              : '—'
          }
        />
        <StatCard
          icon={
            <Clock
              className="text-emerald-700 dark:text-emerald-400"
              size={20}
            />
          }
          title="Time Practiced"
          value={formatTimeSpent(user.timeSpentSeconds)}
        />
        <StatCard
          icon={
            <Building
              className="text-violet-700 dark:text-violet-300"
              size={20}
            />
          }
          title="Companies"
          value={companiesCount.toString()}
        />
      </div>

      <Badges user={user} onNavigate={onNavigate} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Score Trajectory Chart */}
        <section
          aria-labelledby={scoreChartHeadingId}
          className="lg:col-span-2 amoled-surface rounded-2xl p-5 sm:p-6 flex flex-col min-w-0"
        >
          <h2
            id={scoreChartHeadingId}
            className="text-base font-bold text-[#140f1f] dark:text-white mb-5"
          >
            Score Progression
          </h2>
          <div className="flex-1 min-h-[250px] w-full relative">
            {chartData.length === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center border border-dashed border-[#e4ddf5] dark:border-[#26193f] rounded-xl text-[#5a5170] dark:text-[#a69cbe] bg-[#faf8ff] dark:bg-black/50 p-4 text-center">
                <Target
                  aria-hidden="true"
                  className="mb-2 text-violet-700 dark:text-violet-400"
                  size={28}
                />
                <p className="text-sm font-medium text-[#140f1f] dark:text-white">
                  No interview data yet
                </p>
                <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-1">
                  Complete a mock interview to track your score curve.
                </p>
              </div>
            ) : (
              <div
                role="img"
                aria-label={chartSummary}
                className="absolute inset-0"
              >
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient
                        id={scoreGradientId}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#8b5cf6"
                          stopOpacity={isDark ? 0.45 : 0.3}
                        />
                        <stop
                          offset="95%"
                          stopColor="#8b5cf6"
                          stopOpacity={0.0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDark ? '#26193f' : '#e4ddf5'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      stroke={isDark ? '#a69cbe' : '#5a5170'}
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke={isDark ? '#a69cbe' : '#5a5170'}
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, 100]}
                    />
                    <Tooltip
                      formatter={(value) => {
                        const num = Number(value);
                        return [
                          value != null && Number.isFinite(num)
                            ? `${clampScore(num)}%`
                            : '—',
                          'Score',
                        ];
                      }}
                      contentStyle={{
                        backgroundColor: isDark ? '#08050f' : '#ffffff',
                        border: isDark
                          ? '1px solid #26193f'
                          : '1px solid #e4ddf5',
                        borderRadius: '10px',
                        color: isDark ? '#f5f3ff' : '#140f1f',
                      }}
                      itemStyle={{
                        color: isDark ? '#c084fc' : '#6d28d9',
                        fontWeight: 'bold',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      isAnimationActive={!prefersReducedMotion}
                      stroke={isDark ? '#a855f7' : '#7c3aed'}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill={`url(#${scoreGradientId})`}
                      activeDot={{
                        r: 5,
                        fill: isDark ? '#c084fc' : '#6d28d9',
                        strokeWidth: 0,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        {/* Studio Tools & Shortcuts */}
        <div className="flex flex-col gap-6 min-w-0">
          <section
            aria-labelledby={toolsHeadingId}
            className="amoled-surface rounded-2xl p-5 sm:p-6 flex flex-col gap-3 min-w-0"
          >
            <h2
              id={toolsHeadingId}
              className="text-base font-bold text-[#140f1f] dark:text-white mb-1"
            >
              Focused Prep Tools
            </h2>

            <QuickActionBtn
              onClick={() => onNavigate('simulation')}
              icon={
                <Sparkles
                  size={18}
                  className="text-purple-700 dark:text-purple-400"
                />
              }
              title="AI Question Generator"
              subtitle="Generate role-calibrated mock sets"
            />
            <QuickActionBtn
              onClick={() => onNavigate('learner')}
              icon={
                <Brain
                  size={18}
                  className="text-violet-700 dark:text-violet-300"
                />
              }
              title="Auto-Learner Hub"
              subtitle="Build custom study guides & notes"
            />
            <QuickActionBtn
              onClick={() => onNavigate('bank')}
              icon={
                savedCount > 0 ? (
                  <BookmarkCheck
                    size={18}
                    className="text-emerald-700 dark:text-emerald-400"
                  />
                ) : (
                  <BookOpen
                    size={18}
                    className="text-emerald-700 dark:text-emerald-400"
                  />
                )
              }
              title={
                savedCount > 0
                  ? `Saved Questions (${savedCount})`
                  : 'Study Question Bank'
              }
              subtitle="Practice curated scenarios & hints"
            />
            <QuickActionBtn
              onClick={() => onNavigate('certificate')}
              icon={
                <Award
                  size={18}
                  className="text-violet-700 dark:text-violet-400"
                />
              }
              title="Achievement Certificates"
              subtitle="Verify & export milestone PNGs"
            />
          </section>

          <section
            aria-labelledby={tipsHeadingId}
            className="amoled-surface rounded-2xl p-5 sm:p-6 space-y-3 min-w-0"
          >
            <div className="flex items-center gap-2 text-violet-700 dark:text-violet-400">
              <Lightbulb size={18} aria-hidden="true" className="shrink-0" />
              <h2
                id={tipsHeadingId}
                className="text-base font-bold text-[#140f1f] dark:text-white"
              >
                Interview Strategy Tips
              </h2>
            </div>
            <div className="space-y-3 text-xs text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
              <p className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3">
                Anchor resume project answers in concrete bottlenecks, scale
                numbers, and why you rejected alternatives.
              </p>
              <p className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3">
                Think aloud before coding or designing—clarify constraints in
                the first 60 seconds.
              </p>
            </div>
          </section>
        </div>
      </div>

      <section aria-labelledby={scheduleHeadingId}>
        <h2
          id={scheduleHeadingId}
          className="text-lg font-bold text-[#140f1f] dark:text-white mb-4 flex items-center gap-2"
        >
          <CalendarIcon
            aria-hidden="true"
            className="text-violet-700 dark:text-violet-400 shrink-0"
            size={18}
          />
          <span>Interview Schedule</span>
        </h2>
        <CalendarWidget
          user={user}
          onNavigate={onNavigate}
          onUpdateUser={onUpdateUser}
          onLaunchSession={handleLaunch}
        />
      </section>
    </section>
  );
}

function QuickActionBtn({
  onClick,
  icon,
  title,
  subtitle,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="kinetic-card flex items-center gap-3 p-3.5 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black hover:bg-[#f3effb] dark:hover:bg-[#120b1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black transition-all text-left cursor-pointer min-w-0"
    >
      <div
        aria-hidden="true"
        className="p-2 rounded-lg bg-[#faf8ff] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] shrink-0"
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-[#140f1f] dark:text-white truncate">
          {title}
        </div>
        <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] truncate">
          {subtitle}
        </div>
      </div>
    </button>
  );
}

function StatCard({
  icon,
  title,
  value,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
}) {
  return (
    <div className="amoled-surface rounded-2xl p-5 flex items-center gap-4 min-w-0">
      <div
        aria-hidden="true"
        className="p-3 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl shrink-0"
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] font-medium break-words">
          {title}
        </div>
        <div className="text-2xl font-bold text-[#140f1f] dark:text-white mt-0.5 font-mono tabular-nums break-words">
          {value}
        </div>
      </div>
    </div>
  );
}
