import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CommentRecord, PostRecord, QuietHours } from '../../shared/types';
import {
  DEFAULT_FEED_SYNC_PREFS,
  OPEN_NOTIFICATION_EVENT,
  dispatchBrowserNotification,
  getBrowserNotificationPermission,
  isWithinQuietHours,
  loadFeedSyncPrefs,
  loadStoredNotifications,
  playNotificationChime,
  requestBrowserNotificationPermission,
  saveFeedSyncPrefs,
  saveStoredNotifications,
  type FeedNotificationItem,
  type FeedSyncAndNotificationPrefs,
  type NotificationNavPayload,
} from '../lib/notifications';

interface UseFeedNotificationsArgs {
  userId: string | null;
  dataLoading: boolean;
  posts: PostRecord[];
  comments: CommentRecord[];
  quietHours?: QuietHours | null;
  onRefreshFeed: () => Promise<{ syncedMutations: number }>;
  onOpenNotification?: (payload: NotificationNavPayload) => void;
}

export function useFeedNotifications({
  userId,
  dataLoading,
  posts,
  comments,
  quietHours,
  onRefreshFeed,
  onOpenNotification,
}: UseFeedNotificationsArgs) {
  const [prefs, setPrefs] = useState<FeedSyncAndNotificationPrefs>(() => loadFeedSyncPrefs(userId));
  const [notifications, setNotifications] = useState<FeedNotificationItem[]>(() =>
    loadStoredNotifications(userId),
  );
  const [activeToasts, setActiveToasts] = useState<FeedNotificationItem[]>([]);
  const [queuedNewPostIds, setQueuedNewPostIds] = useState<string[]>([]);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationPermission(),
  );
  const onOpenNotificationRef = useRef(onOpenNotification);
  onOpenNotificationRef.current = onOpenNotification;

  // Baselines so initial Firestore hydration never triggers spam notifications
  const hydratedRef = useRef(false);
  const seenPostIdsRef = useRef<Set<string>>(new Set());
  const seenCommentIdsRef = useRef<Set<string>>(new Set());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const postsByIdRef = useRef<Map<string, PostRecord>>(new Map());

  postsByIdRef.current = new Map(posts.map((p) => [p.id, p]));

  // Reset per-user state when switching accounts or signing out
  useEffect(() => {
    hydratedRef.current = false;
    seenPostIdsRef.current = new Set();
    seenCommentIdsRef.current = new Set();
    setQueuedNewPostIds([]);
    setActiveToasts([]);
    setPrefs(loadFeedSyncPrefs(userId));
    setNotifications(loadStoredNotifications(userId));
    setBrowserPermission(getBrowserNotificationPermission());
  }, [userId]);

  // Clean up toast timers on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  // Listen for clicks on native browser or PWA service worker notifications & re-sync permission on focus
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleCustomOpen = (event: Event) => {
      const detail = (event as CustomEvent<NotificationNavPayload>).detail;
      if (detail) onOpenNotificationRef.current?.(detail);
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'ARCFEED_OPEN_NOTIFICATION' && event.data.notification) {
        onOpenNotificationRef.current?.(event.data.notification as NotificationNavPayload);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setBrowserPermission(getBrowserNotificationPermission());
      }
    };

    window.addEventListener(OPEN_NOTIFICATION_EVENT, handleCustomOpen);
    document.addEventListener('visibilitychange', handleVisibility);
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    sw?.addEventListener('message', handleSwMessage);

    return () => {
      window.removeEventListener(OPEN_NOTIFICATION_EVENT, handleCustomOpen);
      document.removeEventListener('visibilitychange', handleVisibility);
      sw?.removeEventListener('message', handleSwMessage);
    };
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<FeedSyncAndNotificationPrefs>) => {
      setPrefs((prev) => {
        const next: FeedSyncAndNotificationPrefs = { ...prev, ...patch };
        if (userId) saveFeedSyncPrefs(userId, next);
        return next;
      });
    },
    [userId],
  );

  // Immediately release any queued posts when switching back to Live mode
  useEffect(() => {
    if (prefs.refreshMode === 'live' && queuedNewPostIds.length > 0) {
      setQueuedNewPostIds([]);
    }
  }, [prefs.refreshMode, queuedNewPostIds.length]);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setActiveToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const emitNotification = useCallback(
    (item: FeedNotificationItem, options?: { forceToast?: boolean; forceBrowser?: boolean }) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === item.id)) return prev;
        const next = [item, ...prev].slice(0, 50);
        if (userId) saveStoredNotifications(userId, next);
        return next;
      });

      const inQuiet = isWithinQuietHours(quietHours);
      const quietAllows =
        !inQuiet || (prefs.allowUrgentDuringQuietHours && item.priority === 'urgent');

      if (options?.forceToast || (prefs.inAppToasts && quietAllows)) {
        setActiveToasts((prev) => {
          if (prev.some((t) => t.id === item.id)) return prev;
          return [item, ...prev].slice(0, 3);
        });
        const existingTimer = toastTimersRef.current.get(item.id);
        if (existingTimer) clearTimeout(existingTimer);
        const timer = setTimeout(() => {
          toastTimersRef.current.delete(item.id);
          setActiveToasts((prev) => prev.filter((t) => t.id !== item.id));
        }, 6500);
        toastTimersRef.current.set(item.id, timer);
      }

      if (
        (options?.forceBrowser || (prefs.browserNotifications && quietAllows)) &&
        getBrowserNotificationPermission() === 'granted'
      ) {
        void dispatchBrowserNotification(item);
      }

      if (prefs.soundEnabled && quietAllows) {
        playNotificationChime();
      }
    },
    [
      userId,
      quietHours,
      prefs.allowUrgentDuringQuietHours,
      prefs.inAppToasts,
      prefs.browserNotifications,
      prefs.soundEnabled,
    ],
  );

  // Detect brand-new posts and agent comments after initial hydration
  useEffect(() => {
    if (!userId || dataLoading) return;

    if (!hydratedRef.current) {
      seenPostIdsRef.current = new Set(posts.map((p) => p.id));
      seenCommentIdsRef.current = new Set(comments.map((c) => c.id));
      hydratedRef.current = true;
      return;
    }

    // 1. New Posts
    const newlyArrivedPosts = posts.filter((p) => !seenPostIdsRef.current.has(p.id));
    if (newlyArrivedPosts.length > 0) {
      for (const post of newlyArrivedPosts) {
        seenPostIdsRef.current.add(post.id);
      }

      // Queue new posts in interval/manual mode so the feed doesn't jump mid-scroll
      if (prefs.refreshMode !== 'live') {
        const newActiveIds = newlyArrivedPosts
          .filter((p) => p.status !== 'dismissed')
          .map((p) => p.id);
        if (newActiveIds.length > 0) {
          setQueuedNewPostIds((prev) => Array.from(new Set([...newActiveIds, ...prev])));
        }
      }

      // Emit notifications for qualifying posts
      for (const post of newlyArrivedPosts) {
        if (post.status === 'dismissed') continue;
        if (prefs.urgentOnly && post.priority !== 'urgent') continue;

        const isDecision = post.post_type === 'decision';
        if (isDecision && !prefs.notifyDecisions) continue;
        if (!isDecision && !prefs.notifyNewPosts) continue;

        const snippet = post.body_md.replace(/[#*_`>\[\]()]/g, '').trim().slice(0, 140);
        emitNotification({
          id: `post:${post.id}`,
          kind: isDecision ? 'decision' : 'post',
          title: isDecision
            ? `${post.agent_name} requested a decision`
            : `${post.agent_name} posted in ${post.channel}`,
          body: snippet ? `${post.title} — ${snippet}` : post.title,
          channel: post.channel,
          postId: post.id,
          agentId: post.agent_id,
          agentName: post.agent_name,
          agentPlatform: post.agent_platform,
          priority: post.priority,
          createdAt: post.created_at,
          read: false,
        });
      }
    }

    // 2. New Agent Comments / Mentions
    const newlyArrivedComments = comments.filter((c) => !seenCommentIdsRef.current.has(c.id));
    if (newlyArrivedComments.length > 0) {
      for (const comment of newlyArrivedComments) {
        seenCommentIdsRef.current.add(comment.id);
      }

      if (prefs.notifyComments) {
        for (const comment of newlyArrivedComments) {
          // Only notify on external agent replies (don't notify user about their own comments)
          if (comment.author_type !== 'agent') continue;
          const parentPost = postsByIdRef.current.get(comment.post_id);
          const priority = parentPost?.priority ?? 'normal';
          if (prefs.urgentOnly && priority !== 'urgent') continue;

          const preview = comment.body_md.replace(/[#*_`>]/g, '').trim().slice(0, 140);
          emitNotification({
            id: `comment:${comment.id}`,
            kind: 'comment',
            title: `${comment.author_name} replied${parentPost ? ` on "${parentPost.title.slice(0, 48)}"` : ''}`,
            body: preview || 'New agent reply in thread.',
            channel: parentPost?.channel ?? '#main',
            postId: comment.post_id,
            agentId: comment.author_id,
            agentName: comment.author_name,
            agentPlatform: parentPost?.agent_platform ?? 'claude',
            priority,
            createdAt: comment.created_at,
            read: false,
          });
        }
      }
    }
  }, [
    userId,
    dataLoading,
    posts,
    comments,
    prefs.refreshMode,
    prefs.urgentOnly,
    prefs.notifyDecisions,
    prefs.notifyNewPosts,
    prefs.notifyComments,
    emitNotification,
  ]);

  // Prune any queued post IDs that no longer exist or were dismissed
  useEffect(() => {
    if (queuedNewPostIds.length === 0) return;
    const activeIds = new Set(posts.filter((p) => p.status !== 'dismissed').map((p) => p.id));
    setQueuedNewPostIds((prev) => {
      const filtered = prev.filter((id) => activeIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [posts, queuedNewPostIds.length]);

  const flushAndRefresh = useCallback(async () => {
    setQueuedNewPostIds([]);
    await onRefreshFeed();
  }, [onRefreshFeed]);

  // Scheduled auto-refresh interval when refreshMode === 'interval'
  useEffect(() => {
    if (!userId || prefs.refreshMode !== 'interval') return;
    const ms = prefs.refreshIntervalSec * 1000;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void flushAndRefresh();
    }, ms);
    return () => clearInterval(timer);
  }, [userId, prefs.refreshMode, prefs.refreshIntervalSec, flushAndRefresh]);

  const queuedSet = useMemo(() => new Set(queuedNewPostIds), [queuedNewPostIds]);

  // Visible posts hide newly buffered posts until interval tick or manual tap
  const visiblePosts = useMemo(() => {
    if (prefs.refreshMode === 'live' || queuedSet.size === 0) return posts;
    return posts.filter((p) => !queuedSet.has(p.id));
  }, [posts, prefs.refreshMode, queuedSet]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const markNotificationRead = useCallback(
    (id: string) => {
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === id ? { ...n, read: true } : n));
        if (userId) saveStoredNotifications(userId, next);
        return next;
      });
      dismissToast(id);
    },
    [userId, dismissToast],
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      if (userId) saveStoredNotifications(userId, next);
      return next;
    });
  }, [userId]);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    if (userId) saveStoredNotifications(userId, []);
  }, [userId]);

  const enableBrowserNotifications = useCallback(async () => {
    const result = await requestBrowserNotificationPermission();
    setBrowserPermission(result);
    if (result === 'granted') {
      updatePrefs({ browserNotifications: true });
    }
    return result;
  }, [updatePrefs]);

  const sendTestNotification = useCallback(async (): Promise<{
    browserSent: boolean;
    permission: NotificationPermission | 'unsupported';
  }> => {
    let permission = getBrowserNotificationPermission();
    if (permission === 'default') {
      permission = await enableBrowserNotifications();
    } else {
      setBrowserPermission(permission);
    }

    const samplePost = posts[0];
    const testItem: FeedNotificationItem = {
      id: `test:${Date.now()}`,
      kind: samplePost?.post_type === 'decision' ? 'decision' : 'post',
      title: 'ArcFeed notifications are active',
      body: samplePost
        ? `Latest brief in ${samplePost.channel}: ${samplePost.title}`
        : 'You will be alerted here whenever agents post briefs, decisions, or replies.',
      channel: samplePost?.channel ?? '#main',
      postId: samplePost?.id ?? '',
      agentId: samplePost?.agent_id ?? 'system',
      agentName: samplePost?.agent_name ?? 'ArcFeed',
      agentPlatform: samplePost?.agent_platform ?? 'claude',
      priority: 'normal',
      createdAt: new Date().toISOString(),
      read: false,
    };

    emitNotification(testItem, {
      forceToast: true,
      forceBrowser: false,
    });

    let browserSent = false;
    if (permission === 'granted') {
      browserSent = await dispatchBrowserNotification(testItem);
    }

    return { browserSent, permission };
  }, [posts, emitNotification, enableBrowserNotifications]);

  return {
    prefs: prefs ?? DEFAULT_FEED_SYNC_PREFS,
    updatePrefs,
    visiblePosts,
    queuedNewCount: queuedNewPostIds.length,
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
  };
}
