import React, { useEffect, useRef, useState } from 'react';
import { User, InterviewConfig, ViewState } from '../types';
import {
  Brain,
  ArrowLeft,
  Loader2,
  PlayCircle,
  Building2,
  Briefcase,
  FileText,
  Sliders,
  RefreshCw,
} from 'lucide-react';
import { COMPANIES, ROLES } from '../data';
import {
  getCompanyPlaybook,
  getLevelCalibration,
} from '../lib/interviewPlaybooks';
import { DifficultyOrchestrator } from '../lib/DifficultyOrchestrator';
import { apiFetch } from '../lib/sessionToken';
import {
  clampExperienceYears,
  normalizeFocusTopics,
} from '../lib/setupConfig';
import {
  buildSimulationCacheKey,
  engageSimulationCooldown,
  getCachedSimulation,
  getSimulationCooldownRemainingSeconds,
  parseSimulationRetryAfterSeconds,
  sanitizeSimulationQuestions,
  setCachedSimulation,
} from '../lib/simulationCache';

interface SimulationViewProps {
  user?: User | null;
  onNavigate: (view: ViewState) => void;
  onLaunchSession?: (prefill: Partial<InterviewConfig>) => void;
}

export function SimulationView({
  user,
  onNavigate,
  onLaunchSession,
}: SimulationViewProps) {
  const [config, setConfig] = useState({
    company: 'Google',
    role: 'Software Engineer',
    experience: clampExperienceYears(user?.resumeProfile?.yearsExperience, 3),
    difficulty: 'Medium' as 'Easy' | 'Medium' | 'Hard',
    useResume: Boolean(user?.resumeProfile),
  });
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [usedFallback, setUsedFallback] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getSimulationCooldownRemainingSeconds()
  );
  const [error, setError] = useState('');
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const isGeneratingRef = useRef(false);
  const isMountedRef = useRef(true);
  const isCooldownErrorRef = useRef(false);
  const userIdRef = useRef<string | undefined>(user?.id);

  const hasResume = Boolean(user?.resumeProfile);

  useEffect(() => {
    const accountChanged = userIdRef.current !== user?.id;
    if (accountChanged) {
      userIdRef.current = user?.id;
      setError('');
      setConfig((prev) => ({
        ...prev,
        experience: clampExperienceYears(user?.resumeProfile?.yearsExperience, 3),
        useResume: hasResume,
      }));
      return;
    }
    if (!hasResume) {
      setConfig((prev) => (prev.useResume ? { ...prev, useResume: false } : prev));
    }
  }, [hasResume, user?.id, user?.resumeProfile?.yearsExperience]);

  const cacheKey = buildSimulationCacheKey({
    userId: user?.id,
    company: config.company,
    role: config.role,
    experience: config.experience,
    difficulty: config.difficulty,
    useResume: config.useResume,
    resumeProfile: user?.resumeProfile,
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isGeneratingRef.current = false;
      requestIdRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    requestIdRef.current += 1;
    isGeneratingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    isCooldownErrorRef.current = false;
    setCooldownSeconds(getSimulationCooldownRemainingSeconds());

    const cached = getCachedSimulation(cacheKey);
    if (cached) {
      setQuestions(cached.questions);
      setFromCache(true);
      setUsedFallback(false);
      setError('');
    } else {
      setQuestions([]);
      setFromCache(false);
      setUsedFallback(false);
      setError('');
    }
  }, [cacheKey]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timerId = window.setInterval(() => {
      const remaining = getSimulationCooldownRemainingSeconds();
      setCooldownSeconds(remaining);
      if (remaining === 0 && isCooldownErrorRef.current) {
        isCooldownErrorRef.current = false;
        setError('');
      }
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [cooldownSeconds]);

  const playbook = getCompanyPlaybook(config.company);
  const calibration = getLevelCalibration(config.experience, config.difficulty);
  const orchestrated = DifficultyOrchestrator.orchestrate({
    company: config.company,
    role: config.role,
    experienceYears: config.experience,
    userDifficulty: config.difficulty,
  });

  const isFormValid = Boolean(config.company && config.role);

  const handleCancelGenerate = () => {
    if (!isGeneratingRef.current) return;
    requestIdRef.current += 1;
    isGeneratingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setStatusAnnouncement('Question generation canceled.');
  };

  const handleGenerate = async (forceRefresh = false) => {
    if (!isFormValid || loading || isGeneratingRef.current) return;

    if (!forceRefresh) {
      const cached = getCachedSimulation(cacheKey);
      if (cached) {
        setQuestions(cached.questions);
        setFromCache(true);
        setUsedFallback(false);
        setError('');
        setStatusAnnouncement(`Loaded ${cached.questions.length} cached interview questions.`);
        return;
      }
    }

    const activeCooldown = getSimulationCooldownRemainingSeconds();
    if (activeCooldown > 0) {
      isCooldownErrorRef.current = true;
      setCooldownSeconds(activeCooldown);
      setError(
        `Rate limit cooldown active. Please wait ${activeCooldown}s before generating again.`
      );
      return;
    }

    abortRef.current?.abort();
    const myRequestId = ++requestIdRef.current;
    const startedUserId = user?.id;
    const controller = new AbortController();
    abortRef.current = controller;
    isGeneratingRef.current = true;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 25000);

    isCooldownErrorRef.current = false;
    setLoading(true);
    setError('');
    setStatusAnnouncement('Generating interview questions.');
    try {
      const response = await apiFetch('/api/simulate-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company: config.company,
          role: config.role,
          experience: config.experience,
          difficulty: config.difficulty,
          resumeProfile: config.useResume ? user?.resumeProfile || null : null,
        }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (
        !isMountedRef.current ||
        requestIdRef.current !== myRequestId ||
        userIdRef.current !== startedUserId
      ) {
        return;
      }
      if (response.ok && Array.isArray(data?.questions)) {
        const sanitized = sanitizeSimulationQuestions(data.questions);
        if (sanitized.length === 0) {
          setError('The generator returned an empty prompt set. Please retry.');
          return;
        }
        const isFallback = Boolean(data?.fallback);
        setQuestions(sanitized);
        setFromCache(false);
        setUsedFallback(isFallback);
        setStatusAnnouncement(
          `Generated ${sanitized.length} interview ${sanitized.length === 1 ? 'question' : 'questions'}.`
        );
        setCachedSimulation(cacheKey, {
          questions: sanitized,
          difficultyTier:
            typeof data?.difficultyTier === 'number'
              ? data.difficultyTier
              : undefined,
          tierLabel:
            typeof data?.tierLabel === 'string' ? data.tierLabel : undefined,
          fallback: isFallback,
        });
      } else if (
        response.status === 429 ||
        (response.status === 503 && Boolean(data?.quotaExceeded))
      ) {
        const retrySeconds = engageSimulationCooldown(
          parseSimulationRetryAfterSeconds(
            response.headers.get('Retry-After'),
            data?.retryAfterSeconds,
            30
          )
        );
        isCooldownErrorRef.current = true;
        setCooldownSeconds(retrySeconds);
        setError(
          `AI quota cooldown active. Retry available in ${retrySeconds}s.`
        );
      } else {
        setError(data?.error || 'Failed to generate questions.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError' && !timedOut) return;
      if (
        isMountedRef.current &&
        requestIdRef.current === myRequestId &&
        userIdRef.current === startedUserId
      ) {
        setError(
          timedOut
            ? 'Question generation timed out. Please try again.'
            : 'Failed to connect to the question generator.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (requestIdRef.current === myRequestId) {
        isGeneratingRef.current = false;
      }
      if (
        isMountedRef.current &&
        requestIdRef.current === myRequestId &&
        userIdRef.current === startedUserId
      ) {
        setLoading(false);
      }
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusAnnouncement}
      </span>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            aria-label="Back to Dashboard"
            onClick={() => onNavigate('dashboard')}
            className="p-2.5 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 rounded-xl text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#140f1f] dark:text-white flex items-center gap-2.5">
              <Brain
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400"
                size={24}
              />
              <span>AI Question Simulation</span>
            </h1>
            <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
              Generate 5 targeted questions tailored to your role, experience,
              and uploaded resume.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left Config */}
        <div className="md:col-span-5 amoled-surface rounded-2xl p-6 space-y-5">
          <div className="space-y-2">
            <label
              htmlFor="sim-company"
              className="flex items-center gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
            >
              <Building2
                size={14}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400"
              />
              <span>Target Company</span>
            </label>
            <select
              id="sim-company"
              className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-white text-sm rounded-xl p-3 focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 outline-none cursor-pointer"
              value={config.company}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, company: e.target.value }))
              }
            >
              {COMPANIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="sim-role"
              className="flex items-center gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
            >
              <Briefcase
                size={14}
                aria-hidden="true"
                className="text-purple-700 dark:text-purple-400"
              />
              <span>Target Role</span>
            </label>
            <select
              id="sim-role"
              className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-white text-sm rounded-xl p-3 focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 outline-none cursor-pointer"
              value={config.role}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, role: e.target.value }))
              }
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]">
              <label
                htmlFor="sim-experience"
                className="flex items-center gap-2 cursor-pointer"
              >
                <Sliders
                  size={14}
                  aria-hidden="true"
                  className="text-violet-700 dark:text-violet-400"
                />
                <span>Experience Calibration</span>
              </label>
              <span className="font-mono tabular-nums text-violet-700 dark:text-violet-300">
                {calibration.yearsDisplay} · Tier {orchestrated.tier}/10
              </span>
            </div>
            <input
              id="sim-experience"
              type="range"
              min="0"
              max="25"
              aria-valuetext={`${calibration.yearsDisplay}, Tier ${orchestrated.tier} of 10`}
              value={config.experience}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  experience: clampExperienceYears(e.target.value, prev.experience),
                }))
              }
              className="w-full accent-violet-600 h-2 bg-[#ece5fb] dark:bg-[#1a112d] rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            />
            <div className="flex justify-between text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
              <span>0y Entry</span>
              <span>7y Senior</span>
              <span>12y Staff</span>
              <span>25+y Principal</span>
            </div>
          </div>

          <div className="space-y-2">
            <span
              id="sim-difficulty-label"
              className="block text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
            >
              Difficulty Calibration
            </span>
            <div
              role="group"
              aria-labelledby="sim-difficulty-label"
              className="grid grid-cols-3 gap-2"
            >
              {(['Easy', 'Medium', 'Hard'] as const).map((diff) => (
                <button
                  type="button"
                  key={diff}
                  aria-pressed={config.difficulty === diff}
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, difficulty: diff }))
                  }
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    config.difficulty === diff
                      ? diff === 'Easy'
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : diff === 'Medium'
                          ? 'bg-violet-600/15 border-violet-500 text-violet-800 dark:text-violet-300'
                          : 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300'
                      : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  {diff}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-1">
            <div className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">
              {playbook.company} · Tier {orchestrated.tier}/10 (
              {orchestrated.descriptor.label})
            </div>
            <p className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
              {orchestrated.descriptor.architecturalDepth}
            </p>
          </div>

          {user?.resumeProfile ? (
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] focus-within:border-violet-500 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText
                  size={16}
                  aria-hidden="true"
                  className="text-violet-700 dark:text-violet-400 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#140f1f] dark:text-white truncate">
                    Ground in Active Resume
                  </div>
                  <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] truncate">
                    {user.resumeProfile.fileName?.trim() || 'Active resume'}
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.useResume}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, useResume: e.target.checked }))
                }
                className="w-4 h-4 accent-violet-600 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded"
              />
            </label>
          ) : (
            <div className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-xs text-[#5a5170] dark:text-[#a69cbe]">
              Upload a resume in Session Setup to generate project-specific
              questions here.
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGenerate(false)}
            disabled={!isFormValid || loading || cooldownSeconds > 0}
            aria-busy={loading}
            className={`w-full py-3.5 rounded-xl flex justify-center items-center gap-2 text-sm font-bold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
              !isFormValid || loading || cooldownSeconds > 0
                ? 'bg-[#f4f0fb] dark:bg-[#140e24] text-[#5a5170] dark:text-[#a69cbe] border border-[#e4ddf5] dark:border-[#26193f] cursor-not-allowed'
                : 'amoled-btn-primary text-white'
            }`}
          >
            {loading ? (
              <>
                <Loader2 size={17} aria-hidden="true" className="animate-spin" />
                <span>Generating Prompt Set...</span>
              </>
            ) : cooldownSeconds > 0 ? (
              <span>Retry in {cooldownSeconds}s</span>
            ) : (
              <span>Generate 5 Questions</span>
            )}
          </button>

          {error && (
            <div
              role="alert"
              className="text-rose-700 dark:text-rose-300 text-xs bg-rose-500/10 border border-rose-500/30 p-3 rounded-xl"
            >
              {error}
            </div>
          )}
        </div>

        {/* Right Output */}
        <div className="md:col-span-7 amoled-surface rounded-2xl p-6 min-h-[420px] flex flex-col">
          {questions.length === 0 && !loading && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
              <Brain
                size={40}
                aria-hidden="true"
                className="mb-3 text-violet-700 dark:text-violet-400"
              />
              <p className="text-sm font-semibold text-[#362f47] dark:text-[#d8d0ea]">
                Ready to synthesize tailored questions
              </p>
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-1 max-w-sm">
                Select your target company and role on the left to produce 5
                focused interview prompts.
              </p>
            </div>
          )}

          {loading && (
            <div
              role="status"
              className="flex-1 flex flex-col items-center justify-center space-y-3 py-12"
            >
              <Loader2
                size={36}
                aria-hidden="true"
                className="animate-spin text-violet-700 dark:text-violet-400"
              />
              <p className="text-sm font-medium text-violet-700 dark:text-violet-300">
                Synthesizing interviewer prompt set...
              </p>
              <button
                type="button"
                onClick={handleCancelGenerate}
                className="mt-1 px-4 py-1.5 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-xs font-semibold text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                Cancel
              </button>
            </div>
          )}

          {questions.length > 0 && !loading && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#e4ddf5] dark:border-[#26193f]">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
                    Generated Prompt Set
                  </h2>
                  <p className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] mt-0.5 break-words">
                    {config.company} · {config.role}
                    {fromCache
                      ? ' · Cached locally'
                      : usedFallback
                        ? ' · Offline playbook fallback'
                        : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleGenerate(true)}
                  disabled={loading || cooldownSeconds > 0}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  <span>
                    {cooldownSeconds > 0
                      ? `Wait ${cooldownSeconds}s`
                      : 'Generate Fresh Set'}
                  </span>
                </button>
              </div>

              <div className="space-y-3">
                {questions.map((q, i) => (
                  <div
                    key={i}
                    className="bg-white dark:bg-black p-4 rounded-xl border border-[#e4ddf5] dark:border-[#26193f] space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono tabular-nums font-bold text-violet-700 dark:text-violet-400">
                        {String(i + 1).padStart(2, '0')}. Prompt
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchSession
                            ? onLaunchSession({
                                company: config.company,
                                role: config.role,
                                experience: config.experience,
                                difficulty: config.difficulty,
                                focusTopics: normalizeFocusTopics(q),
                              })
                            : onNavigate('setup')
                        }
                        className="text-xs font-semibold text-violet-700 dark:text-purple-400 hover:text-violet-900 dark:hover:text-purple-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                      >
                        Practice in Live Studio <span aria-hidden="true">→</span>
                      </button>
                    </div>
                    <p className="text-sm text-[#140f1f] dark:text-[#d8d0ea] leading-relaxed font-medium break-words">
                      {q}
                    </p>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  onLaunchSession
                    ? onLaunchSession({
                        company: config.company,
                        role: config.role,
                        experience: config.experience,
                        difficulty: config.difficulty,
                      })
                    : onNavigate('setup')
                }
                className="w-full py-3.5 amoled-btn-primary text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <PlayCircle size={18} aria-hidden="true" />
                <span>Launch Full Live Interview</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
