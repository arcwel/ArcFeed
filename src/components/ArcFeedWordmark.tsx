import React from 'react';
import { useUiLayout } from '../lib/uiTheme';

export const ARCWEL_LOGO_SRC = '/assets/aistudio/Arcwel_Icon_Wht_Outline_fd3f3600.png';

interface ArcFeedWordmarkProps {
  /**
   * "mobile": renders [Arcwel Icon]Feed with tight tracking (icon directly replaces "Arc").
   * "full": adapts to layout — Bento Spatial uses sleek "[Mark]Feed" lockup; Studio Slate uses "[Mark] ArcFeed" workbench lockup.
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
        className="inline-flex items-center select-none whitespace-nowrap shrink-0"
        aria-label="ArcFeed"
      >
        <img
          src={ARCWEL_LOGO_SRC}
          alt=""
          className="h-[22px] w-auto object-contain -mr-[2px]"
        />
        <span className="text-[17px] font-bold tracking-[-0.035em] text-[var(--text-primary)] leading-none">
          Feed
        </span>
      </span>
    );
  }

  const iconHeight = size === 'lg' ? 'h-9' : size === 'sm' ? 'h-6' : 'h-7';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-[19px]';

  if (isBento) {
    return (
      <span
        className="inline-flex items-center select-none whitespace-nowrap shrink-0"
        aria-label="ArcFeed"
      >
        <img
          src={ARCWEL_LOGO_SRC}
          alt="Arcwel mark"
          className={`${iconHeight} w-auto object-contain shrink-0 -mr-[2px]`}
        />
        <span
          className={`${textSize} font-bold tracking-[-0.035em] text-[var(--text-primary)] leading-none`}
        >
          Feed
        </span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-2 select-none whitespace-nowrap shrink-0"
      aria-label="ArcFeed"
    >
      <img
        src={ARCWEL_LOGO_SRC}
        alt="Arcwel mark"
        className={`${iconHeight} w-auto object-contain shrink-0`}
      />
      <span
        className={`${textSize} font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-none`}
      >
        ArcFeed
      </span>
    </span>
  );
};
