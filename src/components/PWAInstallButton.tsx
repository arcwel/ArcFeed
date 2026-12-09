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
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#356CF6] bg-[#141414] text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs font-medium' : 'w-full px-4 py-2.5 text-sm font-medium'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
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
          className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#356CF6] bg-[#141414] text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs font-medium' : 'w-full px-4 py-2.5 text-sm font-medium'
          }`}
        >
          <Share className="h-4 w-4 shrink-0" />
          Add to Home Screen
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-[#356CF6] bg-[#141414] p-6 text-[#F5F5F5]">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Install ArcFeed on iPhone</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A3A3A3] hover:text-[#F5F5F5]"
                  aria-label="Close install instructions"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#D4D4D4] list-decimal pl-5">
                <li>
                  Tap the <strong className="text-[#F5F5F5]">Share</strong> button in the Safari
                  toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#F5F5F5]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#F5F5F5]">Add</strong> to launch ArcFeed full-screen.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#356CF6] py-2.5 text-sm font-medium text-white hover:bg-[#2958D8] transition-colors"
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
      className="fixed bottom-20 left-4 z-50 lg:bottom-4 flex items-center gap-2 rounded-lg border border-[#F59E0B] bg-[#141414] px-3 py-2 text-xs font-medium text-[#F5F5F5]"
    >
      <WifiOff className="h-3.5 w-3.5 text-[#F59E0B] shrink-0" />
      <span>Offline mode — showing cached feed</span>
    </div>
  );
};
