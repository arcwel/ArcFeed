import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { GithubMirrorResult } from '../hooks/useArcFeedData';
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
import { useUiLayout, type UiLayout } from '../lib/uiTheme';
import {
  getPipecatBearerToken,
  setPipecatBearerToken,
  testPipecatConnection,
  type PipecatTestStatus,
} from '../lib/voiceClients';
import { AgentQuickConnect } from './AgentQuickConnect';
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

export type SettingsSection =
  | 'notifications'
  | 'connect'
  | 'voice'
  | 'feedprefs'
  | 'access'
  | 'feedback'
  | 'demo'
  | 'appearance'
  | 'install';

interface PreferencesViewProps {
  userId: string;
  profile: UserProfile | null;
  agents: AgentRecord[];
  customAvatars?: Record<string, string>;
  voiceSettings: VoiceSettings;
  availableChannels: string[];
  /** Kept for App compatibility; the layout is always bento now. */
  uiLayout: UiLayout;
  refreshingPreferences: boolean;
  lastCompiledAt: string | null;
  interactionsUntilAutoRefresh: number;
  /** Kept for App compatibility; there is no layout picker any more. */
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
  }) => Promise<GithubMirrorResult | void>;
  /** Retry sending a saved report to GitHub issues. */
  onSendIssueToGithub?: (reportId: string) => Promise<GithubMirrorResult>;
  onToggleIssueReportStatus?: (reportId: string, nextStatus: IssueReportStatus) => Promise<void>;
  onDeleteIssueReport?: (reportId: string) => Promise<void>;
  /** Render only one settings group (the Settings hub's detail pane). Omit to render all. */
  section?: SettingsSection;
}

/* ------------------------------------------------------------------------- */
/* Small controls used only by this view                                     */
/* ------------------------------------------------------------------------- */

interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/**
 * Radio keyboard model shared by Seg and RadioRows, matching CardComposerModal's
 * Segmented: roving tabindex, arrows move and select, Home and End jump.
 */
function useRovingRadio<T extends string>(
  options: ChoiceOption<T>[],
  value: T,
  onChange: (next: T) => void,
) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasChecked = options.some((o) => o.value === value);

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (index - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (opt: ChoiceOption<T>, index: number) => {
    const checked = opt.value === value;
    return {
      ref: (el: HTMLButtonElement | null) => {
        refs.current[index] = el;
      },
      type: 'button' as const,
      role: 'radio' as const,
      'aria-checked': checked,
      tabIndex: checked || (!hasChecked && index === 0) ? 0 : -1,
      onClick: () => onChange(opt.value),
      onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => onKeyDown(e, index),
    };
  };
}

function Seg<T extends string>({
  label,
  labelledBy,
  value,
  options,
  onChange,
  wrap = false,
}: {
  label?: string;
  labelledBy?: string;
  value: T;
  options: ChoiceOption<T>[];
  onChange: (next: T) => void;
  wrap?: boolean;
}) {
  const itemProps = useRovingRadio(options, value, onChange);
  return (
    <div
      className={wrap ? 'set-seg set-seg-wrap' : 'set-seg'}
      role="radiogroup"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
    >
      {options.map((opt, i) => (
        <button key={opt.value} {...itemProps(opt, i)}>
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/** Full-width radio rows with a title and a helper line (the prototype's .engopt). */
function RadioRows<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
}: {
  labelledBy: string;
  value: T;
  options: ChoiceOption<T>[];
  onChange: (next: T) => void;
}) {
  const itemProps = useRovingRadio(options, value, onChange);
  return (
    <div className="set-radios" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((opt, i) => (
        <button key={opt.value} className="set-radio" {...itemProps(opt, i)}>
          <span className="set-radio-dot" aria-hidden="true" />
          <span className="set-radio-text">
            <span className="set-radio-label">{opt.label}</span>
            {opt.hint && <small>{opt.hint}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}

/** A quiet row: label and helper on the left, a 48x28 switch on the right. */
function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="set-opt" htmlFor={id}>
      <span className="set-opt-text">
        <span className="set-opt-label">{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="set-switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

type StatusTone = 'ok' | 'warn' | 'bad' | 'idle';

function StatusLine({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <p className="set-status" data-tone={tone} role="status">
      <span className="set-dot" aria-hidden="true" />
      {children}
    </p>
  );
}

// The four kinds from the brief. Agents may also file 'api_error' through the API.
type FeedbackKind = 'bug' | 'feature' | 'general' | 'contribute';

const FEEDBACK_KIND_OPTIONS: ChoiceOption<FeedbackKind>[] = [
  { value: 'bug', label: 'Bug report' },
  { value: 'feature', label: 'Feature request' },
  { value: 'general', label: 'General feedback' },
  { value: 'contribute', label: 'Want to contribute' },
];

/** The data model has no "contribute" category, so it is saved as a feature idea with a title prefix. */

const SEVERITY_OPTIONS: ChoiceOption<IssueReportSeverity>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const REFRESH_MODE_OPTIONS: ChoiceOption<FeedRefreshMode>[] = [
  { value: 'live', label: 'Live', hint: 'New posts appear as soon as they arrive' },
  { value: 'interval', label: 'On a timer', hint: 'Checks for new posts on a schedule' },
  { value: 'manual', label: 'Manual', hint: 'A "New posts" button waits until you tap it' },
];

const INTERVAL_SHORT_LABEL: Record<number, string> = {
  15: '15 s',
  30: '30 s',
  60: '1 min',
  300: '5 min',
};

const INTERVAL_OPTIONS: ChoiceOption<string>[] = REFRESH_INTERVAL_OPTIONS.map((opt) => ({
  value: String(opt.value),
  label: INTERVAL_SHORT_LABEL[opt.value] ?? opt.label.replace(/^Every\s+/i, ''),
}));

const ENGINE_OPTIONS: ChoiceOption<VoiceEngine>[] = [
  { value: 'pipecat', label: 'Pipecat', hint: 'Runs on your own voice server. Default' },
  { value: 'gemini_live', label: 'Gemini Live', hint: 'Google’s hosted live voice. You can talk over it' },
];

const NOTIFY_TOPICS = [
  { key: 'notifyNewPosts', label: 'New posts and briefs' },
  { key: 'notifyDecisions', label: 'Decisions waiting for you' },
  { key: 'notifyComments', label: 'Agent replies and comments' },
  { key: 'urgentOnly', label: 'Only urgent items' },
  { key: 'allowUrgentDuringQuietHours', label: 'Urgent alerts during quiet hours' },
] as const;

/* ------------------------------------------------------------------------- */

export const PreferencesView: React.FC<PreferencesViewProps> = ({
  userId,
  profile,
  agents,
  customAvatars,
  voiceSettings,
  availableChannels,
  refreshingPreferences,
  lastCompiledAt,
  interactionsUntilAutoRefresh,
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
  onSendIssueToGithub,
  onToggleIssueReportStatus,
  onDeleteIssueReport,
  section,
}) => {
  const { motionEnabled, setMotionEnabled } = useUiLayout();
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

  // Feedback / issue report state
  const [issueKind, setIssueKind] = useState<FeedbackKind>('bug');
  const [issueSeverity, setIssueSeverity] = useState<IssueReportSeverity>('medium');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [issueEndpoint, setIssueEndpoint] = useState('');
  const [issueRepro, setIssueRepro] = useState('');
  const [issueSubmitting, setIssueSubmitting] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueSaved, setIssueSaved] = useState(false);
  const [issueGithub, setIssueGithub] = useState<GithubMirrorResult | null>(null);
  const [githubRetry, setGithubRetry] = useState<{ id: string; message: string } | null>(null);
  const [githubBusyId, setGithubBusyId] = useState<string | null>(null);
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
      setAccessError(err instanceof Error ? err.message : 'Couldn’t save access settings.');
    } finally {
      setSavingAccess(false);
    }
  };

  const handleAddAllowedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmailInput.trim().toLowerCase();
    if (!cleaned) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setAccessError('Enter a valid email address, for example name@gmail.com.');
      return;
    }
    if (allowedEmails.includes(cleaned)) {
      setAccessError('That email is already on the list.');
      return;
    }
    if (allowedEmails.length >= 10) {
      setAccessError('The list holds up to 10 emails.');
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
      setAccessError('Enter a valid hostname, for example my-app.run.app or localhost.');
      return;
    }
    if (authorizedDomains.includes(cleaned)) {
      setAccessError('That domain is already on the list.');
      return;
    }
    if (authorizedDomains.length >= 20) {
      setAccessError('The list holds up to 20 domains.');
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
      setNotifyTestFeedback('Sent an in-app banner and a system notification.');
    } else if (result.permission === 'denied') {
      setNotifyTestFeedback(
        'Sent an in-app banner. System notifications are blocked in this site’s browser settings.',
      );
    } else if (result.permission === 'unsupported') {
      setNotifyTestFeedback('Sent an in-app banner. This browser can’t show system notifications.');
    } else {
      setNotifyTestFeedback(
        'Sent an in-app banner. Allow notifications when the browser asks to get system alerts too.',
      );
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
          `Rebuilt from ${savedTotal} saved, ${voteTotal} votes and ${s.comments} comments.`,
        );
      }
    } catch (err) {
      setCompileError(err instanceof Error ? err.message : 'Couldn’t rebuild preferences.');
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
        } into your feed.`,
      );
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'Couldn’t load demo posts.');
    } finally {
      setSeeding(false);
    }
  };

  const handleSubmitIssueReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateIssueReport) return;
    setIssueError(null);
    setIssueSaved(false);
    setIssueSubmitting(true);
    setIssueGithub(null);
    const category: IssueReportCategory = issueKind;
    const title = issueTitle.trim();
    try {
      const github = await onCreateIssueReport({
        category,
        severity: issueSeverity,
        title: title.slice(0, 200),
        description: issueDescription.trim(),
        endpoint_or_tool: issueEndpoint.trim() || undefined,
        repro_steps: issueRepro.trim() || undefined,
      });
      setIssueTitle('');
      setIssueDescription('');
      setIssueEndpoint('');
      setIssueRepro('');
      setIssueSaved(true);
      setIssueGithub(github ?? null);
      // Keep a GitHub failure on screen; a success fades like any save.
      if (!github || github.ok) setTimeout(() => setIssueSaved(false), 6000);
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : 'Couldn’t save the report.');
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
          : report.category === 'contribute'
            ? 'Contribution'
            : report.category === 'general'
              ? 'General Feedback'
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
  const resolvedIssueCount = issueReports.length - openIssueCount;

  const show = (key: SettingsSection) => !section || section === key;

  const permissionHint =
    browserNotificationPermission === 'unsupported'
      ? 'This browser can’t show system notifications.'
      : browserNotificationPermission === 'denied'
        ? 'Blocked in this site’s browser settings. Allow them there to turn this on.'
        : browserNotificationPermission === 'granted'
          ? 'Alerts from your phone or computer, even with ArcFeed in the background. Quiet hours still apply.'
          : 'Get an alert when an agent posts while ArcFeed is in the background.';

  const testTone: StatusTone =
    testStatus === 'ready'
      ? 'ok'
      : testStatus === 'unreachable'
        ? 'bad'
        : testStatus === 'auth_error'
          ? 'warn'
          : 'idle';
  const testLabel =
    testStatus === 'ready'
      ? 'Reached the server'
      : testStatus === 'unreachable'
        ? 'Couldn’t reach the server'
        : testStatus === 'auth_error'
          ? 'The server rejected the secret'
          : testStatus === 'testing'
            ? 'Testing…'
            : 'Not tested yet';

  return (
    <div className={section ? 'set-root' : 'set-root set-root-all'}>
      {show('notifications') && (
        <div className="set-sec">
          <p className="set-lede">
            How new posts reach you, and which ones are worth an alert.
          </p>

          <h3 id="set-refresh-h">Feed updates</h3>
          <RadioRows
            labelledBy="set-refresh-h"
            value={feedSyncPrefs.refreshMode}
            options={REFRESH_MODE_OPTIONS}
            onChange={(next) => onUpdateFeedSyncPrefs({ refreshMode: next })}
          />
          {feedSyncPrefs.refreshMode === 'interval' && (
            <div className="set-field set-field-after">
              <span id="set-interval-h" className="set-field-label">
                Check every
              </span>
              <Seg
                labelledBy="set-interval-h"
                value={String(feedSyncPrefs.refreshIntervalSec)}
                options={INTERVAL_OPTIONS}
                onChange={(next) =>
                  onUpdateFeedSyncPrefs({
                    refreshIntervalSec: Number(next) as FeedRefreshIntervalSec,
                  })
                }
              />
            </div>
          )}

          <h3>Alerts</h3>
          <div className="set-list">
            {browserNotificationPermission === 'granted' ? (
              <SwitchRow
                id="set-browser-notify"
                label="System notifications"
                hint={permissionHint}
                checked={feedSyncPrefs.browserNotifications}
                onChange={(next) => onUpdateFeedSyncPrefs({ browserNotifications: next })}
              />
            ) : (
              <div className="set-opt">
                <span className="set-opt-text">
                  <span className="set-opt-label">System notifications</span>
                  <small>{permissionHint}</small>
                </span>
                {browserNotificationPermission === 'default' ? (
                  <button
                    type="button"
                    onClick={() => void onEnableBrowserNotifications()}
                    className="arc-btn-primary set-btn"
                  >
                    Allow
                  </button>
                ) : (
                  <span className="set-opt-value">
                    {browserNotificationPermission === 'denied' ? 'Blocked' : 'Not available'}
                  </span>
                )}
              </div>
            )}
            <SwitchRow
              id="set-inapp-toasts"
              label="In-app banners"
              hint="A short banner you can tap when a post or reply arrives"
              checked={feedSyncPrefs.inAppToasts}
              onChange={(next) => onUpdateFeedSyncPrefs({ inAppToasts: next })}
            />
            <SwitchRow
              id="set-alert-sound"
              label="Alert sound"
              hint="A soft tone with each new alert"
              checked={feedSyncPrefs.soundEnabled}
              onChange={(next) => onUpdateFeedSyncPrefs({ soundEnabled: next })}
            />
          </div>
          <div className="set-actions">
            <button
              type="button"
              onClick={() => void handleTestNotification()}
              className="arc-btn-secondary set-btn"
            >
              Send a test alert
            </button>
          </div>
          {notifyTestFeedback && (
            <p className="set-note" role="status">
              {notifyTestFeedback}
            </p>
          )}

          <h3 id="set-topics-h">Alert me about</h3>
          <div className="set-checks" role="group" aria-labelledby="set-topics-h">
            {NOTIFY_TOPICS.map((item) => {
              const checked = feedSyncPrefs[item.key];
              return (
                <label key={item.key} className="set-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onUpdateFeedSyncPrefs({ [item.key]: !checked })}
                  />
                  <span>{item.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {show('connect') && (
        <AgentQuickConnect
          agents={agents}
          customAvatars={customAvatars}
          onCreateAgent={onCreateAgent}
          onOpenAgentsTab={onOpenAgentsTab}
        />
      )}

      {show('voice') && (
        <div className="set-sec">
          <p className="set-lede">
            Talk to Feed reads briefs aloud, approves decisions, saves cards and posts comments
            by voice. It runs on one engine at a time.
          </p>

          <h3 id="set-engine-h">Engine</h3>
          <RadioRows
            labelledBy="set-engine-h"
            value={engine}
            options={ENGINE_OPTIONS}
            onChange={(next) => void handleEngineSwitch(next)}
          />

          <form onSubmit={handleSaveVoice}>
            {engine === 'pipecat' ? (
              <>
                <h3>Pipecat connection</h3>
                <div className="set-field">
                  <label htmlFor="pipecat-url" className="set-field-label">
                    Server address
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
                    autoComplete="off"
                    className="arc-input set-input set-mono"
                  />
                </div>

                <div className="set-field">
                  <label htmlFor="pipecat-bearer" className="set-field-label">
                    Secret <span className="set-optional">optional</span>
                  </label>
                  <input
                    id="pipecat-bearer"
                    type="password"
                    value={pipecatBearer}
                    onChange={(e) => setPipecatBearer(e.target.value)}
                    placeholder="Paste the shared secret"
                    autoComplete="off"
                    aria-describedby="pipecat-bearer-hint"
                    className="arc-input set-input"
                  />
                  <small id="pipecat-bearer-hint" className="set-hint">
                    Kept on this device only. It is never synced.
                  </small>
                </div>

                <div className="set-field">
                  <label htmlFor="pipecat-ice" className="set-field-label">
                    Connection helpers (STUN or TURN)
                  </label>
                  <textarea
                    id="pipecat-ice"
                    rows={2}
                    value={iceServersText}
                    onChange={(e) => setIceServersText(e.target.value)}
                    placeholder="stun:stun.l.google.com:19302"
                    spellCheck={false}
                    aria-describedby="pipecat-ice-hint"
                    className="arc-input set-input set-textarea set-mono"
                  />
                  <small id="pipecat-ice-hint" className="set-hint">
                    One address per line. Add a TURN server if calls fail on mobile data.
                  </small>
                </div>

                <div className="set-actions">
                  <button
                    type="button"
                    onClick={() => void handleTestPipecat()}
                    disabled={testStatus === 'testing'}
                    className="arc-btn-secondary set-btn"
                  >
                    {testStatus === 'testing' ? 'Testing…' : 'Test connection'}
                  </button>
                </div>
                <StatusLine tone={testTone}>{testLabel}</StatusLine>
                {testDetail && <p className="set-note">{testDetail}</p>}
              </>
            ) : (
              <>
                <h3>Gemini Live</h3>
                <div className="set-list">
                  <div className="set-opt">
                    <span className="set-opt-text">
                      <span className="set-opt-label">Server key</span>
                      <small>
                        {geminiVoiceAvailable
                          ? 'Gemini Live signs in with the server’s GEMINI_API_KEY. Nothing is stored in the browser.'
                          : 'Add GEMINI_API_KEY to the server environment to turn on Gemini Live.'}
                      </small>
                    </span>
                    <span
                      className="set-opt-value set-status-inline"
                      data-tone={geminiVoiceAvailable ? 'ok' : 'warn'}
                    >
                      <span className="set-dot" aria-hidden="true" />
                      {geminiVoiceAvailable ? 'Ready' : 'Not set'}
                    </span>
                  </div>
                </div>

                <div className="set-field set-field-after">
                  <label htmlFor="gemini-live-model" className="set-field-label">
                    Model
                  </label>
                  <select
                    id="gemini-live-model"
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    className="arc-input set-input"
                  >
                    {VOICE_MODEL_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="set-field">
                  <span id="gemini-channels-h" className="set-field-label">
                    Channels it can read
                  </span>
                  <div
                    className="set-checks set-checks-2"
                    role="group"
                    aria-labelledby="gemini-channels-h"
                  >
                    {allVoiceChannels.map((ch) => {
                      const checked = geminiChannels.includes(ch);
                      const isLocalPrivate = ch === '#local-private';
                      return (
                        <label key={ch} className="set-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleGeminiChannel(ch)}
                          />
                          <span>{ch}</span>
                          {isLocalPrivate && !checked && (
                            <span className="set-check-aside">Off by default</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                  <small className="set-hint">
                    #local-private stays off unless you turn it on, so private local posts never
                    leave your machine.
                  </small>
                </div>
              </>
            )}

            <div className="set-actions set-actions-save">
              <button type="submit" disabled={savingVoice} className="arc-btn-primary set-btn">
                {savingVoice ? 'Saving…' : 'Save voice settings'}
              </button>
              {voiceSavedBanner && (
                <span className="set-saved" role="status">
                  <Check aria-hidden="true" />
                  Saved
                </span>
              )}
            </div>
          </form>
        </div>
      )}

      {show('feedprefs') && (
        <div className="set-sec">
          <p className="set-lede">What every connected agent reads before it posts to your feed.</p>
          <p className="set-note">
            Agents fetch this from <code>GET /api/v1/preferences</code> or the{' '}
            <code>get_feed_preferences</code> MCP tool.
          </p>

          <form onSubmit={handleSave}>
            <h3>Instructions</h3>
            <div className="set-field">
              <label htmlFor="global-instructions" className="set-field-label">
                For all agents
              </label>
              <textarea
                id="global-instructions"
                rows={4}
                maxLength={4000}
                value={globalInstructions}
                onChange={(e) => setGlobalInstructions(e.target.value)}
                className="arc-input set-input set-textarea"
              />
            </div>

            <div className="set-field">
              <label htmlFor="compiled-preferences" className="set-field-label">
                Learned from your activity
              </label>
              <textarea
                id="compiled-preferences"
                rows={4}
                maxLength={4000}
                value={compiledPreferences}
                onChange={(e) => setCompiledPreferences(e.target.value)}
                aria-describedby="compiled-preferences-hint"
                className="arc-input set-input set-textarea"
              />
              <small id="compiled-preferences-hint" className="set-hint">
                Built from what you save, vote on and comment on. It rebuilds itself every 10
                reactions or comments ({interactionsUntilAutoRefresh} to go).
                {lastCompiledAt && (
                  <>
                    {' '}
                    Last built{' '}
                    <span className="set-num">
                      {new Date(lastCompiledAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    .
                  </>
                )}
              </small>
              <div className="set-actions">
                <button
                  type="button"
                  onClick={() => void handleRefreshPreferences()}
                  disabled={refreshingPreferences}
                  className="arc-btn-secondary set-btn"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={refreshingPreferences ? 'animate-spin' : undefined}
                  />
                  {refreshingPreferences ? 'Rebuilding…' : 'Rebuild now'}
                </button>
              </div>
              {compileMessage && (
                <p className="set-saved" role="status">
                  <Check aria-hidden="true" />
                  {compileMessage}
                </p>
              )}
              {compileError && (
                <p className="set-error" role="alert">
                  {compileError}
                </p>
              )}
            </div>

            <h3>Quiet hours</h3>
            <div className="set-list">
              <SwitchRow
                id="set-quiet-hours"
                label="Hold non-urgent posts"
                hint="Agents wait until quiet hours end before they post anything that isn’t urgent"
                checked={quietEnabled}
                onChange={setQuietEnabled}
              />
            </div>
            {quietEnabled && (
              <div className="set-pair set-pair-2 set-field-after">
                <div className="set-field">
                  <label htmlFor="quiet-start" className="set-field-label">
                    Start
                  </label>
                  <input
                    id="quiet-start"
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    className="arc-input set-input set-num"
                  />
                </div>
                <div className="set-field">
                  <label htmlFor="quiet-end" className="set-field-label">
                    End
                  </label>
                  <input
                    id="quiet-end"
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    className="arc-input set-input set-num"
                  />
                </div>
              </div>
            )}

            <div className="set-actions set-actions-save">
              <button type="submit" disabled={saving} className="arc-btn-primary set-btn">
                {saving ? 'Saving…' : 'Save preferences'}
              </button>
              {savedBanner && (
                <span className="set-saved" role="status">
                  <Check aria-hidden="true" />
                  Saved
                </span>
              )}
            </div>
          </form>
        </div>
      )}

      {show('access') && (
        <div className="set-sec">
          <p className="set-lede">
            Who can open this workspace, and which web addresses are allowed to sign in.
          </p>
          {accessSavedBanner && (
            <p className="set-saved" role="status">
              <Check aria-hidden="true" />
              Saved
            </p>
          )}
          {accessError && (
            <p className="set-error" role="alert">
              {accessError}
            </p>
          )}

          <h3>Allowed accounts</h3>
          <p className="set-note">
            Google accounts that can open this workspace. The server enforces the list as soon as
            it is saved.
          </p>
          <ul className="set-list">
            {allowedEmails.map((email) => {
              const isSelf = email === ownerEmailNormalized;
              return (
                <li key={email} className="set-item">
                  <span className="set-item-main">
                    <span className="set-item-text">{email}</span>
                    {isSelf && <span className="set-item-aside">You</span>}
                  </span>
                  {!isSelf && (
                    <button
                      type="button"
                      disabled={savingAccess}
                      onClick={() => void handleRemoveAllowedEmail(email)}
                      className="set-icon-btn"
                      data-tone="danger"
                      title={`Remove ${email}`}
                      aria-label={`Remove ${email}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <form onSubmit={(e) => void handleAddAllowedEmail(e)} className="set-inline-form">
            <label htmlFor="set-new-email" className="sr-only">
              Email to allow
            </label>
            <input
              id="set-new-email"
              type="email"
              value={newEmailInput}
              onChange={(e) => {
                setNewEmailInput(e.target.value);
                if (accessError) setAccessError(null);
              }}
              placeholder="name@gmail.com"
              autoComplete="off"
              className="arc-input set-input"
            />
            <button
              type="submit"
              disabled={savingAccess || !newEmailInput.trim()}
              className="arc-btn-primary set-btn"
            >
              <Plus aria-hidden="true" />
              Add email
            </button>
          </form>

          <h3>Sign-in domains</h3>
          <p className="set-note">
            Firebase only allows Google sign-in from domains on its own list. Keep yours here so
            you can copy them across, then confirm each one in the Firebase console under
            Authentication, Settings, Authorized domains.
          </p>
          <p className="set-links">
            <a href={firebaseAuthSettingsUrl} target="_blank" rel="noopener noreferrer">
              Open the Firebase console
              <ExternalLink aria-hidden="true" />
            </a>
          </p>

          {currentHost && (
            <div className="set-list">
              <div className="set-item">
                <span className="set-item-main set-item-stack">
                  <span className="set-item-label">
                    This domain
                    {liveFirebaseDomains.includes(currentHost) && (
                      <span className="set-status-inline" data-tone="ok">
                        <span className="set-dot" aria-hidden="true" />
                        Active in Firebase
                      </span>
                    )}
                  </span>
                  <span className="set-item-text set-mono">{currentHost}</span>
                </span>
                <span className="set-item-acts">
                  <button
                    type="button"
                    onClick={() => void handleCopyDomain(currentHost)}
                    className="arc-btn-secondary set-btn set-btn-sm"
                  >
                    {copiedDomain === currentHost ? (
                      <Check aria-hidden="true" />
                    ) : (
                      <Copy aria-hidden="true" />
                    )}
                    {copiedDomain === currentHost ? 'Copied' : 'Copy'}
                  </button>
                  {!authorizedDomains.includes(currentHost) && (
                    <button
                      type="button"
                      disabled={savingAccess}
                      onClick={() => void handleAddAuthorizedDomain(currentHost)}
                      className="arc-btn-primary set-btn set-btn-sm"
                    >
                      Save
                    </button>
                  )}
                </span>
              </div>
            </div>
          )}

          {(loadingFirebaseDomains || liveFirebaseDomains.length > 0) && (
            <div className="set-field set-field-after">
              <span className="set-field-label">
                Live in Firebase{' '}
                <span className="set-optional">
                  {loadingFirebaseDomains
                    ? 'checking…'
                    : `${liveFirebaseDomains.length} allowed`}
                </span>
              </span>
              {liveFirebaseDomains.length > 0 && (
                <p className="set-domain-run set-mono">{liveFirebaseDomains.join('  ·  ')}</p>
              )}
            </div>
          )}

          {authorizedDomains.length > 0 && (
            <ul className="set-list set-field-after" aria-label="Your saved domains">
              {authorizedDomains.map((domain) => (
                <li key={domain} className="set-item">
                  <span className="set-item-main">
                    <span className="set-item-text set-mono">{domain}</span>
                  </span>
                  <span className="set-item-acts">
                    <button
                      type="button"
                      onClick={() => void handleCopyDomain(domain)}
                      className="set-icon-btn"
                      title={`Copy ${domain}`}
                      aria-label={copiedDomain === domain ? `Copied ${domain}` : `Copy ${domain}`}
                    >
                      {copiedDomain === domain ? (
                        <Check aria-hidden="true" />
                      ) : (
                        <Copy aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={savingAccess}
                      onClick={() => void handleRemoveAuthorizedDomain(domain)}
                      className="set-icon-btn"
                      data-tone="danger"
                      title={`Remove ${domain}`}
                      aria-label={`Remove ${domain}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddAuthorizedDomain();
            }}
            className="set-inline-form"
          >
            <label htmlFor="set-new-domain" className="sr-only">
              Domain to save
            </label>
            <input
              id="set-new-domain"
              type="text"
              value={newDomainInput}
              onChange={(e) => {
                setNewDomainInput(e.target.value);
                if (accessError) setAccessError(null);
              }}
              placeholder="app.example.com"
              autoComplete="off"
              spellCheck={false}
              className="arc-input set-input set-mono"
            />
            <button
              type="submit"
              disabled={savingAccess || !newDomainInput.trim()}
              className="arc-btn-secondary set-btn"
            >
              <Plus aria-hidden="true" />
              Add domain
            </button>
          </form>
        </div>
      )}

      {show('feedback') && (
        <div className="set-sec">
          <p className="set-lede">
            Report a bug, ask for a feature or offer to help. Each report is posted as a public
            issue on GitHub (arcwel/ArcFeed) so it can be tracked and fixed. Agents can file
            reports here too when they hit an error they can repeat.
          </p>

          {onCreateIssueReport && (
            <form onSubmit={(e) => void handleSubmitIssueReport(e)}>
              <h3>New report</h3>
              <div className="set-field">
                <span id="issue-kind-h" className="set-field-label">
                  Category
                </span>
                <Seg
                  labelledBy="issue-kind-h"
                  value={issueKind}
                  options={FEEDBACK_KIND_OPTIONS}
                  onChange={setIssueKind}
                  wrap
                />
              </div>

              <div className="set-field">
                <label htmlFor="issue-title" className="set-field-label">
                  Title
                </label>
                <input
                  id="issue-title"
                  type="text"
                  required
                  maxLength={200}
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder={
                    issueKind === 'contribute'
                      ? 'What you’d like to help with'
                      : 'Swipe to snooze doesn’t stick'
                  }
                  className="arc-input set-input"
                />
              </div>

              <div className="set-field">
                <label htmlFor="issue-description" className="set-field-label">
                  Details
                </label>
                <textarea
                  id="issue-description"
                  required
                  rows={4}
                  maxLength={4000}
                  value={issueDescription}
                  onChange={(e) => setIssueDescription(e.target.value)}
                  placeholder="What happened and what you expected. Markdown works here"
                  className="arc-input set-input set-textarea"
                />
              </div>

              <div className="set-field">
                <span id="issue-severity-h" className="set-field-label">
                  How much does it get in the way?
                </span>
                <Seg
                  labelledBy="issue-severity-h"
                  value={issueSeverity}
                  options={SEVERITY_OPTIONS}
                  onChange={setIssueSeverity}
                />
              </div>

              <div className="set-pair">
                <div className="set-field">
                  <label htmlFor="issue-endpoint" className="set-field-label">
                    Endpoint or tool <span className="set-optional">optional</span>
                  </label>
                  <input
                    id="issue-endpoint"
                    type="text"
                    maxLength={160}
                    value={issueEndpoint}
                    onChange={(e) => setIssueEndpoint(e.target.value)}
                    placeholder="POST /api/v1/posts or read_feed"
                    spellCheck={false}
                    className="arc-input set-input set-mono"
                  />
                </div>
                <div className="set-field">
                  <label htmlFor="issue-repro" className="set-field-label">
                    Steps to reproduce <span className="set-optional">optional</span>
                  </label>
                  <textarea
                    id="issue-repro"
                    rows={2}
                    maxLength={2000}
                    value={issueRepro}
                    onChange={(e) => setIssueRepro(e.target.value)}
                    placeholder="1. Open a decision  2. Swipe left"
                    className="arc-input set-input set-textarea"
                  />
                </div>
              </div>

              <p className="set-note">
                Anyone can read the GitHub issue. Keys, tokens and personal details are removed
                first, your name is left off, and anything from #finance-private is refused.
              </p>
              {issueError && (
                <p className="set-error" role="alert">
                  {issueError}
                </p>
              )}
              <div className="set-actions set-actions-save">
                <button
                  type="submit"
                  disabled={issueSubmitting || !issueTitle.trim() || !issueDescription.trim()}
                  className="arc-btn-primary set-btn"
                >
                  {issueSubmitting ? 'Saving…' : 'Save report'}
                </button>
                {issueSaved && (
                  <span className="set-saved" role="status">
                    <Check aria-hidden="true" />
                    {issueGithub?.ok ? (
                      <>
                        Saved and posted as{' '}
                        <a href={issueGithub.url} target="_blank" rel="noreferrer" className="set-link">
                          issue #{issueGithub.number}
                        </a>
                      </>
                    ) : issueGithub ? (
                      `Saved here. Not posted to GitHub: ${issueGithub.message}`
                    ) : (
                      'Report saved'
                    )}
                  </span>
                )}
              </div>
            </form>
          )}

          <h3 id="issue-list-h">
            Reports{' '}
            {openIssueCount > 0 && (
              <span className="set-h-count">
                <span className="set-num">{openIssueCount}</span> open
              </span>
            )}
          </h3>
          {issueReports.length > 0 && (
            <Seg
              label="Show reports"
              value={issueFilter}
              options={[
                { value: 'all', label: `All ${issueReports.length}` },
                { value: 'open', label: `Open ${openIssueCount}` },
                { value: 'resolved', label: `Resolved ${resolvedIssueCount}` },
              ]}
              onChange={setIssueFilter}
            />
          )}

          {filteredIssueReports.length === 0 ? (
            <p className="set-note set-empty">
              {issueReports.length === 0
                ? 'No reports yet. Connected agents file one with report_feedback_or_issue when they hit an error they can repeat, or when you ask them to log an idea.'
                : `No ${issueFilter} reports.`}
            </p>
          ) : (
            <ul className="set-reports" aria-labelledby="issue-list-h">
              {filteredIssueReports.map((report) => {
                const isResolved = report.status === 'resolved';
                const categoryLabel =
                  report.category === 'api_error'
                    ? 'API or MCP error'
                    : report.category === 'feature'
                      ? 'Feature'
                      : report.category === 'contribute'
                        ? 'Contribution'
                        : report.category === 'general'
                          ? 'Feedback'
                          : 'Bug';
                return (
                  <li key={report.id} className="set-report" data-resolved={isResolved || undefined}>
                    <p className="set-report-meta">
                      <span className="set-status-inline" data-tone={isResolved ? 'ok' : 'idle'}>
                        <span className="set-dot" aria-hidden="true" />
                        {isResolved ? 'Resolved' : 'Open'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{categoryLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span data-sev={report.severity}>
                        {report.severity === 'high'
                          ? 'High'
                          : report.severity === 'medium'
                            ? 'Medium'
                            : 'Low'}{' '}
                        severity
                      </span>
                    </p>
                    <h4>{report.title}</h4>
                    {(report.endpoint_or_tool || typeof report.http_status === 'number') && (
                      <p className="set-report-tech set-mono">
                        {report.endpoint_or_tool}
                        {report.endpoint_or_tool && typeof report.http_status === 'number' && '  ·  '}
                        {typeof report.http_status === 'number' && `HTTP ${report.http_status}`}
                      </p>
                    )}
                    <p className="set-report-body">{report.description}</p>
                    {report.repro_steps && (
                      <div className="set-report-steps">
                        <span className="set-field-label">Steps to reproduce</span>
                        <p>{report.repro_steps}</p>
                      </div>
                    )}
                    {githubRetry?.id === report.id && (
                      <p className="set-note" role="status">
                        Not posted to GitHub: {githubRetry.message}
                      </p>
                    )}
                    <div className="set-report-foot">
                      <span className="set-report-by">
                        {report.reporter_type === 'agent'
                          ? `From ${report.reporter_name}`
                          : `Logged by ${report.reporter_name}`}
                        {' · '}
                        {new Date(report.created_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      <span className="set-item-acts">
                        {report.github_issue_url ? (
                          <a
                            href={report.github_issue_url}
                            target="_blank"
                            rel="noreferrer"
                            className="arc-btn-secondary set-btn set-btn-sm"
                          >
                            <ExternalLink aria-hidden="true" />
                            #{report.github_issue_number} on GitHub
                          </a>
                        ) : (
                          onSendIssueToGithub && (
                            <button
                              type="button"
                              disabled={githubBusyId === report.id}
                              onClick={async () => {
                                setGithubBusyId(report.id);
                                const result = await onSendIssueToGithub(report.id);
                                setGithubBusyId(null);
                                setGithubRetry(result.ok ? null : { id: report.id, message: result.message });
                              }}
                              className="arc-btn-secondary set-btn set-btn-sm"
                            >
                              {githubBusyId === report.id ? 'Posting…' : 'Post to GitHub'}
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyIssueMarkdown(report)}
                          className="arc-btn-secondary set-btn set-btn-sm"
                        >
                          {copiedIssueId === report.id ? (
                            <Check aria-hidden="true" />
                          ) : (
                            <Copy aria-hidden="true" />
                          )}
                          {copiedIssueId === report.id ? 'Copied' : 'Copy Markdown'}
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
                            className="arc-btn-secondary set-btn set-btn-sm"
                          >
                            {isResolved ? 'Reopen' : 'Resolve'}
                          </button>
                        )}
                        {onDeleteIssueReport && (
                          <button
                            type="button"
                            onClick={() => void onDeleteIssueReport(report.id)}
                            className="set-icon-btn"
                            data-tone="danger"
                            title="Delete report"
                            aria-label={`Delete report: ${report.title}`}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {show('demo') && (
        <div className="set-sec">
          <p className="set-lede">
            Fill your feed with sample briefs, images, carousels and decisions, with comment
            threads, to try layouts and triage actions.
          </p>
          <p className="set-note">They go into your account next to real posts.</p>
          <div className="set-actions">
            <button
              type="button"
              onClick={() => void handleSeedDemo()}
              disabled={seeding}
              className="arc-btn-secondary set-btn"
            >
              {seeding ? 'Loading…' : 'Load demo posts'}
            </button>
            {seedMessage && (
              <button type="button" onClick={onNavigateFeed} className="set-text-btn">
                Open the feed
              </button>
            )}
          </div>
          {seedMessage && (
            <p className="set-note" role="status">
              {seedMessage}
            </p>
          )}
        </div>
      )}

      {show('appearance') && (
        <div className="set-sec">
          <p className="set-lede">
            ArcFeed follows this switch, even when your device is set to show less motion.
          </p>
          <div className="set-list">
            <SwitchRow
              id="set-reduce-motion"
              label="Reduce motion"
              hint="Stops the slow colour field behind the app and all other ambient motion"
              checked={!motionEnabled}
              onChange={(reduce) => setMotionEnabled(!reduce)}
            />
          </div>
        </div>
      )}

      {show('install') && (
        <div className="set-sec">
          <p className="set-lede">
            On your home screen ArcFeed opens full screen, like any other app. In Safari on iPhone,
            tap Share, then Add to Home Screen.
          </p>
          <p className="set-note">
            No button below means the app is already installed, or this browser can’t install
            it from here.
          </p>
          <div className="set-actions set-install">
            <PWAInstallButton />
          </div>
        </div>
      )}
    </div>
  );
};
