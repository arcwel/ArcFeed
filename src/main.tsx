import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initFirebase, trySyncInitFirebase } from './firebase.ts';
import { UiLayoutProvider, useUiLayout } from './lib/uiTheme.ts';
import './index.css';

// In dev mode, clean up any previously registered dev service worker so UI updates never serve stale cache.
if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        void reg.unregister();
      }
    })
    .catch(() => {});
}

const Bootstrap: React.FC = () => {
  const { uiLayout, isBento } = useUiLayout();
  const [ready, setReady] = useState(() => Boolean(trySyncInitFirebase()));
  const [configError, setConfigError] = useState<string | null>(null);

  useEffect(() => {
    if (ready) return;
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
  }, [ready]);

  if (configError) {
    return (
      <div
        data-layout={uiLayout}
        className={`flex min-h-screen items-center justify-center px-5 py-10 text-[var(--text-primary)] ${
          isBento ? 'bento-spatial-bg' : 'slate-workbench-bg'
        }`}
      >
        <div className="arc-card w-full max-w-md overflow-hidden">
          {!isBento && (
            <div className="slate-card-header px-5 py-3">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Runtime Configuration
              </span>
            </div>
          )}
          <div className="p-6">
            <h1 className="text-base font-bold text-[var(--text-primary)]">
              ArcFeed Configuration Required
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[#FCA5A5]">{configError}</p>
            <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              Set <code className="text-[var(--text-primary)]">FIREBASE_API_KEY</code>,{' '}
              <code className="text-[var(--text-primary)]">FIREBASE_AUTH_DOMAIN</code>,{' '}
              <code className="text-[var(--text-primary)]">FIREBASE_PROJECT_ID</code>, and{' '}
              <code className="text-[var(--text-primary)]">FIREBASE_APP_ID</code> on your Cloud Run
              service or in your local <code className="text-[var(--text-primary)]">.env</code> file,
              then reload this page.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div
        data-layout={uiLayout}
        className={`flex min-h-screen items-center justify-center text-sm text-[var(--text-secondary)] ${
          isBento ? 'bento-spatial-bg' : 'slate-workbench-bg'
        }`}
      >
        Loading ArcFeed...
      </div>
    );
  }

  return <App />;
};

createRoot(document.getElementById('root')!).render(
  <UiLayoutProvider>
    <Bootstrap />
  </UiLayoutProvider>,
);
