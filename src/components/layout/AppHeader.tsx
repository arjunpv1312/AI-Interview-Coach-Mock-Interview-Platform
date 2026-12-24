import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ColorMode, ThemeVariant, User, ViewState } from '../../types';
import { useKeyPress } from '../../hooks/useKeyPress';
import { getNextMenuFocusIndex } from '../../lib/keyboardShortcuts';
import { normalizeThemeVariant } from '../../lib/prepAnalytics';
import { Logo } from '../Logo';
import {
  BookOpen,
  Check,
  Lock,
  LogOut,
  Menu,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  UserCircle,
  X,
} from 'lucide-react';

const THEME_OPTIONS: { id: ThemeVariant; label: string; swatch: string }[] = [
  { id: 'obsidian-violet', label: 'Obsidian Violet', swatch: 'bg-violet-600' },
  { id: 'amethyst', label: 'Deep Amethyst', swatch: 'bg-purple-500' },
  { id: 'orchid', label: 'Velvet Orchid', swatch: 'bg-fuchsia-500' },
  { id: 'carbon-plum', label: 'Carbon Plum', swatch: 'bg-violet-800' },
  { id: 'horizon-photonic', label: '5026 Photonic', swatch: 'bg-fuchsia-600' },
  { id: 'horizon-chronos', label: '5026 Chronos', swatch: 'bg-purple-800' },
];

const NAV_ITEMS: { id: ViewState; label: string; shortcut: string }[] = [
  { id: 'dashboard', label: 'Dashboard', shortcut: 'D' },
  { id: 'setup', label: 'Practice', shortcut: 'P' },
  { id: 'horizon', label: '5026 Lab', shortcut: 'L' },
  { id: 'bank', label: 'Bank', shortcut: 'B' },
  { id: 'history', label: 'History', shortcut: 'H' },
  { id: 'suggestions', label: 'Insights', shortcut: 'I' },
];

interface AppHeaderProps {
  view: ViewState;
  user: User | null;
  colorMode: ColorMode;
  idleSecondsRemaining: number | null;
  onNavigate: (view: ViewState) => void;
  onOpenGuide: (section: 'workflow' | 'resume' | 'studio' | 'security' | 'a11y') => void;
  onToggleColorMode: () => void;
  onThemeChange: (theme: ThemeVariant) => void;
  onSignOut: () => void;
  onStaySignedIn: () => void;
}

export function AppHeader({
  view,
  user,
  colorMode,
  idleSecondsRemaining,
  onNavigate,
  onOpenGuide,
  onToggleColorMode,
  onThemeChange,
  onSignOut,
  onStaySignedIn,
}: AppHeaderProps) {
  const [themeDropdown, setThemeDropdown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const themeButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const themeItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeTheme = normalizeThemeVariant(user?.themePreference);
  const displayName = user?.fullName?.trim() || 'Candidate';

  useEffect(() => {
    setMobileMenuOpen(false);
    setThemeDropdown(false);
  }, [user?.id, view]);

  useKeyPress(
    'Escape',
    () => {
      if (themeDropdown) {
        setThemeDropdown(false);
        themeButtonRef.current?.focus();
      } else if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    },
    { enabled: mobileMenuOpen || themeDropdown }
  );

  useEffect(() => {
    if (!themeDropdown) return;
    const menuContainer = themeMenuRef.current;
    const onPointerDown = (e: PointerEvent) => {
      if (menuContainer && !menuContainer.contains(e.target as Node)) {
        setThemeDropdown(false);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      const nextTarget = e.relatedTarget;
      if (
        menuContainer &&
        nextTarget instanceof Node &&
        !menuContainer.contains(nextTarget)
      ) {
        setThemeDropdown(false);
      }
    };
    const rafId = window.requestAnimationFrame(() => {
      const activeIndex = Math.max(
        0,
        THEME_OPTIONS.findIndex((opt) => opt.id === activeTheme)
      );
      themeItemRefs.current[activeIndex]?.focus();
    });
    window.addEventListener('pointerdown', onPointerDown);
    menuContainer?.addEventListener('focusout', onFocusOut);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', onPointerDown);
      menuContainer?.removeEventListener('focusout', onFocusOut);
    };
  }, [themeDropdown, activeTheme]);

  const handleThemeMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = themeItemRefs.current.findIndex(
      (el) => el === document.activeElement
    );
    const nextIndex = getNextMenuFocusIndex(
      currentIndex,
      e.key,
      THEME_OPTIONS.length
    );
    if (nextIndex === null) return;
    e.preventDefault();
    themeItemRefs.current[nextIndex]?.focus();
  };

  const handleNavigate = (nextView: ViewState) => {
    setMobileMenuOpen(false);
    setThemeDropdown(false);
    onNavigate(nextView);
  };

  return (
    <>
      <header className="border-b border-[#e4ddf5] dark:border-[#26193f] bg-white/90 dark:bg-black/90 backdrop-blur-lg sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            title="Dashboard (D)"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer rounded-lg"
          >
            <div className="w-8 h-8 rounded-lg border border-violet-300 dark:border-violet-500/35 overflow-hidden shrink-0">
              <Logo />
            </div>
            <span className="font-bold text-base tracking-tight text-[#140f1f] dark:text-white">
              InterviewCoach
            </span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                title={`${item.label} (${item.shortcut})`}
                aria-current={view === item.id ? 'page' : undefined}
                onClick={() => handleNavigate(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1 ${
                  view === item.id
                    ? 'text-violet-700 dark:text-violet-400 font-semibold border-b-2 border-violet-600 dark:border-violet-400'
                    : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenGuide('workflow')}
              className="p-2 rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white hover:bg-[#f3effb] dark:hover:bg-[#120b1f] transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-medium"
              aria-label="Open Platform Guide and Shortcuts"
              title="Platform Guide & Shortcuts (?)"
            >
              <BookOpen size={17} />
              <span className="hidden xl:inline">Guide</span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('security')}
              aria-current={view === 'security' ? 'page' : undefined}
              className={`p-2 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-medium ${
                view === 'security'
                  ? 'text-emerald-700 dark:text-emerald-400 bg-[#f3effb] dark:bg-[#120b1f]'
                  : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white hover:bg-[#f3effb] dark:hover:bg-[#120b1f]'
              }`}
              aria-label="Live Encryption and Security Audit"
              title="Live Encryption & Security Audit"
            >
              <ShieldCheck size={17} />
              <span className="hidden xl:inline">Security</span>
            </button>

            <button
              type="button"
              onClick={onToggleColorMode}
              className="p-2 rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white hover:bg-[#f3effb] dark:hover:bg-[#120b1f] transition-colors cursor-pointer"
              aria-label={
                colorMode === 'dark'
                  ? 'Switch to White Light Mode'
                  : 'Switch to Black Dark Mode'
              }
              title={
                colorMode === 'dark'
                  ? 'Switch to White Light Mode'
                  : 'Switch to Black Dark Mode'
              }
            >
              {colorMode === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <div className="relative" ref={themeMenuRef}>
              <button
                ref={themeButtonRef}
                type="button"
                onClick={() => setThemeDropdown((prev) => !prev)}
                onKeyDown={(e) => {
                  if (
                    !themeDropdown &&
                    (e.key === 'ArrowDown' || e.key === 'ArrowUp')
                  ) {
                    e.preventDefault();
                    setThemeDropdown(true);
                  }
                }}
                aria-expanded={themeDropdown}
                aria-haspopup="menu"
                aria-controls="theme-variant-menu"
                aria-label="Violet accent variants"
                className="p-2 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white rounded-lg hover:bg-[#f3effb] dark:hover:bg-[#120b1f] transition-colors cursor-pointer"
                title="Violet Theme Variants"
              >
                <Palette size={17} />
              </button>
              {themeDropdown && (
                <div
                  id="theme-variant-menu"
                  role="menu"
                  aria-label="Select violet accent palette"
                  onKeyDown={handleThemeMenuKeyDown}
                  className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#08050f] border border-[#e4ddf5] dark:border-[#26193f] rounded-xl shadow-2xl overflow-hidden z-[100]"
                >
                  {THEME_OPTIONS.map((opt, idx) => {
                    const isActive = activeTheme === opt.id;
                    return (
                      <button
                        ref={(el) => {
                          themeItemRefs.current[idx] = el;
                        }}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        key={opt.id}
                        onClick={() => {
                          onThemeChange(opt.id);
                          setThemeDropdown(false);
                          themeButtonRef.current?.focus();
                        }}
                        className={`w-full text-left px-4 py-3 text-xs flex items-center gap-3 cursor-pointer transition-colors focus:outline-none focus-visible:bg-[#f3effb] dark:focus-visible:bg-[#120b1f] ${
                          isActive
                            ? 'bg-violet-600/10 text-violet-800 dark:text-violet-200 font-semibold hover:bg-violet-600/15'
                            : 'font-medium text-[#140f1f] dark:text-[#f5f3ff] hover:bg-[#f3effb] dark:hover:bg-[#120b1f]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-3 h-3 rounded-full shrink-0 ${opt.swatch}`}
                        />
                        <span>{opt.label}</span>
                        {isActive && (
                          <Check
                            size={14}
                            aria-hidden="true"
                            className="ml-auto text-violet-700 dark:text-violet-400 shrink-0"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-[#362f47] dark:text-[#d8d0ea] pl-2 border-l border-[#e4ddf5] dark:border-[#26193f]">
              <UserCircle
                size={18}
                className="text-violet-700 dark:text-violet-400"
              />
              <span className="max-w-[110px] truncate">{displayName}</span>
              <button
                type="button"
                onClick={onSignOut}
                className="p-2 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white rounded-lg hover:bg-[#f3effb] dark:hover:bg-[#120b1f] transition-colors cursor-pointer"
                aria-label="Sign out"
                title="Sign Out"
              >
                <LogOut size={16} />
              </button>
            </div>

            <button
              ref={mobileMenuButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation-menu"
              aria-label="Toggle mobile navigation"
              className="md:hidden p-2 rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white hover:bg-[#f3effb] dark:hover:bg-[#120b1f] cursor-pointer"
            >
              {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            id="mobile-navigation-menu"
            aria-label="Mobile navigation"
            className="md:hidden border-t border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-[#08050f] px-4 py-3 space-y-1"
          >
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={view === item.id ? 'page' : undefined}
                onClick={() => handleNavigate(item.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
                  view === item.id
                    ? 'bg-violet-600/15 text-violet-700 dark:text-violet-300 font-semibold'
                    : 'text-[#362f47] dark:text-[#d8d0ea] hover:bg-[#f3effb] dark:hover:bg-[#120b1f]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              aria-current={view === 'security' ? 'page' : undefined}
              onClick={() => handleNavigate('security')}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer transition-colors ${
                view === 'security'
                  ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                  : 'text-[#362f47] dark:text-[#d8d0ea] hover:bg-[#f3effb] dark:hover:bg-[#120b1f]'
              }`}
            >
              Security Audit
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenGuide('workflow');
              }}
              className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-[#362f47] dark:text-[#d8d0ea] hover:bg-[#f3effb] dark:hover:bg-[#120b1f] cursor-pointer"
            >
              Platform Guide
            </button>
            <div className="pt-2 mt-2 border-t border-[#e4ddf5] dark:border-[#26193f] flex items-center justify-between px-3 py-1">
              <span className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] truncate">
                {displayName}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSignOut();
                }}
                className="text-xs font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* Pre-lock warning banner in final 60 seconds of inactivity */}
      {user && idleSecondsRemaining !== null && (
        <div
          role="status"
          aria-live="polite"
          className="relative z-40 bg-violet-100 dark:bg-violet-950/90 border-b border-violet-400 dark:border-violet-500/40 px-4 py-2.5 text-xs text-violet-950 dark:text-violet-100"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <Lock
                size={14}
                className="text-violet-700 dark:text-violet-300 shrink-0"
              />
              <span>
                Inactivity detected — CryptoVault session will lock in{' '}
                <strong className="font-mono tabular-nums text-violet-800 dark:text-purple-300">
                  {idleSecondsRemaining}s
                </strong>
                .
              </span>
            </div>
            <button
              type="button"
              onClick={onStaySignedIn}
              className="px-3 py-1 rounded-lg amoled-btn-primary text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              Stay Signed In
            </button>
          </div>
        </div>
      )}
    </>
  );
}
