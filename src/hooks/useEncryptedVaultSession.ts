import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import { ColorMode, ThemeVariant, User, ViewState } from '../types';
import {
  INACTIVITY_LOCK_TIMEOUT_MS,
  clearVaultSession,
  consumeInactivityLockFlag,
  getVaultSession,
  getVaultUser,
  initializeVault,
  saveVaultSession,
  touchVaultSessionActivity,
  updateVaultUser,
} from '../lib/CryptoVault';
import { normalizeThemeVariant } from '../lib/prepAnalytics';
import { clearEvaluationCache } from '../lib/evaluationCache';
import { clearHorizonCache } from '../lib/horizonCache';
import { clearInsightsCooldown } from '../lib/insightsCooldown';
import { clearAllPrewarmedTurns } from '../lib/interviewPrewarm';
import { clearLearnerCache } from '../lib/learnerCache';
import { clearCachedApiSession } from '../lib/sessionToken';
import { clearSimulationCache } from '../lib/simulationCache';
import {
  computeInactivityStatus,
  isRememberedSessionValid,
  resolveNextColorMode,
  resolveThemeForUser,
} from '../lib/vaultSessionRules';

const COLOR_MODE_STORAGE_KEY = 'ic_color_mode';

export function applyHtmlTheme(
  mode: ColorMode,
  variant?: ThemeVariant | string
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!root) return;
  if (mode === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }
  root.dataset.theme = normalizeThemeVariant(variant);
}

interface UseEncryptedVaultSessionOptions {
  onViewChange: (view: ViewState) => void;
  onSessionCleared?: () => void;
}

export function clearClientSessionArtifacts(options?: {
  onSessionCleared?: () => void;
  speech?: { cancel: () => void } | null;
}): void {
  clearVaultSession();
  clearCachedApiSession();
  clearAllPrewarmedTurns();
  clearSimulationCache();
  clearLearnerCache();
  clearHorizonCache();
  clearInsightsCooldown();
  clearEvaluationCache();
  let synth: { cancel: () => void } | null = null;
  if (options?.speech !== undefined) {
    synth = options.speech;
  } else {
    try {
      synth =
        typeof window !== 'undefined' && 'speechSynthesis' in window
          ? window.speechSynthesis
          : null;
    } catch {
      synth = null;
    }
  }
  if (synth && typeof synth.cancel === 'function') {
    try {
      synth.cancel();
    } catch {
      // never block session cleanup if browser speech cancellation throws
    }
  }
  options?.onSessionCleared?.();
}

export function useEncryptedVaultSession({
  onViewChange,
  onSessionCleared,
}: UseEncryptedVaultSessionOptions) {
  const [vaultReady, setVaultReady] = useState(false);
  const [user, setUserState] = useState<User | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [idleSecondsRemaining, setIdleSecondsRemaining] = useState<number | null>(
    null
  );
  const [colorMode, setColorModeState] = useState<ColorMode>(() => {
    try {
      const saved = localStorage.getItem(COLOR_MODE_STORAGE_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const userRef = useRef<User | null>(user);
  const colorModeRef = useRef<ColorMode>(colorMode);
  const lastActivityRef = useRef<number>(Date.now());
  const lastVaultTouchRef = useRef<number>(0);
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const onSessionClearedRef = useRef(onSessionCleared);
  onSessionClearedRef.current = onSessionCleared;

  const setUser = useCallback((next: SetStateAction<User | null>) => {
    const resolved =
      typeof next === 'function' ? next(userRef.current) : next;
    userRef.current = resolved;
    setUserState(resolved);
  }, []);

  const updateColorMode = useCallback((nextMode: ColorMode) => {
    colorModeRef.current = nextMode;
    setColorModeState(nextMode);
  }, []);

  const resetActiveSessionState = useCallback(() => {
    clearClientSessionArtifacts({
      onSessionCleared: onSessionClearedRef.current,
    });
    setUser(null);
    setIdleSecondsRemaining(null);
  }, [setUser]);

  const lockVaultWithNotice = useCallback(
    (reason: string) => {
      resetActiveSessionState();
      setLockNotice(reason);
      onViewChangeRef.current('auth');
    },
    [resetActiveSessionState]
  );

  const handleUpdateUser = useCallback(
    (updatedProps: Partial<User>) => {
      const current = userRef.current;
      if (!current) return;
      const updatedUser: User = { ...current, ...updatedProps };
      userRef.current = updatedUser;
      setUserState(updatedUser);
      updateVaultUser(updatedUser).catch((err) =>
        console.warn('Encrypted vault update error:', err)
      );
    },
    []
  );

  const handleToggleColorMode = useCallback(() => {
    const nextMode = resolveNextColorMode(colorModeRef.current);
    updateColorMode(nextMode);
    try {
      localStorage.setItem(COLOR_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
    const activeUser = userRef.current;
    applyHtmlTheme(nextMode, activeUser?.themePreference);
    if (activeUser) {
      handleUpdateUser({ colorMode: nextMode });
    }
  }, [handleUpdateUser, updateColorMode]);

  const handleThemeChange = useCallback(
    (theme: ThemeVariant) => {
      applyHtmlTheme(colorModeRef.current, theme);
      handleUpdateUser({ themePreference: theme });
    },
    [handleUpdateUser]
  );

  const hydrateEncryptedVault = useCallback(
    async (isActiveCheck: () => boolean = () => true) => {
      try {
        await initializeVault();
        const session = await getVaultSession();
        if (session) {
          if (isRememberedSessionValid(session.timestamp)) {
            const dbUser = await getVaultUser(session.email);
            if (dbUser && isActiveCheck() && !userRef.current) {
              setUser(dbUser);
              lastActivityRef.current = Date.now();
              const resolved = resolveThemeForUser(
                dbUser,
                colorModeRef.current
              );
              updateColorMode(resolved.colorMode);
              applyHtmlTheme(resolved.colorMode, resolved.themePreference);
              onViewChangeRef.current('dashboard');
              return;
            }
            if (userRef.current && isActiveCheck()) {
              return;
            }
          } else {
            clearVaultSession();
          }
        } else if (consumeInactivityLockFlag() && isActiveCheck()) {
          setLockNotice(
            'Your previous session was locked after 15 minutes of inactivity. Sign in again to unlock your encrypted vault.'
          );
        }
        if (isActiveCheck()) {
          onViewChangeRef.current('auth');
        }
      } catch (e) {
        console.warn('Vault hydration error:', e);
        clearVaultSession();
        if (isActiveCheck()) {
          onViewChangeRef.current('auth');
        }
      } finally {
        if (isActiveCheck()) setVaultReady(true);
      }
    },
    [setUser, updateColorMode]
  );

  const loginUser = useCallback(
    async (loggedInUser: User, rememberMe: boolean) => {
      setLockNotice(null);
      lastActivityRef.current = Date.now();
      if (rememberMe) {
        try {
          await saveVaultSession(loggedInUser.email);
        } catch (err) {
          console.warn('Could not persist remembered vault session:', err);
        }
      } else {
        clearVaultSession();
      }
      const resolved = resolveThemeForUser(loggedInUser, colorModeRef.current);
      updateColorMode(resolved.colorMode);
      applyHtmlTheme(resolved.colorMode, resolved.themePreference);
      setUser(loggedInUser);
      onViewChangeRef.current('dashboard');
    },
    [setUser, updateColorMode]
  );

  const signOut = useCallback(() => {
    resetActiveSessionState();
    setLockNotice(null);
    onViewChangeRef.current('auth');
  }, [resetActiveSessionState]);

  const staySignedIn = useCallback(() => {
    if (!userRef.current) return;
    lastActivityRef.current = Date.now();
    setIdleSecondsRemaining(null);
    touchVaultSessionActivity().catch(() => {});
  }, []);

  useEffect(() => {
    applyHtmlTheme(colorModeRef.current, 'obsidian-violet');

    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : null;
    if (params?.get('cert')) {
      onViewChangeRef.current('public-cert');
      setVaultReady(true);
      return;
    }

    let active = true;
    void hydrateEncryptedVault(() => active);
    return () => {
      active = false;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeUserEmail = user?.email ?? null;

  // 15-minute inactivity auto-lock monitor for client-side CryptoVault security
  useEffect(() => {
    if (!activeUserEmail) {
      setIdleSecondsRemaining(null);
      return;
    }

    lastActivityRef.current = Date.now();
    lastVaultTouchRef.current = Date.now();
    let active = true;
    let checkTimerId: ReturnType<typeof setTimeout> | null = null;

    const clearCheckTimer = () => {
      if (checkTimerId !== null) {
        clearTimeout(checkTimerId);
        checkTimerId = null;
      }
    };

    const scheduleCheck = (delayMs: number) => {
      clearCheckTimer();
      if (!active) return;
      checkTimerId = setTimeout(checkInactivity, delayMs);
    };

    const recordActivity = () => {
      const now = Date.now();
      const status = computeInactivityStatus(
        lastActivityRef.current,
        now,
        INACTIVITY_LOCK_TIMEOUT_MS
      );
      if (status.expired) {
        clearCheckTimer();
        lockVaultWithNotice(
          'Vault auto-locked after 15 minutes of inactivity. Sign in again to continue.'
        );
        return;
      }

      lastActivityRef.current = now;
      setIdleSecondsRemaining(null);
      scheduleCheck(5000);

      if (now - lastVaultTouchRef.current >= 30_000) {
        lastVaultTouchRef.current = now;
        touchVaultSessionActivity().catch(() => {});
      }
    };

    const checkInactivity = () => {
      if (!active) return;
      const status = computeInactivityStatus(
        lastActivityRef.current,
        Date.now(),
        INACTIVITY_LOCK_TIMEOUT_MS
      );
      if (status.expired) {
        clearCheckTimer();
        lockVaultWithNotice(
          'Vault auto-locked after 15 minutes of inactivity. Sign in again to continue.'
        );
        return;
      }
      setIdleSecondsRemaining(status.remainingSeconds);
      scheduleCheck(status.remainingSeconds !== null ? 1000 : 5000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'click',
    ];

    activityEvents.forEach((evt) =>
      window.addEventListener(evt, recordActivity, { passive: true })
    );
    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleCheck(5000);

    return () => {
      active = false;
      clearCheckTimer();
      activityEvents.forEach((evt) =>
        window.removeEventListener(evt, recordActivity)
      );
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeUserEmail, lockVaultWithNotice]);

  return {
    vaultReady,
    setVaultReady,
    user,
    setUser,
    colorMode,
    lockNotice,
    setLockNotice,
    idleSecondsRemaining,
    hydrateEncryptedVault,
    lockVaultWithNotice,
    handleUpdateUser,
    handleToggleColorMode,
    handleThemeChange,
    loginUser,
    signOut,
    staySignedIn,
  };
}
