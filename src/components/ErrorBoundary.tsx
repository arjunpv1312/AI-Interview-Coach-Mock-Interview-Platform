import React, { Component, ErrorInfo, ReactNode, createRef } from 'react';
import { AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  repeatError: boolean;
  reloadBlocked: boolean;
}

const REPEAT_CRASH_WINDOW_MS = 2000;

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  private static nextInstanceId = 0;

  state: ErrorBoundaryState = {
    hasError: false,
    repeatError: false,
    reloadBlocked: false,
  };

  private readonly instanceId = ++ErrorBoundary.nextInstanceId;
  private readonly titleId = `error-boundary-title-${this.instanceId}`;
  private readonly descId = `error-boundary-desc-${this.instanceId}`;
  private headingRef = createRef<HTMLHeadingElement>();
  private lastResetAt = 0;

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary] Unhandled view render error:', {
      name: error?.name || 'Error',
      hasComponentStack: Boolean(info?.componentStack),
    });
    if (
      this.lastResetAt > 0 &&
      Date.now() - this.lastResetAt < REPEAT_CRASH_WINDOW_MS
    ) {
      this.setState({ repeatError: true });
    }
  }

  componentDidUpdate(
    prevProps: ErrorBoundaryProps,
    prevState: ErrorBoundaryState
  ) {
    if (
      this.state.hasError &&
      this.props.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.lastResetAt = 0;
      this.setState({
        hasError: false,
        repeatError: false,
        reloadBlocked: false,
      });
      return;
    }

    if (
      (!prevState.hasError && this.state.hasError) ||
      (!prevState.repeatError && this.state.repeatError)
    ) {
      this.headingRef.current?.focus();
    }
  }

  handleResetView = () => {
    this.lastResetAt = Date.now();
    this.setState({
      hasError: false,
      repeatError: false,
      reloadBlocked: false,
    });
    try {
      this.props.onReset?.();
    } catch (resetError) {
      console.error('[AppErrorBoundary] Reset handler failed:', {
        name: resetError instanceof Error ? resetError.name : 'Error',
      });
    }
  };

  handleReloadPage = () => {
    if (typeof window === 'undefined') return;
    try {
      window.location.reload();
    } catch {
      this.setState({ reloadBlocked: true });
    }
  };

  render() {
    if (this.state.hasError) {
      const { repeatError, reloadBlocked } = this.state;
      return (
        <main className="min-h-screen bg-white dark:bg-black text-[#140f1f] dark:text-[#f5f3ff] flex items-center justify-center p-4 sm:p-6">
          <div
            role="alert"
            aria-labelledby={this.titleId}
            aria-describedby={this.descId}
            className="max-w-md w-full min-w-0 amoled-surface rounded-2xl p-6 sm:p-8 text-center space-y-5 border border-[#e4ddf5] dark:border-[#26193f]"
          >
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} aria-hidden="true" />
            </div>
            <div className="space-y-2 min-w-0">
              <h1
                id={this.titleId}
                ref={this.headingRef}
                tabIndex={-1}
                className="text-lg font-bold outline-none break-words"
              >
                Something Interrupted This View
              </h1>
              <p
                id={this.descId}
                className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words"
              >
                {repeatError
                  ? 'This view ran into the same issue again. Your encrypted local profile and completed session records remain intact—reloading the page should restore a clean workspace.'
                  : 'Your encrypted local profile and completed session records remain intact. Try resetting this view or reloading the workspace.'}
              </p>
              {reloadBlocked && (
                <p
                  role="status"
                  className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 break-words"
                >
                  Automatic reload was blocked by your browser. Please refresh
                  this tab manually.
                </p>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleResetView}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black ${
                  repeatError
                    ? 'bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 font-semibold'
                    : 'amoled-btn-primary text-white font-bold'
                }`}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset View</span>
              </button>
              <button
                type="button"
                onClick={this.handleReloadPage}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black ${
                  repeatError
                    ? 'amoled-btn-primary text-white font-bold'
                    : 'bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 font-semibold'
                }`}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Reload Page</span>
              </button>
            </div>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
