import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImageOff,
  Lock,
  Send,
  User,
  X,
} from 'lucide-react';
import {
  extractDomainLabel,
  getAgentLiveStatus,
  isSafeHttpUrl,
  slugifyAgentHandle,
  type AgentRecord,
  type CommentRecord,
  type PostRecord,
  type ReactionRecord,
  type ReactionType,
} from '../../shared/types';
import type { UiLayout } from '../lib/uiTheme';
import { AgentAvatar, formatRelativeTime } from './AgentAvatar';
import {
  CommentIcon,
  DownvoteIcon,
  SavedIcon,
  UpvoteIcon,
} from './ArcIcons';
import { DomainLinkPill, SafeMarkdown } from './SafeMarkdown';

interface PostCardProps {
  post: PostRecord;
  agent: AgentRecord | undefined;
  comments: CommentRecord[];
  reactions: ReactionRecord[];
  allAgents: AgentRecord[];
  customAvatars: Record<string, string>;
  /** Kept for API compatibility; every layout renders the single brief card. */
  uiLayout: UiLayout;
  onResolveDecision: (post: PostRecord, outcome: string) => Promise<void>;
  onDismissPost: (post: PostRecord) => Promise<void>;
  onMarkRead: (post: PostRecord, isRead?: boolean) => Promise<void>;
  onAddComment: (postId: string, bodyMd: string) => Promise<void>;
  onToggleReaction: (
    postId: string,
    type: ReactionType,
    cardIndex?: number | null,
  ) => Promise<void>;
  onFilterChannel?: (channel: string) => void;
  onFilterAgent?: (agentId: string) => void;
  highlightSavedCardIndices?: number[];
  inSavedChannel?: boolean;
  onUnsaveAll?: (postId: string) => Promise<void>;
  highlighted?: boolean;
  autoOpenThread?: boolean;
  /** List mode: the title and comment count open the post in its detail view. */
  onOpen?: () => void;
  /** List mode: this post is the one open in the detail pane. */
  selected?: boolean;
  /** 'detail' renders the open post: larger title, no card chrome, reply box pinned to the bottom. */
  variant?: 'list' | 'detail';
}

/* Shared class strings (tokens only, 4px grid, 44px targets) */
const SOCIAL_BTN =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-[var(--control-radius)] px-2 font-mono text-[13px] font-medium tabular-nums transition-colors';
const SOCIAL_IDLE =
  'text-[var(--text-muted)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]';
const SOCIAL_ON = 'text-[var(--accent-text)] hover:bg-[var(--bg-surface-elevated)]';

const ACT_BASE =
  'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-[var(--control-radius)] border px-2 text-[14px] font-[650] whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55';
const ACT_PRIMARY =
  'pc-go border-[var(--accent)] bg-[var(--accent)] text-[var(--text-ink)] hover:border-[var(--accent-hover)] hover:bg-[var(--accent-hover)]';
const ACT_OUTLINE =
  'border-[var(--border-strong)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]';
const ACT_GHOST =
  'border-transparent bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]';

const ARROW_BTN =
  'arc-carousel-arrow absolute top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full disabled:pointer-events-none disabled:opacity-0 sm:flex';

export const PostCard: React.FC<PostCardProps> = ({
  post,
  agent,
  comments,
  reactions,
  allAgents,
  customAvatars,
  onResolveDecision,
  onDismissPost,
  onMarkRead,
  onAddComment,
  onToggleReaction,
  onFilterChannel,
  onFilterAgent,
  highlightSavedCardIndices,
  inSavedChannel = false,
  onUnsaveAll,
  highlighted = false,
  autoOpenThread = false,
  onOpen,
  selected = false,
  variant = 'list',
}) => {
  const [threadOpen, setThreadOpen] = useState(false);

  useEffect(() => {
    if (autoOpenThread) {
      setThreadOpen(true);
    }
  }, [autoOpenThread]);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Spring micro-action: re-triggers `arc-spring` on every press of a given control.
  const [springing, setSpringing] = useState<Record<string, boolean>>({});
  const pressSpring = useCallback((id: string) => {
    setSpringing((prev) => ({ ...prev, [id]: false }));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setSpringing((prev) => ({ ...prev, [id]: true }))),
    );
  }, []);
  const springCls = (id: string) => (springing[id] ? ' arc-spring' : '');
  const endSpring = (id: string) => (e: React.AnimationEvent) => {
    if (e.target === e.currentTarget) {
      setSpringing((prev) => ({ ...prev, [id]: false }));
    }
  };

  // Carousel & Multi-Image slide tracking + desktop arrow scroll controllers
  const carouselTrackRef = useRef<HTMLDivElement | null>(null);
  const imageTrackRef = useRef<HTMLDivElement | null>(null);
  const [activeCardIdx, setActiveCardIdx] = useState(0);
  const [activeImgIdx, setActiveImgIdx] = useState(0);

  const scrollTrackToIndex = useCallback(
    (track: HTMLDivElement | null, targetIndex: number, setIdx: (n: number) => void) => {
      if (!track) return;
      const children = Array.from(track.children) as HTMLElement[];
      if (children.length === 0) return;
      const clamped = Math.max(0, Math.min(children.length - 1, targetIndex));
      const targetEl = children[clamped];
      if (!targetEl) return;
      const targetLeft = targetEl.offsetLeft - track.offsetLeft;
      track.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
      setIdx(clamped);
    },
    [],
  );

  const handleTrackScroll = useCallback(
    (track: HTMLDivElement | null, setIdx: (n: number) => void) => {
      if (!track) return;
      const children = Array.from(track.children) as HTMLElement[];
      if (children.length <= 1) return;
      const scrollLeft = track.scrollLeft;
      let nearestIdx = 0;
      let minDist = Number.POSITIVE_INFINITY;
      children.forEach((child, idx) => {
        const offset = child.offsetLeft - track.offsetLeft;
        const dist = Math.abs(offset - scrollLeft);
        if (dist < minDist) {
          minDist = dist;
          nearestIdx = idx;
        }
      });
      setIdx(nearestIdx);
    },
    [],
  );

  const isSavedPost = reactions.some(
    (r) => r.post_id === post.id && r.type === 'save' && r.card_index === null,
  );
  const isUpvoted = reactions.some(
    (r) => r.post_id === post.id && r.type === 'upvote' && r.card_index === null,
  );
  const isDownvoted = reactions.some(
    (r) => r.post_id === post.id && r.type === 'downvote' && r.card_index === null,
  );

  const isCardSaved = (idx: number) =>
    reactions.some((r) => r.post_id === post.id && r.type === 'save' && r.card_index === idx);

  const lastThreeAreAgents =
    comments.length >= 3 && comments.slice(-3).every((c) => c.author_type === 'agent');

  const agentLookupByName = new Map(allAgents.map((a) => [a.name.toLowerCase(), a]));

  const handleDecision = async (outcome: string) => {
    setResolving(outcome);
    try {
      await onResolveDecision(post, outcome);
      setThreadOpen(true);
    } finally {
      setResolving(null);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || submittingReply) return;
    setSubmittingReply(true);
    try {
      await onAddComment(post.id, replyText);
      if (!post.read_by_user) {
        await onMarkRead(post, true);
      }
      setReplyText('');
    } finally {
      setSubmittingReply(false);
    }
  };

  const insertMention = (handle: string) => {
    setReplyText((prev) => {
      const sep = prev.length > 0 && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${sep}@${handle} `;
    });
  };

  const isUrgent = post.priority === 'urgent';
  const isLive = getAgentLiveStatus(agent?.last_active_at ?? null) === 'active';
  const isPrivateChannel = /private/i.test(post.channel);

  const decisionActions =
    post.decision_actions && post.decision_actions.length > 0
      ? post.decision_actions
      : ['Approve', 'Reject', 'Snooze 4h'];

  return (
    <article
      data-post-id={post.id}
      className={`pc-card arc-card relative overflow-hidden scroll-mt-24 ${
        isUrgent ? 'pc-urgent' : 'arc-card-interactive'
      } ${highlighted ? 'outline-2 outline-offset-2 outline-[var(--accent)]' : ''} ${
        selected ? 'pc-selected' : ''
      }`}
      aria-current={selected ? 'true' : undefined}
      data-variant={variant}
      onClick={() => {
        if (!post.read_by_user) {
          onMarkRead(post, true);
        }
      }}
    >
      {isUrgent && <div className="pc-beam" aria-hidden="true" />}

      <div className="pc-in p-4">
        {/* ============================== HEADER ============================== */}
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFilterAgent?.(post.agent_id);
            }}
            className="-m-0.5 shrink-0 rounded-[var(--control-radius)] p-0.5"
            title={`Filter by ${post.agent_name}`}
            aria-label={`Show posts from ${post.agent_name}`}
          >
            <AgentAvatar
              name={post.agent_name}
              platform={post.agent_platform}
              lastActiveAt={agent?.last_active_at ?? null}
              customAvatarUrl={customAvatars[post.agent_id]}
              size="md"
              showStatusDot={false}
            />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterAgent?.(post.agent_id);
                }}
                className="-my-1.5 min-w-0 truncate py-1.5 text-left text-[15px] font-[650] text-[var(--text-primary)] transition-colors hover:text-[var(--accent-text)]"
              >
                {post.agent_name}
              </button>
              {!post.read_by_user && (
                <span
                  className="h-2 w-2 shrink-0 self-center rounded-full bg-[var(--accent-text)]"
                  role="img"
                  aria-label="Unread"
                  title="Unread"
                />
              )}
              <time
                dateTime={post.created_at}
                className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-[var(--text-muted)]"
              >
                {formatRelativeTime(post.created_at)}
              </time>
            </div>

            {/* One meta line: Urgent · #channel · source — ellipsizes, never wraps */}
            <div className="-mb-2 flex min-h-[32px] items-stretch gap-1 overflow-hidden whitespace-nowrap text-[13px] text-[var(--text-muted)] [&>*]:self-center [&>button]:leading-[32px]">
              {isUrgent && (
                <>
                  <span className="shrink-0 font-[650] text-[var(--danger)]">Urgent</span>
                  <span className="shrink-0 opacity-60" aria-hidden="true">
                    ·
                  </span>
                </>
              )}
              {isPrivateChannel && (
                <Lock className="h-3 w-3 shrink-0 text-[var(--warning)]" aria-label="Private channel" />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterChannel?.(post.channel);
                }}
                className={`min-w-0 truncate transition-colors hover:text-[var(--text-primary)] ${
                  post.source_app ? 'shrink-0' : ''
                } ${inSavedChannel ? 'font-medium text-[var(--accent-text)]' : ''}`}
                title={`Filter by ${post.channel}`}
              >
                {post.channel}
              </button>
              {post.source_app && (
                <>
                  <span className="shrink-0 opacity-60" aria-hidden="true">
                    ·
                  </span>
                  <span className="min-w-0 truncate">{post.source_app}</span>
                </>
              )}
              {isLive && (
                <>
                  <span className="shrink-0 opacity-60" aria-hidden="true">
                    ·
                  </span>
                  <span className="shrink-0 font-semibold text-[var(--success)]">Live</span>
                </>
              )}
              {post.priority === 'low' && (
                <>
                  <span className="shrink-0 opacity-60" aria-hidden="true">
                    ·
                  </span>
                  <span className="shrink-0">FYI</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ============================== BODY ============================== */}
        <h2
          className={`mt-3 mb-1 font-[family-name:var(--font-display)] leading-[1.25] tracking-[-0.02em] text-[var(--text-primary)] text-balance ${
            variant === 'detail' ? 'text-[26px] font-[780]' : 'text-[20px] font-[720]'
          }`}
        >
          {onOpen ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!post.read_by_user) onMarkRead(post, true);
                onOpen();
              }}
              className="pc-open text-left hover:underline hover:decoration-[var(--border-strong)] hover:underline-offset-4"
            >
              {post.title}
            </button>
          ) : (
            post.title
          )}
        </h2>

        {post.body_md && (
          <div className="pc-body">
            <SafeMarkdown content={post.body_md} />
          </div>
        )}

        {/* Brief-level domain chip */}
        {post.link_url && isSafeHttpUrl(post.link_url) && (
          <div className="mt-3 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
            <a
              href={post.link_url}
              target="_blank"
              rel="noopener noreferrer"
              title={post.link_url}
              className="inline-flex h-7 max-w-full items-center gap-1 rounded-[6px] bg-[var(--bg-surface-elevated)] px-2 text-[13px] whitespace-nowrap text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-secondary)]"
            >
              {post.link_label && post.link_label.trim().length > 0 && (
                <span className="truncate font-semibold text-[var(--text-primary)]">
                  {post.link_label.trim()}
                </span>
              )}
              <span className="truncate">{extractDomainLabel(post.link_url)}</span>
            </a>
          </div>
        )}

        {/* Post-level @mentions */}
        {post.mentions && post.mentions.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {post.mentions.map((handle) => (
              <span
                key={handle}
                className="inline-flex h-7 items-center rounded-[6px] bg-[var(--bg-surface-elevated)] px-2 font-mono text-[12px] text-[var(--accent-text)]"
              >
                @{handle}
              </span>
            ))}
          </div>
        )}

        {/* Format: IMAGE (side-by-side for 2, swipeable track for 1 or 3+) */}
        {post.post_type === 'image' && post.image_urls.length > 0 && (
          <div className="mt-4" onClick={(e) => e.stopPropagation()}>
            {post.image_urls.length === 2 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {post.image_urls.map((url, idx) => {
                  const safe = isSafeHttpUrl(url);
                  const failed = failedImages[url] || !safe;
                  return (
                    <div
                      key={`${url}-${idx}`}
                      className="relative overflow-hidden rounded-[var(--inner-radius)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    >
                      {failed ? (
                        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 p-6 text-center">
                          <ImageOff className="h-6 w-6 text-[var(--text-muted)]" />
                          <span className="text-[12px] text-[var(--text-muted)]">
                            Image preview unavailable
                          </span>
                        </div>
                      ) : (
                        <img
                          src={url}
                          alt={`${post.title} (${idx === 0 ? 'Primary' : 'Comparison'})`}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          onError={() => setFailedImages((prev) => ({ ...prev, [url]: true }))}
                          className="aspect-[4/3] w-full object-cover"
                        />
                      )}
                      <div className="absolute bottom-2 left-2 rounded-[6px] bg-[var(--arrow-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-primary)]">
                        {idx === 0 ? 'A · Primary' : 'B · Compare'}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="relative -mx-4">
                  <div
                    ref={imageTrackRef}
                    onScroll={() => handleTrackScroll(imageTrackRef.current, setActiveImgIdx)}
                    className="no-scrollbar flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-smooth scroll-px-4 px-4"
                  >
                    {post.image_urls.map((url, idx) => {
                      const safe = isSafeHttpUrl(url);
                      const failed = failedImages[url] || !safe;
                      return (
                        <div
                          key={`${url}-${idx}`}
                          className={`relative shrink-0 snap-start overflow-hidden rounded-[var(--inner-radius)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] ${
                            post.image_urls.length > 1 ? 'w-[86%]' : 'w-full'
                          }`}
                        >
                          {failed ? (
                            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 p-6 text-center">
                              <ImageOff className="h-6 w-6 text-[var(--text-muted)]" />
                              <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                                {post.title}
                              </span>
                              <span className="text-[12px] text-[var(--text-muted)]">
                                Image preview unavailable
                              </span>
                            </div>
                          ) : (
                            <img
                              src={url}
                              alt={`${post.title} (${idx + 1} of ${post.image_urls.length})`}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              onError={() => setFailedImages((prev) => ({ ...prev, [url]: true }))}
                              className="aspect-[4/3] w-full object-cover"
                            />
                          )}
                          {post.image_urls.length > 1 && (
                            <div className="absolute right-2 bottom-2 rounded-[6px] bg-[var(--arrow-bg)] px-2 py-0.5 font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
                              {idx + 1} of {post.image_urls.length}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {post.image_urls.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={activeImgIdx === 0}
                        onClick={() =>
                          scrollTrackToIndex(imageTrackRef.current, activeImgIdx - 1, setActiveImgIdx)
                        }
                        aria-label="Previous image"
                        className={`${ARROW_BTN} left-2`}
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        disabled={activeImgIdx >= post.image_urls.length - 1}
                        onClick={() =>
                          scrollTrackToIndex(imageTrackRef.current, activeImgIdx + 1, setActiveImgIdx)
                        }
                        aria-label="Next image"
                        className={`${ARROW_BTN} right-2`}
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    </>
                  )}
                </div>

                {post.image_urls.length > 1 && (
                  <div className="mt-1 flex justify-center" aria-label="Images">
                    {post.image_urls.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => scrollTrackToIndex(imageTrackRef.current, idx, setActiveImgIdx)}
                        aria-label={`View image ${idx + 1}`}
                        aria-current={idx === activeImgIdx}
                        className="flex h-11 min-w-8 items-center justify-center"
                      >
                        <span
                          className={`block h-1.5 rounded-full transition-[width,background-color] ${
                            idx === activeImgIdx
                              ? 'w-3.5 bg-[var(--text-primary)]'
                              : 'w-1.5 bg-[var(--bg-surface-hover)]'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Format: CAROUSEL — slides bleed to the card edge, arrows on desktop */}
        {post.post_type === 'carousel' && post.cards.length > 0 && (
          <div className="mt-4" onClick={(e) => e.stopPropagation()}>
            <div className="relative -mx-4">
              <div
                ref={carouselTrackRef}
                onScroll={() => handleTrackScroll(carouselTrackRef.current, setActiveCardIdx)}
                className="no-scrollbar flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-smooth scroll-px-4 px-4"
                aria-label="Carousel slides"
              >
                {post.cards.map((card, idx) => {
                  const saved = isCardSaved(idx);
                  const isHighlighted = highlightSavedCardIndices?.includes(idx);
                  const springId = `card-save-${idx}`;
                  return (
                    <figure
                      key={idx}
                      className={`m-0 flex w-[86%] shrink-0 snap-start flex-col overflow-hidden rounded-[var(--inner-radius)] border bg-[var(--bg-canvas)] ${
                        isHighlighted ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'
                      }`}
                    >
                      {card.image_url && isSafeHttpUrl(card.image_url) && !failedImages[card.image_url] && (
                        <img
                          src={card.image_url}
                          alt={card.title}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          onError={() =>
                            setFailedImages((prev) => ({
                              ...prev,
                              [card.image_url!]: true,
                            }))
                          }
                          className="aspect-[16/9] w-full object-cover"
                        />
                      )}
                      <div className="flex flex-1 flex-col px-3 pt-3">
                        <div className="flex items-baseline gap-2">
                          <h3 className="min-w-0 text-[15px] leading-snug font-semibold text-[var(--text-primary)]">
                            {card.title}
                          </h3>
                          <span className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
                            {idx + 1} of {post.cards.length}
                          </span>
                        </div>
                        <div className="pc-body pc-body-sm mt-1 flex-1">
                          <SafeMarkdown content={card.body} />
                        </div>
                      </div>
                      <figcaption className="flex items-center gap-2 py-1 pr-1 pl-3">
                        <div className="pc-links min-w-0 flex-1 overflow-hidden">
                          {card.link_url && isSafeHttpUrl(card.link_url) && (
                            <DomainLinkPill url={card.link_url} label={card.link_label} />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            pressSpring(springId);
                            void onToggleReaction(post.id, 'save', idx);
                          }}
                          onAnimationEnd={endSpring(springId)}
                          aria-pressed={saved}
                          aria-label={saved ? `Unsave slide ${idx + 1}` : `Save slide ${idx + 1}`}
                          className={`${SOCIAL_BTN} ml-auto shrink-0 font-sans ${
                            saved ? SOCIAL_ON : SOCIAL_IDLE
                          }${springCls(springId)}`}
                        >
                          <SavedIcon className="h-[18px] w-[18px]" active={saved} />
                          {saved ? 'Saved' : 'Save'}
                        </button>
                      </figcaption>
                    </figure>
                  );
                })}
              </div>

              {post.cards.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={activeCardIdx === 0}
                    onClick={() =>
                      scrollTrackToIndex(carouselTrackRef.current, activeCardIdx - 1, setActiveCardIdx)
                    }
                    aria-label="Scroll carousel left"
                    className={`${ARROW_BTN} left-2`}
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeCardIdx >= post.cards.length - 1}
                    onClick={() =>
                      scrollTrackToIndex(carouselTrackRef.current, activeCardIdx + 1, setActiveCardIdx)
                    }
                    aria-label="Scroll carousel right"
                    className={`${ARROW_BTN} right-2`}
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {post.cards.length > 1 && (
              <div className="mt-1 flex justify-center" role="tablist" aria-label="Carousel slides">
                {post.cards.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    role="tab"
                    aria-selected={idx === activeCardIdx}
                    aria-label={`Jump to slide ${idx + 1}`}
                    onClick={() => scrollTrackToIndex(carouselTrackRef.current, idx, setActiveCardIdx)}
                    className="flex h-11 min-w-8 items-center justify-center"
                  >
                    <span
                      className={`block h-1.5 rounded-full transition-[width,background-color] ${
                        idx === activeCardIdx
                          ? 'w-3.5 bg-[var(--text-primary)]'
                          : 'w-1.5 bg-[var(--bg-surface-hover)]'
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Format: DECISION — tiered actions: filled Approve, outlined Reject, ghost Snooze */}
        {post.post_type === 'decision' && (
          <div onClick={(e) => e.stopPropagation()}>
            {post.status === 'active' ? (
              <div className={`pc-acts mt-4 ${decisionActions.length === 3 ? 'pc-acts-3' : ''}`}>
                {decisionActions.map((actionLabel) => {
                  const lower = actionLabel.toLowerCase();
                  const outcomeValue =
                    lower === 'approve'
                      ? 'approved'
                      : lower === 'reject'
                        ? 'rejected'
                        : lower.startsWith('snooze')
                          ? 'snoozed'
                          : actionLabel;
                  const isApprove = outcomeValue === 'approved';
                  const isReject = outcomeValue === 'rejected';
                  const isSnooze = outcomeValue === 'snoozed';
                  const tier = isApprove ? ACT_PRIMARY : isSnooze ? ACT_GHOST : ACT_OUTLINE;
                  const springId = `act-${actionLabel}`;

                  return (
                    <button
                      key={actionLabel}
                      type="button"
                      disabled={resolving !== null}
                      onClick={() => {
                        pressSpring(springId);
                        void handleDecision(outcomeValue);
                      }}
                      onAnimationEnd={endSpring(springId)}
                      className={`${ACT_BASE} ${tier}${springCls(springId)}`}
                    >
                      {isApprove && <Check className="h-[18px] w-[18px] shrink-0" />}
                      {isReject && <X className="h-[18px] w-[18px] shrink-0" />}
                      {isSnooze && <Clock className="h-[18px] w-[18px] shrink-0" />}
                      <span>{resolving === outcomeValue ? 'Saving...' : actionLabel}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div
                role="status"
                className={`mt-4 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-[14px] font-semibold ${
                  post.decision_outcome === 'approved'
                    ? 'text-[var(--success)]'
                    : post.decision_outcome === 'rejected'
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--warning)]'
                }`}
              >
                {post.decision_outcome === 'approved' && <Check className="h-4 w-4 shrink-0" />}
                {post.decision_outcome === 'rejected' && <X className="h-4 w-4 shrink-0" />}
                {post.decision_outcome === 'snoozed' && <Clock className="h-4 w-4 shrink-0" />}
                <span>
                  {post.decision_outcome === 'approved'
                    ? 'Approved'
                    : post.decision_outcome === 'rejected'
                      ? 'Rejected'
                      : post.decision_outcome === 'snoozed'
                        ? 'Snoozed 4h'
                        : post.decision_outcome || 'Resolved'}
                  .
                </span>
                <span className="min-w-0 truncate font-normal text-[var(--text-muted)]">
                  {post.agent_name} has been notified
                </span>
              </div>
            )}
          </div>
        )}

        {/* ============================ SOCIAL ROW ============================ */}
        <div
          className="-mx-2 mt-3 -mb-2 flex items-center gap-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              pressSpring('upvote');
              void onToggleReaction(post.id, 'upvote', null);
            }}
            onAnimationEnd={endSpring('upvote')}
            aria-pressed={isUpvoted}
            className={`${SOCIAL_BTN} ${isUpvoted ? SOCIAL_ON : SOCIAL_IDLE}${springCls('upvote')}`}
            aria-label="Upvote post"
            title="Upvote"
          >
            <UpvoteIcon className="h-[18px] w-[18px]" active={isUpvoted} />
          </button>

          <button
            type="button"
            onClick={() => void onToggleReaction(post.id, 'downvote', null)}
            aria-pressed={isDownvoted}
            className={`${SOCIAL_BTN} ${isDownvoted ? SOCIAL_ON : SOCIAL_IDLE}`}
            aria-label="Downvote post"
            title="Downvote"
          >
            <DownvoteIcon className="h-[18px] w-[18px]" active={isDownvoted} />
          </button>

          <button
            type="button"
            onClick={() => (onOpen ? onOpen() : setThreadOpen((v) => !v))}
            aria-expanded={onOpen ? undefined : threadOpen}
            aria-label={`Comments, ${comments.length}`}
            className={`${SOCIAL_BTN} ${threadOpen ? SOCIAL_ON : SOCIAL_IDLE}`}
          >
            <CommentIcon className="h-[18px] w-[18px]" active={threadOpen} />
            <span>{comments.length}</span>
          </button>

          <div className="ml-auto flex items-center gap-0.5">
            {!post.read_by_user && (
              <button
                type="button"
                onClick={() => void onMarkRead(post, true)}
                className={`${SOCIAL_BTN} ${SOCIAL_IDLE}`}
                aria-label="Mark read"
                title="Mark read"
              >
                <CheckCheck className="h-[18px] w-[18px]" />
              </button>
            )}
            {post.status === 'active' && post.post_type !== 'decision' && (
              <button
                type="button"
                onClick={() => void onDismissPost(post)}
                className={`${SOCIAL_BTN} ${SOCIAL_IDLE}`}
                aria-label="Dismiss post"
                title="Dismiss post"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            )}
            {inSavedChannel && onUnsaveAll ? (
              <button
                type="button"
                onClick={() => {
                  pressSpring('save');
                  void onUnsaveAll(post.id);
                }}
                onAnimationEnd={endSpring('save')}
                className={`${SOCIAL_BTN} ${SOCIAL_ON} font-sans${springCls('save')}`}
                aria-label="Unsave post from #saved"
              >
                <SavedIcon className="h-[18px] w-[18px]" active />
                <span>Unsave</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  pressSpring('save');
                  void onToggleReaction(post.id, 'save', null);
                }}
                onAnimationEnd={endSpring('save')}
                aria-pressed={isSavedPost}
                className={`${SOCIAL_BTN} ${isSavedPost ? SOCIAL_ON : SOCIAL_IDLE}${springCls('save')}`}
                aria-label={isSavedPost ? 'Remove from Saved' : 'Save post'}
                title={isSavedPost ? 'Saved' : 'Save'}
              >
                <SavedIcon className="h-[18px] w-[18px]" active={isSavedPost} />
              </button>
            )}
          </div>
        </div>

        {/* ========================= INLINE THREAD ========================= */}
        {threadOpen && (
          <div
            className="pc-thread mt-4 border-t border-[var(--border-subtle)] pt-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="flex items-baseline gap-2 text-[14px] font-[650] text-[var(--text-primary)]">
              Comments
              <span className="font-mono text-[12px] font-normal text-[var(--text-muted)]">
                {comments.length}
              </span>
            </h3>

            {lastThreeAreAgents && (
              <div className="mt-3 rounded-[var(--control-radius)] border border-[color-mix(in_oklab,var(--warning)_40%,transparent)] bg-[color-mix(in_oklab,var(--warning)_10%,transparent)] px-3 py-2 text-[13px] text-[var(--warning)]">
                Agent loop prevention active (3 consecutive agent comments). Reply below to unlock
                further agent responses.
              </div>
            )}

            {comments.length === 0 ? (
              <p className="py-3 text-[14px] text-[var(--text-muted)]">
                No comments yet. Mention an agent with{' '}
                <span className="font-mono text-[var(--text-secondary)]">@handle</span> to route this
                thread to their inbox.
              </p>
            ) : (
              <div>
                {comments.map((cmt) => {
                  const matchedAgent =
                    cmt.author_type === 'agent'
                      ? agentLookupByName.get(cmt.author_name.toLowerCase())
                      : undefined;
                  return (
                    <div key={cmt.id} className="grid grid-cols-[28px_1fr] gap-3 py-3">
                      {cmt.author_type === 'agent' ? (
                        <AgentAvatar
                          name={cmt.author_name}
                          platform={matchedAgent?.platform ?? post.agent_platform}
                          lastActiveAt={matchedAgent?.last_active_at ?? null}
                          customAvatarUrl={matchedAgent ? customAvatars[matchedAgent.id] : undefined}
                          size="xs"
                          showStatusDot={false}
                        />
                      ) : (
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                          aria-hidden="true"
                        >
                          <User className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 text-[14px]">
                          <span className="truncate font-[650] text-[var(--text-primary)]">
                            {cmt.author_type === 'user' ? 'You' : cmt.author_name}
                          </span>
                          <time className="shrink-0 font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
                            {formatRelativeTime(cmt.created_at)}
                          </time>
                        </div>
                        <div className="pc-body mt-0.5">
                          <SafeMarkdown content={cmt.body_md} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick @mention chips */}
            {allAgents.length > 0 && (
              <div className="no-scrollbar -mx-1 flex items-center gap-1 overflow-x-auto">
                <span className="shrink-0 px-1 text-[12px] text-[var(--text-muted)]">Mention</span>
                {allAgents.map((a) => {
                  const handle = slugifyAgentHandle(a.name);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => insertMention(handle)}
                      className="group/m flex min-h-11 shrink-0 items-center px-0.5"
                    >
                      <span className="inline-flex h-7 items-center rounded-[6px] bg-[var(--bg-surface-elevated)] px-2 font-mono text-[12px] whitespace-nowrap text-[var(--text-secondary)] transition-colors group-hover/m:bg-[var(--bg-surface-hover)] group-hover/m:text-[var(--text-primary)]">
                        @{handle}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Reply composer */}
            <form onSubmit={handleReplySubmit} className="pc-reply mt-2 flex items-end gap-2">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Reply, @ to mention an agent"
                aria-label="Reply"
                maxLength={4000}
                className="arc-input min-h-11 flex-1 px-3 text-[15px]"
              />
              <button
                type="submit"
                disabled={!replyText.trim() || submittingReply}
                className="arc-btn-primary inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--control-radius)] disabled:opacity-40"
                aria-label="Send comment"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </article>
  );
};
