import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Bell, CheckCheck, Settings2, Trash2, X } from 'lucide-react';
import type { FeedNotificationItem } from '../lib/notifications';
import { useModalFocus } from '../lib/useModalFocus';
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
  /**
   * Kept for API compatibility. The panel no longer shows its own "turn on alerts" prompt:
   * the feed shows that prompt once (App.tsx), and Settings > Alerts owns the toggle.
   */
  onEnableBrowserNotifications?: () => Promise<NotificationPermission | 'unsupported'>;
  onOpenSettings: () => void;
}

const ICON_BUTTON =
  'flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-[var(--control-radius)] px-2.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]';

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
  onOpenSettings,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useModalFocus(open, overlayRef, { onClose, initialFocus: headingRef });

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={overlayRef}
      className="ovl-scrim fixed inset-0 z-[90] flex items-start justify-end sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notifications-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ovl-panel flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-b-[var(--card-radius)] sm:mt-12 sm:max-w-md sm:rounded-[var(--card-radius)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2 pl-4 pr-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2
              id="notifications-heading"
              ref={headingRef}
              tabIndex={-1}
              className="text-[17px] font-[850] text-[var(--text-primary)] outline-none"
            >
              Notifications
            </h2>
            {unreadCount > 0 && (
              <span className="font-mono text-[13px] tabular-nums text-[var(--text-muted)]">
                {unreadCount} new
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                aria-label="Mark all read"
                title="Mark all read"
                className={`${ICON_BUTTON} text-[13px] font-medium`}
              >
                <CheckCheck className="h-4 w-4" aria-hidden="true" />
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
              className={ICON_BUTTON}
            >
              <Settings2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className={ICON_BUTTON}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {browserPermission === 'denied' && (
          <p className="border-b border-[var(--border-subtle)] px-4 py-2.5 text-[13px] leading-snug text-[var(--text-muted)]">
            Browser alerts are blocked for this site. Allow them in your browser&rsquo;s site settings to get alerts outside the app.
          </p>
        )}

        {/* Notification list */}
        <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">All caught up</p>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                New agent briefs, decision requests and replies show up here.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const isDecision = item.kind === 'decision';
              const isUrgent = item.priority === 'urgent';
              const dot = isUrgent
                ? 'bg-[var(--danger)]'
                : isDecision
                  ? 'bg-[var(--warning)]'
                  : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNotification(item)}
                  className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-surface-hover)]"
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
                    {dot && (
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-surface)] ${dot}`}
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-[15px] leading-snug text-[var(--text-primary)] ${
                          item.read ? 'font-medium' : 'font-semibold'
                        }`}
                      >
                        {item.title}
                      </span>
                      {!item.read && (
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]">
                          <span className="sr-only">Unread</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {item.body}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 font-mono text-[13px] text-[var(--text-muted)]">
                      <span>{item.channel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatRelativeTime(item.createdAt)}</span>
                      {isDecision && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--warning)]">Decision</span>
                        </>
                      )}
                      {isUrgent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[var(--danger)]">Urgent</span>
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
          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] py-1 pl-4 pr-2">
            <span className="text-[13px] text-[var(--text-muted)]">
              {notifications.length} recent alert{notifications.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--control-radius)] px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--danger)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="pointer-events-none fixed bottom-[calc(var(--tabbar)+80px+env(safe-area-inset-bottom))] left-1/2 z-[80] w-max max-w-[calc(100%-32px)] -translate-x-1/2 sm:bottom-[104px] lg:bottom-8 lg:left-[calc(50%+var(--rail)/2)]"
      aria-live="polite"
    >
      {/* One toast at a time: the newest (the hook prepends). The rest wait in the notification center. */}
      {toasts.slice(0, 1).map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex max-w-[520px] items-center gap-1 ovl-toast rounded-[var(--control-radius)] bg-[var(--text-primary)] py-1 pl-1 pr-1 text-[var(--bg-canvas)]"
        >
          <button
            type="button"
            onClick={() => onSelect(toast)}
            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[calc(var(--control-radius)-4px)] pl-2 pr-2 text-left hover:bg-[color-mix(in_oklab,var(--bg-canvas)_8%,transparent)]"
          >
            <AgentAvatar
              name={toast.agentName}
              platform={toast.agentPlatform}
              lastActiveAt={toast.createdAt}
              customAvatarUrl={customAvatars[toast.agentId]}
              size="xs"
              showStatusDot={false}
            />
            <span className="min-w-0 truncate text-sm font-semibold">{toast.title}</span>
            <span className="shrink-0 text-sm font-semibold underline underline-offset-2">View</span>
          </button>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss alert"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[calc(var(--control-radius)-4px)] hover:bg-[color-mix(in_oklab,var(--bg-canvas)_8%,transparent)]"
          >
            <X className="h-4 w-4" />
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
  if (count <= 0) return null;

  return (
    <div className="mb-3 flex justify-center">
      <button
        type="button"
        onClick={onLoadNewPosts}
        className="arc-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-[var(--control-radius)] px-4 py-1.5 text-sm font-semibold transition-transform active:scale-95"
      >
        <ArrowUp className="h-3.5 w-3.5" />
        <span>
          {count} new post{count === 1 ? '' : 's'} — tap to refresh
        </span>
      </button>
    </div>
  );
};
