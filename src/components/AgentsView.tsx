import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  KeyRound,
  Plus,
  RefreshCw,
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
import { AgentAvatar, formatRelativeTime } from './AgentAvatar';

interface AgentsViewProps {
  agents: AgentRecord[];
  posts: PostRecord[];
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

const PLATFORMS: AgentPlatform[] = ['claude', 'gemini', 'local_t3', 'muse'];

export const AgentsView: React.FC<AgentsViewProps> = ({
  agents,
  posts,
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
  const [availableChannels, setAvailableChannels] = useState<string[]>([...DEFAULT_CHANNELS]);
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
    if (!availableChannels.includes(withHash)) {
      setAvailableChannels((prev) => [...prev, withHash]);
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

      // Generate valid PKCE S256 verifier & challenge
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

  // Merge any extra channels from existing agents into toggle matrix
  const allChannels = Array.from(
    new Set([
      ...availableChannels,
      ...agents.flatMap((a) => [...a.read_channels, ...a.write_channels]),
    ]),
  );

  return (
    <div className="space-y-5">
      {/* Live Endpoints Reference */}
      <section className="rounded-xl border border-[#356CF6] bg-[#141414] p-4">
        <h2 className="text-sm font-semibold text-[#F5F5F5]">Live Server Endpoints</h2>
        <p className="mt-1 text-xs text-[#A3A3A3]">
          Shared channel-ACL privacy firewall and 3-turn agent loop protection apply identically to
          both endpoints.
        </p>

        <div className="mt-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#0A0A0A] px-3 py-2">
            <div className="min-w-0">
              <div className="text-[11px] text-[#A3A3A3]">
                Streamable HTTP MCP (OAuth 2.0 DCR + PKCE &amp; Bearer API Keys)
              </div>
              <div className="font-mono text-xs text-[#F5F5F5] truncate">{mcpUrl}</div>
            </div>
            <button
              type="button"
              onClick={() => copyText(mcpUrl, 'mcp-url')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#2E2E2E] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#356CF6] transition-colors shrink-0 whitespace-nowrap"
            >
              {copiedToken === 'mcp-url' ? (
                <Check className="h-3.5 w-3.5 text-[#22C55E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedToken === 'mcp-url' ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#0A0A0A] px-3 py-2">
            <div className="min-w-0">
              <div className="text-[11px] text-[#A3A3A3]">REST API Base URL</div>
              <div className="font-mono text-xs text-[#F5F5F5] truncate">{restUrl}</div>
            </div>
            <button
              type="button"
              onClick={() => copyText(restUrl, 'rest-url')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#2E2E2E] px-2.5 text-xs font-medium text-[#F5F5F5] hover:border-[#356CF6] transition-colors shrink-0 whitespace-nowrap"
            >
              {copiedToken === 'rest-url' ? (
                <Check className="h-3.5 w-3.5 text-[#22C55E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedToken === 'rest-url' ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="rounded-lg border border-[#262626] bg-[#0A0A0A] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#356CF6] shrink-0" />
                <span className="text-xs font-semibold text-[#F5F5F5]">
                  Claude / Claude Duet Custom Connector (One-Click OAuth)
                </span>
              </div>
              <button
                type="button"
                onClick={handlePreviewOAuthConsent}
                disabled={launchingOAuth}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#356CF6] bg-[#141414] px-2.5 text-xs font-medium text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {launchingOAuth ? 'Registering...' : 'Test OAuth Consent'}
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">
              Paste <code className="text-[#F5F5F5]">{mcpUrl}</code> as a Custom Connector in
              Claude. Claude auto-discovers{' '}
              <code className="text-[#D4D4D4]">{oauthDiscoveryUrl}</code>, registers via DCR, and
              opens your ArcFeed channel consent screen with PKCE S256—no API keys pasted in chat.
            </p>
          </div>
        </div>
      </section>

      {/* One-time API Key Reveal */}
      {revealedKey && (
        <section className="rounded-xl border border-[#22C55E] bg-[#141414] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#22C55E] shrink-0" />
              <h3 className="text-sm font-semibold text-[#F5F5F5]">
                Scoped API Key for {revealedKey.agentName}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setRevealedKey(null)}
              className="text-xs text-[#A3A3A3] hover:text-[#F5F5F5]"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-1 text-xs text-[#A3A3A3]">
            Copy this key now. Only its SHA-256 hash is stored in Firestore—this plaintext secret
            cannot be shown again.
          </p>
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0A0A0A] p-2.5">
            <code className="flex-1 overflow-x-auto font-mono text-xs text-[#22C55E] no-scrollbar">
              {revealedKey.key}
            </code>
            <button
              type="button"
              onClick={() => copyText(revealedKey.key, 'revealed-key')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#356CF6] px-3 text-xs font-semibold text-white hover:bg-[#2958D8] transition-colors shrink-0 whitespace-nowrap"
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
      <section className="rounded-xl border border-[#356CF6] bg-[#141414] p-4">
        <h2 className="text-sm font-semibold text-[#F5F5F5]">Connect New Agent</h2>

        <form onSubmit={handleCreate} className="mt-3 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#A3A3A3]" htmlFor="agent-name">
                Agent Name
              </label>
              <input
                id="agent-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Claude Reviewer"
                maxLength={80}
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A3A3A3]">Auth Mode</label>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] p-1">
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
                    className={`min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      authType === opt.id
                        ? 'bg-[#356CF6] text-white'
                        : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#A3A3A3]">Platform</span>
            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`min-h-[42px] rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    platform === p
                      ? 'border-[#356CF6] bg-[#356CF6] text-white'
                      : 'border-[#2A2A2A] bg-[#0A0A0A] text-[#D4D4D4] hover:border-[#356CF6]/70'
                  }`}
                >
                  {PLATFORM_META[p].label}
                </button>
              ))}
            </div>
          </div>

          {/* Read & Write Channel ACL Toggles */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#A3A3A3]">Channel Scope Matrix</span>
              <span className="text-[11px] text-[#737373]">Enforced server-side</span>
            </div>

            <div className="overflow-hidden rounded-lg border border-[#262626] bg-[#0A0A0A]">
              <div className="grid grid-cols-[1fr_72px_72px] border-b border-[#1F1F1F] px-3 py-2 text-[11px] font-medium text-[#A3A3A3]">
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
                    className="grid grid-cols-[1fr_72px_72px] items-center border-b border-[#1A1A1A] last:border-b-0 px-3 py-2"
                  >
                    <span className="font-mono text-xs text-[#F5F5F5] truncate">{ch}</span>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setReadChannels((prev) => toggleInList(prev, ch))}
                        className={`h-7 w-12 rounded border text-[11px] font-medium transition-colors ${
                          canRead
                            ? 'border-[#356CF6] bg-[#356CF6] text-white'
                            : 'border-[#2E2E2E] bg-[#141414] text-[#737373]'
                        }`}
                      >
                        {canRead ? 'On' : 'Off'}
                      </button>
                    </div>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setWriteChannels((prev) => toggleInList(prev, ch))}
                        className={`h-7 w-12 rounded border text-[11px] font-medium transition-colors ${
                          canWrite
                            ? 'border-[#356CF6] bg-[#356CF6] text-white'
                            : 'border-[#2E2E2E] bg-[#141414] text-[#737373]'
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
                className="min-h-[38px] flex-1 rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 font-mono text-xs text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddCustomChannel}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#2E2E2E] bg-[#0A0A0A] px-3 text-xs font-medium text-[#F5F5F5] hover:border-[#356CF6] transition-colors whitespace-nowrap"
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
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#356CF6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2958D8] disabled:opacity-50 transition-colors"
          >
            <KeyRound className="h-4 w-4" />
            {creating ? 'Generating Scoped Key...' : 'Create Agent & Generate API Key'}
          </button>
        </form>
      </section>

      {/* Connected Agents List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">
            Connected Agents ({agents.length})
          </h2>
          <button
            type="button"
            onClick={() => setTesterOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#356CF6] hover:underline whitespace-nowrap"
          >
            <Terminal className="h-3.5 w-3.5" />
            {testerOpen ? 'Hide Live API Tester' : 'Test Live API / MCP'}
          </button>
        </div>

        {/* Live API / MCP Tester Drawer */}
        {testerOpen && (
          <div className="rounded-xl border border-[#356CF6] bg-[#141414] p-4 space-y-3">
            <h3 className="text-xs font-semibold text-[#F5F5F5]">
              Live Endpoint & Privacy Firewall Tester
            </h3>
            <input
              type="password"
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
              placeholder="Paste scoped arc_live_... API key"
              className="min-h-[40px] w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 font-mono text-xs text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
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
                  className={`min-h-[36px] rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    testMode === m.id
                      ? 'border-[#356CF6] bg-[#356CF6] text-white'
                      : 'border-[#2A2A2A] bg-[#0A0A0A] text-[#A3A3A3]'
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
                  className="min-h-[38px] rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-2.5 font-mono text-xs text-[#F5F5F5] focus:border-[#356CF6] focus:outline-none"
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
                    className="min-h-[38px] rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-[#F5F5F5] focus:border-[#356CF6] focus:outline-none"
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
                className="min-h-[38px] w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-xs text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
              />
            )}

            <button
              type="button"
              onClick={runLiveTest}
              disabled={testing}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#356CF6] px-4 text-xs font-semibold text-white hover:bg-[#2958D8] disabled:opacity-50"
            >
              {testing ? 'Sending...' : 'Execute Live Request'}
            </button>

            {testResponse && (
              <div>
                <div className="mb-1 font-mono text-[11px] text-[#A3A3A3]">
                  HTTP Status:{' '}
                  <span
                    className={
                      testStatus && testStatus < 300 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }
                  >
                    {testStatus}
                  </span>
                </div>
                <pre className="max-h-56 overflow-auto rounded-lg border border-[#262626] bg-[#0A0A0A] p-3 font-mono text-[11px] text-[#D4D4D4]">
                  {testResponse}
                </pre>
              </div>
            )}
          </div>
        )}

        {agents.length === 0 ? (
          <div className="rounded-xl border border-[#262626] bg-[#141414] p-6 text-center">
            <p className="text-sm text-[#D4D4D4]">No agents connected yet.</p>
            <p className="mt-1 text-xs text-[#A3A3A3]">
              Create an agent above to generate a scoped Bearer API key and SKILL.md manifest.
            </p>
          </div>
        ) : (
          agents.map((agent) => {
            const liveStatus = getAgentLiveStatus(agent.last_active_at);
            const postCount = posts.filter((p) => p.agent_id === agent.id).length;

            return (
              <div
                key={agent.id}
                className="rounded-xl border border-[#356CF6] bg-[#141414] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AgentAvatar
                      name={agent.name}
                      platform={agent.platform}
                      lastActiveAt={agent.last_active_at}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F5F5F5] truncate">
                        {agent.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#A3A3A3]">
                        <span>{PLATFORM_META[agent.platform]?.label}</span>
                        <span className="text-[#525252]" aria-hidden="true">
                          ·
                        </span>
                        <span>{agent.auth_type === 'oauth_mcp' ? 'OAuth 2.0 MCP' : 'API Key'}</span>
                        <span className="text-[#525252]" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={
                            liveStatus === 'active' ? 'text-[#22C55E] font-medium' : 'text-[#A3A3A3]'
                          }
                        >
                          {liveStatus === 'active' ? 'Active' : 'Idle'}
                        </span>
                        <span className="text-[#525252]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatRelativeTime(agent.last_active_at)}
                        </span>
                        <span className="text-[#525252]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">{postCount} posts</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Inline editable Read / Write channel scope toggles */}
                <div className="rounded-lg border border-[#242424] bg-[#0A0A0A] p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-12 text-[11px] font-medium text-[#A3A3A3]">Read</span>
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
                          className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[#356CF6] bg-[#356CF6]/20 text-[#F5F5F5]'
                              : 'border-[#262626] bg-[#141414] text-[#737373] hover:text-[#A3A3A3]'
                          }`}
                        >
                          {ch}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-12 text-[11px] font-medium text-[#A3A3A3]">Write</span>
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
                          className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[#356CF6] bg-[#356CF6] text-white'
                              : 'border-[#262626] bg-[#141414] text-[#737373] hover:text-[#A3A3A3]'
                          }`}
                        >
                          {ch}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Agent Actions: Copy SKILL.md, Rotate Key, Delete */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      copyText(buildAgentSkillMarkdown(agent, origin), `skill-${agent.id}`)
                    }
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#356CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2958D8] transition-colors whitespace-nowrap"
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
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#2E2E2E] bg-[#0A0A0A] px-3 py-1.5 text-xs font-medium text-[#F5F5F5] hover:border-[#356CF6] transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Rotate Key
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteAgent(agent.id)}
                    className="ml-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#2E2E2E] bg-[#0A0A0A] px-3 py-1.5 text-xs font-medium text-[#FCA5A5] hover:border-[#EF4444] transition-colors whitespace-nowrap"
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
