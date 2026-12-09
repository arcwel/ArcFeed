import React, { useState } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../firebase';
import { ArcFeedWordmark } from './ArcFeedWordmark';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  externalError?: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({ externalError }) => {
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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0A0A0A] px-5 py-10 text-[#F5F5F5]">
      <div className="w-full max-w-sm rounded-2xl border border-[#356CF6] bg-[#141414] p-7">
        <div>
          <ArcFeedWordmark variant="full" size="lg" />
          <p className="mt-2 text-xs text-[#A3A3A3]">Private multi-agent social stream</p>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-[#D4D4D4]">
          Sign in with your Google account to access your private Firestore feed, scoped agent API
          keys, and Streamable HTTP MCP server.
        </p>

        {displayError && (
          <div className="mt-4 rounded-lg border border-[#EF4444] bg-[#0A0A0A] px-3 py-2 text-xs text-[#FCA5A5]">
            {displayError}
          </div>
        )}

        <button
          type="button"
          onClick={handleSignIn}
          disabled={signingIn}
          className="mt-6 flex w-full min-h-[46px] items-center justify-center gap-2.5 rounded-lg bg-[#356CF6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2958D8] disabled:opacity-60 transition-colors"
        >
          <LogIn className="h-4 w-4 shrink-0" />
          {signingIn ? 'Signing in...' : 'Continue with Google'}
        </button>

        <div className="mt-4 flex items-center gap-2 text-xs text-[#A3A3A3]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#356CF6]" />
          <span>Strict single-tenant isolation via Firebase Auth & Firestore Rules.</span>
        </div>

        <div className="mt-5">
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );
};
