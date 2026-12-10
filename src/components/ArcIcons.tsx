import React from 'react';
import { useUiLayout } from '../lib/uiTheme';

interface IconProps {
  className?: string;
  active?: boolean;
}

/**
 * Primary Navigation & Menu Bar Icons
 * - Bento Spatial (default): Exact expressive duotone SVG icons from the original Bento Spatial design.
 * - Studio Slate: Crisp architectural workbench icons with sharper geometry and structured framing.
 */

export const FeedIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3"
          y="4"
          width="18"
          height="6"
          rx="2"
          fill="currentColor"
          fillOpacity={active ? 0.34 : 0.18}
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <rect
          x="3"
          y="13"
          width="11"
          height="7"
          rx="2"
          fill="currentColor"
          fillOpacity={active ? 0.24 : 0.12}
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M17 15h4M17 18h3"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="3.5"
        y="3.5"
        width="7.5"
        height="8.5"
        rx="1.5"
        fill="currentColor"
        fillOpacity={active ? 0.28 : 0.12}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="13"
        y="3.5"
        width="7.5"
        height="5.5"
        rx="1.5"
        fill="currentColor"
        fillOpacity={active ? 0.2 : 0.08}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="13"
        y="11"
        width="7.5"
        height="9.5"
        rx="1.5"
        fill="currentColor"
        fillOpacity={active ? 0.28 : 0.12}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="3.5"
        y="14"
        width="7.5"
        height="6.5"
        rx="1.5"
        fill="currentColor"
        fillOpacity={active ? 0.2 : 0.08}
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
};

export const SavedIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M6 4.5A2.5 2.5 0 0 1 8.5 2h7A2.5 2.5 0 0 1 18 4.5V21l-6-3.8L6 21V4.5Z"
          fill="currentColor"
          fillOpacity={active ? 0.36 : 0.18}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M6.5 4.2C6.5 3.54 7.04 3 7.7 3H16.3C16.96 3 17.5 3.54 17.5 4.2V20.5L12 16.8L6.5 20.5V4.2Z"
        fill="currentColor"
        fillOpacity={active ? 0.3 : 0.1}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 7.8H14.5M9.5 11H13"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeOpacity={active ? 0.95 : 0.65}
      />
    </svg>
  );
};

export const DecisionsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3"
          y="3"
          width="18"
          height="18"
          rx="4"
          fill="currentColor"
          fillOpacity={active ? 0.3 : 0.14}
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M8.5 12.5l2.5 2.5 4.8-5.2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.5L20 7V17L12 21.5L4 17V7L12 2.5Z"
        fill="currentColor"
        fillOpacity={active ? 0.28 : 0.12}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 12.2L10.9 14.6L15.7 9.6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const ChannelsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M9.5 4L7.5 20M16.5 4L14.5 20M4 9h16M3 15h16"
          stroke="currentColor"
          strokeWidth={active ? '2.1' : '1.8'}
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="3.5"
        y="3.5"
        width="17"
        height="17"
        rx="2.5"
        fill="currentColor"
        fillOpacity={active ? 0.24 : 0.1}
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M10 7.2L8.8 16.8M15.2 7.2L14 16.8M7 10.2H17M6.6 13.8H16.6"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const AgentsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle
          cx="12"
          cy="8"
          r="4"
          fill="currentColor"
          fillOpacity={active ? 0.36 : 0.2}
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M5 19.5c.8-3.2 3.5-5 7-5s6.2 1.8 7 5"
          fill="currentColor"
          fillOpacity={active ? 0.26 : 0.12}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="4"
        y="7.5"
        width="16"
        height="12"
        rx="2.5"
        fill="currentColor"
        fillOpacity={active ? 0.26 : 0.12}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path d="M12 4V7.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="3.5" r="1.25" fill="currentColor" />
      <circle cx="9.2" cy="13.2" r="1.25" fill="currentColor" />
      <circle cx="14.8" cy="13.2" r="1.25" fill="currentColor" />
      <path
        d="M9.6 16.5H14.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeOpacity="0.75"
      />
    </svg>
  );
};

export const SettingsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="3.2"
          fill="currentColor"
          fillOpacity={active ? 0.38 : 0.2}
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
          fill="currentColor"
          fillOpacity={active ? 0.18 : 0.08}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4.5 7H19.5M4.5 17H19.5M4.5 12H19.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      <rect
        x="6.8"
        y="4.8"
        width="4.4"
        height="4.4"
        rx="1.2"
        fill="currentColor"
        fillOpacity={active ? 0.35 : 0.16}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="13.3"
        y="9.8"
        width="4.4"
        height="4.4"
        rx="1.2"
        fill="currentColor"
        fillOpacity={active ? 0.35 : 0.16}
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="8.3"
        y="14.8"
        width="4.4"
        height="4.4"
        rx="1.2"
        fill="currentColor"
        fillOpacity={active ? 0.35 : 0.16}
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
};

export const BriefTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="4"
      y="3"
      width="16"
      height="18"
      rx="3"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M8 8h8M8 12h8M8 16h5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const CarouselTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="5"
      y="4"
      width="14"
      height="16"
      rx="2.5"
      fill="currentColor"
      fillOpacity="0.2"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M2 7v10M22 7v10"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const DecisionTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2l8.5 5v10L12 22l-8.5-5V7L12 2Z"
      fill="currentColor"
      fillOpacity="0.2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M9 12l2 2 4-4"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ImageTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3"
      y="4"
      width="18"
      height="16"
      rx="3"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <circle cx="8.5" cy="9" r="1.5" fill="currentColor" />
    <path
      d="M5 17l4.8-4.5 3.6 3.2 2.7-2.6L19 17"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const UpvoteIcon: React.FC<IconProps> = ({ className = 'h-4 w-4', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 4l7 8h-4.5v8h-5v-8H5l7-8Z"
      fill="currentColor"
      fillOpacity={active ? 0.36 : 0.16}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const DownvoteIcon: React.FC<IconProps> = ({ className = 'h-4 w-4', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 20l-7-8h4.5V4h5v8H19l-7 8Z"
      fill="currentColor"
      fillOpacity={active ? 0.36 : 0.14}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const CommentIcon: React.FC<IconProps> = ({ className = 'h-4 w-4', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4.5 3.5V16H6.5A2.5 2.5 0 0 1 4 13.5v-7Z"
      fill="currentColor"
      fillOpacity={active ? 0.34 : 0.15}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const MicDuotoneIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="9"
      y="3"
      width="6"
      height="11"
      rx="3"
      fill="currentColor"
      fillOpacity={active ? 0.42 : 0.28}
      stroke="currentColor"
      strokeWidth="1.9"
    />
    <path
      d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

export const CameraUploadIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.4-2h4.2l1.4 2h2A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="13" r="3" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

export const LockDuotoneIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="5"
      y="11"
      width="14"
      height="10"
      rx="2.5"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="2"
    />
    <path
      d="M8 11V7a4 4 0 0 1 8 0v4"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

export const LayoutIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3"
      y="4"
      width="18"
      height="16"
      rx="3"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path d="M9 4v16M9 11h12" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

export const ChatIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => {
  const { isBento } = useUiLayout();
  if (isBento) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M4 6.5A3.5 3.5 0 0 1 7.5 3h9A3.5 3.5 0 0 1 20 6.5v6A3.5 3.5 0 0 1 16.5 16H11l-4.5 4v-4H7.5A3.5 3.5 0 0 1 4 12.5v-6Z"
          fill="currentColor"
          fillOpacity={active ? 0.34 : 0.16}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M8.5 8.5h7M8.5 11.8h4.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 5.5C4 4.4 4.9 3.5 6 3.5H18C19.1 3.5 20 4.4 20 5.5V14.5C20 15.6 19.1 16.5 18 16.5H10.5L6 20V16.5H6C4.9 16.5 4 15.6 4 14.5V5.5Z"
        fill="currentColor"
        fillOpacity={active ? 0.28 : 0.12}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M8 8.5H16M8 12H13.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const ComposeCardIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3.5"
      y="3.5"
      width="17"
      height="17"
      rx="4"
      fill="currentColor"
      fillOpacity={active ? 0.28 : 0.14}
      stroke="currentColor"
      strokeWidth="1.85"
    />
    <path
      d="M12 8v8M8 12h8"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
  </svg>
);

