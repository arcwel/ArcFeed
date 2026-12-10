import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_CHANNELS,
  getAgentLiveStatus,
  isValidChannel,
  PLATFORM_META,
  type AgentAuthType,
  type AgentPlatform,
  type AgentRecord,
  type PostRecord,
} from '../../shared/types';
import { getRuntimeConfig } from '../firebase';
import { buildAgentSkillMarkdown } from '../lib/skillTemplate';
import { useUiLayout } from '../lib/uiTheme';
import { AgentAvatar, BotBrandMark, formatRelativeTime } from './AgentAvatar';
import { CameraUploadIcon } from './ArcIcons';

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
  const { isBento } = useUiLayout();
  const origin =
    getRuntimeConfig()?.publicBaseUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const mcpUrl = `${origin}/mcp`;
  const restUrl = `${origin}/api/v1`;
  const oauthDiscoveryUrl = `${origin}/.well-known/oauth-authorization-server`;
  const [launchingOAuth, setLaunchingOAuth] = useState(false);

  // Create form state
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

  // One-time revealed API key banner
  const [revealedKey, setRevealedKey] = useState<{ agentName: string; key: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Live API/MCP Tester state
  const [testerOpen, setTesterOpen] = useState(false);
  const [testApiKey, setTestApiKey] = useState('');
  const [testMode, setTestMode] = useState<
    'mcp_prefs' | 'mcp_tools' | 'rest_post' | 'rest_feed' | 'rest_memory'
  >('mcp_prefs');
  const [testChannel, setTestChannel] = useState('#work-projects');
  const [testTitle, setTestTitle] = useState('Live Agent Verification Brief');
  const [testMemoryQuery, setTestMemoryQuery] = useState('approved');
  const [testResponse, setTestResponse] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);

  const copyText = async (text: string, token: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken((prev) => (prev === token ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const toggleInList = (list: string[], channel: string): string[] =>
    list.includes(channel) ? list.filter((c) => c !== channel) : [...list, channel];

  const handleAddCustomChannel = () => {
    const normalized = customChannel.trim().toLowerCase();
    const withHash = normalized.startsWith('#') ? normalized : `#${normalized}`;
    if (!isValidChannel(withHash)) {
      setFormError('Channel must start with # and contain lowercase letters, numbers, or hyphens.');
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
      setFormError('Enter an agent name.');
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
      setFormError(err instanceof Error ? err.message : 'Failed to create agent.');
    } finally {
      setCreating(false);
    }
  };

  const handleRotate = async (agent: AgentRecord) => {
    const newKey = await onRotateAgentKey(agent.id);
    setRevealedKey({ agentName: agent.name, key: newKey });
    setTestApiKey(newKey);
  };

  const handlePreviewOAuthConsent = async () => {
    setLaunchingOAuth(true);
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
        throw new Error(regData.error_description || 'DCR registration failed.');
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
      setFormError(err instanceof Error ? err.message : 'Unable to start OAuth flow.');
      setLaunchingOAuth(false);
    }
  };

  const runLiveTest = async () => {
    if (!testApiKey.trim()) {
      setTestResponse('Paste a scoped Bearer API key above first.');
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
      setTestResponse(err instanceof Error ? err.message : 'Request failed');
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

  return (
    <div className="space-y-5">
      {/* Live Endpoints Reference */}
      {isBento ? (
        <section className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="arc-card flex flex-col justify-between p-4">
              <div>
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  Streamable HTTP MCP
                </div>
                <div className="mt-1 truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {mcpUrl}
                </div>
                <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                  OAuth 2.0 DCR + PKCE &amp; scoped Bearer keys
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(mcpUrl, 'mcp-url')}
                className="arc-btn-secondary mt-3 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap"
              >
                {copiedToken === 'mcp-url' ? (
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedToken === 'mcp-url' ? 'Copied MCP URL' : 'Copy MCP URL'}
              </button>
            </div>

            <div className="arc-card flex flex-col justify-between p-4">
              <div>
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  REST API Base URL
                </div>
                <div className="mt-1 truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {restUrl}
                </div>
                <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                  Shared channel-ACL privacy firewall &amp; loop guard
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(restUrl, 'rest-url')}
                className="arc-btn-secondary mt-3 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap"
              >
                {copiedToken === 'rest-url' ? (
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedToken === 'rest-url' ? 'Copied REST URL' : 'Copy REST URL'}
              </button>
            </div>
          </div>

          <div className="arc-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Claude / Claude Duet Custom Connector (One-Click OAuth)
                </span>
              </div>
              <button
                type="button"
                onClick={handlePreviewOAuthConsent}
                disabled={launchingOAuth}
                className="arc-btn-secondary inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[var(--accent)]" />
                {launchingOAuth ? 'Registering...' : 'Test OAuth Consent'}
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              Paste <code className="text-[var(--text-primary)]">{mcpUrl}</code> as a Custom
              Connector in Claude. Claude auto-discovers{' '}
              <code className="text-[var(--text-secondary)]">{oauthDiscoveryUrl}</code>, registers
              via DCR, and opens your ArcFeed channel consent screen with PKCE S256.
            </p>
          </div>
        </section>
      ) : (
        <section className="arc-card overflow-hidden">
          <div className="slate-card-header flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                Live Server Endpoints
              </h2>
              <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                Shared channel-ACL privacy firewall and 3-turn agent loop protection.
              </p>
            </div>
            <button
              type="button"
              onClick={handlePreviewOAuthConsent}
              disabled={launchingOAuth}
              className="arc-btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--accent)]" />
              {launchingOAuth ? 'Registering...' : 'Test OAuth'}
            </button>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  Streamable HTTP MCP
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-[var(--text-primary)]">
                  {mcpUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText(mcpUrl, 'mcp-url')}
                className="arc-btn-secondary inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap"
              >
                {copiedToken === 'mcp-url' ? (
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedToken === 'mcp-url' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  REST API Base URL
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-[var(--text-primary)]">
                  {restUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText(restUrl, 'rest-url')}
                className="arc-btn-secondary inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap"
              >
                {copiedToken === 'rest-url' ? (
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedToken === 'rest-url' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="slate-card-footer px-4 py-2.5 text-[11px] text-[var(--text-secondary)] sm:px-5">
              <ShieldCheck className="mr-1.5 inline h-3.5 w-3.5 text-[var(--accent)]" />
              OAuth Discovery:{' '}
              <code className="text-[var(--text-primary)]">{oauthDiscoveryUrl}</code>
            </div>
          </div>
        </section>
      )}

      {/* One-time API Key Reveal */}
      {revealedKey && (
        <section className="arc-card border-[#22C55E]/50 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 shrink-0 text-[#22C55E]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Scoped API Key for {revealedKey.agentName}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setRevealedKey(null)}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Copy this key now. Only its SHA-256 hash is stored in Firestore—this plaintext secret
            cannot be shown again.
          </p>
          <div className="arc-inset mt-3 flex items-center gap-2 p-2.5">
            <code className="flex-1 overflow-x-auto font-mono text-xs text-[#22C55E] no-scrollbar">
              {revealedKey.key}
            </code>
            <button
              type="button"
              onClick={() => copyText(revealedKey.key, 'revealed-key')}
              className="arc-btn-primary inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap"
            >
              {copiedToken === 'revealed-key' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedToken === 'revealed-key' ? 'Copied' : 'Copy Key'}
            </button>
          </div>
        </section>
      )}

      {/* Connect New Agent Form */}
      <section className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}>
        {isBento ? (
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Connect New Agent</h2>
        ) : (
          <div className="slate-card-header px-4 py-3 sm:px-5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              Register New Agent
            </h2>
          </div>
        )}

        <form onSubmit={handleCreate} className={`space-y-4 ${isBento ? 'mt-3.5' : 'p-4 sm:p-5'}`}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                className="block text-xs font-medium text-[var(--text-secondary)]"
                htmlFor="agent-name"
              >
                Agent Name
              </label>
              <input
                id="agent-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Claude Reviewer"
                maxLength={80}
                className="arc-input mt-1.5 min-h-[42px] w-full px-3 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Auth Mode
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1">
                {(
                  [
                    { id: 'api_key', label: 'API Key' },
                    { id: 'oauth_mcp', label: 'OAuth MCP' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAuthType(opt.id)}
                    className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      authType === opt.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[var(--text-secondary)]">
              Platform (Auto-assigns brand logo)
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                    platform === p
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <BotBrandMark platform={p} className="h-4.5 w-4.5 shrink-0" />
                  <span className="truncate">{PLATFORM_META[p].shortLabel}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Read & Write Channel ACL Toggles */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Channel Scope Matrix
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">Enforced server-side</span>
            </div>

            <div className="arc-inset overflow-hidden">
              <div className="grid grid-cols-[1fr_72px_72px] border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] font-medium text-[var(--text-secondary)]">
                <span>Channel</span>
                <span className="text-center">Read</span>
                <span className="text-center">Write</span>
              </div>
              {allChannels.map((ch) => {
                const canRead = readChannels.includes(ch);
                const canWrite = writeChannels.includes(ch);
                return (
                  <div
                    key={ch}
                    className="grid grid-cols-[1fr_72px_72px] items-center border-b border-[var(--border-subtle)] last:border-b-0 px-3 py-2"
                  >
                    <span className="truncate font-mono text-xs text-[var(--text-primary)]">
                      {ch}
                    </span>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setReadChannels((prev) => toggleInList(prev, ch))}
                        className={`h-7 w-12 rounded-lg border text-[11px] font-semibold transition-colors ${
                          canRead
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {canRead ? 'On' : 'Off'}
                      </button>
                    </div>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setWriteChannels((prev) => toggleInList(prev, ch))}
                        className={`h-7 w-12 rounded-lg border text-[11px] font-semibold transition-colors ${
                          canWrite
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {canWrite ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Optional custom channel input */}
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={customChannel}
                onChange={(e) => setCustomChannel(e.target.value)}
                placeholder="Add custom #channel"
                className="arc-input min-h-[38px] flex-1 px-3 font-mono text-xs"
              />
              <button
                type="button"
                onClick={handleAddCustomChannel}
                className="arc-btn-secondary inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3 text-xs font-medium whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </div>

          {formError && <p className="text-xs text-[#FCA5A5]">{formError}</p>}

          <button
            type="submit"
            disabled={creating}
            className="arc-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {creating ? 'Generating Scoped Key...' : 'Create Agent & Generate API Key'}
          </button>
        </form>
      </section>

      {/* Connected Agents List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Connected Agents ({agents.length})
          </h2>
          <button
            type="button"
            onClick={() => setTesterOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
          >
            <Terminal className="h-3.5 w-3.5" />
            {testerOpen ? 'Hide Live API Tester' : 'Test Live API / MCP'}
          </button>
        </div>

        {/* Live API / MCP Tester Drawer */}
        {testerOpen && (
          <div className="arc-card space-y-3 p-4">
            <h3 className="text-xs font-bold text-[var(--text-primary)]">
              Live Endpoint &amp; Privacy Firewall Tester
            </h3>
            <input
              type="password"
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
              placeholder="Paste scoped arc_live_... API key"
              className="arc-input min-h-[40px] w-full px-3 font-mono text-xs"
            />
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {(
                [
                  { id: 'mcp_prefs', label: 'MCP Preferences' },
                  { id: 'mcp_tools', label: 'MCP tools/list' },
                  { id: 'rest_feed', label: 'REST Read Feed' },
                  { id: 'rest_post', label: 'REST Create Post' },
                  { id: 'rest_memory', label: 'Memory Search' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTestMode(m.id)}
                  className={`min-h-[36px] rounded-xl border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    testMode === m.id
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {(testMode === 'rest_feed' || testMode === 'rest_post') && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  value={testChannel}
                  onChange={(e) => setTestChannel(e.target.value)}
                  className="arc-input min-h-[38px] px-2.5 font-mono text-xs"
                >
                  {allChannels.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
                {testMode === 'rest_post' && (
                  <input
                    type="text"
                    value={testTitle}
                    onChange={(e) => setTestTitle(e.target.value)}
                    placeholder="Post headline"
                    className="arc-input min-h-[38px] px-3 text-xs"
                  />
                )}
              </div>
            )}

            {testMode === 'rest_memory' && (
              <input
                type="text"
                value={testMemoryQuery}
                onChange={(e) => setTestMemoryQuery(e.target.value)}
                placeholder="Search saved posts, saved carousel cards, and resolved decisions..."
                className="arc-input min-h-[38px] w-full px-3 text-xs"
              />
            )}

            <button
              type="button"
              onClick={runLiveTest}
              disabled={testing}
              className="arc-btn-primary inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
            >
              {testing ? 'Sending...' : 'Execute Live Request'}
            </button>

            {testResponse && (
              <div>
                <div className="mb-1 font-mono text-[11px] text-[var(--text-secondary)]">
                  HTTP Status:{' '}
                  <span
                    className={
                      testStatus && testStatus < 300 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }
                  >
                    {testStatus}
                  </span>
                </div>
                <pre className="arc-inset max-h-56 overflow-auto p-3 font-mono text-[11px] text-[#CBD5E1]">
                  {testResponse}
                </pre>
              </div>
            )}
          </div>
        )}

        {agents.length === 0 ? (
          <div className="arc-card p-6 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No agents connected yet.
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Create an agent above to generate a scoped Bearer API key and SKILL.md manifest.
            </p>
          </div>
        ) : (
          agents.map((agent) => {
            const liveStatus = getAgentLiveStatus(agent.last_active_at);
            const postCount = posts.filter((p) => p.agent_id === agent.id).length;
            const hasCustomPhoto = Boolean(customAvatars[agent.id]);

            return (
              <div
                key={agent.id}
                className={`arc-card overflow-hidden ${isBento ? 'space-y-3.5 p-4 sm:p-5' : ''}`}
              >
                <div
                  className={`flex flex-wrap items-start justify-between gap-3 ${
                    isBento ? '' : 'slate-card-header px-4 py-3 sm:px-5'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <AgentAvatar
                      name={agent.name}
                      platform={agent.platform}
                      lastActiveAt={agent.last_active_at}
                      customAvatarUrl={customAvatars[agent.id]}
                      size="lg"
                      onUploadClick={() => onRequestBotAvatarUpload(agent.id)}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[var(--text-primary)]">
                        {agent.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--text-secondary)]">
                        <span>{PLATFORM_META[agent.platform]?.label}</span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">
                          ·
                        </span>
                        <span>{agent.auth_type === 'oauth_mcp' ? 'OAuth 2.0 MCP' : 'API Key'}</span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={
                            liveStatus === 'active'
                              ? 'font-medium text-[#22C55E]'
                              : 'text-[var(--text-muted)]'
                          }
                        >
                          {liveStatus === 'active' ? 'Active' : 'Idle'}
                        </span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatRelativeTime(agent.last_active_at)}
                        </span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">{postCount} posts</span>
                      </div>
                    </div>
                  </div>

                  {/* Bot Avatar Upload & Reset Controls */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRequestBotAvatarUpload(agent.id)}
                      className={`arc-btn-secondary inline-flex min-h-[34px] items-center gap-1.5 px-2.5 text-[11.5px] font-medium whitespace-nowrap ${
                        isBento ? 'rounded-xl' : 'rounded-md'
                      }`}
                    >
                      <CameraUploadIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {hasCustomPhoto ? 'Change Photo' : 'Upload Photo'}
                    </button>
                    {hasCustomPhoto && (
                      <button
                        type="button"
                        onClick={() => onResetBotAvatar(agent.id)}
                        title="Restore default platform logo"
                        className={`inline-flex min-h-[34px] items-center gap-1 border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap ${
                          isBento ? 'rounded-xl' : 'rounded-md'
                        }`}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline editable Read / Write channel scope toggles */}
                <div className={isBento ? '' : 'px-4 py-3.5 sm:px-5'}>
                  <div className="arc-inset space-y-2 p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="w-12 text-[11px] font-medium text-[var(--text-secondary)]">
                        Read
                      </span>
                      {allChannels.map((ch) => {
                        const active = agent.read_channels.includes(ch);
                        return (
                          <button
                            key={`r-${agent.id}-${ch}`}
                            type="button"
                            onClick={() =>
                              onUpdateAgentChannels(
                                agent.id,
                                toggleInList(agent.read_channels, ch),
                                agent.write_channels,
                              )
                            }
                            className={`border px-2.5 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                              isBento ? 'rounded-full' : 'rounded-md'
                            } ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                            }`}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="w-12 text-[11px] font-medium text-[var(--text-secondary)]">
                        Write
                      </span>
                      {allChannels.map((ch) => {
                        const active = agent.write_channels.includes(ch);
                        return (
                          <button
                            key={`w-${agent.id}-${ch}`}
                            type="button"
                            onClick={() =>
                              onUpdateAgentChannels(
                                agent.id,
                                agent.read_channels,
                                toggleInList(agent.write_channels, ch),
                              )
                            }
                            className={`border px-2.5 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                              isBento ? 'rounded-full' : 'rounded-md'
                            } ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                            }`}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Agent Actions: Copy SKILL.md, Rotate Key, Delete */}
                <div
                  className={`flex flex-wrap items-center gap-2 ${
                    isBento ? 'pt-0.5' : 'slate-card-footer px-4 py-3 sm:px-5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      copyText(buildAgentSkillMarkdown(agent, origin), `skill-${agent.id}`)
                    }
                    className={`arc-btn-primary inline-flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      isBento ? 'rounded-xl' : 'rounded-lg'
                    }`}
                  >
                    {copiedToken === `skill-${agent.id}` ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <FileCode2 className="h-3.5 w-3.5" />
                    )}
                    {copiedToken === `skill-${agent.id}` ? 'SKILL.md Copied' : 'Copy SKILL.md'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRotate(agent)}
                    className={`arc-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                      isBento ? 'rounded-xl' : 'rounded-lg'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Rotate Key
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteAgent(agent.id)}
                    className={`ml-auto inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-1.5 text-xs font-medium text-[#FCA5A5] hover:border-[#EF4444]/70 hover:bg-[#EF4444]/10 transition-colors whitespace-nowrap ${
                      isBento ? 'rounded-xl' : 'rounded-lg'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
};
