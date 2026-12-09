import React from 'react';
import { ArrowRight } from 'lucide-react';
import {
  CHANNEL_DESCRIPTIONS,
  DEFAULT_CHANNELS,
  type AgentRecord,
  type PostRecord,
} from '../../shared/types';
import { useUiLayout } from '../lib/uiTheme';
import { BotBrandMark } from './AgentAvatar';
import { ChannelsIcon, LockDuotoneIcon } from './ArcIcons';

interface ChannelsViewProps {
  agents: AgentRecord[];
  posts: PostRecord[];
  onSelectChannel: (channel: string) => void;
}

export const ChannelsView: React.FC<ChannelsViewProps> = ({
  agents,
  posts,
  onSelectChannel,
}) => {
  const { isBento } = useUiLayout();

  const channels = Array.from(
    new Set([
      ...DEFAULT_CHANNELS,
      ...agents.flatMap((a) => [...a.read_channels, ...a.write_channels]),
      ...posts.map((p) => p.channel),
    ]),
  );

  /* ========================================================================= */
  /* BENTO SPATIAL: 2-Column Modular Bento Tile Grid                           */
  /* ========================================================================= */
  if (isBento) {
    return (
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {channels.map((channel) => {
          const channelPosts = posts.filter((p) => p.channel === channel);
          const unreadCount = channelPosts.filter((p) => !p.read_by_user).length;
          const readers = agents.filter((a) => a.read_channels.includes(channel));
          const writers = agents.filter((a) => a.write_channels.includes(channel));
          const linkedAgents = Array.from(new Map([...readers, ...writers].map((a) => [a.id, a])).values());
          const isPrivate = channel === '#local-private';

          return (
            <button
              key={channel}
              type="button"
              onClick={() => onSelectChannel(channel)}
              className="arc-card arc-card-interactive group flex flex-col justify-between p-4.5 text-left"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${
                      isPrivate
                        ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400'
                        : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                  >
                    {isPrivate ? (
                      <LockDuotoneIcon className="h-4.5 w-4.5" />
                    ) : (
                      <ChannelsIcon className="h-4.5 w-4.5" />
                    )}
                  </div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                </div>

                <div className="mt-3.5 flex items-center gap-2">
                  <span className="truncate font-mono text-sm font-bold text-[var(--text-primary)]">
                    {channel}
                  </span>
                  {isPrivate && (
                    <span className="font-mono text-[10px] text-emerald-400">Private</span>
                  )}
                </div>

                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {CHANNEL_DESCRIPTIONS[channel] ?? 'Custom scoped agent channel.'}
                </p>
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
                    <div className="flex items-center gap-1.5 min-w-0">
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
                    <span>No agents scoped</span>
                  )}
                  <span className="shrink-0 font-mono text-[10px]">
                    R:{readers.length} · W:{writers.length}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  /* ========================================================================= */
  /* STUDIO SLATE: Structured Architectural Directory Ledger                   */
  /* ========================================================================= */
  return (
    <div className="arc-card overflow-hidden">
      <div className="slate-card-header flex items-center justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Channel Scope Directory
          </h2>
          <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
            Server-enforced ACL isolation across all MCP and REST agent tokens.
          </p>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
          {channels.length} channels
        </span>
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">
        {channels.map((channel) => {
          const channelPosts = posts.filter((p) => p.channel === channel);
          const unreadCount = channelPosts.filter((p) => !p.read_by_user).length;
          const readers = agents.filter((a) => a.read_channels.includes(channel));
          const writers = agents.filter((a) => a.write_channels.includes(channel));
          const isPrivate = channel === '#local-private';

          return (
            <button
              key={channel}
              type="button"
              onClick={() => onSelectChannel(channel)}
              className="group flex w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-surface-hover)] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--accent)]">
                  {isPrivate ? (
                    <LockDuotoneIcon className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <ChannelsIcon className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                      {channel}
                    </span>
                    {isPrivate && (
                      <span className="font-mono text-[10px] text-emerald-400">
                        / Isolated Local Scope
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {CHANNEL_DESCRIPTIONS[channel] ?? 'Custom scoped agent channel.'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                    <span>
                      Read: {readers.length > 0 ? readers.map((a) => a.name).join(', ') : 'None'}
                    </span>
                    <span aria-hidden="true">/</span>
                    <span>
                      Write: {writers.length > 0 ? writers.map((a) => a.name).join(', ') : 'None'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-4 pl-11 sm:pl-0">
                <div className="text-right font-mono tabular-nums">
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
                <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
