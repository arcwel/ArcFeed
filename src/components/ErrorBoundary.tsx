import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed?.error) {
        message = `${parsed.error}${parsed.path ? ` (${parsed.operationType} on ${parsed.path})` : ''}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ArcFeed ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-6 text-[var(--text-primary)]">
          <div className="w-full max-w-md rounded-[var(--card-radius)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center gap-2.5 text-[var(--text-primary)]">
              <AlertTriangle className="h-5 w-5 shrink-0 text-[var(--danger)]" />
              <h1 className="text-base font-semibold">Something went wrong</h1>
            </div>
            <p className="mt-3 text-[14px] leading-relaxed text-[var(--text-secondary)] break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="arc-btn-primary mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-[var(--control-radius)] px-4 text-[14px] font-medium"
            >
              <RotateCcw className="h-4 w-4" />
              Reload ArcFeed
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
