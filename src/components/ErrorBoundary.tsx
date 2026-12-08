import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

const ReactBaseComponent = Component as unknown as new (
  props: ErrorBoundaryProps
) => {
  props: ErrorBoundaryProps;
  state: ErrorBoundaryState;
  setState: (next: Partial<ErrorBoundaryState>) => void;
};

export class ErrorBoundary extends ReactBaseComponent {
  state: ErrorBoundaryState = {
    hasError: false,
  };

  constructor(props: ErrorBoundaryProps) {
    super(props);
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary] Unhandled view render error:', error, {
      componentStack: info?.componentStack,
    });
  }

  handleResetView = () => {
    this.setState({ hasError: false });
  };

  handleReloadPage = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-white dark:bg-black text-[#140f1f] dark:text-[#f5f3ff] flex items-center justify-center p-6">
          <div className="max-w-md w-full amoled-surface rounded-2xl p-8 text-center space-y-5 border border-[#e4ddf5] dark:border-[#26193f]">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} />
            </div>
            <div className="space-y-2">
              <h1 className="text-lg font-bold">
                Something Interrupted This View
              </h1>
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                Your encrypted local profile and completed session records
                remain intact. Try resetting this view or reloading the
                workspace.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleResetView}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl amoled-btn-primary text-white text-xs font-bold cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Reset View</span>
              </button>
              <button
                type="button"
                onClick={this.handleReloadPage}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] hover:border-violet-500/50 text-xs font-semibold cursor-pointer"
              >
                <RefreshCw size={14} />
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
