import { InterviewConfig, ResumeProfile } from '../types';

export const MIN_EXPERIENCE_YEARS = 0;
export const MAX_EXPERIENCE_YEARS = 25;
export const MAX_FOCUS_TOPICS_LENGTH = 300;
export const DEFAULT_EXPERIENCE_YEARS = 3;

export function clampExperienceYears(
  years: unknown,
  fallback = DEFAULT_EXPERIENCE_YEARS
): number {
  const num =
    typeof years === 'number'
      ? years
      : typeof years === 'string' && years.trim() !== ''
        ? Number(years)
        : NaN;
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(
    MAX_EXPERIENCE_YEARS,
    Math.max(MIN_EXPERIENCE_YEARS, Math.round(num))
  );
}

export function capFocusTopicsInput(raw: string): string {
  return raw.replace(/\r?\n/g, ' ').slice(0, MAX_FOCUS_TOPICS_LENGTH);
}

export function normalizeFocusTopics(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FOCUS_TOPICS_LENGTH);
}

export function getResumeProfileSignature(
  resume?: ResumeProfile | null
): string {
  if (!resume) return 'none';
  return `${resume.id}:${resume.uploadedAt}:${resume.fileName}`;
}

export function getPrefillConfigSignature(
  prefillConfig?: Partial<InterviewConfig> | null
): string {
  if (!prefillConfig) return 'null';
  return JSON.stringify({
    company: typeof prefillConfig.company === 'string' ? prefillConfig.company.trim() : '',
    role: typeof prefillConfig.role === 'string' ? prefillConfig.role.trim() : '',
    type: typeof prefillConfig.type === 'string' ? prefillConfig.type.trim() : '',
    experience:
      typeof prefillConfig.experience === 'number' &&
      Number.isFinite(prefillConfig.experience)
        ? clampExperienceYears(prefillConfig.experience)
        : null,
    difficulty:
      typeof prefillConfig.difficulty === 'string'
        ? prefillConfig.difficulty.trim()
        : '',
    focusTopics: normalizeFocusTopics(prefillConfig.focusTopics),
    strictMode:
      typeof prefillConfig.strictMode === 'boolean'
        ? prefillConfig.strictMode
        : null,
    startWithResume:
      typeof prefillConfig.startWithResume === 'boolean'
        ? prefillConfig.startWithResume
        : null,
  });
}

export function buildInitialSetupConfig(
  savedResume?: ResumeProfile | null,
  prefillConfig?: Partial<InterviewConfig> | null
): InterviewConfig {
  const hasPrefillExperience =
    typeof prefillConfig?.experience === 'number' &&
    Number.isFinite(prefillConfig.experience);

  const initialExperience = hasPrefillExperience
    ? clampExperienceYears(prefillConfig?.experience)
    : typeof savedResume?.yearsExperience === 'number' &&
        Number.isFinite(savedResume.yearsExperience)
      ? clampExperienceYears(savedResume.yearsExperience)
      : DEFAULT_EXPERIENCE_YEARS;

  return {
    company:
      typeof prefillConfig?.company === 'string' && prefillConfig.company.trim()
        ? prefillConfig.company.trim()
        : 'Google',
    role:
      typeof prefillConfig?.role === 'string' && prefillConfig.role.trim()
        ? prefillConfig.role.trim()
        : 'Software Engineer',
    type:
      typeof prefillConfig?.type === 'string' && prefillConfig.type.trim()
        ? prefillConfig.type.trim()
        : 'Technical',
    experience: initialExperience,
    difficulty:
      typeof prefillConfig?.difficulty === 'string' &&
      prefillConfig.difficulty.trim()
        ? prefillConfig.difficulty.trim()
        : 'Medium',
    resumeProfile: savedResume ?? null,
    startWithResume:
      typeof prefillConfig?.startWithResume === 'boolean'
        ? prefillConfig.startWithResume
        : true,
    strictMode: Boolean(prefillConfig?.strictMode),
    focusTopics: normalizeFocusTopics(prefillConfig?.focusTopics),
  };
}

export interface SyncSetupConfigParams {
  savedResume?: ResumeProfile | null;
  prevSavedResumeSig: string;
  prefillConfig?: Partial<InterviewConfig> | null;
  prevPrefillSig: string;
}

export function syncSetupConfigWithExternalProps(
  prevConfig: InterviewConfig,
  params: SyncSetupConfigParams
): InterviewConfig {
  const nextResumeSig = getResumeProfileSignature(params.savedResume);
  const nextPrefillSig = getPrefillConfigSignature(params.prefillConfig);
  const resumeChanged = nextResumeSig !== params.prevSavedResumeSig;
  const prefillChanged =
    nextPrefillSig !== params.prevPrefillSig && Boolean(params.prefillConfig);

  if (!resumeChanged && !prefillChanged) {
    return prevConfig;
  }

  let next = { ...prevConfig };

  if (resumeChanged) {
    const incomingResume = params.savedResume ?? null;
    next.resumeProfile = incomingResume;
    if (
      incomingResume &&
      !prevConfig.resumeProfile &&
      prevConfig.experience === DEFAULT_EXPERIENCE_YEARS &&
      typeof incomingResume.yearsExperience === 'number' &&
      Number.isFinite(incomingResume.yearsExperience)
    ) {
      next.experience = clampExperienceYears(incomingResume.yearsExperience);
    }
  }

  if (prefillChanged && params.prefillConfig) {
    const p = params.prefillConfig;
    if (typeof p.company === 'string' && p.company.trim()) {
      next.company = p.company.trim();
    }
    if (typeof p.role === 'string' && p.role.trim()) {
      next.role = p.role.trim();
    }
    if (typeof p.type === 'string' && p.type.trim()) {
      next.type = p.type.trim();
    }
    if (typeof p.difficulty === 'string' && p.difficulty.trim()) {
      next.difficulty = p.difficulty.trim();
    }
    if (typeof p.experience === 'number' && Number.isFinite(p.experience)) {
      next.experience = clampExperienceYears(p.experience);
    }
    if (typeof p.focusTopics === 'string') {
      next.focusTopics = normalizeFocusTopics(p.focusTopics);
    }
    if (typeof p.strictMode === 'boolean') {
      next.strictMode = p.strictMode;
    }
    if (typeof p.startWithResume === 'boolean') {
      next.startWithResume = p.startWithResume;
    }
  }

  return next;
}

export function isSetupConfigPrewarmReady(config: InterviewConfig): boolean {
  return (
    config.company.trim().length > 0 &&
    config.role.trim().length > 0 &&
    config.type.trim().length > 0 &&
    String(config.difficulty || '').trim().length > 0
  );
}

export function finalizeSetupConfigForLaunch(
  config: InterviewConfig
): InterviewConfig {
  const hasResume = Boolean(config.resumeProfile);
  return {
    ...config,
    company: config.company.trim(),
    role: config.role.trim(),
    type: config.type.trim(),
    difficulty: String(config.difficulty || 'Medium').trim(),
    experience: clampExperienceYears(config.experience),
    focusTopics: normalizeFocusTopics(config.focusTopics),
    strictMode: Boolean(config.strictMode),
    startWithResume: hasResume && config.startWithResume !== false,
  };
}
