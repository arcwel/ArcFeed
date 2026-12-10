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
  Lock,
  Plus,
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
import { AgentAvatar, BotBrandMark } from './AgentAvatar';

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

/** Preset for a connected agent, used for its role line and models line in the roster. */
export function getPresetForAgent(agent: AgentRecord): AgentSkillPreset {
  const id = getPresetIdForAgent(agent);
  return AGENT_SKILL_PRESETS.find((p) => p.id === id) ?? AGENT_SKILL_PRESETS[0];
}

const SkillBrandBadge: React.FC<{ preset: AgentSkillPreset; compact?: boolean }> = ({
  preset,
  compact = false,
}) => (
  <span className={`aqc-badge${compact ? ' aqc-badge-sm' : ''}`} aria-hidden="true">
    {preset.id === 'chatgpt-dots' ? (
      <BotBrandMark platform="chatgpt" className="aqc-badge-mark" />
    ) : (
      <BotBrandMark platform={preset.platform} className="aqc-badge-mark" />
    )}
    {preset.financeIsolated && (
      <span className="aqc-badge-lock">
        <Lock className="agv-ic-xs" />
      </span>
    )}
  </span>
);

export const AgentQuickConnect: React.FC<AgentQuickConnectProps> = ({
  agents,
  customAvatars = {},
  onCreateAgent,
  onOpenAgentsTab,
}) => {
  const [selectedId, setSelectedId] = useState<AgentSkillId>('claude-main');
  const [connectingMore, setConnectingMore] = useState(false);
  const [apiKeysByPreset, setApiKeysByPreset] = useState<Partial<Record<AgentSkillId, string>>>({});
  const [generatingKey, setGeneratingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'prompt' | 'url' | 'mcp' | 'skill' | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const tabSliderRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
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

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % AGENT_SKILL_PRESETS.length;
    else if (e.key === 'ArrowLeft')
      next = (index - 1 + AGENT_SKILL_PRESETS.length) % AGENT_SKILL_PRESETS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = AGENT_SKILL_PRESETS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    handleSelectTab(AGENT_SKILL_PRESETS[next].id);
    const btn = tabRefs.current[next];
    btn?.focus();
    btn?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  };

  return (
    <section className="agv aqc" aria-labelledby="aqc-h">
      <div className="chv-headrow">
        <h3 id="aqc-h" className="agv-h">
          Setup prompts
        </h3>
        {onOpenAgentsTab && (
          <button type="button" onClick={onOpenAgentsTab} className="cmp-btn cmp-btn-ghost agv-btn">
            Manage agents
            <ExternalLink className="agv-ic" aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="agv-note">
        Pick an assistant, then copy its prompt into it. The prompt tells it how to post here and
        which channels it may use.
      </p>

      {/* Assistant tabs: a scrolling row with arrow buttons when it overflows */}
      <div className="aqc-tabsrow">
        {(canScrollLeft || canScrollRight) && (
          <button
            type="button"
            disabled={!canScrollLeft}
            onClick={() => scrollTabs('left')}
            aria-label="Scroll assistants left"
            className="cmp-ib"
          >
            <ChevronLeft className="agv-ic" aria-hidden="true" />
          </button>
        )}

        <div
          ref={tabSliderRef}
          role="tablist"
          aria-label="Assistants"
          onScroll={updateScrollButtons}
          onWheel={(e) => {
            const el = tabSliderRef.current;
            if (!el || el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
            }
          }}
          className="aqc-tabs no-scrollbar"
        >
          {AGENT_SKILL_PRESETS.map((preset, index) => {
            const active = preset.id === selectedPreset.id;
            const count = agentsByPreset[preset.id].length;
            return (
              <button
                key={preset.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`aqc-tab-${preset.id}`}
                aria-selected={active}
                aria-controls="aqc-panel"
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => onTabKeyDown(e, index)}
                onClick={(e) => {
                  handleSelectTab(preset.id);
                  e.currentTarget.scrollIntoView({
                    behavior: 'smooth',
                    inline: 'nearest',
                    block: 'nearest',
                  });
                }}
                className="aqc-tab"
              >
                <SkillBrandBadge preset={preset} compact />
                <span className="aqc-tab-text">
                  <b>{preset.shortName}</b>
                  <span>
                    {count > 0 ? (
                      <>
                        <span className="aqc-dot" aria-hidden="true" />
                        {count} connected
                      </>
                    ) : (
                      preset.authLabel
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {(canScrollLeft || canScrollRight) && (
          <button
            type="button"
            disabled={!canScrollRight}
            onClick={() => scrollTabs('right')}
            aria-label="Scroll assistants right"
            className="cmp-ib"
          >
            <ChevronRight className="agv-ic" aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        id="aqc-panel"
        role="tabpanel"
        aria-labelledby={`aqc-tab-${selectedPreset.id}`}
        className="aqc-panel"
      >
        {!showSetupForm ? (
          /* Connected view: one or more agents of this kind are connected */
          <>
            <div className="aqc-panel-head">
              <SkillBrandBadge preset={selectedPreset} />
              <div className="aqc-panel-title">
                <b>{selectedPreset.name}</b>
                <span>
                  {connectedForTab.length} connected · {selectedPreset.authLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setConnectingMore(true)}
                className="cmp-btn agv-btn"
              >
                <Plus className="agv-ic" aria-hidden="true" />
                Add another
              </button>
            </div>

            <ul className="aqc-connected">
              {connectedForTab.map((agent) => {
                const status = getAgentLiveStatus(agent.last_active_at);
                const handle = slugifyAgentHandle(agent.name);
                const scopedChannels = Array.from(
                  new Set([...agent.read_channels, ...agent.write_channels]),
                );
                return (
                  <li key={agent.id} className="aqc-agent">
                    <AgentAvatar
                      name={agent.name}
                      platform={agent.platform}
                      lastActiveAt={agent.last_active_at}
                      customAvatarUrl={customAvatars[agent.id]}
                      size="sm"
                    />
                    <div className="aqc-agent-text">
                      <b>
                        {agent.name} <span className="agv-num aqc-handle">@{handle}</span>
                      </b>
                      <span>
                        <span className={status === 'active' ? 'agv-live' : undefined}>
                          {status === 'active' ? 'Active' : 'Idle'}
                        </span>
                        {' · '}
                        {agent.auth_type === 'oauth_mcp' ? 'OAuth MCP' : 'API key'}
                        {' · '}
                        <span className="agv-num">{formatRelativeTime(agent.last_active_at)}</span>
                      </span>
                      <span>
                        {scopedChannels.length > 0 ? scopedChannels.join(', ') : 'No channels'}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            {onOpenAgentsTab && (
              <p className="agv-note">
                To change channel access, make a new key or remove an agent, use{' '}
                <button type="button" onClick={onOpenAgentsTab} className="chv-link">
                  Agents
                </button>
                .
              </p>
            )}
          </>
        ) : (
          /* Setup view: instructions and quick-connect controls for the selected assistant */
          <>
            {connectedForTab.length > 0 && (
              <div className="aqc-back">
                <button
                  type="button"
                  onClick={() => setConnectingMore(false)}
                  className="cmp-btn cmp-btn-ghost agv-btn"
                >
                  <ArrowLeft className="agv-ic" aria-hidden="true" />
                  Back to connected ({connectedForTab.length})
                </button>
              </div>
            )}

            <div className="aqc-panel-head">
              <SkillBrandBadge preset={selectedPreset} />
              <div className="aqc-panel-title">
                <b>{selectedPreset.name}</b>
                <span>
                  {selectedPreset.authLabel}
                  {selectedPreset.financeIsolated ? ' · kept apart from other agents' : ''}
                </span>
              </div>
            </div>
            <p className="agv-body">{selectedPreset.roleSummary}</p>

            <p className="agv-note">
              Channels: {selectedPreset.channels.join(', ')}
              {!selectedPreset.hasFinanceAccess && (
                <>
                  <br />
                  <Lock className="agv-ic-xs aqc-inline-lock" aria-hidden="true" />
                  #local-private is never shared with this agent.
                </>
              )}
            </p>

            {selectedPreset.authMode === 'oauth' ? (
              <div className="agv-url">
                <div className="agv-url-text">
                  <span className="agv-label">MCP address. Signs in with OAuth, no key needed</span>
                  <code className="agv-mono">{mcpEndpoint}</code>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(mcpEndpoint, 'mcp')}
                  className="cmp-btn agv-btn"
                  aria-label={copiedType === 'mcp' ? 'MCP address copied' : 'Copy MCP address'}
                >
                  {copiedType === 'mcp' ? (
                    <Check className="agv-ic agv-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="agv-ic" aria-hidden="true" />
                  )}
                  {copiedType === 'mcp' ? 'Copied' : 'Copy'}
                </button>
              </div>
            ) : (
              <div className="agv-block">
                <b className="agv-block-title">Agent key</b>
                <p className="agv-note">
                  Make a key locked to these channels, or paste one you have. It goes into the
                  prompt when you copy it.
                </p>
                <input
                  type="password"
                  value={currentApiKey}
                  onChange={(e) =>
                    setApiKeysByPreset((prev) => ({
                      ...prev,
                      [selectedPreset.id]: e.target.value,
                    }))
                  }
                  placeholder="Paste a key (optional)"
                  aria-label={`Key for ${selectedPreset.shortName}`}
                  autoComplete="off"
                  className="arc-input agv-input agv-mono-input"
                />
                {onCreateAgent && (
                  <div className="agv-acts">
                    <button
                      type="button"
                      disabled={generatingKey}
                      onClick={() => void handleGenerateScopedKey()}
                      className="cmp-btn agv-btn"
                    >
                      <KeyRound className="agv-ic" aria-hidden="true" />
                      {generatingKey
                        ? 'Making a key...'
                        : currentApiKey
                          ? 'Make another key'
                          : `Make a key for ${selectedPreset.shortName}`}
                    </button>
                  </div>
                )}
                {currentApiKey && (
                  <p className="agv-note agv-ok">Key ready. It is included when you copy the prompt.</p>
                )}
                {keyError && <p className="agv-error">{keyError}</p>}
              </div>
            )}

            <ol className="aqc-steps">
              {selectedPreset.quickSteps.map((step, idx) => (
                <li key={idx}>
                  <span className="aqc-step-n agv-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <div className="agv-acts">
              <button
                type="button"
                onClick={() => void copyText(setupPrompt, 'prompt')}
                className="cmp-btn cmp-btn-go agv-btn"
              >
                {copiedType === 'prompt' ? (
                  <Check className="agv-ic" aria-hidden="true" />
                ) : (
                  <Copy className="agv-ic" aria-hidden="true" />
                )}
                {copiedType === 'prompt'
                  ? `Copied. Paste it into ${selectedPreset.shortName}`
                  : `Copy prompt for ${selectedPreset.shortName}`}
              </button>
              <button
                type="button"
                onClick={() => void copyText(urlPrompt, 'url')}
                className="cmp-btn agv-btn"
                title={`Copies a short prompt that points to ${hostedSkillUrl}`}
              >
                {copiedType === 'url' ? (
                  <Check className="agv-ic agv-ok" aria-hidden="true" />
                ) : (
                  <Link2 className="agv-ic" aria-hidden="true" />
                )}
                {copiedType === 'url' ? 'Link prompt copied' : 'Copy link prompt'}
              </button>
              <button
                type="button"
                onClick={handleDownloadSkill}
                className="cmp-btn cmp-btn-ghost agv-btn"
                title={`Download ${selectedPreset.filename}`}
              >
                <Download className="agv-ic" aria-hidden="true" />
                Download skill file
              </button>
            </div>

            <div className="aqc-preview">
              <button
                type="button"
                aria-expanded={showPreview}
                aria-controls="aqc-preview-body"
                onClick={() => setShowPreview((v) => !v)}
                className="cmp-btn cmp-btn-ghost agv-btn"
              >
                {showPreview ? 'Hide the full prompt' : 'Show the full prompt'}
                {showPreview ? (
                  <ChevronUp className="agv-ic" aria-hidden="true" />
                ) : (
                  <ChevronDown className="agv-ic" aria-hidden="true" />
                )}
              </button>

              {showPreview && (
                <div id="aqc-preview-body" className="agv-form">
                  <p className="agv-note">
                    Skill file online: <code className="agv-mono-inline">{hostedSkillUrl}</code>
                  </p>
                  <div className="agv-acts">
                    <button
                      type="button"
                      onClick={() => void copyText(hydratedSkill, 'skill')}
                      className="cmp-btn agv-btn"
                    >
                      {copiedType === 'skill' ? (
                        <Check className="agv-ic agv-ok" aria-hidden="true" />
                      ) : (
                        <Copy className="agv-ic" aria-hidden="true" />
                      )}
                      {copiedType === 'skill' ? 'Skill file copied' : 'Copy only the skill file'}
                    </button>
                  </div>
                  <pre className="agv-pre">{setupPrompt}</pre>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
};
