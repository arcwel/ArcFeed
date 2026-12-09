import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initFirebase } from './firebase.ts';
import './index.css';

const Bootstrap: React.FC = () => {
  const [ready, setReady] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    initFirebase()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((err) => {
        if (active) {
          setConfigError(
            err instanceof Error ? err.message : 'Unable to load ArcFeed runtime configuration.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (configError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] px-5 py-10 text-[#F5F5F5]">
        <div className="w-full max-w-md rounded-2xl border border-[#356CF6] bg-[#141414] p-6">
          <h1 className="text-base font-semibold text-[#F5F5F5]">ArcFeed Configuration Required</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#FCA5A5]">{configError}</p>
          <p className="mt-3 text-xs leading-relaxed text-[#A3A3A3]">
            Set <code className="text-[#F5F5F5]">FIREBASE_API_KEY</code>,{' '}
            <code className="text-[#F5F5F5]">FIREBASE_AUTH_DOMAIN</code>,{' '}
            <code className="text-[#F5F5F5]">FIREBASE_PROJECT_ID</code>, and{' '}
            <code className="text-[#F5F5F5]">FIREBASE_APP_ID</code> on your Cloud Run service or in
            your local <code className="text-[#F5F5F5]">.env</code> file, then reload this page.
          </p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] text-sm text-[#A3A3A3]">
        Loading ArcFeed...
      </div>
    );
  }

  return <App />;
};

createRoot(document.getElementById('root')!).render(<Bootstrap />);
