import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`arc-btn-secondary inline-flex shrink-0 items-center justify-center gap-2 rounded-xl whitespace-nowrap ${
          compact ? 'w-full px-3 py-2 text-xs font-semibold' : 'w-full px-4 py-2.5 text-sm font-semibold'
        }`}
      >
        <Download className="h-4 w-4 shrink-0 text-[var(--accent)]" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`arc-btn-secondary inline-flex shrink-0 items-center justify-center gap-2 rounded-xl whitespace-nowrap ${
            compact ? 'w-full px-3 py-2 text-xs font-semibold' : 'w-full px-4 py-2.5 text-sm font-semibold'
          }`}
        >
          <Share className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          Add to Home Screen
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
            <div className="arc-card w-full max-w-sm p-6 text-[var(--text-primary)]">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">Install ArcFeed on iPhone</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]"
                  aria-label="Close install instructions"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-sm text-[#CBD5E1]">
                <li>
                  Tap the <strong className="text-[var(--text-primary)]">Share</strong> button in
                  the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[var(--text-primary)]">Add</strong> to launch ArcFeed
                  full-screen.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="arc-btn-primary mt-5 w-full rounded-xl py-2.5 text-sm font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-4 z-50 flex items-center gap-2 rounded-xl border border-[#F59E0B]/60 bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] shadow-lg lg:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
      <span>Offline mode — showing cached feed</span>
    </div>
  );
};
