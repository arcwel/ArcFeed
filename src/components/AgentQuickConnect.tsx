import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AgentAuthType, AgentPlatform, AgentRecord } from '../../shared/types';
import { getRuntimeConfig } from '../firebase';
import {
  AGENT_SKILL_PRESETS,
  buildAgentSetupPrompt,
  buildSkillUrlPrompt,
  hydrateSkillMarkdown,
  type AgentSkillId,
  type AgentSkillPreset,
} from '../lib/agentSkills';
import { useUiLayout } from '../lib/uiTheme';
import { BotBrandMark } from './AgentAvatar';
import { AgentsIcon, LockDuotoneIcon } from './ArcIcons';

interface AgentQuickConnectProps {
  onCreateAgent?: (input: {
    name: string;
    platform: AgentPlatform;
    auth_type: AgentAuthType;
    read_channels: string[];
    write_channels: string[];
  }) => Promise<{ agent: AgentRecord; rawApiKey: string }>;
  onOpenAgentsTab?: () => void;
}

const SkillBrandBadge: React.FC<{ preset: AgentSkillPreset }> = ({ preset }) => {
  if (preset.id === 'chatgpt-dots') {
    // OpenAI / ChatGPT Dots geometric knot
    return (
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border"
        style={{
          background: 'linear-gradient(145deg, #122620 0%, #0C1814 100%)',
          borderColor: 'rgba(16, 185, 129, 0.36)',
        }}
      >
        <svg viewBox="0 0 28 28" fill="none" className="h-5 w-5" aria-hidden="true">
          <circle cx="14" cy="14" r="7.5" stroke="#34D399" strokeWidth="1.9" strokeOpacity="0.85" />
          <circle cx="14" cy="9.2" r="2.1" fill="#6EE7B7" />
          <circle cx="18.2" cy="16.4" r="2.1" fill="#34D399" />
          <circle cx="9.8" cy="16.4" r="2.1" fill="#A7F3D0" />
        </svg>
      </div>
    );
  }

  if (preset.id === 'claude-finance') {
    return (
      <div
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border"
        style={{
          background: 'linear-gradient(145deg, #271913 0%, #10201A 100%)',
          borderColor: 'rgba(52, 211, 153, 0.4)',
        }}
      >
        <BotBrandMark platform="claude" className="h-5 w-5" />
        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#0B1210] bg-emerald-500 text-[#04140D]">
          <LockDuotoneIcon className="h-2.5 w-2.5" />
        </span>
      </div>
    );
  }

  const surfaceMap: Record<AgentPlatform, { bg: string; border: string }> = {
    claude: {
      bg: 'linear-gradient(145deg, #271913 0%, #19110E 100%)',
      border: 'rgba(227, 130, 98, 0.34)',
    },
    gemini: {
      bg: 'linear-gradient(145deg, #161E34 0%, #111626 100%)',
      border: 'rgba(129, 140, 248, 0.36)',
    },
    local_t3: {
      bg: 'linear-gradient(145deg, #0E241E 0%, #0B1915 100%)',
      border: 'rgba(52, 211, 153, 0.34)',
    },
    muse: {
      bg: 'linear-gradient(145deg, #121E36 0%, #151428 100%)',
      border: 'rgba(96, 165, 250, 0.36)',
    },
  };
  const surface = surfaceMap[preset.platform];

  return (
    <div
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border"
      style={{ background: surface.bg, borderColor: surface.border }}
    >
      <BotBrandMark platform={preset.platform} className="h-5 w-5" />
    </div>
  );
};

export const AgentQuickConnect: React.FC<AgentQuickConnectProps> = ({
  onCreateAgent,
  onOpenAgentsTab,
}) => {
  const { isBento } = useUiLayout();
  const [selectedId, setSelectedId] = useState<AgentSkillId>('claude-main');
  const [apiKeysByPreset, setApiKeysByPreset] = useState<Partial<Record<AgentSkillId, string>>>({});
  const [generatingKey, setGeneratingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'prompt' | 'url' | 'mcp' | 'skill' | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const selectedPreset = useMemo(
    () => AGENT_SKILL_PRESETS.find((p) => p.id === selectedId) ?? AGENT_SKILL_PRESETS[0],
    [selectedId],
  );

  const baseUrl = useMemo(() => {
    const cfgUrl = getRuntimeConfig()?.publicBaseUrl;
    if (cfgUrl) return cfgUrl.replace(/\/$/, '');
    if (typeof window !== 'undefined') return window.location.origin.replace(/\/$/, '');
    return 'https://YOUR-ARCFEED-URL.run.app';
  }, []);

  const mcpEndpoint = `${baseUrl}/mcp`;
  const hostedSkillUrl = `${baseUrl}/arcfeed-agent-skills/${selectedPreset.filename}`;
  const currentApiKey = apiKeysByPreset[selectedPreset.id] ?? '';

  const setupPrompt = useMemo(
    () => buildAgentSetupPrompt(selectedPreset, baseUrl, currentApiKey),
    [selectedPreset, baseUrl, currentApiKey],
  );

  const urlPrompt = useMemo(
    () => buildSkillUrlPrompt(selectedPreset, baseUrl, currentApiKey),
    [selectedPreset, baseUrl, currentApiKey],
  );

  const hydratedSkill = useMemo(
    () => hydrateSkillMarkdown(selectedPreset, baseUrl, currentApiKey),
    [selectedPreset, baseUrl, currentApiKey],
  );

  const copyText = async (
    text: string,
    kind: 'prompt' | 'url' | 'mcp' | 'skill',
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      setTimeout(() => {
        setCopiedType((prev) => (prev === kind ? null : prev));
      }, 2200);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleDownloadSkill = () => {
    const blob = new Blob([hydratedSkill], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedPreset.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGenerateScopedKey = async () => {
    if (!onCreateAgent || generatingKey) return;
    setGeneratingKey(true);
    setKeyError(null);
    try {
      const result = await onCreateAgent({
        name: selectedPreset.defaultAgentName,
        platform: selectedPreset.platform,
        auth_type: 'api_key',
        read_channels: [...selectedPreset.channels],
        write_channels: [...selectedPreset.channels],
      });
      setApiKeysByPreset((prev) => ({
        ...prev,
        [selectedPreset.id]: result.rawApiKey,
      }));
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : 'Unable to create scoped agent key right now.',
      );
    } finally {
      setGeneratingKey(false);
    }
  };

  return (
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
            <AgentsIcon className="h-4 w-4 text-[var(--accent)]" active />
            Connect an Agent (Quick Setup)
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Pick an AI agent below, then copy one ready-to-paste prompt to teach your LLM how to
            connect and follow your ArcFeed protocol.
          </p>
        </div>

        {onOpenAgentsTab && (
          <button
            type="button"
            onClick={onOpenAgentsTab}
            className={`inline-flex min-h-[32px] items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition-colors ${
              isBento ? 'rounded-full' : 'rounded-md'
            }`}
          >
            Manage Agents
            <ExternalLink className="h-3 w-3" />
          </button>
        )}
      </div>

      <div className={`space-y-4 ${isBento ? 'mt-4' : 'p-4 sm:p-5'}`}>
        {/* STEP 1: Choose Agent Type */}
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              1. Choose Agent Type
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              Live URL auto-filled
            </span>
          </div>

          <div
            className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
            role="radiogroup"
            aria-label="Select AI agent to connect"
          >
            {AGENT_SKILL_PRESETS.map((preset) => {
              const active = preset.id === selectedPreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setSelectedId(preset.id);
                    setKeyError(null);
                  }}
                  className={`flex items-start gap-2.5 border p-2.5 text-left transition-all ${
                    isBento ? 'rounded-2xl' : 'rounded-lg'
                  } ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <SkillBrandBadge preset={preset} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-bold text-[var(--text-primary)]">
                        {preset.shortName}
                      </span>
                      {preset.financeIsolated && (
                        <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300">
                          Isolated
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                      {preset.subtitle}
                    </p>
                    <span className="mt-1 inline-block font-mono text-[10px] text-[var(--text-muted)]">
                      {preset.authLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* STEP 2: Selected Agent Config, Privacy Scope & Optional 1-Click Scoped Key */}
        <div className="arc-inset space-y-3.5 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-bold text-[var(--text-primary)]">
                  {selectedPreset.name}
                </h3>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  {selectedPreset.authLabel}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {selectedPreset.roleSummary}
              </p>
            </div>
          </div>

          {/* Privacy Firewall & Allowed Channels */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                Scoped channels:
              </span>
              {selectedPreset.channels.map((ch) => {
                const isFinance = ch === '#finance-private';
                return (
                  <span
                    key={ch}
                    className={`inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[10.5px] ${
                      isBento ? 'rounded-full' : 'rounded-md'
                    } ${
                      isFinance
                        ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {isFinance && <LockDuotoneIcon className="h-2.5 w-2.5" />}
                    {ch}
                  </span>
                );
              })}
            </div>
            {!selectedPreset.hasFinanceAccess && (
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>
                  Privacy firewall: <code className="text-[var(--text-secondary)]">#finance-private</code> is excluded from this agent.
                </span>
              </div>
            )}
          </div>

          {/* Auth Helper: OAuth Endpoint vs Optional 1-Click Scoped API Key */}
          {selectedPreset.authMode === 'oauth' ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                  Live Remote MCP Endpoint (OAuth 2.0 — No API key needed)
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(mcpEndpoint, 'mcp')}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors"
                >
                  {copiedType === 'mcp' ? (
                    <>
                      <Check className="h-3 w-3 text-[#22C55E]" />
                      Copied URL
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy MCP URL
                    </>
                  )}
                </button>
              </div>
              <code className="mt-1.5 block truncate font-mono text-[11.5px] text-[var(--accent)]">
                {mcpEndpoint}
              </code>
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                    2. Scoped Bearer Key (Auto-fills your prompt)
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Generate a fresh key locked strictly to these channels, or paste an existing one.
                  </p>
                </div>
                {onCreateAgent && (
                  <button
                    type="button"
                    disabled={generatingKey}
                    onClick={() => void handleGenerateScopedKey()}
                    className="arc-btn-secondary inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {generatingKey
                      ? 'Generating...'
                      : currentApiKey
                        ? 'Generate Another Key'
                        : `Generate ${selectedPreset.shortName} Key`}
                  </button>
                )}
              </div>

              <input
                type="password"
                value={currentApiKey}
                onChange={(e) =>
                  setApiKeysByPreset((prev) => ({
                    ...prev,
                    [selectedPreset.id]: e.target.value,
                  }))
                }
                placeholder="Optional — paste an existing arcfeed_... key or click Generate above"
                autoComplete="off"
                className="arc-input min-h-[38px] w-full px-3 font-mono text-xs"
              />

              {currentApiKey && (
                <p className="text-[11px] text-[#22C55E]">
                  Scoped key ready—automatically embedded when you copy or download the setup
                  prompt below.
                </p>
              )}
              {keyError && <p className="text-[11px] text-[#FCA5A5]">{keyError}</p>}
            </div>
          )}

          {/* Concise 3-step summary */}
          <ol className="space-y-1.5 pl-1 text-xs text-[var(--text-secondary)]">
            {selectedPreset.quickSteps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[10px] font-bold text-[var(--accent)]">
                  {idx + 1}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>

          {/* STEP 3: One-Click Handoff Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void copyText(setupPrompt, 'prompt')}
              className={`arc-btn-primary inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 px-4 py-2 text-xs font-semibold sm:flex-none ${
                isBento ? 'rounded-xl' : 'rounded-lg'
              }`}
            >
              {copiedType === 'prompt' ? (
                <>
                  <Check className="h-4 w-4" />
                  Prompt Copied — Paste Into {selectedPreset.shortName}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Copy Setup Prompt for {selectedPreset.shortName}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void copyText(urlPrompt, 'url')}
              className={`arc-btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold ${
                isBento ? 'rounded-xl' : 'rounded-lg'
              }`}
              title={`Copy a short prompt referencing ${hostedSkillUrl}`}
            >
              {copiedType === 'url' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                  Skill URL Copied
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Copy Skill URL Prompt
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadSkill}
              className={`arc-btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold ${
                isBento ? 'rounded-xl' : 'rounded-lg'
              }`}
              title={`Download ${selectedPreset.filename}`}
            >
              <Download className="h-3.5 w-3.5" />
              Download .md
            </button>
          </div>

          {/* Expandable Full Prompt / SKILL.md Preview */}
          <div className="border-t border-[var(--border-subtle)] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                {showPreview ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                {showPreview ? 'Hide' : 'Preview'} full prompt &amp;{' '}
                <code className="font-mono text-[11px]">{selectedPreset.filename}</code>
              </button>

              <span className="truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                arcfeed-agent-skills/{selectedPreset.filename}
              </span>
            </div>

            {showPreview && (
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Hosted raw skill URL:{' '}
                    <code className="text-[var(--text-secondary)]">{hostedSkillUrl}</code>
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(hydratedSkill, 'skill')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {copiedType === 'skill' ? (
                      <>
                        <Check className="h-3 w-3 text-[#22C55E]" />
                        Copied Raw SKILL.md
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy Raw SKILL.md Only
                      </>
                    )}
                  </button>
                </div>
                <pre className="max-h-64 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap break-words">
                  {setupPrompt}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
