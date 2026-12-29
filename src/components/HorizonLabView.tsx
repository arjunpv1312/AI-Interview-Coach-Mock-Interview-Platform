import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { InterviewConfig, User, ViewState } from '../types';
import {
  ALGORITHM_EVOLUTION_CASES,
  CURRENT_2026_TRACKS,
  FRONTIER_5026_TRACKS,
  HORIZON_5026_PILLARS,
} from '../data/horizon5026';
import {
  ChronosDirection,
  QuantumChronosTransition,
} from './QuantumChronosTransition';
import { TemporalDatabaseD3 } from './TemporalDatabaseD3';
import { apiFetch } from '../lib/sessionToken';
import {
  getNextMenuFocusIndex,
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import {
  HorizonDossier,
  buildHorizonCacheKey,
  engageHorizonCooldown,
  getCachedHorizonDossier,
  getHorizonCooldownRemainingSeconds,
  parseHorizonRetryAfterSeconds,
  sanitizeHorizonDossier,
  setCachedHorizonDossier,
} from '../lib/horizonCache';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Cpu,
  Database,
  Layers,
  Loader2,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface HorizonLabViewProps {
  user?: User | null;
  onNavigate: (view: ViewState) => void;
  onLaunchTrack: (prefill: Partial<InterviewConfig>) => void;
}

type HorizonTabId = 'pillars' | 'temporal' | 'algorithms' | 'dossier';
type EraMode = '2026' | '5026';

const MAX_RESEARCH_TOPIC_CHARS = 120;

const HORIZON_TABS: Array<{ id: HorizonTabId; label: string }> = [
  { id: 'pillars', label: '5-Pillar 3,000-Year Research' },
  { id: 'temporal', label: 'Temporal Database (D3)' },
  { id: 'algorithms', label: 'Algorithmic Evolution Lab' },
  { id: 'dossier', label: 'Era Interview Modules & Dossier' },
];

const QUICK_TOPICS = [
  'Life of an Application in 5026',
  'Ephemeral Semantic Web',
  'Reversible Optical Compute',
  'Self-Healing AI Meshes',
  'Zero-Knowledge Identity',
];

export function HorizonLabView({
  user,
  onNavigate,
  onLaunchTrack,
}: HorizonLabViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<HorizonTabId>('pillars');
  const [eraMode, setEraMode] = useState<EraMode>('5026');
  const [chronosState, setChronosState] = useState<{
    triggerKey: number;
    direction: ChronosDirection;
    label?: string;
  }>({
    triggerKey: 1,
    direction: 'forward',
    label: 'Quantum Chronos · Entering Year 5026 Horizon Lab',
  });

  const [selectedPillarId, setSelectedPillarId] = useState(
    HORIZON_5026_PILLARS[3]?.id ?? HORIZON_5026_PILLARS[0].id
  );
  const [selectedAlgoId, setSelectedAlgoId] = useState(
    ALGORITHM_EVOLUTION_CASES[0].id
  );

  const [researchTopic, setResearchTopic] = useState(
    'Life of an Application in 5026'
  );
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);
  const [dossier, setDossier] = useState<HorizonDossier | null>(null);
  const [dossierFromCache, setDossierFromCache] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getHorizonCooldownRemainingSeconds()
  );
  const dossierAbortRef = useRef<AbortController | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const dossierRequestIdRef = useRef(0);
  const isCooldownErrorRef = useRef(false);
  const isMountedRef = useRef(true);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasTrimmedTopic = researchTopic.trim().length > 0;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      dossierAbortRef.current?.abort();
      dossierAbortRef.current = null;
      inFlightKeyRef.current = null;
    };
  }, []);

  useEffect(() => {
    dossierAbortRef.current?.abort();
    dossierAbortRef.current = null;
    inFlightKeyRef.current = null;
    dossierRequestIdRef.current += 1;
    isCooldownErrorRef.current = false;
    setCooldownSeconds(getHorizonCooldownRemainingSeconds());
    setLoadingDossier(false);
    setDossierError(null);
    setDossier(null);
    setDossierFromCache(false);
    setStatusMessage('');
  }, [user?.id]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timerId = window.setInterval(() => {
      const remaining = getHorizonCooldownRemainingSeconds();
      setCooldownSeconds(remaining);
      if (remaining <= 0 && isCooldownErrorRef.current) {
        isCooldownErrorRef.current = false;
        setDossierError(null);
      }
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [cooldownSeconds]);

  const selectedPillar =
    HORIZON_5026_PILLARS.find((p) => p.id === selectedPillarId) ||
    HORIZON_5026_PILLARS[0];

  const selectedAlgo =
    ALGORITHM_EVOLUTION_CASES.find((a) => a.id === selectedAlgoId) ||
    ALGORITHM_EVOLUTION_CASES[0];

  const handleSwitchEra = (nextEra: EraMode) => {
    if (nextEra === eraMode) return;
    setEraMode(nextEra);
    setChronosState((prev) => ({
      triggerKey: prev.triggerKey + 1,
      direction: nextEra === '5026' ? 'forward' : 'rewind',
      label:
        nextEra === '5026'
          ? 'Quantum Chronos · Warping +3,000 Years Ahead'
          : 'Quantum Chronos · Shifting to 2026 Classical Baseline',
    }));
  };

  const activeTracks =
    eraMode === '5026' ? FRONTIER_5026_TRACKS : CURRENT_2026_TRACKS;

  const synthesizeDossier = async (
    topicOverride?: string,
    forceRefresh = false
  ) => {
    const query = (topicOverride ?? researchTopic)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_RESEARCH_TOPIC_CHARS);
    if (!query) return;
    setResearchTopic(query);
    setActiveTab('dossier');
    if (eraMode !== '5026') {
      handleSwitchEra('5026');
    }

    const cacheKey = buildHorizonCacheKey(user?.id, query);
    if (!forceRefresh) {
      const cached = getCachedHorizonDossier(cacheKey);
      if (cached) {
        dossierAbortRef.current?.abort();
        dossierAbortRef.current = null;
        inFlightKeyRef.current = null;
        dossierRequestIdRef.current += 1;
        isCooldownErrorRef.current = false;
        setLoadingDossier(false);
        setDossierError(null);
        setDossier(cached.dossier);
        setDossierFromCache(true);
        setStatusMessage(`Loaded cached research dossier for ${query}.`);
        return;
      }
    }

    const activeCooldown = getHorizonCooldownRemainingSeconds();
    if (activeCooldown > 0) {
      isCooldownErrorRef.current = true;
      setCooldownSeconds(activeCooldown);
      setDossierFromCache(false);
      setDossierError(
        `AI quota cooldown active. Please retry in ${activeCooldown}s.`
      );
      setStatusMessage(`Cooldown active. Retry available in ${activeCooldown} seconds.`);
      return;
    }

    const flightKey = `${cacheKey}:${forceRefresh ? 'refresh' : 'load'}`;
    if (inFlightKeyRef.current === flightKey && dossierAbortRef.current) {
      return;
    }

    dossierAbortRef.current?.abort();
    const myRequestId = ++dossierRequestIdRef.current;
    const controller = new AbortController();
    dossierAbortRef.current = controller;
    inFlightKeyRef.current = flightKey;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 25000);

    isCooldownErrorRef.current = false;
    setLoadingDossier(true);
    setDossierError(null);
    setDossierFromCache(false);
    setStatusMessage(`Synthesizing Year 5026 dossier for ${query}.`);
    try {
      const res = await apiFetch('/api/horizon-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: query }),
        signal: controller.signal,
      });
      if (
        !isMountedRef.current ||
        dossierRequestIdRef.current !== myRequestId
      ) {
        return;
      }
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        if (
          res.status === 429 ||
          (res.status === 503 && Boolean(errPayload?.quotaExceeded))
        ) {
          const retrySeconds = engageHorizonCooldown(
            parseHorizonRetryAfterSeconds(
              res.headers.get('Retry-After'),
              errPayload?.retryAfterSeconds,
              30
            )
          );
          isCooldownErrorRef.current = true;
          setCooldownSeconds(retrySeconds);
          throw new Error(
            `AI quota cooldown active. Retry available in ${retrySeconds}s.`
          );
        }
        throw new Error(
          errPayload?.error || 'Failed to synthesize Year 5026 dossier.'
        );
      }
      const rawPayload = await res.json().catch(() => null);
      const data = sanitizeHorizonDossier(rawPayload, query);
      if (!data) {
        throw new Error(
          'Received an incomplete Year 5026 dossier. Please try again.'
        );
      }
      if (isMountedRef.current && dossierRequestIdRef.current === myRequestId) {
        setCachedHorizonDossier(cacheKey, data);
        setDossier(data);
        setDossierFromCache(false);
        setStatusMessage(`Loaded Year 5026 research dossier for ${query}.`);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError' && !timedOut) return;
      if (isMountedRef.current && dossierRequestIdRef.current === myRequestId) {
        const message = timedOut
          ? 'Research synthesis timed out. Please retry or explore the curated research pillars below.'
          : err instanceof Error && err.message
            ? err.message
            : 'Unable to synthesize a custom Year 5026 dossier right now. Explore the curated research pillars and interview modules below.';
        setDossierError(message);
        setStatusMessage(message);
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (dossierAbortRef.current === controller) {
        dossierAbortRef.current = null;
        inFlightKeyRef.current = null;
      }
      if (isMountedRef.current && dossierRequestIdRef.current === myRequestId) {
        setLoadingDossier(false);
      }
    }
  };

  const handleCancelDossier = useCallback(() => {
    dossierAbortRef.current?.abort();
    dossierAbortRef.current = null;
    inFlightKeyRef.current = null;
    dossierRequestIdRef.current += 1;
    setLoadingDossier(false);
    setStatusMessage('Research synthesis canceled.');
  }, []);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.nativeEvent.repeat ||
      isComposingShortcutEvent(e.nativeEvent) ||
      hasSystemModifierKey(e.nativeEvent)
    ) {
      return;
    }
    if (
      e.key !== 'ArrowRight' &&
      e.key !== 'ArrowLeft' &&
      e.key !== 'Home' &&
      e.key !== 'End'
    ) {
      return;
    }
    const mappedKey =
      e.key === 'ArrowRight'
        ? 'ArrowDown'
        : e.key === 'ArrowLeft'
          ? 'ArrowUp'
          : e.key;
    const currentIndex = HORIZON_TABS.findIndex((tab) => tab.id === activeTab);
    const nextIndex = getNextMenuFocusIndex(
      currentIndex,
      mappedKey,
      HORIZON_TABS.length
    );
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTab = HORIZON_TABS[nextIndex];
    setActiveTab(nextTab.id);
    const btn = tabRefs.current[nextIndex];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const temporalStageMotion = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, scale: 0.985, filter: 'blur(5px)' },
        animate: { opacity: 1, scale: 1, filter: 'blur(0px)' },
        exit: { opacity: 0, scale: 1.015, filter: 'blur(4px)' },
        transition: { duration: 0.32, ease: [0.16, 1, 0.3, 1] as const },
      };

  const safeBreakthroughs = Array.isArray(selectedPillar.keyBreakthroughs)
    ? selectedPillar.keyBreakthroughs.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      )
    : [];

  const safeComparisons = Array.isArray(dossier?.paradigmComparisons)
    ? dossier.paradigmComparisons.filter(
        (row) => row && typeof row === 'object' && row.dimension
      )
    : [];

  const safeFrontierQuestions = Array.isArray(dossier?.frontierInterviewQuestions)
    ? dossier.frontierInterviewQuestions.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof item.question === 'string' &&
          item.question.trim().length > 0
      )
    : [];

  const dossierSummaryCards = dossier
    ? [
        { label: 'Compute Substrate Shift', text: dossier.substrateShift },
        { label: 'Algorithmic Breakthrough', text: dossier.algorithmBreakthrough },
        { label: 'Life of an Application / Website', text: dossier.applicationForm },
        { label: 'Human–AI Symbiosis & Custody', text: dossier.humanAiSymbiosis },
      ].filter(
        (card) => typeof card.text === 'string' && card.text.trim().length > 0
      )
    : [];

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 relative">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>

      {/* Quantum Chronos Particle Distortion Overlay */}
      <QuantumChronosTransition
        triggerKey={chronosState.triggerKey}
        direction={chronosState.direction}
        label={chronosState.label}
      />

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            aria-label="Back to Dashboard"
            onClick={() => onNavigate('dashboard')}
            className="p-2.5 bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 rounded-xl text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#140f1f] dark:text-white flex items-center gap-2.5 break-words">
              <Sparkles
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
                size={24}
              />
              <span>Year 5026 Horizon Lab</span>
            </h1>
            <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
              Researching post-silicon applications, ephemeral semantic
              interfaces, and sub-linear algorithms across a 3,000-year delta.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
          {/* Interactive Era Lens Switcher */}
          <div
            role="group"
            aria-label="Switch interview era lens"
            className="inline-flex items-center p-1 rounded-xl bg-[#faf8ff] dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f]"
          >
            <button
              type="button"
              aria-pressed={eraMode === '2026'}
              onClick={() => handleSwitchEra('2026')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                eraMode === '2026'
                  ? 'amoled-btn-primary text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              <Clock size={13} aria-hidden="true" />
              <span>2026 Current</span>
            </button>
            <button
              type="button"
              aria-pressed={eraMode === '5026'}
              onClick={() => handleSwitchEra('5026')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                eraMode === '5026'
                  ? 'amoled-btn-primary text-white'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
              }`}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>5026 Horizon</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void synthesizeDossier()}
            disabled={loadingDossier || cooldownSeconds > 0 || !hasTrimmedTopic}
            className="amoled-btn-primary text-white px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            {loadingDossier ? (
              <Loader2 size={15} aria-hidden="true" className="animate-spin" />
            ) : (
              <Zap size={15} aria-hidden="true" />
            )}
            <span>
              {cooldownSeconds > 0
                ? `Retry in ${cooldownSeconds}s`
                : 'Synthesize Dossier'}
            </span>
          </button>
        </div>
      </div>

      {/* Research Synthesizer Bar */}
      <div className="amoled-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 min-w-0">
            <Search
              size={18}
              aria-hidden="true"
              className="absolute left-4 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe]"
            />
            <input
              type="text"
              maxLength={MAX_RESEARCH_TOPIC_CHARS}
              aria-label="Topic to research 3,000 years ahead"
              value={researchTopic}
              onChange={(e) => setResearchTopic(e.target.value)}
              onKeyDown={(e) => {
                if (isComposingShortcutEvent(e.nativeEvent)) return;
                if (e.key === 'Escape' && researchTopic) {
                  e.stopPropagation();
                  setResearchTopic('');
                  return;
                }
                if (
                  e.key === 'Enter' &&
                  !e.nativeEvent.repeat &&
                  !hasSystemModifierKey(e.nativeEvent) &&
                  !loadingDossier &&
                  cooldownSeconds <= 0 &&
                  hasTrimmedTopic
                ) {
                  e.preventDefault();
                  void synthesizeDossier();
                }
              }}
              placeholder="Research any domain in Year 5026 (e.g. Zero-Knowledge Identity, Photonic Routing, Ephemeral Web)..."
              className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl py-3 pl-11 pr-4 text-sm text-[#140f1f] dark:text-white placeholder:text-[#5a5170] dark:placeholder:text-[#a69cbe] focus:outline-none focus:border-violet-500 focus-visible:ring-2 focus-visible:ring-violet-500 transition-colors"
            />
          </div>
          <button
            type="button"
            onClick={() => void synthesizeDossier()}
            disabled={loadingDossier || cooldownSeconds > 0 || !hasTrimmedTopic}
            className="amoled-btn-primary text-white px-6 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shrink-0 cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
          >
            {loadingDossier ? (
              <Loader2 size={16} aria-hidden="true" className="animate-spin" />
            ) : (
              <Sparkles size={16} aria-hidden="true" />
            )}
            <span>
              {loadingDossier
                ? 'Researching...'
                : cooldownSeconds > 0
                  ? `Wait ${cooldownSeconds}s`
                  : 'Run Research'}
            </span>
          </button>
        </div>

        <div
          role="group"
          aria-label="Horizon quick research queries"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs text-[#5a5170] dark:text-[#a69cbe] mr-1">
            Horizon queries:
          </span>
          {QUICK_TOPICS.map((qt) => {
            const isSelected = researchTopic.trim().toLowerCase() === qt.toLowerCase();
            return (
              <button
                key={qt}
                type="button"
                aria-pressed={isSelected}
                onClick={() => void synthesizeDossier(qt)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  isSelected
                    ? 'bg-violet-600/15 border-violet-500 text-violet-700 dark:text-violet-300'
                    : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                {qt}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4ddf5] dark:border-[#26193f] pb-3">
        <div
          role="tablist"
          aria-label="Year 5026 research sections"
          onKeyDown={handleTabKeyDown}
          className="flex flex-wrap items-center gap-2"
        >
          {HORIZON_TABS.map((tab, idx) => {
            const active = activeTab === tab.id;
            const icon =
              tab.id === 'pillars' ? (
                <Layers size={15} aria-hidden="true" />
              ) : tab.id === 'temporal' ? (
                <Database size={15} aria-hidden="true" />
              ) : tab.id === 'algorithms' ? (
                <Cpu size={15} aria-hidden="true" />
              ) : (
                <ShieldCheck size={15} aria-hidden="true" />
              );
            return (
              <button
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                key={tab.id}
                id={`${baseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`${baseId}-panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  active
                    ? 'amoled-btn-primary text-white'
                    : 'bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                {icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="text-xs font-mono tabular-nums text-[#5a5170] dark:text-[#a69cbe]">
          Active Temporal Frame · Year {eraMode}
        </div>
      </div>

      {/* Temporal Stage with Motion Distortion Across Era & Module Transitions */}
      <AnimatePresence mode="wait">
        {activeTab === 'pillars' && (
          <motion.div
            id={`${baseId}-panel-pillars`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-pillars`}
            tabIndex={0}
            key={`pillars-${eraMode}`}
            {...temporalStageMotion}
            className="space-y-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Pillar Selector */}
              <div className="lg:col-span-5 space-y-3">
                {HORIZON_5026_PILLARS.map((pillar) => {
                  const active = pillar.id === selectedPillar.id;
                  return (
                    <button
                      key={pillar.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedPillarId(pillar.id)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer kinetic-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                        active
                          ? 'bg-violet-600/12 border-violet-500 shadow-lg shadow-violet-500/10'
                          : 'amoled-surface'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-violet-700 dark:text-violet-400 mb-1">
                        <span>Horizon {pillar.eraCode}</span>
                        <span>2026 → 5026</span>
                      </div>
                      <div className="text-sm font-bold text-[#140f1f] dark:text-white break-words">
                        {pillar.title}
                      </div>
                      <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-1 break-words">
                        {pillar.horizonShift}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Active Pillar Dossier */}
              <div className="lg:col-span-7 amoled-surface rounded-2xl p-6 sm:p-7 space-y-6 min-w-0">
                <div className="space-y-2 border-b border-[#e4ddf5] dark:border-[#26193f] pb-5">
                  <div className="text-xs font-mono font-semibold text-violet-700 dark:text-violet-400 break-words">
                    Pillar {selectedPillar.eraCode} ·{' '}
                    {selectedPillar.horizonShift}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-[#140f1f] dark:text-white break-words">
                    {selectedPillar.title}
                  </h2>
                  <p className="text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                    {selectedPillar.summary}
                  </p>
                </div>

                {safeBreakthroughs.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold tracking-wide text-[#5a5170] dark:text-[#a69cbe]">
                      Key Technological &amp; Mathematical Breakthroughs
                    </h3>
                    <ul className="space-y-2.5">
                      {safeBreakthroughs.map((item, idx) => (
                        <li
                          key={idx}
                          className="p-3.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-sm text-[#140f1f] dark:text-[#f5f3ff] flex items-start gap-3 min-w-0"
                        >
                          <span className="font-mono text-xs font-bold text-violet-700 dark:text-violet-400 mt-0.5 tabular-nums shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="break-words min-w-0">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="p-4 rounded-xl bg-violet-600/10 border border-violet-500/35 space-y-1.5">
                  <div className="text-xs font-bold text-violet-800 dark:text-violet-300">
                    Impact on Applications &amp; Websites After 3,000 Years
                  </div>
                  <p className="text-sm text-[#140f1f] dark:text-[#f5f3ff] leading-relaxed break-words">
                    {selectedPillar.applicationImpact}
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    disabled={loadingDossier || cooldownSeconds > 0}
                    onClick={() => void synthesizeDossier(selectedPillar.title)}
                    className="px-4 py-2.5 rounded-xl amoled-btn-primary text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>Synthesize Deep AI Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchTrack({
                        company: 'OpenAI',
                        role: 'Principal Engineer',
                        type: 'System Design',
                        difficulty: 'Hard',
                        experience: eraMode === '5026' ? 15 : 8,
                        focusTopics:
                          eraMode === '5026'
                            ? `Year 5026 Horizon · ${selectedPillar.title}: ${selectedPillar.applicationImpact}`
                            : `Year 2026 Classical Baseline · ${selectedPillar.title}: Production trade-offs and current systems constraints`,
                      })
                    }
                    className="px-4 py-2.5 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-xs font-semibold text-[#140f1f] dark:text-white flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <PlayCircle
                      size={14}
                      aria-hidden="true"
                      className="text-violet-600 dark:text-violet-400"
                    />
                    <span>Practice {eraMode} Era Drill</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Era-Matched Interview Modules Strip */}
            <EraModuleGrid
              eraMode={eraMode}
              activeTracks={activeTracks}
              onSwitchEra={handleSwitchEra}
              onLaunchTrack={onLaunchTrack}
            />
          </motion.div>
        )}

        {activeTab === 'temporal' && (
          <motion.div
            id={`${baseId}-panel-temporal`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-temporal`}
            tabIndex={0}
            key={`temporal-${eraMode}`}
            {...temporalStageMotion}
            className="space-y-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
          >
            <TemporalDatabaseD3
              onLaunchTrack={onLaunchTrack}
              activeEraMode={eraMode}
            />
          </motion.div>
        )}

        {activeTab === 'algorithms' && (
          <motion.div
            id={`${baseId}-panel-algorithms`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-algorithms`}
            tabIndex={0}
            key={`algorithms-${eraMode}`}
            {...temporalStageMotion}
            className="space-y-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
          >
            <div className="flex flex-wrap gap-2">
              {ALGORITHM_EVOLUTION_CASES.map((algo) => (
                <button
                  key={algo.id}
                  type="button"
                  aria-pressed={algo.id === selectedAlgo.id}
                  onClick={() => setSelectedAlgoId(algo.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    algo.id === selectedAlgo.id
                      ? 'bg-violet-600/15 border-violet-500 text-violet-700 dark:text-violet-300'
                      : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#362f47] dark:text-[#d8d0ea]'
                  }`}
                >
                  {algo.domain}
                </button>
              ))}
            </div>

            <div className="amoled-surface rounded-2xl p-6 space-y-5 min-w-0">
              <div className="border-b border-[#e4ddf5] dark:border-[#26193f] pb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-violet-700 dark:text-violet-400 break-words">
                    {selectedAlgo.domain}
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-[#140f1f] dark:text-white mt-1 break-words">
                    Problem: {selectedAlgo.problem}
                  </h2>
                </div>
                <div className="text-xs font-mono tabular-nums text-[#5a5170] dark:text-[#a69cbe]">
                  Highlighted Epoch · Year {eraMode}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Brute Force */}
                <div className="p-5 rounded-2xl bg-rose-500/5 border border-rose-500/30 space-y-3">
                  <div className="text-xs font-bold text-rose-700 dark:text-rose-400">
                    Naive Brute Force (Eliminated)
                  </div>
                  <div className="font-mono text-sm font-bold text-[#140f1f] dark:text-white tabular-nums">
                    {selectedAlgo.bruteForce2026.complexity}
                  </div>
                  <p className="text-xs text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                    {selectedAlgo.bruteForce2026.approach}
                  </p>
                  <div className="pt-2 border-t border-rose-500/20 text-xs text-rose-700 dark:text-rose-300">
                    Failure mode: {selectedAlgo.bruteForce2026.bottleneck}
                  </div>
                </div>

                {/* 2026 Optimal Classical */}
                <div
                  className={`p-5 rounded-2xl border space-y-3 transition-colors ${
                    eraMode === '2026'
                      ? 'bg-violet-600/12 border-violet-500 shadow-lg shadow-violet-500/10'
                      : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f]'
                  }`}
                >
                  <div className="text-xs font-bold text-violet-700 dark:text-violet-400">
                    2026 Production Optimal
                  </div>
                  <div className="font-mono text-sm font-bold text-[#140f1f] dark:text-white tabular-nums">
                    {selectedAlgo.optimal2026.complexity}
                  </div>
                  <p className="text-xs text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                    {selectedAlgo.optimal2026.approach}
                  </p>
                  <div className="pt-2 border-t border-[#e4ddf5] dark:border-[#26193f] text-xs text-emerald-700 dark:text-emerald-400">
                    Production gain: {selectedAlgo.optimal2026.gain}
                  </div>
                </div>

                {/* 5026 Horizon Paradigm */}
                <div
                  className={`p-5 rounded-2xl border space-y-3 transition-colors ${
                    eraMode === '5026'
                      ? 'bg-violet-600/12 border-violet-500 shadow-lg shadow-violet-500/10'
                      : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f]'
                  }`}
                >
                  <div className="text-xs font-bold text-purple-700 dark:text-purple-300">
                    Year 5026 Post-Silicon Horizon
                  </div>
                  <div className="font-mono text-sm font-bold text-[#140f1f] dark:text-white tabular-nums">
                    {selectedAlgo.horizon5026.complexity}
                  </div>
                  <p className="text-xs text-[#140f1f] dark:text-[#f5f3ff] leading-relaxed">
                    {selectedAlgo.horizon5026.approach}
                  </p>
                  <div className="pt-2 border-t border-violet-500/30 text-xs text-violet-800 dark:text-violet-200">
                    Shift: {selectedAlgo.horizon5026.paradigm}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {activeTab === 'dossier' && (
          <motion.div
            id={`${baseId}-panel-dossier`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-dossier`}
            tabIndex={0}
            key={`dossier-${eraMode}`}
            {...temporalStageMotion}
            className="space-y-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-2xl"
          >
            {loadingDossier && (
              <div
                role="status"
                className="amoled-surface rounded-2xl py-16 px-4 flex flex-col items-center justify-center gap-3 text-center"
              >
                <Loader2
                  size={28}
                  aria-hidden="true"
                  className="animate-spin text-violet-700 dark:text-violet-400"
                />
                <p className="text-xs font-medium text-violet-700 dark:text-violet-300 break-words max-w-full">
                  Synthesizing 3,000-year evolution research for “{researchTopic}”...
                </p>
                <button
                  type="button"
                  onClick={handleCancelDossier}
                  className="mt-1 px-4 py-1.5 rounded-lg bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  Cancel
                </button>
              </div>
            )}

            {dossierError && !loadingDossier && (
              <div
                role="alert"
                className="p-5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-3"
              >
                <span className="break-words min-w-0 flex-1">{dossierError}</span>
                <button
                  type="button"
                  disabled={cooldownSeconds > 0 || !hasTrimmedTopic}
                  onClick={() => void synthesizeDossier()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white dark:bg-black border border-rose-500/40 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:border-rose-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  <span>
                    {cooldownSeconds > 0 ? `Retry in ${cooldownSeconds}s` : 'Retry'}
                  </span>
                </button>
              </div>
            )}

            {dossier && !loadingDossier && (
              <div className="amoled-surface rounded-2xl p-6 space-y-6 min-w-0">
                <div className="border-b border-[#e4ddf5] dark:border-[#26193f] pb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-violet-700 dark:text-violet-400 break-words">
                      Topic · {dossier.topic || researchTopic}
                      {dossierFromCache ? ' · Cached locally' : ''}
                    </div>
                    <h2 className="text-xl font-bold text-[#140f1f] dark:text-white mt-0.5 break-words">
                      {dossier.eraTitle || 'Year 5026 Research Dossier'}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void synthesizeDossier(dossier.topic, true)}
                    disabled={loadingDossier || cooldownSeconds > 0}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                    <span>
                      {cooldownSeconds > 0
                        ? `Wait ${cooldownSeconds}s`
                        : 'Refresh Dossier'}
                    </span>
                  </button>
                </div>

                {dossierSummaryCards.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {dossierSummaryCards.map((card) => (
                      <div
                        key={card.label}
                        className="p-4 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-1.5 min-w-0"
                      >
                        <div className="text-xs font-bold text-violet-700 dark:text-violet-400">
                          {card.label}
                        </div>
                        <p className="text-sm text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                          {card.text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {safeComparisons.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold tracking-wide text-[#5a5170] dark:text-[#a69cbe]">
                      2026 vs. Year 5026 Architecture Matrix
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {safeComparisons.map((row, idx) => (
                        <div
                          key={idx}
                          className="p-4 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] space-y-2 text-xs min-w-0"
                        >
                          <div className="font-bold text-[#140f1f] dark:text-white break-words">
                            {row.dimension}
                          </div>
                          <div className="text-[#5a5170] dark:text-[#a69cbe] break-words">
                            <strong>2026:</strong> {row.year2026}
                          </div>
                          <div className="text-violet-700 dark:text-violet-300 break-words">
                            <strong>5026:</strong> {row.year5026}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {safeFrontierQuestions.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold tracking-wide text-[#5a5170] dark:text-[#a69cbe]">
                      Practice Frontier Questions From This Dossier
                    </h3>
                    <div className="space-y-3">
                      {safeFrontierQuestions.map((item, idx) => (
                        <div
                          key={idx}
                          className="p-4 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="text-sm font-semibold text-[#140f1f] dark:text-white break-words">
                              {item.question}
                            </div>
                            <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] break-words">
                              {item.whyItMatters}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onLaunchTrack({
                                company: 'OpenAI',
                                role: 'Staff AI Engineer',
                                type: 'System Design',
                                difficulty: 'Hard',
                                experience: 14,
                                focusTopics: `${dossier.topic}: ${item.question}`,
                              })
                            }
                            className="px-4 py-2 rounded-xl amoled-btn-primary text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap self-start sm:self-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                          >
                            <PlayCircle size={14} aria-hidden="true" />
                            <span>Practice Now</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {dossierSummaryCards.length === 0 &&
                  safeComparisons.length === 0 &&
                  safeFrontierQuestions.length === 0 && (
                    <p className="text-sm text-[#5a5170] dark:text-[#a69cbe] text-center py-6">
                      No research sections were returned for this topic. Try
                      refreshing or choosing another query.
                    </p>
                  )}
              </div>
            )}

            {/* Era-Matched Interview Modules */}
            <EraModuleGrid
              eraMode={eraMode}
              activeTracks={activeTracks}
              onSwitchEra={handleSwitchEra}
              onLaunchTrack={onLaunchTrack}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EraModuleGrid({
  eraMode,
  activeTracks,
  onSwitchEra,
  onLaunchTrack,
}: {
  eraMode: EraMode;
  activeTracks: typeof FRONTIER_5026_TRACKS;
  onSwitchEra: (next: EraMode) => void;
  onLaunchTrack: (prefill: Partial<InterviewConfig>) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
            {eraMode === '5026'
              ? 'Year 5026 Future-Era Interview Modules'
              : 'Year 2026 Current-Era Interview Modules'}
          </h2>
          <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
            {eraMode === '5026'
              ? 'Post-silicon causal consensus, proof-carrying algorithms, and ephemeral UI prompts.'
              : 'Present-day distributed systems, optimal HNSW/lock-free DSA, and production AI guardrails.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSwitchEra(eraMode === '5026' ? '2026' : '5026')}
          className="px-3.5 py-2 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <Clock size={13} aria-hidden="true" />
          <span>
            {eraMode === '5026'
              ? 'Switch to 2026 Current Modules'
              : 'Warp to 5026 Future Modules'}
          </span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {activeTracks.map((track) => (
          <div
            key={`${eraMode}-${track.id}`}
            className="amoled-surface kinetic-card rounded-2xl p-5 flex flex-col justify-between gap-4 min-w-0"
          >
            <div className="space-y-2 min-w-0">
              <div className="text-xs font-mono tabular-nums text-violet-700 dark:text-violet-400 break-words">
                Year {eraMode} · {track.company} · {track.type} ·{' '}
                {track.experience} yrs
              </div>
              <h3 className="text-sm font-bold text-[#140f1f] dark:text-white break-words">
                {track.title}
              </h3>
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words">
                {track.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onLaunchTrack({
                  company: track.company,
                  role: track.role,
                  type: track.type,
                  experience: track.experience,
                  difficulty: track.difficulty,
                  focusTopics: track.focusTopics,
                })
              }
              className="w-full py-2.5 px-4 rounded-xl amoled-btn-primary text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
            >
              <span>Launch {eraMode} Module</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
