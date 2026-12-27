import React from 'react';
import { RefreshCw, Home, AlertTriangle } from 'lucide-react';
import {
  forceFreshReload,
  isChunkLoadError,
  isReloadInProgress,
  triggerChunkRecoveryReload,
} from '../lib/lazyWithRetry';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
  silent?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  isAutoReloading: boolean;
  retryCount: number;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      isChunkError: false,
      isAutoReloading: false,
      retryCount: 0,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const chunkErr = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      isAutoReloading: chunkErr && isReloadInProgress(),
      errorMessage: error?.message || 'An unexpected error occurred while rendering this view.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary] Unhandled render error:', error?.message, info?.componentStack);
    if (!this.props.silent && isChunkLoadError(error)) {
      const started = triggerChunkRecoveryReload();
      if (started && !this.state.isAutoReloading) {
        this.setState({ isAutoReloading: true });
      }
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        isChunkError: false,
        isAutoReloading: false,
        retryCount: 0,
        errorMessage: '',
      });
    }
  }

  handleRetry = () => {
    // Chunk/dynamic-import rejections are cached by React.lazy(), and repeated render retries
    // after a first in-place reset need a cache-busting reload to fetch fresh HTML and assets.
    if (this.state.isChunkError || this.state.retryCount >= 1) {
      forceFreshReload();
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      isChunkError: false,
      isAutoReloading: false,
      retryCount: prev.retryCount + 1,
      errorMessage: '',
    }));
  };

  handleGoHome = () => {
    this.setState({
      hasError: false,
      isChunkError: false,
      isAutoReloading: false,
      retryCount: 0,
      errorMessage: '',
    });
    if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.silent) {
      return null;
    }

    if (this.state.isAutoReloading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-white px-4 py-12">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-[#163326]" />
            <p className="text-sm font-medium text-slate-600">Loading the latest update…</p>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-stone-900">
            {this.state.isChunkError ? 'A newer version is ready' : "Couldn't load this page"}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {this.state.isChunkError
              ? 'This page needs a quick refresh to load the latest update.'
              : 'Something interrupted this view. You can try again right away or head back to the homepage.'}
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleRetry}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              {this.state.isChunkError ? 'Refresh now' : 'Try again'}
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
            >
              <Home className="h-4 w-4" />
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
