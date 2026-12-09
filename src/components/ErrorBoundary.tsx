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
        <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] p-6 text-[#F5F5F5]">
          <div className="w-full max-w-md rounded-xl border border-[#356CF6] bg-[#141414] p-6">
            <div className="flex items-center gap-2.5 text-[#F5F5F5]">
              <AlertTriangle className="h-5 w-5 text-[#EF4444] shrink-0" />
              <h1 className="text-base font-semibold">Something went wrong</h1>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#A3A3A3] break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#356CF6] px-4 py-2 text-sm font-medium text-white hover:bg-[#2958D8] transition-colors"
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
