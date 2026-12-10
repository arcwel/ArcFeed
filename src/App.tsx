import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  AudioLines,
  Bell,
  BellRing,
  ChevronRight,
  Download,
  Flag,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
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
import type { SettingsSection } from './components/PreferencesView';

type SettingsHubKey = 'agents' | 'channels' | SettingsSection;

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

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
    sendIssueReportToGithub,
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsHubKey | null>(null);
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const postDetailHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const isTwoPane = useMediaQuery('(min-width: 680px)');
  const hasAgentsTab = useMediaQuery('(min-width: 640px)');
  // Phones have no Agents tab: agents live under Settings there.
  useEffect(() => {
    if (!hasAgentsTab && activeTab === 'agents') {
      setSettingsSection('agents');
      setActiveTab('preferences');
    }
  }, [hasAgentsTab, activeTab]);

  // Phones: move focus to the open post's heading, close it with Escape.
  useEffect(() => {
    if (isTwoPane || !openPostId) return;
    postDetailHeadingRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPostId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isTwoPane, openPostId]);

  // Leaving the feed closes the open post.
  useEffect(() => {
    if (activeTab !== 'feed' && activeTab !== 'decisions') setOpenPostId(null);
  }, [activeTab]);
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
    () => posts.filter(isPendingDecision).length,
    [posts],
  );

  const unreadByChannel = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of posts) {
      if (p.status === 'dismissed' || p.read_by_user) continue;
      counts.set(p.channel, (counts.get(p.channel) ?? 0) + 1);
    }
    return counts;
  }, [posts]);

  const unreadPostsCount = useMemo(
    () => posts.filter((p) => p.status !== 'dismissed' && !p.read_by_user).length,
    [posts],
  );

  const isSavedChannel = selectedChannel === SAVED_CHANNEL;

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = visiblePosts.filter((post: PostRecord) => {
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
    // Decisions waiting on you come first (urgent before normal); everything else keeps
    // its newest-first order. Array.prototype.sort is stable, so ties keep feed order.
    const rank = (post: PostRecord) =>
      isPendingDecision(post) ? (post.priority === 'urgent' ? 0 : 1) : 2;
    return filtered.sort((a, b) => rank(a) - rank(b));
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
      setOpenPostId(targetPostId);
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

  const railItems = [
    { id: 'feed', label: 'Feed', icon: FeedIcon },
    { id: 'chat', label: 'Chat', icon: ChatIcon },
    { id: 'agents', label: 'Agents', icon: AgentsIcon },
  ] as const;

  // Phone: Feed, Chat, + Card, Settings. Tablet dock adds Agents (hidden below sm).
  const dockItems = [
    { id: 'feed', label: 'Feed', icon: FeedIcon },
    { id: 'chat', label: 'Chat', icon: ChatIcon },
    { id: 'agents', label: 'Agents', icon: AgentsIcon },
    { id: 'compose', label: 'Card', icon: ComposeCardIcon },
    { id: 'preferences', label: 'Settings', icon: SettingsIcon },
  ] as const;

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const feedChipClass = (active: boolean) =>
    `inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--control-radius)] px-3 text-[14px] font-medium transition-colors ${
      active
        ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
    }`;
  const chipCount = (n: number) => (
    <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--text-muted)]">{n}</span>
  );

  const openSettings = (key: SettingsHubKey | null) => {
    setSettingsSection(key);
    setActiveTab('preferences');
  };

  const agentsViewEl = (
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
  );

  const channelsViewEl = (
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
              onOpenAgentsTab={() => openSettings('agents')}
              onCreateChannel={createChannel}
              onReopenChannel={reopenChannel}
              onCloseOrDeleteChannel={closeOrDeleteChannel}
              onSetChannelAgentAccess={setChannelAgentAccess}
            />
          </Suspense>
  );

  const renderPrefs = (section?: SettingsSection) => (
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
              onOpenAgentsTab={() => openSettings('agents')}
              feedSyncPrefs={feedSyncPrefs}
              browserNotificationPermission={browserPermission}
              onUpdateFeedSyncPrefs={updateFeedSyncPrefs}
              onEnableBrowserNotifications={enableBrowserNotifications}
              onSendTestNotification={sendTestNotification}
              issueReports={issueReports}
              onCreateIssueReport={createUserIssueReport}
              onToggleIssueReportStatus={toggleIssueReportStatus}
              onDeleteIssueReport={deleteIssueReport}
              onSendIssueToGithub={sendIssueReportToGithub}
              section={section}
            />
          </Suspense>
  );

  const lockedChannelCount = allChannels.filter((ch) => isChannelPrivate(ch)).length;
  const openIssueCount = issueReports.filter((r) => r.status === 'open').length;
  const settingsGroups: {
    id: SettingsHubKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    value?: string;
  }[] = [
    { id: 'agents', label: 'Agents', icon: AgentsIcon, value: `${agents.length} connected` },
    {
      id: 'channels',
      label: 'Channels and privacy',
      icon: ShieldCheck,
      value: lockedChannelCount ? `${lockedChannelCount} locked` : undefined,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      value:
        feedSyncPrefs.refreshMode === 'live'
          ? 'Live'
          : feedSyncPrefs.refreshMode === 'interval'
            ? `Every ${feedSyncPrefs.refreshIntervalSec}s`
            : 'Manual',
    },
    {
      id: 'voice',
      label: 'Voice',
      icon: AudioLines,
      value: voiceSettings.engine === 'pipecat' ? 'Pipecat' : 'Gemini Live',
    },
    { id: 'feedprefs', label: 'Feed preferences', icon: SlidersHorizontal },
    { id: 'access', label: 'Sign-in and access', icon: LockDuotoneIcon },
    { id: 'appearance', label: 'Appearance and motion', icon: Sun },
    { id: 'install', label: 'Install the app', icon: Download },
    { id: 'demo', label: 'Demo data', icon: Database },
    {
      id: 'feedback',
      label: 'Feedback / Report issue',
      icon: Flag,
      value: openIssueCount ? `${openIssueCount} open` : undefined,
    },
  ];
  const activeSettingsKey: SettingsHubKey | null = settingsSection ?? (isTwoPane ? 'agents' : null);
  const activeSettingsGroup = settingsGroups.find((g) => g.id === activeSettingsKey);

  const settingsHub = (
    <div className="min-[680px]:grid min-[680px]:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.4fr)] min-[680px]:items-start min-[680px]:gap-8">
      <div className={activeSettingsGroup && !isTwoPane ? 'hidden' : 'min-[680px]:sticky min-[680px]:top-6'}>
        <h1 className="mb-4 text-[32px] font-[850] leading-[1.05] tracking-[-0.02em] text-[var(--text-primary)]">
          Settings
        </h1>
        <nav
          aria-label="Settings groups"
          className="overflow-hidden rounded-[var(--card-radius)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          {settingsGroups.map((g) => {
            const Icon = g.icon;
            const current = isTwoPane && activeSettingsKey === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSettingsSection(g.id)}
                aria-current={current ? 'true' : undefined}
                className={`flex min-h-[56px] w-full items-center gap-3 border-b border-[var(--border-subtle)] py-2 pl-4 pr-3 text-left text-[15px] font-medium text-[var(--text-primary)] transition-colors last:border-b-0 ${
                  current ? 'bg-[var(--bg-surface-hover)]' : 'hover:bg-[var(--bg-surface-elevated)]'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                <span className="min-w-0 flex-1 truncate">{g.label}</span>
                {g.value && (
                  <span className="whitespace-nowrap text-sm text-[var(--text-muted)]">{g.value}</span>
                )}
                <ChevronRight className="h-[18px] w-[18px] shrink-0 text-[var(--text-muted)]" />
              </button>
            );
          })}
        </nav>
        <p className="mt-3 px-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
          Signed in with Google as {user.email}. Channel privacy is enforced on the server.
        </p>
      </div>

      {activeSettingsGroup && (
        <section aria-labelledby="settings-detail-h" className="min-w-0">
          <div className="mb-4 flex min-h-[44px] items-center gap-1">
            {!isTwoPane && (
              <button
                type="button"
                onClick={() => setSettingsSection(null)}
                aria-label="Back to settings"
                className="-ml-2 flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <h2
              id="settings-detail-h"
              className="text-[22px] font-[850] leading-tight tracking-[-0.01em] text-[var(--text-primary)]"
            >
              {activeSettingsGroup.label}
            </h2>
          </div>
          {activeSettingsGroup.id === 'agents' ? (
            <div className="space-y-5">
              {agentsViewEl}
              {renderPrefs('connect')}
            </div>
          ) : activeSettingsGroup.id === 'channels' ? (
            channelsViewEl
          ) : (
            renderPrefs(activeSettingsGroup.id)
          )}
        </section>
      )}
    </div>
  );

  const openPostDetail = (postId: string) => {
    setOpenPostId(postId);
  };
  const closePostDetail = () => {
    const id = openPostId;
    setOpenPostId(null);
    // Return focus to the post's title in the list (the list kept its scroll position).
    if (id) {
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(`[data-post-id="${id.replace(/"/g, '\\"')}"] .pc-open`)
          ?.focus({ preventScroll: true }),
      );
    }
  };
  // Wide screens always show a post beside the list; phones open one full screen.
  const activeOpenPost = isTimelineView
    ? (filteredPosts.find((p) => p.id === openPostId) ?? (isTwoPane ? filteredPosts[0] : undefined))
    : undefined;
  const showPostPane = isTwoPane && isTimelineView && filteredPosts.length > 0;
  const showPhoneDetail = !isTwoPane && isTimelineView && Boolean(activeOpenPost);

  const renderPostCard = (post: PostRecord, mode: 'list' | 'detail') => (
  <PostCard
                  key={`${mode}-${post.id}`}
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
                  highlighted={mode === 'list' && focusedPost?.postId === post.id}
                  autoOpenThread={
                    mode === 'detail' ||
                    (focusedPost?.postId === post.id && focusedPost.openThread)
                  }
                  onOpen={mode === 'list' ? () => openPostDetail(post.id) : undefined}
                  selected={mode === 'list' && showPostPane && activeOpenPost?.id === post.id}
                variant={mode}
                />
  );

  const centerBodyContent = (
    <>
      {avatarUploadError && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-[var(--control-radius)] border border-[var(--danger)]/50 bg-[var(--danger)]/10 px-3.5 py-2 text-[13px] text-[var(--text-primary)]">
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--card-radius)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-3 pl-4 pr-2">
              <div className="flex min-w-0 flex-[1_1_240px] items-start gap-3">
                <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                    Get alerts outside the app
                  </div>
                  <div className="mt-0.5 text-[13px] leading-snug text-[var(--text-secondary)]">
                    Your device will tell you when an agent posts or needs a decision.
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void enableBrowserNotifications()}
                  className="arc-btn-primary min-h-[44px] rounded-[var(--control-radius)] px-4 text-sm font-semibold whitespace-nowrap"
                >
                  Turn on
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotifyBannerDismissed(true);
                    if (user) dismissNotificationBanner(user.uid);
                  }}
                  aria-label="Dismiss browser notifications prompt"
                  className="flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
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
              <div className="p-8">
                <h2 className="text-[20px] font-[850] tracking-[-0.01em] text-[var(--text-primary)]">
                  {isSavedChannel
                    ? 'No saved posts or slides yet'
                    : activeTab === 'decisions'
                      ? 'No decision cards waiting'
                      : posts.length === 0
                        ? 'Your ArcFeed is ready'
                        : 'No matching posts'}
                </h2>
                <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed text-[var(--text-secondary)]">
                  {isSavedChannel
                    ? 'Tap Save on a post or a single slide to keep it here. Only you can see #saved.'
                    : posts.length === 0
                      ? 'Connect an agent, make a card yourself, or load sample posts to see briefs, carousels and decisions.'
                      : 'Try another channel or filter, or clear the search.'}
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
                      Show all channels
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
                        Make a card
                      </button>
                      <button
                        type="button"
                        onClick={() => void seedDemoPosts()}
                        className={`arc-btn-secondary inline-flex min-h-[42px] items-center gap-1.5 px-4 py-2 text-xs font-semibold ${
                          isBento ? 'rounded-xl' : 'rounded-lg'
                        }`}
                      >
                        <Database className="h-4 w-4 text-[var(--accent-text)]" />
                        Load sample posts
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
                      Clear filters
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            filteredPosts.map((post) => renderPostCard(post, 'list'))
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
            onOpenAgentSetup={() => openSettings('agents')}
          />
        </Suspense>
      )}

      {activeTab === 'agents' && agentsViewEl}

      {activeTab === 'channels' && channelsViewEl}

      {activeTab === 'preferences' && settingsHub}
    </>
  );

  // The open post. Phones: a full-screen layer over the feed (the feed keeps its scroll).
  // From 680px: a full-height pane beside the list, under the tablet header.
  const postDetailPane = activeOpenPost ? (
    <section
      aria-labelledby="post-detail-title"
      className={
        isTwoPane
          ? 'post-pane sticky top-[var(--mobile-header)] -mr-6 -mt-4 flex h-[calc(100dvh-var(--mobile-header)-96px)] min-w-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:top-0 lg:-mr-8 lg:-mt-6 lg:h-[100dvh]'
          : 'post-pane fixed inset-0 z-50 flex flex-col bg-[var(--bg-canvas)]'
      }
    >
      <div className="flex min-h-[56px] flex-none items-center gap-1 border-b border-[var(--border-subtle)] px-2 pt-safe min-[680px]:px-4">
        {!isTwoPane && (
          <button
            type="button"
            onClick={closePostDetail}
            aria-label="Back to feed"
            className="flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <h2
          id="post-detail-title"
          ref={postDetailHeadingRef}
          tabIndex={-1}
          className="mr-auto pl-2 text-[16px] font-bold text-[var(--text-primary)] outline-none min-[680px]:pl-0"
        >
          Post
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {renderPostCard(activeOpenPost, 'detail')}
      </div>
    </section>
  ) : null;

  const mainColumn = (
    <>
          {isTimelineView ? (
              <div className="mb-4 space-y-3">
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="text-[32px] font-[850] leading-[1.05] tracking-[-0.02em] text-[var(--text-primary)]">
                      {activeTab === 'decisions'
                        ? 'Decisions'
                        : selectedChannel !== 'all'
                          ? selectedChannel
                          : todayLabel}
                    </h1>
                    <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
                      <b className="font-semibold text-[var(--text-primary)]">
                        {pendingDecisionsCount} {pendingDecisionsCount === 1 ? 'decision' : 'decisions'}
                      </b>{' '}
                      waiting on you, {unreadPostsCount} unread
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    onClick={() => setSearchOpen((v) => !v)}
                    aria-expanded={searchOpen}
                    aria-label="Search"
                    className="hidden h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] lg:flex"
                  >
                    <Search className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void flushAndRefresh()}
                    disabled={isRefreshing}
                    aria-label="Refresh feed"
                    className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-[18px] w-[18px] ${isRefreshing ? 'animate-spin' : ''}`} />
                    {queuedNewCount > 0 && (
                      <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--accent)]" />
                    )}
                  </button>
                  </div>
                </div>
  
                {(searchOpen || searchQuery) && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search briefs, carousels and memory"
                      aria-label="Search the feed"
                      autoFocus={searchOpen && !searchQuery}
                      className="arc-input min-h-[44px] w-full pl-10 pr-4 text-[15px]"
                    />
                  </div>
                )}
  
                {/* One filter row: status, then channels; agent filter lives on the Agents screen */}
                <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 no-scrollbar sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'urgent', label: 'Urgent' },
                      { id: 'unread', label: 'Unread', count: unreadPostsCount },
                    ] as const
                  ).map((opt) => {
                    const active = activeTab === 'feed' && priorityFilter === opt.id && selectedChannel === 'all';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('feed');
                          setSelectedChannel('all');
                          setPriorityFilter(opt.id);
                        }}
                        aria-pressed={active}
                        className={feedChipClass(active)}
                      >
                        {opt.label}
                        {'count' in opt && opt.count > 0 && chipCount(opt.count)}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setActiveTab(activeTab === 'decisions' ? 'feed' : 'decisions')}
                    aria-pressed={activeTab === 'decisions'}
                    className={feedChipClass(activeTab === 'decisions')}
                  >
                    Decisions
                    {pendingDecisionsCount > 0 && chipCount(pendingDecisionsCount)}
                  </button>
                  <span className="mx-1 h-5 w-px shrink-0 bg-[var(--border-strong)]" aria-hidden="true" />
                  {[SAVED_CHANNEL, ...allChannels].map((ch) => {
                    const active = selectedChannel === ch;
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => handleChannelJump(active ? 'all' : ch)}
                        aria-pressed={active}
                        className={feedChipClass(active)}
                      >
                        {ch === SAVED_CHANNEL ? (
                          <Bookmark className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : isChannelPrivate(ch) ? (
                          <LockDuotoneIcon className="h-4 w-4 shrink-0 text-[var(--warning)]" />
                        ) : (
                          <i
                            className={`h-1.5 w-1.5 shrink-0 rounded-[1px] ${
                              ch === MAIN_CHANNEL ? 'bg-[var(--accent-text)]' : 'bg-[var(--text-muted)]'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        {ch}
                        {(unreadByChannel.get(ch) ?? 0) > 0 && chipCount(unreadByChannel.get(ch) ?? 0)}
                      </button>
                    );
                  })}
                </div>
  
                {selectedAgentObj && (
                  <button
                    type="button"
                    onClick={() => setSelectedAgentId(null)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--control-radius)] bg-[var(--bg-surface-hover)] pl-1.5 pr-3 text-[14px] font-medium text-[var(--text-primary)]"
                  >
                    <AgentAvatar
                      name={selectedAgentObj.name}
                      platform={selectedAgentObj.platform}
                      lastActiveAt={selectedAgentObj.last_active_at}
                      customAvatarUrl={customAvatars[selectedAgentObj.id]}
                      size="xs"
                      showStatusDot={false}
                    />
                    Only {selectedAgentObj.name}
                    <X className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  </button>
                )}
              </div>
            ) : (
              !isChatView &&
              activeTab !== 'preferences' && (
                <h1 className="mb-4 text-[32px] font-[850] leading-[1.05] tracking-[-0.02em] text-[var(--text-primary)]">
                  {pageHeading}
                </h1>
              )
            )}
  
            {isChatView && <h1 className="sr-only">Chat</h1>}
            {centerBodyContent}
      </>
  );

  return (
    <div
      data-layout={uiLayout}
      className="bento-spatial-bg min-h-screen overflow-x-clip text-[var(--text-primary)]"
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

      {/* ================================================================= */}
      {/* SHELL (AI Studio brief): phone tab bar < 640, floating dock       */}
      {/* 640-1023 with Agents, left rail >= 1024. One layout, no branches. */}
      {/* ================================================================= */}

      {/* DESKTOP RAIL (>= lg) */}
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden w-[var(--rail)] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 pb-4 pt-5 lg:flex"
        aria-label="Primary"
      >
        <div className="mb-6 flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setSelectedAgentId(null);
            setSelectedChannel('all');
            setActiveTab('feed');
          }}
          className="flex min-w-0 flex-1 items-center rounded-[var(--control-radius)] px-2"
          aria-label="ArcFeed home"
        >
          <ArcFeedWordmark variant="full" size="md" />
        </button>
          <button
            type="button"
            onClick={() => setNotificationsOpen(true)}
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            aria-label={`Notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ''}`}
          >
            <Bell className="h-5 w-5" />
            {unreadNotificationCount > 0 && (
              <span className="absolute right-1 top-1 min-w-[16px] rounded-full bg-[var(--accent)] px-1 text-center font-mono text-[10px] font-semibold leading-4 tabular-nums text-[var(--text-ink)]">
                {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
              </span>
            )}
          </button>
        </div>

        <nav className="space-y-1" aria-label="Primary navigation">
          {railItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-[var(--control-radius)] px-3 text-[15px] font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-[22px] w-[22px] shrink-0" active={active} />
                <span className="flex-1 text-left">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => openComposer()}
            className="arc-btn-primary !mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--control-radius)] px-3 text-[15px] font-semibold"
          >
            <Plus className="h-5 w-5" />
            New card
          </button>
          <button
            type="button"
            onClick={() => openSettings(null)}
            aria-current={activeTab === 'preferences' ? 'page' : undefined}
            className={`!mt-3 flex min-h-[44px] w-full items-center gap-3 rounded-[var(--control-radius)] px-3 text-[15px] font-semibold transition-colors ${
              activeTab === 'preferences'
                ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SettingsIcon className="h-[22px] w-[22px] shrink-0" active={activeTab === 'preferences'} />
            Settings
          </button>
        </nav>

        <div className="mt-6 min-h-0 flex-1 overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between px-3 pb-2">
            <span className="text-[13px] font-semibold text-[var(--text-muted)]">Channels</span>
            <button
              type="button"
              onClick={() => openSettings('channels')}
              className="rounded-[var(--control-radius)] px-2 py-1 text-[13px] font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-surface)]"
            >
              Manage
            </button>
          </div>
          {[SAVED_CHANNEL, ...allChannels].map((ch) => {
            const active = selectedChannel === ch && isTimelineView;
            const count = ch === SAVED_CHANNEL ? savedPostMap.savedPostIds.size : 0;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => handleChannelJump(selectedChannel === ch ? 'all' : ch)}
                className={`flex min-h-[36px] w-full items-center gap-2 rounded-[var(--control-radius)] px-3 text-sm transition-colors ${
                  active
                    ? 'bg-[var(--bg-surface-elevated)] font-semibold text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex-1 truncate text-left">{ch}</span>
                {count > 0 && <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{count}</span>}
                {ch !== SAVED_CHANNEL && isChannelPrivate(ch) && (
                  <LockDuotoneIcon className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 space-y-3 border-t border-[var(--border-subtle)] pt-4">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => openSettings('feedback')}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-[var(--control-radius)] px-3 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <Flag className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate text-left">Report an issue</span>
          </button>
          <div className="flex items-center gap-2 px-1">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {agents.length} {agents.length === 1 ? 'agent' : 'agents'} connected
              </div>
              <div className="truncate text-xs text-[var(--text-muted)]">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => logOut()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              aria-label="Sign out"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-[var(--rail)]">
        {/* PHONE + TABLET TOP BAR (< lg) */}
        <header
          className={`arc-header-blur sticky top-0 z-30 border-b border-[var(--border-subtle)] pt-safe lg:hidden ${
            isChatView ? 'max-[679px]:hidden' : ''
          }`}
        >
          <div className="flex h-14 items-center gap-2 px-4">
            <button
              type="button"
              onClick={() => {
                setSelectedAgentId(null);
                setSelectedChannel('all');
                setActiveTab('feed');
              }}
              className="flex min-w-0 flex-1 items-center"
              aria-label="ArcFeed home"
            >
              <ArcFeedWordmark variant="mobile" />
            </button>
            {isTimelineView && (
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-expanded={searchOpen}
                className="flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Search"
              >
                <Search className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              className="relative flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label={`Notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ''}`}
            >
              <Bell className="h-5 w-5" />
              {unreadNotificationCount > 0 && (
                <span className="absolute right-1 top-1.5 min-w-[16px] rounded-full bg-[var(--accent)] px-1 text-center font-mono text-[10px] font-semibold leading-4 tabular-nums text-[var(--text-ink)]">
                  {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main
          className={`mx-auto w-full px-4 pb-[calc(var(--tabbar)+96px)] pt-4 sm:px-6 lg:px-8 lg:pb-12 lg:pt-6 ${
            isChatView ? 'max-w-[1200px]' : activeTab === 'preferences' ? 'max-w-[1120px]' : showPostPane ? 'max-w-[1280px]' : 'max-w-[760px]'
          }`}
        >
          {showPhoneDetail && postDetailPane}
          {showPostPane ? (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-start gap-6 lg:gap-8">
              <div className="min-w-0">{mainColumn}</div>
              {postDetailPane}
            </div>
          ) : (
            mainColumn
          )}
        </main>
      </div>

      {/* PHONE TAB BAR (< sm) and TABLET DOCK (sm to < lg) */}
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--header-bg)] pb-safe backdrop-blur-xl backdrop-saturate-150 sm:inset-x-auto sm:bottom-4 sm:left-1/2 sm:w-[min(560px,calc(100vw-120px))] sm:-translate-x-1/2 sm:rounded-[var(--card-radius)] sm:border sm:border-[var(--border-strong)] sm:pb-0 lg:hidden"
      >
        <div className="grid h-[var(--tabbar)] grid-cols-4 items-center sm:h-16 sm:grid-cols-5">
          {dockItems.map((tab) => {
            const Icon = tab.icon;
            if (tab.id === 'compose') {
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => openComposer()}
                  className="grid h-full grid-rows-[32px_auto] place-items-center gap-1 text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  <span className="flex h-8 w-12 items-center justify-center rounded-[var(--control-radius)] bg-[var(--accent)] text-[var(--text-ink)]">
                    <Plus className="h-5 w-5" />
                  </span>
                  Card
                </button>
              );
            }
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => (tab.id === 'preferences' ? openSettings(null) : setActiveTab(tab.id))}
                aria-current={active ? 'page' : undefined}
                className={`${tab.id === 'agents' ? 'hidden sm:grid' : 'grid'} h-full grid-rows-[32px_auto] place-items-center gap-1 text-[11px] font-semibold transition-colors ${
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="h-[22px] w-[22px]" active={active} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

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
          setOpenPostId(createdPost.id);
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
          onOpenVoiceSettings={() => openSettings('voice')}
          hideFabOnPhone={activeTab === 'chat' || activeTab === 'preferences' || showPhoneDetail}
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
          onOpenSettings={() => openSettings('notifications')}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}


/** A decision card still waiting on the owner. */
function isPendingDecision(post: PostRecord): boolean {
  return post.post_type === 'decision' && post.status === 'active';
}

export default function App() {
  const isOAuthAuthorize =
    typeof window !== 'undefined' && window.location.pathname === '/oauth/authorize';

  if (isOAuthAuthorize) {
    return (
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-secondary)]">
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
