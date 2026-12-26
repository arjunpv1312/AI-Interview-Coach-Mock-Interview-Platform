import React, { useState, useCallback, useEffect, useRef } from 'react';
import { COMPANIES, QUICK_PRACTICE_PRESETS, ROLES } from '../data';
import { InterviewConfig, ResumeProfile } from '../types';
import {
  getCompanyPlaybook,
  getLevelCalibration,
} from '../lib/interviewPlaybooks';
import { DifficultyOrchestrator } from '../lib/DifficultyOrchestrator';
import {
  isQuotaCooldownActive,
  prewarmOpeningTurn,
} from '../lib/interviewPrewarm';
import {
  MAX_FOCUS_TOPICS_LENGTH,
  buildInitialSetupConfig,
  capFocusTopicsInput,
  clampExperienceYears,
  finalizeSetupConfigForLaunch,
  getPrefillConfigSignature,
  getResumeProfileSignature,
  isSetupConfigPrewarmReady,
  normalizeFocusTopics,
  syncSetupConfigWithExternalProps,
} from '../lib/setupConfig';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../lib/keyboardShortcuts';
import { useResumeUpload } from '../hooks/useResumeUpload';
import { ResumeQualityChecker } from './ResumeQualityChecker';
import { ResumeDiagnosticLogs } from './ResumeDiagnosticLogs';
import {
  Building2,
  Briefcase,
  FileCode2,
  Users,
  Sliders,
  ChevronRight,
  Upload,
  FileText,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ShieldAlert,
  Compass,
} from 'lucide-react';

interface SetupViewProps {
  savedResume?: ResumeProfile | null;
  prefillConfig?: Partial<InterviewConfig> | null;
  onSaveResume?: (resume: ResumeProfile | null) => void;
  onStart: (config: InterviewConfig) => void;
  onCancel: () => void;
}

export function SetupView({
  savedResume,
  prefillConfig,
  onSaveResume,
  onStart,
  onCancel,
}: SetupViewProps) {
  const [config, setConfig] = useState<InterviewConfig>(() =>
    buildInitialSetupConfig(savedResume, prefillConfig)
  );
  const prevSavedResumeSigRef = useRef(getResumeProfileSignature(savedResume));
  const prevPrefillSigRef = useRef(getPrefillConfigSignature(prefillConfig));

  useEffect(() => {
    const prevSavedResumeSig = prevSavedResumeSigRef.current;
    const prevPrefillSig = prevPrefillSigRef.current;
    const nextSavedResumeSig = getResumeProfileSignature(savedResume);
    const nextPrefillSig = getPrefillConfigSignature(prefillConfig);

    if (
      prevSavedResumeSig === nextSavedResumeSig &&
      prevPrefillSig === nextPrefillSig
    ) {
      return;
    }

    prevSavedResumeSigRef.current = nextSavedResumeSig;
    prevPrefillSigRef.current = nextPrefillSig;

    setConfig((prev) =>
      syncSetupConfigWithExternalProps(prev, {
        savedResume,
        prevSavedResumeSig,
        prefillConfig,
        prevPrefillSig,
      })
    );
  }, [savedResume, prefillConfig]);

  const [isDragging, setIsDragging] = useState(false);
  const [saveToProfile, setSaveToProfile] = useState(true);
  const [isLaunching, setIsLaunching] = useState(false);
  const isStartingRef = useRef(false);

  const handleParsedResume = useCallback(
    (parsedProfile: ResumeProfile, persistToVault: boolean) => {
      setConfig((prev) => ({
        ...prev,
        resumeProfile: parsedProfile,
        experience: clampExperienceYears(
          parsedProfile.yearsExperience,
          prev.experience
        ),
        startWithResume: true,
      }));
      if (persistToVault && onSaveResume) {
        onSaveResume(parsedProfile);
      }
    },
    [onSaveResume]
  );

  const handleClearedResume = useCallback(() => {
    setConfig((prev) => ({ ...prev, resumeProfile: null }));
    if (onSaveResume) onSaveResume(null);
  }, [onSaveResume]);

  const {
    parsing,
    parseError,
    parseNotice,
    uploadedFileMeta,
    diagnosticLogs,
    clearDiagnosticLogs,
    fileInputRef,
    handleResumeFile,
    clearResume: handleClearResume,
  } = useResumeUpload({
    saveToProfile,
    onParsed: handleParsedResume,
    onCleared: handleClearedResume,
  });

  const isFormValid =
    Boolean(config.company) &&
    Boolean(config.role) &&
    Boolean(config.type) &&
    Boolean(config.difficulty);

  const playbook = getCompanyPlaybook(config.company);
  const calibration = getLevelCalibration(config.experience, config.difficulty);
  const orchestrated = DifficultyOrchestrator.orchestrate({
    company: config.company,
    role: config.role,
    experienceYears: config.experience,
    roundType: config.type,
    userDifficulty: config.difficulty,
    strictMode: Boolean(config.strictMode),
  });

  const handleStart = () => {
    if (!isFormValid || parsing || isStartingRef.current) return;
    isStartingRef.current = true;
    setIsLaunching(true);
    const finalizedConfig = finalizeSetupConfigForLaunch(config);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const utterance = new SpeechSynthesisUtterance('');
        utterance.volume = 0;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore speech synthesis unlock errors on restricted browsers
      }
    }
    if (
      isSetupConfigPrewarmReady(finalizedConfig) &&
      !isQuotaCooldownActive()
    ) {
      void prewarmOpeningTurn(finalizedConfig);
    }
    if (saveToProfile && finalizedConfig.resumeProfile && onSaveResume) {
      onSaveResume(finalizedConfig.resumeProfile);
    }
    onStart(finalizedConfig);
  };

  const resume = config.resumeProfile;

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#e4ddf5] dark:border-[#26193f] pb-6">
        <div>
          <p className="text-xs font-semibold text-violet-700 dark:text-violet-400 mb-1.5">
            Session Configuration
          </p>
          <h1 className="text-3xl font-bold text-[#140f1f] dark:text-white tracking-tight [text-wrap:balance]">
            Configure Your Resume-Grounded Interview
          </h1>
          <p className="text-[#5a5170] dark:text-[#a69cbe] text-sm mt-1">
            Upload your resume to anchor opening probes in your real projects,
            then calibrate role, difficulty, and interviewer rigor.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white transition-colors self-start md:self-auto cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Resume Upload & Extracted Intelligence (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          <div className="amoled-surface rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileText
                  size={18}
                  aria-hidden="true"
                  className="text-violet-700 dark:text-violet-400"
                />
                <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
                  Resume Intelligence
                </h2>
              </div>
              {resume && (
                <button
                  type="button"
                  onClick={handleClearResume}
                  aria-label="Remove uploaded resume"
                  className="text-xs text-rose-700 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            {/* Keyboard & Drag-and-Drop Dropzone */}
            <div
              role="button"
              tabIndex={0}
              aria-busy={parsing}
              aria-label={
                resume
                  ? 'Replace resume file. Press Enter or Space to browse.'
                  : 'Upload PDF, DOCX, or TXT resume. Press Enter or Space to browse.'
              }
              onKeyDown={(e) => {
                if (
                  isComposingShortcutEvent(e.nativeEvent) ||
                  e.repeat ||
                  hasSystemModifierKey(e.nativeEvent)
                ) {
                  return;
                }
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setIsDragging(false);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleResumeFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-xl p-6 text-center cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                isDragging
                  ? 'border-violet-500 bg-violet-600/10'
                  : 'border-[#d3c8ef] dark:border-[#352459] bg-white dark:bg-black/80 hover:border-violet-500 hover:bg-[#f3effb] dark:hover:bg-[#120b1f]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt"
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleResumeFile(file);
                }}
              />
              {parsing ? (
                <div className="flex flex-col items-center gap-3 py-2">
                  <Loader2
                    size={28}
                    aria-hidden="true"
                    className="text-violet-700 dark:text-violet-400 animate-spin"
                  />
                  <div className="text-sm font-semibold text-[#140f1f] dark:text-white">
                    Analyzing Resume...
                  </div>
                  <p className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                    Extracting projects, stack depth, and opening interview
                    questions.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2.5 py-1">
                  <div className="w-11 h-11 rounded-xl bg-violet-100 dark:bg-violet-600/20 border border-violet-300 dark:border-violet-500/35 flex items-center justify-center text-violet-700 dark:text-violet-400">
                    <Upload size={20} aria-hidden="true" />
                  </div>
                  <div className="text-sm font-semibold text-[#140f1f] dark:text-white">
                    {resume
                      ? 'Replace Resume File'
                      : 'Upload PDF, DOCX, or TXT Resume'}
                  </div>
                  <p className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                    Drag and drop or browse · Max 8 MB
                  </p>
                </div>
              )}
            </div>

            <div aria-live="polite" className="space-y-2">
              {parseError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2"
                >
                  <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}
              {parseNotice && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/40 text-violet-800 dark:text-violet-200 text-xs flex items-center gap-2"
                >
                  <Sparkles size={15} aria-hidden="true" className="shrink-0" />
                  <span>{parseNotice}</span>
                </div>
              )}
            </div>

            {/* Parsed Resume Snapshot */}
            {resume ? (
              <div className="space-y-4 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-bold text-[#140f1f] dark:text-white">
                      <CheckCircle2
                        size={15}
                        aria-hidden="true"
                        className="text-emerald-700 dark:text-emerald-400"
                      />
                      <span>{resume.candidateName}</span>
                    </div>
                    <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
                      {resume.headline} · {resume.fileName}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-violet-700 dark:text-violet-400 tabular-nums shrink-0 font-semibold">
                    {Number.isFinite(resume.yearsExperience)
                      ? resume.yearsExperience
                      : 0}
                    y exp
                  </span>
                </div>

                {resume.rawSummary && (
                  <p className="text-xs text-[#362f47] dark:text-[#d8d0ea] leading-relaxed bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3">
                    {resume.rawSummary}
                  </p>
                )}

                {resume.skills.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe]">
                      Detected Stack ({resume.skills.length})
                    </div>
                    <p className="text-xs text-violet-700 dark:text-violet-300 leading-relaxed">
                      {resume.skills.slice(0, 14).join(' · ')}
                    </p>
                  </div>
                )}

                {resume.projects.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe]">
                      Projects Targeted for Opening Questions
                    </div>
                    <div className="space-y-2">
                      {resume.projects.slice(0, 3).map((proj, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-3"
                        >
                          <div className="text-xs font-semibold text-[#140f1f] dark:text-white">
                            {proj.name}
                          </div>
                          <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] mt-0.5 line-clamp-2">
                            {proj.highlights}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Resume Behavior Toggles */}
                <div className="space-y-2.5 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
                  <label className="flex items-center justify-between gap-3 text-xs text-[#362f47] dark:text-[#d8d0ea] cursor-pointer">
                    <span>Start opening stage from resume projects</span>
                    <input
                      type="checkbox"
                      checked={config.startWithResume !== false}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setConfig((prev) => ({
                          ...prev,
                          startWithResume: checked,
                        }));
                      }}
                      className="w-4 h-4 accent-violet-600 cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-[#362f47] dark:text-[#d8d0ea] cursor-pointer">
                    <span>Save parsed resume to encrypted profile</span>
                    <input
                      type="checkbox"
                      checked={saveToProfile}
                      onChange={(e) => setSaveToProfile(e.target.checked)}
                      className="w-4 h-4 accent-violet-600 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                No resume attached yet. Uploading your resume unlocks
                project-specific opening questions and tailored architecture
                follow-ups instead of generic prompts.
              </div>
            )}
          </div>

          <ResumeQualityChecker
            resume={resume}
            rawText={uploadedFileMeta?.rawText}
            uploadedFileName={uploadedFileMeta?.name || resume?.fileName}
            uploadedFileSize={uploadedFileMeta?.size}
            parsing={parsing}
            targetRole={config.role}
            roundType={config.type}
            onApplyFocusTopics={(suggested) =>
              setConfig((prev) => {
                const existing = (prev.focusTopics || '')
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                const incoming = suggested
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                const merged = Array.from(new Set([...existing, ...incoming]));
                return {
                  ...prev,
                  focusTopics: normalizeFocusTopics(merged.join(', ')),
                };
              })
            }
          />

          <ResumeDiagnosticLogs
            logs={diagnosticLogs}
            parsing={parsing}
            onClear={clearDiagnosticLogs}
          />
        </div>

        {/* Right Column: Role, Company, Difficulty & Pro Toggles (7 cols) */}
        <div className="lg:col-span-7 amoled-surface rounded-2xl p-6 md:p-8 space-y-7">
          {/* 1-Click Track Presets */}
          <div className="space-y-2.5 pb-4 border-b border-[#e4ddf5] dark:border-[#26193f]">
            <div className="flex items-center justify-between gap-2">
              <span
                id="setup-presets-label"
                className="text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
              >
                1-Click Interview Presets
              </span>
              <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                Apply a ready track, or customize freely below
              </span>
            </div>
            <div
              role="group"
              aria-labelledby="setup-presets-label"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2"
            >
              {QUICK_PRACTICE_PRESETS.map((preset) => {
                const isSelected =
                  config.company === preset.company &&
                  config.role === preset.role &&
                  config.type === preset.type &&
                  config.difficulty === preset.difficulty;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        company: preset.company,
                        role: preset.role,
                        type: preset.type,
                        experience: preset.experience,
                        difficulty: preset.difficulty,
                        focusTopics: preset.focusTopics,
                      }))
                    }
                    className={`text-left px-3 py-2 rounded-xl border text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-violet-600/15 border-violet-500 text-violet-900 dark:text-violet-200'
                        : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-400 text-[#140f1f] dark:text-white'
                    }`}
                  >
                    <div className="font-semibold truncate">{preset.label}</div>
                    <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] truncate mt-0.5">
                      {preset.detail}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target Company & Role */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label
                htmlFor="setup-company"
                className="flex items-center gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
              >
                <Building2
                  size={15}
                  aria-hidden="true"
                  className="text-violet-700 dark:text-violet-400"
                />
                <span>Target Company</span>
              </label>
              <select
                id="setup-company"
                className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-white text-sm rounded-xl p-3 focus:ring-2 focus:ring-violet-500 outline-none transition-all cursor-pointer"
                value={config.company}
                onChange={(e) => {
                  const company = e.target.value;
                  setConfig((prev) => ({ ...prev, company }));
                }}
              >
                <option value="" disabled>
                  Select a company
                </option>
                {COMPANIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="setup-role"
                className="flex items-center gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
              >
                <Briefcase
                  size={15}
                  aria-hidden="true"
                  className="text-purple-700 dark:text-purple-400"
                />
                <span>Target Role</span>
              </label>
              <select
                id="setup-role"
                className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] text-[#140f1f] dark:text-white text-sm rounded-xl p-3 focus:ring-2 focus:ring-violet-500 outline-none transition-all cursor-pointer"
                value={config.role}
                onChange={(e) => {
                  const role = e.target.value;
                  setConfig((prev) => ({ ...prev, role }));
                }}
              >
                <option value="" disabled>
                  Select a role
                </option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Interview Round Type */}
          <div className="space-y-3">
            <span
              id="setup-round-type-label"
              className="flex items-center gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
            >
              <FileCode2
                size={15}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400"
              />
              <span>Interview Round Type</span>
            </span>
            <div
              role="group"
              aria-labelledby="setup-round-type-label"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              {['Technical', 'Behavioural', 'System Design'].map((type) => (
                <button
                  type="button"
                  key={type}
                  aria-pressed={config.type === type}
                  onClick={() => setConfig((prev) => ({ ...prev, type }))}
                  className={`py-3 px-4 rounded-xl text-sm font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                    config.type === type
                      ? 'bg-violet-600/15 border-violet-500 text-violet-800 dark:text-violet-300 shadow-sm'
                      : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white hover:border-violet-400'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          {/* Experience Slider (0–25+ Years) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]">
              <label
                htmlFor="setup-experience"
                className="flex items-center gap-2"
              >
                <Users
                  size={15}
                  aria-hidden="true"
                  className="text-purple-700 dark:text-purple-400"
                />
                <span>Experience Calibration</span>
              </label>
              <span className="font-mono text-violet-700 dark:text-violet-300 tabular-nums">
                {calibration.yearsDisplay} · Tier {orchestrated.tier}/10 (
                {calibration.tier})
              </span>
            </div>
            <input
              id="setup-experience"
              type="range"
              min="0"
              max="25"
              value={config.experience}
              onChange={(e) => {
                const rawVal = e.target.value;
                setConfig((prev) => ({
                  ...prev,
                  experience: clampExperienceYears(rawVal, prev.experience),
                }));
              }}
              className="w-full accent-violet-600 h-2 bg-[#f3effb] dark:bg-[#120b1f] rounded-lg appearance-none cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
              <span>0y Entry</span>
              <span>3y Mid</span>
              <span>7y Senior</span>
              <span>12y Staff</span>
              <span>25+y Principal</span>
            </div>
            <p className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
              Calibrated Bar: <span className="font-semibold text-[#140f1f] dark:text-white">{calibration.titleLabel}</span> — {calibration.questionScope}
            </p>
          </div>

          {/* Custom Difficulty */}
          <div className="space-y-3">
            <span
              id="setup-difficulty-label"
              className="flex items-center gap-2 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
            >
              <Sliders
                size={15}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400"
              />
              <span>Difficulty Calibration</span>
            </span>
            <div
              role="group"
              aria-labelledby="setup-difficulty-label"
              className="grid grid-cols-3 gap-3"
            >
              {(['Easy', 'Medium', 'Hard'] as const).map((diff) => (
                <button
                  type="button"
                  key={diff}
                  aria-pressed={config.difficulty === diff}
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, difficulty: diff }))
                  }
                  className={`py-3 px-4 rounded-xl text-sm font-semibold border transition-all cursor-pointer ${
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

          {/* Authentic Company Interview Pattern Brief */}
          <div className="rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#140f1f] dark:text-white">
                <Compass
                  size={14}
                  aria-hidden="true"
                  className="text-violet-700 dark:text-violet-400 shrink-0"
                />
                <span>{playbook.company} Interview Pattern</span>
              </div>
              <span className="text-[11px] font-medium text-violet-700 dark:text-violet-300">
                {playbook.archetype}
              </span>
            </div>
            <p className="text-xs text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
              {config.type === 'System Design'
                ? playbook.systemDesignFocus
                : config.type === 'Behavioural'
                  ? playbook.behavioralFramework
                  : playbook.codingStyle}
            </p>
            <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] leading-relaxed border-t border-[#e4ddf5] dark:border-[#26193f] pt-2 space-y-1">
              <div>
                <span className="font-semibold text-[#140f1f] dark:text-white">
                  Orchestrated Tier {orchestrated.tier}/10 ({orchestrated.descriptor.label}):
                </span>{' '}
                {config.type === 'System Design'
                  ? orchestrated.descriptor.architecturalDepth
                  : config.type === 'Behavioural'
                    ? orchestrated.descriptor.behavioralExpectation
                    : orchestrated.descriptor.codingExpectation}
              </div>
              <div>
                <span className="font-semibold text-[#140f1f] dark:text-white">
                  Signature Round:
                </span>{' '}
                {playbook.uniqueRound}
              </div>
            </div>
          </div>

          {/* Custom Focus Topics + Strict Bar-Raiser Toggle */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#e4ddf5] dark:border-[#26193f]">
            <div className="space-y-2">
              <label
                htmlFor="setup-focus-topics"
                className="flex items-center gap-1.5 text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea]"
              >
                <Sparkles
                  size={14}
                  aria-hidden="true"
                  className="text-purple-700 dark:text-purple-400"
                />
                <span>Specific Focus Topics (Optional)</span>
              </label>
              <input
                id="setup-focus-topics"
                type="text"
                maxLength={MAX_FOCUS_TOPICS_LENGTH}
                value={config.focusTopics || ''}
                onChange={(e) => {
                  const nextFocusTopics = capFocusTopicsInput(e.target.value);
                  setConfig((prev) => ({
                    ...prev,
                    focusTopics: nextFocusTopics,
                  }));
                }}
                placeholder="e.g. Microservices, React concurrency, SQL"
                className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-3.5 py-2.5 text-xs text-[#140f1f] dark:text-white focus:ring-2 focus:ring-violet-500 outline-none"
              />
              {resume && resume.tailoredAngles && resume.tailoredAngles.length > 0 && (
                <div
                  role="group"
                  aria-label="Suggested focus topics"
                  className="flex flex-wrap gap-1.5 pt-1"
                >
                  {resume.tailoredAngles.slice(0, 3).map((angle, idx) => {
                    const normalizedAngle = normalizeFocusTopics(angle);
                    const isActive =
                      normalizedAngle.length > 0 &&
                      normalizeFocusTopics(config.focusTopics) ===
                        normalizedAngle;
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            focusTopics: normalizedAngle,
                          }))
                        }
                        className={`text-left text-[11px] px-2.5 py-1 rounded-lg border transition-colors cursor-pointer line-clamp-1 max-w-full ${
                          isActive
                            ? 'border-violet-500 bg-violet-600/15 text-violet-900 dark:text-violet-200'
                            : 'border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black hover:border-violet-500 text-violet-700 dark:text-violet-300'
                        }`}
                        title={angle}
                      >
                        + {angle}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <label className="flex items-center justify-between rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] focus-within:border-violet-500 px-4 py-3 cursor-pointer">
              <div className="pr-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#140f1f] dark:text-white">
                  <ShieldAlert
                    size={14}
                    aria-hidden="true"
                    className="text-violet-700 dark:text-violet-400"
                  />
                  <span>Principal Bar-Raiser Mode</span>
                </div>
                <div className="text-[11px] text-[#5a5170] dark:text-[#a69cbe] mt-0.5">
                  Challenges vague answers with deep follow-ups
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(config.strictMode)}
                onChange={(e) => {
                  const strictMode = e.target.checked;
                  setConfig((prev) => ({ ...prev, strictMode }));
                }}
                className="w-4 h-4 accent-violet-600 cursor-pointer shrink-0"
              />
            </label>
          </div>

          {/* Launch Action */}
          <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
            <button
              type="button"
              onClick={handleStart}
              disabled={!isFormValid || parsing || isLaunching}
              aria-busy={isLaunching}
              className={`w-full py-4 px-6 rounded-xl font-bold text-base flex items-center justify-center gap-2 transition-all ${
                isFormValid && !parsing && !isLaunching
                  ? 'amoled-btn-primary text-white cursor-pointer'
                  : 'bg-[#f3effb] dark:bg-[#120b1f] text-[#5a5170] dark:text-[#a69cbe] border border-[#e4ddf5] dark:border-[#26193f] cursor-not-allowed'
              }`}
            >
              <span>
                {resume && config.startWithResume !== false
                  ? 'Launch Resume-Tailored Interview'
                  : 'Launch Interview Session'}
              </span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
