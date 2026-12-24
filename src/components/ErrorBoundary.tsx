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
}

const REPEAT_CRASH_WINDOW_MS = 2000;

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    repeatError: false,
  };

  private headingRef = createRef<HTMLHeadingElement>();
  private lastResetAt = 0;

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary] Unhandled view render error:', error, {
      componentStack: info?.componentStack,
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
      this.setState({ hasError: false, repeatError: false });
      return;
    }

    if (!prevState.hasError && this.state.hasError) {
      this.headingRef.current?.focus();
    }
  }

  handleResetView = () => {
    this.lastResetAt = Date.now();
    this.setState({ hasError: false, repeatError: false });
    this.props.onReset?.();
  };

  handleReloadPage = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      const { repeatError } = this.state;
      return (
        <div className="min-h-screen bg-white dark:bg-black text-[#140f1f] dark:text-[#f5f3ff] flex items-center justify-center p-6">
          <div
            role="alert"
            aria-labelledby="error-boundary-title"
            aria-describedby="error-boundary-desc"
            className="max-w-md w-full amoled-surface rounded-2xl p-8 text-center space-y-5 border border-[#e4ddf5] dark:border-[#26193f]"
          >
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1
                id="error-boundary-title"
                ref={this.headingRef}
                tabIndex={-1}
                className="text-lg font-bold outline-none"
              >
                Something Interrupted This View
              </h1>
              <p
                id="error-boundary-desc"
                className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed"
              >
                {repeatError
                  ? 'This view ran into the same issue again. Your encrypted local profile and completed session records remain intact—reloading the page should restore a clean workspace.'
                  : 'Your encrypted local profile and completed session records remain intact. Try resetting this view or reloading the workspace.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleResetView}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs cursor-pointer ${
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
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs cursor-pointer ${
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
        </div>
      );
    }

    return this.props.children;
  }
}
