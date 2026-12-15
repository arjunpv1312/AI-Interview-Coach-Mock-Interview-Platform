import { useCallback, useEffect, useRef, useState } from 'react';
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

const COLOR_MODE_STORAGE_KEY = 'ic_color_mode';

export function applyHtmlTheme(
  mode: ColorMode,
  variant?: ThemeVariant | string
) {
  const root = document.documentElement;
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
  const synth =
    options?.speech !== undefined
      ? options.speech
      : typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis
        : null;
  if (synth) {
    synth.cancel();
  }
  options?.onSessionCleared?.();
}

export function useEncryptedVaultSession({
  onViewChange,
  onSessionCleared,
}: UseEncryptedVaultSessionOptions) {
  const [vaultReady, setVaultReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [idleSecondsRemaining, setIdleSecondsRemaining] = useState<number | null>(
    null
  );
  const [colorMode, setColorMode] = useState<ColorMode>(() => {
    try {
      const saved = localStorage.getItem(COLOR_MODE_STORAGE_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const lastActivityRef = useRef<number>(Date.now());
  const lastVaultTouchRef = useRef<number>(0);
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const onSessionClearedRef = useRef(onSessionCleared);
  onSessionClearedRef.current = onSessionCleared;

  const resetActiveSessionState = useCallback(() => {
    clearClientSessionArtifacts({
      onSessionCleared: onSessionClearedRef.current,
    });
    setUser(null);
    setIdleSecondsRemaining(null);
  }, []);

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
      setUser((prev) => {
        if (!prev) return prev;
        const updatedUser = { ...prev, ...updatedProps };
        updateVaultUser(updatedUser).catch((err) =>
          console.warn('Encrypted vault update error:', err)
        );
        return updatedUser;
      });
    },
    []
  );

  const handleToggleColorMode = useCallback(() => {
    setColorMode((prevMode) => {
      const nextMode: ColorMode = prevMode === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(COLOR_MODE_STORAGE_KEY, nextMode);
      } catch {
        // ignore storage errors
      }
      applyHtmlTheme(nextMode, user?.themePreference);
      if (user) {
        handleUpdateUser({ colorMode: nextMode });
      }
      return nextMode;
    });
  }, [handleUpdateUser, user]);

  const handleThemeChange = useCallback(
    (theme: ThemeVariant) => {
      applyHtmlTheme(colorMode, theme);
      handleUpdateUser({ themePreference: theme });
    },
    [colorMode, handleUpdateUser]
  );

  const hydrateEncryptedVault = useCallback(
    async (isActiveCheck: () => boolean = () => true) => {
      try {
        await initializeVault();
        const session = await getVaultSession();
        if (session) {
          const oneWeek = 7 * 24 * 60 * 60 * 1000;
          if (Date.now() - session.timestamp < oneWeek) {
            const dbUser = await getVaultUser(session.email);
            if (dbUser && isActiveCheck()) {
              setUser(dbUser);
              lastActivityRef.current = Date.now();
              const resolvedMode = dbUser.colorMode || colorMode;
              setColorMode(resolvedMode);
              applyHtmlTheme(
                resolvedMode,
                dbUser.themePreference || 'obsidian-violet'
              );
              onViewChangeRef.current('dashboard');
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
    [colorMode]
  );

  const loginUser = useCallback(
    async (loggedInUser: User, rememberMe: boolean) => {
      setLockNotice(null);
      lastActivityRef.current = Date.now();
      if (rememberMe) {
        await saveVaultSession(loggedInUser.email);
      } else {
        clearVaultSession();
      }
      const nextMode = loggedInUser.colorMode || colorMode;
      setColorMode(nextMode);
      applyHtmlTheme(nextMode, loggedInUser.themePreference || 'obsidian-violet');
      setUser(loggedInUser);
      onViewChangeRef.current('dashboard');
    },
    [colorMode]
  );

  const signOut = useCallback(() => {
    resetActiveSessionState();
    setLockNotice(null);
    onViewChangeRef.current('auth');
  }, [resetActiveSessionState]);

  const staySignedIn = useCallback(() => {
    lastActivityRef.current = Date.now();
    setIdleSecondsRemaining(null);
    touchVaultSessionActivity().catch(() => {});
  }, []);

  useEffect(() => {
    applyHtmlTheme(colorMode, 'obsidian-violet');

    const params = new URLSearchParams(window.location.search);
    if (params.get('cert')) {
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

  // 15-minute inactivity auto-lock monitor for client-side CryptoVault security
  useEffect(() => {
    if (!user) {
      setIdleSecondsRemaining(null);
      return;
    }

    lastActivityRef.current = Date.now();
    lastVaultTouchRef.current = Date.now();

    const recordActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current >= INACTIVITY_LOCK_TIMEOUT_MS) {
        lockVaultWithNotice(
          'Vault auto-locked after 15 minutes of inactivity. Sign in again to continue.'
        );
        return;
      }

      lastActivityRef.current = now;
      setIdleSecondsRemaining(null);

      if (now - lastVaultTouchRef.current >= 30_000) {
        lastVaultTouchRef.current = now;
        touchVaultSessionActivity().catch(() => {});
      }
    };

    const checkInactivity = () => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remainingMs = INACTIVITY_LOCK_TIMEOUT_MS - elapsed;
      if (remainingMs <= 0) {
        lockVaultWithNotice(
          'Vault auto-locked after 15 minutes of inactivity. Sign in again to continue.'
        );
        return;
      }
      if (remainingMs <= 60_000) {
        setIdleSecondsRemaining(Math.ceil(remainingMs / 1000));
      } else {
        setIdleSecondsRemaining(null);
      }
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
    const intervalId = setInterval(checkInactivity, 5000);

    return () => {
      activityEvents.forEach((evt) =>
        window.removeEventListener(evt, recordActivity)
      );
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(intervalId);
    };
  }, [user, lockVaultWithNotice]);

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
