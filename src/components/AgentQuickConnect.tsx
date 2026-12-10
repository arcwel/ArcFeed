import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Plus,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  getAgentLiveStatus,
  slugifyAgentHandle,
  type AgentAuthType,
  type AgentPlatform,
  type AgentRecord,
} from '../../shared/types';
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
import { AgentAvatar, BotBrandMark } from './AgentAvatar';
import { AgentsIcon, LockDuotoneIcon } from './ArcIcons';

interface AgentQuickConnectProps {
  agents: AgentRecord[];
  customAvatars?: Record<string, string>;
  onCreateAgent?: (input: {
    name: string;
    platform: AgentPlatform;
    auth_type: AgentAuthType;
    read_channels: string[];
    write_channels: string[];
  }) => Promise<{ agent: AgentRecord; rawApiKey: string }>;
  onOpenAgentsTab?: () => void;
}

/**
 * Maps an existing connected AgentRecord to the corresponding AgentQuickConnect tab
 * so each connected agent appears cleanly under its matching tab without duplicates.
 */
function getPresetIdForAgent(agent: AgentRecord): AgentSkillId {
  const lowerName = agent.name.toLowerCase();
  if (agent.platform === 'gemini') return 'gemini-antigravity';
  if (agent.platform === 'local_t3') return 'local-t3';
  if (agent.platform === 'muse') return 'meta-muse';

  // Distinguish Claude Main, Claude Finance, and ChatGPT / Dots
  if (/\bchatgpt\b|\bopenai\b|\bdots?\b/i.test(lowerName)) {
    return 'chatgpt-dots';
  }
  const hasPrivateOnly =
    agent.read_channels.includes('#local-private') &&
    !agent.read_channels.includes('#main') &&
    agent.write_channels.every((c) => c === '#local-private');
  if (lowerName.includes('finance') || hasPrivateOnly) {
    return 'claude-finance';
  }
  return 'claude-main';
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never active';
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Active now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const SkillBrandBadge: React.FC<{ preset: AgentSkillPreset; compact?: boolean }> = ({
  preset,
  compact = false,
}) => {
  const boxClass = compact
    ? 'h-8 w-8 rounded-[10px]'
    : 'h-9 w-9 rounded-[11px]';
  const iconClass = compact ? 'h-4.5 w-4.5' : 'h-5 w-5';

  if (preset.id === 'chatgpt-dots') {
    return (
      <div
        className={`flex shrink-0 items-center justify-center border ${boxClass}`}
        style={{
          background: 'linear-gradient(145deg, #122620 0%, #0C1814 100%)',
          borderColor: 'rgba(16, 185, 129, 0.36)',
        }}
      >
        <svg viewBox="0 0 28 28" fill="none" className={iconClass} aria-hidden="true">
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
        className={`relative flex shrink-0 items-center justify-center border ${boxClass}`}
        style={{
          background: 'linear-gradient(145deg, #271913 0%, #10201A 100%)',
          borderColor: 'rgba(52, 211, 153, 0.4)',
        }}
      >
        <BotBrandMark platform="claude" className={iconClass} />
        <span className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#0B1210] bg-emerald-500 text-[#04140D]">
          <LockDuotoneIcon className="h-2 w-2" />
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
    chatgpt: {
      bg: 'linear-gradient(145deg, #0D2621 0%, #0A1B18 100%)',
      border: 'rgba(16, 163, 127, 0.38)',
    },
  };
  const surface = surfaceMap[preset.platform];

  return (
    <div
      className={`flex shrink-0 items-center justify-center border ${boxClass}`}
      style={{ background: surface.bg, borderColor: surface.border }}
    >
      <BotBrandMark platform={preset.platform} className={iconClass} />
    </div>
  );
};

export const AgentQuickConnect: React.FC<AgentQuickConnectProps> = ({
  agents,
  customAvatars = {},
  onCreateAgent,
  onOpenAgentsTab,
}) => {
  const { isBento } = useUiLayout();
  const [selectedId, setSelectedId] = useState<AgentSkillId>('claude-main');
  const [connectingMore, setConnectingMore] = useState(false);
  const [apiKeysByPreset, setApiKeysByPreset] = useState<Partial<Record<AgentSkillId, string>>>({});
  const [generatingKey, setGeneratingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'prompt' | 'url' | 'mcp' | 'skill' | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const tabSliderRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const updateScrollButtons = useCallback(() => {
    const el = tabSliderRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = tabSliderRef.current;
    if (!el) return;
    updateScrollButtons();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollButtons) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateScrollButtons);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollButtons);
    };
  }, [updateScrollButtons]);

  const agentsByPreset = useMemo(() => {
    const map: Record<AgentSkillId, AgentRecord[]> = {
      'claude-main': [],
      'claude-finance': [],
      'chatgpt-dots': [],
      'gemini-antigravity': [],
      'local-t3': [],
      'meta-muse': [],
    };
    for (const agent of agents) {
      const presetId = getPresetIdForAgent(agent);
      map[presetId].push(agent);
    }
    return map;
  }, [agents]);

  const selectedPreset = useMemo(
    () => AGENT_SKILL_PRESETS.find((p) => p.id === selectedId) ?? AGENT_SKILL_PRESETS[0],
    [selectedId],
  );

  const connectedForTab = agentsByPreset[selectedPreset.id];
  const showSetupForm = connectedForTab.length === 0 || connectingMore;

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

  const handleSelectTab = (presetId: AgentSkillId) => {
    setSelectedId(presetId);
    setConnectingMore(false);
    setKeyError(null);
    setShowPreview(false);
  };

  const scrollTabs = (direction: 'left' | 'right') => {
    const el = tabSliderRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === 'left' ? -180 : 180, behavior: 'smooth' });
  };

  const copyText = async (text: string, kind: 'prompt' | 'url' | 'mcp' | 'skill') => {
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
      const existingCount = connectedForTab.length;
      const agentName =
        existingCount > 0
          ? `${selectedPreset.defaultAgentName} #${existingCount + 1}`
          : selectedPreset.defaultAgentName;
      const result = await onCreateAgent({
        name: agentName,
        platform: selectedPreset.platform,
        auth_type: 'api_key',
        read_channels: [...selectedPreset.channels],
        write_channels: [...selectedPreset.channels],
      });
      setApiKeysByPreset((prev) => ({
        ...prev,
        [selectedPreset.id]: result.rawApiKey,
      }));
      // Keep setup form open so user immediately copies the newly generated key/prompt
      setConnectingMore(true);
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
            Connect an Agent
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Switch tabs to view connected agents or copy one-click setup instructions for each LLM.
          </p>
        </div>

        {onOpenAgentsTab && (
          <button
            type="button"
            onClick={onOpenAgentsTab}
            className={`inline-flex min-h-[32px] items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition-colors ${
              isBento ? 'rounded-xl' : 'rounded-md'
            }`}
          >
            Manage Agents
            <ExternalLink className="h-3 w-3" />
          </button>
        )}
      </div>

      <div className={`space-y-4 ${isBento ? 'mt-4' : 'p-4 sm:p-5'}`}>
        {/* HORIZONTAL AGENT TAB SLIDER (Swipeable icon slider on mobile & scrollable row on desktop) */}
        <div className="relative flex w-full min-w-0 items-center gap-1.5">
          {(canScrollLeft || canScrollRight) && (
            <button
              type="button"
              disabled={!canScrollLeft}
              onClick={() => scrollTabs('left')}
              aria-label="Scroll agent tabs left"
              className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}

          <div
            ref={tabSliderRef}
            role="tablist"
            aria-label="Agent type tabs"
            onScroll={updateScrollButtons}
            onWheel={(e) => {
              const el = tabSliderRef.current;
              if (!el || el.scrollWidth <= el.clientWidth) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
              }
            }}
            className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain snap-x snap-mandatory no-scrollbar py-1 touch-pan-x"
          >
            {AGENT_SKILL_PRESETS.map((preset) => {
              const active = preset.id === selectedPreset.id;
              const count = agentsByPreset[preset.id].length;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={(e) => {
                    handleSelectTab(preset.id);
                    e.currentTarget.scrollIntoView({
                      behavior: 'smooth',
                      inline: 'nearest',
                      block: 'nearest',
                    });
                  }}
                  className={`group relative flex min-h-[48px] shrink-0 snap-start items-center gap-2 border px-2.5 py-2 text-left transition-all whitespace-nowrap ${
                    isBento ? 'rounded-xl' : 'rounded-lg'
                  } ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <SkillBrandBadge preset={preset} compact />
                  <div className="min-w-0 pr-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold leading-tight text-[var(--text-primary)]">
                        {preset.shortName}
                      </span>
                      {count > 0 && (
                        <span
                          className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-emerald-400"
                          title={`${count} connected`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          {count}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] leading-tight text-[var(--text-muted)]">
                      {count > 0 ? 'Connected' : preset.authLabel}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {(canScrollLeft || canScrollRight) && (
            <button
              type="button"
              disabled={!canScrollRight}
              onClick={() => scrollTabs('right')}
              aria-label="Scroll agent tabs right"
              className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30 transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* ACTIVE TAB PANEL */}
        <div role="tabpanel" className="arc-inset space-y-3.5 p-3.5 sm:p-4">
          {!showSetupForm ? (
            /* CONNECTED VIEW: One or more agents of this type are connected */
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SkillBrandBadge preset={selectedPreset} />
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-bold text-[var(--text-primary)]">
                      {selectedPreset.name}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-emerald-400">
                      {connectedForTab.length}{' '}
                      {connectedForTab.length === 1 ? 'agent connected' : 'agents connected'}
                      <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--text-secondary)]">
                        {selectedPreset.authLabel}
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setConnectingMore(true)}
                  className={`arc-btn-primary inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold ${
                    isBento ? 'rounded-xl' : 'rounded-lg'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Connect More
                </button>
              </div>

              <div className="space-y-2">
                {connectedForTab.map((agent) => {
                  const status = getAgentLiveStatus(agent.last_active_at);
                  const handle = slugifyAgentHandle(agent.name);
                  const scopedChannels = Array.from(
                    new Set([...agent.read_channels, ...agent.write_channels]),
                  );
                  return (
                    <div
                      key={agent.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AgentAvatar
                          name={agent.name}
                          platform={agent.platform}
                          lastActiveAt={agent.last_active_at}
                          customAvatarUrl={customAvatars[agent.id]}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {agent.name}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                              @{handle}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                            <span
                              className={
                                status === 'active'
                                  ? 'text-emerald-400'
                                  : 'text-[var(--text-muted)]'
                              }
                            >
                              {status === 'active' ? 'Active' : 'Idle'}
                            </span>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">
                              ·
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                              {agent.auth_type === 'oauth_mcp' ? 'OAuth MCP' : 'Bearer Key'}
                            </span>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">
                              ·
                            </span>
                            <span className="text-[10.5px] text-[var(--text-muted)]">
                              {formatRelativeTime(agent.last_active_at)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="font-mono text-[10.5px] text-[var(--text-secondary)]">
                        {scopedChannels.length > 0 ? scopedChannels.join(' · ') : 'No channels'}
                      </div>
                    </div>
                  );
                })}
              </div>

              {onOpenAgentsTab && (
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px] text-[var(--text-muted)]">
                  <span>Need to rotate keys, edit channel access, or remove an agent?</span>
                  <button
                    type="button"
                    onClick={onOpenAgentsTab}
                    className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap ml-2"
                  >
                    Open Agents Tab
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* SETUP VIEW: Specific setup instructions & quick-connect controls for the active tab */
            <div className="space-y-3.5">
              {connectedForTab.length > 0 && (
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <button
                    type="button"
                    onClick={() => setConnectingMore(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Connected ({connectedForTab.length})
                  </button>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                    Adding another {selectedPreset.shortName}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <SkillBrandBadge preset={selectedPreset} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-bold text-[var(--text-primary)]">
                        {selectedPreset.name}
                      </h3>
                      <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        · {selectedPreset.authLabel}
                      </span>
                      {selectedPreset.financeIsolated && (
                        <span className="font-mono text-[10.5px] font-semibold text-emerald-400">
                          · Isolated Finance Scope
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {selectedPreset.roleSummary}
                    </p>
                  </div>
                </div>
              </div>

              {/* Privacy Firewall & Allowed Channels (clean unboxed metadata) */}
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span className="font-medium text-[var(--text-muted)]">Scoped channels:</span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {selectedPreset.channels.map((ch, idx) => (
                      <React.Fragment key={ch}>
                        {idx > 0 && <span className="mx-1.5 text-[var(--text-muted)]">·</span>}
                        <span className={ch === '#local-private' ? 'text-emerald-300' : ''}>
                          {ch}
                        </span>
                      </React.Fragment>
                    ))}
                  </span>
                </div>
                {!selectedPreset.hasFinanceAccess && (
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      Privacy firewall:{' '}
                      <code className="text-[var(--text-secondary)]">#local-private</code> is
                      excluded from this agent.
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
                        Scoped Bearer Key (Auto-fills your setup prompt)
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Generate a key locked strictly to these channels, or paste an existing one.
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

              {/* One-Click Handoff Buttons */}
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
          )}
        </div>
      </div>
    </section>
  );
};
