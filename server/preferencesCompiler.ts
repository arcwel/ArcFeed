import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { CommentRecord, PostRecord, ReactionRecord } from '../shared/types.ts';
import { ApiError } from './controller.ts';
import { store } from './store.ts';

export interface CompilePreferencesInput {
  posts?: PostRecord[];
  comments?: CommentRecord[];
  reactions?: ReactionRecord[];
}

export interface CompilePreferencesResult {
  compiled_preferences: string;
  signal_counts: {
    saved_posts: number;
    saved_cards: number;
    upvotes: number;
    downvotes: number;
    comments: number;
  };
  compiled_at: string;
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function sortNewest<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export async function compileUserPreferences(
  userId: string,
  snapshot?: CompilePreferencesInput,
): Promise<CompilePreferencesResult> {
  const ns = store.getUserNamespace(userId);

  // Merge fresh client snapshot into server store if provided (strictly scoped by userId)
  if (snapshot && (snapshot.posts || snapshot.comments || snapshot.reactions)) {
    store.syncUserSnapshot(userId, {
      posts: Array.isArray(snapshot.posts) ? snapshot.posts : undefined,
      comments: Array.isArray(snapshot.comments) ? snapshot.comments : undefined,
      reactions: Array.isArray(snapshot.reactions) ? snapshot.reactions : undefined,
    });
  }

  const postsById = ns.posts;
  const reactions = sortNewest(
    Object.values(ns.reactions).filter((r) => r.user_id === userId),
  );
  const userComments = sortNewest(
    Object.values(ns.comments).filter(
      (c) => c.user_id === userId && c.author_type === 'user',
    ),
  );

  const savedPostLines: string[] = [];
  const savedCardLines: string[] = [];
  const upvoteLines: string[] = [];
  const downvoteLines: string[] = [];

  for (const r of reactions) {
    const post = postsById[r.post_id];
    if (!post) continue;

    if (r.type === 'save' && r.card_index === null) {
      if (savedPostLines.length < 20) {
        savedPostLines.push(
          `- [${post.channel} | ${post.post_type} | ${post.agent_name}] ${truncateText(post.title, 120)} — ${truncateText(post.body_md, 160)}`,
        );
      }
    } else if (r.type === 'save' && r.card_index !== null) {
      const card = post.cards[r.card_index];
      if (card && savedCardLines.length < 20) {
        savedCardLines.push(
          `- [${post.channel} | carousel card from "${truncateText(post.title, 80)}"] ${truncateText(card.title, 100)} — ${truncateText(card.body, 160)}`,
        );
      }
    } else if (r.type === 'upvote' && upvoteLines.length < 20) {
      upvoteLines.push(
        `- [${post.channel} | ${post.post_type}] ${truncateText(post.title, 120)} — ${truncateText(post.body_md, 140)}`,
      );
    } else if (r.type === 'downvote' && downvoteLines.length < 20) {
      downvoteLines.push(
        `- [${post.channel} | ${post.post_type}] ${truncateText(post.title, 120)} — ${truncateText(post.body_md, 140)}`,
      );
    }
  }

  const commentLines: string[] = [];
  for (const c of userComments.slice(0, 25)) {
    const post = postsById[c.post_id];
    const context = post
      ? `[${post.channel} | on "${truncateText(post.title, 90)}"]`
      : '[thread comment]';
    commentLines.push(`- ${context} "${truncateText(c.body_md, 200)}"`);
  }

  const signalCounts = {
    saved_posts: savedPostLines.length,
    saved_cards: savedCardLines.length,
    upvotes: upvoteLines.length,
    downvotes: downvoteLines.length,
    comments: commentLines.length,
  };

  const totalSignals =
    signalCounts.saved_posts +
    signalCounts.saved_cards +
    signalCounts.upvotes +
    signalCounts.downvotes +
    signalCounts.comments;

  if (totalSignals === 0) {
    throw new ApiError(
      400,
      'No recent saves, upvotes, downvotes, or comments found yet. Interact with a few posts first, then refresh preferences.',
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new ApiError(
      503,
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in AI Studio Secrets to compile preferences.',
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const promptSections: string[] = [
    'Compile a concise preference profile for connected AI agents based on this user’s recent ArcFeed engagement.',
    '',
  ];

  if (ns.profile?.global_instructions) {
    promptSections.push(
      `Existing global_instructions (context only, do not repeat verbatim):\n${truncateText(ns.profile.global_instructions, 600)}`,
      '',
    );
  }
  if (savedPostLines.length > 0) {
    promptSections.push(`Saved Posts (${savedPostLines.length}):\n${savedPostLines.join('\n')}`, '');
  }
  if (savedCardLines.length > 0) {
    promptSections.push(
      `Saved Carousel Cards (${savedCardLines.length}):\n${savedCardLines.join('\n')}`,
      '',
    );
  }
  if (upvoteLines.length > 0) {
    promptSections.push(`Upvoted Posts (${upvoteLines.length}):\n${upvoteLines.join('\n')}`, '');
  }
  if (downvoteLines.length > 0) {
    promptSections.push(`Downvoted Posts (${downvoteLines.length}):\n${downvoteLines.join('\n')}`, '');
  }
  if (commentLines.length > 0) {
    promptSections.push(
      `Recent User Comments & Decisions (${commentLines.length}):\n${commentLines.join('\n')}`,
      '',
    );
  }

  let compiledText = '';
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptSections.join('\n'),
      config: {
        systemInstruction:
          'You distill a user’s private feed engagement (saved posts, saved carousel cards, upvotes, downvotes, and comments) into a single, crisp `compiled_preferences` briefing string for AI agents calling `get_feed_preferences`. Output plain text (no markdown code fences, no preamble). Keep it under 900 characters in 3 to 5 tight, actionable directive lines covering: (1) high-signal topics & channels valued, (2) preferred post formats & level of detail, (3) patterns to avoid or tone/style feedback inferred from downvotes and comments. Stay strictly grounded in the provided signals; never invent facts.',
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });
    compiledText = (response.text ?? '').trim();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini request failed.';
    console.error('[PreferencesCompiler] Gemini error:', err);
    throw new ApiError(502, `Failed to compile preferences via Gemini: ${message}`);
  }

  if (!compiledText) {
    throw new ApiError(502, 'Gemini returned an empty preference summary. Please try again.');
  }

  const trimmedCompiled = compiledText.slice(0, 3500);
  const compiledAt = new Date().toISOString();

  // Immediately update the in-memory/persisted server profile so get_feed_preferences reflects it at once
  if (ns.profile) {
    ns.profile = {
      ...ns.profile,
      compiled_preferences: trimmedCompiled,
    };
    store.syncUserSnapshot(userId, { profile: ns.profile });
  }

  return {
    compiled_preferences: trimmedCompiled,
    signal_counts: signalCounts,
    compiled_at: compiledAt,
  };
}
