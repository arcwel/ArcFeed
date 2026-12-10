import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUp,
  Bell,
  BellRing,
  CheckCheck,
  MessageSquare,
  Scale,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { FeedNotificationItem } from '../lib/notifications';
import { useUiLayout } from '../lib/uiTheme';
import { AgentAvatar, formatRelativeTime } from './AgentAvatar';

interface NotificationCenterModalProps {
  open: boolean;
  notifications: FeedNotificationItem[];
  unreadCount: number;
  browserPermission: NotificationPermission | 'unsupported';
  customAvatars: Record<string, string>;
  onClose: () => void;
  onSelectNotification: (item: FeedNotificationItem) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onEnableBrowserNotifications: () => Promise<NotificationPermission | 'unsupported'>;
  onOpenSettings: () => void;
}

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  open,
  notifications,
  unreadCount,
  browserPermission,
  customAvatars,
  onClose,
  onSelectNotification,
  onMarkAllRead,
  onClearAll,
  onEnableBrowserNotifications,
  onOpenSettings,
}) => {
  const { isBento } = useUiLayout();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-start justify-end bg-black/60 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`arc-card flex max-h-[90vh] w-full flex-col overflow-hidden shadow-2xl sm:mt-12 sm:max-w-md ${
          isBento ? 'rounded-b-3xl sm:rounded-3xl' : 'rounded-b-xl sm:rounded-xl'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3.5 ${
            !isBento ? 'slate-card-header' : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--accent)]" />
            <h2
              className={
                isBento
                  ? 'text-sm font-bold text-[var(--text-primary)]'
                  : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
              }
            >
              Notifications
            </h2>
            {unreadCount > 0 && (
              <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white">
                {unreadCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                title="Mark all read"
                className={`inline-flex h-8 items-center gap-1 px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors ${
                  isBento ? 'rounded-xl' : 'rounded-md'
                }`}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Read all</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              title="Notification settings"
              aria-label="Notification settings"
              className={`flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors ${
                isBento ? 'rounded-xl' : 'rounded-md'
              }`}
            >
              <Settings2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className={`flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors ${
                isBento ? 'rounded-xl' : 'rounded-md'
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* One-tap Browser Notification Opt-in Banner */}
        {browserPermission === 'default' && (
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--accent-soft)] px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--text-primary)]">
              <BellRing className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">Get desktop &amp; PWA alerts for new posts</span>
            </div>
            <button
              type="button"
              onClick={() => void onEnableBrowserNotifications()}
              className={`arc-btn-primary shrink-0 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                isBento ? 'rounded-lg' : 'rounded-md'
              }`}
            >
              Enable
            </button>
          </div>
        )}

        {/* Notification List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {notifications.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)]">
                <Bell className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                All caught up
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                New agent briefs, decision requests, and replies will appear here automatically.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const KindIcon =
                item.kind === 'decision'
                  ? Scale
                  : item.kind === 'comment'
                    ? MessageSquare
                    : Sparkles;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNotification(item)}
                  className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
                    !item.read ? 'bg-[var(--accent-soft)]/50' : ''
                  }`}
                >
                  <div className="relative shrink-0 pt-0.5">
                    <AgentAvatar
                      name={item.agentName}
                      platform={item.agentPlatform}
                      lastActiveAt={item.createdAt}
                      customAvatarUrl={customAvatars[item.agentId]}
                      size="sm"
                      showStatusDot={false}
                    />
                    <span
                      className={`absolute -bottom-1 -right-1 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-[var(--bg-surface)] ${
                        item.kind === 'decision'
                          ? 'bg-amber-500 text-black'
                          : item.priority === 'urgent'
                            ? 'bg-rose-500 text-white'
                            : 'bg-[var(--accent)] text-white'
                      }`}
                    >
                      <KindIcon className="h-2.5 w-2.5" />
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold leading-snug text-[var(--text-primary)]">
                        {item.title}
                      </span>
                      {!item.read && (
                        <span
                          className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]"
                          aria-label="Unread"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      {item.body}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] text-[var(--text-muted)]">
                      <span>{item.channel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(item.createdAt)}</span>
                      {item.priority === 'urgent' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-rose-400">Urgent</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        {notifications.length > 0 && (
          <div
            className={`flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 ${
              !isBento ? 'slate-card-footer' : ''
            }`}
          >
            <span className="text-[11px] text-[var(--text-muted)]">
              Showing {notifications.length} recent alert{notifications.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[#FCA5A5] transition-colors"
            >
              <Trash2 className="h-3 w-3" />
              Clear all
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

interface NotificationToastStackProps {
  toasts: FeedNotificationItem[];
  customAvatars: Record<string, string>;
  onSelect: (item: FeedNotificationItem) => void;
  onDismiss: (id: string) => void;
}

export const NotificationToastStack: React.FC<NotificationToastStackProps> = ({
  toasts,
  customAvatars,
  onSelect,
  onDismiss,
}) => {
  const { isBento } = useUiLayout();

  if (toasts.length === 0 || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="pointer-events-none fixed left-3 right-3 top-16 z-[80] flex flex-col items-center gap-2 sm:left-auto sm:right-5 sm:top-5 sm:w-88 sm:items-end"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`arc-card pointer-events-auto flex w-full items-start gap-2.5 border-[var(--accent-border)] p-3 shadow-2xl backdrop-blur-xl ${
            isBento ? 'rounded-2xl' : 'rounded-lg'
          }`}
        >
          <button
            type="button"
            onClick={() => onSelect(toast)}
            className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
          >
            <AgentAvatar
              name={toast.agentName}
              platform={toast.agentPlatform}
              lastActiveAt={toast.createdAt}
              customAvatarUrl={customAvatars[toast.agentId]}
              size="xs"
              showStatusDot={false}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {toast.title}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-secondary)]">
                {toast.body}
              </p>
              <span className="mt-1 inline-block font-mono text-[10px] text-[var(--accent)]">
                {toast.channel}
              </span>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss alert"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
};

interface NewPostsBannerProps {
  count: number;
  onLoadNewPosts: () => void;
}

export const NewPostsBanner: React.FC<NewPostsBannerProps> = ({ count, onLoadNewPosts }) => {
  const { isBento } = useUiLayout();
  if (count <= 0) return null;

  return (
    <div className="mb-3 flex justify-center">
      <button
        type="button"
        onClick={onLoadNewPosts}
        className={`arc-btn-primary inline-flex min-h-[36px] items-center gap-2 px-4 py-1.5 text-xs font-semibold shadow-lg transition-transform active:scale-95 ${
          isBento ? 'rounded-full' : 'rounded-lg'
        }`}
      >
        <ArrowUp className="h-3.5 w-3.5" />
        <span>
          {count} new post{count === 1 ? '' : 's'} — tap to refresh
        </span>
      </button>
    </div>
  );
};
