import React from 'react';

export const ARCWEL_LOGO_SRC = '/assets/aistudio/Arcwel_Icon_Wht_Outline_fd3f3600.png';

interface ArcFeedWordmarkProps {
  /**
   * "mobile": renders [Arcwel Icon]Feed with tight tracking (icon directly replaces "Arc").
   * "full": renders [Arcwel Icon] + ArcFeed lockup for desktop sidebar, sign-in, and OAuth consent.
   */
  variant?: 'mobile' | 'full';
  size?: 'sm' | 'md' | 'lg';
}

export const ArcFeedWordmark: React.FC<ArcFeedWordmarkProps> = ({
  variant = 'full',
  size = 'md',
}) => {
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
        <span className="text-[17px] font-bold tracking-[-0.035em] text-[#F5F5F5] leading-none">
          Feed
        </span>
      </span>
    );
  }

  const iconHeight = size === 'lg' ? 'h-9' : size === 'sm' ? 'h-6' : 'h-7';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-[19px]';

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
      <span className={`${textSize} font-bold tracking-[-0.03em] text-[#F5F5F5] leading-none`}>
        ArcFeed
      </span>
    </span>
  );
};
