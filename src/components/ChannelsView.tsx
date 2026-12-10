import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Home,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  MAIN_CHANNEL,
  PLATFORM_META,
  SAVED_CHANNEL,
  isValidChannel,
  normalizeChannelSlug,
  type AgentRecord,
  type ChannelRecord,
  type ChannelStatus,
  type PostRecord,
} from '../../shared/types';
import { useUiLayout } from '../lib/uiTheme';
import { AgentAvatar, BotBrandMark } from './AgentAvatar';
import { ChannelsIcon, LockDuotoneIcon, SavedIcon } from './ArcIcons';

export interface ChannelMetaEntry {
  description: string;
  is_private: boolean;
  isMain: boolean;
  isBuiltIn: boolean;
  status: ChannelStatus;
}

interface ChannelsViewProps {
  activeChannels: string[];
  closedChannels: ChannelRecord[];
  channelMeta: Record<string, ChannelMetaEntry>;
  agents: AgentRecord[];
  posts: PostRecord[];
  savedCount?: number;
  customAvatars: Record<string, string>;
  onSelectChannel: (channel: string) => void;
  onOpenAgentsTab: () => void;
  onCreateChannel: (input: {
    name: string;
    description?: string;
    is_private?: boolean;
    agentAssignments?: Record<string, { read: boolean; write: boolean }>;
  }) => Promise<{ slug: string }>;
  onReopenChannel: (slug: string) => Promise<void>;
  onCloseOrDeleteChannel: (
    slug: string,
    mode: 'closed' | 'deleted',
  ) => Promise<{ slug: string; mode: 'closed' | 'deleted'; movedPosts: number }>;
  onSetChannelAgentAccess: (
    channelSlug: string,
    agentId: string,
    access: { read: boolean; write: boolean },
  ) => Promise<void>;
}

interface StatusBanner {
  message: string;
  showMainLink?: boolean;
}

export const ChannelsView: React.FC<ChannelsViewProps> = ({
  activeChannels,
  closedChannels,
  channelMeta,
  agents,
  posts,
  savedCount = 0,
  customAvatars,
  onSelectChannel,
  onOpenAgentsTab,
  onCreateChannel,
  onReopenChannel,
  onCloseOrDeleteChannel,
  onSetChannelAgentAccess,
}) => {
  const { isBento } = useUiLayout();

  // Create channel drawer state
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newIsPrivate, setNewIsPrivate] = useState(false);
  const [newAssignments, setNewAssignments] = useState<
    Record<string, { read: boolean; write: boolean }>
  >({});
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Per-channel expanded panels
  const [managingAgentsFor, setManagingAgentsFor] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    slug: string;
    mode: 'closed' | 'deleted';
  } | null>(null);
  const [busyChannel, setBusyChannel] = useState<string | null>(null);
  const [busyAgentKey, setBusyAgentKey] = useState<string | null>(null);
  const [closedExpanded, setClosedExpanded] = useState(false);
  const [statusBanner, setStatusBanner] = useState<StatusBanner | null>(null);

  const normalizedPreview = normalizeChannelSlug(newName);
  const previewValid = normalizedPreview.length > 1 && isValidChannel(normalizedPreview);

  const toggleNewAgentPermission = (agentId: string, field: 'read' | 'write') => {
    setNewAssignments((prev) => {
      const current = prev[agentId] ?? { read: false, write: false };
      return {
        ...prev,
        [agentId]: {
          ...current,
          [field]: !current[field],
        },
      };
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!previewValid) {
      setFormError('Enter a channel name using letters, numbers, or hyphens.');
      return;
    }
    setCreating(true);
    try {
      const { slug } = await onCreateChannel({
        name: newName,
        description: newDescription,
        is_private: newIsPrivate,
        agentAssignments: newAssignments,
      });
      setNewName('');
      setNewDescription('');
      setNewIsPrivate(false);
      setNewAssignments({});
      setCreatorOpen(false);
      setStatusBanner({ message: `Created ${slug} and synced channel scopes.` });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create channel.');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmCloseOrDelete = async () => {
    if (!pendingAction) return;
    const { slug, mode } = pendingAction;
    setBusyChannel(slug);
    try {
      const result = await onCloseOrDeleteChannel(slug, mode);
      setPendingAction(null);
      if (managingAgentsFor === slug) setManagingAgentsFor(null);
      const verb = mode === 'closed' ? 'Closed' : 'Deleted';
      const movedNote =
        result.movedPosts > 0
          ? ` — ${result.movedPosts} post${result.movedPosts === 1 ? '' : 's'} moved to ${MAIN_CHANNEL}.`
          : ` — no posts needed migration.`;
      setStatusBanner({
        message: `${verb} ${result.slug}${movedNote}`,
        showMainLink: result.movedPosts > 0,
      });
    } catch (err) {
      setStatusBanner({
        message: err instanceof Error ? err.message : 'Unable to update channel.',
      });
    } finally {
      setBusyChannel(null);
    }
  };

  const handleReopen = async (slug: string) => {
    setBusyChannel(slug);
    try {
      await onReopenChannel(slug);
      setStatusBanner({ message: `Reopened ${slug}. You can now assign agents to it again.` });
    } finally {
      setBusyChannel(null);
    }
  };

  const handleDeleteClosed = async (slug: string) => {
    setBusyChannel(slug);
    try {
      await onCloseOrDeleteChannel(slug, 'deleted');
      setStatusBanner({ message: `Removed ${slug} permanently.` });
    } finally {
      setBusyChannel(null);
    }
  };

  const handleToggleAgentAccess = async (
    channelSlug: string,
    agent: AgentRecord,
    field: 'read' | 'write',
  ) => {
    const key = `${channelSlug}:${agent.id}:${field}`;
    setBusyAgentKey(key);
    try {
      const currentRead = agent.read_channels.includes(channelSlug);
      const currentWrite = agent.write_channels.includes(channelSlug);
      await onSetChannelAgentAccess(channelSlug, agent.id, {
        read: field === 'read' ? !currentRead : currentRead,
        write: field === 'write' ? !currentWrite : currentWrite,
      });
    } finally {
      setBusyAgentKey(null);
    }
  };

  // Shared inline creator form
  const creatorPanel = creatorOpen && (
    <section
      className={`arc-card overflow-hidden ${isBento ? 'p-4 sm:p-5' : ''}`}
      aria-label="Create new channel"
    >
      {!isBento && (
        <div className="slate-card-header flex items-center justify-between px-4 py-2.5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            New Channel Scope
          </span>
          <button
            type="button"
            onClick={() => {
              setCreatorOpen(false);
              setFormError(null);
            }}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            aria-label="Close channel creator"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <form onSubmit={handleCreateSubmit} className={`space-y-4 ${isBento ? '' : 'p-4 sm:p-5'}`}>
        {isBento && (
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Create Channel</h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Add a scoped stream and optionally assign agents right away.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCreatorOpen(false);
                setFormError(null);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Close channel creator"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="new-channel-name"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Channel Name
            </label>
            <input
              id="new-channel-name"
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                setFormError(null);
              }}
              placeholder="e.g. product-launch"
              maxLength={64}
              className="arc-input mt-1.5 min-h-[40px] w-full px-3 font-mono text-xs"
            />
            <div className="mt-1 flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-muted)]">Normalized slug:</span>
              <span
                className={`font-mono font-semibold ${
                  previewValid ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {normalizedPreview || '#channel-name'}
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="new-channel-desc"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Description (Optional)
            </label>
            <input
              id="new-channel-desc"
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="What updates belong in this channel?"
              maxLength={240}
              className="arc-input mt-1.5 min-h-[40px] w-full px-3 text-xs"
            />
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={newIsPrivate}
                onChange={(e) => setNewIsPrivate(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-emerald-500"
              />
              <span>Mark as private / isolated local scope</span>
            </label>
          </div>
        </div>

        {/* Optional Initial Agent Assignments */}
        {agents.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Assign Agents (Optional)
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Can be changed anytime
              </span>
            </div>
            <div className="arc-inset divide-y divide-[var(--border-subtle)] overflow-hidden">
              {agents.map((agent) => {
                const state = newAssignments[agent.id] ?? { read: false, write: false };
                return (
                  <div
                    key={agent.id}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AgentAvatar
                        name={agent.name}
                        platform={agent.platform}
                        lastActiveAt={agent.last_active_at}
                        customAvatarUrl={customAvatars[agent.id]}
                        size="xs"
                        showStatusDot={false}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {agent.name}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          {PLATFORM_META[agent.platform]?.shortLabel}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleNewAgentPermission(agent.id, 'read')}
                        className={`min-h-[28px] border px-2.5 font-mono text-[11px] font-semibold transition-colors ${
                          isBento ? 'rounded-lg' : 'rounded-md'
                        } ${
                          state.read
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                        }`}
                      >
                        Read
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleNewAgentPermission(agent.id, 'write')}
                        className={`min-h-[28px] border px-2.5 font-mono text-[11px] font-semibold transition-colors ${
                          isBento ? 'rounded-lg' : 'rounded-md'
                        } ${
                          state.write
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                        }`}
                      >
                        Write
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {formError && <p className="text-xs text-[#FCA5A5]">{formError}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setCreatorOpen(false);
              setFormError(null);
            }}
            className={`arc-btn-secondary min-h-[38px] px-3.5 text-xs font-medium ${
              isBento ? 'rounded-xl' : 'rounded-lg'
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={creating || !previewValid}
            className={`arc-btn-primary inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold disabled:opacity-50 ${
              isBento ? 'rounded-xl' : 'rounded-lg'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? 'Creating...' : `Create ${previewValid ? normalizedPreview : 'Channel'}`}
          </button>
        </div>
      </form>
    </section>
  );

  // Reusable inline agent assignment matrix for a given channel
  const renderAgentAssignmentPanel = (channel: string) => (
    <div className="arc-inset mt-3 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Agent Access for {channel}
        </span>
        <button
          type="button"
          onClick={() => setManagingAgentsFor(null)}
          className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          Done
        </button>
      </div>

      {agents.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-xs text-[var(--text-secondary)]">
          <span>No agents connected yet.</span>
          <button
            type="button"
            onClick={onOpenAgentsTab}
            className="font-semibold text-[var(--accent)] hover:underline"
          >
            Connect an Agent →
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {agents.map((agent) => {
            const canRead = agent.read_channels.includes(channel);
            const canWrite = agent.write_channels.includes(channel);
            const readBusy = busyAgentKey === `${channel}:${agent.id}:read`;
            const writeBusy = busyAgentKey === `${channel}:${agent.id}:write`;

            return (
              <div
                key={agent.id}
                className="flex items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <AgentAvatar
                    name={agent.name}
                    platform={agent.platform}
                    lastActiveAt={agent.last_active_at}
                    customAvatarUrl={customAvatars[agent.id]}
                    size="xs"
                    showStatusDot={false}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {agent.name}
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)]">
                      {PLATFORM_META[agent.platform]?.shortLabel}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={readBusy}
                    onClick={() => void handleToggleAgentAccess(channel, agent, 'read')}
                    className={`inline-flex min-h-[28px] items-center gap-1 border px-2.5 font-mono text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                      isBento ? 'rounded-lg' : 'rounded-md'
                    } ${
                      canRead
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {canRead && <Check className="h-3 w-3 text-[var(--accent)]" />}
                    Read
                  </button>
                  <button
                    type="button"
                    disabled={writeBusy}
                    onClick={() => void handleToggleAgentAccess(channel, agent, 'write')}
                    className={`inline-flex min-h-[28px] items-center gap-1 border px-2.5 font-mono text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                      isBento ? 'rounded-lg' : 'rounded-md'
                    } ${
                      canWrite
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {canWrite && <Check className="h-3 w-3" />}
                    Write
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  // Reusable inline Close/Delete confirmation panel
  const renderConfirmPanel = (channel: string, postCount: number) => {
    if (!pendingAction || pendingAction.slug !== channel) return null;
    const isDelete = pendingAction.mode === 'deleted';
    const isBusy = busyChannel === channel;

    return (
      <div
        className={`mt-3 border p-3 ${
          isBento ? 'rounded-xl' : 'rounded-lg'
        } ${
          isDelete
            ? 'border-[#EF4444]/40 bg-[#EF4444]/10'
            : 'border-amber-500/40 bg-amber-500/10'
        }`}
      >
        <p className="text-xs font-semibold text-[var(--text-primary)]">
          {isDelete ? `Delete ${channel}?` : `Close ${channel}?`}
        </p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
          {postCount > 0 ? (
            <>
              All{' '}
              <strong className="font-mono text-[var(--text-primary)]">
                {postCount} post{postCount === 1 ? '' : 's'}
              </strong>{' '}
              in {channel} will be moved to{' '}
              <strong className="font-mono text-[var(--text-primary)]">{MAIN_CHANNEL}</strong>, and
              assigned agents will be unassigned.
            </>
          ) : (
            <>
              Any agents scoped to {channel} will be unassigned. Any future posts belong in{' '}
              <strong className="font-mono text-[var(--text-primary)]">{MAIN_CHANNEL}</strong>.
            </>
          )}{' '}
          {isDelete
            ? 'This removes the channel from your active directory.'
            : 'Closed channels can be reopened anytime below.'}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setPendingAction(null)}
            className={`arc-btn-secondary min-h-[32px] px-3 text-xs font-medium ${
              isBento ? 'rounded-lg' : 'rounded-md'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleConfirmCloseOrDelete()}
            className={`min-h-[32px] px-3 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
              isBento ? 'rounded-lg' : 'rounded-md'
            } ${
              isDelete
                ? 'bg-[#EF4444] hover:bg-[#DC2626]'
                : 'bg-amber-600 hover:bg-amber-500'
            }`}
          >
            {isBusy
              ? 'Moving posts...'
              : isDelete
                ? postCount > 0
                  ? `Delete & Move ${postCount} to ${MAIN_CHANNEL}`
                  : 'Delete Channel'
                : postCount > 0
                  ? `Close & Move ${postCount} to ${MAIN_CHANNEL}`
                  : 'Close Channel'}
          </button>
        </div>
      </div>
    );
  };

  // Closed Channels Collapsible Section (shared structure adapted to layout)
  const closedChannelsSection = closedChannels.length > 0 && (
    <section className="arc-card overflow-hidden">
      <button
        type="button"
        onClick={() => setClosedExpanded((v) => !v)}
        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
          !isBento ? 'slate-card-header' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <Archive className="h-4 w-4 text-[var(--text-muted)]" />
          <span
            className={
              isBento
                ? 'text-xs font-semibold text-[var(--text-primary)]'
                : 'font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]'
            }
          >
            Closed Channels ({closedChannels.length})
          </span>
        </div>
        {closedExpanded ? (
          <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
        )}
      </button>

      {closedExpanded && (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {closedChannels.map((rec) => {
            const isBusy = busyChannel === rec.slug;
            return (
              <div
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-[var(--text-secondary)]">
                    {rec.slug}
                  </div>
                  <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                    {rec.description || 'Posts were moved to #main when closed.'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleReopen(rec.slug)}
                    className={`arc-btn-secondary inline-flex min-h-[32px] items-center gap-1.5 px-2.5 text-xs font-medium disabled:opacity-50 ${
                      isBento ? 'rounded-xl' : 'rounded-md'
                    }`}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5 text-[var(--accent)]" />
                    Reopen
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDeleteClosed(rec.slug)}
                    className={`inline-flex min-h-[32px] items-center gap-1 border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-xs font-medium text-[#FCA5A5] hover:border-[#EF4444]/60 hover:bg-[#EF4444]/10 disabled:opacity-50 ${
                      isBento ? 'rounded-xl' : 'rounded-md'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  // Feedback banner after create/close/delete/reopen
  const bannerNode = statusBanner && (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] ${
        isBento ? 'rounded-2xl' : 'rounded-lg'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span>{statusBanner.message}</span>
        {statusBanner.showMainLink && (
          <button
            type="button"
            onClick={() => onSelectChannel(MAIN_CHANNEL)}
            className="font-mono font-semibold text-[var(--accent)] hover:underline"
          >
            View {MAIN_CHANNEL} →
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => setStatusBanner(null)}
        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        aria-label="Dismiss notification"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  /* ========================================================================= */
  /* BENTO SPATIAL: Modular Bento Tile Grid + Inline Manager Controls          */
  /* ========================================================================= */
  if (isBento) {
    return (
      <div className="space-y-4">
        {/* Bento Manager Header Bar */}
        <div className="arc-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Channel Manager</h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Create channels, assign agents, or close/remove scopes — posts always move safely into{' '}
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {MAIN_CHANNEL}
              </span>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreatorOpen((v) => !v);
              setFormError(null);
            }}
            className="arc-btn-primary inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Channel
          </button>
        </div>

        {bannerNode}
        {creatorPanel}

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {/* Pinned System Channel: #saved (Strictly user-facing) */}
          <div className="arc-card flex flex-col justify-between border-amber-400/30 p-4.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-400/35 bg-amber-500/15 text-amber-300">
                  <SavedIcon className="h-4.5 w-4.5" active />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectChannel(SAVED_CHANNEL)}
                      className="truncate font-mono text-sm font-bold text-[var(--text-primary)] hover:text-amber-300 transition-colors"
                    >
                      {SAVED_CHANNEL}
                    </button>
                    <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                      Pinned · User Only
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Collects every saved post and bookmarked carousel slide across all channels. Agents only query saved memory via ACL-filtered search_memory.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectChannel(SAVED_CHANNEL)}
                title="Open #saved channel"
                aria-label="Open #saved channel"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)] hover:border-amber-400/50 hover:text-amber-300 transition-colors"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs">
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {savedCount} saved item{savedCount === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                onClick={() => onSelectChannel(SAVED_CHANNEL)}
                className="font-semibold text-amber-300 hover:underline"
              >
                Open #saved →
              </button>
            </div>
          </div>

          {activeChannels.map((channel) => {
            const meta = channelMeta[channel];
            const isMain = meta?.isMain ?? channel === MAIN_CHANNEL;
            const isPrivate = meta?.is_private ?? channel === '#local-private';
            const channelPosts = posts.filter(
              (p) => p.channel === channel && p.status !== 'dismissed',
            );
            const unreadCount = channelPosts.filter((p) => !p.read_by_user).length;
            const readers = agents.filter((a) => a.read_channels.includes(channel));
            const writers = agents.filter((a) => a.write_channels.includes(channel));
            const linkedAgents = Array.from(
              new Map([...readers, ...writers].map((a) => [a.id, a])).values(),
            );
            const isManaging = managingAgentsFor === channel;
            const isConfirming = pendingAction?.slug === channel;

            return (
              <div
                key={channel}
                className={`arc-card flex flex-col justify-between p-4.5 transition-all ${
                  isManaging || isConfirming ? 'sm:col-span-2' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${
                          isMain
                            ? 'border-[var(--accent-border)] bg-[var(--accent)] text-white'
                            : isPrivate
                              ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400'
                              : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        }`}
                      >
                        {isMain ? (
                          <Home className="h-4.5 w-4.5" />
                        ) : isPrivate ? (
                          <LockDuotoneIcon className="h-4.5 w-4.5" />
                        ) : (
                          <ChannelsIcon className="h-4.5 w-4.5" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectChannel(channel)}
                            className="truncate font-mono text-sm font-bold text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors"
                          >
                            {channel}
                          </button>
                          {isMain && (
                            <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--accent)]">
                              Default
                            </span>
                          )}
                          {isPrivate && (
                            <span className="font-mono text-[10px] text-emerald-400">Private</span>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {meta?.description ?? 'Custom scoped agent channel.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectChannel(channel)}
                      title={`Open ${channel} feed`}
                      aria-label={`Open ${channel} feed`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5">
                  {/* Recessed Bento Metric Pair */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="arc-inset px-3 py-2">
                      <div className="font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
                        {channelPosts.length}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">Posts</div>
                    </div>
                    <div className="arc-inset px-3 py-2">
                      <div
                        className={`font-mono text-sm font-bold tabular-nums ${
                          unreadCount > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {unreadCount}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">Unread</div>
                    </div>
                  </div>

                  {/* Linked Agents Brand Row */}
                  <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-[var(--text-muted)]">
                    {linkedAgents.length > 0 ? (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <div className="flex -space-x-1.5">
                          {linkedAgents.slice(0, 4).map((a) => (
                            <span
                              key={a.id}
                              className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--bg-surface)] bg-[var(--bg-surface-elevated)]"
                              title={a.name}
                            >
                              <BotBrandMark platform={a.platform} className="h-3.5 w-3.5" />
                            </span>
                          ))}
                        </div>
                        <span className="truncate text-[11px] text-[var(--text-secondary)]">
                          {linkedAgents.length} agent{linkedAgents.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    ) : (
                      <span>No agents assigned</span>
                    )}
                    <span className="shrink-0 font-mono text-[10px]">
                      R:{readers.length} · W:{writers.length}
                    </span>
                  </div>

                  {/* Channel Action Bar */}
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setManagingAgentsFor((prev) => (prev === channel ? null : channel))
                      }
                      className={`inline-flex min-h-[32px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                        isManaging
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      {isManaging ? 'Hide Agents' : 'Assign Agents'}
                    </button>

                    {!isMain && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction((prev) =>
                              prev?.slug === channel && prev.mode === 'closed'
                                ? null
                                : { slug: channel, mode: 'closed' },
                            )
                          }
                          title={`Close ${channel} (moves posts to ${MAIN_CHANNEL})`}
                          className={`inline-flex min-h-[32px] items-center gap-1 rounded-xl border px-2.5 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                            pendingAction?.slug === channel && pendingAction.mode === 'closed'
                              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-amber-500/50 hover:text-amber-300'
                          }`}
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Close
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction((prev) =>
                              prev?.slug === channel && prev.mode === 'deleted'
                                ? null
                                : { slug: channel, mode: 'deleted' },
                            )
                          }
                          title={`Delete ${channel} (moves posts to ${MAIN_CHANNEL})`}
                          aria-label={`Delete ${channel}`}
                          className={`inline-flex min-h-[32px] items-center justify-center rounded-xl border px-2.5 text-[11.5px] font-medium transition-colors ${
                            pendingAction?.slug === channel && pendingAction.mode === 'deleted'
                              ? 'border-[#EF4444]/70 bg-[#EF4444]/15 text-[#FCA5A5]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)] hover:border-[#EF4444]/60 hover:text-[#FCA5A5]'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isManaging && renderAgentAssignmentPanel(channel)}
                {renderConfirmPanel(channel, channelPosts.length)}
              </div>
            );
          })}
        </div>

        {closedChannelsSection}
      </div>
    );
  }

  /* ========================================================================= */
  /* STUDIO SLATE: Structured Architectural Channel Manager Ledger             */
  /* ========================================================================= */
  return (
    <div className="space-y-4">
      {bannerNode}
      {creatorPanel}

      <div className="arc-card overflow-hidden">
        <div className="slate-card-header flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              Channel Scope Manager
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
              Create scopes, assign agent ACLs, or close/remove channels (posts migrate to{' '}
              <span className="font-mono text-[var(--text-primary)]">{MAIN_CHANNEL}</span>).
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {activeChannels.length} active
            </span>
            <button
              type="button"
              onClick={() => {
                setCreatorOpen((v) => !v);
                setFormError(null);
              }}
              className="arc-btn-primary inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-3 font-mono text-[11px] font-semibold whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Channel
            </button>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {/* Pinned System Channel: #saved */}
          <div className="flex flex-col gap-3 bg-amber-500/[0.04] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-amber-400/35 bg-amber-500/15 text-amber-300">
                <SavedIcon className="h-4 w-4" active />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectChannel(SAVED_CHANNEL)}
                    className="font-mono text-xs font-semibold text-[var(--text-primary)] hover:text-amber-300 transition-colors"
                  >
                    {SAVED_CHANNEL}
                  </button>
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-amber-300">
                    Pinned System · User Only
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Automatically aggregates saved posts and bookmarked carousel slides across all channels while preserving agent ACL isolation.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 pl-11 sm:shrink-0 sm:pl-0">
              <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                {savedCount} saved
              </span>
              <button
                type="button"
                onClick={() => onSelectChannel(SAVED_CHANNEL)}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/12 px-2.5 font-mono text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                Open
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {activeChannels.map((channel) => {
            const meta = channelMeta[channel];
            const isMain = meta?.isMain ?? channel === MAIN_CHANNEL;
            const isPrivate = meta?.is_private ?? channel === '#local-private';
            const channelPosts = posts.filter(
              (p) => p.channel === channel && p.status !== 'dismissed',
            );
            const unreadCount = channelPosts.filter((p) => !p.read_by_user).length;
            const readers = agents.filter((a) => a.read_channels.includes(channel));
            const writers = agents.filter((a) => a.write_channels.includes(channel));
            const isManaging = managingAgentsFor === channel;

            return (
              <div key={channel} className="px-4 py-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                        isMain
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--accent)]'
                      }`}
                    >
                      {isMain ? (
                        <Home className="h-4 w-4" />
                      ) : isPrivate ? (
                        <LockDuotoneIcon className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <ChannelsIcon className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectChannel(channel)}
                          className="font-mono text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors"
                        >
                          {channel}
                        </button>
                        {isMain && (
                          <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-[var(--accent)]">
                            Default Main
                          </span>
                        )}
                        {isPrivate && (
                          <span className="font-mono text-[10px] text-emerald-400">
                            / Isolated Local Scope
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {meta?.description ?? 'Custom scoped agent channel.'}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                        <span>
                          Read: {readers.length > 0 ? readers.map((a) => a.name).join(', ') : 'None'}
                        </span>
                        <span aria-hidden="true">/</span>
                        <span>
                          Write:{' '}
                          {writers.length > 0 ? writers.map((a) => a.name).join(', ') : 'None'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-11 sm:shrink-0 sm:pl-0">
                    <div className="mr-1 text-right font-mono tabular-nums">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {channelPosts.length} posts
                      </div>
                      <div
                        className={`text-[10.5px] ${
                          unreadCount > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {unreadCount} unread
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setManagingAgentsFor((prev) => (prev === channel ? null : channel))
                      }
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isManaging
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      Agents
                    </button>

                    {!isMain && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction((prev) =>
                              prev?.slug === channel && prev.mode === 'closed'
                                ? null
                                : { slug: channel, mode: 'closed' },
                            )
                          }
                          className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                            pendingAction?.slug === channel && pendingAction.mode === 'closed'
                              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-amber-500/50 hover:text-amber-300'
                          }`}
                        >
                          <Archive className="h-3 w-3" />
                          Close
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction((prev) =>
                              prev?.slug === channel && prev.mode === 'deleted'
                                ? null
                                : { slug: channel, mode: 'deleted' },
                            )
                          }
                          title={`Delete ${channel}`}
                          aria-label={`Delete ${channel}`}
                          className={`inline-flex min-h-[30px] items-center justify-center rounded-md border px-2 font-mono text-[11px] transition-colors ${
                            pendingAction?.slug === channel && pendingAction.mode === 'deleted'
                              ? 'border-[#EF4444]/70 bg-[#EF4444]/15 text-[#FCA5A5]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)] hover:border-[#EF4444]/60 hover:text-[#FCA5A5]'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectChannel(channel)}
                      title={`Open ${channel} feed`}
                      aria-label={`Open ${channel} feed`}
                      className="flex h-[30px] w-[30px] items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isManaging && renderAgentAssignmentPanel(channel)}
                {renderConfirmPanel(channel, channelPosts.length)}
              </div>
            );
          })}
        </div>
      </div>

      {closedChannelsSection}
    </div>
  );
};
