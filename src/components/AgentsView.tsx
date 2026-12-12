import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileCode2,
  ImagePlus,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_CHANNELS,
  getAgentLiveStatus,
  isValidChannel,
  PLATFORM_META,
  PRIVATE_CHANNELS,
  type AgentAuthType,
  type AgentPlatform,
  type AgentRecord,
  type PostRecord,
} from '../../shared/types';
import { getRuntimeConfig } from '../firebase';
import { buildAgentSkillMarkdown } from '../lib/skillTemplate';
import { AgentAvatar, BotBrandMark, formatRelativeTime } from './AgentAvatar';
import { getPresetForAgent } from './AgentQuickConnect';

interface AgentsViewProps {
  agents: AgentRecord[];
  posts: PostRecord[];
  availableChannels?: string[];
  customAvatars: Record<string, string>;
  onRequestBotAvatarUpload: (agentId: string) => void;
  onResetBotAvatar: (agentId: string) => void;
  onCreateAgent: (input: {
    name: string;
    platform: AgentPlatform;
    auth_type: AgentAuthType;
    read_channels: string[];
    write_channels: string[];
  }) => Promise<{ agent: AgentRecord; rawApiKey: string }>;
  onUpdateAgentChannels: (
    agentId: string,
    readChannels: string[],
    writeChannels: string[],
  ) => Promise<void>;
  onRotateAgentKey: (agentId: string) => Promise<string>;
  onDeleteAgent: (agentId: string) => Promise<void>;
}

const PLATFORMS: AgentPlatform[] = ['claude', 'chatgpt', 'gemini', 'local_t3', 'muse'];

type TestMode = 'mcp_prefs' | 'mcp_tools' | 'rest_post' | 'rest_feed' | 'rest_memory';

interface SegOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

/** Segmented radio chips: role=radiogroup with roving focus and arrow-key selection. */
function Seg<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
  wrap = false,
}: {
  labelledBy: string;
  value: T;
  options: SegOption<T>[];
  onChange: (next: T) => void;
  wrap?: boolean;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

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

  return (
    <div
      className={`cmp-seg agv-seg${wrap ? ' agv-seg-wrap' : ''}`}
      role="radiogroup"
      aria-labelledby={labelledBy}
    >
      {options.map((opt, i) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A 44px-wide, 28px-tall switch inside a 44px hit area. */
const ScopeSwitch: React.FC<{
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}> = ({ checked, label, disabled, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onToggle}
    className="agv-switch"
  >
    <span className="agv-switch-track" aria-hidden="true">
      <span className="agv-switch-thumb" />
    </span>
  </button>
);

/** Channel | Read | Post grid of switches. */
const ScopeMatrix: React.FC<{
  channels: string[];
  read: string[];
  write: string[];
  onToggle: (channel: string, field: 'read' | 'write') => void;
  caption: string;
}> = ({ channels, read, write, onToggle, caption }) => (
  <div className="agv-matrix" role="group" aria-label={caption}>
    <div className="agv-matrix-head" aria-hidden="true">
      <span>Channel</span>
      <span>Read</span>
      <span>Post</span>
    </div>
    {channels.map((ch) => (
      <div key={ch} className="agv-matrix-row">
        <span className="agv-matrix-ch">
          {PRIVATE_CHANNELS.has(ch) && <Lock className="agv-lock-ic" aria-hidden="true" />}
          {ch}
        </span>
        <ScopeSwitch
          checked={read.includes(ch)}
          label={`Read ${ch}`}
          onToggle={() => onToggle(ch, 'read')}
        />
        <ScopeSwitch
          checked={write.includes(ch)}
          label={`Post in ${ch}`}
          onToggle={() => onToggle(ch, 'write')}
        />
      </div>
    ))}
  </div>
);

function modeLabel(agent: AgentRecord): string {
  if (agent.platform === 'local_t3') return 'Local';
  return agent.auth_type === 'oauth_mcp' ? 'MCP' : 'API key';
}

export const AgentsView: React.FC<AgentsViewProps> = ({
  agents,
  posts,
  availableChannels: managedChannels,
  customAvatars,
  onRequestBotAvatarUpload,
  onResetBotAvatar,
  onCreateAgent,
  onUpdateAgentChannels,
  onRotateAgentKey,
  onDeleteAgent,
}) => {
  const origin =
    getRuntimeConfig()?.publicBaseUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const mcpUrl = `${origin}/mcp`;
  const restUrl = `${origin}/api/v1`;
  const oauthDiscoveryUrl = `${origin}/.well-known/oauth-authorization-server`;
  const [launchingOAuth, setLaunchingOAuth] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  // Create form state
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<AgentPlatform>('claude');
  const [authType, setAuthType] = useState<AgentAuthType>('api_key');
  const [readChannels, setReadChannels] = useState<string[]>([
    '#priority-triage',
    '#work-projects',
  ]);
  const [writeChannels, setWriteChannels] = useState<string[]>(['#work-projects']);
  const [customChannel, setCustomChannel] = useState('');
  const [extraChannels, setExtraChannels] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Per-agent panels
  const [openAgentId, setOpenAgentId] = useState<string | null>(null);
  const [pendingAgentAction, setPendingAgentAction] = useState<{
    id: string;
    kind: 'rotate' | 'remove';
  } | null>(null);
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);

  // One-time revealed API key
  const [revealedKey, setRevealedKey] = useState<{ agentName: string; key: string } | null>(null);
  const revealRef = useRef<HTMLElement | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Live API/MCP tester state
  const [testerOpen, setTesterOpen] = useState(false);
  const [testApiKey, setTestApiKey] = useState('');
  const [testMode, setTestMode] = useState<TestMode>('mcp_prefs');
  const [testChannel, setTestChannel] = useState('#work-projects');
  const [testTitle, setTestTitle] = useState('Live Agent Verification Brief');
  const [testMemoryQuery, setTestMemoryQuery] = useState('approved');
  const [testResponse, setTestResponse] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (revealedKey) revealRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [revealedKey]);

  const copyText = async (text: string, token: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken((prev) => (prev === token ? null : prev)), 2000);
    } catch {
      // Clipboard can be blocked in insecure contexts; the text stays visible to copy by hand.
    }
  };

  const toggleInList = (list: string[], channel: string): string[] =>
    list.includes(channel) ? list.filter((c) => c !== channel) : [...list, channel];

  const handleAddCustomChannel = () => {
    const normalized = customChannel.trim().toLowerCase();
    const withHash = normalized.startsWith('#') ? normalized : `#${normalized}`;
    if (!isValidChannel(withHash)) {
      setFormError('A channel name starts with # and uses lowercase letters, numbers or hyphens.');
      return;
    }
    setFormError(null);
    if (!extraChannels.includes(withHash)) {
      setExtraChannels((prev) => [...prev, withHash]);
    }
    setCustomChannel('');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Give the agent a name.');
      return;
    }
    setFormError(null);
    setCreating(true);
    try {
      const { agent, rawApiKey } = await onCreateAgent({
        name: name.trim(),
        platform,
        auth_type: authType,
        read_channels: readChannels,
        write_channels: writeChannels,
      });
      setRevealedKey({ agentName: agent.name, key: rawApiKey });
      setTestApiKey(rawApiKey);
      setName('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create the agent.');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmAgentAction = async (agent: AgentRecord) => {
    if (!pendingAgentAction || pendingAgentAction.id !== agent.id) return;
    setBusyAgentId(agent.id);
    try {
      if (pendingAgentAction.kind === 'rotate') {
        const newKey = await onRotateAgentKey(agent.id);
        setRevealedKey({ agentName: agent.name, key: newKey });
        setTestApiKey(newKey);
      } else {
        await onDeleteAgent(agent.id);
        if (openAgentId === agent.id) setOpenAgentId(null);
      }
      setPendingAgentAction(null);
    } finally {
      setBusyAgentId(null);
    }
  };

  const handlePreviewOAuthConsent = async () => {
    setLaunchingOAuth(true);
    setOauthError(null);
    try {
      const regResp = await fetch('/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Claude Custom Connector',
          redirect_uris: [`${origin}/`],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      });
      const regData = await regResp.json();
      if (!regResp.ok || !regData.client_id) {
        throw new Error(regData.error_description || 'Could not register the test client.');
      }

      const verifierBytes = new Uint8Array(32);
      crypto.getRandomValues(verifierBytes);
      const verifier = Array.from(verifierBytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

      const params = new URLSearchParams({
        client_id: regData.client_id,
        redirect_uri: `${origin}/`,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: 'arcfeed_preview',
        scope: 'mcp:read mcp:write',
      });
      window.location.assign(`/oauth/authorize?${params.toString()}`);
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'Could not start the sign-in test.');
      setLaunchingOAuth(false);
    }
  };

  const runLiveTest = async () => {
    if (!testApiKey.trim()) {
      setTestResponse('Paste an agent key first.');
      setTestStatus(401);
      return;
    }
    setTesting(true);
    setTestResponse(null);
    setTestStatus(null);
    try {
      let resp: Response;
      if (testMode === 'mcp_prefs') {
        resp = await fetch('/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${testApiKey.trim()}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'get_feed_preferences', arguments: {} },
          }),
        });
      } else if (testMode === 'mcp_tools') {
        resp = await fetch('/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${testApiKey.trim()}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/list',
            params: {},
          }),
        });
      } else if (testMode === 'rest_feed') {
        resp = await fetch(`/api/v1/feed?channel=${encodeURIComponent(testChannel)}&limit=10`, {
          headers: { Authorization: `Bearer ${testApiKey.trim()}` },
        });
      } else if (testMode === 'rest_memory') {
        resp = await fetch(
          `/api/v1/memory/search?q=${encodeURIComponent(testMemoryQuery.trim() || 'approved')}`,
          {
            headers: { Authorization: `Bearer ${testApiKey.trim()}` },
          },
        );
      } else {
        resp = await fetch('/api/v1/posts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${testApiKey.trim()}`,
          },
          body: JSON.stringify({
            channel: testChannel,
            post_type: 'brief',
            priority: 'normal',
            title: testTitle.trim() || 'Live Agent Brief',
            body_md:
              'Published via live REST API verification. Spec reference: https://modelcontextprotocol.io/specification',
            source_app: 'Live API Test',
          }),
        });
      }
      setTestStatus(resp.status);
      const data = await resp.json();
      setTestResponse(JSON.stringify(data, null, 2));
    } catch (err) {
      setTestResponse(err instanceof Error ? err.message : 'The request failed.');
    } finally {
      setTesting(false);
    }
  };

  const baseChannels =
    managedChannels && managedChannels.length > 0 ? managedChannels : [...DEFAULT_CHANNELS];
  const allChannels = Array.from(
    new Set([
      ...baseChannels,
      ...extraChannels,
      ...agents.flatMap((a) => [...a.read_channels, ...a.write_channels]),
    ]),
  );

  const copyButton = (text: string, token: string, label: string) => (
    <button
      type="button"
      onClick={() => void copyText(text, token)}
      className="cmp-btn agv-btn"
      aria-label={copiedToken === token ? `${label} copied` : `Copy ${label}`}
    >
      {copiedToken === token ? (
        <Check className="agv-ic agv-ok" aria-hidden="true" />
      ) : (
        <Copy className="agv-ic" aria-hidden="true" />
      )}
      {copiedToken === token ? 'Copied' : 'Copy'}
    </button>
  );

  return (
    <div className="agv" data-agents-view>
      <p className="agv-lede">
        Each agent posts with its brand logo. Upload an image to replace it; reset brings the logo
        back.
      </p>

      {/* One-time key reveal after create or rotate */}
      {revealedKey && (
        <section
          ref={revealRef}
          className="agv-reveal"
          aria-labelledby="agv-reveal-h"
          aria-live="polite"
        >
          <div className="agv-reveal-head">
            <KeyRound className="agv-ic agv-ok" aria-hidden="true" />
            <h3 id="agv-reveal-h" className="agv-reveal-title">
              New key for {revealedKey.agentName}
            </h3>
          </div>
          <p className="agv-note">
            Copy it now. ArcFeed keeps only a hash of the key, so it can't show it again.
          </p>
          <code className="agv-key">{revealedKey.key}</code>
          <div className="agv-acts">
            <button
              type="button"
              onClick={() => void copyText(revealedKey.key, 'revealed-key')}
              className="cmp-btn cmp-btn-go agv-btn"
            >
              {copiedToken === 'revealed-key' ? (
                <Check className="agv-ic" aria-hidden="true" />
              ) : (
                <Copy className="agv-ic" aria-hidden="true" />
              )}
              {copiedToken === 'revealed-key' ? 'Copied' : 'Copy key'}
            </button>
            <button
              type="button"
              onClick={() => setRevealedKey(null)}
              className="cmp-btn cmp-btn-ghost agv-btn"
            >
              Done
            </button>
          </div>
        </section>
      )}

      {/* Roster */}
      <h3 className="agv-h">
        Your agents <span className="agv-count">{agents.length}</span>
      </h3>

      {agents.length === 0 ? (
        <p className="agv-empty">
          No agents yet. Connect one below to get its key and skill file.
        </p>
      ) : (
        <ul className="agv-roster">
          {agents.map((agent) => {
            const preset = getPresetForAgent(agent);
            const liveStatus = getAgentLiveStatus(agent.last_active_at);
            const postCount = posts.filter((p) => p.agent_id === agent.id).length;
            const hasCustomPhoto = Boolean(customAvatars[agent.id]);
            const scoped = Array.from(new Set([...agent.read_channels, ...agent.write_channels]));
            const lockedTo =
              scoped.length > 0 && scoped.every((c) => PRIVATE_CHANNELS.has(c)) ? scoped : null;
            const isOpen = openAgentId === agent.id;
            const pending = pendingAgentAction?.id === agent.id ? pendingAgentAction.kind : null;
            const busy = busyAgentId === agent.id;
            const panelId = `agv-panel-${agent.id}`;

            return (
              <li key={agent.id} className="agv-agent">
                <AgentAvatar
                  name={agent.name}
                  platform={agent.platform}
                  lastActiveAt={agent.last_active_at}
                  customAvatarUrl={customAvatars[agent.id]}
                  size="md"
                />
                <div className="agv-agent-body">
                  <div className="agv-an">
                    <b>{agent.name}</b>
                    <span className="agv-tag">{modeLabel(agent)}</span>
                    {lockedTo && (
                      <span className="agv-tag agv-tag-lock">
                        <Lock className="agv-ic-xs" aria-hidden="true" />
                        {lockedTo.join(', ')} only
                      </span>
                    )}
                  </div>
                  <p className="agv-role">{preset.roleSummary}</p>
                  <p className="agv-models">
                    {preset.subtitle}
                    <span aria-hidden="true"> · </span>
                    <span className={liveStatus === 'active' ? 'agv-live' : undefined}>
                      {liveStatus === 'active' ? 'Active' : 'Idle'}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="agv-num">{formatRelativeTime(agent.last_active_at)}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="agv-num">
                      {postCount} {postCount === 1 ? 'post' : 'posts'}
                    </span>
                  </p>

                  <div className="agv-acts">
                    <button
                      type="button"
                      onClick={() => onRequestBotAvatarUpload(agent.id)}
                      className="cmp-btn agv-btn"
                    >
                      <ImagePlus className="agv-ic" aria-hidden="true" />
                      {hasCustomPhoto ? 'Change image' : 'Upload image'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onResetBotAvatar(agent.id)}
                      disabled={!hasCustomPhoto}
                      className="cmp-btn cmp-btn-ghost agv-btn"
                    >
                      <RotateCcw className="agv-ic" aria-hidden="true" />
                      Reset to logo
                    </button>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => {
                        setOpenAgentId((prev) => (prev === agent.id ? null : agent.id));
                        setPendingAgentAction(null);
                      }}
                      className="cmp-btn cmp-btn-ghost agv-btn"
                    >
                      Access and key
                      <ChevronDown
                        className={`agv-ic agv-chev${isOpen ? ' agv-chev-open' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {isOpen && (
                    <div id={panelId} className="agv-panel">
                      <p className="agv-note">
                        What {agent.name} can read and post. The server enforces this.
                      </p>
                      <ScopeMatrix
                        caption={`Channel access for ${agent.name}`}
                        channels={allChannels}
                        read={agent.read_channels}
                        write={agent.write_channels}
                        onToggle={(ch, field) =>
                          void onUpdateAgentChannels(
                            agent.id,
                            field === 'read'
                              ? toggleInList(agent.read_channels, ch)
                              : agent.read_channels,
                            field === 'write'
                              ? toggleInList(agent.write_channels, ch)
                              : agent.write_channels,
                          )
                        }
                      />

                      <div className="agv-acts">
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              buildAgentSkillMarkdown(agent, origin),
                              `skill-${agent.id}`,
                            )
                          }
                          className="cmp-btn agv-btn"
                        >
                          {copiedToken === `skill-${agent.id}` ? (
                            <Check className="agv-ic agv-ok" aria-hidden="true" />
                          ) : (
                            <FileCode2 className="agv-ic" aria-hidden="true" />
                          )}
                          {copiedToken === `skill-${agent.id}`
                            ? 'Skill file copied'
                            : 'Copy skill file'}
                        </button>
                        <button
                          type="button"
                          aria-pressed={pending === 'rotate'}
                          onClick={() =>
                            setPendingAgentAction(
                              pending === 'rotate' ? null : { id: agent.id, kind: 'rotate' },
                            )
                          }
                          className="cmp-btn agv-btn"
                        >
                          <RefreshCw className="agv-ic" aria-hidden="true" />
                          New key
                        </button>
                        <button
                          type="button"
                          aria-pressed={pending === 'remove'}
                          onClick={() =>
                            setPendingAgentAction(
                              pending === 'remove' ? null : { id: agent.id, kind: 'remove' },
                            )
                          }
                          className="cmp-btn cmp-btn-ghost agv-btn agv-btn-danger"
                        >
                          <Trash2 className="agv-ic" aria-hidden="true" />
                          Remove
                        </button>
                      </div>

                      {pending && (
                        <div className="agv-confirm" role="alert">
                          <p>
                            {pending === 'rotate'
                              ? `Make a new key for ${agent.name}? The current key stops working right away.`
                              : `Remove ${agent.name}? Its key and sign-ins stop working. Its posts stay in the feed.`}
                          </p>
                          <div className="agv-acts">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setPendingAgentAction(null)}
                              className="cmp-btn cmp-btn-ghost agv-btn"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleConfirmAgentAction(agent)}
                              className={`cmp-btn agv-btn${pending === 'remove' ? ' agv-btn-danger-solid' : ''}`}
                            >
                              {busy
                                ? 'Working...'
                                : pending === 'rotate'
                                  ? 'Make new key'
                                  : `Remove ${agent.name}`}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Connect an agent */}
      <section className="agv-connect" aria-labelledby="agv-connect-h">
        <h3 id="agv-connect-h" className="agv-h">
          Connect an agent
        </h3>
        <p className="agv-note">
          Point an assistant at one of these addresses. Each agent only sees the channels you
          allow.
        </p>

        <div className="agv-list">
          <div className="agv-url">
            <div className="agv-url-text">
              <span className="agv-label">MCP address</span>
              <code className="agv-mono">{mcpUrl}</code>
            </div>
            {copyButton(mcpUrl, 'mcp-url', 'MCP address')}
          </div>
          <div className="agv-url">
            <div className="agv-url-text">
              <span className="agv-label">REST address</span>
              <code className="agv-mono">{restUrl}</code>
            </div>
            {copyButton(restUrl, 'rest-url', 'REST address')}
          </div>
        </div>

        <div className="agv-block">
          <b className="agv-block-title">Claude connector</b>
          <p className="agv-body">
            In Claude, add <code className="agv-mono-inline">{mcpUrl}</code> as a custom connector.
            Claude finds the sign-in page by itself, then asks you which channels it may use.
          </p>
          <p className="agv-note">
            Sign-in discovery: <code className="agv-mono-inline">{oauthDiscoveryUrl}</code>
          </p>
          <div className="agv-acts">
            <button
              type="button"
              onClick={() => void handlePreviewOAuthConsent()}
              disabled={launchingOAuth}
              className="cmp-btn agv-btn"
            >
              <ExternalLink className="agv-ic" aria-hidden="true" />
              {launchingOAuth ? 'Opening...' : 'Test sign-in'}
            </button>
          </div>
          {oauthError && <p className="agv-error">{oauthError}</p>}
        </div>

        <div className="agv-acts">
          <button
            type="button"
            aria-expanded={formOpen}
            aria-controls="agv-new-form"
            onClick={() => setFormOpen((v) => !v)}
            className="cmp-btn agv-btn"
          >
            <Plus className="agv-ic" aria-hidden="true" />
            New agent
            <ChevronDown
              className={`agv-ic agv-chev${formOpen ? ' agv-chev-open' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            aria-expanded={testerOpen}
            aria-controls="agv-tester"
            onClick={() => setTesterOpen((v) => !v)}
            className="cmp-btn cmp-btn-ghost agv-btn"
          >
            Test the API
            <ChevronDown
              className={`agv-ic agv-chev${testerOpen ? ' agv-chev-open' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {formOpen && (
          <form id="agv-new-form" onSubmit={handleCreate} className="agv-form">
            <label className="agv-field" htmlFor="agent-name">
              <span className="agv-label">Name</span>
              <input
                id="agent-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="For example, Claude Reviewer"
                maxLength={80}
                className="arc-input agv-input"
              />
            </label>

            <div className="agv-field">
              <span id="agv-auth-l" className="agv-label">
                How it signs in
              </span>
              <Seg<AgentAuthType>
                labelledBy="agv-auth-l"
                value={authType}
                onChange={setAuthType}
                options={[
                  { value: 'api_key', label: 'API key' },
                  { value: 'oauth_mcp', label: 'OAuth MCP' },
                ]}
              />
            </div>

            <div className="agv-field">
              <span id="agv-platform-l" className="agv-label">
                Platform (sets its logo)
              </span>
              <Seg<AgentPlatform>
                labelledBy="agv-platform-l"
                value={platform}
                onChange={setPlatform}
                wrap
                options={PLATFORMS.map((p) => ({
                  value: p,
                  label: PLATFORM_META[p].shortLabel,
                  icon: <BotBrandMark platform={p} className="agv-ic" />,
                }))}
              />
            </div>

            <div className="agv-field">
              <span className="agv-label">Channel access</span>
              <ScopeMatrix
                caption="Channel access for the new agent"
                channels={allChannels}
                read={readChannels}
                write={writeChannels}
                onToggle={(ch, field) =>
                  field === 'read'
                    ? setReadChannels((prev) => toggleInList(prev, ch))
                    : setWriteChannels((prev) => toggleInList(prev, ch))
                }
              />
              <div className="agv-inline">
                <input
                  type="text"
                  value={customChannel}
                  onChange={(e) => setCustomChannel(e.target.value)}
                  placeholder="#another-channel"
                  aria-label="Add a channel"
                  className="arc-input agv-input agv-mono-input"
                />
                <button
                  type="button"
                  onClick={handleAddCustomChannel}
                  className="cmp-btn agv-btn"
                >
                  <Plus className="agv-ic" aria-hidden="true" />
                  Add
                </button>
              </div>
            </div>

            {formError && <p className="agv-error">{formError}</p>}

            <button type="submit" disabled={creating} className="cmp-btn cmp-btn-go agv-btn agv-btn-wide">
              <KeyRound className="agv-ic" aria-hidden="true" />
              {creating ? 'Creating...' : 'Create agent and key'}
            </button>
          </form>
        )}

        {testerOpen && (
          <div id="agv-tester" className="agv-form">
            <p className="agv-note">
              Send one real request with an agent key to check what it can see.
            </p>
            <label className="agv-field">
              <span className="agv-label">Agent key</span>
              <input
                type="password"
                value={testApiKey}
                onChange={(e) => setTestApiKey(e.target.value)}
                placeholder="Paste a key"
                autoComplete="off"
                className="arc-input agv-input agv-mono-input"
              />
            </label>
            <div className="agv-field">
              <span id="agv-test-l" className="agv-label">
                Request
              </span>
              <Seg<TestMode>
                labelledBy="agv-test-l"
                value={testMode}
                onChange={setTestMode}
                wrap
                options={[
                  { value: 'mcp_prefs', label: 'MCP preferences' },
                  { value: 'mcp_tools', label: 'MCP tool list' },
                  { value: 'rest_feed', label: 'Read feed' },
                  { value: 'rest_post', label: 'Create post' },
                  { value: 'rest_memory', label: 'Search memory' },
                ]}
              />
            </div>

            {(testMode === 'rest_feed' || testMode === 'rest_post') && (
              <label className="agv-field">
                <span className="agv-label">Channel</span>
                <select
                  value={testChannel}
                  onChange={(e) => setTestChannel(e.target.value)}
                  className="arc-input agv-input"
                >
                  {allChannels.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {testMode === 'rest_post' && (
              <label className="agv-field">
                <span className="agv-label">Headline</span>
                <input
                  type="text"
                  value={testTitle}
                  onChange={(e) => setTestTitle(e.target.value)}
                  className="arc-input agv-input"
                />
              </label>
            )}
            {testMode === 'rest_memory' && (
              <label className="agv-field">
                <span className="agv-label">Search for</span>
                <input
                  type="text"
                  value={testMemoryQuery}
                  onChange={(e) => setTestMemoryQuery(e.target.value)}
                  placeholder="Saved posts, saved slides and answered decisions"
                  className="arc-input agv-input"
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => void runLiveTest()}
              disabled={testing}
              className="cmp-btn cmp-btn-go agv-btn cmp-btn-start"
            >
              {testing ? 'Sending...' : 'Send request'}
            </button>

            {testResponse && (
              <div className="agv-field">
                <span className="agv-label">
                  Status{' '}
                  <span
                    className={`agv-num ${testStatus && testStatus < 300 ? 'agv-ok' : 'agv-bad'}`}
                  >
                    {testStatus}
                  </span>
                </span>
                <pre className="agv-pre">{testResponse}</pre>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
