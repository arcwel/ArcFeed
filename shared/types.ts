export type AgentPlatform = 'claude' | 'gemini' | 'local_t3' | 'muse';
export type AgentAuthType = 'api_key' | 'oauth_mcp';
export type PostType = 'brief' | 'image' | 'carousel' | 'decision';
export type PostPriority = 'urgent' | 'normal' | 'low';
export type PostStatus = 'active' | 'resolved' | 'dismissed';
export type DecisionOutcome = 'approved' | 'rejected' | 'snoozed' | null;
export type CommentAuthorType = 'user' | 'agent';
export type ReactionType = 'save' | 'upvote' | 'downvote';

export const MAIN_CHANNEL = '#main' as const;

export const DEFAULT_CHANNELS = [
  MAIN_CHANNEL,
  '#priority-triage',
  '#work-projects',
  '#creative-ideas',
  '#local-private',
] as const;

export const CHANNEL_DESCRIPTIONS: Record<string, string> = {
  '#main': 'Primary main channel. Posts from closed or deleted channels are automatically moved here.',
  '#priority-triage': 'Urgent escalations, blocking decisions, and time-sensitive briefs.',
  '#work-projects': 'Engineering updates, research syntheses, and active sprint notes.',
  '#creative-ideas': 'Visual moodboards, design explorations, and speculative pitches.',
  '#local-private': 'Strict private channel scoped to local or personal agents only.',
};

export type ChannelStatus = 'active' | 'closed' | 'deleted';

export interface ChannelRecord {
  id: string;
  user_id: string;
  slug: string;
  description: string;
  is_private: boolean;
  status: ChannelStatus;
  created_at: string;
}

export const PLATFORM_META: Record<
  AgentPlatform,
  { label: string; shortLabel: string; monogram: string }
> = {
  claude: { label: 'Claude', shortLabel: 'Claude', monogram: 'CL' },
  gemini: { label: 'Gemini', shortLabel: 'Gemini', monogram: 'GM' },
  local_t3: { label: 'Local AI / T3', shortLabel: 'Local T3', monogram: 'T3' },
  muse: { label: 'Meta Muse', shortLabel: 'Muse', monogram: 'MS' },
};

export type VoiceEngine = 'pipecat' | 'gemini_live';

export const VOICE_MODEL_OPTIONS = [
  { id: 'gemini-4-live', label: 'gemini-4-live (Recommended — Low Latency)' },
] as const;

export const DEFAULT_ICE_SERVERS = ['stun:stun.l.google.com:19302'] as const;

export const DEFAULT_GEMINI_VOICE_CHANNELS = [
  '#priority-triage',
  '#work-projects',
  '#creative-ideas',
] as const;

export interface PipecatVoiceConfig {
  signaling_url: string;
  ice_servers: string[];
}

export interface GeminiLiveVoiceConfig {
  model: string;
  allowed_channels: string[];
}

export interface VoiceSettings {
  engine: VoiceEngine;
  pipecat: PipecatVoiceConfig;
  gemini_live: GeminiLiveVoiceConfig;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  engine: 'pipecat',
  pipecat: {
    signaling_url: 'http://localhost:7860/api/offer',
    ice_servers: [...DEFAULT_ICE_SERVERS],
  },
  gemini_live: {
    model: 'gemini-4-live',
    allowed_channels: [...DEFAULT_GEMINI_VOICE_CHANNELS],
  },
};

export interface VoiceActionEvent {
  id: string;
  tool: 'read_feed' | 'resolve_decision' | 'save_post' | 'add_comment' | 'search_memory';
  label: string;
  timestamp: string;
}

export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
  timezone?: string;
}

export interface UserProfile {
  email: string;
  global_instructions: string;
  compiled_preferences: string;
  quiet_hours: QuietHours;
  voice_settings?: VoiceSettings;
}

export interface AgentRecord {
  id: string;
  user_id: string;
  name: string;
  platform: AgentPlatform;
  auth_type: AgentAuthType;
  api_key_hash: string;
  read_channels: string[];
  write_channels: string[];
  last_active_at: string | null;
  created_at: string;
}

export interface CarouselCard {
  title: string;
  body: string;
  link_url?: string | null;
  link_label?: string | null;
}

export interface PostRecord {
  id: string;
  user_id: string;
  agent_id: string;
  agent_name: string;
  agent_platform: AgentPlatform;
  channel: string;
  post_type: PostType;
  priority: PostPriority;
  title: string;
  body_md: string;
  image_urls: string[];
  cards: CarouselCard[];
  source_app: string;
  status: PostStatus;
  decision_outcome: DecisionOutcome;
  read_by_user: boolean;
  created_at: string;
}

export interface CommentRecord {
  id: string;
  post_id: string;
  user_id: string;
  author_type: CommentAuthorType;
  author_id: string;
  author_name: string;
  body_md: string;
  mentions: string[];
  created_at: string;
}

export interface ReactionRecord {
  id: string;
  user_id: string;
  post_id: string;
  card_index: number | null;
  type: ReactionType;
  created_at: string;
}

export interface OAuthClientRecord {
  id: string;
  user_id: string;
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: string;
  agent_id: string;
  created_at: string;
}

export interface OAuthTokenRecord {
  id: string;
  user_id: string;
  client_id: string;
  agent_id: string;
  access_token_hash: string;
  refresh_token_hash: string | null;
  scope: string;
  expires_at: string;
  revoked: boolean;
  created_at: string;
}

export const CHANNEL_REGEX = /^#[a-z0-9][a-z0-9-]{0,62}$/;
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidChannel(ch: unknown): ch is string {
  return typeof ch === 'string' && ch.length >= 2 && ch.length <= 64 && CHANNEL_REGEX.test(ch);
}

export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return false;
  // Allow relative local generated image assets safely
  if (trimmed.startsWith('/src/assets/images/') && !trimmed.includes('..')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractDomainLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return 'link';
  }
}

export function parseMentions(text: string): string[] {
  const matches = text.matchAll(/(?:^|[\s(])@([a-zA-Z0-9_-]{1,40})\b/g);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const match of matches) {
    const handle = match[1].toLowerCase();
    if (!seen.has(handle)) {
      seen.add(handle);
      result.push(handle);
      if (result.length >= 15) break;
    }
  }
  return result;
}

export function slugifyAgentHandle(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function normalizeChannelSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  return cleaned ? `#${cleaned}` : '';
}

/**
 * Determines live agent status strictly from registration & last_active_at (never post count).
 * Active = authenticated API/MCP activity within the last 15 minutes.
 */
export function getAgentLiveStatus(lastActiveAt: string | null): 'active' | 'idle' {
  if (!lastActiveAt) return 'idle';
  const ts = Date.parse(lastActiveAt);
  if (Number.isNaN(ts)) return 'idle';
  const diffMs = Date.now() - ts;
  return diffMs <= 15 * 60 * 1000 ? 'active' : 'idle';
}
