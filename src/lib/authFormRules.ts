export const MIN_PASSWORD_LENGTH = 6;
export const MAX_FULL_NAME_LENGTH = 80;

export interface PasswordStrengthResult {
  score: number;
  label: string;
  barClass: string;
}

export function normalizeAuthEmail(raw: string): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function isValidAuthEmail(email: string): boolean {
  const normalized = normalizeAuthEmail(email);
  if (!normalized || normalized.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

export function sanitizeDisplayName(raw: string): string {
  if (typeof raw !== 'string') return 'Candidate';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FULL_NAME_LENGTH);
  return cleaned || 'Candidate';
}

export function evaluatePasswordStrength(pwd: string): PasswordStrengthResult {
  if (!pwd) {
    return {
      score: 0,
      label: `Enter at least ${MIN_PASSWORD_LENGTH} characters`,
      barClass: 'bg-zinc-500',
    };
  }
  if (pwd.length < MIN_PASSWORD_LENGTH) {
    return {
      score: 1,
      label: `At least ${MIN_PASSWORD_LENGTH} characters required`,
      barClass: 'bg-rose-500',
    };
  }
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  if (score <= 1) {
    return { score: 1, label: 'Basic entropy', barClass: 'bg-amber-500' };
  }
  if (score === 2) {
    return { score: 2, label: 'Moderate entropy', barClass: 'bg-violet-500' };
  }
  if (score === 3) {
    return { score: 3, label: 'Strong entropy', barClass: 'bg-violet-400' };
  }
  return {
    score: 4,
    label: 'High cryptographic entropy',
    barClass: 'bg-emerald-500',
  };
}

export type AuthFormValidationResult =
  | { ok: true; email: string }
  | { ok: false; error: string };

export function validateAuthFormSubmission(params: {
  mode: 'login' | 'register' | 'forgot';
  email: string;
  password: string;
  confirmPassword?: string;
  passwordlessDemo?: boolean;
}): AuthFormValidationResult {
  const email = normalizeAuthEmail(params.email);
  if (!email) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (!isValidAuthEmail(email)) {
    return { ok: false, error: 'Enter a valid email address (for example, name@domain.com).' };
  }

  if (params.mode === 'forgot') {
    return { ok: true, email };
  }

  if (params.mode === 'login' && params.passwordlessDemo) {
    return { ok: true, email };
  }

  if (!params.password || params.password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }

  if (params.mode === 'register' && params.password !== (params.confirmPassword ?? '')) {
    return { ok: false, error: 'Passwords do not match.' };
  }

  return { ok: true, email };
}
