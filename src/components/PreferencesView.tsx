import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  Bug,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Lightbulb,
  Plus,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  DEFAULT_CHANNELS,
  DEFAULT_ICE_SERVERS,
  VOICE_MODEL_OPTIONS,
  type AccessControlSettings,
  type AgentAuthType,
  type AgentPlatform,
  type AgentRecord,
  type IssueReportCategory,
  type IssueReportRecord,
  type IssueReportSeverity,
  type IssueReportStatus,
  type UserProfile,
  type VoiceEngine,
  type VoiceSettings,
} from '../../shared/types';
import { auth, getRuntimeConfig } from '../firebase';
import {
  REFRESH_INTERVAL_OPTIONS,
  type FeedRefreshIntervalSec,
  type FeedRefreshMode,
  type FeedSyncAndNotificationPrefs,
} from '../lib/notifications';
import {
  MOTION_STYLE_OPTIONS,
  UI_LAYOUT_OPTIONS,
  useUiLayout,
  type UiLayout,
} from '../lib/uiTheme';
import {
  getPipecatBearerToken,
  setPipecatBearerToken,
  testPipecatConnection,
  type PipecatTestStatus,
} from '../lib/voiceClients';
import { AgentQuickConnect } from './AgentQuickConnect';
import { AgentsIcon, LayoutIcon, MicDuotoneIcon } from './ArcIcons';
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
  agents: AgentRecord[];
  customAvatars?: Record<string, string>;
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
  onSaveAccessControl: (next: AccessControlSettings) => Promise<void>;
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
  feedSyncPrefs: FeedSyncAndNotificationPrefs;
  browserNotificationPermission: NotificationPermission | 'unsupported';
  onUpdateFeedSyncPrefs: (patch: Partial<FeedSyncAndNotificationPrefs>) => void;
  onEnableBrowserNotifications: () => Promise<NotificationPermission | 'unsupported'>;
  onSendTestNotification: () => Promise<{
    browserSent: boolean;
    permission: NotificationPermission | 'unsupported';
  }>;
  issueReports?: IssueReportRecord[];
  onCreateIssueReport?: (input: {
    category: IssueReportCategory;
    severity: IssueReportSeverity;
    title: string;
    description: string;
    endpoint_or_tool?: string;
    repro_steps?: string;
  }) => Promise<void>;
  onToggleIssueReportStatus?: (reportId: string, nextStatus: IssueReportStatus) => Promise<void>;
  onDeleteIssueReport?: (reportId: string) => Promise<void>;
}

export const PreferencesView: React.FC<PreferencesViewProps> = ({
  userId,
  profile,
  agents,
  customAvatars,
  voiceSettings,
  availableChannels,
  uiLayout,
  refreshingPreferences,
  lastCompiledAt,
  interactionsUntilAutoRefresh,
  onChangeUiLayout,
  onSavePreferences,
  onSaveVoiceSettings,
  onSaveAccessControl,
  onDisconnectVoice,
  onRefreshPreferences,
  onLoadDemoPosts,
  onNavigateFeed,
  onCreateAgent,
  onOpenAgentsTab,
  feedSyncPrefs,
  browserNotificationPermission,
  onUpdateFeedSyncPrefs,
  onEnableBrowserNotifications,
  onSendTestNotification,
  issueReports = [],
  onCreateIssueReport,
  onToggleIssueReportStatus,
  onDeleteIssueReport,
}) => {
  const { motionEnabled, motionStyle, setMotionEnabled, setMotionStyle } = useUiLayout();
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
  const [notifyTestFeedback, setNotifyTestFeedback] = useState<string | null>(null);

  // Bugs & Feature Ideas State
  const [issueFormOpen, setIssueFormOpen] = useState(false);
  const [issueCategory, setIssueCategory] = useState<IssueReportCategory>('bug');
  const [issueSeverity, setIssueSeverity] = useState<IssueReportSeverity>('medium');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [issueEndpoint, setIssueEndpoint] = useState('');
  const [issueRepro, setIssueRepro] = useState('');
  const [issueSubmitting, setIssueSubmitting] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueFilter, setIssueFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [copiedIssueId, setCopiedIssueId] = useState<string | null>(null);

  // Access Control & Firebase Domains State
  const ownerEmailNormalized = (profile?.email ?? '').trim().toLowerCase();
  const [allowedEmails, setAllowedEmails] = useState<string[]>(() => {
    const saved = profile?.access_control?.allowed_emails ?? [];
    if (saved.length > 0) return saved;
    return ownerEmailNormalized ? [ownerEmailNormalized] : [];
  });
  const [authorizedDomains, setAuthorizedDomains] = useState<string[]>(
    () => profile?.access_control?.authorized_domains ?? [],
  );
  const [newEmailInput, setNewEmailInput] = useState('');
  const [newDomainInput, setNewDomainInput] = useState('');
  const [savingAccess, setSavingAccess] = useState(false);
  const [accessSavedBanner, setAccessSavedBanner] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState<string | null>(null);
  const [liveFirebaseDomains, setLiveFirebaseDomains] = useState<string[]>([]);
  const [loadingFirebaseDomains, setLoadingFirebaseDomains] = useState(false);

  const runtimeCfg = getRuntimeConfig();
  const firebaseProjectId = runtimeCfg?.firebase.projectId ?? '';
  const firebaseAuthSettingsUrl = firebaseProjectId
    ? `https://console.firebase.google.com/project/${encodeURIComponent(firebaseProjectId)}/authentication/settings`
    : 'https://console.firebase.google.com/';
  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname.trim().toLowerCase() : '';

  useEffect(() => {
    let active = true;
    (async () => {
      const currentUser = auth?.currentUser;
      if (!currentUser) return;
      setLoadingFirebaseDomains(true);
      try {
        const idToken = await currentUser.getIdToken();
        const resp = await fetch('/api/firebase/authorized-domains', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        if (!resp.ok || !active) return;
        const data = (await resp.json()) as { authorizedDomains?: string[] };
        if (active && Array.isArray(data.authorizedDomains)) {
          setLiveFirebaseDomains(data.authorizedDomains.map((d) => d.trim().toLowerCase()));
        }
      } catch {
        // Non-fatal offline tolerance
      } finally {
        if (active) setLoadingFirebaseDomains(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  const normalizeDomainInput = (raw: string): string =>
    raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[/?#].*$/, '')
      .replace(/:\d+$/, '');

  const persistAccessControl = async (nextEmails: string[], nextDomains: string[]) => {
    setSavingAccess(true);
    setAccessError(null);
    setAccessSavedBanner(false);
    try {
      await onSaveAccessControl({
        allowed_emails: nextEmails,
        authorized_domains: nextDomains,
      });
      setAllowedEmails(nextEmails);
      setAuthorizedDomains(nextDomains);
      setAccessSavedBanner(true);
      setTimeout(() => setAccessSavedBanner(false), 3000);
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'Failed to save access settings.');
    } finally {
      setSavingAccess(false);
    }
  };

  const handleAddAllowedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmailInput.trim().toLowerCase();
    if (!cleaned) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setAccessError('Enter a valid email address (for example, name@gmail.com).');
      return;
    }
    if (allowedEmails.includes(cleaned)) {
      setAccessError('That email is already in your allowed list.');
      return;
    }
    if (allowedEmails.length >= 10) {
      setAccessError('You can save up to 10 allowed owner emails.');
      return;
    }
    setNewEmailInput('');
    await persistAccessControl([...allowedEmails, cleaned], authorizedDomains);
  };

  const handleRemoveAllowedEmail = async (email: string) => {
    if (email === ownerEmailNormalized) return;
    const next = allowedEmails.filter((item) => item !== email);
    await persistAccessControl(next, authorizedDomains);
  };

  const handleAddAuthorizedDomain = async (rawOverride?: string) => {
    const cleaned = normalizeDomainInput(rawOverride ?? newDomainInput);
    if (!cleaned) return;
    if (!/^[a-z0-9.-]+$/.test(cleaned) || (!cleaned.includes('.') && cleaned !== 'localhost')) {
      setAccessError('Enter a valid hostname (for example, my-app.run.app or localhost).');
      return;
    }
    if (authorizedDomains.includes(cleaned)) {
      setAccessError('That domain is already in your list.');
      return;
    }
    if (authorizedDomains.length >= 20) {
      setAccessError('You can track up to 20 authorized domains.');
      return;
    }
    if (!rawOverride) setNewDomainInput('');
    await persistAccessControl(allowedEmails, [...authorizedDomains, cleaned]);
  };

  const handleRemoveAuthorizedDomain = async (domain: string) => {
    const next = authorizedDomains.filter((item) => item !== domain);
    await persistAccessControl(allowedEmails, next);
  };

  const handleCopyDomain = async (domain: string) => {
    try {
      await navigator.clipboard.writeText(domain);
      setCopiedDomain(domain);
      setTimeout(() => setCopiedDomain((curr) => (curr === domain ? null : curr)), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const handleTestNotification = async () => {
    setNotifyTestFeedback(null);
    const result = await onSendTestNotification();
    if (result.browserSent) {
      setNotifyTestFeedback('Sent in-app toast & browser notification.');
    } else if (result.permission === 'denied') {
      setNotifyTestFeedback(
        'Sent in-app toast. Browser notifications are blocked in your browser site settings.',
      );
    } else if (result.permission === 'unsupported') {
      setNotifyTestFeedback('Sent in-app toast. This browser does not support OS notifications.');
    } else {
      setNotifyTestFeedback('Sent in-app toast. Allow browser notifications when prompted to receive OS alerts.');
    }
    setTimeout(() => setNotifyTestFeedback(null), 5000);
  };

  const geminiVoiceAvailable = Boolean(runtimeCfg?.geminiVoiceAvailable);

  const allVoiceChannels = Array.from(new Set([...DEFAULT_CHANNELS, ...availableChannels]));

  useEffect(() => {
    if (!profile) return;
    setGlobalInstructions(profile.global_instructions);
    setCompiledPreferences(profile.compiled_preferences);
    setQuietEnabled(profile.quiet_hours.enabled);
    setQuietStart(profile.quiet_hours.start);
    setQuietEnd(profile.quiet_hours.end);
    const savedEmails = profile.access_control?.allowed_emails ?? [];
    const fallbackOwner = profile.email?.trim().toLowerCase();
    setAllowedEmails(
      savedEmails.length > 0 ? savedEmails : fallbackOwner ? [fallbackOwner] : [],
    );
    setAuthorizedDomains(profile.access_control?.authorized_domains ?? []);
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

  const handleSubmitIssueReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateIssueReport) return;
    setIssueError(null);
    setIssueSubmitting(true);
    try {
      await onCreateIssueReport({
        category: issueCategory,
        severity: issueSeverity,
        title: issueTitle.trim(),
        description: issueDescription.trim(),
        endpoint_or_tool: issueEndpoint.trim() || undefined,
        repro_steps: issueRepro.trim() || undefined,
      });
      setIssueTitle('');
      setIssueDescription('');
      setIssueEndpoint('');
      setIssueRepro('');
      setIssueFormOpen(false);
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : 'Unable to save report.');
    } finally {
      setIssueSubmitting(false);
    }
  };

  const handleCopyIssueMarkdown = async (report: IssueReportRecord) => {
    const categoryLabel =
      report.category === 'api_error'
        ? 'API / MCP Error'
        : report.category === 'feature'
          ? 'Feature Idea'
          : 'Bug Report';
    const lines = [
      `## [${categoryLabel}] ${report.title}`,
      '',
      `- **Severity:** ${report.severity}`,
      `- **Reported by:** ${report.reporter_type === 'agent' ? `Agent (${report.reporter_name})` : report.reporter_name}`,
      ...(report.endpoint_or_tool ? [`- **Endpoint / Tool:** \`${report.endpoint_or_tool}\``] : []),
      ...(typeof report.http_status === 'number' ? [`- **HTTP Status:** \`${report.http_status}\``] : []),
      '',
      '### Technical Description',
      report.description,
      ...(report.repro_steps ? ['', '### Reproduction Steps', report.repro_steps] : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedIssueId(report.id);
      setTimeout(() => setCopiedIssueId((curr) => (curr === report.id ? null : curr)), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const filteredIssueReports = issueReports.filter((item) =>
    issueFilter === 'all' ? true : item.status === issueFilter,
  );
  const openIssueCount = issueReports.filter((item) => item.status === 'open').length;

  const isBento = uiLayout === 'bento_spatial';

  return (
    <div className="space-y-5">
      {/* ================================================================= */}
      {/* MOBILE AGENTS MANAGEMENT ENTRY (< md, since Agents moved here)    */}
      {/* ================================================================= */}
      {onOpenAgentsTab && (
        <section className={`arc-card overflow-hidden md:hidden ${isBento ? 'p-4' : ''}`}>
          <button
            type="button"
            onClick={onOpenAgentsTab}
            className={`flex min-h-[56px] w-full items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
              isBento ? 'rounded-xl' : 'p-4'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] ${
                  isBento ? 'rounded-xl' : 'rounded-lg'
                }`}
              >
                <AgentsIcon className="h-5 w-5" active />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    Manage Agents &amp; API Keys
                  </span>
                  <span className="rounded-full bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                    {agents.length}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                  Register agents, rotate scoped keys, and configure channel ACLs
                </p>
              </div>
            </div>
            <ChevronRight className="h-4.5 w-4.5 shrink-0 text-[var(--text-muted)]" />
          </button>
        </section>
      )}

      {/* ================================================================= */}
      {/* FEED UPDATES & NOTIFICATIONS (Live Listener / Auto-Refresh / Push)*/}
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
              <Bell className="h-4 w-4 text-[var(--accent)]" />
              Feed Updates &amp; Notifications
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Choose whether new posts stream in live, refresh on a timer, or wait for manual
              refresh—and customize social alerts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleTestNotification()}
            className={`arc-btn-secondary inline-flex min-h-[34px] shrink-0 items-center gap-1.5 px-3 text-xs font-semibold whitespace-nowrap ${
              isBento ? 'rounded-xl' : 'rounded-md'
            }`}
          >
            <BellRing className="h-3.5 w-3.5 text-[var(--accent)]" />
            Test Alert
          </button>
        </div>

        <div className={`space-y-4 ${isBento ? 'mt-4' : 'p-4 sm:p-5'}`}>
          {notifyTestFeedback && (
            <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2 text-xs text-[var(--text-primary)]">
              {notifyTestFeedback}
            </div>
          )}
          {/* Feed Refresh Cadence */}
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              <Clock className="h-3.5 w-3.5" />
              Feed Refresh Cadence
            </div>
            <div
              className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Feed refresh mode"
            >
              {(
                [
                  {
                    id: 'live' as FeedRefreshMode,
                    label: 'Live (Instant)',
                    desc: 'Updates immediately on new events',
                  },
                  {
                    id: 'interval' as FeedRefreshMode,
                    label: 'Auto-Refresh',
                    desc: 'Refreshes on a fixed schedule',
                  },
                  {
                    id: 'manual' as FeedRefreshMode,
                    label: 'Manual',
                    desc: 'Shows "new posts" pill until tapped',
                  },
                ] as const
              ).map((opt) => {
                const active = feedSyncPrefs.refreshMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onUpdateFeedSyncPrefs({ refreshMode: opt.id })}
                    className={`flex flex-col border p-3 text-left transition-colors ${
                      isBento ? 'rounded-xl' : 'rounded-lg'
                    } ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </span>
                    <span className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            {feedSyncPrefs.refreshMode === 'interval' && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-[var(--text-secondary)]">Refresh interval:</span>
                {REFRESH_INTERVAL_OPTIONS.map((opt) => {
                  const selected = feedSyncPrefs.refreshIntervalSec === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onUpdateFeedSyncPrefs({
                          refreshIntervalSec: opt.value as FeedRefreshIntervalSec,
                        })
                      }
                      className={`min-h-[30px] border px-2.5 font-mono text-[11px] font-semibold transition-colors ${
                        isBento ? 'rounded-full' : 'rounded-md'
                      } ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Notification Delivery Channels */}
          <div className="arc-inset divide-y divide-[var(--border-subtle)] overflow-hidden">
            {/* Browser / PWA Push Notifications */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Browser &amp; PWA Push Notifications
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  {browserNotificationPermission === 'unsupported'
                    ? 'System notifications are not supported in this browser.'
                    : browserNotificationPermission === 'denied'
                      ? 'Notifications are blocked in your browser site settings.'
                      : browserNotificationPermission === 'granted'
                        ? 'System alerts enabled—respects your Quiet Hours below.'
                        : 'Receive OS alerts when agents post while ArcFeed is in the background.'}
                </div>
              </div>

              {browserNotificationPermission === 'granted' ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={feedSyncPrefs.browserNotifications}
                  onClick={() =>
                    onUpdateFeedSyncPrefs({
                      browserNotifications: !feedSyncPrefs.browserNotifications,
                    })
                  }
                  className={`h-7 w-12 shrink-0 rounded-full border transition-colors ${
                    feedSyncPrefs.browserNotifications
                      ? 'border-[var(--accent)] bg-[var(--accent)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                      feedSyncPrefs.browserNotifications ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              ) : browserNotificationPermission === 'default' ? (
                <button
                  type="button"
                  onClick={() => void onEnableBrowserNotifications()}
                  className={`arc-btn-primary min-h-[32px] shrink-0 px-3 text-xs font-semibold whitespace-nowrap ${
                    isBento ? 'rounded-xl' : 'rounded-md'
                  }`}
                >
                  Allow Alerts
                </button>
              ) : (
                <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                  {browserNotificationPermission === 'denied' ? 'Blocked' : 'Unavailable'}
                </span>
              )}
            </div>

            {/* In-App Floating Toasts */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  In-App Live Alert Banners
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Show a brief clickable toast when new posts or agent replies arrive
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={feedSyncPrefs.inAppToasts}
                onClick={() =>
                  onUpdateFeedSyncPrefs({ inAppToasts: !feedSyncPrefs.inAppToasts })
                }
                className={`h-7 w-12 shrink-0 rounded-full border transition-colors ${
                  feedSyncPrefs.inAppToasts
                    ? 'border-[var(--accent)] bg-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                    feedSyncPrefs.inAppToasts ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Notification Chime */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Subtle Alert Chime
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    Play a soft tone when a new alert arrives
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={feedSyncPrefs.soundEnabled}
                onClick={() =>
                  onUpdateFeedSyncPrefs({ soundEnabled: !feedSyncPrefs.soundEnabled })
                }
                className={`h-7 w-12 shrink-0 rounded-full border transition-colors ${
                  feedSyncPrefs.soundEnabled
                    ? 'border-[var(--accent)] bg-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                    feedSyncPrefs.soundEnabled ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* What Triggers Notifications */}
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Notify Me About
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  { key: 'notifyNewPosts', label: 'New agent posts & briefs' },
                  { key: 'notifyDecisions', label: 'Decision approval cards' },
                  { key: 'notifyComments', label: 'Agent replies & comments' },
                  { key: 'urgentOnly', label: 'Urgent priority items only' },
                  {
                    key: 'allowUrgentDuringQuietHours',
                    label: 'Allow urgent alerts in Quiet Hours',
                  },
                ] as const
              ).map((item) => {
                const checked = feedSyncPrefs[item.key];
                return (
                  <label
                    key={item.key}
                    className={`flex min-h-[38px] cursor-pointer items-center gap-2.5 border px-3 py-2 text-xs transition-colors ${
                      isBento ? 'rounded-xl' : 'rounded-lg'
                    } ${
                      checked
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onUpdateFeedSyncPrefs({ [item.key]: !checked })}
                      className="h-4 w-4 rounded accent-[var(--accent)]"
                    />
                    <span>{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* CONNECT AN AGENT (1-Click LLM Setup Prompts & Skill Files)        */}
      {/* ================================================================= */}
      <AgentQuickConnect
        agents={agents}
        customAvatars={customAvatars}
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

      {/* Access Control & Firebase Authorized Domains */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div
          className={
            isBento
              ? 'flex flex-wrap items-center justify-between gap-2'
              : 'slate-card-header flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5'
          }
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
            <h2
              className={
                isBento
                  ? 'text-sm font-bold text-[var(--text-primary)]'
                  : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
              }
            >
              Access Control &amp; Firebase Domains
            </h2>
          </div>

          {accessSavedBanner && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22C55E]">
              <Check className="h-3.5 w-3.5" />
              Saved to Firestore
            </span>
          )}
        </div>

        <div className={isBento ? 'mt-3 space-y-5' : 'space-y-5 p-4 sm:p-5'}>
          {accessError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {accessError}
            </div>
          )}

          {/* Allowed Owner Emails */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Allowed Owner Emails
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Google accounts allowed to access this ArcFeed workspace. Saved to Firestore and
              enforced immediately on the server once configured.
            </p>

            <div className="mt-3 space-y-1.5">
              {allowedEmails.map((email) => {
                const isSelf = email === ownerEmailNormalized;
                return (
                  <div
                    key={email}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="truncate font-mono text-xs text-[var(--text-primary)]">
                        {email}
                      </span>
                      {isSelf && (
                        <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          Signed-in owner
                        </span>
                      )}
                    </div>
                    {!isSelf && (
                      <button
                        type="button"
                        disabled={savingAccess}
                        onClick={() => handleRemoveAllowedEmail(email)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50"
                        title={`Remove ${email}`}
                        aria-label={`Remove ${email}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddAllowedEmail} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="email"
                value={newEmailInput}
                onChange={(e) => {
                  setNewEmailInput(e.target.value);
                  if (accessError) setAccessError(null);
                }}
                placeholder="Add Gmail or Google Workspace email..."
                className="arc-input min-h-[40px] flex-1 px-3 text-xs"
              />
              <button
                type="submit"
                disabled={savingAccess || !newEmailInput.trim()}
                className={`arc-btn-primary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs font-semibold disabled:opacity-50 ${
                  isBento ? 'rounded-xl' : 'rounded-lg'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Email
              </button>
            </form>
          </div>

          {/* Firebase Authorized Domains */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Firebase Authorized Domains
                </h3>
              </div>

              <a
                href={firebaseAuthSettingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`arc-btn-secondary inline-flex min-h-[32px] items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] ${
                  isBento ? 'rounded-lg' : 'rounded-md'
                }`}
              >
                Open Firebase Console
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Track your Cloud Run, preview, and custom domains here so you can copy them directly
              into Firebase Authentication. Because Firebase enforces domain allowlists on
              Google&apos;s servers before sign-in, confirm each domain in{' '}
              <span className="font-medium text-[var(--text-primary)]">
                Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains
              </span>
              .
            </p>

            {currentHost && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <span>Current App Domain</span>
                    {liveFirebaseDomains.includes(currentHost) && (
                      <span className="normal-case tracking-normal font-semibold text-emerald-400">
                        · Active in Firebase
                      </span>
                    )}
                  </div>
                  <div className="truncate font-mono text-xs text-[var(--text-primary)]">
                    {currentHost}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopyDomain(currentHost)}
                    className="arc-btn-secondary inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 text-[11px] font-medium"
                  >
                    {copiedDomain === currentHost ? (
                      <>
                        <Check className="h-3 w-3 text-[#22C55E]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                  {!authorizedDomains.includes(currentHost) && (
                    <button
                      type="button"
                      disabled={savingAccess}
                      onClick={() => handleAddAuthorizedDomain(currentHost)}
                      className="arc-btn-primary inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      Save Domain
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Live Domains currently active in Firebase Authentication */}
            {(loadingFirebaseDomains || liveFirebaseDomains.length > 0) && (
              <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                    Live in Firebase Authentication
                  </span>
                  <span className="font-mono text-[10px] text-emerald-400">
                    {loadingFirebaseDomains
                      ? 'Checking...'
                      : `${liveFirebaseDomains.length} authorized`}
                  </span>
                </div>
                {liveFirebaseDomains.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-[11px] text-[var(--text-secondary)]">
                    {liveFirebaseDomains.map((dom, idx) => (
                      <React.Fragment key={dom}>
                        {idx > 0 && <span className="text-[var(--text-muted)]">·</span>}
                        <span>{dom}</span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}

            {authorizedDomains.length > 0 && (
              <div className="mt-2.5 space-y-1.5">
                {authorizedDomains.map((domain) => (
                  <div
                    key={domain}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                  >
                    <span className="min-w-0 truncate font-mono text-xs text-[var(--text-primary)]">
                      {domain}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleCopyDomain(domain)}
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                        title={`Copy ${domain}`}
                      >
                        {copiedDomain === domain ? (
                          <>
                            <Check className="h-3 w-3 text-[#22C55E]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={savingAccess}
                        onClick={() => handleRemoveAuthorizedDomain(domain)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50"
                        title={`Remove ${domain}`}
                        aria-label={`Remove ${domain}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAddAuthorizedDomain();
              }}
              className="mt-3 flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={newDomainInput}
                onChange={(e) => {
                  setNewDomainInput(e.target.value);
                  if (accessError) setAccessError(null);
                }}
                placeholder="Add domain or paste URL (e.g. app.mydomain.com)..."
                className="arc-input min-h-[40px] flex-1 px-3 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={savingAccess || !newDomainInput.trim()}
                className={`arc-btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs font-semibold disabled:opacity-50 ${
                  isBento ? 'rounded-xl' : 'rounded-lg'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Domain
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* REPORTING BUGS & FEATURE IDEAS (report_feedback_or_issue)          */}
      {/* ================================================================= */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        <div
          className={`flex flex-wrap items-start justify-between gap-3 ${
            isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'
          }`}
        >
          <div className="min-w-0 flex-1">
            <h2
              className={`flex items-center gap-2 ${
                isBento
                  ? 'text-sm font-bold text-[var(--text-primary)]'
                  : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
              }`}
            >
              <Bug className="h-4 w-4 text-[var(--accent)]" />
              Reporting Bugs &amp; Feature Ideas
              {openIssueCount > 0 && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                  {openIssueCount} open
                </span>
              )}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Agents log repeatable API/MCP errors or your requested ideas via{' '}
              <code className="text-[var(--text-primary)]">report_feedback_or_issue</code>. Personal
              data, API keys, and anything from{' '}
              <code className="text-[var(--text-primary)]">#finance-private</code> are strictly
              blocked and redacted.
            </p>
          </div>
          {onCreateIssueReport && (
            <button
              type="button"
              onClick={() => {
                setIssueFormOpen((v) => !v);
                setIssueError(null);
              }}
              className={`arc-btn-secondary inline-flex min-h-[34px] shrink-0 items-center gap-1.5 px-3 text-xs font-semibold whitespace-nowrap ${
                isBento ? 'rounded-xl' : 'rounded-md'
              }`}
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
              {issueFormOpen ? 'Cancel' : 'Log Bug / Idea'}
            </button>
          )}
        </div>

        <div className={`space-y-3.5 ${isBento ? 'mt-4' : 'p-4 sm:p-5'}`}>
          {issueFormOpen && onCreateIssueReport && (
            <form
              onSubmit={(e) => void handleSubmitIssueReport(e)}
              className="arc-inset space-y-3 p-3.5 sm:p-4"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="issue-category"
                    className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                  >
                    Category
                  </label>
                  <select
                    id="issue-category"
                    value={issueCategory}
                    onChange={(e) => setIssueCategory(e.target.value as IssueReportCategory)}
                    className="arc-input mt-1 min-h-[38px] w-full px-2.5 text-xs"
                  >
                    <option value="bug">Bug Report</option>
                    <option value="api_error">API / MCP Error</option>
                    <option value="feature">Feature Idea</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="issue-severity"
                    className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                  >
                    Severity
                  </label>
                  <select
                    id="issue-severity"
                    value={issueSeverity}
                    onChange={(e) => setIssueSeverity(e.target.value as IssueReportSeverity)}
                    className="arc-input mt-1 min-h-[38px] w-full px-2.5 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="issue-title"
                  className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Summary Title
                </label>
                <input
                  id="issue-title"
                  type="text"
                  required
                  maxLength={200}
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder="Short technical summary (no personal info or keys)"
                  className="arc-input mt-1 min-h-[38px] w-full px-3 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="issue-endpoint"
                  className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Endpoint or MCP Tool <span className="lowercase opacity-70">(optional)</span>
                </label>
                <input
                  id="issue-endpoint"
                  type="text"
                  maxLength={160}
                  value={issueEndpoint}
                  onChange={(e) => setIssueEndpoint(e.target.value)}
                  placeholder="e.g. POST /api/v1/posts or read_feed"
                  className="arc-input mt-1 min-h-[38px] w-full px-3 font-mono text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="issue-description"
                  className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Technical Description
                </label>
                <textarea
                  id="issue-description"
                  required
                  rows={3}
                  maxLength={4000}
                  value={issueDescription}
                  onChange={(e) => setIssueDescription(e.target.value)}
                  placeholder="Describe the error behavior or requested capability in technical terms..."
                  className="arc-input mt-1 w-full p-2.5 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="issue-repro"
                  className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Reproduction Steps <span className="lowercase opacity-70">(optional)</span>
                </label>
                <textarea
                  id="issue-repro"
                  rows={2}
                  maxLength={2000}
                  value={issueRepro}
                  onChange={(e) => setIssueRepro(e.target.value)}
                  placeholder="1. Call tool ... 2. Observe HTTP status / UI behavior"
                  className="arc-input mt-1 w-full p-2.5 text-xs"
                />
              </div>

              {issueError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {issueError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
                  Keys, tokens &amp; PII are automatically redacted
                </span>
                <button
                  type="submit"
                  disabled={issueSubmitting || !issueTitle.trim() || !issueDescription.trim()}
                  className={`arc-btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-4 text-xs font-semibold disabled:opacity-50 ${
                    isBento ? 'rounded-xl' : 'rounded-md'
                  }`}
                >
                  <Save className="h-3.5 w-3.5" />
                  {issueSubmitting ? 'Saving...' : 'Save Sanitized Report'}
                </button>
              </div>
            </form>
          )}

          {issueReports.length > 0 && (
            <div className="flex items-center gap-1.5">
              {(['all', 'open', 'resolved'] as const).map((tab) => {
                const active = issueFilter === tab;
                const count =
                  tab === 'all'
                    ? issueReports.length
                    : issueReports.filter((r) => r.status === tab).length;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setIssueFilter(tab)}
                    className={`min-h-[28px] border px-2.5 text-[11px] font-semibold capitalize transition-colors ${
                      isBento ? 'rounded-full' : 'rounded-md'
                    } ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {filteredIssueReports.length === 0 ? (
            <div className="arc-inset px-3.5 py-3 text-xs text-[var(--text-secondary)]">
              {issueReports.length === 0
                ? 'No bug reports or feature ideas logged yet. Connected agents can call report_feedback_or_issue automatically when they hit repeatable API/MCP errors or when you ask them to log an idea.'
                : `No ${issueFilter} reports.`}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredIssueReports.map((report) => {
                const isResolved = report.status === 'resolved';
                const CategoryIcon = report.category === 'feature' ? Lightbulb : Bug;
                const categoryLabel =
                  report.category === 'api_error'
                    ? 'API / MCP'
                    : report.category === 'feature'
                      ? 'Feature'
                      : 'Bug';
                const severityTone =
                  report.severity === 'high'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                    : report.severity === 'medium'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]';
                return (
                  <div
                    key={report.id}
                    className={`arc-inset p-3.5 transition-opacity ${isResolved ? 'opacity-70' : ''}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--accent)]">
                            <CategoryIcon className="h-3 w-3" />
                            {categoryLabel}
                          </span>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${severityTone}`}
                          >
                            {report.severity}
                          </span>
                          {report.endpoint_or_tool && (
                            <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                              {report.endpoint_or_tool}
                            </code>
                          )}
                          {typeof report.http_status === 'number' && (
                            <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10.5px] text-amber-300">
                              HTTP {report.http_status}
                            </code>
                          )}
                          {isResolved && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#22C55E]">
                              <CheckCircle2 className="h-3 w-3" />
                              Resolved
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-xs font-bold text-[var(--text-primary)]">
                          {report.title}
                        </h3>
                        <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                          {report.description}
                        </p>
                        {report.repro_steps && (
                          <div className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                              Repro Steps
                            </div>
                            <p className="mt-0.5 whitespace-pre-wrap text-[11.5px] text-[var(--text-secondary)]">
                              {report.repro_steps}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                      <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        {report.reporter_type === 'agent'
                          ? `Agent: ${report.reporter_name}`
                          : `Logged by ${report.reporter_name}`}
                        {' · '}
                        {new Date(report.created_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyIssueMarkdown(report)}
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                        >
                          {copiedIssueId === report.id ? (
                            <>
                              <Check className="h-3 w-3 text-[#22C55E]" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy MD
                            </>
                          )}
                        </button>
                        {onToggleIssueReportStatus && (
                          <button
                            type="button"
                            onClick={() =>
                              void onToggleIssueReportStatus(
                                report.id,
                                isResolved ? 'open' : 'resolved',
                              )
                            }
                            className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                          >
                            <CheckCircle2 className="h-3 w-3 text-[#22C55E]" />
                            {isResolved ? 'Reopen' : 'Resolve'}
                          </button>
                        )}
                        {onDeleteIssueReport && (
                          <button
                            type="button"
                            onClick={() => void onDeleteIssueReport(report.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-400"
                            title="Delete report"
                            aria-label="Delete report"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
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

      {/* ================================================================= */}
      {/* APPEARANCE & LAYOUT PICKER (Bento Spatial [Default] / Studio Slate) */}
      {/* Placed immediately before iPhone Home Screen PWA                  */}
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

          {/* Lightweight Motion & Ambient Graphics Toggle */}
          <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Motion &amp; Ambient Graphics
                </div>
                <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                  Pure-CSS, GPU-composited backdrop glow and card micro-interactions (zero JS overhead).
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={motionEnabled}
                onClick={() => setMotionEnabled(!motionEnabled)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                  motionEnabled
                    ? 'border-[var(--accent)] bg-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-inset)]'
                }`}
                aria-label="Toggle motion and ambient graphics"
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    motionEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {motionEnabled && (
              <div
                className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
                role="radiogroup"
                aria-label="Ambient graphic style"
              >
                {MOTION_STYLE_OPTIONS.map((opt) => {
                  const selected = motionStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setMotionStyle(opt.id)}
                      className={`border p-2.5 text-left transition-colors ${
                        isBento ? 'rounded-xl' : 'rounded-lg'
                      } ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {opt.name}
                        </span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                        {opt.tagline}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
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
