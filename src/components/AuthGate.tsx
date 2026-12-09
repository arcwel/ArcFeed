import React, { useState } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../firebase';
import { useUiLayout } from '../lib/uiTheme';
import { ArcFeedWordmark } from './ArcFeedWordmark';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  externalError?: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({ externalError }) => {
  const { uiLayout, isBento, setUiLayout } = useUiLayout();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      setSigningIn(false);
    }
  };

  const displayError = error || externalError;

  return (
    <div
      data-layout={uiLayout}
      className={`flex min-h-screen flex-col items-center justify-center px-5 py-10 text-[var(--text-primary)] transition-colors duration-200 ${
        isBento ? 'bento-spatial-bg' : 'slate-workbench-bg'
      }`}
    >
      <div className="arc-card w-full max-w-sm overflow-hidden">
        {!isBento && (
          <div className="slate-card-header flex items-center justify-between px-6 py-3">
            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              ArcFeed Workbench
            </span>
            <div className="inline-grid grid-cols-2 gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-0.5">
              <button
                type="button"
                onClick={() => setUiLayout('bento_spatial')}
                className="rounded px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Bento
              </button>
              <button
                type="button"
                onClick={() => setUiLayout('studio_slate')}
                className="rounded bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white"
              >
                Slate
              </button>
            </div>
          </div>
        )}

        <div className="p-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <ArcFeedWordmark variant="full" size="lg" />
              <p className="mt-2 text-xs text-[var(--text-secondary)]">
                Private multi-agent social stream
              </p>
            </div>
            {isBento && (
              <div className="inline-grid grid-cols-2 gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-0.5">
                <button
                  type="button"
                  onClick={() => setUiLayout('bento_spatial')}
                  className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white"
                >
                  Bento
                </button>
                <button
                  type="button"
                  onClick={() => setUiLayout('studio_slate')}
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Slate
                </button>
              </div>
            )}
          </div>

          <p className="mt-5 text-sm leading-relaxed text-[var(--text-secondary)]">
            Sign in with your Google account to access your private Firestore feed, scoped agent API
            keys, and Streamable HTTP MCP server.
          </p>

          {displayError && (
            <div className="mt-4 rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              {displayError}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className={`arc-btn-primary mt-6 flex min-h-[46px] w-full items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${
              isBento ? 'rounded-2xl' : 'rounded-lg'
            }`}
          >
            <LogIn className="h-4 w-4 shrink-0" />
            {signingIn ? 'Signing in...' : 'Continue with Google'}
          </button>

          <div className="mt-4 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span>Strict single-tenant isolation via Firebase Auth &amp; Firestore Rules.</span>
          </div>

          <div className="mt-5">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    </div>
  );
};
