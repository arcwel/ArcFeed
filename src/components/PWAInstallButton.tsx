import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

// Rail (compact), Settings and the sign-in card all share one control shape:
// 44px tall, control radius, 13px text in the rail and 14px elsewhere.
function buttonClass(compact: boolean): string {
  return `arc-btn-secondary inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-[var(--control-radius)] whitespace-nowrap font-semibold ${
    compact ? 'px-3 text-[13px]' : 'px-4 text-[14px]'
  }`;
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={buttonClass(compact)}
      >
        <Download className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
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
          className={buttonClass(compact)}
        >
          <Share className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
          Add to Home Screen
        </button>

        {showIOSGuide && (
          <div className="arc-scrim fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
            <div className="arc-card w-full max-w-sm p-6 text-[var(--text-primary)]">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">Install ArcFeed on iPhone</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="-mr-2 flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]"
                  aria-label="Close install instructions"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-[14px] leading-relaxed text-[var(--text-secondary)]">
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
                className="arc-btn-primary mt-5 min-h-[44px] w-full rounded-[var(--control-radius)] text-[14px] font-semibold"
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
      className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-4 z-50 flex items-center gap-2 rounded-[var(--control-radius)] border border-[var(--warning)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-[13px] font-medium text-[var(--text-primary)] lg:bottom-4"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-[var(--warning)]" />
      <span>Offline. Showing your saved feed.</span>
    </div>
  );
};
