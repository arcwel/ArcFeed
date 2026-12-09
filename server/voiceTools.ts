import crypto from 'node:crypto';
import { Type, type FunctionDeclaration } from '@google/genai';
import {
  DEFAULT_GEMINI_VOICE_CHANNELS,
  isValidChannel,
  parseMentions,
  slugifyAgentHandle,
  VALID_ID_REGEX,
  type PostPriority,
  type PostRecord,
} from '../shared/types.ts';
import { store } from './store.ts';

export type VoiceToolName =
  | 'read_feed'
  | 'resolve_decision'
  | 'save_post'
  | 'add_comment'
  | 'search_memory';

export type VoiceUiAction =
  | {
      id: string;
      tool: 'read_feed';
      label: string;
      timestamp: string;
    }
  | {
      id: string;
      tool: 'resolve_decision';
      label: string;
      timestamp: string;
      post_id: string;
      outcome: 'approved' | 'rejected' | 'snoozed';
    }
  | {
      id: string;
      tool: 'save_post';
      label: string;
      timestamp: string;
      post_id: string;
      card_index: number | null;
    }
  | {
      id: string;
      tool: 'add_comment';
      label: string;
      timestamp: string;
      post_id: string;
      body_md: string;
    }
  | {
      id: string;
      tool: 'search_memory';
      label: string;
      timestamp: string;
      query: string;
    };

export const VOICE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'read_feed',
    description:
      'Reads recent ArcFeed posts within the user allowed channels and returns a concise structured summary suitable for spoken briefings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        channel: {
          type: Type.STRING,
          description: 'Optional channel filter starting with #, e.g. #priority-triage or #work-projects.',
        },
        priority: {
          type: Type.STRING,
          description: 'Optional priority filter: urgent, normal, or low.',
          enum: ['urgent', 'normal', 'low'],
        },
        unread_only: {
          type: Type.BOOLEAN,
          description: 'When true, return only unread posts.',
        },
      },
    },
  },
  {
    name: 'resolve_decision',
    description:
      'Resolves an active decision card by approving, rejecting, or snoozing it and appending a user decision comment.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        post_id: {
          type: Type.STRING,
          description: 'The ID of the decision post to resolve (from read_feed or search_memory).',
        },
        outcome: {
          type: Type.STRING,
          description: 'Decision outcome: approved, rejected, or snoozed.',
          enum: ['approved', 'rejected', 'snoozed'],
        },
      },
      required: ['post_id', 'outcome'],
    },
  },
  {
    name: 'save_post',
    description:
      'Saves a post or a specific carousel card to the user Saved vault.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        post_id: {
          type: Type.STRING,
          description: 'The ID of the post to save.',
        },
        card_index: {
          type: Type.INTEGER,
          description: 'Optional 0-based carousel card index to save a specific card instead of the whole post.',
        },
      },
      required: ['post_id'],
    },
  },
  {
    name: 'add_comment',
    description:
      'Posts a user comment on a feed post, supporting @mentions such as @Claude, @Gemini, @LocalT3, or @Muse.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        post_id: {
          type: Type.STRING,
          description: 'The ID of the target post.',
        },
        body_md: {
          type: Type.STRING,
          description: 'Comment text, optionally containing @mentions.',
        },
      },
      required: ['post_id', 'body_md'],
    },
  },
  {
    name: 'search_memory',
    description:
      'Searches long-term memory across saved posts, saved carousel cards, and resolved decision threads within allowed channels.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Search keywords or topic.',
        },
      },
      required: ['query'],
    },
  },
];

function shortId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function truncateTitle(title: string, max = 42): string {
  const clean = title.trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function sanitizeAllowedChannels(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_GEMINI_VOICE_CHANNELS];
  }
  const clean = raw
    .filter((ch): ch is string => isValidChannel(ch))
    .slice(0, 20);
  return clean.length > 0 ? Array.from(new Set(clean)) : [...DEFAULT_GEMINI_VOICE_CHANNELS];
}

function findScopedPost(
  posts: PostRecord[],
  allowedSet: Set<string>,
  rawPostId: unknown,
): PostRecord | null {
  if (typeof rawPostId !== 'string' || !rawPostId.trim()) return null;
  const candidate = rawPostId.trim();
  const scoped = posts.filter((p) => allowedSet.has(p.channel) && p.status !== 'dismissed');

  if (VALID_ID_REGEX.test(candidate)) {
    const exact = scoped.find((p) => p.id === candidate);
    if (exact) return exact;
  }

  // Helpful fallback if the voice model passes a title fragment instead of exact post_id
  const needle = candidate.toLowerCase();
  const titleMatches = scoped.filter((p) => p.title.toLowerCase().includes(needle));
  if (titleMatches.length === 1) {
    return titleMatches[0];
  }
  return null;
}

export function executeVoiceTool(
  userId: string,
  authorName: string,
  allowedChannels: string[],
  toolName: string,
  rawArgs: Record<string, unknown>,
): { result: Record<string, unknown>; uiAction?: VoiceUiAction } {
  const ns = store.getUserNamespace(userId);
  const allowedSet = new Set(sanitizeAllowedChannels(allowedChannels));
  const allPosts = Object.values(ns.posts);
  const allComments = Object.values(ns.comments);
  const allReactions = Object.values(ns.reactions);
  const nowIso = new Date().toISOString();

  switch (toolName) {
    case 'read_feed': {
      const channel = typeof rawArgs.channel === 'string' ? rawArgs.channel.trim() : '';
      const priority =
        rawArgs.priority === 'urgent' || rawArgs.priority === 'normal' || rawArgs.priority === 'low'
          ? (rawArgs.priority as PostPriority)
          : null;
      const unreadOnly = Boolean(rawArgs.unread_only);

      if (channel) {
        if (!isValidChannel(channel)) {
          return {
            result: { error: 'Invalid channel slug. Channels must start with #.' },
          };
        }
        if (!allowedSet.has(channel)) {
          return {
            result: {
              error: `Channel ${channel} is excluded from this voice assistant's privacy scope.`,
              allowed_channels: Array.from(allowedSet),
            },
          };
        }
      }

      const matching = allPosts
        .filter((p) => p.status !== 'dismissed' && allowedSet.has(p.channel))
        .filter((p) => (!channel ? true : p.channel === channel))
        .filter((p) => (!priority ? true : p.priority === priority))
        .filter((p) => (!unreadOnly ? true : !p.read_by_user))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, 8);

      const items = matching.map((p) => ({
        post_id: p.id,
        title: p.title,
        channel: p.channel,
        agent_name: p.agent_name,
        post_type: p.post_type,
        priority: p.priority,
        status: p.status,
        decision_outcome: p.decision_outcome,
        unread: !p.read_by_user,
        summary: p.body_md.replace(/\s+/g, ' ').trim().slice(0, 220),
        cards: p.cards.map((c, idx) => ({
          card_index: idx,
          title: c.title,
          summary: c.body.replace(/\s+/g, ' ').trim().slice(0, 120),
        })),
      }));

      const filterLabel = [
        channel || 'Feed',
        priority ? priority : null,
        unreadOnly ? 'unread' : null,
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        result: {
          count: items.length,
          allowed_channels: Array.from(allowedSet),
          posts: items,
        },
        uiAction: {
          id: shortId('va'),
          tool: 'read_feed',
          label: `Read ${items.length} post${items.length === 1 ? '' : 's'} (${filterLabel})`,
          timestamp: nowIso,
        },
      };
    }

    case 'resolve_decision': {
      const outcome = rawArgs.outcome;
      if (outcome !== 'approved' && outcome !== 'rejected' && outcome !== 'snoozed') {
        return {
          result: { error: 'outcome must be "approved", "rejected", or "snoozed".' },
        };
      }

      const post = findScopedPost(allPosts, allowedSet, rawArgs.post_id);
      if (!post) {
        return {
          result: { error: 'Decision post not found within allowed voice channels.' },
        };
      }

      if (post.status !== 'active') {
        return {
          result: {
            already_resolved: true,
            post_id: post.id,
            title: post.title,
            decision_outcome: post.decision_outcome,
          },
        };
      }

      // Optimistically update server store so subsequent voice queries see the resolved state immediately
      ns.posts[post.id] = {
        ...post,
        status: 'resolved',
        decision_outcome: outcome,
        read_by_user: true,
      };

      const labelWord =
        outcome === 'approved' ? 'Approved' : outcome === 'rejected' ? 'Rejected' : 'Snoozed';
      const icon = outcome === 'approved' ? '✓' : outcome === 'rejected' ? '✕' : '⏱';
      const handle = slugifyAgentHandle(post.agent_name);
      const commentBody = `Decision recorded: **${
        outcome === 'snoozed' ? 'Snoozed 4h' : labelWord
      }**${handle ? ` (@${handle})` : ''}.`;

      const commentId = shortId('cmt');
      ns.comments[commentId] = {
        id: commentId,
        post_id: post.id,
        user_id: userId,
        author_type: 'user',
        author_id: userId,
        author_name: authorName || 'You',
        body_md: commentBody,
        mentions: handle ? [handle] : [],
        created_at: nowIso,
      };

      return {
        result: {
          ok: true,
          post_id: post.id,
          title: post.title,
          outcome,
        },
        uiAction: {
          id: shortId('va'),
          tool: 'resolve_decision',
          label: `${icon} ${labelWord} "${truncateTitle(post.title)}"`,
          timestamp: nowIso,
          post_id: post.id,
          outcome,
        },
      };
    }

    case 'save_post': {
      const post = findScopedPost(allPosts, allowedSet, rawArgs.post_id);
      if (!post) {
        return {
          result: { error: 'Post not found within allowed voice channels.' },
        };
      }

      let cardIndex: number | null = null;
      if (rawArgs.card_index !== undefined && rawArgs.card_index !== null) {
        const parsed = Number(rawArgs.card_index);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed >= Math.max(post.cards.length, 1)) {
          return {
            result: {
              error: `Invalid card_index. This post has ${post.cards.length} carousel card(s).`,
            },
          };
        }
        cardIndex = parsed;
      }

      const alreadySaved = allReactions.some(
        (r) => r.post_id === post.id && r.type === 'save' && r.card_index === cardIndex,
      );

      if (!alreadySaved) {
        const rxnId = shortId('rxn');
        ns.reactions[rxnId] = {
          id: rxnId,
          user_id: userId,
          post_id: post.id,
          card_index: cardIndex,
          type: 'save',
          created_at: nowIso,
        };
      }

      const cardLabel =
        cardIndex !== null
          ? `★ Saved Card ${cardIndex + 1} · "${truncateTitle(post.cards[cardIndex]?.title || post.title, 30)}"`
          : `★ Saved "${truncateTitle(post.title)}"`;

      return {
        result: {
          ok: true,
          post_id: post.id,
          title: post.title,
          card_index: cardIndex,
          already_saved: alreadySaved,
        },
        uiAction: {
          id: shortId('va'),
          tool: 'save_post',
          label: cardLabel,
          timestamp: nowIso,
          post_id: post.id,
          card_index: cardIndex,
        },
      };
    }

    case 'add_comment': {
      const post = findScopedPost(allPosts, allowedSet, rawArgs.post_id);
      if (!post) {
        return {
          result: { error: 'Post not found within allowed voice channels.' },
        };
      }

      const bodyMd = typeof rawArgs.body_md === 'string' ? rawArgs.body_md.trim().slice(0, 4000) : '';
      if (!bodyMd) {
        return { result: { error: 'body_md is required and cannot be empty.' } };
      }

      const mentions = parseMentions(bodyMd);
      const commentId = shortId('cmt');
      ns.comments[commentId] = {
        id: commentId,
        post_id: post.id,
        user_id: userId,
        author_type: 'user',
        author_id: userId,
        author_name: authorName || 'You',
        body_md: bodyMd,
        mentions,
        created_at: nowIso,
      };

      const mentionTag = mentions.length > 0 ? ` (${mentions.map((m) => `@${m}`).join(' ')})` : '';
      return {
        result: {
          ok: true,
          post_id: post.id,
          title: post.title,
          mentions,
        },
        uiAction: {
          id: shortId('va'),
          tool: 'add_comment',
          label: `Commented on "${truncateTitle(post.title, 30)}"${mentionTag}`,
          timestamp: nowIso,
          post_id: post.id,
          body_md: bodyMd,
        },
      };
    }

    case 'search_memory': {
      const q = typeof rawArgs.query === 'string' ? rawArgs.query.trim().slice(0, 200) : '';
      if (!q) {
        return { result: { error: 'query is required.' } };
      }

      const terms = q
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.replace(/[^a-z0-9#_-]/g, ''))
        .filter((t) => t.length >= 2);
      const queryLower = q.toLowerCase();

      const commentsByPost = new Map<string, string[]>();
      for (const c of allComments) {
        const list = commentsByPost.get(c.post_id) ?? [];
        list.push(`${c.author_name}: ${c.body_md}`);
        commentsByPost.set(c.post_id, list);
      }

      const savedPostIds = new Set<string>();
      const savedCardKeys = new Set<string>();
      for (const r of allReactions) {
        if (r.type !== 'save') continue;
        if (r.card_index === null) savedPostIds.add(r.post_id);
        else savedCardKeys.add(`${r.post_id}:${r.card_index}`);
      }

      const scoreText = (text: string): number => {
        const hay = text.toLowerCase();
        let score = hay.includes(queryLower) ? 10 : 0;
        for (const t of terms) {
          if (hay.includes(t)) score += 3;
        }
        return score;
      };

      const hits: Array<{
        score: number;
        kind: 'saved_post' | 'saved_card' | 'resolved_decision';
        post_id: string;
        channel: string;
        title: string;
        snippet: string;
        outcome?: string | null;
        card_index?: number;
      }> = [];

      for (const post of allPosts) {
        if (!allowedSet.has(post.channel)) continue;
        const threadText = (commentsByPost.get(post.id) ?? []).join(' ');

        if (savedPostIds.has(post.id)) {
          const s = scoreText(`${post.title} ${post.body_md} ${post.channel} ${threadText}`);
          if (s > 0) {
            hits.push({
              score: s,
              kind: 'saved_post',
              post_id: post.id,
              channel: post.channel,
              title: post.title,
              snippet: post.body_md.replace(/\s+/g, ' ').trim().slice(0, 180),
            });
          }
        }

        post.cards.forEach((card, idx) => {
          if (!savedCardKeys.has(`${post.id}:${idx}`)) return;
          const s = scoreText(`${card.title} ${card.body} ${post.title} ${post.channel}`);
          if (s > 0) {
            hits.push({
              score: s + 1,
              kind: 'saved_card',
              post_id: post.id,
              channel: post.channel,
              title: `${card.title} (Card ${idx + 1} of ${post.title})`,
              snippet: card.body.replace(/\s+/g, ' ').trim().slice(0, 180),
              card_index: idx,
            });
          }
        });

        if (post.post_type === 'decision' && post.status === 'resolved') {
          const s = scoreText(
            `${post.title} ${post.body_md} ${post.decision_outcome ?? ''} ${threadText}`,
          );
          if (s > 0) {
            hits.push({
              score: s,
              kind: 'resolved_decision',
              post_id: post.id,
              channel: post.channel,
              title: post.title,
              outcome: post.decision_outcome,
              snippet: post.body_md.replace(/\s+/g, ' ').trim().slice(0, 180),
            });
          }
        }
      }

      hits.sort((a, b) => b.score - a.score);
      const top = hits.slice(0, 6).map(({ score: _score, ...rest }) => rest);

      return {
        result: {
          query: q,
          count: top.length,
          allowed_channels: Array.from(allowedSet),
          results: top,
        },
        uiAction: {
          id: shortId('va'),
          tool: 'search_memory',
          label: `Searched memory: "${truncateTitle(q, 28)}" (${top.length})`,
          timestamp: nowIso,
          query: q,
        },
      };
    }

    default:
      return {
        result: { error: `Unknown voice tool: ${toolName}` },
      };
  }
}
