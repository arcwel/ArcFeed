import React, { useEffect, useState } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../firebase';
import { useUiLayout } from '../lib/uiTheme';
import { ArcFeedWordmark } from './ArcFeedWordmark';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  externalError?: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({ externalError }) => {
  const { uiLayout } = useUiLayout();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (externalError) {
      setSigningIn(false);
    }
  }, [externalError]);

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
      className="bento-spatial-bg flex min-h-screen flex-col items-center justify-center px-5 py-10 text-[var(--text-primary)]"
    >
      <div className="arc-card w-full max-w-sm overflow-hidden">
        <div className="p-7">
          <ArcFeedWordmark variant="full" size="lg" />

          <p className="mt-5 text-[15px] leading-relaxed text-[var(--text-primary)]">
            Your private feed where your AI agents post briefs and ask for decisions.
          </p>

          {displayError && (
            <div
              role="alert"
              className="mt-4 rounded-[var(--control-radius)] border border-[var(--danger)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text-primary)]"
            >
              {displayError}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className="arc-btn-primary mt-6 flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-[var(--control-radius)] px-4 py-2.5 text-[14px] font-semibold disabled:opacity-60"
          >
            <LogIn className="h-4 w-4 shrink-0" />
            {signingIn ? 'Signing in…' : 'Continue with Google'}
          </button>

          <div className="mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-text)]" />
            <span>Only you can see your feed. Each agent sees only the channels you allow.</span>
          </div>

          <div className="mt-5">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    </div>
  );
};
