import React, { useEffect, useState } from 'react';
import {
  Check,
  Database,
  Eye,
  EyeOff,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import {
  DEFAULT_CHANNELS,
  DEFAULT_ICE_SERVERS,
  VOICE_MODEL_OPTIONS,
  type AgentAuthType,
  type AgentPlatform,
  type AgentRecord,
  type UserProfile,
  type VoiceEngine,
  type VoiceSettings,
} from '../../shared/types';
import { getRuntimeConfig } from '../firebase';
import { UI_LAYOUT_OPTIONS, type UiLayout } from '../lib/uiTheme';
import {
  getPipecatBearerToken,
  setPipecatBearerToken,
  testPipecatConnection,
  type PipecatTestStatus,
} from '../lib/voiceClients';
import { AgentQuickConnect } from './AgentQuickConnect';
import { LayoutIcon, MicDuotoneIcon } from './ArcIcons';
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
  userId: string;
  profile: UserProfile | null;
  voiceSettings: VoiceSettings;
  availableChannels: string[];
  uiLayout: UiLayout;
  refreshingPreferences: boolean;
  lastCompiledAt: string | null;
  interactionsUntilAutoRefresh: number;
  onChangeUiLayout: (next: UiLayout) => void;
  onSavePreferences: (
    next: Pick<UserProfile, 'global_instructions' | 'compiled_preferences' | 'quiet_hours'>,
  ) => Promise<void>;
  onSaveVoiceSettings: (next: VoiceSettings) => Promise<void>;
  onDisconnectVoice: () => void;
  onRefreshPreferences: () => Promise<CompileResult | null>;
  onLoadDemoPosts: () => Promise<{ createdPosts: number; createdAgents: number }>;
  onNavigateFeed: () => void;
  onCreateAgent?: (input: {
    name: string;
    platform: AgentPlatform;
    auth_type: AgentAuthType;
    read_channels: string[];
    write_channels: string[];
  }) => Promise<{ agent: AgentRecord; rawApiKey: string }>;
  onOpenAgentsTab?: () => void;
}

export const PreferencesView: React.FC<PreferencesViewProps> = ({
  userId,
  profile,
  voiceSettings,
  availableChannels,
  uiLayout,
  refreshingPreferences,
  lastCompiledAt,
  interactionsUntilAutoRefresh,
  onChangeUiLayout,
  onSavePreferences,
  onSaveVoiceSettings,
  onDisconnectVoice,
  onRefreshPreferences,
  onLoadDemoPosts,
  onNavigateFeed,
  onCreateAgent,
  onOpenAgentsTab,
}) => {
  // Feed Preferences State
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

  // Voice Assistant Settings State
  const [engine, setEngine] = useState<VoiceEngine>(voiceSettings.engine);
  const [signalingUrl, setSignalingUrl] = useState(voiceSettings.pipecat.signaling_url);
  const [pipecatBearer, setPipecatBearer] = useState(() => getPipecatBearerToken(userId));
  const [showPipecatSecret, setShowPipecatSecret] = useState(false);
  const [iceServersText, setIceServersText] = useState(
    (voiceSettings.pipecat.ice_servers.length > 0
      ? voiceSettings.pipecat.ice_servers
      : [...DEFAULT_ICE_SERVERS]
    ).join('\n'),
  );
  const [geminiModel, setGeminiModel] = useState(
    voiceSettings.gemini_live.model || 'gemini-4-live',
  );
  const [geminiChannels, setGeminiChannels] = useState<string[]>(
    voiceSettings.gemini_live.allowed_channels,
  );
  const [savingVoice, setSavingVoice] = useState(false);
  const [voiceSavedBanner, setVoiceSavedBanner] = useState(false);
  const [testStatus, setTestStatus] = useState<PipecatTestStatus>('idle');
  const [testDetail, setTestDetail] = useState<string | null>(null);

  // Demo Seed State
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);

  const geminiVoiceAvailable = Boolean(getRuntimeConfig()?.geminiVoiceAvailable);

  const allVoiceChannels = Array.from(new Set([...DEFAULT_CHANNELS, ...availableChannels]));

  useEffect(() => {
    if (!profile) return;
    setGlobalInstructions(profile.global_instructions);
    setCompiledPreferences(profile.compiled_preferences);
    setQuietEnabled(profile.quiet_hours.enabled);
    setQuietStart(profile.quiet_hours.start);
    setQuietEnd(profile.quiet_hours.end);
  }, [profile]);

  useEffect(() => {
    setEngine(voiceSettings.engine);
    setSignalingUrl(voiceSettings.pipecat.signaling_url);
    setIceServersText(
      (voiceSettings.pipecat.ice_servers.length > 0
        ? voiceSettings.pipecat.ice_servers
        : [...DEFAULT_ICE_SERVERS]
      ).join('\n'),
    );
    setGeminiModel(voiceSettings.gemini_live.model || 'gemini-4-live');
    setGeminiChannels(voiceSettings.gemini_live.allowed_channels);
  }, [voiceSettings]);

  const parseIceServers = (raw: string): string[] => {
    const parsed = raw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 10);
    return parsed.length > 0 ? parsed : [...DEFAULT_ICE_SERVERS];
  };

  const buildVoicePayload = (overrideEngine?: VoiceEngine): VoiceSettings => ({
    engine: overrideEngine ?? engine,
    pipecat: {
      signaling_url: signalingUrl.trim(),
      ice_servers: parseIceServers(iceServersText),
    },
    gemini_live: {
      model: geminiModel || 'gemini-4-live',
      allowed_channels: geminiChannels,
    },
  });

  // Mutually exclusive switch: immediately disables the other engine & disconnects any active session
  const handleEngineSwitch = async (nextEngine: VoiceEngine) => {
    if (nextEngine === engine) return;
    onDisconnectVoice();
    setEngine(nextEngine);
    setTestStatus('idle');
    setTestDetail(null);
    setSavingVoice(true);
    try {
      await onSaveVoiceSettings(buildVoicePayload(nextEngine));
      setVoiceSavedBanner(true);
      setTimeout(() => setVoiceSavedBanner(false), 2000);
    } finally {
      setSavingVoice(false);
    }
  };

  const handleToggleGeminiChannel = (ch: string) => {
    setGeminiChannels((prev) =>
      prev.includes(ch) ? prev.filter((item) => item !== ch) : [...prev, ch],
    );
  };

  const handleSaveVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVoice(true);
    setVoiceSavedBanner(false);
    try {
      setPipecatBearerToken(userId, pipecatBearer);
      await onSaveVoiceSettings(buildVoicePayload());
      setVoiceSavedBanner(true);
      setTimeout(() => setVoiceSavedBanner(false), 2500);
    } finally {
      setSavingVoice(false);
    }
  };

  const handleTestPipecat = async () => {
    setTestStatus('testing');
    setTestDetail(null);
    const res = await testPipecatConnection(signalingUrl, pipecatBearer);
    setTestStatus(res.status);
    setTestDetail(res.detail);
  };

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

  const isBento = uiLayout === 'bento_spatial';

  return (
    <div className="space-y-5">
      {/* ================================================================= */}
      {/* APPEARANCE & LAYOUT PICKER (Bento Spatial [Default] / Studio Slate) */}
      {/* ================================================================= */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div
          className={`flex flex-wrap items-start justify-between gap-3 ${
            isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'
          }`}
        >
          <div>
            <h2
              className={`flex items-center gap-2 ${
                isBento
                  ? 'text-sm font-bold text-[var(--text-primary)]'
                  : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
              }`}
            >
              <LayoutIcon className="h-4 w-4 text-[var(--accent)]" />
              Appearance &amp; Layout
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Transforms the entire app—shell, navigation, feed cards, channels, agents, and voice
              drawer—immediately.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--accent)] ${
              isBento ? 'rounded-full' : 'rounded-md'
            }`}
          >
            Active: {isBento ? 'Bento Spatial' : 'Studio Slate'}
          </span>
        </div>

        <div className={isBento ? 'mt-4' : 'p-4 sm:p-5'}>
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            role="radiogroup"
            aria-label="ArcFeed visual layout"
          >
            {UI_LAYOUT_OPTIONS.map((opt) => {
              const active = uiLayout === opt.id;
              const isBentoCard = opt.id === 'bento_spatial';
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChangeUiLayout(opt.id)}
                  className={`group flex flex-col border p-3.5 text-left transition-all ${
                    isBento ? 'rounded-2xl' : 'rounded-lg'
                  } ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--bg-surface-elevated)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {/* Live Mini-UI Preview Wireframe matching actual layout structure */}
                  <div
                    className="mb-3 w-full overflow-hidden rounded-xl border p-2.5"
                    style={{
                      backgroundColor: opt.swatches.canvas,
                      borderColor: opt.swatches.border,
                    }}
                  >
                    {isBentoCard ? (
                      /* Bento Spatial Preview: Borderless floating left rail + 20px obsidian cards + violet inset */
                      <div className="grid grid-cols-12 gap-1.5">
                        <div className="col-span-3 space-y-1.5 pt-0.5">
                          <div className="h-2.5 w-8 rounded-full" style={{ backgroundColor: opt.swatches.accent }} />
                          <div className="h-1.5 w-full rounded-full bg-white/20" />
                          <div className="h-1.5 w-3/4 rounded-full bg-white/10" />
                        </div>
                        <div
                          className="col-span-6 rounded-xl border p-2"
                          style={{
                            backgroundColor: opt.swatches.surface,
                            borderColor: opt.swatches.border,
                          }}
                        >
                          <div className="flex items-center gap-1">
                            <span className="h-2 w-5 rounded-full bg-white" />
                            <span className="h-2 w-6 rounded-full bg-white/15" />
                          </div>
                          <div
                            className="mt-1.5 rounded-lg border p-1.5"
                            style={{
                              backgroundColor: opt.swatches.inset,
                              borderColor: 'rgba(139, 92, 246, 0.35)',
                            }}
                          >
                            <div className="h-1 w-full rounded bg-white/30" />
                            <div className="mt-1 h-1 w-2/3 rounded bg-white/20" />
                          </div>
                          <div className="mt-1.5 flex items-center gap-1">
                            <span className="h-2.5 w-7 rounded-md bg-emerald-500/45" />
                            <span className="h-2.5 w-6 rounded-md bg-rose-500/40" />
                          </div>
                        </div>
                        <div className="col-span-3 space-y-1.5">
                          <div className="grid grid-cols-2 gap-1">
                            <div className="h-4 rounded-md border" style={{ backgroundColor: opt.swatches.surface, borderColor: opt.swatches.border }} />
                            <div className="h-4 rounded-md border" style={{ backgroundColor: opt.swatches.surface, borderColor: opt.swatches.border }} />
                          </div>
                          <div
                            className="rounded-xl border p-1.5 space-y-1"
                            style={{
                              backgroundColor: opt.swatches.surface,
                              borderColor: opt.swatches.border,
                            }}
                          >
                            <div className="h-1.5 w-full rounded bg-white/25" />
                            <div className="h-1.5 w-4/5 rounded bg-white/15" />
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Studio Slate Preview: Full-width top command bar + bordered 3-column workbench + banded cards */
                      <div className="overflow-hidden rounded-md border" style={{ borderColor: opt.swatches.border }}>
                        <div
                          className="flex items-center justify-between border-b px-2 py-1"
                          style={{ backgroundColor: opt.swatches.inset, borderColor: opt.swatches.border }}
                        >
                          <div className="h-1.5 w-8 rounded-sm" style={{ backgroundColor: opt.swatches.accent }} />
                          <div className="h-1.5 w-14 rounded-sm bg-slate-400/25" />
                          <div className="h-1.5 w-5 rounded-sm bg-slate-400/35" />
                        </div>
                        <div className="grid grid-cols-12">
                          <div className="col-span-3 border-r p-1.5 space-y-1" style={{ borderColor: opt.swatches.border }}>
                            <div className="h-1.5 w-full rounded-sm bg-slate-400/30" />
                            <div className="h-1.5 w-3/4 rounded-sm bg-slate-400/15" />
                            <div className="h-1.5 w-5/6 rounded-sm bg-slate-400/15" />
                          </div>
                          <div className="col-span-6 border-r p-1.5" style={{ borderColor: opt.swatches.border }}>
                            <div
                              className="overflow-hidden rounded-sm border"
                              style={{
                                backgroundColor: opt.swatches.surface,
                                borderColor: opt.swatches.border,
                              }}
                            >
                              <div className="border-b px-1.5 py-0.5 bg-white/[0.06]" style={{ borderColor: opt.swatches.border }}>
                                <div className="h-1 w-10 rounded-sm bg-slate-200/80" />
                              </div>
                              <div className="p-1.5 space-y-1">
                                <div className="h-1 w-full rounded-sm bg-slate-300/35" />
                                <div className="h-1 w-2/3 rounded-sm bg-slate-300/20" />
                              </div>
                              <div
                                className="flex items-center justify-between border-t px-1.5 py-0.5"
                                style={{ borderColor: opt.swatches.border, backgroundColor: opt.swatches.inset }}
                              >
                                <span className="h-2 w-6 rounded-sm" style={{ backgroundColor: opt.swatches.accent }} />
                                <span className="h-1.5 w-4 rounded-sm bg-slate-400/30" />
                              </div>
                            </div>
                          </div>
                          <div className="col-span-3 p-1.5 space-y-1">
                            <div className="h-1.5 w-full rounded-sm bg-slate-400/25" />
                            <div className="h-1.5 w-4/5 rounded-sm bg-slate-400/15" />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-xs font-bold text-[var(--text-primary)]">
                        {opt.name}
                      </span>
                      {opt.defaultLabel && (
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                          · {opt.defaultLabel}
                        </span>
                      )}
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                    </span>
                  </div>

                  <p className="mt-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {opt.tagline}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* CONNECT AN AGENT (1-Click LLM Setup Prompts & Skill Files)        */}
      {/* ================================================================= */}
      <AgentQuickConnect
        onCreateAgent={onCreateAgent}
        onOpenAgentsTab={onOpenAgentsTab}
      />

      {/* ================================================================= */}
      {/* VOICE ASSISTANT SETTINGS (Mutually Exclusive Engine Selector)     */}
      {/* ================================================================= */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div
          className={`flex items-start justify-between gap-3 ${
            isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'
          }`}
        >
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
              <MicDuotoneIcon className="h-4.5 w-4.5 text-[var(--accent)]" active />
              Voice Assistant (&quot;Talk to Feed&quot;)
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Hands-free voice control to read briefs, approve decisions, save cards, comment with{' '}
              <code className="text-[var(--text-primary)]">@mentions</code>, and search memory. Only
              one engine is active at a time.
            </p>
          </div>
        </div>

        {/* Mutually Exclusive Engine Selector */}
        <div className={isBento ? 'mt-4' : 'p-4 sm:p-5'}>
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Active Voice Engine
            </div>
          <div
            className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2"
            role="radiogroup"
            aria-label="Active voice engine"
          >
            <button
              type="button"
              role="radio"
              aria-checked={engine === 'pipecat'}
              onClick={() => void handleEngineSwitch('pipecat')}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                engine === 'pipecat'
                  ? 'border-[var(--accent)] bg-[var(--bg-surface-elevated)] ring-1 ring-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  engine === 'pipecat'
                    ? 'border-[var(--accent)] bg-[var(--accent)]'
                    : 'border-[var(--border-strong)]'
                }`}
              >
                {engine === 'pipecat' && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Pipecat (Self-Hosted WebRTC)
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Default · Open-source UDP WebRTC to your own Pipecat worker
                </div>
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={engine === 'gemini_live'}
              onClick={() => void handleEngineSwitch('gemini_live')}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                engine === 'gemini_live'
                  ? 'border-[var(--accent)] bg-[var(--bg-surface-elevated)] ring-1 ring-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  engine === 'gemini_live'
                    ? 'border-[var(--accent)] bg-[var(--accent)]'
                    : 'border-[var(--border-strong)]'
                }`}
              >
                {engine === 'gemini_live' && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">Gemini Live</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Cloud API · Real-time bidirectional audio with barge-in
                </div>
              </div>
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveVoice} className="mt-4 space-y-4">
          {engine === 'pipecat' ? (
            <div className="arc-inset space-y-3.5 p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Radio className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Pipecat WebRTC Connection
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  SmallWebRTCTransport
                </span>
              </div>

              <div>
                <label
                  htmlFor="pipecat-url"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Signaling / Offer Endpoint URL
                </label>
                <input
                  id="pipecat-url"
                  type="url"
                  value={signalingUrl}
                  onChange={(e) => {
                    setSignalingUrl(e.target.value);
                    setTestStatus('idle');
                  }}
                  placeholder="https://voice.yourdomain.com/api/offer"
                  maxLength={512}
                  className="arc-input mt-1.5 min-h-[40px] w-full px-3 font-mono text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="pipecat-bearer"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Bearer Token / Secret <span className="text-[var(--text-muted)]">(Optional)</span>
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="pipecat-bearer"
                    type={showPipecatSecret ? 'text' : 'password'}
                    value={pipecatBearer}
                    onChange={(e) => setPipecatBearer(e.target.value)}
                    placeholder="Shared secret sent in Authorization: Bearer header"
                    autoComplete="off"
                    className="arc-input min-h-[40px] w-full pl-3 pr-10 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPipecatSecret((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    aria-label={showPipecatSecret ? 'Hide token' : 'Show token'}
                  >
                    {showPipecatSecret ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Stored locally on this device only (never synced to Firestore).
                </p>
              </div>

              <div>
                <label
                  htmlFor="pipecat-ice"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Custom STUN / TURN ICE Servers
                </label>
                <textarea
                  id="pipecat-ice"
                  rows={2}
                  value={iceServersText}
                  onChange={(e) => setIceServersText(e.target.value)}
                  placeholder="stun:stun.l.google.com:19302"
                  className="arc-input mt-1.5 w-full p-2.5 font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  One STUN or TURN URI per line. Defaults to{' '}
                  <code className="text-[var(--text-secondary)]">
                    stun:stun.l.google.com:19302
                  </code>{' '}
                  for raw UDP WebRTC.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleTestPipecat()}
                  disabled={testStatus === 'testing'}
                  className="arc-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  <Wifi className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {testStatus === 'testing' ? 'Testing...' : 'Test Connection'}
                </button>

                {testStatus === 'ready' && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-2.5 py-1 text-xs font-medium text-[#22C55E]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                    Ready
                  </span>
                )}
                {testStatus === 'unreachable' && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-xs font-medium text-[#FCA5A5]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                    Unreachable
                  </span>
                )}
                {testStatus === 'auth_error' && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1 text-xs font-medium text-[#FCD34D]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                    Auth Error
                  </span>
                )}
              </div>
              {testDetail && (
                <p className="text-[11px] text-[var(--text-secondary)]">{testDetail}</p>
              )}
            </div>
          ) : (
            <div className="arc-inset space-y-3.5 p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Gemini Live Cloud Settings
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  BidiGenerateContent
                </span>
              </div>

              {/* Server-Managed GEMINI_API_KEY status (no client API key input) */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Server Gemini API Key
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {geminiVoiceAvailable
                      ? 'Authenticated server-side via GEMINI_API_KEY through /ws/voice/gemini.'
                      : 'Set GEMINI_API_KEY in your server environment to enable Gemini Live.'}
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-medium ${
                    geminiVoiceAvailable
                      ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]'
                      : 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FCD34D]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      geminiVoiceAvailable ? 'bg-[#22C55E]' : 'bg-[#F59E0B]'
                    }`}
                  />
                  {geminiVoiceAvailable ? 'Ready' : 'Env Missing'}
                </span>
              </div>

              <div>
                <label
                  htmlFor="gemini-live-model"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Live Voice Model
                </label>
                <select
                  id="gemini-live-model"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="arc-input mt-1.5 min-h-[40px] w-full px-3 font-mono text-xs"
                >
                  {VOICE_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="text-xs font-medium text-[var(--text-secondary)]">Channel Scope</div>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Select which channels Gemini Live may read or search.{' '}
                  <code className="text-[var(--text-primary)]">#local-private</code> is excluded by
                  default so private local posts never leave your instance.
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {allVoiceChannels.map((ch) => {
                    const checked = geminiChannels.includes(ch);
                    const isLocalPrivate = ch === '#local-private';
                    return (
                      <label
                        key={ch}
                        className={`flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                          checked
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <span className="flex items-center gap-2 font-mono">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleGeminiChannel(ch)}
                            className="h-4 w-4 rounded accent-[var(--accent)]"
                          />
                          {ch}
                        </span>
                        {isLocalPrivate && !checked && (
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            Excluded
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={savingVoice}
              className="arc-btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingVoice ? 'Saving...' : 'Save Voice Settings'}
            </button>

            {voiceSavedBanner && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22C55E]">
                <Check className="h-3.5 w-3.5" />
                Voice settings saved
              </span>
            )}
          </div>
        </form>
        </div>
      </section>

      {/* ================================================================= */}
      {/* AGENT FEED PREFERENCES                                            */}
      {/* ================================================================= */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div className={isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'}>
          <h2
            className={
              isBento
                ? 'text-sm font-bold text-[var(--text-primary)]'
                : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
            }
          >
            Agent Feed Preferences
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Returned to every authenticated agent calling{' '}
            <code className="text-[var(--text-primary)]">GET /api/v1/preferences</code> or MCP{' '}
            <code className="text-[var(--text-primary)]">get_feed_preferences</code>.
          </p>
        </div>

        <form onSubmit={handleSave} className={`space-y-4 ${isBento ? 'mt-4' : 'p-4 sm:p-5'}`}>
          <div>
            <label
              htmlFor="global-instructions"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Global Instructions
            </label>
            <textarea
              id="global-instructions"
              rows={4}
              maxLength={4000}
              value={globalInstructions}
              onChange={(e) => setGlobalInstructions(e.target.value)}
              className="arc-input mt-1.5 w-full p-3 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="compiled-preferences"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Compiled Preferences
              </label>
              <button
                type="button"
                onClick={handleRefreshPreferences}
                disabled={refreshingPreferences}
                className="arc-btn-secondary inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[var(--accent)] ${
                    refreshingPreferences ? 'animate-spin' : ''
                  }`}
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
              className="arc-input mt-1.5 w-full p-3 text-sm"
            />
            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
              Summarizes recent saved posts, carousel cards, upvotes, downvotes, and comments.
              Auto-refreshes every 10 reactions/comments ({interactionsUntilAutoRefresh} remaining).
              {lastCompiledAt && (
                <span className="ml-1.5 font-mono text-[var(--text-muted)]">
                  Last compiled{' '}
                  {new Date(lastCompiledAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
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

          <div className="arc-inset p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Quiet Hours</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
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
                    ? 'border-[var(--accent)] bg-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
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
                  <label
                    className="block text-[11px] text-[var(--text-secondary)]"
                    htmlFor="quiet-start"
                  >
                    Start
                  </label>
                  <input
                    id="quiet-start"
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    className="arc-input mt-1 min-h-[40px] w-full px-2.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label
                    className="block text-[11px] text-[var(--text-secondary)]"
                    htmlFor="quiet-end"
                  >
                    End
                  </label>
                  <input
                    id="quiet-end"
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    className="arc-input mt-1 min-h-[40px] w-full px-2.5 font-mono text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="arc-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50"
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
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div className={isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'}>
          <h2
            className={
              isBento
                ? 'text-sm font-bold text-[var(--text-primary)]'
                : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
            }
          >
            Testing &amp; Sample Feed Data
          </h2>
        </div>
        <div className={isBento ? 'mt-1' : 'p-4 sm:p-5'}>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Manually populate sample <code className="text-[var(--text-primary)]">brief</code>,{' '}
            <code className="text-[var(--text-primary)]">image</code>,{' '}
            <code className="text-[var(--text-primary)]">carousel</code>,{' '}
            <code className="text-[var(--text-primary)]">decision</code>, and threaded comment posts
            into your account to test layouts and triage actions.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding}
              className={`arc-btn-secondary inline-flex min-h-[42px] items-center gap-2 px-4 py-2 text-sm font-semibold disabled:opacity-50 ${
                isBento ? 'rounded-xl' : 'rounded-lg'
              }`}
            >
              <Database className="h-4 w-4 text-[var(--accent)]" />
              {seeding ? 'Loading Demo Posts...' : 'Load Demo Posts'}
            </button>

            {seedMessage && (
              <button
                type="button"
                onClick={onNavigateFeed}
                className="text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                Open Feed
              </button>
            )}
          </div>

          {seedMessage && <p className="mt-2.5 text-xs text-[#22C55E]">{seedMessage}</p>}
        </div>
      </section>

      {/* iPhone / Desktop PWA Installation */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div className={isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'}>
          <h2
            className={
              isBento
                ? 'text-sm font-bold text-[var(--text-primary)]'
                : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
            }
          >
            iPhone Home Screen PWA
          </h2>
        </div>
        <div className={isBento ? 'mt-1' : 'p-4 sm:p-5'}>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            ArcFeed runs in standalone full-screen mode with safe-area support. On iPhone Safari, tap
            Share and choose Add to Home Screen.
          </p>
          <div className="mt-3 max-w-xs">
            <PWAInstallButton />
          </div>
        </div>
      </section>
    </div>
  );
};
