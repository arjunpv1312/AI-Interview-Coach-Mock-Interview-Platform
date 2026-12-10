import React, { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface AuthViewProps {
  onLogin: (user: User, rememberMe: boolean) => void;
  lockNotice?: string | null;
  onDismissLockNotice?: () => void;
  colorMode: ColorMode;
  onToggleColorMode: () => void;
}

function evaluatePasswordStrength(pwd: string): {
  score: number;
  label: string;
  barClass: string;
} {
  if (!pwd) return { score: 0, label: 'Enter at least 6 characters', barClass: 'bg-zinc-500' };
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  if (score <= 1) return { score: 1, label: 'Basic entropy', barClass: 'bg-amber-500' };
  if (score === 2) return { score: 2, label: 'Moderate entropy', barClass: 'bg-violet-500' };
  if (score === 3) return { score: 3, label: 'Strong entropy', barClass: 'bg-violet-400' };
  return { score: 4, label: 'High cryptographic entropy', barClass: 'bg-emerald-500' };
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
  const forgotTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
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
      if (forgotTimerRef.current !== null) {
        window.clearTimeout(forgotTimerRef.current);
      }
    };
  }, []);

  const strength = evaluatePasswordStrength(password);

  const completeChoreographedLogin = async (
    resolvedUser: User,
    remember: boolean
  ) => {
    if (prefersReducedMotion) {
      onLogin(resolvedUser, remember);
      return;
    }
    setUnlockStep('Deriving PBKDF2-SHA-256 session key...');
    await new Promise((r) => setTimeout(r, 220));
    if (!isMountedRef.current) return;
    setUnlockStep('Verifying AES-256-GCM encrypted vault...');
    await new Promise((r) => setTimeout(r, 220));
    if (!isMountedRef.current) return;
    setUnlockStep('Entering InterviewCoach studio...');
    await new Promise((r) => setTimeout(r, 180));
    if (!isMountedRef.current) return;
    setUnlockStep(null);
    onLogin(resolvedUser, remember);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoadingAction('submit');

    try {
      if (isForgotPassword) {
        // Constant response protects local vault accounts against email enumeration
        setSuccess(
          'Local encrypted vaults do not support remote password resets. Sign in with your original password or create a new local account.'
        );
        if (forgotTimerRef.current !== null) {
          window.clearTimeout(forgotTimerRef.current);
        }
        forgotTimerRef.current = window.setTimeout(() => {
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
          fullName: trimmedEmail.split('@')[0] || 'Candidate',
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
        if (!result.ok || !result.user) {
          setError(result.error || 'Authentication failed.');
          return;
        }
        await completeChoreographedLogin(result.user, rememberMe);
      } else {
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
        const newUser: User = {
          id: generateSecureId('usr'),
          email: trimmedEmail,
          fullName: fullName.trim() || 'Candidate',
          joinDate: new Date().toISOString(),
          totalInterviews: 0,
          averageScore: 0,
          themePreference: 'obsidian-violet',
          colorMode,
          authProvider: 'email',
        };
        const reg = await registerVaultUser(newUser, password);
        if (!reg.ok) {
          setError(reg.error || 'Registration failed.');
          return;
        }
        await completeChoreographedLogin(newUser, rememberMe);
      }
    } catch {
      setUnlockStep(null);
      setError('Encryption vault error while processing credentials.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleInstantGuest = async () => {
    setError('');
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
      if (!res.ok || !res.user) {
        setError(res.error || 'Could not initialize encrypted demo vault.');
        return;
      }
      await completeChoreographedLogin(res.user, rememberMe);
    } catch {
      setUnlockStep(null);
      setError('Could not initialize encrypted demo vault.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleFederatedQuickConnect = async (provider: 'google' | 'github') => {
    setError('');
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
      if (!res.ok || !res.user) {
        setError(res.error || 'Could not establish encrypted quick-connect profile.');
        return;
      }
      await completeChoreographedLogin(res.user, rememberMe);
    } catch {
      setUnlockStep(null);
      setError('Could not establish encrypted quick-connect profile.');
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#140f1f] dark:bg-black dark:text-[#f5f3ff] flex flex-col lg:flex-row relative overflow-hidden">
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
              <ShieldCheck size={32} />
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
            className="px-3 py-1.5 rounded-lg border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-[#08050f] text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] hover:border-violet-500 flex items-center gap-1.5 cursor-pointer"
          >
            {colorMode === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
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
            <h1 className="text-4xl xl:text-5xl font-extrabold tracking-tight text-[#140f1f] dark:text-white leading-[1.12] [text-wrap:balance]">
              Practice with questions pulled straight from your resume.
            </h1>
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
                  <Mic size={18} />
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
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>AES-256-GCM Vault</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2
                size={15}
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>PBKDF2-SHA-256 Auth</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2
                size={15}
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span>Zero Server Retention</span>
            </div>
          </div>
        </motion.div>

        <div className="text-xs text-[#5a5170] dark:text-[#a69cbe] flex items-center gap-2">
          <Lock size={12} className="text-violet-700 dark:text-violet-400" />
          <span>End-to-End Encrypted Local Vault</span>
          <span aria-hidden="true">·</span>
          <span>15m Inactivity Auto-Lock</span>
        </div>
      </div>

      {/* Right Auth Form Column */}
      <div className="flex-1 relative z-10 flex items-center justify-center p-6 sm:p-10">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md space-y-6 bg-[#faf8ff] dark:bg-[#08050f]/95 border border-[#e4ddf5] dark:border-[#26193f] rounded-2xl p-7 sm:p-8 shadow-2xl"
        >
          <div className="flex items-center justify-between lg:hidden mb-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl border border-violet-300 dark:border-violet-500/35 overflow-hidden">
                <Logo />
              </div>
              <span className="font-bold text-base text-[#140f1f] dark:text-white">
                InterviewCoach
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleColorMode}
              className="px-3 py-1.5 rounded-lg border border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black text-xs font-semibold text-[#362f47] dark:text-[#d8d0ea] flex items-center gap-1.5 cursor-pointer"
            >
              {colorMode === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              <span>{colorMode === 'dark' ? 'White Mode' : 'Dark Mode'}</span>
            </button>
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-[#140f1f] dark:text-white">
              {isForgotPassword
                ? 'Local Vault Recovery'
                : isLogin
                  ? 'Sign in to your encrypted studio'
                  : 'Create your encrypted account'}
            </h2>
            <p className="text-sm text-[#5a5170] dark:text-[#a69cbe]">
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
              className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span className="leading-relaxed">{storageWarning}</span>
            </div>
          )}

          {lockNotice && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-violet-600/10 border border-violet-500/40 text-violet-900 dark:text-violet-200 text-xs flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <Lock
                  size={15}
                  className="text-violet-700 dark:text-violet-400 shrink-0 mt-0.5"
                />
                <span className="leading-relaxed">{lockNotice}</span>
              </div>
              {onDismissLockNotice && (
                <button
                  type="button"
                  onClick={onDismissLockNotice}
                  className="text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white text-xs font-semibold shrink-0 cursor-pointer"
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
                className="w-full py-3 px-4 rounded-xl amoled-btn-primary text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
              >
                {loadingAction === 'guest' ? (
                  <>
                    <Loader2 size={17} className="animate-spin" />
                    <span>Unlocking Encrypted Demo Vault...</span>
                  </>
                ) : (
                  <>
                    <Zap size={17} />
                    <span>Instant Local Demo Profile</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleFederatedQuickConnect('google')}
                  disabled={loadingAction !== null}
                  title="Local browser persona (no external OAuth)"
                  className="py-2.5 px-3 rounded-xl bg-white dark:bg-[#120b1f] hover:bg-[#f3effb] dark:hover:bg-[#1b112e] border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 text-[#140f1f] dark:text-[#e9e4f5] text-xs font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
                >
                  {loadingAction === 'google' ? (
                    <Loader2
                      size={15}
                      className="animate-spin text-violet-600 dark:text-violet-400"
                    />
                  ) : (
                    <span className="w-4 h-4 rounded-full bg-violet-700 text-white text-[10px] font-bold flex items-center justify-center">
                      J
                    </span>
                  )}
                  <span>Sample: Jordan Lee</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleFederatedQuickConnect('github')}
                  disabled={loadingAction !== null}
                  title="Local browser persona (no external OAuth)"
                  className="py-2.5 px-3 rounded-xl bg-white dark:bg-[#120b1f] hover:bg-[#f3effb] dark:hover:bg-[#1b112e] border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 text-[#140f1f] dark:text-[#e9e4f5] text-xs font-semibold flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
                >
                  {loadingAction === 'github' ? (
                    <Loader2
                      size={15}
                      className="animate-spin text-violet-600 dark:text-violet-400"
                    />
                  ) : (
                    <span className="w-4 h-4 rounded-full bg-purple-700 text-white text-[10px] font-bold flex items-center justify-center">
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

          <div aria-live="polite" className="space-y-3">
            {error && (
              <div
                role="alert"
                className="p-3.5 bg-rose-500/10 border border-rose-500/40 rounded-xl flex items-center gap-2.5 text-rose-700 dark:text-rose-300 text-xs font-medium"
              >
                <AlertCircle size={16} className="shrink-0" />
                <p>{error}</p>
              </div>
            )}

            {success && (
              <div
                role="status"
                className="p-3.5 bg-emerald-500/10 border border-emerald-500/40 rounded-xl flex items-center gap-2.5 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
              >
                <CheckCircle2 size={16} className="shrink-0" />
                <p>{success}</p>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && !isForgotPassword && (
              <div>
                <label
                  htmlFor="auth-fullname"
                  className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="auth-fullname"
                  type="text"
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
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-4 py-3 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 transition-all"
                placeholder="you@domain.com"
              />
            </div>

            {!isForgotPassword && !(passwordlessDemo && isLogin) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea]"
                  >
                    Password
                  </label>
                  {isLogin && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsForgotPassword(true);
                        setError('');
                      }}
                      className="text-xs text-violet-700 dark:text-violet-400 hover:text-violet-600 dark:hover:text-violet-300 transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required={!passwordlessDemo}
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-4 py-3 pr-11 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 transition-all"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {!isLogin && password.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="grid grid-cols-4 gap-1.5">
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
                    <div className="text-[11px] font-medium text-[#5a5170] dark:text-[#a69cbe]">
                      {strength.label} (PBKDF2 120k rounds)
                    </div>
                  </div>
                )}
              </div>
            )}

            {!isLogin && !isForgotPassword && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl px-4 py-3 pr-11 text-sm text-[#140f1f] dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500 transition-all"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    aria-label={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={17} />
                    ) : (
                      <Eye size={17} />
                    )}
                  </button>
                </div>
              </div>
            )}

            {!isForgotPassword && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <label className="flex items-center gap-2 text-[#5a5170] dark:text-[#a69cbe] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black accent-violet-600 cursor-pointer"
                  />
                  <span>Remember encrypted session (7d)</span>
                </label>

                {isLogin && (
                  <button
                    type="button"
                    aria-pressed={passwordlessDemo}
                    onClick={() => setPasswordlessDemo(!passwordlessDemo)}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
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
              className="w-full bg-[#140f1f] dark:bg-[#120b1f] hover:bg-violet-700 dark:hover:bg-violet-600 border border-violet-500/40 text-white font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
            >
              {loadingAction === 'submit' ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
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
                    (isLogin ? <LogIn size={18} /> : <UserPlus size={18} />)}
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
              onClick={() => {
                if (isForgotPassword) {
                  setIsForgotPassword(false);
                } else {
                  setIsLogin(!isLogin);
                  setError('');
                  setSuccess('');
                  setPassword('');
                  setConfirmPassword('');
                }
              }}
              className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer pt-2"
            >
              {isForgotPassword
                ? 'Back to Sign In'
                : isLogin
                  ? "Don't have an account? Create one"
                  : 'Already have an account? Sign in'}
            </button>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
