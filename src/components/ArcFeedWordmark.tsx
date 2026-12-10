import React from 'react';
import { useUiLayout } from '../lib/uiTheme';

export const ARCWEL_LOGO_SRC = '/assets/aistudio/Arcwel_Icon_Wht_Outline_fd3f3600.png';

interface ArcFeedWordmarkProps {
  /**
   * "mobile": renders [Arcwel Icon] Feed with clear right+down offset below the A's floating dot.
   * "full": adapts to layout — Bento Spatial uses "[Mark] Feed"; Studio Slate uses "[Mark] ArcFeed".
   */
  variant?: 'mobile' | 'full';
  size?: 'sm' | 'md' | 'lg';
}

export const ArcFeedWordmark: React.FC<ArcFeedWordmarkProps> = ({
  variant = 'full',
  size = 'md',
}) => {
  const { isBento } = useUiLayout();

  if (variant === 'mobile') {
    return (
      <span
        className="inline-flex items-end select-none whitespace-nowrap shrink-0"
        aria-label="ArcFeed"
      >
        <img
          src={ARCWEL_LOGO_SRC}
          alt=""
          className="h-[22px] w-auto object-contain shrink-0"
        />
        <span className="ml-1.5 translate-y-[2px] text-[17px] font-[850] tracking-[-0.02em] text-[var(--text-primary)] leading-none">
          ArcFeed
        </span>
      </span>
    );
  }

  const iconHeight = size === 'lg' ? 'h-9' : size === 'sm' ? 'h-6' : 'h-7';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-[15px]' : 'text-[18px]';
  const feedOffset =
    size === 'lg'
      ? 'ml-2.5 translate-y-[3px]'
      : size === 'sm'
        ? 'ml-1.5 translate-y-[1.5px]'
        : 'ml-2 translate-y-[2px]';

  if (isBento) {
    return (
      <span
        className="inline-flex items-end select-none whitespace-nowrap shrink-0"
        aria-label="ArcFeed"
      >
        <img
          src={ARCWEL_LOGO_SRC}
          alt="Arcwel mark"
          className={`${iconHeight} w-auto object-contain shrink-0`}
        />
        <span
          className={`${textSize} ${feedOffset} font-[850] tracking-[-0.02em] text-[var(--text-primary)] leading-none`}
        >
          ArcFeed
        </span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-end select-none whitespace-nowrap shrink-0"
      aria-label="ArcFeed"
    >
      <img
        src={ARCWEL_LOGO_SRC}
        alt="Arcwel mark"
        className={`${iconHeight} w-auto object-contain shrink-0`}
      />
      <span
        className={`${textSize} ${feedOffset} font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-none`}
      >
        ArcFeed
      </span>
    </span>
  );
};
