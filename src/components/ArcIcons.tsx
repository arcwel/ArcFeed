import React from 'react';

interface IconProps {
  className?: string;
  active?: boolean;
}

export const FeedIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3.5"
      y="3.5"
      width="7.5"
      height="8.5"
      rx="2.2"
      fill="currentColor"
      fillOpacity={active ? 0.28 : 0.14}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <rect
      x="13"
      y="3.5"
      width="7.5"
      height="5.5"
      rx="2"
      fill="currentColor"
      fillOpacity={active ? 0.2 : 0.08}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <rect
      x="13"
      y="11"
      width="7.5"
      height="9.5"
      rx="2.2"
      fill="currentColor"
      fillOpacity={active ? 0.28 : 0.14}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <rect
      x="3.5"
      y="14"
      width="7.5"
      height="6.5"
      rx="2"
      fill="currentColor"
      fillOpacity={active ? 0.2 : 0.08}
      stroke="currentColor"
      strokeWidth="1.8"
    />
  </svg>
);

export const SavedIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M6.5 4.5C6.5 3.67 7.17 3 8 3H16C16.83 3 17.5 3.67 17.5 4.5V20.5L12 16.8L6.5 20.5V4.5Z"
      fill="currentColor"
      fillOpacity={active ? 0.34 : 0.12}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M9.5 8H14.5"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeOpacity={active ? 0.95 : 0.65}
    />
  </svg>
);

export const DecisionsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3.5"
      y="3.5"
      width="17"
      height="17"
      rx="4.5"
      fill="currentColor"
      fillOpacity={active ? 0.26 : 0.12}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M8.5 12.3L10.9 14.7L15.8 9.6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ChannelsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3.5"
      y="3.5"
      width="17"
      height="17"
      rx="4.5"
      fill="currentColor"
      fillOpacity={active ? 0.22 : 0.1}
    />
    <path
      d="M9.8 5.5L8 18.5M16 5.5L14.2 18.5M5.5 9.6H18.8M4.8 14.6H18.1"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
  </svg>
);

export const AgentsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="4"
      y="7.5"
      width="16"
      height="12"
      rx="4"
      fill="currentColor"
      fillOpacity={active ? 0.26 : 0.12}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path d="M12 4V7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="3.5" r="1.3" fill="currentColor" />
    <circle cx="9.2" cy="13.2" r="1.25" fill="currentColor" />
    <circle cx="14.8" cy="13.2" r="1.25" fill="currentColor" />
    <path
      d="M9.6 16.5H14.4"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeOpacity="0.7"
    />
  </svg>
);

export const SettingsIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.5 7H19.5M4.5 17H19.5M4.5 12H19.5"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeOpacity="0.55"
    />
    <circle
      cx="9"
      cy="7"
      r="2.4"
      fill="currentColor"
      fillOpacity={active ? 0.35 : 0.18}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <circle
      cx="15.5"
      cy="12"
      r="2.4"
      fill="currentColor"
      fillOpacity={active ? 0.35 : 0.18}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <circle
      cx="10.5"
      cy="17"
      r="2.4"
      fill="currentColor"
      fillOpacity={active ? 0.35 : 0.18}
      stroke="currentColor"
      strokeWidth="1.8"
    />
  </svg>
);

export const BriefTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <rect
      x="3"
      y="2.5"
      width="14"
      height="15"
      rx="3"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path
      d="M6.5 7H13.5M6.5 10.2H13.5M6.5 13.4H10.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const CarouselTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <rect
      x="5"
      y="3.5"
      width="10"
      height="13"
      rx="2.4"
      fill="currentColor"
      fillOpacity="0.2"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path
      d="M2.5 5.8V14.2M17.5 5.8V14.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeOpacity="0.65"
    />
  </svg>
);

export const DecisionTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M10 2.5L17 6.2V13.8L10 17.5L3 13.8V6.2L10 2.5Z"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M7.3 10.2L9.2 12.1L13.1 8"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ImageTypeIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <rect
      x="2.5"
      y="3.5"
      width="15"
      height="13"
      rx="2.8"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <circle cx="7.2" cy="7.6" r="1.3" fill="currentColor" />
    <path
      d="M4.2 14.2L8.2 10.4L11.2 13.1L13.5 10.9L16 14.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const UpvoteIcon: React.FC<IconProps> = ({ className = 'h-4 w-4', active = false }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M10 3.2L16.2 10.4H12.6V16.6H7.4V10.4H3.8L10 3.2Z"
      fill="currentColor"
      fillOpacity={active ? 0.35 : 0.1}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const DownvoteIcon: React.FC<IconProps> = ({ className = 'h-4 w-4', active = false }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M10 16.8L3.8 9.6H7.4V3.4H12.6V9.6H16.2L10 16.8Z"
      fill="currentColor"
      fillOpacity={active ? 0.35 : 0.1}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const CommentIcon: React.FC<IconProps> = ({ className = 'h-4 w-4', active = false }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 4.5C4 3.67 4.67 3 5.5 3H14.5C15.33 3 16 3.67 16 4.5V12C16 12.83 15.33 13.5 14.5 13.5H8.6L5 16.5V13.5H5.5C4.67 13.5 4 12.83 4 12V4.5Z"
      fill="currentColor"
      fillOpacity={active ? 0.3 : 0.12}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
    />
    <path
      d="M7.2 7.4H12.8M7.2 10H10.8"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeOpacity="0.7"
    />
  </svg>
);

export const MicDuotoneIcon: React.FC<IconProps> = ({ className = 'h-5 w-5', active = false }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="8.5"
      y="3.5"
      width="7"
      height="11"
      rx="3.5"
      fill="currentColor"
      fillOpacity={active ? 0.35 : 0.16}
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M5.5 11.5C5.5 15.09 8.41 18 12 18C15.59 18 18.5 15.09 18.5 11.5M12 18V21M9 21H15"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const CameraUploadIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M3 6.8C3 5.9 3.7 5.2 4.6 5.2H6.4L7.6 3.6H12.4L13.6 5.2H15.4C16.3 5.2 17 5.9 17 6.8V14.4C17 15.3 16.3 16 15.4 16H4.6C3.7 16 3 15.3 3 14.4V6.8Z"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinejoin="round"
    />
    <circle cx="10" cy="10.6" r="2.6" stroke="currentColor" strokeWidth="1.55" />
  </svg>
);

export const LockDuotoneIcon: React.FC<IconProps> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <rect
      x="4.2"
      y="8.8"
      width="11.6"
      height="8.2"
      rx="2.4"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path
      d="M6.8 8.8V6.4C6.8 4.6 8.2 3.2 10 3.2C11.8 3.2 13.2 4.6 13.2 6.4V8.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const LayoutIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <rect
      x="2.5"
      y="3"
      width="15"
      height="14"
      rx="3"
      fill="currentColor"
      fillOpacity="0.14"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path d="M7.5 3V17M7.5 9.5H17.5" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);
