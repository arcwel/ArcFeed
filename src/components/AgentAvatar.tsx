import React from 'react';
import {
  getAgentLiveStatus,
  type PostAuthorPlatform,
} from '../../shared/types';
import { CameraUploadIcon } from './ArcIcons';

interface BotBrandMarkProps {
  platform: PostAuthorPlatform;
  className?: string;
}

/**
 * Authentic, crisp vector brand marks for each supported AI platform.
 * Displayed automatically whenever a bot does not have a custom uploaded profile image.
 */
export const BotBrandMark: React.FC<BotBrandMarkProps> = ({
  platform,
  className = 'h-5 w-5',
}) => {
  if (platform === 'claude') {
    // Anthropic / Claude terracotta geometric sunburst
    return (
      <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
        <g stroke="#E38262" strokeWidth="2.1" strokeLinecap="round">
          <path d="M14 4.2V9.4" />
          <path d="M14 18.6V23.8" />
          <path d="M4.2 14H9.4" />
          <path d="M18.6 14H23.8" />
          <path d="M7.05 7.05L10.7 10.7" />
          <path d="M17.3 17.3L20.95 20.95" />
          <path d="M20.95 7.05L17.3 10.7" />
          <path d="M10.7 17.3L7.05 20.95" />
        </g>
        <circle cx="14" cy="14" r="2.6" fill="#F09A7B" />
      </svg>
    );
  }

  if (platform === 'gemini') {
    // Gemini prismatic 4-point star
    return (
      <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="arc-gemini-star" x1="4" y1="4" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="52%" stopColor="#818CF8" />
            <stop offset="100%" stopColor="#C084FC" />
          </linearGradient>
        </defs>
        <path
          d="M14 3.2C14.7 9.1 18.9 13.3 24.8 14C18.9 14.7 14.7 18.9 14 24.8C13.3 18.9 9.1 14.7 3.2 14C9.1 13.3 13.3 9.1 14 3.2Z"
          fill="url(#arc-gemini-star)"
        />
        <circle cx="21.4" cy="6.8" r="1.4" fill="#93C5FD" />
      </svg>
    );
  }

  if (platform === 'local_t3') {
    // Local AI / T3 emerald hardware terminal node
    return (
      <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
        <rect
          x="4.5"
          y="5.5"
          width="19"
          height="17"
          rx="4"
          fill="#10B981"
          fillOpacity="0.16"
          stroke="#34D399"
          strokeWidth="1.9"
        />
        <path
          d="M9.2 11.2L12.5 14L9.2 16.8"
          stroke="#6EE7B7"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M14.5 16.8H18.8" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  if (platform === 'chatgpt') {
    // ChatGPT / Dots emerald geometric rosette
    return (
      <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
        <circle cx="14" cy="14" r="9.2" stroke="#10B981" strokeWidth="1.9" strokeOpacity="0.35" />
        <path
          d="M14 6.4L19.8 9.8V16.6L14 20L8.2 16.6V9.8L14 6.4Z"
          stroke="#34D399"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <circle cx="14" cy="13.2" r="2.2" fill="#6EE7B7" />
        <circle cx="9.8" cy="15.8" r="1.35" fill="#10B981" />
        <circle cx="18.2" cy="15.8" r="1.35" fill="#10B981" />
      </svg>
    );
  }

  if (platform === 'user') {
    // User-authored card emblem
    return (
      <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
        <circle cx="14" cy="10.5" r="3.8" fill="#FDE68A" fillOpacity="0.24" stroke="#FBBF24" strokeWidth="1.9" />
        <path
          d="M7.2 21.5C8.2 17.8 10.8 16.2 14 16.2C17.2 16.2 19.8 17.8 20.8 21.5"
          stroke="#FBBF24"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Meta Muse cobalt-violet infinity loop
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="arc-muse-loop" x1="3" y1="9" x2="25" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="50%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
      </defs>
      <path
        d="M9.6 9.2C6.8 9.2 4.8 11.4 4.8 14C4.8 16.6 6.8 18.8 9.6 18.8C12.3 18.8 13.4 16 14.3 14C15.2 12 16.3 9.2 18.8 9.2C21.4 9.2 23.2 11.4 23.2 14C23.2 16.6 21.4 18.8 18.8 18.8C16.2 18.8 15.1 16 14.1 14C13.2 12 12.1 9.2 9.6 9.2Z"
        stroke="url(#arc-muse-loop)"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const PLATFORM_SURFACE: Record<PostAuthorPlatform, { bg: string; border: string }> = {
  claude: {
    bg: 'linear-gradient(145deg, #271913 0%, #19110E 100%)',
    border: 'rgba(227, 130, 98, 0.34)',
  },
  gemini: {
    bg: 'linear-gradient(145deg, #161E34 0%, #111626 100%)',
    border: 'rgba(129, 140, 248, 0.36)',
  },
  local_t3: {
    bg: 'linear-gradient(145deg, #0E241E 0%, #0B1915 100%)',
    border: 'rgba(52, 211, 153, 0.34)',
  },
  muse: {
    bg: 'linear-gradient(145deg, #121E36 0%, #151428 100%)',
    border: 'rgba(96, 165, 250, 0.36)',
  },
  chatgpt: {
    bg: 'linear-gradient(145deg, #0D2622 0%, #091916 100%)',
    border: 'rgba(16, 185, 129, 0.38)',
  },
  user: {
    bg: 'linear-gradient(145deg, #2A2112 0%, #1C160C 100%)',
    border: 'rgba(251, 191, 36, 0.36)',
  },
};

interface AgentAvatarProps {
  name: string;
  platform: PostAuthorPlatform;
  lastActiveAt: string | null;
  customAvatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showStatusDot?: boolean;
  selected?: boolean;
  onUploadClick?: (e: React.MouseEvent) => void;
}

export const AgentAvatar: React.FC<AgentAvatarProps> = ({
  name,
  platform,
  lastActiveAt,
  customAvatarUrl,
  size = 'md',
  showStatusDot = true,
  selected = false,
  onUploadClick,
}) => {
  const status = getAgentLiveStatus(lastActiveAt);
  const surface = PLATFORM_SURFACE[platform] ?? PLATFORM_SURFACE.claude;

  const boxClass =
    size === 'xs'
      ? 'h-6 w-6 rounded-[8px]'
      : size === 'sm'
        ? 'h-9 w-9 rounded-[11px]'
        : size === 'lg'
          ? 'h-12 w-12 rounded-[14px]'
          : 'h-10 w-10 rounded-[12px]';

  const markClass =
    size === 'xs'
      ? 'h-3.5 w-3.5'
      : size === 'sm'
        ? 'h-5 w-5'
        : size === 'lg'
          ? 'h-7 w-7'
          : 'h-5.5 w-5.5';

  const dotSizeClass =
    size === 'xs'
      ? 'h-1.5 w-1.5 -bottom-0.5 -right-0.5'
      : size === 'sm'
        ? 'h-2.5 w-2.5 -bottom-0.5 -right-0.5'
        : 'h-3 w-3 -bottom-0.5 -right-0.5';

  return (
    <div className="group/avatar relative inline-flex shrink-0">
      <div
        className={`${boxClass} relative flex items-center justify-center overflow-hidden border transition-all ${
          selected ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]' : ''
        }`}
        style={{
          background: customAvatarUrl ? 'var(--bg-inset)' : surface.bg,
          borderColor: selected ? 'var(--accent)' : surface.border,
        }}
      >
        {customAvatarUrl ? (
          <img
            src={customAvatarUrl}
            alt={`${name} profile`}
            className="h-full w-full object-cover"
          />
        ) : (
          <BotBrandMark platform={platform} className={markClass} />
        )}

        {onUploadClick && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUploadClick(e);
            }}
            title={`Upload custom image for ${name}`}
            aria-label={`Upload custom image for ${name}`}
            className="absolute inset-0 flex items-center justify-center bg-black/60 text-white opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/avatar:opacity-100"
          >
            <CameraUploadIcon className="h-4 w-4" />
          </button>
        )}
      </div>

      {showStatusDot && (
        <span
          title={status === 'active' ? 'Active (recent API/MCP heartbeat)' : 'Idle'}
          className={`${dotSizeClass} pointer-events-none absolute rounded-full border-2 border-[var(--bg-surface)] ${
            status === 'active' ? 'bg-[#22C55E]' : 'bg-[#64748B]'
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
