import { ColorMode, ThemeVariant, User } from '../types';
import { normalizeThemeVariant } from './prepAnalytics';

export const REMEMBER_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const INACTIVITY_WARNING_WINDOW_MS = 60_000;

export interface InactivityStatus {
  expired: boolean;
  remainingSeconds: number | null;
}

export function isRememberedSessionValid(
  sessionTimestamp: number,
  nowMs: number = Date.now(),
  maxAgeMs: number = REMEMBER_SESSION_MAX_AGE_MS
): boolean {
  if (
    !Number.isFinite(sessionTimestamp) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(maxAgeMs) ||
    maxAgeMs <= 0
  ) {
    return false;
  }
  const age = nowMs - sessionTimestamp;
  return age >= 0 && age < maxAgeMs;
}

export function computeInactivityStatus(
  lastActivityMs: number,
  nowMs: number,
  timeoutMs: number,
  warningWindowMs: number = INACTIVITY_WARNING_WINDOW_MS
): InactivityStatus {
  if (
    !Number.isFinite(lastActivityMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    return { expired: true, remainingSeconds: 0 };
  }

  const elapsed = Math.max(0, nowMs - lastActivityMs);
  const remainingMs = timeoutMs - elapsed;
  if (remainingMs <= 0) {
    return { expired: true, remainingSeconds: 0 };
  }

  if (remainingMs <= warningWindowMs) {
    return {
      expired: false,
      remainingSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  return { expired: false, remainingSeconds: null };
}

export function resolveThemeForUser(
  user: Pick<User, 'colorMode' | 'themePreference'> | null | undefined,
  fallbackColorMode: ColorMode
): { colorMode: ColorMode; themePreference: ThemeVariant } {
  const colorMode: ColorMode =
    user?.colorMode === 'light' || user?.colorMode === 'dark'
      ? user.colorMode
      : fallbackColorMode;
  const themePreference = normalizeThemeVariant(user?.themePreference);
  return { colorMode, themePreference };
}

export function resolveNextColorMode(current: ColorMode): ColorMode {
  return current === 'dark' ? 'light' : 'dark';
}
