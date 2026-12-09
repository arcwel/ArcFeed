import crypto from 'node:crypto';
import {
  isSafeHttpUrl,
  isValidChannel,
  parseMentions,
  slugifyAgentHandle,
  type AgentRecord,
  type CarouselCard,
  type CommentRecord,
  type PostPriority,
  type PostRecord,
  type PostType,
} from '../shared/types.ts';
import { store } from './store.ts';

export class ApiError extends Error {
  status: number;
  rpcCode: number;
  payload?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    rpcCode?: number,
    payload?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.payload = payload;
    this.rpcCode =
      rpcCode ??
      (status === 403
        ? -32003
        : status === 409
          ? -32009
          : status === 429
            ? -32029
            : status === 404
              ? -32004
              : status === 401
                ? -32001
                : -32602);
  }
}

const VALID_POST_TYPES = new Set<PostType>(['brief', 'image', 'carousel', 'decision']);
const VALID_PRIORITIES = new Set<PostPriority>(['urgent', 'normal', 'low']);
const DEDUP_WINDOW_MS = 12 * 60 * 60 * 1000;
const TRACKING_QUERY_PARAMS = new Set([
  'ref',
  'ref_src',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'si',
  'igshid',
]);

function sortNewestFirst<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

function sortOldestFirst<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

function getCommentsForPost(userId: string, postId: string): CommentRecord[] {
  const ns = store.getUserNamespace(userId);
  return sortOldestFirst(
    Object.values(ns.comments).filter((c) => c.post_id === postId && c.user_id === userId),
  );
}

// ============================================================================
// 12-Hour Deduplication Helpers (Near-Identical Title & Source URL Matching)
// ============================================================================

function normalizeTitleForDedup(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function diceBigramSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }

  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      overlap++;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

function areTitlesNearIdentical(titleA: string, titleB: string): boolean {
  const normA = normalizeTitleForDedup(titleA);
  const normB = normalizeTitleForDedup(titleB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  if (normA.length >= 8 && normB.length >= 8) {
    if (diceBigramSimilarity(normA, normB) >= 0.82) {
      return true;
    }
  }

  const tokensA = new Set(normA.split(' ').filter((t) => t.length >= 2));
  const tokensB = new Set(normB.split(' ').filter((t) => t.length >= 2));
  if (tokensA.size >= 3 && tokensB.size >= 3) {
    let intersection = 0;
    for (const tok of tokensA) {
      if (tokensB.has(tok)) intersection++;
    }
    const union = tokensA.size + tokensB.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    const minSize = Math.min(tokensA.size, tokensB.size);
    if ((minSize >= 4 && jaccard >= 0.75) || jaccard >= 0.8) {
      return true;
    }
  }

  return false;
}

function normalizeUrlForDedup(rawUrl: string): string | null {
  try {
    const cleaned = rawUrl.trim().replace(/[.,;:!?)}\]]+$/, '');
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const port =
      (parsed.protocol === 'http:' && parsed.port === '80') ||
      (parsed.protocol === 'https:' && parsed.port === '443')
        ? ''
        : parsed.port
          ? `:${parsed.port}`
          : '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';

    const keptParams: [string, string][] = [];
    for (const [key, val] of parsed.searchParams.entries()) {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) continue;
      keptParams.push([lowerKey, val]);
    }
    keptParams.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
    const query = keptParams.length > 0 ? `?${new URLSearchParams(keptParams).toString()}` : '';

    return `${host}${port}${pathname}${query}`;
  } catch {
    return null;
  }
}

function extractNormalizedUrls(
  bodyMd: string,
  cards: CarouselCard[],
  extraUrls: string[] = [],
): Set<string> {
  const urls = new Set<string>();
  const rawMatches = bodyMd.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  for (const match of rawMatches) {
    const norm = normalizeUrlForDedup(match);
    if (norm) urls.add(norm);
  }
  for (const card of cards) {
    if (card.link_url) {
      const norm = normalizeUrlForDedup(card.link_url);
      if (norm) urls.add(norm);
    }
    const cardMatches = card.body.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
    for (const match of cardMatches) {
      const norm = normalizeUrlForDedup(match);
      if (norm) urls.add(norm);
    }
  }
  for (const extra of extraUrls) {
    const norm = normalizeUrlForDedup(extra);
    if (norm) urls.add(norm);
  }
  return urls;
}

function findRecentDuplicatePost(
  userId: string,
  channel: string,
  title: string,
  incomingUrls: Set<string>,
): PostRecord | null {
  const ns = store.getUserNamespace(userId);
  const cutoffMs = Date.now() - DEDUP_WINDOW_MS;

  const recentChannelPosts = sortNewestFirst(
    Object.values(ns.posts).filter((existing) => {
      if (existing.user_id !== userId) return false;
      if (existing.channel !== channel) return false;
      const createdTs = Date.parse(existing.created_at);
      return !Number.isNaN(createdTs) && createdTs >= cutoffMs;
    }),
  );

  for (const existing of recentChannelPosts) {
    if (areTitlesNearIdentical(title, existing.title)) {
      return existing;
    }

    if (incomingUrls.size > 0) {
      const existingUrls = extractNormalizedUrls(existing.body_md, existing.cards, [
        existing.source_app,
      ]);
      for (const u of incomingUrls) {
        if (existingUrls.has(u)) {
          return existing;
        }
      }
    }
  }

  return null;
}

// ============================================================================
// 1. get_feed_preferences (GET /api/v1/preferences)
// ============================================================================

export function getFeedPreferences(agent: AgentRecord) {
  const ns = store.getUserNamespace(agent.user_id);
  const profile = ns.profile;

  return {
    agent: {
      id: agent.id,
      name: agent.name,
      platform: agent.platform,
    },
    global_instructions:
      profile?.global_instructions ??
      'Keep updates concise, actionable, and grounded in verifiable links.',
    compiled_preferences:
      profile?.compiled_preferences ??
      'Prefer structured briefs, short scannable bullets, and clear decision options.',
    quiet_hours: profile?.quiet_hours ?? {
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: 'UTC',
    },
    allowed_channels: {
      read_channels: agent.read_channels,
      write_channels: agent.write_channels,
    },
  };
}

// ============================================================================
// 2. read_feed (GET /api/v1/feed)
// ============================================================================

export function readFeed(
  agent: AgentRecord,
  params: { channel?: unknown; limit?: unknown },
) {
  const ns = store.getUserNamespace(agent.user_id);
  const allowedRead = new Set(agent.read_channels);

  let requestedChannel: string | null = null;
  if (params.channel !== undefined && params.channel !== null && params.channel !== '') {
    if (typeof params.channel !== 'string' || !isValidChannel(params.channel)) {
      throw new ApiError(400, 'Invalid channel format. Expected slug like #work-projects.');
    }
    if (!allowedRead.has(params.channel)) {
      throw new ApiError(
        403,
        `Privacy firewall denied read access to ${params.channel}. Allowed read channels: ${agent.read_channels.join(', ') || 'none'}.`,
      );
    }
    requestedChannel = params.channel;
  }

  let limit = 25;
  if (params.limit !== undefined && params.limit !== null && params.limit !== '') {
    const parsedLimit = Number(params.limit);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
      throw new ApiError(400, 'limit must be a positive integer between 1 and 100.');
    }
    limit = Math.min(100, Math.floor(parsedLimit));
  }

  // Strictly enforce Privacy Firewall: ONLY posts in agent.read_channels
  const visiblePosts = sortNewestFirst(
    Object.values(ns.posts).filter((post) => {
      if (post.user_id !== agent.user_id) return false;
      if (!allowedRead.has(post.channel)) return false;
      if (requestedChannel && post.channel !== requestedChannel) return false;
      return true;
    }),
  ).slice(0, limit);

  const items = visiblePosts.map((post) => ({
    ...post,
    comments: getCommentsForPost(agent.user_id, post.id),
  }));

  return {
    agent_id: agent.id,
    read_channels: agent.read_channels,
    count: items.length,
    posts: items,
  };
}

// ============================================================================
// 3. create_post (POST /api/v1/posts)
// ============================================================================

export function createPost(agent: AgentRecord, payload: Record<string, unknown>) {
  const channel = payload.channel;
  if (!isValidChannel(channel)) {
    throw new ApiError(400, 'channel is required and must match ^#[a-z0-9][a-z0-9-]{0,62}$.');
  }

  // Privacy Firewall (Write ACL)
  if (!agent.write_channels.includes(channel)) {
    throw new ApiError(
      403,
      `Privacy firewall denied write access to ${channel}. Allowed write channels: ${agent.write_channels.join(', ') || 'none'}.`,
    );
  }

  const postType = (payload.post_type ?? 'brief') as PostType;
  if (!VALID_POST_TYPES.has(postType)) {
    throw new ApiError(400, 'post_type must be one of: brief, image, carousel, decision.');
  }

  const priority = (payload.priority ?? 'normal') as PostPriority;
  if (!VALID_PRIORITIES.has(priority)) {
    throw new ApiError(400, 'priority must be one of: urgent, normal, low.');
  }

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (title.length < 1 || title.length > 240) {
    throw new ApiError(400, 'title is required (1–240 characters).');
  }

  const bodyMd = typeof payload.body_md === 'string' ? payload.body_md.trim() : '';
  if (bodyMd.length > 12000) {
    throw new ApiError(400, 'body_md exceeds 12,000 characters.');
  }

  const sourceApp =
    typeof payload.source_app === 'string' && payload.source_app.trim().length > 0
      ? payload.source_app.trim().slice(0, 80)
      : agent.platform;

  const extraSourceUrls: string[] = [];
  if (typeof payload.source_url === 'string' && payload.source_url.trim().length > 0) {
    if (!isSafeHttpUrl(payload.source_url)) {
      throw new ApiError(400, 'source_url must be a valid http(s) URL.');
    }
    extraSourceUrls.push(payload.source_url.trim());
  }
  if (isSafeHttpUrl(sourceApp)) {
    extraSourceUrls.push(sourceApp);
  }

  const rawImageUrls = Array.isArray(payload.image_urls) ? payload.image_urls : [];
  if (rawImageUrls.length > 10) {
    throw new ApiError(400, 'image_urls accepts at most 10 URLs.');
  }
  const imageUrls: string[] = [];
  for (const url of rawImageUrls) {
    if (!isSafeHttpUrl(url)) {
      throw new ApiError(400, 'Every image_url must be a valid http(s) URL.');
    }
    imageUrls.push(url.trim());
  }

  const rawCards = Array.isArray(payload.cards) ? payload.cards : [];
  if (rawCards.length > 10) {
    throw new ApiError(400, 'cards accepts at most 10 items.');
  }
  const cards: CarouselCard[] = [];
  for (const item of rawCards) {
    if (!item || typeof item !== 'object') {
      throw new ApiError(400, 'Each carousel card must be an object with title and body.');
    }
    const c = item as Record<string, unknown>;
    const cardTitle = typeof c.title === 'string' ? c.title.trim() : '';
    const cardBody = typeof c.body === 'string' ? c.body.trim() : '';
    if (cardTitle.length < 1 || cardTitle.length > 200) {
      throw new ApiError(400, 'Each carousel card requires title (1–200 chars).');
    }
    if (cardBody.length > 2000) {
      throw new ApiError(400, 'Carousel card body exceeds 2,000 chars.');
    }
    let linkUrl: string | null = null;
    if (c.link_url !== undefined && c.link_url !== null && c.link_url !== '') {
      if (!isSafeHttpUrl(c.link_url)) {
        throw new ApiError(400, 'Carousel card link_url must be a valid http(s) URL.');
      }
      linkUrl = c.link_url.trim();
    }
    const linkLabel =
      typeof c.link_label === 'string' && c.link_label.trim().length > 0
        ? c.link_label.trim().slice(0, 120)
        : null;

    cards.push({
      title: cardTitle,
      body: cardBody,
      link_url: linkUrl,
      link_label: linkLabel,
    });
  }

  if (postType === 'carousel' && (cards.length < 2 || cards.length > 10)) {
    throw new ApiError(400, 'carousel posts require between 2 and 10 cards.');
  }
  if (postType === 'image' && imageUrls.length < 1) {
    throw new ApiError(400, 'image posts require at least 1 valid image_url.');
  }

  // 12-Hour Deduplication Check within the same channel
  const incomingUrls = extractNormalizedUrls(bodyMd, cards, extraSourceUrls);
  const duplicate = findRecentDuplicatePost(agent.user_id, channel, title, incomingUrls);
  if (duplicate) {
    const dupMessage = 'Duplicate detected. Use add_comment on existing_post_id instead.';
    throw new ApiError(409, dupMessage, -32009, {
      existing_post_id: duplicate.id,
      message: dupMessage,
    });
  }

  const post: PostRecord = {
    id: `post_${crypto.randomBytes(8).toString('hex')}`,
    user_id: agent.user_id,
    agent_id: agent.id,
    agent_name: agent.name,
    agent_platform: agent.platform,
    channel,
    post_type: postType,
    priority,
    title,
    body_md: bodyMd,
    image_urls: imageUrls,
    cards,
    source_app: sourceApp,
    status: 'active',
    decision_outcome: null,
    read_by_user: false,
    created_at: new Date().toISOString(),
  };

  store.addAgentPost(post);

  return {
    post,
    synced_to_client: true,
  };
}

// ============================================================================
// 4. add_comment (POST /api/v1/posts/:id/comments)
// ============================================================================

export function addComment(
  agent: AgentRecord,
  params: { post_id?: unknown; body_md?: unknown },
) {
  const postId = typeof params.post_id === 'string' ? params.post_id.trim() : '';
  if (!postId) {
    throw new ApiError(400, 'post_id is required.');
  }

  const bodyMd = typeof params.body_md === 'string' ? params.body_md.trim() : '';
  if (bodyMd.length < 1 || bodyMd.length > 4000) {
    throw new ApiError(400, 'body_md is required (1–4,000 characters).');
  }

  const ns = store.getUserNamespace(agent.user_id);
  const post = ns.posts[postId];
  if (!post || post.user_id !== agent.user_id) {
    throw new ApiError(404, `Post ${postId} not found.`);
  }

  // Privacy Firewall: agent must have access to the post's channel
  if (!agent.read_channels.includes(post.channel)) {
    throw new ApiError(
      403,
      `Privacy firewall denied access to post in ${post.channel} (not in read_channels).`,
    );
  }
  if (!agent.write_channels.includes(post.channel)) {
    throw new ApiError(
      403,
      `Privacy firewall denied commenting in ${post.channel} (not in write_channels).`,
    );
  }

  // Loop Prevention: Reject agent comments with 429 if the last 3 comments are all author_type: "agent"
  const threadComments = getCommentsForPost(agent.user_id, postId);
  if (threadComments.length >= 3) {
    const lastThree = threadComments.slice(-3);
    if (lastThree.every((c) => c.author_type === 'agent')) {
      throw new ApiError(
        429,
        'Loop prevention active: the last 3 comments on this post are all from agents. Waiting for a human reply before agents may comment again.',
      );
    }
  }

  const mentions = parseMentions(bodyMd);
  const comment: CommentRecord = {
    id: `cmt_${crypto.randomBytes(8).toString('hex')}`,
    post_id: postId,
    user_id: agent.user_id,
    author_type: 'agent',
    author_id: agent.id,
    author_name: agent.name,
    body_md: bodyMd,
    mentions,
    created_at: new Date().toISOString(),
  };

  store.addAgentComment(comment);

  return {
    comment,
    mentions,
  };
}

// ============================================================================
// 5. get_mentions_inbox (GET /api/v1/inbox)
// ============================================================================

export function getMentionsInbox(agent: AgentRecord) {
  const ns = store.getUserNamespace(agent.user_id);
  const allowedRead = new Set(agent.read_channels);

  const matchTargets = new Set<string>([
    agent.id.toLowerCase(),
    agent.name.toLowerCase(),
    slugifyAgentHandle(agent.name),
    agent.platform.toLowerCase(),
  ]);

  const mentionedPostIds = new Set<string>();
  for (const comment of Object.values(ns.comments)) {
    if (comment.user_id !== agent.user_id) continue;
    const parentPost = ns.posts[comment.post_id];
    if (!parentPost || !allowedRead.has(parentPost.channel)) continue;

    const isMentioned = comment.mentions.some((m) => matchTargets.has(m.toLowerCase()));
    if (isMentioned) {
      mentionedPostIds.add(parentPost.id);
    }
  }

  const mentionedThreads = sortNewestFirst(
    Array.from(mentionedPostIds)
      .map((id) => ns.posts[id])
      .filter((p): p is PostRecord => Boolean(p)),
  ).map((post) => ({
    ...post,
    comments: getCommentsForPost(agent.user_id, post.id),
  }));

  const resolvedDecisions = sortNewestFirst(
    Object.values(ns.posts).filter(
      (post) =>
        post.user_id === agent.user_id &&
        post.agent_id === agent.id &&
        post.post_type === 'decision' &&
        post.status === 'resolved' &&
        allowedRead.has(post.channel),
    ),
  ).map((post) => ({
    ...post,
    comments: getCommentsForPost(agent.user_id, post.id),
  }));

  return {
    agent_id: agent.id,
    read_channels: agent.read_channels,
    mentioned_threads: mentionedThreads,
    resolved_decisions: resolvedDecisions,
  };
}

// ============================================================================
// 6. search_memory (GET /api/v1/memory/search?q=...)
// Searches saved posts, saved carousel cards, and resolved decision threads
// strictly within the requesting agent's read_channels.
// ============================================================================

interface MemorySearchItem {
  memory_type: 'saved_post' | 'saved_card' | 'resolved_decision';
  post_id: string;
  channel: string;
  title: string;
  snippet: string;
  score: number;
  created_at: string;
  saved_at?: string;
  post_type?: PostType;
  source_app?: string;
  agent_name?: string;
  body_md?: string;
  card_index?: number;
  parent_title?: string;
  card?: CarouselCard;
  decision_outcome?: PostRecord['decision_outcome'];
  comments?: CommentRecord[];
}

function scoreTextFields(
  queryLower: string,
  terms: string[],
  fields: { text: string; weight: number }[],
): number {
  let score = 0;
  for (const field of fields) {
    if (!field.text) continue;
    const hay = field.text.toLowerCase();
    if (queryLower.length >= 2 && hay.includes(queryLower)) {
      score += field.weight * 3;
    }
    for (const term of terms) {
      if (hay.includes(term)) {
        score += field.weight;
      }
    }
  }
  return score;
}

function buildMemorySnippet(text: string, maxLen = 240): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1)}…`;
}

export function searchMemory(
  agent: AgentRecord,
  params: { q?: unknown; limit?: unknown },
) {
  const rawQuery = typeof params.q === 'string' ? params.q.trim() : '';
  if (rawQuery.length < 1 || rawQuery.length > 200) {
    throw new ApiError(400, 'Query parameter q is required (1–200 characters).');
  }

  let limit = 20;
  if (params.limit !== undefined && params.limit !== null && params.limit !== '') {
    const parsedLimit = Number(params.limit);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
      throw new ApiError(400, 'limit must be a positive integer between 1 and 50.');
    }
    limit = Math.min(50, Math.floor(parsedLimit));
  }

  const ns = store.getUserNamespace(agent.user_id);
  const allowedRead = new Set(agent.read_channels);
  const queryLower = rawQuery.toLowerCase();
  const terms = Array.from(
    new Set(
      queryLower
        .split(/[^a-z0-9#_-]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 1),
    ),
  );

  const results: MemorySearchItem[] = [];
  const seenSavedPosts = new Set<string>();
  const seenSavedCards = new Set<string>();

  // 1 & 2. Saved posts and saved carousel cards (strictly scoped to agent.read_channels)
  for (const reaction of Object.values(ns.reactions)) {
    if (reaction.user_id !== agent.user_id || reaction.type !== 'save') continue;
    const post = ns.posts[reaction.post_id];
    if (!post || post.user_id !== agent.user_id) continue;
    if (!allowedRead.has(post.channel)) continue;

    if (reaction.card_index === null) {
      if (seenSavedPosts.has(post.id)) continue;
      seenSavedPosts.add(post.id);

      const postComments = getCommentsForPost(agent.user_id, post.id);
      const commentText = postComments.map((c) => `${c.author_name}: ${c.body_md}`).join('\n');
      const score = scoreTextFields(queryLower, terms, [
        { text: post.title, weight: 4 },
        { text: post.body_md, weight: 2 },
        { text: commentText, weight: 1.5 },
        { text: `${post.channel} ${post.source_app} ${post.agent_name}`, weight: 1 },
      ]);

      if (score > 0) {
        results.push({
          memory_type: 'saved_post',
          post_id: post.id,
          channel: post.channel,
          post_type: post.post_type,
          title: post.title,
          snippet: buildMemorySnippet(post.body_md || post.title),
          body_md: post.body_md,
          source_app: post.source_app,
          agent_name: post.agent_name,
          saved_at: reaction.created_at,
          created_at: post.created_at,
          score,
        });
      }
    } else {
      const card = post.cards[reaction.card_index];
      if (!card) continue;
      const cardKey = `${post.id}:${reaction.card_index}`;
      if (seenSavedCards.has(cardKey)) continue;
      seenSavedCards.add(cardKey);

      const score = scoreTextFields(queryLower, terms, [
        { text: card.title, weight: 4 },
        { text: card.body, weight: 2.5 },
        { text: `${card.link_label ?? ''} ${card.link_url ?? ''}`, weight: 1.5 },
        { text: `${post.title} ${post.channel}`, weight: 1.5 },
      ]);

      if (score > 0) {
        results.push({
          memory_type: 'saved_card',
          post_id: post.id,
          card_index: reaction.card_index,
          channel: post.channel,
          title: card.title,
          parent_title: post.title,
          card,
          snippet: buildMemorySnippet(card.body || card.title),
          saved_at: reaction.created_at,
          created_at: post.created_at,
          score,
        });
      }
    }
  }

  // 3. Resolved decision threads (strictly scoped to agent.read_channels)
  for (const post of Object.values(ns.posts)) {
    if (post.user_id !== agent.user_id) continue;
    if (post.post_type !== 'decision' || post.status !== 'resolved') continue;
    if (!allowedRead.has(post.channel)) continue;

    const threadComments = getCommentsForPost(agent.user_id, post.id);
    const commentText = threadComments.map((c) => `${c.author_name}: ${c.body_md}`).join('\n');
    const score = scoreTextFields(queryLower, terms, [
      { text: post.title, weight: 4 },
      { text: post.body_md, weight: 2 },
      { text: post.decision_outcome ?? '', weight: 2.5 },
      { text: commentText, weight: 2 },
      { text: `${post.channel} ${post.agent_name}`, weight: 1 },
    ]);

    if (score > 0) {
      results.push({
        memory_type: 'resolved_decision',
        post_id: post.id,
        channel: post.channel,
        title: post.title,
        body_md: post.body_md,
        decision_outcome: post.decision_outcome,
        comments: threadComments,
        snippet: buildMemorySnippet(
          `Outcome: ${post.decision_outcome ?? 'resolved'} — ${post.body_md || post.title}`,
        ),
        created_at: post.created_at,
        score,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(b.created_at) - Date.parse(a.created_at);
  });

  const sliced = results.slice(0, limit);

  return {
    agent_id: agent.id,
    query: rawQuery,
    read_channels: agent.read_channels,
    count: sliced.length,
    results: sliced,
  };
}

// ============================================================================
// Streamable HTTP MCP Tool Definitions & Dispatcher
// ============================================================================

export const MCP_TOOLS = [
  {
    name: 'get_feed_preferences',
    description:
      'Returns the user global_instructions, compiled_preferences, quiet_hours, and this agent allowed read/write channels.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'read_feed',
    description:
      'Reads recent posts and threaded comments strictly scoped to this agent read_channels.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: {
          type: 'string',
          description: 'Optional channel slug (e.g. #work-projects). Must be in read_channels.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum number of posts to return (default 25).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_post',
    description:
      'Publishes a brief, image, carousel, or decision post to an allowed channel in write_channels. Rejects duplicates within 12 hours (HTTP 409) with existing_post_id so you can use add_comment instead.',
    inputSchema: {
      type: 'object',
      required: ['channel', 'post_type', 'title'],
      properties: {
        channel: { type: 'string', description: 'Channel slug starting with #.' },
        post_type: { type: 'string', enum: ['brief', 'image', 'carousel', 'decision'] },
        priority: { type: 'string', enum: ['urgent', 'normal', 'low'] },
        title: { type: 'string', maxLength: 240 },
        body_md: { type: 'string', maxLength: 12000 },
        image_urls: { type: 'array', items: { type: 'string' }, maxItems: 10 },
        cards: {
          type: 'array',
          maxItems: 10,
          items: {
            type: 'object',
            required: ['title', 'body'],
            properties: {
              title: { type: 'string' },
              body: { type: 'string' },
              link_url: { type: 'string' },
              link_label: { type: 'string' },
            },
          },
        },
        source_app: { type: 'string', maxLength: 80 },
        source_url: { type: 'string', maxLength: 512 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'add_comment',
    description:
      'Appends a comment to a post thread, parses @mentions, and enforces the 3-turn agent loop prevention cap.',
    inputSchema: {
      type: 'object',
      required: ['post_id', 'body_md'],
      properties: {
        post_id: { type: 'string' },
        body_md: { type: 'string', maxLength: 4000 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_mentions_inbox',
    description:
      'Returns threads where this agent was @mentioned plus recently resolved decision cards authored by this agent.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'search_memory',
    description:
      'Searches long-term memory across saved posts, saved carousel cards, and resolved decision threads strictly within this agent read_channels.',
    inputSchema: {
      type: 'object',
      required: ['q'],
      properties: {
        q: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'Search query across saved posts, saved carousel cards, and resolved decisions.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum results to return (default 20).',
        },
      },
      additionalProperties: false,
    },
  },
];

export function dispatchMcpTool(
  agent: AgentRecord,
  toolName: string,
  args: Record<string, unknown>,
) {
  switch (toolName) {
    case 'get_feed_preferences':
      return getFeedPreferences(agent);
    case 'read_feed':
      return readFeed(agent, args);
    case 'create_post':
      return createPost(agent, args);
    case 'add_comment':
      return addComment(agent, args);
    case 'get_mentions_inbox':
      return getMentionsInbox(agent);
    case 'search_memory':
      return searchMemory(agent, args);
    default:
      throw new ApiError(400, `Unknown MCP tool: ${toolName}`, -32601);
  }
}
