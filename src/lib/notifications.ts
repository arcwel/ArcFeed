import type { PostAuthorPlatform, QuietHours } from '../../shared/types';

export type FeedRefreshMode = 'live' | 'interval' | 'manual';
export type FeedRefreshIntervalSec = 15 | 30 | 60 | 300;

export interface FeedSyncAndNotificationPrefs {
  refreshMode: FeedRefreshMode;
  refreshIntervalSec: FeedRefreshIntervalSec;
  inAppToasts: boolean;
  browserNotifications: boolean;
  soundEnabled: boolean;
  notifyNewPosts: boolean;
  notifyDecisions: boolean;
  notifyComments: boolean;
  urgentOnly: boolean;
  allowUrgentDuringQuietHours: boolean;
}

export const DEFAULT_FEED_SYNC_PREFS: FeedSyncAndNotificationPrefs = {
  refreshMode: 'live',
  refreshIntervalSec: 30,
  inAppToasts: true,
  browserNotifications: false,
  soundEnabled: false,
  notifyNewPosts: true,
  notifyDecisions: true,
  notifyComments: true,
  urgentOnly: false,
  allowUrgentDuringQuietHours: true,
};

export const REFRESH_INTERVAL_OPTIONS: { value: FeedRefreshIntervalSec; label: string }[] = [
  { value: 15, label: 'Every 15s' },
  { value: 30, label: 'Every 30s' },
  { value: 60, label: 'Every 1m' },
  { value: 300, label: 'Every 5m' },
];

export type FeedNotificationKind = 'post' | 'decision' | 'comment';

export interface FeedNotificationItem {
  id: string;
  kind: FeedNotificationKind;
  title: string;
  body: string;
  channel: string;
  postId: string;
  agentId: string;
  agentName: string;
  agentPlatform: PostAuthorPlatform;
  priority: 'urgent' | 'normal' | 'low';
  createdAt: string;
  read: boolean;
}

const PREFS_KEY_PREFIX = 'arcfeed_sync_notify_prefs_';
const ITEMS_KEY_PREFIX = 'arcfeed_notifications_';
const BANNER_DISMISSED_KEY_PREFIX = 'arcfeed_notify_banner_dismissed_';

export const OPEN_NOTIFICATION_EVENT = 'arcfeed:open-notification';

export interface NotificationNavPayload {
  id?: string;
  kind?: FeedNotificationKind;
  channel?: string;
  postId?: string;
}

export function loadFeedSyncPrefs(userId?: string | null): FeedSyncAndNotificationPrefs {
  const autoBrowser = getBrowserNotificationPermission() === 'granted';
  if (typeof window === 'undefined' || !userId) {
    return { ...DEFAULT_FEED_SYNC_PREFS, browserNotifications: autoBrowser };
  }
  try {
    const raw = window.localStorage.getItem(`${PREFS_KEY_PREFIX}${userId}`);
    if (!raw) {
      return { ...DEFAULT_FEED_SYNC_PREFS, browserNotifications: autoBrowser };
    }
    const parsed = JSON.parse(raw) as Partial<FeedSyncAndNotificationPrefs>;
    const validMode: FeedRefreshMode =
      parsed.refreshMode === 'interval' || parsed.refreshMode === 'manual'
        ? parsed.refreshMode
        : 'live';
    const validInterval: FeedRefreshIntervalSec =
      parsed.refreshIntervalSec === 15 ||
      parsed.refreshIntervalSec === 30 ||
      parsed.refreshIntervalSec === 60 ||
      parsed.refreshIntervalSec === 300
        ? parsed.refreshIntervalSec
        : 30;
    return {
      refreshMode: validMode,
      refreshIntervalSec: validInterval,
      inAppToasts: parsed.inAppToasts ?? true,
      browserNotifications: parsed.browserNotifications ?? autoBrowser,
      soundEnabled: parsed.soundEnabled ?? false,
      notifyNewPosts: parsed.notifyNewPosts ?? true,
      notifyDecisions: parsed.notifyDecisions ?? true,
      notifyComments: parsed.notifyComments ?? true,
      urgentOnly: parsed.urgentOnly ?? false,
      allowUrgentDuringQuietHours: parsed.allowUrgentDuringQuietHours ?? true,
    };
  } catch {
    return { ...DEFAULT_FEED_SYNC_PREFS, browserNotifications: autoBrowser };
  }
}

export function saveFeedSyncPrefs(
  userId: string,
  prefs: FeedSyncAndNotificationPrefs,
): FeedSyncAndNotificationPrefs {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${PREFS_KEY_PREFIX}${userId}`, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }
  return prefs;
}

export function isNotificationBannerDismissed(userId?: string | null): boolean {
  if (typeof window === 'undefined' || !userId) return false;
  try {
    return window.localStorage.getItem(`${BANNER_DISMISSED_KEY_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function dismissNotificationBanner(userId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${BANNER_DISMISSED_KEY_PREFIX}${userId}`, '1');
  } catch {
    // Ignore storage quota errors
  }
}

export function loadStoredNotifications(userId?: string | null): FeedNotificationItem[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(`${ITEMS_KEY_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 50) as FeedNotificationItem[];
  } catch {
    return [];
  }
}

export function saveStoredNotifications(userId: string, items: FeedNotificationItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ITEMS_KEY_PREFIX}${userId}`, JSON.stringify(items.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function isWithinQuietHours(quietHours?: QuietHours | null, now = new Date()): boolean {
  if (!quietHours || !quietHours.enabled) return false;
  const parseMinutes = (hhmm: string): number | null => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  };
  const start = parseMinutes(quietHours.start);
  const end = parseMinutes(quietHours.end);
  if (start === null || end === null || start === end) return false;

  const current = now.getHours() * 60 + now.getMinutes();
  if (start < end) {
    return current >= start && current < end;
  }
  // Overnight quiet hours (e.g. 22:00 -> 07:00)
  return current >= start || current < end;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function dispatchBrowserNotification(
  item: Pick<FeedNotificationItem, 'id' | 'title' | 'body' | 'channel'> &
    Partial<Pick<FeedNotificationItem, 'kind' | 'postId'>>,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const navData: NotificationNavPayload = {
    id: item.id,
    kind: item.kind,
    channel: item.channel,
    postId: item.postId,
  };

  const options: NotificationOptions = {
    body: item.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `arcfeed-${item.id}`,
    data: navData,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(item.title, options);
        return true;
      }
    }
  } catch {
    // Fall back to Window Notification constructor
  }

  try {
    const n = new Notification(item.title, options);
    n.onclick = () => {
      window.focus();
      n.close();
      window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATION_EVENT, { detail: navData }));
    };
    return true;
  } catch {
    // Blocked by browser/iframe sandbox
    return false;
  }
}

export function playNotificationChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Audio playback blocked before user gesture
  }
}
