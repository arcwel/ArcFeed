import React, { useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  Clock,
  ImageOff,
  MessageSquare,
  Send,
  ThumbsDown,
  ThumbsUp,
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
import { AgentAvatar, formatRelativeTime } from './AgentAvatar';
import { DomainLinkPill, SafeMarkdown } from './SafeMarkdown';

interface PostCardProps {
  post: PostRecord;
  agent: AgentRecord | undefined;
  comments: CommentRecord[];
  reactions: ReactionRecord[];
  allAgents: AgentRecord[];
  onResolveDecision: (post: PostRecord, outcome: 'approved' | 'rejected' | 'snoozed') => Promise<void>;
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
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  agent,
  comments,
  reactions,
  allAgents,
  onResolveDecision,
  onDismissPost,
  onMarkRead,
  onAddComment,
  onToggleReaction,
  onFilterChannel,
  onFilterAgent,
  highlightSavedCardIndices,
}) => {
  const [threadOpen, setThreadOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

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

  const handleDecision = async (outcome: 'approved' | 'rejected' | 'snoozed') => {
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

  return (
    <article
      className="rounded-xl border border-[#356CF6] bg-[#141414] p-4 transition-colors"
      onClick={() => {
        if (!post.read_by_user) {
          onMarkRead(post, true);
        }
      }}
    >
      {/* Header metadata line: clean unboxed typography with separators */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFilterAgent?.(post.agent_id);
            }}
            className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[#356CF6]"
            title={`Filter by ${post.agent_name}`}
          >
            <AgentAvatar
              name={post.agent_name}
              platform={post.agent_platform}
              lastActiveAt={agent?.last_active_at ?? null}
              size="sm"
            />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterAgent?.(post.agent_id);
                }}
                className="font-semibold text-[#F5F5F5] hover:underline truncate max-w-[160px]"
              >
                {post.agent_name}
              </button>
              <span className="text-[#525252]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilterChannel?.(post.channel);
                }}
                className="font-mono text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors"
              >
                {post.channel}
              </button>
              <span className="text-[#525252]" aria-hidden="true">
                ·
              </span>
              <time
                dateTime={post.created_at}
                className="font-mono tabular-nums text-[#A3A3A3]"
              >
                {formatRelativeTime(post.created_at)}
              </time>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#A3A3A3]">
              <span className="capitalize">{post.post_type}</span>
              {post.source_app && (
                <>
                  <span className="text-[#525252]" aria-hidden="true">
                    /
                  </span>
                  <span>{post.source_app}</span>
                </>
              )}
              {post.priority === 'urgent' && (
                <>
                  <span className="text-[#525252]" aria-hidden="true">
                    /
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#EF4444]">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    Urgent
                  </span>
                </>
              )}
              {post.priority === 'low' && (
                <>
                  <span className="text-[#525252]" aria-hidden="true">
                    /
                  </span>
                  <span>Low priority</span>
                </>
              )}
              {!post.read_by_user && (
                <>
                  <span className="text-[#525252]" aria-hidden="true">
                    /
                  </span>
                  <span className="font-medium text-[#356CF6]">Unread</span>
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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#737373] hover:bg-[#1F1F1F] hover:text-[#F5F5F5] transition-colors"
            title="Dismiss post"
            aria-label="Dismiss post"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Headline */}
      <h2 className="mt-3 text-[15px] font-semibold leading-snug text-[#F5F5F5] text-balance">
        {post.title}
      </h2>

      {/* Markdown body with sanitized domain pills */}
      {post.body_md && <SafeMarkdown content={post.body_md} className="mt-1.5" />}

      {/* Format: IMAGE (side-by-side horizontal swipe when multiple URLs) */}
      {post.post_type === 'image' && post.image_urls.length > 0 && (
        <div className="mt-3">
          <div
            className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-1 no-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            {post.image_urls.map((url, idx) => {
              const safe = isSafeHttpUrl(url);
              const failed = failedImages[url] || !safe;
              return (
                <div
                  key={`${url}-${idx}`}
                  className={`relative shrink-0 snap-start overflow-hidden rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] ${
                    post.image_urls.length > 1 ? 'w-[86%] sm:w-[78%]' : 'w-full'
                  }`}
                >
                  {failed ? (
                    <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 p-6 text-center text-[#A3A3A3]">
                      <ImageOff className="h-6 w-6 text-[#525252]" />
                      <span className="text-xs font-medium text-[#D4D4D4]">{post.title}</span>
                      <span className="font-mono text-[11px] text-[#737373]">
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
                    <div className="absolute bottom-2 right-2 rounded bg-[#0A0A0A]/85 px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#F5F5F5]">
                      {idx + 1} / {post.image_urls.length}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Format: CAROUSEL (inline horizontal swipeable deck of 2–10 cards, each with individual Save button) */}
      {post.post_type === 'carousel' && post.cards.length > 0 && (
        <div className="mt-3" onClick={(e) => e.stopPropagation()}>
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#A3A3A3]">
            <span>Swipe deck</span>
            <span className="font-mono tabular-nums">{post.cards.length} cards</span>
          </div>
          <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 no-scrollbar">
            {post.cards.map((card, idx) => {
              const saved = isCardSaved(idx);
              const isHighlighted = highlightSavedCardIndices?.includes(idx);
              return (
                <div
                  key={idx}
                  className={`flex w-[84%] sm:w-[76%] shrink-0 snap-start flex-col justify-between rounded-lg border bg-[#0A0A0A] p-3.5 ${
                    isHighlighted ? 'border-[#356CF6]' : 'border-[#2A2A2A]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#F5F5F5] leading-snug">
                        {card.title}
                      </h3>
                      <span className="font-mono text-[11px] tabular-nums text-[#737373] shrink-0">
                        {idx + 1}/{post.cards.length}
                      </span>
                    </div>
                    <SafeMarkdown content={card.body} className="mt-1.5" />
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#1F1F1F] pt-2.5">
                    <div className="min-w-0">
                      {card.link_url && isSafeHttpUrl(card.link_url) ? (
                        <DomainLinkPill url={card.link_url} label={card.link_label} />
                      ) : (
                        <span className="text-[11px] text-[#737373]">Card {idx + 1}</span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleReaction(post.id, 'save', idx)}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        saved
                          ? 'border-[#356CF6] bg-[#356CF6] text-white'
                          : 'border-[#2E2E2E] bg-[#141414] text-[#D4D4D4] hover:border-[#356CF6] hover:text-white'
                      }`}
                    >
                      <Bookmark className="h-3.5 w-3.5" fill={saved ? 'currentColor' : 'none'} />
                      {saved ? 'Saved' : 'Save'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Format: DECISION (Approve / Reject / Snooze 4h -> resolves post + appends user comment) */}
      {post.post_type === 'decision' && (
        <div
          className="mt-3 border-t border-[#242424] pt-3"
          onClick={(e) => e.stopPropagation()}
        >
          {post.status === 'active' ? (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={resolving !== null}
                onClick={() => handleDecision('approved')}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#356CF6] px-3 py-2 text-xs font-semibold text-white hover:bg-[#2958D8] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Check className="h-4 w-4 shrink-0" />
                {resolving === 'approved' ? 'Saving...' : 'Approve'}
              </button>
              <button
                type="button"
                disabled={resolving !== null}
                onClick={() => handleDecision('rejected')}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#EF4444]/80 bg-[#0A0A0A] px-3 py-2 text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444] hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <X className="h-4 w-4 shrink-0" />
                {resolving === 'rejected' ? 'Saving...' : 'Reject'}
              </button>
              <button
                type="button"
                disabled={resolving !== null}
                onClick={() => handleDecision('snoozed')}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#3F3F46] bg-[#0A0A0A] px-3 py-2 text-xs font-semibold text-[#E5E5E5] hover:border-[#F5F5F5] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Clock className="h-4 w-4 shrink-0" />
                {resolving === 'snoozed' ? 'Saving...' : 'Snooze 4h'}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#A3A3A3]">Decision recorded</span>
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  post.decision_outcome === 'approved'
                    ? 'text-[#22C55E]'
                    : post.decision_outcome === 'rejected'
                      ? 'text-[#EF4444]'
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
                      : 'Resolved'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Action Footer Bar */}
      <div
        className="mt-3 flex items-center justify-between border-t border-[#222222] pt-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleReaction(post.id, 'upvote', null)}
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-lg px-2 text-xs transition-colors ${
              isUpvoted
                ? 'text-[#356CF6]'
                : 'text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5]'
            }`}
            aria-label="Upvote post"
          >
            <ThumbsUp className="h-4 w-4" fill={isUpvoted ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={() => onToggleReaction(post.id, 'downvote', null)}
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-lg px-2 text-xs transition-colors ${
              isDownvoted
                ? 'text-[#EF4444]'
                : 'text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5]'
            }`}
            aria-label="Downvote post"
          >
            <ThumbsDown className="h-4 w-4" fill={isDownvoted ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={() => setThreadOpen((v) => !v)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
              threadOpen
                ? 'text-[#356CF6]'
                : 'text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5]'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span className="font-mono tabular-nums">{comments.length}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          {!post.read_by_user && (
            <button
              type="button"
              onClick={() => onMarkRead(post, true)}
              className="min-h-[40px] rounded-lg px-2.5 text-xs font-medium text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5] transition-colors whitespace-nowrap"
            >
              Mark read
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleReaction(post.id, 'save', null)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              isSavedPost
                ? 'text-[#356CF6]'
                : 'text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5]'
            }`}
            aria-label={isSavedPost ? 'Remove from Saved' : 'Save post'}
          >
            <Bookmark className="h-4 w-4" fill={isSavedPost ? 'currentColor' : 'none'} />
            <span>{isSavedPost ? 'Saved' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* Inline Threaded Comments */}
      {threadOpen && (
        <div
          className="mt-3 space-y-3 border-t border-[#242424] pt-3"
          onClick={(e) => e.stopPropagation()}
        >
          {lastThreeAreAgents && (
            <div className="rounded-lg border border-[#F59E0B]/60 bg-[#0A0A0A] px-3 py-2 text-xs text-[#FCD34D]">
              Agent loop prevention active (3 consecutive agent comments). Reply below to unlock
              further agent responses.
            </div>
          )}

          {comments.length === 0 ? (
            <p className="text-xs text-[#737373]">
              No comments yet. Mention an agent with <span className="font-mono">@handle</span> to
              route this thread to their inbox.
            </p>
          ) : (
            <div className="space-y-2.5">
              {comments.map((cmt) => (
                <div
                  key={cmt.id}
                  className="rounded-lg border border-[#242424] bg-[#0A0A0A] px-3 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[#F5F5F5] truncate">
                        {cmt.author_name}
                      </span>
                      <span className="text-[#525252]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[11px] text-[#A3A3A3]">
                        {cmt.author_type === 'user' ? 'You' : 'Agent'}
                      </span>
                    </div>
                    <time className="font-mono text-[11px] tabular-nums text-[#737373] shrink-0">
                      {formatRelativeTime(cmt.created_at)}
                    </time>
                  </div>
                  <SafeMarkdown content={cmt.body_md} className="mt-1" />
                </div>
              ))}
            </div>
          )}

          {/* Quick @mention chips */}
          {allAgents.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-[11px] text-[#737373] shrink-0">Mention:</span>
              {allAgents.map((a) => {
                const handle = slugifyAgentHandle(a.name);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => insertMention(handle)}
                    className="rounded border border-[#2A2A2A] bg-[#0A0A0A] px-2 py-0.5 font-mono text-[11px] text-[#A3A3A3] hover:border-[#356CF6] hover:text-[#F5F5F5] transition-colors whitespace-nowrap shrink-0"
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
              className="min-h-[42px] flex-1 rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#356CF6] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!replyText.trim() || submittingReply}
              className="inline-flex min-h-[42px] min-w-[44px] items-center justify-center rounded-lg bg-[#356CF6] px-3 text-white hover:bg-[#2958D8] disabled:opacity-40 transition-colors shrink-0"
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
