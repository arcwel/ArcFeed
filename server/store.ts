import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentRecord,
  CommentRecord,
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
  | { id: string; kind: 'update_oauth_token'; token: OAuthTokenRecord };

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
  pending: PendingMutation[];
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
    const mutation: PendingMutation = {
      id: `mc_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'create_comment',
      comment,
    };
    ns.pending.push(mutation);
    this.schedulePersist();
    this.emitter.emit(`user:${comment.user_id}`, mutation);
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

  subscribeUserEvents(userId: string, listener: (event: PendingMutation) => void): () => void {
    const channel = `user:${userId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }
}

export const store = new ArcFeedServerStore();
