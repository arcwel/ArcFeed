import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Database,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  MAIN_CHANNEL,
  PRIVATE_CHANNELS,
  SAVED_CHANNEL,
  getAgentLiveStatus,
  PLATFORM_META,
  type PostRecord,
} from '../shared/types';
import { logOut } from './firebase';
import { useArcFeedData } from './hooks/useArcFeedData';
import { useFeedNotifications } from './hooks/useFeedNotifications';
import {
  dismissNotificationBanner,
  isNotificationBannerDismissed,
  type FeedNotificationItem,
  type NotificationNavPayload,
} from './lib/notifications';
import {
  getCustomBotAvatars,
  persistCustomBotAvatars,
  processBotAvatarFile,
  useUiLayout,
} from './lib/uiTheme';
import { AgentAvatar, formatRelativeTime } from './components/AgentAvatar';
import { ArcFeedWordmark } from './components/ArcFeedWordmark';
import {
  AgentsIcon,
  CameraUploadIcon,
  ChannelsIcon,
  ChatIcon,
  ComposeCardIcon,
  DecisionsIcon,
  FeedIcon,
  LockDuotoneIcon,
  SavedIcon,
  SettingsIcon,
} from './components/ArcIcons';
import { AuthGate } from './components/AuthGate';
import { CardComposerModal } from './components/CardComposerModal';
import type { PromoteToCardDraft } from './components/DirectChatView';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  NewPostsBanner,
  NotificationCenterModal,
  NotificationToastStack,
} from './components/NotificationCenter';
import { PostCard } from './components/PostCard';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

const DirectChatView = lazy(() =>
  import('./components/DirectChatView').then((m) => ({ default: m.DirectChatView })),
);
const AgentsView = lazy(() =>
  import('./components/AgentsView').then((m) => ({ default: m.AgentsView })),
);
const ChannelsView = lazy(() =>
  import('./components/ChannelsView').then((m) => ({ default: m.ChannelsView })),
);
const PreferencesView = lazy(() =>
  import('./components/PreferencesView').then((m) => ({ default: m.PreferencesView })),
);
const TalkToFeedDrawer = lazy(() =>
  import('./components/TalkToFeedDrawer').then((m) => ({ default: m.TalkToFeedDrawer })),
);
const OAuthConsentScreen = lazy(() =>
  import('./components/OAuthConsentScreen').then((m) => ({ default: m.OAuthConsentScreen })),
);

type ActiveTab = 'feed' | 'chat' | 'decisions' | 'agents' | 'channels' | 'preferences';
type PriorityFilter = 'all' | 'urgent' | 'unread';

function ArcFeedShell() {
  const {
    user,
    authReady,
    authError,
    profile,
    voiceSettings,
    agents,
    activeChannels,
    closedChannels,
    channelMeta,
    posts,
    comments,
    reactions,
    directChats,
    issueReports,
    dataLoading,
    refreshingPreferences,
    lastCompiledAt,
    interactionsUntilAutoRefresh,
    isRefreshing,
    refreshFeed,
    createAgent,
    updateAgentChannels,
    rotateAgentKey,
    deleteAgent,
    createChannel,
    reopenChannel,
    closeOrDeleteChannel,
    setChannelAgentAccess,
    createUserPost,
    unsavePostCompletely,
    resolveDecision,
    dismissPost,
    markPostRead,
    addUserComment,
    toggleReaction,
    createDirectChat,
    renameDirectChat,
    archiveDirectChat,
    deleteDirectChat,
    markChatMessagePromoted,
    createUserIssueReport,
    toggleIssueReportStatus,
    deleteIssueReport,
    updatePreferences,
    updateVoiceSettings,
    updateAccessControl,
    refreshCompiledPreferences,
    seedDemoPosts,
  } = useArcFeedData();

  const handleOpenNotificationRef = useRef<(payload: NotificationNavPayload) => void>(() => {});

  const {
    prefs: feedSyncPrefs,
    updatePrefs: updateFeedSyncPrefs,
    visiblePosts,
    queuedNewCount,
    flushAndRefresh,
    notifications,
    unreadNotificationCount,
    activeToasts,
    dismissToast,
    markNotificationRead,
    markAllNotificationsRead,
    clearNotifications,
    browserPermission,
    enableBrowserNotifications,
    sendTestNotification,
  } = useFeedNotifications({
    userId: user?.uid ?? null,
    dataLoading,
    posts,
    comments,
    quietHours: profile?.quiet_hours,
    onRefreshFeed: refreshFeed,
    onOpenNotification: (payload) => handleOpenNotificationRef.current(payload),
  });

  const { uiLayout, isBento, setUiLayout } = useUiLayout();

  const [customAvatars, setCustomAvatars] = useState<Record<string, string>>({});
  const [avatarUploadError, setAvatarUploadError] = useState<string | null>(null);
  const uploadTargetAgentRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [voiceDisconnectSignal, setVoiceDisconnectSignal] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifyBannerDismissed, setNotifyBannerDismissed] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerDraft, setComposerDraft] = useState<PromoteToCardDraft | null>(null);
  const [focusedPost, setFocusedPost] = useState<{
    postId: string;
    openThread: boolean;
    nonce: number;
  } | null>(null);

  const openComposer = (draft?: PromoteToCardDraft | null) => {
    setComposerDraft(draft ?? null);
    setComposerOpen(true);
  };

  // Load user-scoped custom bot avatars & notification banner dismissal
  useEffect(() => {
    setCustomAvatars(getCustomBotAvatars(user?.uid));
    setNotifyBannerDismissed(isNotificationBannerDismissed(user?.uid));
  }, [user?.uid]);

  const handleRequestBotAvatarUpload = (agentId: string) => {
    uploadTargetAgentRef.current = agentId;
    setAvatarUploadError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleBotAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadTargetAgentRef.current;
    if (!file || !targetId || !user) return;
    try {
      const dataUrl = await processBotAvatarFile(file);
      setCustomAvatars((prev) => {
        const next = { ...prev, [targetId]: dataUrl };
        return persistCustomBotAvatars(user.uid, next);
      });
      setAvatarUploadError(null);
    } catch (err) {
      setAvatarUploadError(err instanceof Error ? err.message : 'Unable to upload bot image.');
    }
  };

  const handleResetBotAvatar = (agentId: string) => {
    if (!user) return;
    setCustomAvatars((prev) => {
      const next = { ...prev };
      delete next[agentId];
      return persistCustomBotAvatars(user.uid, next);
    });
  };

  const agentMap = useMemo(() => {
    return new Map(agents.map((a) => [a.id, a]));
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

  const allChannels = activeChannels;

  // Reset selectedChannel to #main if the currently filtered channel was closed or deleted (preserve #saved)
  useEffect(() => {
    if (
      selectedChannel !== 'all' &&
      selectedChannel !== SAVED_CHANNEL &&
      !activeChannels.includes(selectedChannel)
    ) {
      setSelectedChannel(MAIN_CHANNEL);
    }
  }, [activeChannels, selectedChannel]);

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

  const unreadPostsCount = useMemo(
    () => posts.filter((p) => p.status !== 'dismissed' && !p.read_by_user).length,
    [posts],
  );

  const isSavedChannel = selectedChannel === SAVED_CHANNEL;

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return visiblePosts.filter((post: PostRecord) => {
      if (post.status === 'dismissed') return false;

      if (activeTab === 'decisions') {
        if (post.post_type !== 'decision') return false;
      }

      if (selectedChannel === SAVED_CHANNEL) {
        if (!savedPostMap.savedPostIds.has(post.id)) return false;
      } else if (selectedChannel !== 'all' && post.channel !== selectedChannel) {
        return false;
      }

      if (selectedAgentId && post.agent_id !== selectedAgentId) return false;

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
    visiblePosts,
    activeTab,
    savedPostMap.savedPostIds,
    selectedAgentId,
    selectedChannel,
    priorityFilter,
    searchQuery,
  ]);

  const handleSelectNotification = (
    item: Pick<FeedNotificationItem, 'id' | 'kind' | 'channel'> & { postId?: string },
  ) => {
    if (item.id) markNotificationRead(item.id);
    setNotificationsOpen(false);
    void flushAndRefresh();
    setSelectedAgentId(null);
    setSearchQuery('');
    setPriorityFilter('all');

    const targetPostId = item.postId?.trim() || '';
    if (targetPostId) {
      // Switch to Feed with all channels visible so the target card is guaranteed to mount
      setSelectedChannel('all');
      setActiveTab('feed');
      setFocusedPost({
        postId: targetPostId,
        openThread: item.kind === 'comment',
        nonce: Date.now(),
      });
      const targetPost = posts.find((p) => p.id === targetPostId);
      if (targetPost && !targetPost.read_by_user) {
        void markPostRead(targetPost, true);
      }
      return;
    }

    if (item.kind === 'decision') {
      setSelectedChannel('all');
      setActiveTab('decisions');
    } else {
      setSelectedChannel(
        item.channel && activeChannels.includes(item.channel) ? item.channel : 'all',
      );
      setActiveTab('feed');
    }
  };

  // Scroll smoothly directly to the notification's target PostCard and clear highlight after a few seconds
  useEffect(() => {
    if (!focusedPost) return;
    let cancelled = false;
    let attempts = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const tryScroll = () => {
      if (cancelled) return;
      const selector = `[data-post-id="${focusedPost.postId.replace(/"/g, '\\"')}"]`;
      const el = document.querySelector<HTMLElement>(selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      attempts += 1;
      if (attempts < 16) {
        retryTimer = setTimeout(tryScroll, 80);
      }
    };

    const rafId = window.requestAnimationFrame(tryScroll);
    const clearTimer = setTimeout(() => {
      if (!cancelled) {
        setFocusedPost((curr) => (curr && curr.nonce === focusedPost.nonce ? null : curr));
      }
    }, 4200);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (retryTimer) clearTimeout(retryTimer);
      clearTimeout(clearTimer);
    };
  }, [focusedPost, filteredPosts.length, activeTab]);

  handleOpenNotificationRef.current = (payload: NotificationNavPayload) => {
    handleSelectNotification({
      id: payload.id ?? '',
      kind: payload.kind ?? 'post',
      channel: payload.channel ?? 'all',
      postId: payload.postId ?? '',
    });
  };

  if (!authReady) {
    return (
      <div
        data-layout={uiLayout}
        className={`flex min-h-screen items-center justify-center text-sm text-[var(--text-secondary)] ${
          isBento ? 'bento-spatial-bg' : 'slate-workbench-bg'
        }`}
      >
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
    if (
      activeTab === 'agents' ||
      activeTab === 'channels' ||
      activeTab === 'preferences' ||
      activeTab === 'chat'
    ) {
      setActiveTab('feed');
    }
  };

  const isChannelPrivate = (ch: string) =>
    channelMeta[ch]?.is_private ?? PRIVATE_CHANNELS.has(ch);

  const isTimelineView = activeTab === 'feed' || activeTab === 'decisions';
  const isChatView = activeTab === 'chat';

  const pageHeading =
    activeTab === 'feed'
      ? isSavedChannel
        ? '#saved'
        : 'Feed'
      : activeTab === 'chat'
        ? 'Direct Chat'
        : activeTab === 'decisions'
          ? 'Decisions'
          : activeTab === 'agents'
            ? 'Agents'
            : activeTab === 'channels'
              ? 'Channels'
              : 'Settings';

  const selectedAgentObj = selectedAgentId ? agentMap.get(selectedAgentId) : undefined;

  const navItems = [
    { id: 'feed', label: 'Feed', icon: FeedIcon },
    { id: 'chat', label: 'Chat', icon: ChatIcon },
    {
      id: 'decisions',
      label: 'Decisions',
      icon: DecisionsIcon,
      count: pendingDecisionsCount,
    },
    { id: 'channels', label: 'Channels', icon: ChannelsIcon },
    { id: 'agents', label: 'Agents', icon: AgentsIcon },
    { id: 'preferences', label: 'Settings', icon: SettingsIcon },
  ] as const;

  // Connected Agents right-rail panel adapts completely between Bento Spatial and Studio Slate
  const connectedAgentsCard = isBento ? (
    <div className="space-y-4">
      {/* Bento Modular Pulse Tiles */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveTab('decisions')}
          className="arc-card arc-card-interactive p-3 text-left"
        >
          <div className="font-mono text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {pendingDecisionsCount}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">Pending</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setPriorityFilter('unread');
            setActiveTab('feed');
          }}
          className="arc-card arc-card-interactive p-3 text-left"
        >
          <div className="font-mono text-lg font-bold tabular-nums text-[var(--accent)]">
            {unreadPostsCount}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">Unread</div>
        </button>
        <button
          type="button"
          onClick={() => handleChannelJump(SAVED_CHANNEL)}
          className="arc-card arc-card-interactive p-3 text-left"
        >
          <div className="font-mono text-lg font-bold tabular-nums text-amber-300">
            {savedPostMap.savedPostIds.size}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">#saved</div>
        </button>
      </div>

      {/* Bento Floating Connected Agents Tile */}
      <div className="arc-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">Connected Agents</h2>
          <span className="font-mono text-[11px] tabular-nums text-emerald-400">
            {agents.length} active
          </span>
        </div>
        <p className="mt-1 text-[11px] text-[var(--text-muted)]">
          Tap any bot avatar to upload a custom image.
        </p>

        <div className="mt-3 space-y-1.5">
          {agents.length === 0 ? (
            <p className="py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              No agents registered yet. Connect Claude, Gemini, Local T3, or Meta Muse.
            </p>
          ) : (
            agents.map((agent) => {
              const status = getAgentLiveStatus(agent.last_active_at);
              const count = posts.filter((p) => p.agent_id === agent.id).length;
              const isSelected = selectedAgentId === agent.id;
              const hasCustomPhoto = Boolean(customAvatars[agent.id]);

              return (
                <div
                  key={agent.id}
                  className={`group flex items-center gap-2.5 rounded-xl border p-2 transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                      : 'border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <AgentAvatar
                    name={agent.name}
                    platform={agent.platform}
                    lastActiveAt={agent.last_active_at}
                    customAvatarUrl={customAvatars[agent.id]}
                    size="sm"
                    selected={isSelected}
                    onUploadClick={() => handleRequestBotAvatarUpload(agent.id)}
                  />
                  <button
                    type="button"
                    onClick={() => handleAgentToggle(agent.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {agent.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                        {count}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                      <span>{PLATFORM_META[agent.platform]?.shortLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className={status === 'active' ? 'text-emerald-400' : ''}>
                        {formatRelativeTime(agent.last_active_at)}
                      </span>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {hasCustomPhoto && (
                      <button
                        type="button"
                        onClick={() => handleResetBotAvatar(agent.id)}
                        title="Restore default logo"
                        aria-label={`Restore default logo for ${agent.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--text-primary)] transition-colors"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRequestBotAvatarUpload(agent.id)}
                      title={`Upload custom photo for ${agent.name}`}
                      aria-label={`Upload custom photo for ${agent.name}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--text-primary)] transition-colors"
                    >
                      <CameraUploadIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('agents')}
          className="arc-btn-primary mt-3.5 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          Connect Agent
        </button>
      </div>
    </div>
  ) : (
    /* STUDIO SLATE INSPECTOR PANEL: Structured banded slate surface */
    <div className="space-y-4">
      <div className="arc-card overflow-hidden">
        <div className="slate-card-header flex items-center justify-between px-3.5 py-2.5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Workspace Telemetry
          </span>
          <span className="font-mono text-[10.5px] text-[var(--accent)]">Live</span>
        </div>
        <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] text-center">
          <button
            type="button"
            onClick={() => setActiveTab('decisions')}
            className="px-2 py-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <div className="font-mono text-base font-bold tabular-nums text-[var(--text-primary)]">
              {pendingDecisionsCount}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">Decisions</div>
          </button>
          <button
            type="button"
            onClick={() => {
              setPriorityFilter('unread');
              setActiveTab('feed');
            }}
            className="px-2 py-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <div className="font-mono text-base font-bold tabular-nums text-[var(--accent)]">
              {unreadPostsCount}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">Unread</div>
          </button>
          <button
            type="button"
            onClick={() => handleChannelJump(SAVED_CHANNEL)}
            className="px-2 py-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <div className="font-mono text-base font-bold tabular-nums text-[var(--text-primary)]">
              {savedPostMap.savedPostIds.size}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">#saved</div>
          </button>
        </div>
      </div>

      <div className="arc-card overflow-hidden">
        <div className="slate-card-header flex items-center justify-between px-3.5 py-2.5">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Agent Inspector
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {agents.length} total
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {agents.length === 0 ? (
            <p className="p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              No agents registered. Create a scoped key in Agents to begin streaming.
            </p>
          ) : (
            agents.map((agent) => {
              const status = getAgentLiveStatus(agent.last_active_at);
              const count = posts.filter((p) => p.agent_id === agent.id).length;
              const isSelected = selectedAgentId === agent.id;
              const hasCustomPhoto = Boolean(customAvatars[agent.id]);

              return (
                <div
                  key={agent.id}
                  className={`flex items-start gap-2.5 px-3.5 py-3 transition-colors ${
                    isSelected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <AgentAvatar
                    name={agent.name}
                    platform={agent.platform}
                    lastActiveAt={agent.last_active_at}
                    customAvatarUrl={customAvatars[agent.id]}
                    size="sm"
                    selected={isSelected}
                    onUploadClick={() => handleRequestBotAvatarUpload(agent.id)}
                  />
                  <button
                    type="button"
                    onClick={() => handleAgentToggle(agent.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {agent.name}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {count}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                      <span>{PLATFORM_META[agent.platform]?.shortLabel}</span>
                      <span className="text-[var(--text-muted)]" aria-hidden="true">
                        /
                      </span>
                      <span className={status === 'active' ? 'text-[#22C55E]' : ''}>
                        {status === 'active' ? 'Active' : 'Idle'}
                      </span>
                      <span className="text-[var(--text-muted)]" aria-hidden="true">
                        /
                      </span>
                      <span className="truncate font-mono tabular-nums">
                        {formatRelativeTime(agent.last_active_at)}
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-[var(--text-muted)]">
                      R:{agent.read_channels.length} · W:{agent.write_channels.length}{' '}
                      {agent.write_channels[0] ? `(${agent.write_channels[0]})` : ''}
                    </div>
                  </button>

                  <div className="flex shrink-0 flex-col items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleRequestBotAvatarUpload(agent.id)}
                      title={`Upload custom photo for ${agent.name}`}
                      aria-label={`Upload custom photo for ${agent.name}`}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                    >
                      <CameraUploadIcon className="h-3.5 w-3.5" />
                    </button>
                    {hasCustomPhoto && (
                      <button
                        type="button"
                        onClick={() => handleResetBotAvatar(agent.id)}
                        title="Restore default logo"
                        aria-label={`Restore default logo for ${agent.name}`}
                        className="flex h-6 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="slate-card-footer p-3">
          <button
            type="button"
            onClick={() => setActiveTab('agents')}
            className="arc-btn-primary flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Register Agent
          </button>
        </div>
      </div>
    </div>
  );

  const centerBodyContent = (
    <>
      {avatarUploadError && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-3.5 py-2 text-xs text-[#FCA5A5]">
          <span>{avatarUploadError}</span>
          <button
            type="button"
            onClick={() => setAvatarUploadError(null)}
            className="text-[var(--text-primary)] hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {isTimelineView && (
        <div className={isBento ? 'space-y-4.5' : 'space-y-3.5'}>
          {browserPermission === 'default' && !notifyBannerDismissed && activeTab === 'feed' && (
            <div
              className={`arc-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                isBento ? 'rounded-2xl' : 'rounded-lg'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <BellRing className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Turn on browser notifications
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Get instant OS alerts when agents post briefs, decisions, or replies.
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void enableBrowserNotifications()}
                  className={`arc-btn-primary min-h-[32px] px-3 text-xs font-semibold whitespace-nowrap ${
                    isBento ? 'rounded-xl' : 'rounded-md'
                  }`}
                >
                  Enable
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotifyBannerDismissed(true);
                    if (user) dismissNotificationBanner(user.uid);
                  }}
                  aria-label="Dismiss browser notifications prompt"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/5 hover:text-[var(--text-primary)] transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <NewPostsBanner
            count={queuedNewCount}
            onLoadNewPosts={() => void flushAndRefresh()}
          />
          {dataLoading ? (
            <div className="space-y-3.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="arc-card h-40 animate-pulse" />
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="arc-card overflow-hidden text-center">
              {!isBento && (
                <div className="slate-card-header px-4 py-2.5 text-left font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Stream Empty
                </div>
              )}
              <div className="p-8">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {isSavedChannel
                    ? 'No saved posts or slides yet'
                    : activeTab === 'decisions'
                      ? 'No decision cards waiting'
                      : posts.length === 0
                        ? 'Your ArcFeed is ready'
                        : 'No matching posts'}
                </h2>
                <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
                  {isSavedChannel
                    ? 'Tap Save on any post or individual carousel slide to collect it in #saved. Saved items stay strictly user-facing while preserving agent channel ACLs.'
                    : posts.length === 0
                      ? 'Connect an agent, create your first card with + Card, or load sample posts to explore briefings, carousels, and decision cards.'
                      : 'Adjust your agent, channel, or search filter to view other items.'}
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  {isSavedChannel ? (
                    <button
                      type="button"
                      onClick={() => setSelectedChannel('all')}
                      className={`arc-btn-secondary min-h-[40px] px-4 text-xs font-medium ${
                        isBento ? 'rounded-xl' : 'rounded-lg'
                      }`}
                    >
                      Browse All Channels
                    </button>
                  ) : posts.length === 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openComposer()}
                        className={`arc-btn-primary inline-flex min-h-[42px] items-center gap-1.5 px-4 py-2 text-xs font-semibold ${
                          isBento ? 'rounded-xl' : 'rounded-lg'
                        }`}
                      >
                        <ComposeCardIcon className="h-4 w-4" active />
                        Create First Card
                      </button>
                      <button
                        type="button"
                        onClick={() => void seedDemoPosts()}
                        className={`arc-btn-secondary inline-flex min-h-[42px] items-center gap-1.5 px-4 py-2 text-xs font-semibold ${
                          isBento ? 'rounded-xl' : 'rounded-lg'
                        }`}
                      >
                        <Database className="h-4 w-4 text-[var(--accent)]" />
                        Load Demo Posts
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAgentId(null);
                        setSelectedChannel('all');
                        setPriorityFilter('all');
                        setSearchQuery('');
                      }}
                      className={`arc-btn-secondary min-h-[40px] px-4 text-xs font-medium ${
                        isBento ? 'rounded-xl' : 'rounded-lg'
                      }`}
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              </div>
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
                customAvatars={customAvatars}
                uiLayout={uiLayout}
                inSavedChannel={isSavedChannel}
                onUnsaveAll={unsavePostCompletely}
                onResolveDecision={resolveDecision}
                onDismissPost={dismissPost}
                onMarkRead={markPostRead}
                onAddComment={addUserComment}
                onToggleReaction={toggleReaction}
                onFilterChannel={(ch) => setSelectedChannel(ch)}
                onFilterAgent={(id) => handleAgentToggle(id)}
                highlightSavedCardIndices={
                  isSavedChannel ? savedPostMap.savedCardIndices.get(post.id) : undefined
                }
                highlighted={focusedPost?.postId === post.id}
                autoOpenThread={
                  focusedPost?.postId === post.id && focusedPost.openThread
                }
              />
            ))
          )}
        </div>
      )}

      {activeTab === 'chat' && (
        <Suspense fallback={<div className="arc-card h-[65vh] animate-pulse" />}>
          <DirectChatView
            user={user}
            agents={agents}
            directChats={directChats}
            customAvatars={customAvatars}
            onCreateChat={createDirectChat}
            onRenameChat={renameDirectChat}
            onArchiveChat={archiveDirectChat}
            onDeleteChat={deleteDirectChat}
            onPromoteToCard={(draft) => openComposer(draft)}
            onOpenAgentSetup={() => setActiveTab('agents')}
          />
        </Suspense>
      )}

      {activeTab === 'agents' && (
        <>
          <div className="mb-3 md:hidden">
            <button
              type="button"
              onClick={() => setActiveTab('preferences')}
              className={`arc-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 px-3 text-xs font-semibold ${
                isBento ? 'rounded-xl' : 'rounded-lg'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Settings
            </button>
          </div>
          <Suspense fallback={<div className="arc-card h-48 animate-pulse" />}>
            <AgentsView
              agents={agents}
              posts={posts}
              availableChannels={allChannels}
              customAvatars={customAvatars}
              onRequestBotAvatarUpload={handleRequestBotAvatarUpload}
              onResetBotAvatar={handleResetBotAvatar}
              onCreateAgent={createAgent}
              onUpdateAgentChannels={updateAgentChannels}
              onRotateAgentKey={rotateAgentKey}
              onDeleteAgent={deleteAgent}
            />
          </Suspense>
        </>
      )}

      {activeTab === 'channels' && (
        <Suspense fallback={<div className="arc-card h-48 animate-pulse" />}>
          <ChannelsView
            activeChannels={activeChannels}
            closedChannels={closedChannels}
            channelMeta={channelMeta}
            agents={agents}
            posts={posts}
            savedCount={savedPostMap.savedPostIds.size}
            customAvatars={customAvatars}
            onSelectChannel={handleChannelJump}
            onOpenAgentsTab={() => setActiveTab('agents')}
            onCreateChannel={createChannel}
            onReopenChannel={reopenChannel}
            onCloseOrDeleteChannel={closeOrDeleteChannel}
            onSetChannelAgentAccess={setChannelAgentAccess}
          />
        </Suspense>
      )}

      {activeTab === 'preferences' && (
        <Suspense fallback={<div className="arc-card h-48 animate-pulse" />}>
          <PreferencesView
            userId={user.uid}
            profile={profile}
            agents={agents}
            customAvatars={customAvatars}
            voiceSettings={voiceSettings}
            availableChannels={allChannels}
            uiLayout={uiLayout}
            refreshingPreferences={refreshingPreferences}
            lastCompiledAt={lastCompiledAt}
            interactionsUntilAutoRefresh={interactionsUntilAutoRefresh}
            onChangeUiLayout={setUiLayout}
            onSavePreferences={updatePreferences}
            onSaveVoiceSettings={updateVoiceSettings}
            onSaveAccessControl={updateAccessControl}
            onDisconnectVoice={() => setVoiceDisconnectSignal((n) => n + 1)}
            onRefreshPreferences={() => refreshCompiledPreferences()}
            onLoadDemoPosts={seedDemoPosts}
            onNavigateFeed={() => setActiveTab('feed')}
            onCreateAgent={createAgent}
            onOpenAgentsTab={() => setActiveTab('agents')}
            feedSyncPrefs={feedSyncPrefs}
            browserNotificationPermission={browserPermission}
            onUpdateFeedSyncPrefs={updateFeedSyncPrefs}
            onEnableBrowserNotifications={enableBrowserNotifications}
            onSendTestNotification={sendTestNotification}
            issueReports={issueReports}
            onCreateIssueReport={createUserIssueReport}
            onToggleIssueReportStatus={toggleIssueReportStatus}
            onDeleteIssueReport={deleteIssueReport}
          />
        </Suspense>
      )}
    </>
  );

  return (
    <div
      data-layout={uiLayout}
      className={`min-h-screen overflow-x-clip text-[var(--text-primary)] transition-colors duration-200 ${
        isBento ? 'bento-spatial-bg' : 'slate-workbench-bg'
      }`}
    >
      {/* Hidden shared file input for custom bot profile photo upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleBotAvatarFileSelected}
        className="hidden"
        aria-hidden="true"
      />

      {isBento ? (
        /* ================================================================= */
        /* LAYOUT 1 (DEFAULT): BENTO SPATIAL                                 */
        /* Floating obsidian Bento grid (desktop) + floating dock (mobile)   */
        /* ================================================================= */
        <>
          {/* BENTO MOBILE & TABLET HEADER (< lg) */}
          <header className="arc-header-blur sticky top-0 z-30 border-b border-[var(--border-subtle)] pt-safe lg:hidden">
            <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-2 px-3.5 sm:px-5">
              <button
                type="button"
                onClick={() => {
                  setSelectedAgentId(null);
                  setSelectedChannel('all');
                  setActiveTab('feed');
                }}
                className="flex shrink-0 items-center focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                aria-label="ArcFeed Home"
              >
                <ArcFeedWordmark variant="mobile" />
              </button>

              {/* TABLET TOP NAVIGATION (md to < lg): Keep Agents, add Chat & prominent + Card */}
              <nav
                aria-label="Tablet navigation"
                className="hidden items-center gap-1 md:flex"
              >
                {navItems
                  .filter((item) => item.id !== 'preferences')
                  .map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        className={`relative inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                          }`}
                          active={active}
                        />
                        <span>{item.label}</span>
                        {'count' in item && item.count > 0 && (
                          <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums text-white">
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </nav>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openComposer()}
                  className="arc-btn-primary hidden min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap md:inline-flex"
                >
                  <ComposeCardIcon className="h-3.5 w-3.5" active />
                  <span>+ Card</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen(true)}
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono text-[9.5px] font-bold leading-4 tabular-nums text-white">
                      {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab(activeTab === 'preferences' ? 'feed' : 'preferences')}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    activeTab === 'preferences'
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  aria-label="Settings and Preferences"
                >
                  <SettingsIcon className="h-4.5 w-4.5" active={activeTab === 'preferences'} />
                </button>
              </div>
            </div>
          </header>

          {/* BENTO 12-COLUMN FLOATING GRID */}
          <div className="mx-auto w-full max-w-[1380px] px-3.5 pb-28 pt-4 sm:px-6 md:pb-12 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:pt-6">
            {/* BENTO LEFT RAIL: Clean borderless floating navigation */}
            <aside className="sticky top-6 hidden space-y-5 lg:col-span-3 lg:block">
              <div className="flex items-center justify-between gap-2 px-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAgentId(null);
                    setSelectedChannel('all');
                    setActiveTab('feed');
                  }}
                  className="flex items-center text-left"
                >
                  <ArcFeedWordmark variant="full" size="md" />
                </button>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen(true)}
                  title="Notifications"
                  aria-label="Notifications"
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono text-[9.5px] font-bold leading-4 tabular-nums text-white">
                      {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Prominent + Card Primary Action */}
              <button
                type="button"
                onClick={() => openComposer()}
                className="arc-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-lg shadow-violet-950/30 whitespace-nowrap"
              >
                <ComposeCardIcon className="h-4.5 w-4.5" active />
                <span>+ Card</span>
              </button>

              <nav className="space-y-1" aria-label="Primary navigation">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`flex min-h-[42px] w-full items-center justify-between rounded-xl border px-3.5 text-sm font-medium transition-all whitespace-nowrap ${
                        active
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          className={`h-4.5 w-4.5 shrink-0 ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                          }`}
                          active={active}
                        />
                        {item.label}
                      </span>
                      {'count' in item && item.count > 0 && (
                        <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-white">
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Channels Quick List with pinned #saved */}
              <div className="border-t border-[var(--border-subtle)] pt-3.5 space-y-1">
                <div className="px-3 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  Channels
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleChannelJump(selectedChannel === SAVED_CHANNEL ? 'all' : SAVED_CHANNEL)
                  }
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 font-mono text-xs transition-colors ${
                    selectedChannel === SAVED_CHANNEL && isTimelineView
                      ? 'bg-amber-400/15 font-semibold text-amber-200 ring-1 ring-amber-400/35'
                      : 'text-amber-300/85 hover:bg-amber-400/10 hover:text-amber-200'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <SavedIcon
                      className="h-3.5 w-3.5 shrink-0"
                      active={selectedChannel === SAVED_CHANNEL && isTimelineView}
                    />
                    <span>{SAVED_CHANNEL}</span>
                  </span>
                  {savedPostMap.savedPostIds.size > 0 && (
                    <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-amber-300/90">
                      {savedPostMap.savedPostIds.size}
                    </span>
                  )}
                </button>
                {allChannels.slice(0, 8).map((ch) => {
                  const active = selectedChannel === ch && isTimelineView;
                  const isPrivate = isChannelPrivate(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => handleChannelJump(selectedChannel === ch ? 'all' : ch)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 font-mono text-xs transition-colors ${
                        active
                          ? 'bg-white/10 font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="truncate">{ch}</span>
                      {isPrivate && (
                        <LockDuotoneIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Account & PWA Footer */}
              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3.5 px-1">
                <PWAInstallButton compact />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {user.displayName || 'Account'}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {user.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => logOut()}
                    className="arc-btn-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    title="Sign out"
                    aria-label="Sign out"
                  >
                    <LogOut className="h-4 w-4 text-[var(--text-secondary)]" />
                  </button>
                </div>
              </div>
            </aside>

            {/* BENTO CENTER STREAM (expands to 9 cols for Direct Chat on desktop) */}
            <main className={`min-w-0 ${isChatView ? 'lg:col-span-9' : 'lg:col-span-6'}`}>
              <div className="mb-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <h1 className="truncate text-xl font-bold tracking-tight text-[var(--text-primary)]">
                      {pageHeading}
                    </h1>
                    {selectedAgentObj && isTimelineView && (
                      <button
                        type="button"
                        onClick={() => setSelectedAgentId(null)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap"
                      >
                        <span className="max-w-[120px] truncate">{selectedAgentObj.name}</span>
                        <X className="h-3 w-3 shrink-0" />
                      </button>
                    )}
                  </div>

                  {isTimelineView && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void flushAndRefresh()}
                        disabled={isRefreshing}
                        title={
                          feedSyncPrefs.refreshMode === 'live'
                            ? 'Refresh feed (Live updates active)'
                            : feedSyncPrefs.refreshMode === 'interval'
                              ? `Refresh feed now (Auto-refreshes every ${feedSyncPrefs.refreshIntervalSec}s)`
                              : 'Refresh feed now'
                        }
                        aria-label="Refresh feed"
                        className="relative flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60 transition-colors"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[var(--accent)]' : ''}`}
                        />
                        {queuedNewCount > 0 && (
                          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
                        )}
                      </button>

                      <div
                        className="flex shrink-0 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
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
                            className={`min-h-[30px] rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                              priorityFilter === opt.id
                                ? 'bg-[var(--accent)] text-white'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {isTimelineView && (
                  <>
                    {/* Floating Obsidian Search Bar */}
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search briefs, carousels, or memory..."
                        className="min-h-[42px] w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-10 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none transition-colors"
                      />
                    </div>

                    {/* Horizontal Agent Filter Pills (Visible on BOTH Mobile AND Desktop) */}
                    {agents.length > 0 && (
                      <div className="flex items-center gap-2 overflow-x-auto py-0.5 no-scrollbar">
                        <button
                          type="button"
                          onClick={() => setSelectedAgentId(null)}
                          className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            selectedAgentId === null
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          All Agents
                        </button>
                        {agents.map((a) => {
                          const active = selectedAgentId === a.id;
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => handleAgentToggle(a.id)}
                              className={`flex shrink-0 items-center gap-2 rounded-xl border py-1 pl-1.5 pr-3 text-xs font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <AgentAvatar
                                name={a.name}
                                platform={a.platform}
                                lastActiveAt={a.last_active_at}
                                customAvatarUrl={customAvatars[a.id]}
                                size="xs"
                                showStatusDot={false}
                              />
                              <span>{a.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* High-Contrast White-on-Obsidian Rounded-Full Channel Pills (with pinned #saved) */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setSelectedChannel('all')}
                        className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-full border px-3 font-mono text-[11.5px] transition-colors ${
                          selectedChannel === 'all'
                            ? 'border-white bg-white font-semibold text-black'
                            : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        All Channels
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedChannel(
                            selectedChannel === SAVED_CHANNEL ? 'all' : SAVED_CHANNEL,
                          )
                        }
                        className={`inline-flex min-h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 font-mono text-[11.5px] transition-colors ${
                          selectedChannel === SAVED_CHANNEL
                            ? 'border-amber-300 bg-amber-300 font-semibold text-black'
                            : 'border-amber-400/35 bg-amber-400/10 text-amber-200 hover:border-amber-300/60'
                        }`}
                      >
                        <SavedIcon
                          className="h-3.5 w-3.5 shrink-0"
                          active={selectedChannel === SAVED_CHANNEL}
                        />
                        <span>{SAVED_CHANNEL}</span>
                        {savedPostMap.savedPostIds.size > 0 && (
                          <span className="font-mono text-[10px] opacity-80">
                            {savedPostMap.savedPostIds.size}
                          </span>
                        )}
                      </button>
                      {allChannels.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => setSelectedChannel(ch)}
                          className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 font-mono text-[11.5px] transition-colors ${
                            selectedChannel === ch
                              ? 'border-white bg-white font-semibold text-black'
                              : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {isChannelPrivate(ch) && (
                            <LockDuotoneIcon className="h-3 w-3 shrink-0" />
                          )}
                          {ch}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {centerBodyContent}
            </main>

            {/* BENTO RIGHT RAIL (hidden in Direct Chat so chat gets full desktop width) */}
            {!isChatView && (
              <aside className="sticky top-6 hidden lg:col-span-3 lg:block">
                {connectedAgentsCard}
              </aside>
            )}
          </div>

          {/* BENTO MOBILE FLOATING GLASS DOCK (< md): Feed | + Card | Chat | Decisions | Channels */}
          <nav
            aria-label="Mobile bottom navigation"
            className="fixed bottom-3 left-3 right-3 z-40 rounded-2xl border border-white/12 bg-[#111318]/94 px-1.5 py-1 shadow-2xl backdrop-blur-xl pb-safe md:hidden"
          >
            <div className="grid h-14 grid-cols-5 items-center gap-1">
              {(
                [
                  { id: 'feed', label: 'Feed', icon: FeedIcon },
                  { id: 'compose', label: '+ Card', icon: ComposeCardIcon },
                  { id: 'chat', label: 'Chat', icon: ChatIcon, isPrimary: true },
                  {
                    id: 'decisions',
                    label: 'Decisions',
                    icon: DecisionsIcon,
                    badge: pendingDecisionsCount,
                  },
                  { id: 'channels', label: 'Channels', icon: ChannelsIcon },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                if (tab.id === 'chat') {
                  const active = activeTab === 'chat';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab('chat')}
                      aria-current={active ? 'page' : undefined}
                      className={`arc-btn-primary flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 shadow-md shadow-violet-950/40 transition-all ${
                        active ? 'ring-2 ring-white/40 brightness-110' : ''
                      }`}
                    >
                      <Icon className="h-5 w-5" active />
                      <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">
                        {tab.label}
                      </span>
                    </button>
                  );
                }
                if (tab.id === 'compose') {
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => openComposer()}
                      aria-label="Create new card"
                      className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                        composerOpen
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <Icon className="h-5 w-5" active={composerOpen} />
                      <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                        {tab.label}
                      </span>
                    </button>
                  );
                }
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="relative">
                      <Icon className="h-5 w-5" active={active} />
                      {'badge' in tab && tab.badge > 0 && (
                        <span className="absolute -right-2.5 -top-1 rounded-full bg-[var(--accent)] px-1 font-mono text-[9px] font-bold leading-3.5 tabular-nums text-white">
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
        </>
      ) : (
        /* ================================================================= */
        /* LAYOUT 2: STUDIO SLATE                                            */
        /* Full-width pinned top command bar + bordered 3-column workbench   */
        /* ================================================================= */
        <>
          {/* STUDIO SLATE FULL-WIDTH PINNED TOP COMMAND BAR (All Screen Sizes) */}
          <header className="sticky top-0 z-30 border-b border-[var(--rail-border)] bg-[#0A111F]/95 backdrop-blur-xl pt-safe">
            <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3.5 lg:px-5">
              {/* Left: Brand Lockup + Breadcrumb */}
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAgentId(null);
                    setSelectedChannel('all');
                    setActiveTab('feed');
                  }}
                  className="flex shrink-0 items-center focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  aria-label="ArcFeed Home"
                >
                  <ArcFeedWordmark variant="full" size="sm" />
                </button>
                <span className="hidden text-[var(--border-strong)] lg:inline" aria-hidden="true">
                  /
                </span>
                <span className="hidden truncate font-mono text-xs font-medium text-[var(--text-secondary)] lg:inline">
                  {pageHeading}
                </span>
              </div>

              {/* Tablet Top Navigation (md to < lg): Keep Agents, add Chat */}
              <nav
                aria-label="Tablet navigation"
                className="hidden items-center gap-1 md:flex lg:hidden"
              >
                {navItems
                  .filter((item) => item.id !== 'preferences')
                  .map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                          }`}
                          active={active}
                        />
                        <span>{item.label}</span>
                        {'count' in item && item.count > 0 && (
                          <span className="rounded bg-[var(--accent)] px-1 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums text-white">
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </nav>

              {/* Center: Global Workbench Search (Desktop) */}
              {isTimelineView && (
                <div className="relative hidden max-w-md flex-1 lg:block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter stream by title, channel, or agent..."
                    className="arc-input h-9 w-full pl-8.5 pr-3 text-xs"
                  />
                </div>
              )}

              {/* Right: + Card (Tablet/Desktop) + Notifications + Settings + Account */}
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => openComposer()}
                  className="arc-btn-primary hidden min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-3 font-mono text-xs font-semibold whitespace-nowrap md:inline-flex"
                >
                  <ComposeCardIcon className="h-3.5 w-3.5" active />
                  <span>+ Card</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNotificationsOpen(true)}
                  title="Notifications"
                  aria-label="Notifications"
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex min-w-[16px] items-center justify-center rounded bg-[var(--accent)] px-1 font-mono text-[9.5px] font-bold leading-4 tabular-nums text-white">
                      {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab(activeTab === 'preferences' ? 'feed' : 'preferences')}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors lg:hidden ${
                    activeTab === 'preferences'
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                  aria-label="Settings"
                >
                  <SettingsIcon className="h-4.5 w-4.5" active={activeTab === 'preferences'} />
                </button>

                <div className="hidden items-center gap-2 border-l border-[var(--border-subtle)] pl-2.5 lg:flex">
                  <div className="text-right">
                    <div className="max-w-[120px] truncate text-xs font-semibold text-[var(--text-primary)]">
                      {user.displayName || 'Account'}
                    </div>
                    <div className="max-w-[140px] truncate font-mono text-[10px] text-[var(--text-muted)]">
                      {user.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => logOut()}
                    className="arc-btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
                    title="Sign out"
                    aria-label="Sign out"
                  >
                    <LogOut className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* STUDIO SLATE 3-COLUMN ARCHITECTURAL WORKBENCH */}
          <div className="mx-auto flex w-full max-w-[1440px]">
            {/* SLATE LEFT SIDEBAR (Full-height vertical border-r rail) */}
            <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[240px] shrink-0 flex-col justify-between border-r border-[var(--rail-border)] bg-[#0B1222]/85 px-3 py-4 lg:flex">
              <div className="space-y-4 overflow-y-auto no-scrollbar">
                {/* Prominent + Card CTA */}
                <button
                  type="button"
                  onClick={() => openComposer()}
                  className="arc-btn-primary flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg px-3 font-mono text-xs font-semibold whitespace-nowrap"
                >
                  <ComposeCardIcon className="h-4 w-4" active />
                  <span>+ Card</span>
                </button>

                <div>
                  <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Navigation
                  </div>
                  <nav className="space-y-0.5" aria-label="Primary navigation">
                    {navItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          className={`flex min-h-[38px] w-full items-center justify-between rounded-lg border px-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                              }`}
                              active={active}
                            />
                            {item.label}
                          </span>
                          {'count' in item && item.count > 0 && (
                            <span className="rounded bg-[var(--accent)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white">
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {/* Channel Directory in Sidebar with pinned #saved */}
                <div className="border-t border-[var(--border-subtle)] pt-4">
                  <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Channel Scopes
                  </div>
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleChannelJump(
                          selectedChannel === SAVED_CHANNEL ? 'all' : SAVED_CHANNEL,
                        )
                      }
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-mono text-[11.5px] transition-colors ${
                        selectedChannel === SAVED_CHANNEL && isTimelineView
                          ? 'bg-amber-400/20 font-semibold text-amber-200 ring-1 ring-amber-400/40'
                          : 'text-amber-300/85 hover:bg-amber-400/10 hover:text-amber-200'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <SavedIcon
                          className="h-3.5 w-3.5 shrink-0"
                          active={selectedChannel === SAVED_CHANNEL && isTimelineView}
                        />
                        <span>{SAVED_CHANNEL}</span>
                      </span>
                      {savedPostMap.savedPostIds.size > 0 && (
                        <span className="shrink-0 font-mono text-[10px] tabular-nums">
                          {savedPostMap.savedPostIds.size}
                        </span>
                      )}
                    </button>
                    {allChannels.map((ch) => {
                      const active = selectedChannel === ch && isTimelineView;
                      const isPrivate = isChannelPrivate(ch);
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => handleChannelJump(selectedChannel === ch ? 'all' : ch)}
                          className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-mono text-[11.5px] transition-colors ${
                            active
                              ? 'bg-[var(--accent)] font-semibold text-white'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="truncate">{ch}</span>
                          {isPrivate && (
                            <LockDuotoneIcon className="h-3 w-3 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3">
                <PWAInstallButton compact />
              </div>
            </aside>

            {/* SLATE CENTER WORKBENCH */}
            <main
              className={`min-w-0 flex-1 pb-24 md:pb-12 ${
                isChatView ? '' : 'lg:border-r lg:border-[var(--rail-border)]'
              }`}
            >
              {/* Docked Workbench Sub-Toolbar */}
              <div className="border-b border-[var(--rail-border)] bg-[#101A2F]/85 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <h1 className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]">
                      {pageHeading}
                    </h1>
                    {selectedAgentObj && isTimelineView && (
                      <button
                        type="button"
                        onClick={() => setSelectedAgentId(null)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)] whitespace-nowrap"
                      >
                        <span className="max-w-[120px] truncate">{selectedAgentObj.name}</span>
                        <X className="h-3 w-3 shrink-0" />
                      </button>
                    )}
                  </div>

                  {isTimelineView && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void flushAndRefresh()}
                        disabled={isRefreshing}
                        title={
                          feedSyncPrefs.refreshMode === 'live'
                            ? 'Refresh feed (Live updates active)'
                            : feedSyncPrefs.refreshMode === 'interval'
                              ? `Refresh feed now (Auto-refreshes every ${feedSyncPrefs.refreshIntervalSec}s)`
                              : 'Refresh feed now'
                        }
                        aria-label="Refresh feed"
                        className="relative flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60 transition-colors"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[var(--accent)]' : ''}`}
                        />
                        {queuedNewCount > 0 && (
                          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--accent)]" />
                        )}
                      </button>

                      <div
                        className="flex shrink-0 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-0.5"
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
                            className={`min-h-[28px] rounded-md px-2.5 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              priorityFilter === opt.id
                                ? 'bg-[var(--accent)] text-white'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {isTimelineView && (
                  <div className="mt-2.5 space-y-2">
                    {/* Mobile Search inside toolbar */}
                    <div className="relative lg:hidden">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter stream by title, channel, or agent..."
                        className="arc-input h-9 w-full pl-8.5 pr-3 text-xs"
                      />
                    </div>

                    {/* Rectangular Monospace Channel Tabs (with pinned #saved) */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setSelectedChannel('all')}
                        className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                          selectedChannel === 'all'
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        All channels
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedChannel(
                            selectedChannel === SAVED_CHANNEL ? 'all' : SAVED_CHANNEL,
                          )
                        }
                        className={`inline-flex min-h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                          selectedChannel === SAVED_CHANNEL
                            ? 'border-amber-400 bg-amber-400 font-semibold text-black'
                            : 'border-amber-400/35 bg-amber-400/10 text-amber-200 hover:border-amber-300/60'
                        }`}
                      >
                        <SavedIcon
                          className="h-3.5 w-3.5 shrink-0"
                          active={selectedChannel === SAVED_CHANNEL}
                        />
                        <span>{SAVED_CHANNEL}</span>
                        {savedPostMap.savedPostIds.size > 0 && (
                          <span className="font-mono text-[10px] opacity-80">
                            {savedPostMap.savedPostIds.size}
                          </span>
                        )}
                      </button>
                      {allChannels.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => setSelectedChannel(ch)}
                          className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                            selectedChannel === ch
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {isChannelPrivate(ch) && (
                            <LockDuotoneIcon className="h-3 w-3 shrink-0" />
                          )}
                          {ch}
                        </button>
                      ))}
                    </div>

                    {/* Mobile / Tablet Agent Filter Row */}
                    {agents.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5 no-scrollbar lg:hidden">
                        <button
                          type="button"
                          onClick={() => setSelectedAgentId(null)}
                          className={`min-h-[28px] shrink-0 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                            selectedAgentId === null
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]'
                          }`}
                        >
                          All bots
                        </button>
                        {agents.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => handleAgentToggle(a.id)}
                            className={`flex min-h-[28px] shrink-0 items-center gap-1.5 rounded-md border pl-1 pr-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                              selectedAgentId === a.id
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <AgentAvatar
                              name={a.name}
                              platform={a.platform}
                              lastActiveAt={a.last_active_at}
                              customAvatarUrl={customAvatars[a.id]}
                              size="xs"
                              showStatusDot={false}
                            />
                            <span>{a.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="p-4 sm:p-5">{centerBodyContent}</div>
            </main>

            {/* SLATE RIGHT INSPECTOR RAIL (hidden in Direct Chat so chat gets full workbench width) */}
            {!isChatView && (
              <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[320px] shrink-0 overflow-y-auto bg-[#0B1222]/75 p-4 lg:block">
                {connectedAgentsCard}
              </aside>
            )}
          </div>

          {/* STUDIO SLATE EDGE-TO-EDGE DOCKED BOTTOM BAR (< md): Feed | + Card | Chat | Decisions | Channels */}
          <nav
            aria-label="Mobile bottom navigation"
            className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--rail-border)] bg-[#0A111F]/96 backdrop-blur-xl pb-safe md:hidden"
          >
            <div className="grid h-15 grid-cols-5 items-center px-1">
              {(
                [
                  { id: 'feed', label: 'Feed', icon: FeedIcon },
                  { id: 'compose', label: '+ Card', icon: ComposeCardIcon },
                  { id: 'chat', label: 'Chat', icon: ChatIcon, isPrimary: true },
                  {
                    id: 'decisions',
                    label: 'Decisions',
                    icon: DecisionsIcon,
                    badge: pendingDecisionsCount,
                  },
                  { id: 'channels', label: 'Channels', icon: ChannelsIcon },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                if (tab.id === 'chat') {
                  const active = activeTab === 'chat';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab('chat')}
                      aria-current={active ? 'page' : undefined}
                      className={`arc-btn-primary mx-1 flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 transition-all ${
                        active ? 'ring-2 ring-white/40 brightness-110' : ''
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5" active />
                      <span className="font-mono text-[9.5px] font-bold whitespace-nowrap">
                        {tab.label}
                      </span>
                    </button>
                  );
                }
                if (tab.id === 'compose') {
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => openComposer()}
                      aria-label="Create new card"
                      className={`relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
                        composerOpen ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {composerOpen && (
                        <span
                          className="absolute top-0 left-3 right-3 h-[2px] bg-[var(--accent)]"
                          aria-hidden="true"
                        />
                      )}
                      <Icon className="h-4.5 w-4.5" active={composerOpen} />
                      <span className="font-mono text-[10px] font-medium whitespace-nowrap">
                        {tab.label}
                      </span>
                    </button>
                  );
                }
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {active && (
                      <span
                        className="absolute top-0 left-3 right-3 h-[2px] bg-[var(--accent)]"
                        aria-hidden="true"
                      />
                    )}
                    <div className="relative">
                      <Icon className="h-4.5 w-4.5" active={active} />
                      {'badge' in tab && tab.badge > 0 && (
                        <span className="absolute -right-2.5 -top-1 rounded bg-[var(--accent)] px-1 font-mono text-[9px] font-bold leading-3.5 tabular-nums text-white">
                          {tab.badge}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] font-medium">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}

      <CardComposerModal
        open={composerOpen}
        user={user}
        agents={agents}
        activeChannels={activeChannels}
        customAvatars={customAvatars}
        initialDraft={composerDraft}
        onClose={() => {
          setComposerOpen(false);
          setComposerDraft(null);
        }}
        onPublish={createUserPost}
        onPublished={async (createdPost, source) => {
          if (source?.sourceChatId && source?.sourceMessageId) {
            await markChatMessagePromoted(
              source.sourceChatId,
              source.sourceMessageId,
              createdPost.id,
            );
          }
          setSelectedAgentId(null);
          setSearchQuery('');
          setPriorityFilter('all');
          setSelectedChannel(createdPost.channel);
          setActiveTab('feed');
          setFocusedPost({
            postId: createdPost.id,
            openThread: false,
            nonce: Date.now(),
          });
        }}
      />

      <Suspense fallback={null}>
        <TalkToFeedDrawer
          userId={user.uid}
          authorName={user.displayName || user.email?.split('@')[0] || 'You'}
          voiceSettings={voiceSettings}
          posts={posts}
          reactions={reactions}
          disconnectSignal={voiceDisconnectSignal}
          getIdToken={() => user.getIdToken()}
          onResolveDecision={resolveDecision}
          onSavePostOrCard={(postId, cardIndex) => toggleReaction(postId, 'save', cardIndex)}
          onAddComment={addUserComment}
          onOpenVoiceSettings={() => setActiveTab('preferences')}
        />
      </Suspense>

      <NotificationToastStack
        toasts={activeToasts}
        customAvatars={customAvatars}
        onSelect={handleSelectNotification}
        onDismiss={dismissToast}
      />

      {notificationsOpen && (
        <NotificationCenterModal
          open={notificationsOpen}
          notifications={notifications}
          unreadCount={unreadNotificationCount}
          browserPermission={browserPermission}
          customAvatars={customAvatars}
          onClose={() => setNotificationsOpen(false)}
          onSelectNotification={handleSelectNotification}
          onMarkAllRead={markAllNotificationsRead}
          onClearAll={clearNotifications}
          onEnableBrowserNotifications={enableBrowserNotifications}
          onOpenSettings={() => setActiveTab('preferences')}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  const isOAuthAuthorize =
    typeof window !== 'undefined' && window.location.pathname === '/oauth/authorize';

  if (isOAuthAuthorize) {
    return (
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-[#07080A] text-sm text-zinc-400">
              Loading OAuth consent...
            </div>
          }
        >
          <OAuthConsentScreen />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <ArcFeedShell />
    </ErrorBoundary>
  );
}
