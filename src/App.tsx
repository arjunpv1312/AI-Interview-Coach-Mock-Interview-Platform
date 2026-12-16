/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { Suspense, lazy, useState, useRef, useCallback, useEffect } from 'react';
import type { ComponentType } from 'react';
import {
  ChatMessage,
  ViewState,
  InterviewSession,
  InterviewConfig,
} from './types';
import {
  deleteVaultUser,
  generateSecureId,
  getVaultUser,
  updateVaultUser,
} from './lib/CryptoVault';
import {
  clearAllPrewarmedTurns,
  prewarmOpeningTurn,
} from './lib/interviewPrewarm';
import { clearCachedApiSession } from './lib/sessionToken';
import { buildUpdatedUserAfterEvaluation } from './lib/prepAnalytics';
import { useGlobalShortcuts } from './hooks/useKeyPress';
import { useEncryptedVaultSession } from './hooks/useEncryptedVaultSession';
import { AppHeader } from './components/layout/AppHeader';
import { AppFooter } from './components/layout/AppFooter';
import { AuthView } from './components/AuthView';
import { Loader2, Lock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

function lazyNamed<
  TModule extends { [K in TName]: ComponentType<any> },
  TName extends keyof TModule & string
>(loader: () => Promise<TModule>, exportName: TName) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] };
  });
}

const DashboardView = lazyNamed(
  () => import('./components/DashboardView'),
  'DashboardView'
);
const SetupView = lazyNamed(
  () => import('./components/SetupView'),
  'SetupView'
);
const LiveInterviewView = lazyNamed(
  () => import('./components/LiveInterviewView'),
  'LiveInterviewView'
);
const ResultsView = lazyNamed(
  () => import('./components/ResultsView'),
  'ResultsView'
);
const QuestionBankView = lazyNamed(
  () => import('./components/QuestionBankView'),
  'QuestionBankView'
);
const HistoryView = lazyNamed(
  () => import('./components/HistoryView'),
  'HistoryView'
);
const SimulationView = lazyNamed(
  () => import('./components/SimulationView'),
  'SimulationView'
);
const CertificateView = lazyNamed(
  () => import('./components/CertificateView'),
  'CertificateView'
);
const SuggestionsView = lazyNamed(
  () => import('./components/SuggestionsView'),
  'SuggestionsView'
);
const LearnerView = lazyNamed(
  () => import('./components/LearnerView'),
  'LearnerView'
);
const HorizonLabView = lazyNamed(
  () => import('./components/HorizonLabView'),
  'HorizonLabView'
);
const SecurityView = lazyNamed(
  () => import('./components/SecurityView'),
  'SecurityView'
);
const PublicCertificateView = lazyNamed(
  () => import('./components/PublicCertificateView'),
  'PublicCertificateView'
);
const GuideModal = lazyNamed(
  () => import('./components/GuideModal'),
  'GuideModal'
);

const pageTransition = {
  duration: 0.3,
  ease: [0.16, 1, 0.3, 1] as const,
};

function ViewLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex-1 min-h-[320px] flex flex-col items-center justify-center gap-3 text-xs font-mono text-[#5a5170] dark:text-[#a69cbe]"
    >
      <Loader2
        size={22}
        className="animate-spin text-violet-700 dark:text-violet-400"
      />
      <span>Loading workspace module...</span>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<ViewState>('auth');
  const [sessionParams, setSessionParams] = useState<InterviewConfig | null>(
    null
  );
  const [setupPrefill, setSetupPrefill] =
    useState<Partial<InterviewConfig> | null>(null);
  const [currentSession, setCurrentSession] =
    useState<InterviewSession | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideSection, setGuideSection] = useState<
    'workflow' | 'resume' | 'studio' | 'security' | 'a11y'
  >('workflow');
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);

  const shortcutToastTimerRef = useRef<number | null>(null);

  const clearInterviewWorkspaceState = useCallback(() => {
    clearAllPrewarmedTurns();
    clearCachedApiSession();
    setSessionParams(null);
    setCurrentSession(null);
    setSetupPrefill(null);
    setGuideOpen(false);
  }, []);

  const {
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
  } = useEncryptedVaultSession({
    onViewChange: setView,
    onSessionCleared: clearInterviewWorkspaceState,
  });

  const launchSetupWithPrefill = (prefill: Partial<InterviewConfig>) => {
    setSetupPrefill(prefill);
    setView('setup');
  };

  const navigateTo = useCallback((nextView: ViewState) => {
    if (nextView === 'setup') setSetupPrefill(null);
    setView(nextView);
  }, []);

  useEffect(() => {
    return () => {
      if (shortcutToastTimerRef.current) {
        window.clearTimeout(shortcutToastTimerRef.current);
      }
    };
  }, []);

  const announceShortcut = useCallback((message: string) => {
    setShortcutToast(message);
    if (shortcutToastTimerRef.current) {
      window.clearTimeout(shortcutToastTimerRef.current);
    }
    shortcutToastTimerRef.current = window.setTimeout(() => {
      setShortcutToast(null);
    }, 1800);
  }, []);

  const shortcutsEnabled = Boolean(
    user && view !== 'auth' && view !== 'live' && view !== 'public-cert'
  );

  useGlobalShortcuts(
    [
      {
        key: 'd',
        label: 'D',
        description: 'Open Dashboard',
        handler: () => {
          setGuideOpen(false);
          navigateTo('dashboard');
          announceShortcut('D · Dashboard');
        },
      },
      {
        key: 'p',
        label: 'P',
        description: 'Open Practice Setup',
        handler: () => {
          setGuideOpen(false);
          navigateTo('setup');
          announceShortcut('P · Practice Setup');
        },
      },
      {
        key: 'l',
        label: 'L',
        description: 'Open 5026 Horizon Lab',
        handler: () => {
          setGuideOpen(false);
          navigateTo('horizon');
          announceShortcut('L · 5026 Horizon Lab');
        },
      },
      {
        key: 'b',
        label: 'B',
        description: 'Open Question Bank',
        handler: () => {
          setGuideOpen(false);
          navigateTo('bank');
          announceShortcut('B · Question Bank');
        },
      },
      {
        key: 'h',
        label: 'H',
        description: 'Open History',
        handler: () => {
          setGuideOpen(false);
          navigateTo('history');
          announceShortcut('H · History');
        },
      },
      {
        key: 'i',
        label: 'I',
        description: 'Open AI Insights',
        handler: () => {
          setGuideOpen(false);
          navigateTo('suggestions');
          announceShortcut('I · Insights');
        },
      },
      {
        key: 's',
        label: 'S',
        description: 'Open Security Audit',
        handler: () => {
          setGuideOpen(false);
          navigateTo('security');
          announceShortcut('S · Security Audit');
        },
      },
      {
        key: 't',
        label: 'T',
        description: 'Toggle Color Mode',
        handler: () => {
          handleToggleColorMode();
          announceShortcut(
            colorMode === 'dark' ? 'T · Light Mode' : 'T · Dark Mode'
          );
        },
      },
      {
        key: '?',
        label: '?',
        description: 'Toggle Keyboard Shortcuts & Guide',
        handler: () => {
          setGuideSection('a11y');
          setGuideOpen((prev) => !prev);
        },
      },
    ],
    { enabled: shortcutsEnabled }
  );

  const handleExitPublicCert = useCallback(() => {
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore history API failure
    }
    if (user) {
      setView('dashboard');
      return;
    }
    setVaultReady(false);
    void hydrateEncryptedVault();
  }, [hydrateEncryptedVault, setVaultReady, user]);

  const handleStartInterview = (config: InterviewConfig) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const unlockUtterance = new SpeechSynthesisUtterance('');
      unlockUtterance.volume = 0;
      window.speechSynthesis.speak(unlockUtterance);
    }

    void prewarmOpeningTurn(config);
    setSessionParams(config);
    setView('live');
  };

  const handleCompleteInterview = (
    history: ChatMessage[],
    tierMeta?: { baseTier: number; finalTier: number; peakTier: number }
  ) => {
    if (!sessionParams) return;
    const session: InterviewSession = {
      id: generateSecureId('sess'),
      userId: user?.id || 'anon',
      company: sessionParams.company,
      role: sessionParams.role,
      type: sessionParams.type,
      difficulty: sessionParams.difficulty,
      experience: sessionParams.experience,
      baseTier: tierMeta?.baseTier,
      finalTier: tierMeta?.finalTier,
      peakTier: tierMeta?.peakTier,
      startTime: new Date().toISOString(),
      history,
      resumeProfile: sessionParams.resumeProfile || null,
    };
    setCurrentSession(session);
    setView('results');
  };

  const cancelInterview = () => {
    setView('dashboard');
    setSessionParams(null);
  };

  if (!vaultReady) {
    return (
      <div className="min-h-screen bg-white text-[#140f1f] dark:bg-black dark:text-[#f5f3ff] flex flex-col items-center justify-center gap-4">
        <div className="w-11 h-11 rounded-xl border border-violet-300 dark:border-violet-500/30 bg-[#faf8ff] dark:bg-[#08050f] flex items-center justify-center text-violet-700 dark:text-violet-400">
          <Lock size={20} />
        </div>
        <div className="text-xs font-mono text-[#5a5170] dark:text-[#a69cbe]">
          Unlocking AES-256-GCM Encrypted Vault...
        </div>
      </div>
    );
  }

  const showChrome =
    view !== 'live' && view !== 'auth' && view !== 'public-cert';

  return (
    <div className="min-h-screen bg-white text-[#140f1f] dark:bg-black dark:text-[#f5f3ff] font-sans selection:bg-violet-600/30 overflow-x-hidden relative flex flex-col transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-violet-700 focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Subtle Violet atmospheric depth */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute -top-[35%] -left-[15%] w-[60%] h-[60%] rounded-full bg-violet-500/10 dark:bg-violet-600/12 blur-[150px]" />
        <div className="absolute top-[55%] -right-[15%] w-[55%] h-[55%] rounded-full bg-purple-400/10 dark:bg-purple-500/10 blur-[160px]" />
      </div>

      {showChrome && (
        <AppHeader
          view={view}
          user={user}
          colorMode={colorMode}
          idleSecondsRemaining={idleSecondsRemaining}
          onNavigate={navigateTo}
          onOpenGuide={(section) => {
            setGuideSection(section);
            setGuideOpen(true);
          }}
          onToggleColorMode={handleToggleColorMode}
          onThemeChange={handleThemeChange}
          onSignOut={signOut}
          onStaySignedIn={staySignedIn}
        />
      )}

      {/* Main Content */}
      <main
        id="main-content"
        className={`relative z-10 flex-1 flex flex-col ${
          view === 'auth' || view === 'public-cert'
            ? 'p-0'
            : view === 'live'
              ? 'px-4 sm:px-6 py-4'
              : 'px-4 sm:px-6 py-8'
        }`}
      >
        <Suspense fallback={<ViewLoadingFallback />}>
          <AnimatePresence mode="wait">
            {view === 'auth' && (
              <motion.div
                key="auth"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={pageTransition}
                className="flex-1 flex flex-col"
              >
                <AuthView
                  lockNotice={lockNotice}
                  onDismissLockNotice={() => setLockNotice(null)}
                  colorMode={colorMode}
                  onToggleColorMode={handleToggleColorMode}
                  onLogin={loginUser}
                />
              </motion.div>
            )}
            {view === 'public-cert' && (
              <motion.div
                key="public-cert"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={pageTransition}
                className="flex-1 flex flex-col"
              >
                <PublicCertificateView onExit={handleExitPublicCert} />
              </motion.div>
            )}
            {view === 'dashboard' && user && (
              <motion.div
                key="dashboard"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <DashboardView
                  user={user}
                  colorMode={colorMode}
                  onOpenGuide={() => setGuideOpen(true)}
                  onNavigate={navigateTo}
                  onUpdateUser={handleUpdateUser}
                  onLaunchPrefill={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'setup' && (
              <motion.div
                key="setup"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <SetupView
                  savedResume={user?.resumeProfile}
                  prefillConfig={setupPrefill}
                  onSaveResume={(resume) =>
                    handleUpdateUser({ resumeProfile: resume })
                  }
                  onStart={(cfg) => {
                    setSetupPrefill(null);
                    handleStartInterview(cfg);
                  }}
                  onCancel={() => {
                    setSetupPrefill(null);
                    cancelInterview();
                  }}
                />
              </motion.div>
            )}
            {view === 'live' && sessionParams && (
              <motion.div
                key="live"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={pageTransition}
                className="w-full flex justify-center"
              >
                <LiveInterviewView
                  config={sessionParams}
                  onComplete={handleCompleteInterview}
                  onCancel={cancelInterview}
                />
              </motion.div>
            )}
            {view === 'results' && currentSession && user && (
              <motion.div
                key="results"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <ResultsView
                  session={currentSession}
                  onRetake={() => setView('setup')}
                  onDashboard={() => setView('dashboard')}
                  onSaveScore={async (score) => {
                    if (user && user.email) {
                      const latestUser = (await getVaultUser(user.email)) || user;
                      const updatedUser = buildUpdatedUserAfterEvaluation(
                        latestUser,
                        currentSession,
                        score
                      );
                      if (!updatedUser) return;
                      await updateVaultUser(updatedUser);
                      setUser(updatedUser);
                    }
                  }}
                />
              </motion.div>
            )}
            {view === 'bank' && (
              <motion.div
                key="bank"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <QuestionBankView
                  user={user}
                  onNavigate={setView}
                  onUpdateUser={handleUpdateUser}
                  onPracticeQuestion={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'history' && user && (
              <motion.div
                key="history"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <HistoryView
                  user={user}
                  onNavigate={setView}
                  onUpdateUser={handleUpdateUser}
                  onPracticeSession={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'simulation' && user && (
              <motion.div
                key="simulation"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <SimulationView
                  user={user}
                  onNavigate={setView}
                  onLaunchSession={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'certificate' && user && (
              <motion.div
                key="certificate"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={pageTransition}
              >
                <CertificateView user={user} onNavigate={setView} />
              </motion.div>
            )}
            {view === 'suggestions' && user && (
              <motion.div
                key="suggestions"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={pageTransition}
              >
                <SuggestionsView
                  user={user}
                  onNavigate={setView}
                  onUpdateUser={handleUpdateUser}
                  onLaunchTopic={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'learner' && user && (
              <motion.div
                key="learner"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={pageTransition}
              >
                <LearnerView
                  user={user}
                  onNavigate={setView}
                  onPracticeConcept={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'horizon' && user && (
              <motion.div
                key="horizon"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={pageTransition}
              >
                <HorizonLabView
                  user={user}
                  onNavigate={setView}
                  onLaunchTrack={launchSetupWithPrefill}
                />
              </motion.div>
            )}
            {view === 'security' && user && (
              <motion.div
                key="security"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={pageTransition}
              >
                <SecurityView
                  currentUserEmail={user.email}
                  onNavigate={setView}
                  onUserUpdated={(updatedUser) => setUser(updatedUser)}
                  onLockNow={() =>
                    lockVaultWithNotice(
                      'Vault locked manually. Sign in again to decrypt your session.'
                    )
                  }
                  onDeleteAccount={async () => {
                    if (user.email) {
                      await deleteVaultUser(user.email);
                    }
                    setUser(null);
                    clearInterviewWorkspaceState();
                    setLockNotice(
                      'Account profile and isolated encryption key permanently deleted from this browser.'
                    );
                    setView('auth');
                  }}
                  onVaultWiped={() => {
                    setUser(null);
                    clearInterviewWorkspaceState();
                    setLockNotice(null);
                    setView('auth');
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </Suspense>
      </main>

      {showChrome && <AppFooter />}

      {shortcutToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[110] rounded-xl bg-white dark:bg-[#08050f] border border-violet-500/50 px-3.5 py-2 text-xs font-mono font-semibold text-violet-800 dark:text-violet-200 shadow-lg pointer-events-none"
        >
          {shortcutToast}
        </div>
      )}

      {guideOpen && (
        <Suspense fallback={null}>
          <GuideModal
            isOpen={guideOpen}
            initialSection={guideSection}
            onClose={() => setGuideOpen(false)}
            onNavigate={navigateTo}
            colorMode={colorMode}
            onToggleColorMode={handleToggleColorMode}
          />
        </Suspense>
      )}
    </div>
  );
}
