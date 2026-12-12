import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANNEL_DESCRIPTIONS,
  DEFAULT_CHANNELS,
  DEFAULT_GEMINI_VOICE_CHANNELS,
  DEFAULT_ICE_SERVERS,
  DEFAULT_VOICE_SETTINGS,
  FINANCE_PRIVATE_CHANNEL,
  MAIN_CHANNEL,
  PRIVATE_CHANNELS,
  SAVED_CHANNEL,
  isValidChannel,
  normalizeChannelSlug,
  parseMentions,
  sanitizeTechnicalReportText,
  slugifyAgentHandle,
  type AccessControlSettings,
  type AgentAuthType,
  type AgentPlatform,
  type AgentRecord,
  type CarouselCard,
  type ChannelRecord,
  type ChannelStatus,
  type CommentRecord,
  type DirectChatConnectionMode,
  type DirectChatMessageRecord,
  type DirectChatRecord,
  type IssueReportCategory,
  type IssueReportRecord,
  type IssueReportSeverity,
  type IssueReportStatus,
  type OAuthClientRecord,
  type OAuthTokenRecord,
  type PostAuthorPlatform,
  type PostPriority,
  type PostRecord,
  type PostType,
  type ReactionRecord,
  type ReactionType,
  type UserProfile,
  type VoiceSettings,
} from '../../shared/types';
import {
  auth,
  db,
  getRuntimeConfig,
  handleFirestoreError,
  logOut,
  OperationType,
  verifyOwnerAccess,
} from '../firebase';
import { generateDocId, generateScopedApiKey, sha256Hex } from '../lib/crypto';
import { loadDemoPostsForUser } from '../lib/demoSeed';

interface PendingMutation {
  id: string;
  kind:
    | 'create_post'
    | 'create_comment'
    | 'agent_heartbeat'
    | 'create_oauth_token'
    | 'update_oauth_token'
    | 'create_direct_chat_message'
    | 'create_issue_report';
  post?: PostRecord;
  comment?: CommentRecord;
  agent_id?: string;
  last_active_at?: string;
  token?: OAuthTokenRecord;
  chat_id?: string;
  message?: DirectChatMessageRecord;
  report?: IssueReportRecord;
}

function toIsoString(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return null;
}

const DEFAULT_PROFILE = (email: string): UserProfile => ({
  email,
  global_instructions:
    'Keep updates concise, evidence-backed, and scannable. Escalate blocking approvals to #priority-triage as decision cards.',
  compiled_preferences:
    'Prefers dense bullet briefs, domain-sanitized links, and 3–5 card carousels for comparative research.',
  quiet_hours: {
    enabled: false,
    start: '22:00',
    end: '07:00',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  },
  voice_settings: {
    engine: DEFAULT_VOICE_SETTINGS.engine,
    pipecat: {
      signaling_url: DEFAULT_VOICE_SETTINGS.pipecat.signaling_url,
      ice_servers: [...DEFAULT_ICE_SERVERS],
    },
    gemini_live: {
      model: DEFAULT_VOICE_SETTINGS.gemini_live.model,
      allowed_channels: [...DEFAULT_GEMINI_VOICE_CHANNELS],
    },
  },
});

function sanitizeVoiceSettings(input: VoiceSettings): VoiceSettings {
  const engine = input.engine === 'gemini_live' ? 'gemini_live' : 'pipecat';
  const signalingUrl = (input.pipecat?.signaling_url ?? '').trim().slice(0, 512);
  const rawIce = Array.isArray(input.pipecat?.ice_servers) ? input.pipecat.ice_servers : [];
  const iceServers = rawIce
    .map((s) => String(s).trim().slice(0, 512))
    .filter((s) => s.length > 0)
    .slice(0, 10);

  const model = (input.gemini_live?.model ?? 'gemini-4-live').trim().slice(0, 80) || 'gemini-4-live';
  const rawChannels = Array.isArray(input.gemini_live?.allowed_channels)
    ? input.gemini_live.allowed_channels
    : [];
  const allowedChannels = Array.from(
    new Set(rawChannels.filter((ch): ch is string => isValidChannel(ch))),
  ).slice(0, 20);

  return {
    engine,
    pipecat: {
      signaling_url: signalingUrl,
      ice_servers: iceServers.length > 0 ? iceServers : [...DEFAULT_ICE_SERVERS],
    },
    gemini_live: {
      model,
      allowed_channels: allowedChannels,
    },
  };
}


export type GithubMirrorResult =
  | { ok: true; number: number; url: string }
  | { ok: false; message: string };

export function useArcFeedData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [channelRecords, setChannelRecords] = useState<ChannelRecord[]>([]);
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [reactions, setReactions] = useState<ReactionRecord[]>([]);
  const [oauthClients, setOauthClients] = useState<OAuthClientRecord[]>([]);
  const [oauthTokens, setOauthTokens] = useState<OAuthTokenRecord[]>([]);
  const [directChats, setDirectChats] = useState<DirectChatRecord[]>([]);
  const [issueReports, setIssueReports] = useState<IssueReportRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [refreshingPreferences, setRefreshingPreferences] = useState(false);
  const [lastCompiledAt, setLastCompiledAt] = useState<string | null>(null);
  const [preferenceActivityCount, setPreferenceActivityCount] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const syncingIdsRef = useRef<Set<string>>(new Set());
  const loadedCollectionsRef = useRef({
    agents: false,
    posts: false,
    comments: false,
    reactions: false,
    oauthClients: false,
    oauthTokens: false,
    directChats: false,
  });
  const compilingPrefsRef = useRef(false);
  const activityCountRef = useRef(0);
  const latestDataRef = useRef<{
    posts: PostRecord[];
    comments: CommentRecord[];
    reactions: ReactionRecord[];
  }>({ posts: [], comments: [], reactions: [] });

  latestDataRef.current = { posts, comments, reactions };

  // 1. Auth readiness gate + optional ALLOWED_OWNER_EMAIL enforcement
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        if (!active) return;
        setUser(null);
        setAuthReady(true);
        setProfile(null);
        setAgents([]);
        setChannelRecords([]);
        setPosts([]);
        setComments([]);
        setReactions([]);
        setOauthClients([]);
        setOauthTokens([]);
        setDirectChats([]);
        setDataLoading(false);
        return;
      }

      if (getRuntimeConfig()?.ownerRestrictionEnabled) {
        const verdict = await verifyOwnerAccess(firebaseUser);
        if (!active) return;
        if (!verdict.allowed) {
          setAuthError(
            verdict.error ||
              'Access denied. This private ArcFeed instance is restricted to its configured owner.',
          );
          setUser(null);
          setAuthReady(true);
          setDataLoading(false);
          await logOut().catch(() => {});
          return;
        }
      }

      if (!active) return;
      setAuthError(null);
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const uid = user?.uid ?? null;
  const userEmail = user?.email ?? '';

  // Load persisted interaction counter for 10-action preference auto-compile cadence
  useEffect(() => {
    if (!uid) {
      activityCountRef.current = 0;
      setPreferenceActivityCount(0);
      return;
    }
    try {
      const stored = Number(window.localStorage.getItem(`arcfeed_pref_activity_${uid}`) || '0');
      const safeCount = Number.isFinite(stored) && stored >= 0 ? Math.floor(stored) : 0;
      activityCountRef.current = safeCount;
      setPreferenceActivityCount(safeCount);
    } catch {
      activityCountRef.current = 0;
      setPreferenceActivityCount(0);
    }
  }, [uid]);

  // 2. Ensure users/{uid} exists & load profile
  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;
    const userRef = doc(db, 'users', uid);

    (async () => {
      try {
        const snap = await getDoc(userRef);
        if (!active) return;
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        } else {
          const initial = DEFAULT_PROFILE(userEmail || 'user@arcfeed.local');
          await setDoc(userRef, initial);
          if (active) setProfile(initial);
        }
      } catch (err) {
        if (active) {
          setRuntimeError(err instanceof Error ? err.message : String(err));
        }
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }
    })();

    return () => {
      active = false;
    };
  }, [authReady, uid, userEmail]);

  // 3. Bounded live Firestore listeners strictly scoped by user_id
  useEffect(() => {
    if (!authReady || !uid) return;
    setDataLoading(true);

    const agentsQ = query(collection(db, 'agents'), where('user_id', '==', uid), limit(50));
    const channelsQ = query(collection(db, 'channels'), where('user_id', '==', uid), limit(50));
    const postsQ = query(collection(db, 'posts'), where('user_id', '==', uid), limit(100));
    const commentsQ = query(collection(db, 'comments'), where('user_id', '==', uid), limit(250));
    const reactionsQ = query(collection(db, 'reactions'), where('user_id', '==', uid), limit(250));
    const oauthClientsQ = query(
      collection(db, 'oauth_clients'),
      where('user_id', '==', uid),
      limit(50),
    );
    const oauthTokensQ = query(
      collection(db, 'oauth_tokens'),
      where('user_id', '==', uid),
      limit(50),
    );
    const directChatsQ = query(
      collection(db, 'direct_chats'),
      where('user_id', '==', uid),
      limit(100),
    );
    const issueReportsQ = query(
      collection(db, 'issue_reports'),
      where('user_id', '==', uid),
      limit(100),
    );

    let postsLoaded = false;
    const markPostsLoaded = () => {
      if (!postsLoaded) {
        postsLoaded = true;
        setDataLoading(false);
      }
    };
    loadedCollectionsRef.current = {
      agents: false,
      posts: false,
      comments: false,
      reactions: false,
      oauthClients: false,
      oauthTokens: false,
      directChats: false,
    };

    const unsubChannels = onSnapshot(
      channelsQ,
      (snap) => {
        const list: ChannelRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            const statusVal: ChannelStatus =
              raw.status === 'closed' || raw.status === 'deleted' ? raw.status : 'active';
            return {
              id: d.id,
              user_id: String(raw.user_id),
              slug: String(raw.slug),
              description: String(raw.description ?? ''),
              is_private: Boolean(raw.is_private),
              status: statusVal,
              created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
            };
          })
          .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
        setChannelRecords(list);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          console.warn(
            '[ArcFeed] Firestore rules for /channels are not deployed yet. Deploy firestore.rules to enable cross-device channel persistence.',
          );
          return;
        }
        handleFirestoreError(err, OperationType.LIST, 'channels');
      },
    );

    const unsubAgents = onSnapshot(
      agentsQ,
      (snap) => {
        const list: AgentRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              user_id: String(raw.user_id),
              name: String(raw.name),
              platform: raw.platform as AgentPlatform,
              auth_type: raw.auth_type as AgentAuthType,
              api_key_hash: String(raw.api_key_hash),
              read_channels: Array.isArray(raw.read_channels) ? raw.read_channels : [],
              write_channels: Array.isArray(raw.write_channels) ? raw.write_channels : [],
              last_active_at: toIsoString(raw.last_active_at),
              created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
            };
          })
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        loadedCollectionsRef.current.agents = true;
        setAgents(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'agents'),
    );

    const unsubPosts = onSnapshot(
      postsQ,
      (snap) => {
        const list: PostRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              user_id: String(raw.user_id),
              agent_id: String(raw.agent_id),
              agent_name: String(raw.agent_name),
              agent_platform: raw.agent_platform as PostAuthorPlatform,
              channel: String(raw.channel),
              post_type: raw.post_type,
              priority: raw.priority,
              title: String(raw.title),
              body_md: String(raw.body_md ?? ''),
              image_urls: Array.isArray(raw.image_urls) ? raw.image_urls : [],
              cards: Array.isArray(raw.cards) ? raw.cards : [],
              source_app: String(raw.source_app ?? ''),
              status: raw.status ?? 'active',
              decision_outcome: raw.decision_outcome ?? null,
              read_by_user: Boolean(raw.read_by_user),
              created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
              ...(raw.link_url ? { link_url: String(raw.link_url) } : {}),
              ...(raw.link_label ? { link_label: String(raw.link_label) } : {}),
              ...(Array.isArray(raw.decision_actions)
                ? { decision_actions: raw.decision_actions.map(String) }
                : {}),
              ...(Array.isArray(raw.mentions) ? { mentions: raw.mentions.map(String) } : {}),
            };
          })
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        loadedCollectionsRef.current.posts = true;
        setPosts(list);
        markPostsLoaded();
      },
      (err) => {
        markPostsLoaded();
        handleFirestoreError(err, OperationType.LIST, 'posts');
      },
    );

    const unsubComments = onSnapshot(
      commentsQ,
      (snap) => {
        const list: CommentRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              post_id: String(raw.post_id),
              user_id: String(raw.user_id),
              author_type: raw.author_type,
              author_id: String(raw.author_id),
              author_name: String(raw.author_name),
              body_md: String(raw.body_md),
              mentions: Array.isArray(raw.mentions) ? raw.mentions : [],
              created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
            };
          })
          .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
        loadedCollectionsRef.current.comments = true;
        setComments(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'comments'),
    );

    const unsubReactions = onSnapshot(
      reactionsQ,
      (snap) => {
        const list: ReactionRecord[] = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            user_id: String(raw.user_id),
            post_id: String(raw.post_id),
            card_index: typeof raw.card_index === 'number' ? raw.card_index : null,
            type: raw.type as ReactionType,
            created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
          };
        });
        loadedCollectionsRef.current.reactions = true;
        setReactions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reactions'),
    );

    const unsubOauthClients = onSnapshot(
      oauthClientsQ,
      (snap) => {
        const list: OAuthClientRecord[] = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            user_id: String(raw.user_id),
            client_id: String(raw.client_id),
            client_name: String(raw.client_name),
            redirect_uris: Array.isArray(raw.redirect_uris) ? raw.redirect_uris : [],
            grant_types: Array.isArray(raw.grant_types) ? raw.grant_types : [],
            response_types: Array.isArray(raw.response_types) ? raw.response_types : [],
            token_endpoint_auth_method: String(raw.token_endpoint_auth_method ?? 'none'),
            agent_id: String(raw.agent_id),
            created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
          };
        });
        loadedCollectionsRef.current.oauthClients = true;
        setOauthClients(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'oauth_clients'),
    );

    const unsubOauthTokens = onSnapshot(
      oauthTokensQ,
      (snap) => {
        const list: OAuthTokenRecord[] = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            user_id: String(raw.user_id),
            client_id: String(raw.client_id),
            agent_id: String(raw.agent_id),
            access_token_hash: String(raw.access_token_hash),
            refresh_token_hash: raw.refresh_token_hash ? String(raw.refresh_token_hash) : null,
            scope: String(raw.scope ?? ''),
            expires_at: String(raw.expires_at),
            revoked: Boolean(raw.revoked),
            created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
          };
        });
        loadedCollectionsRef.current.oauthTokens = true;
        setOauthTokens(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'oauth_tokens'),
    );

    const unsubDirectChats = onSnapshot(
      directChatsQ,
      (snap) => {
        const list: DirectChatRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              user_id: String(raw.user_id),
              agent_id: String(raw.agent_id),
              agent_name: String(raw.agent_name),
              agent_platform: raw.agent_platform as AgentPlatform,
              connection_mode: (raw.connection_mode as DirectChatConnectionMode) || 'mcp_inbox',
              title: String(raw.title || 'New conversation'),
              archived: Boolean(raw.archived),
              last_message_preview: String(raw.last_message_preview ?? ''),
              message_count: typeof raw.message_count === 'number' ? raw.message_count : 0,
              last_message_at:
                toIsoString(raw.last_message_at) ??
                toIsoString(raw.created_at) ??
                new Date().toISOString(),
              created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
            };
          })
          .sort((a, b) => Date.parse(b.last_message_at) - Date.parse(a.last_message_at));
        loadedCollectionsRef.current.directChats = true;
        setDirectChats(list);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          console.warn('[ArcFeed] Firestore rules for /direct_chats need deployment.');
          return;
        }
        handleFirestoreError(err, OperationType.LIST, 'direct_chats');
      },
    );

    const unsubIssueReports = onSnapshot(
      issueReportsQ,
      (snap) => {
        const list: IssueReportRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              user_id: String(raw.user_id),
              reporter_type: (raw.reporter_type === 'user' ? 'user' : 'agent') as 'agent' | 'user',
              reporter_id: String(raw.reporter_id ?? ''),
              reporter_name: String(raw.reporter_name ?? 'Agent'),
              category: (raw.category as IssueReportCategory) || 'bug',
              severity: (raw.severity as IssueReportSeverity) || 'medium',
              title: String(raw.title ?? ''),
              description: String(raw.description ?? ''),
              endpoint_or_tool:
                typeof raw.endpoint_or_tool === 'string' ? raw.endpoint_or_tool : null,
              http_status: typeof raw.http_status === 'number' ? raw.http_status : null,
              repro_steps: String(raw.repro_steps ?? ''),
              status: (raw.status === 'resolved' ? 'resolved' : 'open') as IssueReportStatus,
              sanitized: Boolean(raw.sanitized),
              created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
              github_issue_number:
                typeof raw.github_issue_number === 'number' ? raw.github_issue_number : null,
              github_issue_url: typeof raw.github_issue_url === 'string' ? raw.github_issue_url : null,
            };
          })
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        setIssueReports(list);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          console.warn('[ArcFeed] Firestore rules for /issue_reports need deployment.');
          return;
        }
        handleFirestoreError(err, OperationType.LIST, 'issue_reports');
      },
    );

    return () => {
      unsubChannels();
      unsubAgents();
      unsubPosts();
      unsubComments();
      unsubReactions();
      unsubOauthClients();
      unsubOauthTokens();
      unsubDirectChats();
      unsubIssueReports();
    };
  }, [authReady, uid]);

  // Helper: post a saved report to GitHub issues (server holds the token) and store the link.
  const mirrorReportToGithub = useCallback(
    async (
      report: Omit<IssueReportRecord, 'created_at'>,
      ownerConfirmed = false,
    ): Promise<GithubMirrorResult> => {
      if (!user) return { ok: false, message: 'Sign in required.' };
      try {
        const idToken = await user.getIdToken();
        const resp = await fetch('/api/issues/github', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ report, owner_confirmed: ownerConfirmed }),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          number?: number;
          url?: string;
          error?: string;
        };
        if (!resp.ok || typeof json.number !== 'number' || typeof json.url !== 'string') {
          return { ok: false, message: json.error || `GitHub sync failed (${resp.status}).` };
        }
        await updateDoc(doc(db, 'issue_reports', report.id), {
          github_issue_number: json.number,
          github_issue_url: json.url,
        });
        return { ok: true, number: json.number, url: json.url };
      } catch (err) {
        console.warn('[ArcFeed] GitHub issue sync failed:', err);
        return { ok: false, message: 'Could not reach the server.' };
      }
    },
    [user],
  );

  // Helper: Flush external agent mutations received from /api/v1/* or /mcp into Firestore
  const applyPendingMutations = useCallback(
    async (mutations: PendingMutation[]) => {
      if (!user || mutations.length === 0) return;
      const ackIds: string[] = [];

      for (const mut of mutations) {
        if (syncingIdsRef.current.has(mut.id)) continue;
        syncingIdsRef.current.add(mut.id);
        try {
          if (mut.kind === 'create_post' && mut.post && mut.post.user_id === user.uid) {
            const p = mut.post;
            await setDoc(doc(db, 'posts', p.id), {
              user_id: user.uid,
              agent_id: p.agent_id,
              agent_name: p.agent_name.slice(0, 80),
              agent_platform: p.agent_platform,
              channel: p.channel,
              post_type: p.post_type,
              priority: p.priority,
              title: p.title.slice(0, 240),
              body_md: p.body_md.slice(0, 12000),
              image_urls: p.image_urls.slice(0, 10),
              cards: p.cards.slice(0, 10),
              source_app: p.source_app.slice(0, 80),
              status: 'active',
              decision_outcome: null,
              read_by_user: false,
              created_at: serverTimestamp(),
              ...(p.link_url ? { link_url: p.link_url.slice(0, 512) } : {}),
              ...(p.link_label ? { link_label: p.link_label.slice(0, 120) } : {}),
              ...(p.decision_actions?.length
                ? { decision_actions: p.decision_actions.slice(0, 6) }
                : {}),
              ...(p.mentions?.length ? { mentions: p.mentions.slice(0, 15) } : {}),
            });
            ackIds.push(mut.id);
          } else if (
            mut.kind === 'create_comment' &&
            mut.comment &&
            mut.comment.user_id === user.uid
          ) {
            const c = mut.comment;
            await setDoc(doc(db, 'comments', c.id), {
              post_id: c.post_id,
              user_id: user.uid,
              author_type: c.author_type,
              author_id: c.author_id,
              author_name: c.author_name.slice(0, 80),
              body_md: c.body_md.slice(0, 4000),
              mentions: c.mentions.slice(0, 15),
              created_at: serverTimestamp(),
            });
            ackIds.push(mut.id);
          } else if (mut.kind === 'agent_heartbeat' && mut.agent_id) {
            await updateDoc(doc(db, 'agents', mut.agent_id), {
              last_active_at: serverTimestamp(),
            });
            ackIds.push(mut.id);
          } else if (
            mut.kind === 'create_oauth_token' &&
            mut.token &&
            mut.token.user_id === user.uid
          ) {
            const t = mut.token;
            await setDoc(doc(db, 'oauth_tokens', t.id), {
              user_id: user.uid,
              client_id: t.client_id,
              agent_id: t.agent_id,
              access_token_hash: t.access_token_hash,
              refresh_token_hash: t.refresh_token_hash,
              scope: t.scope.slice(0, 500),
              expires_at: t.expires_at,
              revoked: Boolean(t.revoked),
              created_at: serverTimestamp(),
            });
            ackIds.push(mut.id);
          } else if (
            mut.kind === 'update_oauth_token' &&
            mut.token &&
            mut.token.user_id === user.uid
          ) {
            const t = mut.token;
            await updateDoc(doc(db, 'oauth_tokens', t.id), {
              access_token_hash: t.access_token_hash,
              refresh_token_hash: t.refresh_token_hash,
              expires_at: t.expires_at,
            });
            ackIds.push(mut.id);
          } else if (
            mut.kind === 'create_direct_chat_message' &&
            mut.message &&
            mut.chat_id &&
            mut.message.user_id === user.uid
          ) {
            const m = mut.message;
            await setDoc(doc(db, 'direct_chats', mut.chat_id, 'messages', m.id), {
              chat_id: mut.chat_id,
              user_id: user.uid,
              role: m.role,
              author_name: m.author_name.slice(0, 80),
              content: m.content.slice(0, 16000),
              status: m.status,
              promoted_post_id: m.promoted_post_id ?? null,
              created_at: serverTimestamp(),
            });
            const chatSnap = await getDoc(doc(db, 'direct_chats', mut.chat_id));
            if (chatSnap.exists()) {
              const currentCount = Number(chatSnap.data().message_count ?? 0);
              await updateDoc(doc(db, 'direct_chats', mut.chat_id), {
                last_message_preview: m.content.replace(/\s+/g, ' ').trim().slice(0, 180),
                message_count: currentCount + 1,
                last_message_at: serverTimestamp(),
              });
            }
            ackIds.push(mut.id);
          } else if (
            mut.kind === 'create_issue_report' &&
            mut.report &&
            mut.report.user_id === user.uid
          ) {
            const r = mut.report;
            await setDoc(doc(db, 'issue_reports', r.id), {
              user_id: user.uid,
              reporter_type: r.reporter_type,
              reporter_id: r.reporter_id,
              reporter_name: r.reporter_name.slice(0, 80),
              category: r.category,
              severity: r.severity,
              title: r.title.slice(0, 200),
              description: r.description.slice(0, 4000),
              endpoint_or_tool: r.endpoint_or_tool ? r.endpoint_or_tool.slice(0, 160) : null,
              http_status: typeof r.http_status === 'number' ? r.http_status : null,
              repro_steps: (r.repro_steps ?? '').slice(0, 2000),
              status: r.status === 'resolved' ? 'resolved' : 'open',
              sanitized: Boolean(r.sanitized),
              created_at: serverTimestamp(),
            });
            ackIds.push(mut.id);
            void mirrorReportToGithub({ ...r, user_id: user.uid });
          }
        } catch (err) {
          console.error('[ArcFeedBridge] Failed to flush mutation:', mut.id, err);
        } finally {
          syncingIdsRef.current.delete(mut.id);
        }
      }

      if (ackIds.length > 0) {
        try {
          const idToken = await user.getIdToken();
          await fetch('/api/internal/ack', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ ids: ackIds }),
          });
        } catch {
          // Will retry on next sync
        }
      }
    },
    [user],
  );

  // 4. Mirror Firestore state to Express Server Bridge so /api/v1/* and /mcp stay in sync
  useEffect(() => {
    if (!authReady || !user || dataLoading) return;
    const timer = setTimeout(async () => {
      try {
        const loaded = loadedCollectionsRef.current;
        const syncPayload: Record<string, unknown> = { profile };
        if (loaded.agents) syncPayload.agents = agents;
        if (loaded.posts) syncPayload.posts = posts;
        if (loaded.comments) syncPayload.comments = comments;
        if (loaded.reactions) syncPayload.reactions = reactions;
        if (loaded.oauthClients) syncPayload.oauthClients = oauthClients;
        if (loaded.oauthTokens) syncPayload.oauthTokens = oauthTokens;
        if (loaded.directChats) syncPayload.directChats = directChats;

        const idToken = await user.getIdToken();
        const resp = await fetch('/api/internal/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(syncPayload),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { pending?: PendingMutation[] };
          if (Array.isArray(data.pending) && data.pending.length > 0) {
            await applyPendingMutations(data.pending);
          }
        }
      } catch {
        // Non-fatal offline tolerance
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [
    authReady,
    user,
    dataLoading,
    profile,
    agents,
    posts,
    comments,
    reactions,
    oauthClients,
    oauthTokens,
    directChats,
    applyPendingMutations,
  ]);

  // 5. Auto-reconnecting real-time SSE stream + visibility/online resume sync
  useEffect(() => {
    if (!authReady || !user) return;
    let closed = false;
    let activeController: AbortController | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelayMs = 1500;

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = retryDelayMs;
      retryDelayMs = Math.min(retryDelayMs * 2, 15000);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed) void connect();
      }, delay);
    };

    const connect = async () => {
      if (closed) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      try {
        const idToken = await user.getIdToken();
        const resp = await fetch('/api/internal/stream', {
          headers: { Authorization: `Bearer ${idToken}` },
          signal: controller.signal,
        });
        if (!resp.ok || !resp.body) {
          scheduleReconnect();
          return;
        }

        // Connected cleanly — reset backoff and mark sync timestamp
        retryDelayMs = 1500;
        setLastSyncedAt(new Date().toISOString());

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const eventLine = frame.split('\n').find((l) => l.startsWith('event: '));
            const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            const eventName = eventLine ? eventLine.slice(7).trim() : 'message';
            try {
              const parsed = JSON.parse(dataLine.slice(6));
              if (eventName === 'pending' && Array.isArray(parsed)) {
                await applyPendingMutations(parsed);
                setLastSyncedAt(new Date().toISOString());
              } else if (eventName === 'mutation' && parsed) {
                await applyPendingMutations([parsed]);
                setLastSyncedAt(new Date().toISOString());
              }
            } catch {
              // Ignore malformed heartbeat frames
            }
          }
        }

        if (!closed) scheduleReconnect();
      } catch {
        if (!closed && !controller.signal.aborted) {
          scheduleReconnect();
        }
      }
    };

    const handleResume = () => {
      if (closed || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
        return;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      retryDelayMs = 1500;
      void connect();
    };

    void connect();
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      activeController?.abort();
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [authReady, user, applyPendingMutations]);

  // Manual or scheduled feed sync (pulls any pending external agent mutations immediately)
  const refreshFeed = useCallback(async (): Promise<{ syncedMutations: number }> => {
    if (!user) return { syncedMutations: 0 };
    setIsRefreshing(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/internal/pending', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      let syncedMutations = 0;
      if (resp.ok) {
        const data = (await resp.json()) as { pending?: PendingMutation[] };
        if (Array.isArray(data.pending) && data.pending.length > 0) {
          syncedMutations = data.pending.length;
          await applyPendingMutations(data.pending);
        }
      }
      setLastSyncedAt(new Date().toISOString());
      return { syncedMutations };
    } catch {
      return { syncedMutations: 0 };
    } finally {
      setIsRefreshing(false);
    }
  }, [user, applyPendingMutations]);

  // =========================================================================
  // Mutations
  // =========================================================================

  const createAgent = useCallback(
    async (input: {
      name: string;
      platform: AgentPlatform;
      auth_type: AgentAuthType;
      read_channels: string[];
      write_channels: string[];
    }): Promise<{ agent: AgentRecord; rawApiKey: string }> => {
      if (!user) throw new Error('Not signed in.');
      const id = generateDocId('agent');
      const rawApiKey = generateScopedApiKey();
      const apiKeyHash = await sha256Hex(rawApiKey);
      const cleanName = input.name.trim().slice(0, 80);

      const payload = {
        user_id: user.uid,
        name: cleanName,
        platform: input.platform,
        auth_type: input.auth_type,
        api_key_hash: apiKeyHash,
        read_channels: input.read_channels.slice(0, 20),
        write_channels: input.write_channels.slice(0, 20),
        last_active_at: null,
        created_at: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'agents', id), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `agents/${id}`);
      }

      const created: AgentRecord = {
        id,
        user_id: user.uid,
        name: cleanName,
        platform: input.platform,
        auth_type: input.auth_type,
        api_key_hash: apiKeyHash,
        read_channels: payload.read_channels,
        write_channels: payload.write_channels,
        last_active_at: null,
        created_at: new Date().toISOString(),
      };

      // Immediately sync new agent to Express server so the API key works right away
      try {
        const idToken = await user.getIdToken();
        await fetch('/api/internal/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ agents: [created, ...agents] }),
        });
      } catch {
        // Debounced effect will also sync
      }

      return { agent: created, rawApiKey };
    },
    [user, agents],
  );

  const updateAgentChannels = useCallback(
    async (agentId: string, readChannels: string[], writeChannels: string[]) => {
      if (!user) return;
      const nextRead = readChannels.slice(0, 20);
      const nextWrite = writeChannels.slice(0, 20);
      try {
        await updateDoc(doc(db, 'agents', agentId), {
          read_channels: nextRead,
          write_channels: nextWrite,
        });
        const idToken = await user.getIdToken();
        const updatedAgents = agents.map((a) =>
          a.id === agentId ? { ...a, read_channels: nextRead, write_channels: nextWrite } : a,
        );
        await fetch('/api/internal/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ agents: updatedAgents }),
        }).catch(() => {});
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `agents/${agentId}`);
      }
    },
    [user, agents],
  );

  const rotateAgentKey = useCallback(
    async (agentId: string): Promise<string> => {
      if (!user) throw new Error('Not signed in.');
      const rawApiKey = generateScopedApiKey();
      const apiKeyHash = await sha256Hex(rawApiKey);
      try {
        await updateDoc(doc(db, 'agents', agentId), {
          api_key_hash: apiKeyHash,
        });
        const idToken = await user.getIdToken();
        const updatedAgents = agents.map((a) =>
          a.id === agentId ? { ...a, api_key_hash: apiKeyHash } : a,
        );
        await fetch('/api/internal/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ agents: updatedAgents }),
        }).catch(() => {});
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `agents/${agentId}`);
      }
      return rawApiKey;
    },
    [user, agents],
  );

  const deleteAgent = useCallback(
    async (agentId: string) => {
      if (!user) return;
      try {
        // Clean up any OAuth tokens & clients linked to this agent
        for (const tok of oauthTokens.filter((t) => t.agent_id === agentId)) {
          await deleteDoc(doc(db, 'oauth_tokens', tok.id));
        }
        for (const cli of oauthClients.filter((c) => c.agent_id === agentId)) {
          await deleteDoc(doc(db, 'oauth_clients', cli.id));
        }
        await deleteDoc(doc(db, 'agents', agentId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `agents/${agentId}`);
      }
    },
    [user, oauthTokens, oauthClients],
  );

  const refreshCompiledPreferences = useCallback(
    async (options?: {
      silent?: boolean;
      extraComments?: CommentRecord[];
      extraReactions?: ReactionRecord[];
    }) => {
      if (!user) {
        if (options?.silent) return null;
        throw new Error('Not signed in.');
      }
      if (compilingPrefsRef.current) return null;
      compilingPrefsRef.current = true;
      setRefreshingPreferences(true);

      try {
        const idToken = await user.getIdToken();
        const snapshotPosts = latestDataRef.current.posts;
        const snapshotComments = options?.extraComments
          ? [...latestDataRef.current.comments, ...options.extraComments]
          : latestDataRef.current.comments;
        const snapshotReactions = options?.extraReactions
          ? [...latestDataRef.current.reactions, ...options.extraReactions]
          : latestDataRef.current.reactions;

        const resp = await fetch('/api/internal/compile-preferences', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            posts: snapshotPosts,
            comments: snapshotComments,
            reactions: snapshotReactions,
          }),
        });

        const data = (await resp.json()) as {
          compiled_preferences?: string;
          signal_counts?: {
            saved_posts: number;
            saved_cards: number;
            upvotes: number;
            downvotes: number;
            comments: number;
          };
          compiled_at?: string;
          error?: string;
        };

        if (!resp.ok || !data.compiled_preferences) {
          throw new Error(data.error || 'Failed to compile preference profile.');
        }

        const compiled = data.compiled_preferences.slice(0, 4000);
        await updateDoc(doc(db, 'users', user.uid), {
          compiled_preferences: compiled,
        });

        setProfile((prev) =>
          prev
            ? { ...prev, compiled_preferences: compiled }
            : { ...DEFAULT_PROFILE(user.email ?? 'user@arcfeed.local'), compiled_preferences: compiled },
        );
        const compiledAt = data.compiled_at ?? new Date().toISOString();
        setLastCompiledAt(compiledAt);

        return {
          compiled_preferences: compiled,
          signal_counts: data.signal_counts ?? {
            saved_posts: 0,
            saved_cards: 0,
            upvotes: 0,
            downvotes: 0,
            comments: 0,
          },
          compiled_at: compiledAt,
        };
      } catch (err) {
        if (!options?.silent) {
          throw err;
        }
        return null;
      } finally {
        compilingPrefsRef.current = false;
        setRefreshingPreferences(false);
      }
    },
    [user],
  );

  const recordPreferenceActivity = useCallback(
    (extras?: { extraComments?: CommentRecord[]; extraReactions?: ReactionRecord[] }) => {
      if (!user) return;
      const nextCount = activityCountRef.current + 1;
      activityCountRef.current = nextCount;
      setPreferenceActivityCount(nextCount);
      try {
        window.localStorage.setItem(`arcfeed_pref_activity_${user.uid}`, String(nextCount));
      } catch {
        // Ignore storage quota issues
      }
      if (nextCount > 0 && nextCount % 10 === 0) {
        void refreshCompiledPreferences({
          silent: true,
          extraComments: extras?.extraComments,
          extraReactions: extras?.extraReactions,
        });
      }
    },
    [user, refreshCompiledPreferences],
  );

  const resolveDecision = useCallback(
    async (post: PostRecord, outcome: string) => {
      if (!user || post.status !== 'active') return;
      const cleanOutcome = outcome.trim().slice(0, 80) || 'approved';
      try {
        await updateDoc(doc(db, 'posts', post.id), {
          status: 'resolved',
          decision_outcome: cleanOutcome,
          read_by_user: true,
        });

        const label =
          cleanOutcome === 'approved'
            ? 'Approved'
            : cleanOutcome === 'rejected'
              ? 'Rejected'
              : cleanOutcome === 'snoozed'
                ? 'Snoozed 4h'
                : cleanOutcome;
        const agentHandle = slugifyAgentHandle(post.agent_name);
        const commentBody = `Decision recorded: **${label}**${agentHandle ? ` (@${agentHandle})` : ''}.`;
        const commentId = generateDocId('cmt');
        const authorName = user.displayName || user.email?.split('@')[0] || 'You';
        const mentions = agentHandle ? [agentHandle] : [];
        await setDoc(doc(db, 'comments', commentId), {
          post_id: post.id,
          user_id: user.uid,
          author_type: 'user',
          author_id: user.uid,
          author_name: authorName,
          body_md: commentBody,
          mentions,
          created_at: serverTimestamp(),
        });

        recordPreferenceActivity({
          extraComments: [
            {
              id: commentId,
              post_id: post.id,
              user_id: user.uid,
              author_type: 'user',
              author_id: user.uid,
              author_name: authorName,
              body_md: commentBody,
              mentions,
              created_at: new Date().toISOString(),
            },
          ],
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
      }
    },
    [user, recordPreferenceActivity],
  );

  const createUserPost = useCallback(
    async (input: {
      channel: string;
      post_type: PostType;
      priority: PostPriority;
      title: string;
      body_md: string;
      source_app?: string;
      image_urls?: string[];
      cards?: CarouselCard[];
      link_url?: string | null;
      link_label?: string | null;
      decision_actions?: string[];
      mentions?: string[];
    }): Promise<PostRecord> => {
      if (!user) throw new Error('Not signed in.');
      if (!isValidChannel(input.channel) || input.channel === SAVED_CHANNEL) {
        throw new Error('Select a valid destination channel.');
      }

      const id = generateDocId('post');
      const authorName = user.displayName || user.email?.split('@')[0] || 'You';
      const title = input.title.trim().slice(0, 240);
      if (!title) throw new Error('Title is required.');
      const bodyMd = input.body_md.trim().slice(0, 12000);
      const sourceApp = (input.source_app?.trim() || 'User').slice(0, 80);
      const imageUrls = (input.image_urls ?? []).filter(Boolean).slice(0, 10);
      const cards = (input.cards ?? []).slice(0, 10).map((c) => ({
        title: c.title.trim().slice(0, 200),
        body: c.body.trim().slice(0, 2000),
        ...(c.image_url ? { image_url: c.image_url.trim().slice(0, 512) } : {}),
        ...(c.link_url ? { link_url: c.link_url.trim().slice(0, 512) } : {}),
        ...(c.link_label ? { link_label: c.link_label.trim().slice(0, 120) } : {}),
      }));
      const linkUrl = input.link_url?.trim() ? input.link_url.trim().slice(0, 512) : null;
      const linkLabel = input.link_label?.trim() ? input.link_label.trim().slice(0, 120) : null;
      const decisionActions = (input.decision_actions ?? [])
        .map((a) => a.trim().slice(0, 48))
        .filter(Boolean)
        .slice(0, 6);
      const mentions = Array.from(
        new Set([
          ...(input.mentions ?? []).map((m) => m.replace(/^@/, '').trim().toLowerCase()),
          ...parseMentions(`${title} ${bodyMd}`),
        ]),
      )
        .filter(Boolean)
        .slice(0, 15);

      const firestoreDoc: Record<string, unknown> = {
        user_id: user.uid,
        agent_id: `user_${user.uid.slice(0, 40)}`,
        agent_name: authorName.slice(0, 80),
        agent_platform: 'user',
        channel: input.channel,
        post_type: input.post_type,
        priority: input.priority,
        title,
        body_md: bodyMd,
        image_urls: imageUrls,
        cards,
        source_app: sourceApp,
        status: 'active',
        decision_outcome: null,
        read_by_user: true,
        created_at: serverTimestamp(),
      };

      if (linkUrl) firestoreDoc.link_url = linkUrl;
      if (linkLabel) firestoreDoc.link_label = linkLabel;
      if (decisionActions.length > 0) firestoreDoc.decision_actions = decisionActions;
      if (mentions.length > 0) firestoreDoc.mentions = mentions;

      try {
        await setDoc(doc(db, 'posts', id), firestoreDoc);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `posts/${id}`);
      }

      const created: PostRecord = {
        id,
        user_id: user.uid,
        agent_id: `user_${user.uid.slice(0, 40)}`,
        agent_name: authorName.slice(0, 80),
        agent_platform: 'user',
        channel: input.channel,
        post_type: input.post_type,
        priority: input.priority,
        title,
        body_md: bodyMd,
        image_urls: imageUrls,
        cards,
        source_app: sourceApp,
        status: 'active',
        decision_outcome: null,
        read_by_user: true,
        created_at: new Date().toISOString(),
        ...(linkUrl ? { link_url: linkUrl } : {}),
        ...(linkLabel ? { link_label: linkLabel } : {}),
        ...(decisionActions.length > 0 ? { decision_actions: decisionActions } : {}),
        ...(mentions.length > 0 ? { mentions } : {}),
      };

      // Sync immediately so targeted @mentioned agents see it right away in get_mentions_inbox
      try {
        const idToken = await user.getIdToken();
        await fetch('/api/internal/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ posts: [created, ...posts] }),
        });
      } catch {
        // Debounced effect will also mirror
      }

      return created;
    },
    [user, posts],
  );

  const unsavePostCompletely = useCallback(
    async (postId: string) => {
      if (!user) return;
      const toRemove = reactions.filter((r) => r.post_id === postId && r.type === 'save');
      for (const rxn of toRemove) {
        try {
          await deleteDoc(doc(db, 'reactions', rxn.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `reactions/${rxn.id}`);
        }
      }
    },
    [user, reactions],
  );

  // Direct Chat CRUD
  const createDirectChat = useCallback(
    async (input: {
      agent_id: string;
      agent_name: string;
      agent_platform: AgentPlatform;
      connection_mode: DirectChatConnectionMode;
      title?: string;
    }): Promise<DirectChatRecord> => {
      if (!user) throw new Error('Not signed in.');
      const id = generateDocId('chat');
      const title = (input.title?.trim() || `Chat with ${input.agent_name}`).slice(0, 140);
      const nowIso = new Date().toISOString();

      try {
        await setDoc(doc(db, 'direct_chats', id), {
          user_id: user.uid,
          agent_id: input.agent_id,
          agent_name: input.agent_name.slice(0, 80),
          agent_platform: input.agent_platform,
          connection_mode: input.connection_mode,
          title,
          archived: false,
          last_message_preview: '',
          message_count: 0,
          last_message_at: serverTimestamp(),
          created_at: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `direct_chats/${id}`);
      }

      return {
        id,
        user_id: user.uid,
        agent_id: input.agent_id,
        agent_name: input.agent_name.slice(0, 80),
        agent_platform: input.agent_platform,
        connection_mode: input.connection_mode,
        title,
        archived: false,
        last_message_preview: '',
        message_count: 0,
        last_message_at: nowIso,
        created_at: nowIso,
      };
    },
    [user],
  );

  const renameDirectChat = useCallback(
    async (chatId: string, nextTitle: string) => {
      if (!user) return;
      const clean = nextTitle.trim().slice(0, 140);
      if (!clean) return;
      try {
        await updateDoc(doc(db, 'direct_chats', chatId), { title: clean });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `direct_chats/${chatId}`);
      }
    },
    [user],
  );

  const archiveDirectChat = useCallback(
    async (chatId: string, archived: boolean) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'direct_chats', chatId), { archived });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `direct_chats/${chatId}`);
      }
    },
    [user],
  );

  const deleteDirectChat = useCallback(
    async (chatId: string) => {
      if (!user) return;
      try {
        await deleteDoc(doc(db, 'direct_chats', chatId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `direct_chats/${chatId}`);
      }
    },
    [user],
  );

  const markChatMessagePromoted = useCallback(
    async (chatId: string, messageId: string, postId: string) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'direct_chats', chatId, 'messages', messageId), {
          promoted_post_id: postId,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `direct_chats/${chatId}/messages/${messageId}`);
      }
    },
    [user],
  );

  const dismissPost = useCallback(
    async (post: PostRecord) => {
      if (!user || post.status !== 'active') return;
      try {
        await updateDoc(doc(db, 'posts', post.id), {
          status: 'dismissed',
          decision_outcome: post.decision_outcome,
          read_by_user: true,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
      }
    },
    [user],
  );

  const markPostRead = useCallback(
    async (post: PostRecord, isRead = true) => {
      if (!user || post.read_by_user === isRead) return;
      try {
        await updateDoc(doc(db, 'posts', post.id), {
          read_by_user: isRead,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
      }
    },
    [user],
  );

  const addUserComment = useCallback(
    async (postId: string, bodyMd: string) => {
      if (!user) return;
      const trimmed = bodyMd.trim().slice(0, 4000);
      if (!trimmed) return;
      const commentId = generateDocId('cmt');
      const mentions = parseMentions(trimmed);
      const authorName = user.displayName || user.email?.split('@')[0] || 'You';
      try {
        await setDoc(doc(db, 'comments', commentId), {
          post_id: postId,
          user_id: user.uid,
          author_type: 'user',
          author_id: user.uid,
          author_name: authorName,
          body_md: trimmed,
          mentions,
          created_at: serverTimestamp(),
        });

        recordPreferenceActivity({
          extraComments: [
            {
              id: commentId,
              post_id: postId,
              user_id: user.uid,
              author_type: 'user',
              author_id: user.uid,
              author_name: authorName,
              body_md: trimmed,
              mentions,
              created_at: new Date().toISOString(),
            },
          ],
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `comments/${commentId}`);
      }
    },
    [user, recordPreferenceActivity],
  );

  const toggleReaction = useCallback(
    async (postId: string, type: ReactionType, cardIndex: number | null = null) => {
      if (!user) return;
      const existing = reactions.find(
        (r) => r.post_id === postId && r.type === type && r.card_index === cardIndex,
      );

      if (existing) {
        try {
          await deleteDoc(doc(db, 'reactions', existing.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `reactions/${existing.id}`);
        }
        return;
      }

      // If toggling upvote vs downvote on same post, remove the opposite reaction
      if ((type === 'upvote' || type === 'downvote') && cardIndex === null) {
        const oppositeType: ReactionType = type === 'upvote' ? 'downvote' : 'upvote';
        const opposite = reactions.find(
          (r) => r.post_id === postId && r.type === oppositeType && r.card_index === null,
        );
        if (opposite) {
          try {
            await deleteDoc(doc(db, 'reactions', opposite.id));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `reactions/${opposite.id}`);
          }
        }
      }

      const reactionId = generateDocId('rxn');
      try {
        await setDoc(doc(db, 'reactions', reactionId), {
          user_id: user.uid,
          post_id: postId,
          card_index: cardIndex,
          type,
          created_at: serverTimestamp(),
        });

        recordPreferenceActivity({
          extraReactions: [
            {
              id: reactionId,
              user_id: user.uid,
              post_id: postId,
              card_index: cardIndex,
              type,
              created_at: new Date().toISOString(),
            },
          ],
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `reactions/${reactionId}`);
      }
    },
    [user, reactions, recordPreferenceActivity],
  );

  const updatePreferences = useCallback(
    async (next: Pick<UserProfile, 'global_instructions' | 'compiled_preferences' | 'quiet_hours'>) => {
      if (!user) return;
      const sanitized = {
        global_instructions: next.global_instructions.slice(0, 4000),
        compiled_preferences: next.compiled_preferences.slice(0, 4000),
        quiet_hours: {
          enabled: Boolean(next.quiet_hours.enabled),
          start: next.quiet_hours.start.slice(0, 10),
          end: next.quiet_hours.end.slice(0, 10),
          timezone: (next.quiet_hours.timezone || 'UTC').slice(0, 64),
        },
      };
      try {
        await updateDoc(doc(db, 'users', user.uid), sanitized);
        setProfile((prev) =>
          prev ? { ...prev, ...sanitized } : { email: user.email ?? '', ...sanitized },
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user],
  );

  const updateVoiceSettings = useCallback(
    async (next: VoiceSettings) => {
      if (!user) return;
      const sanitized = sanitizeVoiceSettings(next);
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          voice_settings: sanitized,
        });
        setProfile((prev) =>
          prev
            ? { ...prev, voice_settings: sanitized }
            : { ...DEFAULT_PROFILE(user.email ?? 'user@arcfeed.local'), voice_settings: sanitized },
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user],
  );

  const updateAccessControl = useCallback(
    async (next: AccessControlSettings) => {
      if (!user) return;
      const ownerEmail = user.email?.trim().toLowerCase() ?? '';
      const rawEmails = [
        ...(ownerEmail ? [ownerEmail] : []),
        ...(Array.isArray(next.allowed_emails) ? next.allowed_emails : []),
      ];
      const allowed_emails = Array.from(
        new Set(
          rawEmails
            .map((e) => e.trim().toLowerCase().slice(0, 254))
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
        ),
      ).slice(0, 10);

      const authorized_domains = Array.from(
        new Set(
          (Array.isArray(next.authorized_domains) ? next.authorized_domains : [])
            .map((d) =>
              d
                .trim()
                .toLowerCase()
                .replace(/^https?:\/\//, '')
                .replace(/[/?#].*$/, '')
                .replace(/:\d+$/, '')
                .slice(0, 254),
            )
            .filter((d) => d.length > 0 && /^[a-z0-9.-]+$/.test(d)),
        ),
      ).slice(0, 20);

      const sanitized: AccessControlSettings = {
        allowed_emails,
        authorized_domains,
      };

      try {
        await updateDoc(doc(db, 'users', user.uid), {
          access_control: sanitized,
        });
        const nextProfile: UserProfile = profile
          ? { ...profile, access_control: sanitized }
          : { ...DEFAULT_PROFILE(user.email ?? 'user@arcfeed.local'), access_control: sanitized };
        setProfile(nextProfile);

        // Immediately sync updated owner emails to the Express server
        try {
          const idToken = await user.getIdToken();
          await fetch('/api/internal/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ profile: nextProfile }),
          });
        } catch {
          // Non-fatal offline tolerance; debounced sync will retry
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile],
  );

  const voiceSettings: VoiceSettings = profile?.voice_settings
    ? sanitizeVoiceSettings(profile.voice_settings)
    : DEFAULT_VOICE_SETTINGS;

  // Derived channel catalog (always includes protected #main, hides closed/deleted built-ins)
  const { activeChannels, closedChannels, channelMeta } = useMemo(() => {
    const bySlug = new Map<string, ChannelRecord>();
    for (const rec of channelRecords) {
      bySlug.set(rec.slug, rec);
    }

    const hiddenSlugs = new Set<string>();
    const closed: ChannelRecord[] = [];
    for (const rec of bySlug.values()) {
      if (rec.slug === MAIN_CHANNEL) continue;
      if (rec.status === 'closed') {
        hiddenSlugs.add(rec.slug);
        closed.push(rec);
      } else if (rec.status === 'deleted') {
        hiddenSlugs.add(rec.slug);
      }
    }

    const ordered = new Set<string>([MAIN_CHANNEL]);
    for (const ch of DEFAULT_CHANNELS) {
      if (ch !== MAIN_CHANNEL && !hiddenSlugs.has(ch)) {
        ordered.add(ch);
      }
    }
    for (const rec of channelRecords) {
      if (rec.status === 'active' && isValidChannel(rec.slug)) {
        ordered.add(rec.slug);
      }
    }
    for (const a of agents) {
      for (const ch of [...a.read_channels, ...a.write_channels]) {
        if (isValidChannel(ch) && !hiddenSlugs.has(ch)) ordered.add(ch);
      }
    }
    for (const p of posts) {
      if (isValidChannel(p.channel) && !hiddenSlugs.has(p.channel)) {
        ordered.add(p.channel);
      }
    }

    const meta: Record<
      string,
      {
        description: string;
        is_private: boolean;
        isMain: boolean;
        isBuiltIn: boolean;
        status: ChannelStatus;
      }
    > = {};

    const allKnown = new Set<string>([...ordered, ...closed.map((c) => c.slug)]);
    for (const slug of allKnown) {
      const rec = bySlug.get(slug);
      meta[slug] = {
        description:
          rec?.description?.trim() ||
          CHANNEL_DESCRIPTIONS[slug] ||
          'Custom scoped agent channel.',
        is_private: rec ? rec.is_private : PRIVATE_CHANNELS.has(slug),
        isMain: slug === MAIN_CHANNEL,
        isBuiltIn: (DEFAULT_CHANNELS as readonly string[]).includes(slug),
        status: slug === MAIN_CHANNEL ? 'active' : (rec?.status ?? 'active'),
      };
    }

    return {
      activeChannels: Array.from(ordered).filter((slug) => slug !== SAVED_CHANNEL),
      closedChannels: closed.sort((a, b) => a.slug.localeCompare(b.slug)),
      channelMeta: meta,
    };
  }, [channelRecords, agents, posts]);

  const createChannel = useCallback(
    async (input: {
      name: string;
      description?: string;
      is_private?: boolean;
      agentAssignments?: Record<string, { read: boolean; write: boolean }>;
    }): Promise<{ slug: string }> => {
      if (!user) throw new Error('Not signed in.');
      const slug = normalizeChannelSlug(input.name);
      if (!isValidChannel(slug) || slug === SAVED_CHANNEL) {
        throw new Error(
          slug === SAVED_CHANNEL
            ? '#saved is a reserved pinned system channel.'
            : 'Enter a valid channel name using letters, numbers, or hyphens (e.g. #product-launch).',
        );
      }
      if (activeChannels.includes(slug)) {
        throw new Error(`Channel ${slug} already exists.`);
      }

      const cleanDesc = (input.description ?? '').trim().slice(0, 240);
      const isPrivate =
        Boolean(input.is_private) ||
        PRIVATE_CHANNELS.has(slug) ||
        slug === FINANCE_PRIVATE_CHANNEL;
      const existing = channelRecords.find((c) => c.slug === slug);

      try {
        if (existing) {
          await updateDoc(doc(db, 'channels', existing.id), {
            description: cleanDesc || existing.description,
            is_private: isPrivate,
            status: 'active',
          });
        } else {
          const id = generateDocId('chn');
          await setDoc(doc(db, 'channels', id), {
            user_id: user.uid,
            slug,
            description: cleanDesc,
            is_private: isPrivate,
            status: 'active',
            created_at: serverTimestamp(),
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          throw new Error(
            'Firestore rejected /channels write. Deploy the updated firestore.rules file to your Firebase project.',
          );
        }
        handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, 'channels');
      }

      if (input.agentAssignments) {
        for (const agent of agents) {
          const assignment = input.agentAssignments[agent.id];
          if (!assignment) continue;
          const nextRead = assignment.read
            ? Array.from(new Set([...agent.read_channels, slug])).slice(0, 20)
            : agent.read_channels.filter((c) => c !== slug);
          const nextWrite = assignment.write
            ? Array.from(new Set([...agent.write_channels, slug])).slice(0, 20)
            : agent.write_channels.filter((c) => c !== slug);

          const changed =
            nextRead.length !== agent.read_channels.length ||
            nextWrite.length !== agent.write_channels.length ||
            nextRead.some((c, i) => c !== agent.read_channels[i]) ||
            nextWrite.some((c, i) => c !== agent.write_channels[i]);

          if (changed) {
            await updateAgentChannels(agent.id, nextRead, nextWrite);
          }
        }
      }

      return { slug };
    },
    [user, activeChannels, channelRecords, agents, updateAgentChannels],
  );

  const reopenChannel = useCallback(
    async (slug: string) => {
      if (!user) return;
      const existing = channelRecords.find((c) => c.slug === slug);
      if (!existing) return;
      try {
        await updateDoc(doc(db, 'channels', existing.id), {
          status: 'active',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `channels/${existing.id}`);
      }
    },
    [user, channelRecords],
  );

  const closeOrDeleteChannel = useCallback(
    async (
      slug: string,
      mode: 'closed' | 'deleted',
    ): Promise<{ slug: string; mode: 'closed' | 'deleted'; movedPosts: number }> => {
      if (!user) throw new Error('Not signed in.');
      if (slug === MAIN_CHANNEL) {
        throw new Error(`The ${MAIN_CHANNEL} channel cannot be closed or deleted.`);
      }

      // 1. Move all posts in this channel into #main
      const postsToMove = posts.filter((p) => p.channel === slug);
      if (postsToMove.length > 0) {
        try {
          for (let i = 0; i < postsToMove.length; i += 400) {
            const batch = writeBatch(db);
            for (const post of postsToMove.slice(i, i + 400)) {
              batch.update(doc(db, 'posts', post.id), { channel: MAIN_CHANNEL });
            }
            await batch.commit();
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes('permission')) {
            throw new Error(
              `Firestore rejected moving posts to ${MAIN_CHANNEL}. Deploy the updated firestore.rules file to your Firebase project.`,
            );
          }
          handleFirestoreError(err, OperationType.UPDATE, `posts/migrate-to-${MAIN_CHANNEL}`);
        }
      }

      // 2. Remove this channel from every agent's read/write ACLs
      for (const agent of agents) {
        const hasRead = agent.read_channels.includes(slug);
        const hasWrite = agent.write_channels.includes(slug);
        if (!hasRead && !hasWrite) continue;
        const nextRead = agent.read_channels.filter((c) => c !== slug);
        const nextWrite = agent.write_channels.filter((c) => c !== slug);
        await updateAgentChannels(agent.id, nextRead, nextWrite);
      }

      // 3. Remove from Gemini Live voice allowed_channels if present
      if (voiceSettings.gemini_live.allowed_channels.includes(slug)) {
        const nextAllowed = voiceSettings.gemini_live.allowed_channels.filter((c) => c !== slug);
        await updateVoiceSettings({
          ...voiceSettings,
          gemini_live: {
            ...voiceSettings.gemini_live,
            allowed_channels: nextAllowed,
          },
        });
      }

      // 4. Persist closed/deleted state in /channels
      const existing = channelRecords.find((c) => c.slug === slug);
      const isBuiltIn = (DEFAULT_CHANNELS as readonly string[]).includes(slug);

      try {
        if (mode === 'closed') {
          if (existing) {
            await updateDoc(doc(db, 'channels', existing.id), { status: 'closed' });
          } else {
            const id = generateDocId('chn');
            await setDoc(doc(db, 'channels', id), {
              user_id: user.uid,
              slug,
              description: (CHANNEL_DESCRIPTIONS[slug] ?? 'Custom scoped agent channel.').slice(
                0,
                240,
              ),
              is_private: slug === '#local-private',
              status: 'closed',
              created_at: serverTimestamp(),
            });
          }
        } else {
          // mode === 'deleted'
          if (isBuiltIn) {
            if (existing) {
              await updateDoc(doc(db, 'channels', existing.id), { status: 'deleted' });
            } else {
              const id = generateDocId('chn');
              await setDoc(doc(db, 'channels', id), {
                user_id: user.uid,
                slug,
                description: (CHANNEL_DESCRIPTIONS[slug] ?? '').slice(0, 240),
                is_private: slug === '#local-private',
                status: 'deleted',
                created_at: serverTimestamp(),
              });
            }
          } else if (existing) {
            await deleteDoc(doc(db, 'channels', existing.id));
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          throw new Error(
            'Firestore rejected /channels update. Deploy the updated firestore.rules file to your Firebase project.',
          );
        }
        handleFirestoreError(err, OperationType.WRITE, `channels/${existing?.id ?? slug}`);
      }

      return { slug, mode, movedPosts: postsToMove.length };
    },
    [user, posts, agents, channelRecords, voiceSettings, updateAgentChannels, updateVoiceSettings],
  );

  const setChannelAgentAccess = useCallback(
    async (channelSlug: string, agentId: string, access: { read: boolean; write: boolean }) => {
      const agent = agents.find((a) => a.id === agentId);
      if (!agent) return;
      const nextRead = access.read
        ? Array.from(new Set([...agent.read_channels, channelSlug])).slice(0, 20)
        : agent.read_channels.filter((c) => c !== channelSlug);
      const nextWrite = access.write
        ? Array.from(new Set([...agent.write_channels, channelSlug])).slice(0, 20)
        : agent.write_channels.filter((c) => c !== channelSlug);
      await updateAgentChannels(agentId, nextRead, nextWrite);
    },
    [agents, updateAgentChannels],
  );

  const createUserIssueReport = useCallback(
    async (input: {
      category: IssueReportCategory;
      severity: IssueReportSeverity;
      title: string;
      description: string;
      endpoint_or_tool?: string;
      repro_steps?: string;
    }) => {
      if (!user) throw new Error('Sign in required.');
      const combined = `${input.title}\n${input.description}\n${input.endpoint_or_tool ?? ''}\n${input.repro_steps ?? ''}`.toLowerCase();
      if (combined.includes(FINANCE_PRIVATE_CHANNEL)) {
        throw new Error('Issue reports must never include references or data from #finance-private.');
      }
      const cleanTitle = sanitizeTechnicalReportText(input.title).text.slice(0, 200);
      const cleanDesc = sanitizeTechnicalReportText(input.description).text.slice(0, 4000);
      const cleanEndpoint = input.endpoint_or_tool
        ? sanitizeTechnicalReportText(input.endpoint_or_tool).text.slice(0, 160)
        : '';
      const cleanRepro = input.repro_steps
        ? sanitizeTechnicalReportText(input.repro_steps).text.slice(0, 2000)
        : '';
      if (!cleanTitle || !cleanDesc) {
        throw new Error('Title and technical description are required.');
      }
      const id = generateDocId('iss');
      const record = {
        id,
        user_id: user.uid,
        reporter_type: 'user' as const,
        reporter_id: user.uid,
        reporter_name: (user.displayName || 'You').slice(0, 80),
        category: input.category,
        severity: input.severity,
        title: cleanTitle,
        description: cleanDesc,
        endpoint_or_tool: cleanEndpoint || null,
        http_status: null,
        repro_steps: cleanRepro,
        status: 'open' as const,
        sanitized: true,
      };
      try {
        const { id: _docId, ...fields } = record;
        await setDoc(doc(db, 'issue_reports', id), { ...fields, created_at: serverTimestamp() });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `issue_reports/${id}`);
      }
      return mirrorReportToGithub(record);
    },
    [user, mirrorReportToGithub],
  );

  const sendIssueReportToGithub = useCallback(
    async (reportId: string): Promise<GithubMirrorResult> => {
      const report = issueReports.find((r) => r.id === reportId);
      if (!report) return { ok: false, message: 'Report not found.' };
      // The owner pressed "Post to GitHub", which also releases agent reports held for review.
      return mirrorReportToGithub(report, true);
    },
    [issueReports, mirrorReportToGithub],
  );

  const toggleIssueReportStatus = useCallback(
    async (reportId: string, nextStatus: IssueReportStatus) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'issue_reports', reportId), { status: nextStatus });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `issue_reports/${reportId}`);
        return;
      }
      // Keep the GitHub issue in step: resolve closes it, reopen opens it.
      try {
        const idToken = await user.getIdToken();
        await fetch('/api/issues/github/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ report_id: reportId, status: nextStatus }),
        });
      } catch (err) {
        console.warn('[ArcFeed] GitHub issue state sync failed:', err);
      }
    },
    [user],
  );

  const deleteIssueReport = useCallback(
    async (reportId: string) => {
      if (!user) return;
      try {
        await deleteDoc(doc(db, 'issue_reports', reportId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `issue_reports/${reportId}`);
      }
    },
    [user],
  );

  const seedDemoPosts = useCallback(async () => {
    if (!user) return { createdPosts: 0, createdAgents: 0 };
    return loadDemoPostsForUser(user.uid, agents);
  }, [user, agents]);

  const interactionsUntilAutoRefresh = 10 - (preferenceActivityCount % 10);

  return {
    user,
    authReady,
    profile,
    voiceSettings,
    agents,
    channelRecords,
    activeChannels,
    closedChannels,
    channelMeta,
    posts,
    comments,
    reactions,
    directChats,
    issueReports,
    dataLoading,
    runtimeError,
    authError,
    refreshingPreferences,
    lastCompiledAt,
    interactionsUntilAutoRefresh,
    isRefreshing,
    lastSyncedAt,
    refreshFeed,
    createAgent,
    updateAgentChannels,
    rotateAgentKey,
    deleteAgent,
    createChannel,
    reopenChannel,
    closeOrDeleteChannel,
    setChannelAgentAccess,
    createUserPost,
    resolveDecision,
    dismissPost,
    markPostRead,
    addUserComment,
    toggleReaction,
    unsavePostCompletely,
    createDirectChat,
    renameDirectChat,
    archiveDirectChat,
    deleteDirectChat,
    markChatMessagePromoted,
    createUserIssueReport,
    toggleIssueReportStatus,
    deleteIssueReport,
    sendIssueReportToGithub,
    updatePreferences,
    updateVoiceSettings,
    updateAccessControl,
    refreshCompiledPreferences,
    seedDemoPosts,
  };
}
