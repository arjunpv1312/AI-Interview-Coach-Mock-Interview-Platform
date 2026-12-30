import React, { useEffect, useId, useRef, useState } from 'react';
import { ColorMode, User } from '../types';
import { Logo } from './Logo';
import {
  authenticateVaultUser,
  ensureFederatedOrDemoUser,
  generateSecureId,
  getVaultStorageWarning,
  initializeVault,
  registerVaultUser,
} from '../lib/CryptoVault';
import {
  LogIn,
  UserPlus,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Zap,
  ShieldCheck,
  FileText,
  Mic,
  BarChart3,
  CheckCircle2,
  ArrowRight,
  Lock,
  Sun,
  Moon,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  MIN_PASSWORD_LENGTH,
  evaluatePasswordStrength,
  sanitizeDisplayName,
  validateAuthFormSubmission,
} from '../lib/authFormRules';

interface AuthViewProps {
  onLogin: (user: User, rememberMe: boolean) => void;
  lockNotice?: string | null;
  onDismissLockNotice?: () => void;
  colorMode: ColorMode;
  onToggleColorMode: () => void;
}

export function AuthView({
  onLogin,
  lockNotice,
  onDismissLockNotice,
  colorMode,
  onToggleColorMode,
}: AuthViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [isLogin, setIsLogin] = useState(true);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [passwordlessDemo, setPasswordlessDemo] = useState(false);
  const [loadingAction, setLoadingAction] = useState<
    null | 'submit' | 'guest' | 'google' | 'github'
  >(null);
  const [unlockStep, setUnlockStep] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const formHeadingId = useId();
  const fullNameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const passwordStrengthId = useId();
  const confirmPasswordId = useId();
  const confirmMismatchId = useId();
  const forgotTimerRef = useRef<number | null>(null);
  const activeTimersRef = useRef<Set<number>>(new Set());
  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);

  const clearForgotTimer = () => {
    if (forgotTimerRef.current !== null) {
      window.clearTimeout(forgotTimerRef.current);
      forgotTimerRef.current = null;
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    const timers = activeTimersRef.current;
    void initializeVault()
      .then(() => {
        if (isMountedRef.current) {
          setStorageWarning(getVaultStorageWarning());
        }
      })
      .catch(() => {
        if (isMountedRef.current) {
          setStorageWarning(
            'WebCrypto secure storage is unavailable in this context. Profiles cannot be encrypted persistently.'
          );
        }
      });
    return () => {
      isMountedRef.current = false;
      clearForgotTimer();
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const strength = evaluatePasswordStrength(password);

  const waitCancellable = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = window.setTimeout(() => {
        activeTimersRef.current.delete(id);
        resolve();
      }, ms);
      activeTimersRef.current.add(id);
    });

  const completeChoreographedLogin = async (
    resolvedUser: User,
    remember: boolean
  ) => {
    if (prefersReducedMotion) {
      if (isMountedRef.current) {
        onLogin(resolvedUser, remember);
      }
      return;
    }
    setUnlockStep('Deriving PBKDF2-SHA-256 session key...');
    await waitCancellable(220);
    if (!isMountedRef.current) return;
    setUnlockStep('Verifying AES-256-GCM encrypted vault...');
    await waitCancellable(220);
    if (!isMountedRef.current) return;
    setUnlockStep('Entering InterviewCoach studio...');
    await waitCancellable(180);
    if (!isMountedRef.current) return;
    setUnlockStep(null);
    onLogin(resolvedUser, remember);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || loadingAction !== null) return;
    clearForgotTimer();
    setError('');
    setSuccess('');

    const validation = validateAuthFormSubmission({
      mode: isForgotPassword ? 'forgot' : isLogin ? 'login' : 'register',
      email,
      password,
      confirmPassword,
      passwordlessDemo,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    const trimmedEmail = validation.email;
    isSubmittingRef.current = true;
    setLoadingAction('submit');

    try {
      if (isForgotPassword) {
        // Constant response protects local vault accounts against email enumeration
        setSuccess(
          'Local encrypted vaults do not support remote password resets. Sign in with your original password or create a new local account.'
        );
        clearForgotTimer();
        forgotTimerRef.current = window.setTimeout(() => {
          forgotTimerRef.current = null;
          if (isMountedRef.current) {
            setIsForgotPassword(false);
          }
        }, 2200);
        return;
      }

      if (passwordlessDemo && isLogin) {
        const quickUser: User = {
          id: generateSecureId('demo'),
          email: trimmedEmail,
          fullName: sanitizeDisplayName(trimmedEmail.split('@')[0] || 'Candidate'),
          joinDate: new Date().toISOString(),
          totalInterviews: 0,
          averageScore: 0,
          themePreference: 'obsidian-violet',
          colorMode,
          authProvider: 'demo',
        };
        const res = await ensureFederatedOrDemoUser(
          quickUser,
          `demo-vault-${generateSecureId()}`
        );
        if (!isMountedRef.current) return;
        if (!res.ok || !res.user) {
          setError(
            res.error ||
              'Password-protected accounts require password authentication.'
          );
          return;
        }
        await completeChoreographedLogin(res.user, rememberMe);
        return;
      }

      if (isLogin) {
        const result = await authenticateVaultUser(trimmedEmail, password);
        if (!isMountedRef.current) return;
        if (!result.ok || !result.user) {
          setError(result.error || 'Authentication failed.');
          return;
        }
        await completeChoreographedLogin(result.user, rememberMe);
      } else {
        const newUser: User = {
          id: generateSecureId('usr'),
          email: trimmedEmail,
          fullName: sanitizeDisplayName(fullName),
          joinDate: new Date().toISOString(),
          totalInterviews: 0,
          averageScore: 0,
          themePreference: 'obsidian-violet',
          colorMode,
          authProvider: 'email',
        };
        const reg = await registerVaultUser(newUser, password);
        if (!isMountedRef.current) return;
        if (!reg.ok) {
          setError(reg.error || 'Registration failed.');
          return;
        }
        await completeChoreographedLogin(newUser, rememberMe);
      }
    } catch {
      if (isMountedRef.current) {
        setUnlockStep(null);
        setError('Encryption vault error while processing credentials.');
      }
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current) {
        setLoadingAction(null);
      }
    }
  };

  const handleInstantGuest = async () => {
    if (isSubmittingRef.current || loadingAction !== null) return;
    clearForgotTimer();
    setError('');
    setSuccess('');
    isSubmittingRef.current = true;
    setLoadingAction('guest');
    try {
      const guestUser: User = {
        id: 'guest-pro',
        email: 'demo@interviewcoach.local',
        fullName: 'Alex Rivera',
        joinDate: new Date().toISOString(),
        totalInterviews: 0,
        averageScore: 0,
        themePreference: 'obsidian-violet',
        colorMode,
        authProvider: 'guest',
      };
      const res = await ensureFederatedOrDemoUser(
        guestUser,
        `guest-vault-${generateSecureId()}`
      );
      if (!isMountedRef.current) return;
      if (!res.ok || !res.user) {
        setError(res.error || 'Could not initialize encrypted demo vault.');
        return;
      }
      await completeChoreographedLogin(res.user, rememberMe);
    } catch {
      if (isMountedRef.current) {
        setUnlockStep(null);
        setError('Could not initialize encrypted demo vault.');
      }
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current) {
        setLoadingAction(null);
      }
    }
  };

  const handleFederatedQuickConnect = async (provider: 'google' | 'github') => {
    if (isSubmittingRef.current || loadingAction !== null) return;
    clearForgotTimer();
    setError('');
    setSuccess('');
    isSubmittingRef.current = true;
    setLoadingAction(provider);
    try {
      const providerEmail =
        provider === 'google'
          ? 'jordan.demo@interviewcoach.local'
          : 'samir.demo@interviewcoach.local';
      const socialUser: User = {
        id: generateSecureId(provider),
        email: providerEmail,
        fullName: provider === 'google' ? 'Jordan Lee' : 'Samir Patel',
        joinDate: new Date().toISOString(),
        totalInterviews: 0,
        averageScore: 0,
        themePreference: 'obsidian-violet',
        colorMode,
        authProvider: provider,
      };
      const res = await ensureFederatedOrDemoUser(
        socialUser,
        `${provider}-vault-${generateSecureId()}`
      );
      if (!isMountedRef.current) return;
      if (!res.ok || !res.user) {
        setError(res.error || 'Could not establish encrypted quick-connect profile.');
        return;
      }
      await completeChoreographedLogin(res.user, rememberMe);
    } catch {
      if (isMountedRef.current) {
        setUnlockStep(null);
        setError('Could not establish encrypted quick-connect profile.');
      }
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current) {
        setLoadingAction(null);
      }
    }
  };

  const passwordsMismatch =
    !isLogin &&
    !isForgotPassword &&
    confirmPassword.length > 0 &&
    password !== confirmPassword;

  return (
    <div className="min-h-screen bg-white text-[#140f1f] dark:bg-black dark:text-[#f5f3ff] flex flex-col lg:flex-row relative overflow-hidden">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute -top-40 -left-40 w-[520px] h-[520px] rounded-full bg-violet-500/12 dark:bg-violet-600/16 blur-[140px]" />
        <div className="absolute bottom-0 right-0 w-[480px] h-[480px] rounded-full bg-purple-400/10 dark:bg-purple-500/12 blur-[150px]" />
      </div>

      {/* Choreographed Vault Decrypt Overlay */}
      <AnimatePresence>
        {unlockStep && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="status"
            aria-live="polite"
            className="fixed inset-0 z-[150] bg-white/90 dark:bg-black/92 backdrop-blur-md flex flex-col items-center justify-center p-6 gap-4"
          >
            <motion.div
              animate={prefersReducedMotion ? undefined : { scale: [0.96, 1.04, 1] }}
              transition={{ duration: 0.5, repeat: Infinity }}
              className="w-16 h-16 rounded-2xl bg-violet-600/15 border border-violet-500/50 flex items-center justify-center text-violet-700 dark:text-violet-300"
            >
              <ShieldCheck size={32} aria-hidden="true" />
            </motion.div>
            <div className="text-sm font-bold text-[#140f1f] dark:text-white tracking-tight">
              InterviewCoach Vault Unlock
            </div>
            <div className="text-xs font-mono text-violet-700 dark:text-violet-300">
              {unlockStep}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Left Showcase Panel */}
      <div className="hidden lg:flex lg:w-[52%] relative z-10 flex-col justify-between p-12 border-r border-[#e4ddf5] dark:border-[#26193f] bg-gradient-to-br from-[#faf8ff] via-white to-[#f5f3ff] dark:from-[#080412] dark:via-black dark:to-black">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl border border-violet-300 dark:border-violet-500/35 overflow-hidden shrink-0">
              <Logo />
            </div>
            <span className="text-lg font-bold tracking-tight text-[#140f1f] dark:text-white">
              InterviewCoach
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleColorMode}
            aria-label={
              colorMode === 'dark'
                ? 'Switch to White Light Mode'
                : 'Switch to Black Dark Mode'
            }
            className="px-3 py-1.5 rounded-lg border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-[#08050f] text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] hover:border-violet-500 flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {colorMode === 'dark' ? (
              <Sun size={14} aria-hidden="true" />
            ) : (
              <Moon size={14} aria-hidden="true" />
            )}
            <span>{colorMode === 'dark' ? 'White Mode' : 'Dark Mode'}</span>
          </button>
        </div>

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-xl space-y-8 my-auto py-8"
        >
          <div className="space-y-4">
            <p className="text-sm font-semibold text-violet-700 dark:text-violet-400">
              Zero-Knowledge Resume-Grounded Studio
            </p>
            <p className="text-4xl xl:text-5xl font-extrabold tracking-tight text-[#140f1f] dark:text-white leading-[1.12] [text-wrap:balance]">
              Practice with questions pulled straight from your resume.
            </p>
            <p className="text-[#5a5170] dark:text-[#a69cbe] text-base leading-relaxed">
              Upload your PDF, DOCX, or TXT resume with zero server retention.
              All profile records, resumes, and interview transcripts stay
              AES-256-GCM encrypted locally inside your browser vault.
            </p>
          </div>

          <div className="rounded-2xl border border-[#e4ddf5] dark:border-violet-500/25 bg-white dark:bg-[#08050f] p-6 space-y-5 shadow-xl shadow-violet-500/5 dark:shadow-violet-950/30 relative overflow-hidden">
            {!prefersReducedMotion && (
              <div
                aria-hidden="true"
                className="vault-scan-line pointer-events-none absolute inset-x-0 h-10 bg-gradient-to-b from-transparent via-violet-500/12 to-transparent"
              />
            )}
            <div className="flex items-center justify-between border-b border-[#e4ddf5] dark:border-[#26193f] pb-4 relative">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-violet-100 dark:bg-violet-600/20 border border-violet-300 dark:border-violet-500/35 flex items-center justify-center text-violet-700 dark:text-violet-400">
                  <Mic size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-[#140f1f] dark:text-white">
                    Live Resume Probe
                  </div>
                  <div className="text-xs text-[#5a5170] dark:text-[#a69cbe]">
                    System Design · Adaptive Level Calibration
                  </div>
                </div>
              </div>
              <span className="text-xs font-mono text-purple-700 dark:text-purple-400 tabular-nums">
                Turn 01 / 28:40
              </span>
            </div>

            <div className="space-y-3 text-sm relative">
              <div className="rounded-xl bg-[#faf8ff] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f] p-3.5 text-[#140f1f] dark:text-[#e9e4f5] leading-relaxed">
                “I noticed on your resume you scaled a Redis caching layer to cut
                checkout latency by 42%. How did you prevent cache stampedes
                during peak flash sales?”
              </div>
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="rounded-xl bg-[#faf8ff] dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#5a5170] dark:text-[#a69cbe] mb-1">
                    <FileText
                      size={13}
                      aria-hidden="true"
                      className="text-violet-700 dark:text-violet-400"
                    />
                    <span>Resume Hook</span>
                  </div>
                  <div className="text-sm font-semibold text-[#140f1f] dark:text-white tabular-nums">
                    94% Match
                  </div>
                </div>
                <div className="rounded-xl bg-[#faf8ff] dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#5a5170] dark:text-[#a69cbe] mb-1">
                    <BarChart3
                      size={13}
                      aria-hidden="true"
                      className="text-purple-700 dark:text-purple-400"
                    />
                    <span>Depth Score</span>
                  </div>
                  <div className="text-sm font-semibold text-[#140f1f] dark:text-white tabular-nums">
                    88 / 100
                  </div>
                </div>
                <div className="rounded-xl bg-[#faf8ff] dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#5a5170] dark:text-[#a69cbe] mb-1">
                    <ShieldCheck
                      size={13}
                      aria-hidden="true"
                      className="text-emerald-700 dark:text-emerald-400"
                    />
                    <span>Vault Cipher</span>
                  </div>
                  <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                    AES-256-GCM
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 text-xs text-[#5a5170] dark:text-[#a69cbe]">
            <div className="flex items-center gap-2">
              <CheckCircle2
                size={15}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>AES-256-GCM Vault</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2
                size={15}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>PBKDF2-SHA-256 Auth</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2
                size={15}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>Zero Server Retention</span>
            </div>
          </div>
        </motion.div>

        <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] flex items-center gap-2">
          <Lock
            size={12}
            aria-hidden="true"
            className="text-violet-700 dark:text-violet-400"
          />
          <span>End-to-End Encrypted Local Vault</span>
          <span aria-hidden="true">·</span>
          <span>15m Inactivity Auto-Lock</span>
        </div>
      </div>

      {/* Right Auth Form Column */}
      <div className="flex-1 relative z-10 flex items-center justify-center p-4 sm:p-10 min-w-0">
        <motion.section
          aria-labelledby={formHeadingId}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md space-y-6 bg-[#faf8ff] dark:bg-[#08050f]/95 border border-[#e4ddf5] dark:border-[#26193f] rounded-2xl p-5 sm:p-8 shadow-2xl min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 lg:hidden mb-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl border border-violet-300 dark:border-violet-500/35 overflow-hidden shrink-0">
                <Logo />
              </div>
              <span className="font-bold text-base text-[#140f1f] dark:text-white truncate">
                InterviewCoach
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleColorMode}
              aria-label={
                colorMode === 'dark'
                  ? 'Switch to White Light Mode'
                  : 'Switch to Black Dark Mode'
              }
              className="px-3 py-1.5 rounded-lg border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] hover:border-violet-500 flex items-center gap-1.5 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              {colorMode === 'dark' ? (
                <Sun size={14} aria-hidden="true" />
              ) : (
                <Moon size={14} aria-hidden="true" />
              )}
              <span>{colorMode === 'dark' ? 'White Mode' : 'Dark Mode'}</span>
            </button>
          </div>

          <div className="space-y-2 min-w-0">
            <h1
              id={formHeadingId}
              className="text-2xl font-bold tracking-tight text-[#140f1f] dark:text-white break-words"
            >
              {isForgotPassword
                ? 'Local Vault Recovery'
                : isLogin
                  ? 'Sign in to your encrypted studio'
                  : 'Create your encrypted account'}
            </h1>
            <p className="text-sm text-[#5a5170] dark:text-[#a69cbe] break-words">
              {isForgotPassword
                ? 'Vault data is stored locally in your browser with no remote password server.'
                : isLogin
                  ? 'PBKDF2 hashed credentials and per-account AES-256-GCM local vault.'
                  : 'Your profile and resume are encrypted locally per account before saving.'}
            </p>
          </div>

          {storageWarning && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5 min-w-0"
            >
              <AlertCircle
                size={15}
                aria-hidden="true"
                className="shrink-0 mt-0.5"
              />
              <span className="leading-relaxed min-w-0 break-words">
                {storageWarning}
              </span>
            </div>
          )}

          {lockNotice && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-violet-600/10 border border-violet-500/40 text-violet-900 dark:text-violet-200 text-xs flex items-start justify-between gap-3 min-w-0"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Lock
                  size={15}
                  aria-hidden="true"
                  className="text-violet-700 dark:text-violet-400 shrink-0 mt-0.5"
                />
                <span className="leading-relaxed min-w-0 break-words">
                  {lockNotice}
                </span>
              </div>
              {onDismissLockNotice && (
                <button
                  type="button"
                  onClick={onDismissLockNotice}
                  className="rounded px-1 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white text-xs font-semibold shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}

          {!isForgotPassword && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleInstantGuest}
                disabled={loadingAction !== null}
                aria-busy={loadingAction === 'guest'}
                className="w-full py-3 px-4 rounded-xl amoled-btn-primary text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#faf8ff] dark:focus-visible:ring-offset-[#08050f]"
              >
                {loadingAction === 'guest' ? (
                  <>
                    <Loader2
                      size={17}
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    <span>Unlocking Encrypted Demo Vault...</span>
                  </>
                ) : (
                  <>
                    <Zap size={17} aria-hidden="true" />
                    <span>Instant Local Demo Profile</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </>
                )}
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleFederatedQuickConnect('google')}
                  disabled={loadingAction !== null}
                  aria-busy={loadingAction === 'google'}
                  title="Local browser persona (no external OAuth)"
                  className="py-2.5 px-3 rounded-xl bg-white dark:bg-[#120b1f] hover:bg-[#f3effb] dark:hover:bg-[#1b112e] border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 text-[#140f1f] dark:text-[#e9e4f5] text-xs font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  {loadingAction === 'google' ? (
                    <Loader2
                      size={15}
                      aria-hidden="true"
                      className="animate-spin text-violet-600 dark:text-violet-400"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-violet-700 text-white text-[10px] font-bold flex items-center justify-center"
                    >
                      J
                    </span>
                  )}
                  <span>Sample: Jordan Lee</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleFederatedQuickConnect('github')}
                  disabled={loadingAction !== null}
                  aria-busy={loadingAction === 'github'}
                  title="Local browser persona (no external OAuth)"
                  className="py-2.5 px-3 rounded-xl bg-white dark:bg-[#120b1f] hover:bg-[#f3effb] dark:hover:bg-[#1b112e] border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 text-[#140f1f] dark:text-[#e9e4f5] text-xs font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  {loadingAction === 'github' ? (
                    <Loader2
                      size={15}
                      aria-hidden="true"
                      className="animate-spin text-violet-600 dark:text-violet-400"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-purple-700 text-white text-[10px] font-bold flex items-center justify-center"
                    >
                      S
                    </span>
                  )}
                  <span>Sample: Samir Patel</span>
                </button>
              </div>
              <p className="text-[11px] text-center text-[#5a5170] dark:text-[#a69cbe]">
                Quick-start profiles stay 100% local in your browser vault (no external OAuth).
              </p>

              <div className="relative flex py-2 items-center">
                <div className="flex-grow border-t border-[#e4ddf5] dark:border-[#26193f]" />
                <span className="flex-shrink mx-3 text-xs text-[#5a5170] dark:text-[#a69cbe]">
                  or continue with email
                </span>
                <div className="flex-grow border-t border-[#e4ddf5] dark:border-[#26193f]" />
              </div>
            </div>
          )}

          <div className="space-y-3">
            {error && (
              <div
                role="alert"
                className="p-3.5 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-start justify-between gap-2.5 text-rose-700 dark:text-rose-300 text-xs font-medium min-w-0"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle
                    size={16}
                    aria-hidden="true"
                    className="shrink-0 mt-0.5"
                  />
                  <p className="min-w-0 break-words leading-relaxed">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setError('')}
                  aria-label="Dismiss error message"
                  className="p-1 rounded-md hover:bg-rose-500/15 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            )}

            {success && (
              <div
                role="status"
                className="p-3.5 bg-emerald-500/10 border border-emerald-500/40 rounded-xl flex items-start justify-between gap-2.5 text-emerald-700 dark:text-emerald-300 text-xs font-medium min-w-0"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <CheckCircle2
                    size={16}
                    aria-hidden="true"
                    className="shrink-0 mt-0.5"
                  />
                  <p className="min-w-0 break-words leading-relaxed">
                    {success}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearForgotTimer();
                    setSuccess('');
                  }}
                  aria-label="Dismiss status message"
                  className="p-1 rounded-md hover:bg-emerald-500/15 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            aria-busy={loadingAction === 'submit'}
            className="space-y-4"
          >
            {!isLogin && !isForgotPassword && (
              <div>
                <label
                  htmlFor={fullNameId}
                  className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id={fullNameId}
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-4 py-3 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 transition-all"
                  placeholder="Arjun PV"
                />
              </div>
            )}

            <div>
              <label
                htmlFor={emailId}
                className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] mb-1.5"
              >
                Email Address
              </label>
              <input
                id={emailId}
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-4 py-3 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 transition-all"
                placeholder="you@domain.com"
              />
            </div>

            {!isForgotPassword && !(passwordlessDemo && isLogin) && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={passwordId}
                    className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea]"
                  >
                    Password
                  </label>
                  {isLogin && (
                    <button
                      type="button"
                      disabled={loadingAction !== null}
                      onClick={() => {
                        clearForgotTimer();
                        setIsForgotPassword(true);
                        setShowPassword(false);
                        setShowConfirmPassword(false);
                        setError('');
                        setSuccess('');
                        setLiveAnnouncement('Opened local vault recovery view.');
                      }}
                      className="rounded px-1 text-xs text-violet-700 dark:text-violet-400 hover:text-violet-600 dark:hover:text-violet-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id={passwordId}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    required={!passwordlessDemo}
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={256}
                    aria-describedby={
                      !isLogin && password.length > 0
                        ? passwordStrengthId
                        : undefined
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-4 py-3 pr-11 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 transition-all"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    disabled={loadingAction !== null}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    {showPassword ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </div>
                {!isLogin && password.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div
                      role="progressbar"
                      aria-label="Password strength"
                      aria-valuemin={0}
                      aria-valuemax={4}
                      aria-valuenow={strength.score}
                      aria-valuetext={strength.label}
                      className="grid grid-cols-4 gap-1.5"
                    >
                      {[1, 2, 3, 4].map((step) => (
                        <div
                          key={step}
                          className={`h-1 rounded-full transition-colors ${
                            strength.score >= step
                              ? strength.barClass
                              : 'bg-[#e4ddf5] dark:bg-[#26193f]'
                          }`}
                        />
                      ))}
                    </div>
                    <div
                      id={passwordStrengthId}
                      className="text-[11px] font-medium text-[#5a5170] dark:text-[#a69cbe]"
                    >
                      {strength.label} (PBKDF2 120k rounds)
                    </div>
                  </div>
                )}
              </div>
            )}

            {!isLogin && !isForgotPassword && (
              <div className="space-y-1.5">
                <label
                  htmlFor={confirmPasswordId}
                  className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea]"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id={confirmPasswordId}
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={256}
                    aria-invalid={passwordsMismatch}
                    aria-describedby={
                      passwordsMismatch ? confirmMismatchId : undefined
                    }
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={`w-full bg-white dark:bg-black border rounded-xl px-4 py-3 pr-11 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 transition-all ${
                      passwordsMismatch
                        ? 'border-rose-500/70 focus:ring-rose-500'
                        : 'border-[#e4ddf5] dark:border-[#26193f] focus:ring-violet-500'
                    }`}
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    disabled={loadingAction !== null}
                    aria-label={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                    aria-pressed={showConfirmPassword}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </div>
                {passwordsMismatch && (
                  <p
                    id={confirmMismatchId}
                    role="alert"
                    className="text-[11px] text-rose-600 dark:text-rose-400"
                  >
                    Passwords do not match yet.
                  </p>
                )}
              </div>
            )}

            {!isForgotPassword && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <label className="flex items-center gap-2 text-[#5a5170] dark:text-[#a69cbe] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black accent-violet-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  />
                  <span>Remember encrypted session (7d)</span>
                </label>

                {isLogin && (
                  <button
                    type="button"
                    disabled={loadingAction !== null}
                    aria-pressed={passwordlessDemo}
                    onClick={() => {
                      setPasswordlessDemo(!passwordlessDemo);
                      setError('');
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                      passwordlessDemo
                        ? 'bg-violet-600/15 border-violet-500/50 text-violet-700 dark:text-violet-300'
                        : 'bg-white dark:bg-black border-[#e4ddf5] dark:border-[#26193f] text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                    }`}
                  >
                    {passwordlessDemo
                      ? 'Local Demo Mode: On'
                      : 'Local Demo Mode'}
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loadingAction !== null}
              aria-busy={loadingAction === 'submit'}
              className="w-full bg-[#140f1f] dark:bg-[#120b1f] hover:bg-violet-700 dark:hover:bg-violet-600 border border-violet-500/40 text-white font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#faf8ff] dark:focus-visible:ring-offset-[#08050f]"
            >
              {loadingAction === 'submit' ? (
                <>
                  <Loader2
                    size={18}
                    aria-hidden="true"
                    className="animate-spin"
                  />
                  <span>
                    {isForgotPassword
                      ? 'Checking encrypted vault...'
                      : isLogin
                        ? 'Decrypting vault...'
                        : 'Encrypting account...'}
                  </span>
                </>
              ) : (
                <>
                  {!isForgotPassword &&
                    (isLogin ? (
                      <LogIn size={18} aria-hidden="true" />
                    ) : (
                      <UserPlus size={18} aria-hidden="true" />
                    ))}
                  <span>
                    {isForgotPassword
                      ? 'Show Local Recovery Info'
                      : isLogin
                        ? passwordlessDemo
                          ? 'Continue with Local Demo'
                          : 'Sign In Securely'
                        : 'Create Encrypted Account'}
                  </span>
                </>
              )}
            </button>
          </form>

          <div className="pt-2 text-center border-t border-[#e4ddf5] dark:border-[#26193f]">
            <button
              type="button"
              disabled={loadingAction !== null}
              onClick={() => {
                clearForgotTimer();
                setShowPassword(false);
                setShowConfirmPassword(false);
                if (isForgotPassword) {
                  setIsForgotPassword(false);
                  setError('');
                  setSuccess('');
                  setLiveAnnouncement('Returned to sign in.');
                } else {
                  const nextIsLogin = !isLogin;
                  setIsLogin(nextIsLogin);
                  setPasswordlessDemo(false);
                  setError('');
                  setSuccess('');
                  setPassword('');
                  setConfirmPassword('');
                  setLiveAnnouncement(
                    nextIsLogin
                      ? 'Switched to sign in form.'
                      : 'Switched to create account form.'
                  );
                }
              }}
              className="rounded px-1 text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-violet-700 dark:hover:text-violet-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer pt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              {isForgotPassword
                ? 'Back to Sign In'
                : isLogin
                  ? "Don't have an account? Create one"
                  : 'Already have an account? Sign in'}
            </button>
          </div>
        </motion.section>
      </div>
    </div>
  );
}
