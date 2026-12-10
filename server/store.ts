import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentRecord,
  CommentRecord,
  DirectChatMessageRecord,
  DirectChatRecord,
  IssueReportRecord,
  OAuthClientRecord,
  OAuthTokenRecord,
  PostRecord,
  ReactionRecord,
  UserProfile,
} from '../shared/types.ts';

export type PendingMutation =
  | { id: string; kind: 'create_post'; post: PostRecord }
  | { id: string; kind: 'create_comment'; comment: CommentRecord }
  | { id: string; kind: 'agent_heartbeat'; agent_id: string; last_active_at: string }
  | { id: string; kind: 'create_oauth_token'; token: OAuthTokenRecord }
  | { id: string; kind: 'update_oauth_token'; token: OAuthTokenRecord }
  | {
      id: string;
      kind: 'create_direct_chat_message';
      chat_id: string;
      message: DirectChatMessageRecord;
    }
  | { id: string; kind: 'create_issue_report'; report: IssueReportRecord };

export interface RegisteredDcrClient {
  client_id: string;
  client_secret_hash: string | null;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: string;
  scope: string;
  user_id: string | null;
  agent_id: string | null;
  created_at: string;
}

export interface PendingAuthCode {
  code: string;
  client_id: string;
  user_id: string;
  agent_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: 'S256';
  scope: string;
  expires_at: number;
}

export interface UserNamespace {
  profile: UserProfile | null;
  agents: Record<string, AgentRecord>;
  posts: Record<string, PostRecord>;
  comments: Record<string, CommentRecord>;
  reactions: Record<string, ReactionRecord>;
  oauthClients: Record<string, OAuthClientRecord>;
  oauthTokens: Record<string, OAuthTokenRecord>;
  directChats: Record<string, DirectChatRecord>;
  directChatMessages: Record<string, DirectChatMessageRecord>;
  issueReports: Record<string, IssueReportRecord>;
  pending: PendingMutation[];
  /** reportId -> mirrored GitHub issue. Optional: older store files lack it. */
  githubIssues?: Record<string, { number: number; url: string }>;
}

interface PersistedState {
  users: Record<string, UserNamespace>;
  dcrClients: Record<string, RegisteredDcrClient>;
}

const DATA_DIR = process.env.ARCFEED_DATA_DIR?.trim()
  ? path.resolve(process.env.ARCFEED_DATA_DIR.trim())
  : path.resolve(process.cwd(), '.arcfeed-data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

class ArcFeedServerStore {
  private state: PersistedState = { users: {}, dcrClients: {} };
  private authCodes = new Map<string, PendingAuthCode>();
  private recentApiPosts = new Map<string, { post: PostRecord; expiresAt: number }>();
  private recentApiComments = new Map<string, { comment: CommentRecord; expiresAt: number }>();
  private emitter = new EventEmitter();
  private writeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.emitter.setMaxListeners(100);
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (parsed && typeof parsed === 'object') {
          const users: Record<string, UserNamespace> = {};
          if (parsed.users && typeof parsed.users === 'object') {
            for (const [uid, ns] of Object.entries(parsed.users)) {
              users[uid] = {
                profile: ns.profile ?? null,
                agents: ns.agents ?? {},
                posts: ns.posts ?? {},
                comments: ns.comments ?? {},
                reactions: ns.reactions ?? {},
                oauthClients: ns.oauthClients ?? {},
                oauthTokens: ns.oauthTokens ?? {},
                directChats: ns.directChats ?? {},
                directChatMessages: ns.directChatMessages ?? {},
                issueReports: ns.issueReports ?? {},
                pending: Array.isArray(ns.pending) ? ns.pending : [],
              };
            }
          }
          this.state = {
            users,
            dcrClients: parsed.dcrClients && typeof parsed.dcrClients === 'object' ? parsed.dcrClients : {},
          };
        }
      }
    } catch (err) {
      console.error('[ArcFeedStore] Failed to load persisted store, starting fresh:', err);
      this.state = { users: {}, dcrClients: {} };
    }
  }

  private schedulePersist(): void {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      this.persistNow();
    }, 150);
  }

  private persistNow(): void {
    try {
      if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
        throw new Error('Invalid store path boundary');
      }
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.state), 'utf8');
      fs.renameSync(tmpPath, STORE_PATH);
    } catch (err) {
      console.error('[ArcFeedStore] Failed to persist store:', err);
    }
  }

  ensureUser(userId: string): UserNamespace {
    if (!this.state.users[userId]) {
      this.state.users[userId] = {
        profile: null,
        agents: {},
        posts: {},
        comments: {},
        reactions: {},
        oauthClients: {},
        oauthTokens: {},
        directChats: {},
        directChatMessages: {},
        issueReports: {},
        pending: [],
      };
    }
    return this.state.users[userId];
  }

  syncUserSnapshot(
    userId: string,
    payload: {
      profile?: UserProfile | null;
      agents?: AgentRecord[];
      posts?: PostRecord[];
      comments?: CommentRecord[];
      reactions?: ReactionRecord[];
      oauthClients?: OAuthClientRecord[];
      oauthTokens?: OAuthTokenRecord[];
      directChats?: DirectChatRecord[];
      directChatMessages?: DirectChatMessageRecord[];
    },
  ): void {
    const ns = this.ensureUser(userId);

    if (payload.profile !== undefined) {
      ns.profile = payload.profile;
    }

    if (Array.isArray(payload.agents)) {
      const nextAgents: Record<string, AgentRecord> = {};
      for (const agent of payload.agents) {
        if (agent.user_id !== userId) continue;
        const existing = ns.agents[agent.id];
        let lastActive = agent.last_active_at;
        if (existing?.last_active_at) {
          const existingTs = Date.parse(existing.last_active_at);
          const incomingTs = lastActive ? Date.parse(lastActive) : 0;
          if (!Number.isNaN(existingTs) && existingTs > incomingTs) {
            lastActive = existing.last_active_at;
          }
        }
        nextAgents[agent.id] = { ...agent, last_active_at: lastActive };
      }
      ns.agents = nextAgents;
    }

    if (Array.isArray(payload.posts)) {
      const nextPosts: Record<string, PostRecord> = {};
      for (const post of payload.posts) {
        if (post.user_id !== userId) continue;
        nextPosts[post.id] = post;
      }
      for (const mut of ns.pending) {
        if (mut.kind === 'create_post' && !nextPosts[mut.post.id]) {
          nextPosts[mut.post.id] = mut.post;
        }
      }
      // Protect freshly created MCP/REST posts from stale browser tab snapshots right after ack
      const now = Date.now();
      for (const [postId, entry] of this.recentApiPosts.entries()) {
        if (entry.expiresAt <= now) {
          this.recentApiPosts.delete(postId);
          continue;
        }
        if (entry.post.user_id === userId && !nextPosts[postId]) {
          nextPosts[postId] = entry.post;
        }
      }
      ns.posts = nextPosts;
    }

    if (Array.isArray(payload.comments)) {
      const nextComments: Record<string, CommentRecord> = {};
      for (const comment of payload.comments) {
        if (comment.user_id !== userId) continue;
        nextComments[comment.id] = comment;
      }
      for (const mut of ns.pending) {
        if (mut.kind === 'create_comment' && !nextComments[mut.comment.id]) {
          nextComments[mut.comment.id] = mut.comment;
        }
      }
      const now = Date.now();
      for (const [commentId, entry] of this.recentApiComments.entries()) {
        if (entry.expiresAt <= now) {
          this.recentApiComments.delete(commentId);
          continue;
        }
        if (entry.comment.user_id === userId && !nextComments[commentId]) {
          nextComments[commentId] = entry.comment;
        }
      }
      ns.comments = nextComments;
    }

    if (Array.isArray(payload.reactions)) {
      const nextReactions: Record<string, ReactionRecord> = {};
      for (const reaction of payload.reactions) {
        if (reaction.user_id !== userId) continue;
        nextReactions[reaction.id] = reaction;
      }
      ns.reactions = nextReactions;
    }

    if (Array.isArray(payload.oauthClients)) {
      const nextClients: Record<string, OAuthClientRecord> = {};
      for (const client of payload.oauthClients) {
        if (client.user_id !== userId) continue;
        nextClients[client.client_id] = client;
        // Ensure DCR registry also stays hydrated across restarts
        if (!this.state.dcrClients[client.client_id]) {
          this.state.dcrClients[client.client_id] = {
            client_id: client.client_id,
            client_secret_hash: null,
            client_name: client.client_name,
            redirect_uris: client.redirect_uris,
            grant_types: client.grant_types,
            response_types: client.response_types,
            token_endpoint_auth_method: client.token_endpoint_auth_method,
            scope: 'mcp:read mcp:write',
            user_id: client.user_id,
            agent_id: client.agent_id,
            created_at: client.created_at,
          };
        }
      }
      ns.oauthClients = nextClients;
    }

    if (Array.isArray(payload.oauthTokens)) {
      const nextTokens: Record<string, OAuthTokenRecord> = {};
      for (const tok of payload.oauthTokens) {
        if (tok.user_id !== userId) continue;
        nextTokens[tok.id] = tok;
      }
      // Preserve any newly issued or rotated tokens awaiting Firestore sync
      for (const mut of ns.pending) {
        if (mut.kind === 'create_oauth_token' || mut.kind === 'update_oauth_token') {
          nextTokens[mut.token.id] = mut.token;
        }
      }
      ns.oauthTokens = nextTokens;
    }

    if (Array.isArray(payload.directChats)) {
      const nextChats: Record<string, DirectChatRecord> = {};
      for (const chat of payload.directChats) {
        if (chat.user_id !== userId) continue;
        nextChats[chat.id] = chat;
      }
      ns.directChats = nextChats;
    }

    if (Array.isArray(payload.directChatMessages)) {
      const nextMsgs: Record<string, DirectChatMessageRecord> = { ...ns.directChatMessages };
      for (const msg of payload.directChatMessages) {
        if (msg.user_id !== userId) continue;
        nextMsgs[msg.id] = msg;
      }
      for (const mut of ns.pending) {
        if (mut.kind === 'create_direct_chat_message' && !nextMsgs[mut.message.id]) {
          nextMsgs[mut.message.id] = mut.message;
        }
      }
      ns.directChatMessages = nextMsgs;
    }

    this.schedulePersist();
  }

  // =========================================================================
  // OAuth 2.0 DCR, Authorization Codes, and Tokens
  // =========================================================================

  saveDcrClient(client: RegisteredDcrClient): void {
    this.state.dcrClients[client.client_id] = client;
    this.schedulePersist();
  }

  getDcrClient(clientId: string): RegisteredDcrClient | null {
    return this.state.dcrClients[clientId] ?? null;
  }

  linkDcrClientToAgent(
    clientId: string,
    userId: string,
    agent: AgentRecord,
  ): RegisteredDcrClient | null {
    const client = this.state.dcrClients[clientId];
    if (!client) return null;

    const updated: RegisteredDcrClient = {
      ...client,
      user_id: userId,
      agent_id: agent.id,
    };
    this.state.dcrClients[clientId] = updated;

    const ns = this.ensureUser(userId);
    ns.agents[agent.id] = agent;
    ns.oauthClients[clientId] = {
      id: clientId,
      user_id: userId,
      client_id: clientId,
      client_name: updated.client_name,
      redirect_uris: updated.redirect_uris,
      grant_types: updated.grant_types,
      response_types: updated.response_types,
      token_endpoint_auth_method: updated.token_endpoint_auth_method,
      agent_id: agent.id,
      created_at: updated.created_at,
    };

    this.schedulePersist();
    return updated;
  }

  saveAuthCode(record: PendingAuthCode): void {
    // Purge expired codes opportunistically
    const now = Date.now();
    for (const [k, v] of this.authCodes.entries()) {
      if (v.expires_at <= now) this.authCodes.delete(k);
    }
    this.authCodes.set(record.code, record);
  }

  consumeAuthCode(code: string): PendingAuthCode | null {
    const record = this.authCodes.get(code);
    if (!record) return null;
    this.authCodes.delete(code); // Single-use enforcement
    if (record.expires_at <= Date.now()) return null;
    return record;
  }

  saveOAuthToken(token: OAuthTokenRecord, isUpdate = false): void {
    const ns = this.ensureUser(token.user_id);
    ns.oauthTokens[token.id] = token;
    const mutation: PendingMutation = {
      id: `ot_${crypto.randomBytes(6).toString('hex')}`,
      kind: isUpdate ? 'update_oauth_token' : 'create_oauth_token',
      token,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${token.user_id}`, mutation);
  }

  findAgentByOAuthAccessTokenHash(hashHex: string): {
    agent: AgentRecord;
    token: OAuthTokenRecord;
  } | null {
    const incomingBuf = Buffer.from(hashHex, 'hex');
    if (incomingBuf.length !== 32) return null;
    const now = Date.now();

    for (const userId of Object.keys(this.state.users)) {
      const ns = this.state.users[userId];
      for (const token of Object.values(ns.oauthTokens)) {
        if (token.revoked) continue;
        if (!token.access_token_hash || token.access_token_hash.length !== 64) continue;
        const storedBuf = Buffer.from(token.access_token_hash, 'hex');
        if (storedBuf.length === 32 && crypto.timingSafeEqual(incomingBuf, storedBuf)) {
          const exp = Date.parse(token.expires_at);
          if (Number.isNaN(exp) || exp <= now) return null;
          const agent = ns.agents[token.agent_id];
          if (!agent) return null;
          return { agent, token };
        }
      }
    }
    return null;
  }

  findOAuthTokenByRefreshHash(hashHex: string): OAuthTokenRecord | null {
    const incomingBuf = Buffer.from(hashHex, 'hex');
    if (incomingBuf.length !== 32) return null;

    for (const userId of Object.keys(this.state.users)) {
      const ns = this.state.users[userId];
      for (const token of Object.values(ns.oauthTokens)) {
        if (token.revoked) continue;
        if (!token.refresh_token_hash || token.refresh_token_hash.length !== 64) continue;
        const storedBuf = Buffer.from(token.refresh_token_hash, 'hex');
        if (storedBuf.length === 32 && crypto.timingSafeEqual(incomingBuf, storedBuf)) {
          return token;
        }
      }
    }
    return null;
  }

  // =========================================================================
  // Scoped API Key Lookup & Agent Activity
  // =========================================================================

  findAgentByApiKeyHash(hashHex: string): AgentRecord | null {
    const incomingBuf = Buffer.from(hashHex, 'hex');
    if (incomingBuf.length !== 32) return null;

    for (const userId of Object.keys(this.state.users)) {
      const ns = this.state.users[userId];
      for (const agent of Object.values(ns.agents)) {
        if (!agent.api_key_hash || agent.api_key_hash.length !== 64) continue;
        const storedBuf = Buffer.from(agent.api_key_hash, 'hex');
        if (storedBuf.length === 32 && crypto.timingSafeEqual(incomingBuf, storedBuf)) {
          return agent;
        }
      }
    }
    return null;
  }

  recordAgentHeartbeat(agent: AgentRecord): string {
    const ns = this.ensureUser(agent.user_id);
    const nowIso = new Date().toISOString();
    if (ns.agents[agent.id]) {
      ns.agents[agent.id] = {
        ...ns.agents[agent.id],
        last_active_at: nowIso,
      };
    }

    ns.pending = ns.pending.filter(
      (m) => !(m.kind === 'agent_heartbeat' && m.agent_id === agent.id),
    );
    const mutation: PendingMutation = {
      id: `hb_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'agent_heartbeat',
      agent_id: agent.id,
      last_active_at: nowIso,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${agent.user_id}`, mutation);
    return nowIso;
  }

  addAgentPost(post: PostRecord): void {
    const ns = this.ensureUser(post.user_id);
    ns.posts[post.id] = post;
    this.recentApiPosts.set(post.id, { post, expiresAt: Date.now() + 90_000 });
    const mutation: PendingMutation = {
      id: `mp_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'create_post',
      post,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${post.user_id}`, mutation);
  }

  addAgentComment(comment: CommentRecord): void {
    const ns = this.ensureUser(comment.user_id);
    ns.comments[comment.id] = comment;
    this.recentApiComments.set(comment.id, { comment, expiresAt: Date.now() + 90_000 });
    const mutation: PendingMutation = {
      id: `mc_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'create_comment',
      comment,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${comment.user_id}`, mutation);
  }

  queueDirectChatMessage(
    userId: string,
    chat: DirectChatRecord,
    message: DirectChatMessageRecord,
  ): void {
    const ns = this.ensureUser(userId);
    ns.directChats[chat.id] = chat;
    ns.directChatMessages[message.id] = message;
    this.schedulePersist();
  }

  addAgentDirectChatMessage(message: DirectChatMessageRecord): void {
    const ns = this.ensureUser(message.user_id);
    ns.directChatMessages[message.id] = message;

    // Mark queued user messages in this thread as delivered once the agent replies
    for (const existing of Object.values(ns.directChatMessages)) {
      if (
        existing.chat_id === message.chat_id &&
        existing.role === 'user' &&
        existing.status === 'queued'
      ) {
        ns.directChatMessages[existing.id] = { ...existing, status: 'delivered' };
      }
    }

    const existingChat = ns.directChats[message.chat_id];
    if (existingChat) {
      ns.directChats[message.chat_id] = {
        ...existingChat,
        last_message_preview: message.content.replace(/\s+/g, ' ').trim().slice(0, 180),
        message_count: existingChat.message_count + 1,
        last_message_at: message.created_at,
      };
    }

    const mutation: PendingMutation = {
      id: `dcm_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'create_direct_chat_message',
      chat_id: message.chat_id,
      message,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${message.user_id}`, mutation);
  }

  addAgentIssueReport(report: IssueReportRecord): void {
    const ns = this.ensureUser(report.user_id);
    ns.issueReports[report.id] = report;
    const mutation: PendingMutation = {
      id: `ir_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'create_issue_report',
      report,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${report.user_id}`, mutation);
  }

  getGithubIssue(userId: string, reportId: string): { number: number; url: string } | null {
    return this.ensureUser(userId).githubIssues?.[reportId] ?? null;
  }

  setGithubIssue(userId: string, reportId: string, ref: { number: number; url: string }): void {
    const ns = this.ensureUser(userId);
    ns.githubIssues = { ...(ns.githubIssues ?? {}), [reportId]: ref };
    this.schedulePersist();
  }

  getPendingMutations(userId: string): PendingMutation[] {
    return [...this.ensureUser(userId).pending];
  }

  acknowledgePendingMutations(userId: string, ids: string[]): void {
    const ns = this.ensureUser(userId);
    const idSet = new Set(ids);
    ns.pending = ns.pending.filter((m) => !idSet.has(m.id));
    this.schedulePersist();
  }

  getUserNamespace(userId: string): UserNamespace {
    return this.ensureUser(userId);
  }

  getDynamicAllowedEmails(): string[] {
    const emails = new Set<string>();
    for (const ns of Object.values(this.state.users)) {
      const list = ns.profile?.access_control?.allowed_emails;
      if (Array.isArray(list)) {
        for (const e of list) {
          if (typeof e === 'string' && e.includes('@')) {
            emails.add(e.trim().toLowerCase());
          }
        }
      }
    }
    return Array.from(emails);
  }

  getDynamicAuthorizedDomains(): string[] {
    const domains = new Set<string>();
    for (const ns of Object.values(this.state.users)) {
      const list = ns.profile?.access_control?.authorized_domains;
      if (Array.isArray(list)) {
        for (const d of list) {
          if (typeof d === 'string' && d.trim()) {
            domains.add(d.trim().toLowerCase());
          }
        }
      }
    }
    return Array.from(domains);
  }

  subscribeUserEvents(userId: string, listener: (event: PendingMutation) => void): () => void {
    const channel = `user:${userId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }
}

export const store = new ArcFeedServerStore();
