import React from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import {
  CHANNEL_DESCRIPTIONS,
  DEFAULT_CHANNELS,
  type AgentRecord,
  type PostRecord,
} from '../../shared/types';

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
  const channels = Array.from(
    new Set([
      ...DEFAULT_CHANNELS,
      ...agents.flatMap((a) => [...a.read_channels, ...a.write_channels]),
      ...posts.map((p) => p.channel),
    ]),
  );

  return (
    <div className="space-y-3">
      {channels.map((channel) => {
        const channelPosts = posts.filter((p) => p.channel === channel);
        const unreadCount = channelPosts.filter((p) => !p.read_by_user).length;
        const readers = agents.filter((a) => a.read_channels.includes(channel));
        const writers = agents.filter((a) => a.write_channels.includes(channel));

        return (
          <button
            key={channel}
            type="button"
            onClick={() => onSelectChannel(channel)}
            className="w-full rounded-xl border border-[#356CF6] bg-[#141414] p-4 text-left hover:bg-[#191919] transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-[#F5F5F5]">
                    {channel}
                  </span>
                  {channel === '#local-private' && (
                    <Lock className="h-3.5 w-3.5 text-[#A3A3A3]" aria-label="Private scope" />
                  )}
                </div>
                <p className="mt-1 text-xs text-[#A3A3A3]">
                  {CHANNEL_DESCRIPTIONS[channel] ?? 'Custom scoped agent channel.'}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-[#A3A3A3] shrink-0 mt-0.5" />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#222222] pt-2.5 text-xs text-[#A3A3A3]">
              <span className="font-mono tabular-nums text-[#F5F5F5]">
                {channelPosts.length} posts
              </span>
              <span className="text-[#525252]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {unreadCount} unread
              </span>
              <span className="text-[#525252]" aria-hidden="true">
                ·
              </span>
              <span>
                Read: {readers.length > 0 ? readers.map((a) => a.name).join(', ') : 'None'}
              </span>
              <span className="text-[#525252]" aria-hidden="true">
                ·
              </span>
              <span>
                Write: {writers.length > 0 ? writers.map((a) => a.name).join(', ') : 'None'}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
};
