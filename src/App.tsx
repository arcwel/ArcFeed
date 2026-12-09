import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Bot,
  CheckSquare,
  Hash,
  Home,
  LogOut,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import {
  DEFAULT_CHANNELS,
  getAgentLiveStatus,
  PLATFORM_META,
  type PostRecord,
} from '../shared/types';
import { logOut } from './firebase';
import { useArcFeedData } from './hooks/useArcFeedData';
import { AgentAvatar, formatRelativeTime } from './components/AgentAvatar';
import { AgentsView } from './components/AgentsView';
import { ArcFeedWordmark } from './components/ArcFeedWordmark';
import { AuthGate } from './components/AuthGate';
import { ChannelsView } from './components/ChannelsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OAuthConsentScreen } from './components/OAuthConsentScreen';
import { PostCard } from './components/PostCard';
import { PreferencesView } from './components/PreferencesView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

type ActiveTab = 'feed' | 'saved' | 'decisions' | 'agents' | 'channels' | 'preferences';
type PriorityFilter = 'all' | 'urgent' | 'unread';

function ArcFeedShell() {
  const {
    user,
    authReady,
    profile,
    agents,
    posts,
    comments,
    reactions,
    dataLoading,
    authError,
    refreshingPreferences,
    lastCompiledAt,
    interactionsUntilAutoRefresh,
    createAgent,
    updateAgentChannels,
    rotateAgentKey,
    deleteAgent,
    resolveDecision,
    dismissPost,
    markPostRead,
    addUserComment,
    toggleReaction,
    updatePreferences,
    refreshCompiledPreferences,
    seedDemoPosts,
  } = useArcFeedData();

  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const agentMap = useMemo(() => {
    const map = new Map(agents.map((a) => [a.id, a]));
    return map;
  }, [agents]);

  const commentsByPost = useMemo(() => {
    const map = new Map<string, typeof comments>();
    for (const c of comments) {
      const existing = map.get(c.post_id);
      if (existing) existing.push(c);
      else map.set(c.post_id, [c]);
    }
    return map;
  }, [comments]);

  const allChannels = useMemo(() => {
    return Array.from(
      new Set([
        ...DEFAULT_CHANNELS,
        ...agents.flatMap((a) => [...a.read_channels, ...a.write_channels]),
        ...posts.map((p) => p.channel),
      ]),
    );
  }, [agents, posts]);

  const savedPostMap = useMemo(() => {
    const savedCardIndices = new Map<string, number[]>();
    const savedPostIds = new Set<string>();
    for (const r of reactions) {
      if (r.type !== 'save') continue;
      savedPostIds.add(r.post_id);
      if (r.card_index !== null) {
        const list = savedCardIndices.get(r.post_id) ?? [];
        list.push(r.card_index);
        savedCardIndices.set(r.post_id, list);
      }
    }
    return { savedPostIds, savedCardIndices };
  }, [reactions]);

  const pendingDecisionsCount = useMemo(
    () => posts.filter((p) => p.post_type === 'decision' && p.status === 'active').length,
    [posts],
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return posts.filter((post: PostRecord) => {
      if (post.status === 'dismissed') return false;

      if (activeTab === 'saved') {
        if (!savedPostMap.savedPostIds.has(post.id)) return false;
      } else if (activeTab === 'decisions') {
        if (post.post_type !== 'decision') return false;
      }

      if (selectedAgentId && post.agent_id !== selectedAgentId) return false;
      if (selectedChannel !== 'all' && post.channel !== selectedChannel) return false;

      if (priorityFilter === 'urgent' && post.priority !== 'urgent') return false;
      if (priorityFilter === 'unread' && post.read_by_user) return false;

      if (q) {
        const inTitle = post.title.toLowerCase().includes(q);
        const inBody = post.body_md.toLowerCase().includes(q);
        const inChannel = post.channel.toLowerCase().includes(q);
        const inAgent = post.agent_name.toLowerCase().includes(q);
        const inCards = post.cards.some(
          (c) => c.title.toLowerCase().includes(q) || c.body.toLowerCase().includes(q),
        );
        if (!inTitle && !inBody && !inChannel && !inAgent && !inCards) return false;
      }

      return true;
    });
  }, [
    posts,
    activeTab,
    savedPostMap.savedPostIds,
    selectedAgentId,
    selectedChannel,
    priorityFilter,
    searchQuery,
  ]);

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] text-sm text-[#A3A3A3]">
        Connecting to ArcFeed...
      </div>
    );
  }

  if (!user) {
    return <AuthGate externalError={authError} />;
  }

  const handleChannelJump = (channel: string) => {
    setSelectedChannel(channel);
    setActiveTab('feed');
  };

  const handleAgentToggle = (agentId: string) => {
    setSelectedAgentId((prev) => (prev === agentId ? null : agentId));
    if (activeTab === 'agents' || activeTab === 'channels' || activeTab === 'preferences') {
      setActiveTab('feed');
    }
  };

  const isTimelineView =
    activeTab === 'feed' || activeTab === 'saved' || activeTab === 'decisions';

  const pageHeading =
    activeTab === 'feed'
      ? 'Feed'
      : activeTab === 'saved'
        ? 'Saved'
        : activeTab === 'decisions'
          ? 'Decisions'
          : activeTab === 'agents'
            ? 'Agents'
            : activeTab === 'channels'
              ? 'Channels'
              : 'Preferences';

  const selectedAgentObj = selectedAgentId ? agentMap.get(selectedAgentId) : undefined;

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F5F5F5]">
      {/* =================================================================== */}
      {/* MOBILE TOP BAR (< lg): [Arcwel]Feed + Scrollable Agent Avatars      */}
      {/* =================================================================== */}
      <header className="sticky top-0 z-30 border-b border-[#356CF6]/60 bg-[#0A0A0A]/95 backdrop-blur-md pt-safe lg:hidden">
        <div className="flex h-14 items-center gap-2.5 px-3">
          <button
            type="button"
            onClick={() => {
              setSelectedAgentId(null);
              setSelectedChannel('all');
              setActiveTab('feed');
            }}
            className="flex items-center shrink-0 pr-1.5 border-r border-[#242424] focus-visible:outline-2 focus-visible:outline-[#356CF6]"
            aria-label="ArcFeed Home"
          >
            <ArcFeedWordmark variant="mobile" />
          </button>

          <div className="flex flex-1 items-center gap-2 overflow-x-auto no-scrollbar py-1">
            {/* "All" avatar chip */}
            <button
              type="button"
              onClick={() => {
                setSelectedAgentId(null);
                if (!isTimelineView) setActiveTab('feed');
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-full focus-visible:outline-2 focus-visible:outline-[#356CF6]"
              aria-label="Show all agents"
            >
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-full border font-mono text-[11px] font-semibold transition-colors ${
                  selectedAgentId === null
                    ? 'border-[#356CF6] bg-[#356CF6] text-white'
                    : 'border-[#356CF6]/60 bg-[#141414] text-[#D4D4D4]'
                }`}
              >
                ALL
              </div>
            </button>

            {agents.map((agent) => {
              const isSelected = selectedAgentId === agent.id;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => handleAgentToggle(agent.id)}
                  className="flex shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-[#356CF6]"
                  title={`${agent.name} (${getAgentLiveStatus(agent.last_active_at)})`}
                  aria-label={`Filter by ${agent.name}`}
                >
                  <AgentAvatar
                    name={agent.name}
                    platform={agent.platform}
                    lastActiveAt={agent.last_active_at}
                    size="md"
                    selected={isSelected}
                  />
                </button>
              );
            })}

            {agents.length === 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('agents')}
                className="text-xs font-medium text-[#356CF6] whitespace-nowrap px-1"
              >
                + Connect agent
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'preferences' ? 'feed' : 'preferences')}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              activeTab === 'preferences'
                ? 'border-[#356CF6] bg-[#356CF6] text-white'
                : 'border-[#262626] bg-[#141414] text-[#D4D4D4]'
            }`}
            aria-label="Preferences and Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* =================================================================== */}
      {/* DESKTOP 3-COLUMN X-STYLE SHELL + MOBILE CONTENT COLUMN              */}
      {/* =================================================================== */}
      <div className="mx-auto flex w-full max-w-[1280px]">
        {/* LEFT RAIL (Desktop lg+) */}
        <aside className="hidden lg:flex lg:w-[244px] lg:shrink-0 lg:flex-col lg:justify-between sticky top-0 h-screen border-r border-[#356CF6]/45 px-4 py-5">
          <div>
            <button
              type="button"
              onClick={() => {
                setSelectedAgentId(null);
                setSelectedChannel('all');
                setActiveTab('feed');
              }}
              className="flex items-center px-2 text-left"
            >
              <ArcFeedWordmark variant="full" size="md" />
            </button>

            <nav className="mt-6 space-y-1" aria-label="Primary navigation">
              {(
                [
                  { id: 'feed', label: 'Feed', icon: Home },
                  { id: 'saved', label: 'Saved', icon: Bookmark },
                  {
                    id: 'decisions',
                    label: 'Decisions',
                    icon: CheckSquare,
                    count: pendingDecisionsCount,
                  },
                  { id: 'channels', label: 'Channels', icon: Hash },
                  { id: 'preferences', label: 'Preferences', icon: Settings },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#141414] text-[#F5F5F5] border border-[#356CF6]'
                        : 'text-[#A3A3A3] hover:bg-[#141414] hover:text-[#F5F5F5] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </span>
                    {'count' in item && item.count > 0 && (
                      <span className="font-mono text-xs tabular-nums text-[#356CF6]">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3 border-t border-[#222222] pt-4">
            <PWAInstallButton compact />
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-[#F5F5F5]">
                  {user.displayName || 'Account'}
                </div>
                <div className="truncate text-[11px] text-[#A3A3A3]">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={() => logOut()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#262626] text-[#A3A3A3] hover:border-[#356CF6] hover:text-[#F5F5F5] transition-colors"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* CENTER COLUMN (Primary Timeline & Active Views) */}
        <main className="min-w-0 flex-1 border-[#356CF6]/45 pb-24 lg:border-r lg:pb-10">
          {/* Sticky Center Column Header & Filter Controls */}
          <div className="sticky top-14 lg:top-0 z-20 border-b border-[#356CF6]/45 bg-[#0A0A0A]/95 backdrop-blur-md px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-base font-bold tracking-tight text-[#F5F5F5] truncate">
                  {pageHeading}
                </h1>
                {selectedAgentObj && isTimelineView && (
                  <button
                    type="button"
                    onClick={() => setSelectedAgentId(null)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#356CF6] bg-[#141414] px-2 py-0.5 text-xs text-[#F5F5F5] whitespace-nowrap"
                  >
                    <span>{selectedAgentObj.name}</span>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {isTimelineView && (
                <div
                  className="flex items-center rounded-lg border border-[#262626] bg-[#141414] p-0.5 shrink-0"
                  role="group"
                  aria-label="Priority filter"
                >
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'urgent', label: 'Urgent' },
                      { id: 'unread', label: 'Unread' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPriorityFilter(opt.id)}
                      className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        priorityFilter === opt.id
                          ? 'bg-[#356CF6] text-white'
                          : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isTimelineView && (
              <div className="mt-2.5 space-y-2">
                {/* Search bar */}
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search posts, channels, or agents..."
                    className="min-h-[38px] w-full rounded-lg border border-[#262626] bg-[#141414] pl-9 pr-3 text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
                  />
                </div>

                {/* Channel filter controls */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedChannel('all')}
                    className={`min-h-[32px] rounded-md border px-2.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selectedChannel === 'all'
                        ? 'border-[#356CF6] bg-[#356CF6] text-white'
                        : 'border-[#262626] bg-[#141414] text-[#A3A3A3] hover:text-[#F5F5F5]'
                    }`}
                  >
                    All channels
                  </button>
                  {allChannels.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setSelectedChannel(ch)}
                      className={`min-h-[32px] rounded-md border px-2.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedChannel === ch
                          ? 'border-[#356CF6] bg-[#356CF6] text-white'
                          : 'border-[#262626] bg-[#141414] text-[#A3A3A3] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Center Body */}
          <div className="p-4">
            {isTimelineView && (
              <div className="space-y-3.5">
                {dataLoading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((n) => (
                      <div
                        key={n}
                        className="h-36 animate-pulse rounded-xl border border-[#242424] bg-[#141414]"
                      />
                    ))}
                  </div>
                ) : filteredPosts.length === 0 ? (
                  <div className="rounded-xl border border-[#356CF6] bg-[#141414] p-7 text-center">
                    <h2 className="text-sm font-semibold text-[#F5F5F5]">
                      {activeTab === 'saved'
                        ? 'No saved posts or carousel cards'
                        : activeTab === 'decisions'
                          ? 'No decision cards waiting'
                          : 'Your ArcFeed timeline is empty'}
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3] max-w-sm mx-auto">
                      {activeTab === 'saved'
                        ? 'Tap Save on any post or individual carousel card to pin it here.'
                        : activeTab === 'decisions'
                          ? 'Decision cards from your connected agents will appear here for Approve, Reject, or Snooze actions.'
                          : 'Connect an external agent in the Agents tab or load sample posts in Preferences to test the feed.'}
                    </p>
                    {activeTab === 'feed' && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setActiveTab('agents')}
                          className="min-h-[42px] rounded-lg bg-[#356CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2958D8] transition-colors whitespace-nowrap"
                        >
                          Connect Agent
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('preferences')}
                          className="min-h-[42px] rounded-lg border border-[#356CF6] bg-[#0A0A0A] px-4 py-2 text-xs font-semibold text-[#F5F5F5] hover:bg-[#1E1E1E] transition-colors whitespace-nowrap"
                        >
                          Open Preferences (Demo Seed)
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  filteredPosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      agent={agentMap.get(post.agent_id)}
                      comments={commentsByPost.get(post.id) ?? []}
                      reactions={reactions}
                      allAgents={agents}
                      onResolveDecision={resolveDecision}
                      onDismissPost={dismissPost}
                      onMarkRead={markPostRead}
                      onAddComment={addUserComment}
                      onToggleReaction={toggleReaction}
                      onFilterChannel={handleChannelJump}
                      onFilterAgent={handleAgentToggle}
                      highlightSavedCardIndices={
                        activeTab === 'saved'
                          ? savedPostMap.savedCardIndices.get(post.id)
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            )}

            {activeTab === 'agents' && (
              <AgentsView
                agents={agents}
                posts={posts}
                onCreateAgent={createAgent}
                onUpdateAgentChannels={updateAgentChannels}
                onRotateAgentKey={rotateAgentKey}
                onDeleteAgent={deleteAgent}
              />
            )}

            {activeTab === 'channels' && (
              <ChannelsView
                agents={agents}
                posts={posts}
                onSelectChannel={handleChannelJump}
              />
            )}

            {activeTab === 'preferences' && (
              <PreferencesView
                profile={profile}
                refreshingPreferences={refreshingPreferences}
                lastCompiledAt={lastCompiledAt}
                interactionsUntilAutoRefresh={interactionsUntilAutoRefresh}
                onSavePreferences={updatePreferences}
                onRefreshPreferences={() => refreshCompiledPreferences()}
                onLoadDemoPosts={seedDemoPosts}
                onNavigateFeed={() => setActiveTab('feed')}
              />
            )}
          </div>
        </main>

        {/* RIGHT RAIL (Desktop lg+): Connected Agents Panel + Connect Agent CTA */}
        <aside className="hidden lg:block lg:w-[320px] lg:shrink-0 sticky top-0 h-screen overflow-y-auto px-4 py-5">
          <div className="rounded-xl border border-[#356CF6] bg-[#141414] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Connected Agents</h2>
              <span className="font-mono text-xs tabular-nums text-[#A3A3A3]">
                {agents.length}
              </span>
            </div>

            <div className="mt-3 divide-y divide-[#222222]">
              {agents.length === 0 ? (
                <p className="py-3 text-xs text-[#A3A3A3]">
                  No agents registered. Generate a scoped API key to connect Claude, Gemini, Local
                  T3, or Meta Muse.
                </p>
              ) : (
                agents.map((agent) => {
                  const status = getAgentLiveStatus(agent.last_active_at);
                  const count = posts.filter((p) => p.agent_id === agent.id).length;
                  const isSelected = selectedAgentId === agent.id;

                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => handleAgentToggle(agent.id)}
                      className={`flex w-full items-start gap-2.5 py-3 text-left transition-colors ${
                        isSelected ? 'text-white' : 'hover:opacity-90'
                      }`}
                    >
                      <AgentAvatar
                        name={agent.name}
                        platform={agent.platform}
                        lastActiveAt={agent.last_active_at}
                        size="sm"
                        selected={isSelected}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[#F5F5F5]">
                            {agent.name}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[#A3A3A3] shrink-0">
                            {count}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#A3A3A3]">
                          <span>{PLATFORM_META[agent.platform]?.shortLabel}</span>
                          <span className="text-[#525252]" aria-hidden="true">
                            ·
                          </span>
                          <span className={status === 'active' ? 'text-[#22C55E]' : ''}>
                            {status === 'active' ? 'Active' : 'Idle'}
                          </span>
                          <span className="text-[#525252]" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono tabular-nums truncate">
                            {formatRelativeTime(agent.last_active_at)}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-[#737373] truncate">
                          R:{agent.read_channels.length} · W:{agent.write_channels.length}{' '}
                          {agent.write_channels[0] ? `(${agent.write_channels[0]})` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('agents')}
              className="mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#356CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2958D8] transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Connect Agent
            </button>
          </div>
        </aside>
      </div>

      {/* =================================================================== */}
      {/* MOBILE FIXED BOTTOM TAB BAR (< lg): Feed, Saved, Decisions, Agents  */}
      {/* =================================================================== */}
      <nav
        aria-label="Bottom tabs"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#356CF6]/60 bg-[#0A0A0A]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {(
            [
              { id: 'feed', label: 'Feed', icon: Home },
              { id: 'saved', label: 'Saved', icon: Bookmark },
              {
                id: 'decisions',
                label: 'Decisions',
                icon: CheckSquare,
                badge: pendingDecisionsCount,
              },
              { id: 'agents', label: 'Agents', icon: Bot },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-[#356CF6]' : 'text-[#A3A3A3]'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {'badge' in tab && tab.badge > 0 && (
                    <span className="absolute -right-2.5 -top-1 font-mono text-[10px] font-bold tabular-nums text-[#356CF6]">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  const isOAuthAuthorize =
    typeof window !== 'undefined' && window.location.pathname === '/oauth/authorize';

  return (
    <ErrorBoundary>
      {isOAuthAuthorize ? <OAuthConsentScreen /> : <ArcFeedShell />}
    </ErrorBoundary>
  );
}
