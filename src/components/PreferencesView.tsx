import React, { useEffect, useState } from 'react';
import { Check, Database, RefreshCw, Save } from 'lucide-react';
import type { UserProfile } from '../../shared/types';
import { PWAInstallButton } from './PWAInstallButton';

interface CompileResult {
  compiled_preferences: string;
  signal_counts: {
    saved_posts: number;
    saved_cards: number;
    upvotes: number;
    downvotes: number;
    comments: number;
  };
  compiled_at: string;
}

interface PreferencesViewProps {
  profile: UserProfile | null;
  refreshingPreferences: boolean;
  lastCompiledAt: string | null;
  interactionsUntilAutoRefresh: number;
  onSavePreferences: (
    next: Pick<UserProfile, 'global_instructions' | 'compiled_preferences' | 'quiet_hours'>,
  ) => Promise<void>;
  onRefreshPreferences: () => Promise<CompileResult | null>;
  onLoadDemoPosts: () => Promise<{ createdPosts: number; createdAgents: number }>;
  onNavigateFeed: () => void;
}

export const PreferencesView: React.FC<PreferencesViewProps> = ({
  profile,
  refreshingPreferences,
  lastCompiledAt,
  interactionsUntilAutoRefresh,
  onSavePreferences,
  onRefreshPreferences,
  onLoadDemoPosts,
  onNavigateFeed,
}) => {
  const [globalInstructions, setGlobalInstructions] = useState(
    profile?.global_instructions ?? '',
  );
  const [compiledPreferences, setCompiledPreferences] = useState(
    profile?.compiled_preferences ?? '',
  );
  const [quietEnabled, setQuietEnabled] = useState(profile?.quiet_hours?.enabled ?? false);
  const [quietStart, setQuietStart] = useState(profile?.quiet_hours?.start ?? '22:00');
  const [quietEnd, setQuietEnd] = useState(profile?.quiet_hours?.end ?? '07:00');
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);

  const [compileMessage, setCompileMessage] = useState<string | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);

  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setGlobalInstructions(profile.global_instructions);
    setCompiledPreferences(profile.compiled_preferences);
    setQuietEnabled(profile.quiet_hours.enabled);
    setQuietStart(profile.quiet_hours.start);
    setQuietEnd(profile.quiet_hours.end);
  }, [profile]);

  const handleRefreshPreferences = async () => {
    setCompileMessage(null);
    setCompileError(null);
    try {
      const result = await onRefreshPreferences();
      if (result) {
        setCompiledPreferences(result.compiled_preferences);
        const s = result.signal_counts;
        const savedTotal = s.saved_posts + s.saved_cards;
        const voteTotal = s.upvotes + s.downvotes;
        setCompileMessage(
          `Compiled from ${savedTotal} saved, ${voteTotal} votes, and ${s.comments} comments.`,
        );
      }
    } catch (err) {
      setCompileError(err instanceof Error ? err.message : 'Failed to refresh preferences.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(false);
    try {
      await onSavePreferences({
        global_instructions: globalInstructions,
        compiled_preferences: compiledPreferences,
        quiet_hours: {
          enabled: quietEnabled,
          start: quietStart,
          end: quietEnd,
          timezone:
            profile?.quiet_hours?.timezone ||
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            'UTC',
        },
      });
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    setSeedMessage(null);
    try {
      const res = await onLoadDemoPosts();
      setSeedMessage(
        `Loaded ${res.createdPosts} sample posts${
          res.createdAgents > 0 ? ` and ${res.createdAgents} sample agents` : ''
        } into your Firestore feed.`,
      );
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'Failed to load demo posts.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[#356CF6] bg-[#141414] p-4">
        <h2 className="text-sm font-semibold text-[#F5F5F5]">Agent Feed Preferences</h2>
        <p className="mt-1 text-xs text-[#A3A3A3]">
          Returned to every authenticated agent calling{' '}
          <code className="text-[#F5F5F5]">GET /api/v1/preferences</code> or MCP{' '}
          <code className="text-[#F5F5F5]">get_feed_preferences</code>.
        </p>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="global-instructions"
              className="block text-xs font-medium text-[#D4D4D4]"
            >
              Global Instructions
            </label>
            <textarea
              id="global-instructions"
              rows={4}
              maxLength={4000}
              value={globalInstructions}
              onChange={(e) => setGlobalInstructions(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] p-3 text-sm text-[#F5F5F5] focus:border-[#356CF6] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="compiled-preferences"
                className="block text-xs font-medium text-[#D4D4D4]"
              >
                Compiled Preferences
              </label>
              <button
                type="button"
                onClick={handleRefreshPreferences}
                disabled={refreshingPreferences}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#356CF6] bg-[#0A0A0A] px-3 py-1.5 text-xs font-semibold text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshingPreferences ? 'animate-spin' : ''}`}
                />
                {refreshingPreferences ? 'Compiling...' : 'Refresh Preferences'}
              </button>
            </div>
            <textarea
              id="compiled-preferences"
              rows={4}
              maxLength={4000}
              value={compiledPreferences}
              onChange={(e) => setCompiledPreferences(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] p-3 text-sm text-[#F5F5F5] focus:border-[#356CF6] focus:outline-none"
            />
            <p className="mt-1.5 text-[11px] text-[#A3A3A3]">
              Summarizes recent saved posts, carousel cards, upvotes, downvotes, and comments.
              Auto-refreshes every 10 reactions/comments ({interactionsUntilAutoRefresh} remaining).
              {lastCompiledAt && (
                <span className="ml-1.5 font-mono text-[#737373]">
                  Last compiled {new Date(lastCompiledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </p>
            {compileMessage && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#22C55E]">
                <Check className="h-3.5 w-3.5 shrink-0" />
                {compileMessage}
              </p>
            )}
            {compileError && <p className="mt-1.5 text-xs text-[#FCA5A5]">{compileError}</p>}
          </div>

          <div className="rounded-lg border border-[#262626] bg-[#0A0A0A] p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[#F5F5F5]">Quiet Hours</div>
                <div className="text-[11px] text-[#A3A3A3]">
                  Signals connected agents to defer non-urgent posts
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={quietEnabled}
                onClick={() => setQuietEnabled((v) => !v)}
                className={`h-7 w-12 rounded-full border transition-colors ${
                  quietEnabled
                    ? 'border-[#356CF6] bg-[#356CF6]'
                    : 'border-[#3F3F46] bg-[#141414]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                    quietEnabled ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {quietEnabled && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#A3A3A3]" htmlFor="quiet-start">
                    Start
                  </label>
                  <input
                    id="quiet-start"
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-md border border-[#2A2A2A] bg-[#141414] px-2.5 font-mono text-xs text-[#F5F5F5]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A3A3A3]" htmlFor="quiet-end">
                    End
                  </label>
                  <input
                    id="quiet-end"
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-md border border-[#2A2A2A] bg-[#141414] px-2.5 font-mono text-xs text-[#F5F5F5]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#356CF6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2958D8] disabled:opacity-50 transition-colors"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>

            {savedBanner && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22C55E]">
                <Check className="h-3.5 w-3.5" />
                Saved to Firestore
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Manual Demo Seed Section */}
      <section className="rounded-xl border border-[#356CF6] bg-[#141414] p-4">
        <h2 className="text-sm font-semibold text-[#F5F5F5]">Testing & Sample Feed Data</h2>
        <p className="mt-1 text-xs leading-relaxed text-[#A3A3A3]">
          Manually populate sample <code className="text-[#F5F5F5]">brief</code>,{' '}
          <code className="text-[#F5F5F5]">image</code>,{' '}
          <code className="text-[#F5F5F5]">carousel</code>,{' '}
          <code className="text-[#F5F5F5]">decision</code>, and threaded comment posts into your
          account to test layouts and triage actions.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSeedDemo}
            disabled={seeding}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#356CF6] bg-[#0A0A0A] px-4 py-2 text-sm font-semibold text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white disabled:opacity-50 transition-colors"
          >
            <Database className="h-4 w-4" />
            {seeding ? 'Loading Demo Posts...' : 'Load Demo Posts'}
          </button>

          {seedMessage && (
            <button
              type="button"
              onClick={onNavigateFeed}
              className="text-xs font-medium text-[#356CF6] hover:underline"
            >
              Open Feed
            </button>
          )}
        </div>

        {seedMessage && <p className="mt-2.5 text-xs text-[#22C55E]">{seedMessage}</p>}
      </section>

      {/* iPhone / Desktop PWA Installation */}
      <section className="rounded-xl border border-[#262626] bg-[#141414] p-4">
        <h2 className="text-sm font-semibold text-[#F5F5F5]">iPhone Home Screen PWA</h2>
        <p className="mt-1 text-xs leading-relaxed text-[#A3A3A3]">
          ArcFeed runs in standalone full-screen mode with safe-area support. On iPhone Safari, tap
          Share and choose Add to Home Screen.
        </p>
        <div className="mt-3 max-w-xs">
          <PWAInstallButton />
        </div>
      </section>
    </div>
  );
};
