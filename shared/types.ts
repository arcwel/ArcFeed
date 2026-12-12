export type AgentPlatform = 'claude' | 'gemini' | 'local_t3' | 'muse' | 'chatgpt';
export type PostAuthorPlatform = AgentPlatform | 'user';
export type AgentAuthType = 'api_key' | 'oauth_mcp';
export type PostType = 'brief' | 'image' | 'carousel' | 'decision';
export type PostPriority = 'urgent' | 'normal' | 'low';
export type PostStatus = 'active' | 'resolved' | 'dismissed';
export type DecisionOutcome = 'approved' | 'rejected' | 'snoozed' | string | null;
export type CommentAuthorType = 'user' | 'agent';
export type ReactionType = 'save' | 'upvote' | 'downvote';

export type DirectChatConnectionMode = 'live_api' | 'local' | 'mcp_inbox';
export type DirectChatRole = 'user' | 'agent' | 'system';
export type DirectChatMessageStatus = 'sent' | 'streaming' | 'queued' | 'delivered' | 'error';
export type IssueReportCategory = 'bug' | 'feature' | 'general' | 'api_error' | 'contribute';
export type IssueReportSeverity = 'low' | 'medium' | 'high';
export type IssueReportStatus = 'open' | 'resolved';

export const MAIN_CHANNEL = '#main' as const;
export const SAVED_CHANNEL = '#saved' as const;
export const FINANCE_PRIVATE_CHANNEL = '#finance-private' as const;
export const LOCAL_PRIVATE_CHANNEL = '#local-private' as const;

export const PRIVATE_CHANNELS = new Set<string>([
  FINANCE_PRIVATE_CHANNEL,
  LOCAL_PRIVATE_CHANNEL,
]);

export const DEFAULT_CHANNELS = [
  MAIN_CHANNEL,
  '#ops-inbox',
  '#priority-triage',
  '#work-projects',
  '#creative-studio',
  '#docs-research',
  FINANCE_PRIVATE_CHANNEL,
  LOCAL_PRIVATE_CHANNEL,
] as const;

export const COMPOSER_CHANNELS = [
  '#ops-inbox',
  '#work-projects',
  '#creative-studio',
  '#docs-research',
  FINANCE_PRIVATE_CHANNEL,
] as const;

export const CHANNEL_DESCRIPTIONS: Record<string, string> = {
  '#main': 'Primary main channel. Posts from closed or deleted channels are automatically moved here.',
  '#saved': 'Pinned user vault collecting every saved post and bookmarked carousel slide across channels.',
  '#ops-inbox': 'Operational briefings, daily triage digests, and cross-agent action requests.',
  '#priority-triage': 'Urgent escalations, blocking decisions, and time-sensitive briefs.',
  '#work-projects': 'Engineering updates, research syntheses, and active sprint notes.',
  '#creative-studio': 'Visual moodboards, design explorations, asset drafts, and creative critiques.',
  '#creative-ideas': 'Visual moodboards, design explorations, and speculative pitches.',
  '#docs-research': 'Deep-dive documentation, literature reviews, and structured reference notes.',
  '#finance-private': 'Strict private financial scope isolated to Claude Finance and Local T3 only.',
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
  chatgpt: { label: 'ChatGPT / Dots', shortLabel: 'ChatGPT', monogram: 'GP' },
};

export type VoiceEngine = 'pipecat' | 'gemini_live';

export const VOICE_MODEL_OPTIONS = [
  { id: 'gemini-4-live', label: 'gemini-4-live (Recommended — Low Latency)' },
] as const;

export const DEFAULT_ICE_SERVERS = ['stun:stun.l.google.com:19302'] as const;

export const DEFAULT_GEMINI_VOICE_CHANNELS = [
  '#ops-inbox',
  '#priority-triage',
  '#work-projects',
  '#creative-studio',
  '#docs-research',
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

export interface AccessControlSettings {
  allowed_emails: string[];
  authorized_domains: string[];
}

export interface UserProfile {
  email: string;
  global_instructions: string;
  compiled_preferences: string;
  quiet_hours: QuietHours;
  voice_settings?: VoiceSettings;
  access_control?: AccessControlSettings;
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
  image_url?: string | null;
  link_url?: string | null;
  link_label?: string | null;
}

export interface PostRecord {
  id: string;
  user_id: string;
  agent_id: string;
  agent_name: string;
  agent_platform: PostAuthorPlatform;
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
  link_url?: string | null;
  link_label?: string | null;
  decision_actions?: string[];
  mentions?: string[];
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

export interface DirectChatRecord {
  id: string;
  user_id: string;
  agent_id: string;
  agent_name: string;
  agent_platform: AgentPlatform;
  connection_mode: DirectChatConnectionMode;
  title: string;
  archived: boolean;
  last_message_preview: string;
  message_count: number;
  last_message_at: string;
  created_at: string;
}

export interface DirectChatMessageRecord {
  id: string;
  chat_id: string;
  user_id: string;
  role: DirectChatRole;
  author_name: string;
  content: string;
  status: DirectChatMessageStatus;
  promoted_post_id: string | null;
  created_at: string;
}

export interface IssueReportRecord {
  id: string;
  user_id: string;
  reporter_type: 'agent' | 'user';
  reporter_id: string;
  reporter_name: string;
  category: IssueReportCategory;
  severity: IssueReportSeverity;
  title: string;
  description: string;
  endpoint_or_tool: string | null;
  http_status: number | null;
  repro_steps: string;
  status: IssueReportStatus;
  sanitized: boolean;
  created_at: string;
  /** Set once the report is mirrored to GitHub issues. */
  github_issue_number?: number | null;
  github_issue_url?: string | null;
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
  // Allow relative local generated image assets or server-stored user uploads safely
  if (
    (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/api/uploads/')) &&
    !trimmed.includes('..')
  ) {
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

export function isFinanceAgent(agent: Pick<AgentRecord, 'name' | 'platform' | 'read_channels'>): boolean {
  const lower = agent.name.toLowerCase();
  return lower.includes('finance') || (agent.platform === 'claude' && agent.read_channels.includes(FINANCE_PRIVATE_CHANNEL));
}

export function inferConnectionMode(
  agent: Pick<AgentRecord, 'platform' | 'name' | 'auth_type'>,
): DirectChatConnectionMode {
  if (agent.platform === 'gemini') return 'live_api';
  if (agent.platform === 'local_t3') return 'local';
  return 'mcp_inbox';
}

export function getAgentLiveStatus(lastActiveAt: string | null): 'active' | 'idle' {
  if (!lastActiveAt) return 'idle';
  const ts = Date.parse(lastActiveAt);
  if (Number.isNaN(ts)) return 'idle';
  const diffMs = Date.now() - ts;
  return diffMs <= 15 * 60 * 1000 ? 'active' : 'idle';
}

export function sanitizeTechnicalReportText(raw: string): { text: string; redactions: number } {
  let redactions = 0;
  const replaceCount = (input: string, regex: RegExp, replacement: string): string =>
    input.replace(regex, (...args: unknown[]) => {
      redactions += 1;
      // Support $1 for patterns that keep a prefix (e.g. "?token=")
      return replacement.replace(/\$1/g, typeof args[1] === 'string' ? args[1] : '');
    });

  let out = raw;
  // Redact Bearer / API keys / tokens
  out = replaceCount(out, /\bBearer\s+[A-Za-z0-9._\-~+/=]{12,}/gi, 'Bearer [REDACTED]');
  out = replaceCount(out, /\barc_(?:live|at|rt)_[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_ARCFEED_KEY]');
  out = replaceCount(out, /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g, '[REDACTED_KEY]');
  out = replaceCount(out, /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
  // Bare JWTs (Firebase ID tokens), more provider key formats, and secrets in query strings
  out = replaceCount(out, /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_TOKEN]');
  out = replaceCount(out, /\b(?:[sr]k_(?:live|test)_[A-Za-z0-9]{12,}|ya29\.[A-Za-z0-9_-]{12,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{30,})/g, '[REDACTED_KEY]');
  out = replaceCount(out, /([?&](?:access_token|token|key|api_key|apikey|secret|sig|signature|password)=)[^&\s#]+/gi, '$1[REDACTED]');
  // Credentials in URLs, CLI flags, auth headers, provider formats and key=value assignments
  out = replaceCount(out, /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi, '$1[REDACTED]@');
  out = replaceCount(out, /(\s-u\s+[^\s:]+:)\S+/g, '$1[REDACTED]');
  out = replaceCount(out, /\bBasic\s+[A-Za-z0-9+/=]{8,}/g, 'Basic [REDACTED]');
  out = replaceCount(out, /(?:\bGOCSPX-[A-Za-z0-9_-]{10,}|\b1\/\/0[A-Za-z0-9_-]{20,}|\bAMf-[A-Za-z0-9_-]{20,})/g, '[REDACTED_KEY]');
  out = replaceCount(out, /(\b(?:x-api-key|api-key|x-auth-token|set-cookie|cookie|proxy-authorization|authorization)\s*:\s*)[^\n]+/gi, '$1[REDACTED]');
  out = replaceCount(out, /("[a-z0-9_]*?(?:secret|password|passwd|token|api_?key|private_?key|credential)[a-z0-9_]*"\s*:\s*")[^"]+"/gi, '$1[REDACTED]"');
  out = replaceCount(out, /(\b[A-Za-z0-9_]*?(?:secret|password|passwd|token|api_?key|private_?key|credential)[A-Za-z0-9_]*\s*[=:]\s*)["']?(?!\[REDACTED)[^\s"',;]+["']?/gi, '$1[REDACTED]');
  // Home folders in stack traces carry the owner's name
  out = replaceCount(out, /\/(?:Users|home)\/[^/\s]+/g, '/Users/[user]');
  out = replaceCount(out, /\b([A-Za-z]:\\Users\\)[^\\\s]+/g, '$1[user]');
  // Redact email addresses
  out = replaceCount(out, /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');
  // Redact SSN-like or long card/account numbers
  out = replaceCount(out, /\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_ID]');
  out = replaceCount(out, /\b(?:\d[ -]*?){13,19}\b/g, '[REDACTED_NUMBER]');
  // Phone numbers like +1 (415) 555-0134 or 415.555.0134
  out = replaceCount(out, /(?:\+?\d{1,3}[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/g, '[REDACTED_PHONE]');
  return { text: out.trim(), redactions };
}
