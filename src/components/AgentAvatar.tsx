import React from 'react';
import {
  getAgentLiveStatus,
  PLATFORM_META,
  type AgentPlatform,
} from '../../shared/types';

interface AgentAvatarProps {
  name: string;
  platform: AgentPlatform;
  lastActiveAt: string | null;
  size?: 'sm' | 'md' | 'lg';
  showStatusDot?: boolean;
  selected?: boolean;
}

export const AgentAvatar: React.FC<AgentAvatarProps> = ({
  name,
  platform,
  lastActiveAt,
  size = 'md',
  showStatusDot = true,
  selected = false,
}) => {
  const status = getAgentLiveStatus(lastActiveAt);
  const monogram = PLATFORM_META[platform]?.monogram ?? name.slice(0, 2).toUpperCase();

  const sizeClass =
    size === 'sm'
      ? 'h-8 w-8 text-[11px]'
      : size === 'lg'
        ? 'h-11 w-11 text-xs'
        : 'h-9 w-9 text-xs';

  const dotSizeClass = size === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5';

  return (
    <div className="relative inline-flex shrink-0">
      <div
        className={`${sizeClass} flex items-center justify-center rounded-full border font-mono font-semibold tracking-tight transition-colors ${
          selected
            ? 'border-[#356CF6] bg-[#356CF6] text-white'
            : 'border-[#356CF6]/70 bg-[#141414] text-[#F5F5F5]'
        }`}
        aria-hidden="true"
      >
        {monogram}
      </div>
      {showStatusDot && (
        <span
          title={status === 'active' ? 'Active (recent API/MCP heartbeat)' : 'Idle'}
          className={`${dotSizeClass} absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-[#0A0A0A] ${
            status === 'active' ? 'bg-[#22C55E]' : 'bg-[#525252]'
          }`}
        />
      )}
    </div>
  );
};

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never active';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}
