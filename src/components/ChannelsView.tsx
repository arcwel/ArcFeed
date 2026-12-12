import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Lock,
  Plus,
  Trash2,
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
import { AgentAvatar } from './AgentAvatar';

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

/** A 44px-wide, 28px-tall switch inside a 44px hit area. */
const Switch: React.FC<{
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}> = ({ checked, label, disabled, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onToggle}
    className="agv-switch"
  >
    <span className="agv-switch-track" aria-hidden="true">
      <span className="agv-switch-thumb" />
    </span>
  </button>
);

const namesOf = (list: AgentRecord[]) => list.map((a) => a.name).join(', ');

/** Plain sentence saying which agents can read and post in a channel. */
function whoSees(channel: string, agents: AgentRecord[], isPrivate: boolean): string {
  const readers = agents.filter((a) => a.read_channels.includes(channel));
  const writers = agents.filter((a) => a.write_channels.includes(channel));
  const linked = Array.from(new Map([...readers, ...writers].map((a) => [a.id, a])).values());
  if (linked.length === 0) return isPrivate ? 'Only you. No agent has access' : 'No agents yet';
  if (isPrivate) return `${namesOf(linked)} only`;
  if (agents.length > 1 && readers.length === agents.length && writers.length === agents.length) {
    return `All ${agents.length} agents read and post`;
  }
  const parts: string[] = [];
  if (readers.length) parts.push(`Read by ${namesOf(readers)}`);
  if (writers.length) parts.push(`posts from ${namesOf(writers)}`);
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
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
  // Create channel form state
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

  const closeCreator = () => {
    setCreatorOpen(false);
    setFormError(null);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!previewValid) {
      setFormError('Name the channel with letters, numbers or hyphens.');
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
      setStatusBanner({ message: `Created ${slug}. Agent access is saved.` });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create the channel.');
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
          ? `. ${result.movedPosts} post${result.movedPosts === 1 ? '' : 's'} moved to ${MAIN_CHANNEL}.`
          : '. It had no posts to move.';
      setStatusBanner({
        message: `${verb} ${result.slug}${movedNote}`,
        showMainLink: result.movedPosts > 0,
      });
    } catch (err) {
      setStatusBanner({
        message: err instanceof Error ? err.message : 'Could not change the channel.',
      });
    } finally {
      setBusyChannel(null);
    }
  };

  const handleReopen = async (slug: string) => {
    setBusyChannel(slug);
    try {
      await onReopenChannel(slug);
      setStatusBanner({ message: `Reopened ${slug}. You can give agents access again.` });
    } finally {
      setBusyChannel(null);
    }
  };

  const handleDeleteClosed = async (slug: string) => {
    setBusyChannel(slug);
    try {
      await onCloseOrDeleteChannel(slug, 'deleted');
      setStatusBanner({ message: `Deleted ${slug} for good.` });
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

  const agentRow = (
    agent: AgentRecord,
    read: boolean,
    write: boolean,
    onToggle: (field: 'read' | 'write') => void,
    busy?: { read: boolean; write: boolean },
  ) => (
    <div key={agent.id} className="chv-agent">
      <div className="chv-agent-id">
        <AgentAvatar
          name={agent.name}
          platform={agent.platform}
          lastActiveAt={agent.last_active_at}
          customAvatarUrl={customAvatars[agent.id]}
          size="sm"
          showStatusDot={false}
        />
        <div className="chv-agent-text">
          <b>{agent.name}</b>
          <span>{PLATFORM_META[agent.platform]?.shortLabel}</span>
        </div>
      </div>
      <Switch
        checked={read}
        label={`${agent.name} can read`}
        disabled={busy?.read}
        onToggle={() => onToggle('read')}
      />
      <Switch
        checked={write}
        label={`${agent.name} can post`}
        disabled={busy?.write}
        onToggle={() => onToggle('write')}
      />
    </div>
  );

  const agentTableHead = (
    <div className="chv-agent chv-agent-head" aria-hidden="true">
      <span>Agent</span>
      <span>Read</span>
      <span>Post</span>
    </div>
  );

  const creatorPanel = creatorOpen && (
    <section className="chv-panel" aria-labelledby="chv-new-h">
      <div className="chv-panel-head">
        <h4 id="chv-new-h" className="chv-panel-title">
          New channel
        </h4>
        <button
          type="button"
          onClick={closeCreator}
          className="cmp-ib"
          aria-label="Close new channel form"
        >
          <X className="agv-ic" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleCreateSubmit} className="agv-form chv-form">
        <label className="agv-field" htmlFor="new-channel-name">
          <span className="agv-label">Name</span>
          <input
            id="new-channel-name"
            type="text"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setFormError(null);
            }}
            placeholder="product-launch"
            maxLength={64}
            className="arc-input agv-input"
          />
          <span className="agv-note">
            Will be saved as{' '}
            <b className={previewValid ? 'chv-slug' : undefined}>
              {normalizedPreview || '#channel-name'}
            </b>
          </span>
        </label>

        <label className="agv-field" htmlFor="new-channel-desc">
          <span className="agv-label">What belongs here (optional)</span>
          <input
            id="new-channel-desc"
            type="text"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder="Launch plans and their sign-offs"
            maxLength={240}
            className="arc-input agv-input"
          />
        </label>

        <div className="chv-switchrow">
          <span id="chv-private-l" className="chv-switchrow-text">
            <b>Private</b>
            <span>Only the agents you pick below can see it</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={newIsPrivate}
            aria-labelledby="chv-private-l"
            onClick={() => setNewIsPrivate((v) => !v)}
            className="agv-switch"
          >
            <span className="agv-switch-track" aria-hidden="true">
              <span className="agv-switch-thumb" />
            </span>
          </button>
        </div>

        {agents.length > 0 && (
          <div className="agv-field">
            <span className="agv-label">Agent access (optional, change it any time)</span>
            <div className="chv-agents" role="group" aria-label="Agent access for the new channel">
              {agentTableHead}
              {agents.map((agent) => {
                const state = newAssignments[agent.id] ?? { read: false, write: false };
                return agentRow(agent, state.read, state.write, (field) =>
                  toggleNewAgentPermission(agent.id, field),
                );
              })}
            </div>
          </div>
        )}

        {formError && <p className="agv-error">{formError}</p>}

        <div className="agv-acts chv-form-acts">
          <button type="button" onClick={closeCreator} className="cmp-btn cmp-btn-ghost agv-btn">
            Cancel
          </button>
          <button
            type="submit"
            disabled={creating || !previewValid}
            className="cmp-btn cmp-btn-go agv-btn"
          >
            <Plus className="agv-ic" aria-hidden="true" />
            {creating ? 'Creating...' : `Create ${previewValid ? normalizedPreview : 'channel'}`}
          </button>
        </div>
      </form>
    </section>
  );

  const renderAgentAssignmentPanel = (channel: string) => (
    <div className="chv-sub" id={`chv-access-${channel}`}>
      <div className="chv-sub-head">
        <span className="agv-label">Agent access for {channel}</span>
        <button
          type="button"
          onClick={() => setManagingAgentsFor(null)}
          className="cmp-btn cmp-btn-ghost agv-btn"
        >
          Done
        </button>
      </div>

      {agents.length === 0 ? (
        <div className="chv-sub-empty">
          <span>No agents connected yet.</span>
          <button type="button" onClick={onOpenAgentsTab} className="cmp-btn agv-btn">
            Connect an agent
          </button>
        </div>
      ) : (
        <div className="chv-agents" role="group" aria-label={`Agent access for ${channel}`}>
          {agentTableHead}
          {agents.map((agent) =>
            agentRow(
              agent,
              agent.read_channels.includes(channel),
              agent.write_channels.includes(channel),
              (field) => void handleToggleAgentAccess(channel, agent, field),
              {
                read: busyAgentKey === `${channel}:${agent.id}:read`,
                write: busyAgentKey === `${channel}:${agent.id}:write`,
              },
            ),
          )}
        </div>
      )}
    </div>
  );

  const renderConfirmPanel = (channel: string, postCount: number) => {
    if (!pendingAction || pendingAction.slug !== channel) return null;
    const isDelete = pendingAction.mode === 'deleted';
    const isBusy = busyChannel === channel;

    return (
      <div className="agv-confirm chv-confirm" role="alert">
        <p>
          <b>{isDelete ? `Delete ${channel}?` : `Close ${channel}?`}</b>{' '}
          {postCount > 0
            ? `Its ${postCount} post${postCount === 1 ? '' : 's'} move to ${MAIN_CHANNEL} and its agents lose access.`
            : `Its agents lose access, and new posts go to ${MAIN_CHANNEL}.`}{' '}
          {isDelete
            ? 'It leaves your channel list.'
            : 'You can reopen it later from Closed channels.'}
        </p>
        <div className="agv-acts">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setPendingAction(null)}
            className="cmp-btn cmp-btn-ghost agv-btn"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleConfirmCloseOrDelete()}
            className={`cmp-btn agv-btn${isDelete ? ' agv-btn-danger-solid' : ''}`}
          >
            {isBusy
              ? 'Moving posts...'
              : isDelete
                ? postCount > 0
                  ? `Delete and move ${postCount}`
                  : 'Delete channel'
                : postCount > 0
                  ? `Close and move ${postCount}`
                  : 'Close channel'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="agv chv">
      <p className="agv-lede">
        Who can read and post in each channel. Locks are enforced on the server, not just hidden
        here.
      </p>

      {statusBanner && (
        <div className="chv-banner" role="status">
          <p>
            {statusBanner.message}
            {statusBanner.showMainLink && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() => onSelectChannel(MAIN_CHANNEL)}
                  className="chv-link"
                >
                  Open {MAIN_CHANNEL}
                </button>
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="cmp-ib"
            aria-label="Dismiss message"
          >
            <X className="agv-ic" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="chv-headrow">
        <h3 className="agv-h">
          Channels <span className="agv-count">{activeChannels.length + 1}</span>
        </h3>
        <button
          type="button"
          aria-expanded={creatorOpen}
          onClick={() => {
            setCreatorOpen((v) => !v);
            setFormError(null);
          }}
          className="cmp-btn agv-btn"
        >
          <Plus className="agv-ic" aria-hidden="true" />
          New channel
        </button>
      </div>

      {creatorPanel}

      <ul className="chv-list">
        {/* Pinned: #saved belongs to the user only */}
        <li className="chrow">
          <Bookmark className="chrow-ic" aria-hidden="true" />
          <div className="chrow-name">
            <button
              type="button"
              onClick={() => onSelectChannel(SAVED_CHANNEL)}
              className="chrow-open"
            >
              {SAVED_CHANNEL}
            </button>
            <span className="agv-tag">Pinned</span>
          </div>
          <p className="chrow-desc">
            Every post and slide you save, from all channels. Agents can only search it through
            the channels they already have.
          </p>
          <span className="chrow-who">
            Only you <span aria-hidden="true">·</span>{' '}
            <span className="agv-num">{savedCount} saved</span>
          </span>
          <div className="chrow-acts">
            <button
              type="button"
              onClick={() => onSelectChannel(SAVED_CHANNEL)}
              className="cmp-btn cmp-btn-ghost agv-btn"
            >
              Open
              <ArrowRight className="agv-ic" aria-hidden="true" />
            </button>
          </div>
        </li>

        {activeChannels.map((channel) => {
          const meta = channelMeta[channel];
          const isMain = meta?.isMain ?? channel === MAIN_CHANNEL;
          const isPrivate = meta?.is_private ?? channel === '#local-private';
          const channelPosts = posts.filter(
            (p) => p.channel === channel && p.status !== 'dismissed',
          );
          const unreadCount = channelPosts.filter((p) => !p.read_by_user).length;
          const isManaging = managingAgentsFor === channel;
          const pendingMode = pendingAction?.slug === channel ? pendingAction.mode : null;

          return (
            <li key={channel} className="chrow">
              {isPrivate ? (
                <Lock className="chrow-ic chrow-ic-lock" aria-hidden="true" />
              ) : (
                <i className={`chrow-sw${isMain ? ' chrow-sw-main' : ''}`} aria-hidden="true" />
              )}
              <div className="chrow-name">
                <button
                  type="button"
                  onClick={() => onSelectChannel(channel)}
                  className="chrow-open"
                >
                  {channel}
                </button>
                {isMain && <span className="agv-tag">Default</span>}
                {isPrivate && <span className="agv-tag agv-tag-lock">Locked</span>}
              </div>
              <p className="chrow-desc">{meta?.description ?? 'A channel you made for agents.'}</p>
              <span className="chrow-who">
                {whoSees(channel, agents, isPrivate)} <span aria-hidden="true">·</span>{' '}
                <span className="agv-num">
                  {channelPosts.length} {channelPosts.length === 1 ? 'post' : 'posts'}
                  {unreadCount > 0 ? `, ${unreadCount} unread` : ''}
                </span>
              </span>

              <div className="chrow-acts">
                <button
                  type="button"
                  aria-expanded={isManaging}
                  aria-controls={`chv-access-${channel}`}
                  onClick={() => setManagingAgentsFor((prev) => (prev === channel ? null : channel))}
                  className="cmp-btn cmp-btn-ghost agv-btn"
                >
                  Agent access
                  <ChevronDown
                    className={`agv-ic agv-chev${isManaging ? ' agv-chev-open' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {!isMain && (
                  <>
                    <button
                      type="button"
                      aria-pressed={pendingMode === 'closed'}
                      onClick={() =>
                        setPendingAction(
                          pendingMode === 'closed' ? null : { slug: channel, mode: 'closed' },
                        )
                      }
                      className="cmp-btn cmp-btn-ghost agv-btn"
                    >
                      <Archive className="agv-ic" aria-hidden="true" />
                      Close
                    </button>
                    <button
                      type="button"
                      aria-pressed={pendingMode === 'deleted'}
                      onClick={() =>
                        setPendingAction(
                          pendingMode === 'deleted' ? null : { slug: channel, mode: 'deleted' },
                        )
                      }
                      aria-label={`Delete ${channel}`}
                      title={`Delete ${channel}`}
                      className="cmp-ib cmp-ib-danger"
                    >
                      <Trash2 className="agv-ic" aria-hidden="true" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onSelectChannel(channel)}
                  aria-label={`Open ${channel}`}
                  title={`Open ${channel}`}
                  className="cmp-ib chrow-go"
                >
                  <ArrowRight className="agv-ic" aria-hidden="true" />
                </button>
              </div>

              {isManaging && renderAgentAssignmentPanel(channel)}
              {renderConfirmPanel(channel, channelPosts.length)}
            </li>
          );
        })}
      </ul>

      {closedChannels.length > 0 && (
        <section className="chv-closed" aria-labelledby="chv-closed-h">
          <h3 id="chv-closed-h" className="agv-h chv-closed-h">
            <button
              type="button"
              aria-expanded={closedExpanded}
              aria-controls="chv-closed-list"
              onClick={() => setClosedExpanded((v) => !v)}
              className="chv-disclosure"
            >
              Closed channels <span className="agv-count">{closedChannels.length}</span>
              <ChevronDown
                className={`agv-ic agv-chev${closedExpanded ? ' agv-chev-open' : ''}`}
                aria-hidden="true"
              />
            </button>
          </h3>

          {closedExpanded && (
            <ul id="chv-closed-list" className="chv-list">
              {closedChannels.map((rec) => {
                const isBusy = busyChannel === rec.slug;
                return (
                  <li key={rec.id} className="chrow">
                    <Archive className="chrow-ic" aria-hidden="true" />
                    <div className="chrow-name">
                      <span className="chrow-closed-name">{rec.slug}</span>
                    </div>
                    <p className="chrow-desc">
                      {rec.description || `Its posts moved to ${MAIN_CHANNEL} when it closed.`}
                    </p>
                    <div className="chrow-acts">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReopen(rec.slug)}
                        className="cmp-btn agv-btn"
                      >
                        <ArchiveRestore className="agv-ic" aria-hidden="true" />
                        Reopen
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteClosed(rec.slug)}
                        className="cmp-btn cmp-btn-ghost agv-btn agv-btn-danger"
                      >
                        <Trash2 className="agv-ic" aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};
