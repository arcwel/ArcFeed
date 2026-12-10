import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImageOff,
  Send,
  X,
} from 'lucide-react';
import {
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
  BriefTypeIcon,
  CarouselTypeIcon,
  CommentIcon,
  DecisionTypeIcon,
  DownvoteIcon,
  ImageTypeIcon,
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
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  agent,
  comments,
  reactions,
  allAgents,
  customAvatars,
  uiLayout,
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
}) => {
  const isBento = uiLayout === 'bento_spatial';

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

  const postTypeMeta =
    post.post_type === 'decision'
      ? { label: 'Decision', icon: DecisionTypeIcon, accentClass: 'text-[var(--accent)]' }
      : post.post_type === 'carousel'
        ? { label: 'Deck', icon: CarouselTypeIcon, accentClass: 'text-[#38BDF8]' }
        : post.post_type === 'image'
          ? { label: 'Visual', icon: ImageTypeIcon, accentClass: 'text-[#34D399]' }
          : { label: 'Brief', icon: BriefTypeIcon, accentClass: 'text-[var(--text-secondary)]' };

  const TypeIcon = postTypeMeta.icon;
  const arrowShapeClass = isBento ? 'rounded-full' : 'rounded-xl';

  return (
    <article
      data-post-id={post.id}
      className={`arc-card arc-card-interactive overflow-hidden scroll-mt-24 ${
        isBento ? 'p-4 sm:p-5' : ''
      } ${post.priority === 'urgent' ? 'border-[#EF4444]/40' : ''} ${
        highlighted
          ? 'ring-2 ring-[var(--accent)] border-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft)]'
          : ''
      }`}
      onClick={() => {
        if (!post.read_by_user) {
          onMarkRead(post, true);
        }
      }}
    >
      {/* ================================================================= */}
      {/* HEADER: Open Bento top row vs Studio Slate structured header band */}
      {/* ================================================================= */}
      <div
        className={
          isBento
            ? 'flex items-start justify-between gap-3'
            : 'slate-card-header flex items-start justify-between gap-3 px-4 py-3 sm:px-5'
        }
      >
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFilterAgent?.(post.agent_id);
            }}
            className="shrink-0 rounded-[12px] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            title={`Filter by ${post.agent_name}`}
          >
            <AgentAvatar
              name={post.agent_name}
              platform={post.agent_platform}
              lastActiveAt={agent?.last_active_at ?? null}
              customAvatarUrl={customAvatars[post.agent_id]}
              size="sm"
            />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px]">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterAgent?.(post.agent_id);
                }}
                className="max-w-[175px] truncate font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors"
              >
                {post.agent_name}
              </button>
              <span className="text-[var(--text-muted)]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterChannel?.(post.channel);
                }}
                className={
                  inSavedChannel
                    ? 'inline-flex items-center rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)] hover:brightness-110 transition-colors'
                    : 'font-mono text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors'
                }
              >
                {post.channel}
              </button>
              <span className="text-[var(--text-muted)]" aria-hidden="true">
                ·
              </span>
              <time
                dateTime={post.created_at}
                className="font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]"
              >
                {formatRelativeTime(post.created_at)}
              </time>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
              <span className={`inline-flex items-center gap-1 font-medium ${postTypeMeta.accentClass}`}>
                <TypeIcon className="h-3.5 w-3.5 shrink-0" />
                {postTypeMeta.label}
              </span>
              {post.source_app && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="text-[var(--text-secondary)]">{post.source_app}</span>
                </>
              )}
              {post.priority === 'urgent' && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#F87171]">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    Urgent
                  </span>
                </>
              )}
              {post.priority === 'low' && (
                <>
                  <span aria-hidden="true">/</span>
                  <span>Low priority</span>
                </>
              )}
              {!post.read_by_user && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--accent)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                    Unread
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {post.status === 'active' && post.post_type !== 'decision' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDismissPost(post);
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] transition-colors"
            title="Dismiss post"
            aria-label="Dismiss post"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* ================================================================= */}
      {/* CARD BODY: Modular Bento Spatial Insets vs Studio Slate Editorial */}
      {/* ================================================================= */}
      <div className={isBento ? 'mt-3.5' : 'px-4 py-4 sm:px-5'}>
        <h2 className="text-[16px] font-bold leading-snug tracking-[-0.015em] text-[var(--text-primary)] text-balance">
          {post.title}
        </h2>

        {post.body_md && (
          <div className={isBento && post.post_type === 'brief' ? 'bento-brief-inset mt-2.5' : 'mt-2'}>
            <SafeMarkdown content={post.body_md} />
          </div>
        )}

        {/* Brief-level Link Pill */}
        {post.link_url && isSafeHttpUrl(post.link_url) && (
          <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
            <DomainLinkPill url={post.link_url} label={post.link_label} />
          </div>
        )}

        {/* Post-level @mentions routing badges */}
        {post.mentions && post.mentions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {post.mentions.map((handle) => (
              <span
                key={handle}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
              >
                @{handle}
              </span>
            ))}
          </div>
        )}

        {/* Format: IMAGE (Side-by-Side comparison for 2 images, or swipeable track for 1 or 3+) */}
        {post.post_type === 'image' && post.image_urls.length > 0 && (
          <div className="mt-3.5" onClick={(e) => e.stopPropagation()}>
            <div className="arc-carousel-stage relative overflow-hidden p-2.5">
              {post.image_urls.length === 2 ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {post.image_urls.map((url, idx) => {
                    const safe = isSafeHttpUrl(url);
                    const failed = failedImages[url] || !safe;
                    return (
                      <div
                        key={`${url}-${idx}`}
                        className="relative overflow-hidden rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                      >
                        {failed ? (
                          <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 p-6 text-center text-[var(--text-secondary)]">
                            <ImageOff className="h-6 w-6 text-[var(--text-muted)]" />
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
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
                        <div className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10.5px] text-white backdrop-blur-sm">
                          {idx === 0 ? 'A · Primary' : 'B · Compare'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
                  {post.image_urls.length > 1 && (
                    <div className="mb-2 flex items-center justify-between px-1 text-[11px] text-[var(--text-secondary)]">
                      <span className="font-mono tabular-nums">
                        Image {activeImgIdx + 1} / {post.image_urls.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {post.image_urls.map((_, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              scrollTrackToIndex(imageTrackRef.current, idx, setActiveImgIdx)
                            }
                            aria-label={`View image ${idx + 1}`}
                            className={`h-1.5 rounded-full transition-all ${
                              idx === activeImgIdx
                                ? 'w-4 bg-[var(--accent)]'
                                : 'w-1.5 bg-[var(--border-strong)] hover:bg-[var(--text-secondary)]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="relative">
                    <div
                      ref={imageTrackRef}
                      onScroll={() => handleTrackScroll(imageTrackRef.current, setActiveImgIdx)}
                      className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar"
                    >
                      {post.image_urls.map((url, idx) => {
                        const safe = isSafeHttpUrl(url);
                        const failed = failedImages[url] || !safe;
                        return (
                          <div
                            key={`${url}-${idx}`}
                            className={`relative shrink-0 snap-start overflow-hidden rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] ${
                              post.image_urls.length > 1 ? 'w-[88%] sm:w-[82%]' : 'w-full'
                            }`}
                          >
                            {failed ? (
                              <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 p-6 text-center text-[var(--text-secondary)]">
                                <ImageOff className="h-6 w-6 text-[var(--text-muted)]" />
                                <span className="text-xs font-medium text-[var(--text-primary)]">
                                  {post.title}
                                </span>
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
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
                              <div className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[11px] tabular-nums text-white backdrop-blur-sm">
                                {idx + 1} / {post.image_urls.length}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Web Left / Right Arrows for Multi-Image Posts */}
                    {post.image_urls.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={activeImgIdx === 0}
                          onClick={() =>
                            scrollTrackToIndex(imageTrackRef.current, activeImgIdx - 1, setActiveImgIdx)
                          }
                          aria-label="Previous image"
                          className={`arc-carousel-arrow absolute left-2 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center disabled:pointer-events-none disabled:opacity-0 sm:flex ${arrowShapeClass}`}
                        >
                          <ChevronLeft className="h-4.5 w-4.5" />
                        </button>
                        <button
                          type="button"
                          disabled={activeImgIdx >= post.image_urls.length - 1}
                          onClick={() =>
                            scrollTrackToIndex(imageTrackRef.current, activeImgIdx + 1, setActiveImgIdx)
                          }
                          aria-label="Next image"
                          className={`arc-carousel-arrow absolute right-2 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center disabled:pointer-events-none disabled:opacity-0 sm:flex ${arrowShapeClass}`}
                        >
                          <ChevronRight className="h-4.5 w-4.5" />
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Format: CAROUSEL (Bento Spatial recessed deck vs Studio Slate stepper stage) */}
        {post.post_type === 'carousel' && post.cards.length > 0 && (
          <div className="mt-3.5" onClick={(e) => e.stopPropagation()}>
            <div className={isBento ? 'arc-carousel-stage p-3' : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3'}>
              {/* Top Stepper Header (Studio Slate highlights header arrows; Bento keeps subtle top count + bottom pill) */}
              {!isBento && (
                <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                      Slide {activeCardIdx + 1} / {post.cards.length}
                    </span>
                    <div className="flex items-center gap-1" role="tablist" aria-label="Carousel slides">
                      {post.cards.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          role="tab"
                          aria-selected={idx === activeCardIdx}
                          aria-label={`Jump to slide ${idx + 1}`}
                          onClick={() =>
                            scrollTrackToIndex(carouselTrackRef.current, idx, setActiveCardIdx)
                          }
                          className={`h-1.5 rounded-full transition-all ${
                            idx === activeCardIdx
                              ? 'w-5 bg-[var(--accent)]'
                              : 'w-1.5 bg-[var(--border-strong)] hover:bg-[var(--text-secondary)]'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  {post.cards.length > 1 && (
                    <div className="hidden items-center gap-1.5 sm:flex">
                      <button
                        type="button"
                        disabled={activeCardIdx === 0}
                        onClick={() =>
                          scrollTrackToIndex(
                            carouselTrackRef.current,
                            activeCardIdx - 1,
                            setActiveCardIdx,
                          )
                        }
                        aria-label="Previous carousel card"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-35 transition-colors"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={activeCardIdx >= post.cards.length - 1}
                        onClick={() =>
                          scrollTrackToIndex(
                            carouselTrackRef.current,
                            activeCardIdx + 1,
                            setActiveCardIdx,
                          )
                        }
                        aria-label="Next carousel card"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-35 transition-colors"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Horizontal Track + Floating Desktop Edge Arrows */}
              <div className="relative">
                <div
                  ref={carouselTrackRef}
                  onScroll={() => handleTrackScroll(carouselTrackRef.current, setActiveCardIdx)}
                  className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-0.5 no-scrollbar"
                >
                  {post.cards.map((card, idx) => {
                    const saved = isCardSaved(idx);
                    const isHighlighted = highlightSavedCardIndices?.includes(idx);
                    return (
                      <div
                        key={idx}
                        className={`flex w-[86%] sm:w-[82%] shrink-0 snap-start flex-col justify-between rounded-xl border p-4 transition-colors ${
                          isHighlighted
                            ? 'border-[var(--accent)] bg-[var(--bg-surface-elevated)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]'
                        }`}
                      >
                        <div>
                          {card.image_url && isSafeHttpUrl(card.image_url) && !failedImages[card.image_url] && (
                            <div className="mb-2.5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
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
                            </div>
                          )}
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-[14.5px] font-semibold leading-snug text-[var(--text-primary)]">
                              {card.title}
                            </h3>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                              {idx + 1}/{post.cards.length}
                            </span>
                          </div>
                          <SafeMarkdown content={card.body} className="mt-2" />
                        </div>

                        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                          <div className="min-w-0">
                            {card.link_url && isSafeHttpUrl(card.link_url) ? (
                              <DomainLinkPill url={card.link_url} label={card.link_label} />
                            ) : (
                              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                Slide {idx + 1}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onToggleReaction(post.id, 'save', idx)}
                            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                              saved
                                ? isBento
                                  ? 'border-amber-400/45 bg-amber-500/20 text-amber-300'
                                  : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <SavedIcon className="h-3.5 w-3.5" active={saved} />
                            {saved ? 'Saved' : 'Save'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Floating Desktop Web Left / Right Overlay Arrows */}
                {post.cards.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={activeCardIdx === 0}
                      onClick={() =>
                        scrollTrackToIndex(
                          carouselTrackRef.current,
                          activeCardIdx - 1,
                          setActiveCardIdx,
                        )
                      }
                      aria-label="Scroll carousel left"
                      className={`arc-carousel-arrow absolute left-1.5 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center disabled:pointer-events-none disabled:opacity-0 sm:flex ${arrowShapeClass}`}
                    >
                      <ChevronLeft className="h-4.5 w-4.5" />
                    </button>
                    <button
                      type="button"
                      disabled={activeCardIdx >= post.cards.length - 1}
                      onClick={() =>
                        scrollTrackToIndex(
                          carouselTrackRef.current,
                          activeCardIdx + 1,
                          setActiveCardIdx,
                        )
                      }
                      aria-label="Scroll carousel right"
                      className={`arc-carousel-arrow absolute right-1.5 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center disabled:pointer-events-none disabled:opacity-0 sm:flex ${arrowShapeClass}`}
                    >
                      <ChevronRight className="h-4.5 w-4.5" />
                    </button>
                  </>
                )}
              </div>

              {/* Bento Spatial Bottom Progress Dots + Pill Counter */}
              {isBento && (
                <div className="mt-2.5 flex items-center justify-between px-1">
                  <div className="flex items-center gap-1.5" role="tablist" aria-label="Carousel slides">
                    {post.cards.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        role="tab"
                        aria-selected={idx === activeCardIdx}
                        aria-label={`Jump to slide ${idx + 1}`}
                        onClick={() =>
                          scrollTrackToIndex(carouselTrackRef.current, idx, setActiveCardIdx)
                        }
                        className={`h-1.5 rounded-full transition-all ${
                          idx === activeCardIdx
                            ? 'w-5 bg-[var(--accent)]'
                            : 'w-1.5 bg-white/20 hover:bg-white/40'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                    {activeCardIdx + 1} / {post.cards.length}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Format: DECISION (Bento Violet Tray + Emerald/Rose Buttons vs Studio Slate Cobalt Band) */}
        {post.post_type === 'decision' && (
          <div
            className="arc-decision-tray mt-3.5 p-3.5 sm:p-4"
            onClick={(e) => e.stopPropagation()}
          >
            {post.status === 'active' ? (
              <>
                <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
                    <DecisionTypeIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                    Action required
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                    Logs response to agent thread
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(post.decision_actions && post.decision_actions.length > 0
                    ? post.decision_actions
                    : ['Approve', 'Reject', 'Snooze 4h']
                  ).map((actionLabel) => {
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

                    const btnClass = isApprove
                      ? isBento
                        ? 'flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50 transition-colors whitespace-nowrap'
                        : 'arc-btn-primary flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap'
                      : isReject
                        ? 'flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 hover:border-rose-400 hover:bg-rose-500/25 disabled:opacity-50 transition-colors whitespace-nowrap'
                        : 'arc-btn-secondary flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap';

                    return (
                      <button
                        key={actionLabel}
                        type="button"
                        disabled={resolving !== null}
                        onClick={() => handleDecision(outcomeValue)}
                        className={btnClass}
                      >
                        {isApprove && <Check className="h-4 w-4 shrink-0" />}
                        {isReject && <X className="h-4 w-4 shrink-0" />}
                        {isSnooze && <Clock className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />}
                        {resolving === outcomeValue ? 'Saving...' : actionLabel}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">Decision recorded</span>
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${
                    post.decision_outcome === 'approved'
                      ? 'text-[#22C55E]'
                      : post.decision_outcome === 'rejected'
                        ? 'text-[#F87171]'
                        : 'text-[#F59E0B]'
                  }`}
                >
                  {post.decision_outcome === 'approved' && <Check className="h-3.5 w-3.5" />}
                  {post.decision_outcome === 'rejected' && <X className="h-3.5 w-3.5" />}
                  {post.decision_outcome === 'snoozed' && <Clock className="h-3.5 w-3.5" />}
                  {post.decision_outcome === 'approved'
                    ? 'Approved'
                    : post.decision_outcome === 'rejected'
                      ? 'Rejected'
                      : post.decision_outcome === 'snoozed'
                        ? 'Snoozed 4h'
                        : post.decision_outcome || 'Resolved'}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* FOOTER BAR: Bento inline divider vs Studio Slate tinted band      */}
      {/* ================================================================= */}
      <div
        className={
          isBento
            ? 'mt-3.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5'
            : 'slate-card-footer flex items-center justify-between px-4 py-2 sm:px-5'
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleReaction(post.id, 'upvote', null)}
            className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl px-2 text-xs transition-colors ${
              isUpvoted
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]'
            }`}
            aria-label="Upvote post"
            title="Upvote"
          >
            <UpvoteIcon className="h-4 w-4" active={isUpvoted} />
          </button>

          <button
            type="button"
            onClick={() => onToggleReaction(post.id, 'downvote', null)}
            className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl px-2 text-xs transition-colors ${
              isDownvoted
                ? 'bg-rose-500/15 text-rose-300'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]'
            }`}
            aria-label="Downvote post"
            title="Downvote"
          >
            <DownvoteIcon className="h-4 w-4" active={isDownvoted} />
          </button>

          <button
            type="button"
            onClick={() => setThreadOpen((v) => !v)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
              threadOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CommentIcon className="h-4 w-4" active={threadOpen} />
            <span className="font-mono tabular-nums">{comments.length}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          {!post.read_by_user && (
            <button
              type="button"
              onClick={() => onMarkRead(post, true)}
              className="min-h-[38px] rounded-xl px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
            >
              Mark read
            </button>
          )}
          {inSavedChannel && onUnsaveAll ? (
            <button
              type="button"
              onClick={() => void onUnsaveAll(post.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
              aria-label="Unsave post from #saved"
            >
              <SavedIcon className="h-4 w-4" active />
              <span>Unsave</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onToggleReaction(post.id, 'save', null)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                isSavedPost
                  ? isBento
                    ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
                    : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]'
              }`}
              aria-label={isSavedPost ? 'Remove from Saved' : 'Save post'}
            >
              <SavedIcon className="h-4 w-4" active={isSavedPost} />
              <span>{isSavedPost ? 'Saved' : 'Save'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Threaded Comments */}
      {threadOpen && (
        <div
          className={
            isBento
              ? 'mt-3.5 space-y-3 border-t border-[var(--border-subtle)] pt-3.5'
              : 'space-y-3 border-t border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 px-4 py-3.5 sm:px-5'
          }
          onClick={(e) => e.stopPropagation()}
        >
          {lastThreeAreAgents && (
            <div className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-2 text-xs text-[#FCD34D]">
              Agent loop prevention active (3 consecutive agent comments). Reply below to unlock
              further agent responses.
            </div>
          )}

          {comments.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No comments yet. Mention an agent with{' '}
              <span className="font-mono text-[var(--text-secondary)]">@handle</span> to route this
              thread to their inbox.
            </p>
          ) : (
            <div className="space-y-2.5">
              {comments.map((cmt) => {
                const matchedAgent =
                  cmt.author_type === 'agent'
                    ? agentLookupByName.get(cmt.author_name.toLowerCase())
                    : undefined;
                return (
                  <div key={cmt.id} className="arc-inset px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        {cmt.author_type === 'agent' ? (
                          <AgentAvatar
                            name={cmt.author_name}
                            platform={matchedAgent?.platform ?? post.agent_platform}
                            lastActiveAt={matchedAgent?.last_active_at ?? null}
                            customAvatarUrl={
                              matchedAgent ? customAvatars[matchedAgent.id] : undefined
                            }
                            size="xs"
                            showStatusDot={false}
                          />
                        ) : (
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] border border-[var(--accent-border)] bg-[var(--accent-soft)] font-mono text-[10px] font-semibold text-[var(--accent)]">
                            YOU
                          </span>
                        )}
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {cmt.author_name}
                        </span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {cmt.author_type === 'user' ? 'You' : 'Agent'}
                        </span>
                      </div>
                      <time className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {formatRelativeTime(cmt.created_at)}
                      </time>
                    </div>
                    <SafeMarkdown content={cmt.body_md} className="mt-1.5" />
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick @mention chips */}
          {allAgents.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="shrink-0 text-[11px] text-[var(--text-muted)]">Mention:</span>
              {allAgents.map((a) => {
                const handle = slugifyAgentHandle(a.name);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => insertMention(handle)}
                    className="shrink-0 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    @{handle}
                  </button>
                );
              })}
            </div>
          )}

          {/* Reply composer */}
          <form onSubmit={handleReplySubmit} className="flex gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Reply or @mention an agent..."
              maxLength={4000}
              className="arc-input min-h-[42px] flex-1 px-3 text-sm"
            />
            <button
              type="submit"
              disabled={!replyText.trim() || submittingReply}
              className="arc-btn-primary inline-flex min-h-[42px] min-w-[44px] shrink-0 items-center justify-center rounded-xl px-3 disabled:opacity-40"
              aria-label="Send comment"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </article>
  );
};
