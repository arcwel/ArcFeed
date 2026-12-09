import {
  DEFAULT_GEMINI_VOICE_CHANNELS,
  DEFAULT_ICE_SERVERS,
  isValidChannel,
  type PostRecord,
  type ReactionRecord,
  type VoiceActionEvent,
  type VoiceEngine,
  type VoiceSettings,
} from '../../shared/types';
import { MicPcmStreamer, PcmPlaybackQueue } from './voiceAudio';

export type VoiceSessionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export type PipecatTestStatus = 'idle' | 'testing' | 'ready' | 'unreachable' | 'auth_error';

export interface VoiceTranscriptEntry {
  id: string;
  speaker: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface ServerUiActionPayload {
  id: string;
  tool: 'read_feed' | 'resolve_decision' | 'save_post' | 'add_comment' | 'search_memory';
  label: string;
  timestamp: string;
  post_id?: string;
  outcome?: 'approved' | 'rejected' | 'snoozed';
  card_index?: number | null;
  body_md?: string;
  query?: string;
}

export interface VoiceToolBridge {
  getPosts: () => PostRecord[];
  getReactions: () => ReactionRecord[];
  resolveDecision: (
    post: PostRecord,
    outcome: 'approved' | 'rejected' | 'snoozed',
  ) => Promise<void>;
  savePostOrCard: (postId: string, cardIndex: number | null) => Promise<void>;
  addComment: (postId: string, bodyMd: string) => Promise<void>;
  getIdToken: () => Promise<string>;
  getAuthorName: () => string;
}

export interface VoiceClientCallbacks {
  onStateChange: (state: VoiceSessionState) => void;
  onAudioLevel: (level: number) => void;
  onTranscript: (speaker: 'user' | 'assistant', text: string) => void;
  onAction: (action: VoiceActionEvent) => void;
  onError: (message: string) => void;
  onEnded: () => void;
}

export interface ActiveVoiceTransport {
  engine: VoiceEngine;
  start: () => Promise<void>;
  setMuted: (muted: boolean) => void;
  disconnect: () => void;
}

// =============================================================================
// Local-only storage for optional Pipecat Bearer token (never persisted in Firestore)
// =============================================================================

export function getPipecatBearerToken(uid: string | null | undefined): string {
  if (!uid || typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(`arcfeed_pipecat_secret_${uid}`) || '';
  } catch {
    return '';
  }
}

export function setPipecatBearerToken(uid: string | null | undefined, token: string): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const trimmed = token.trim();
    if (!trimmed) {
      window.localStorage.removeItem(`arcfeed_pipecat_secret_${uid}`);
    } else {
      window.localStorage.setItem(`arcfeed_pipecat_secret_${uid}`, trimmed);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function validatePipecatSignalingUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Signaling endpoint URL is required.' };
  }
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname.endsWith('.local') ||
        /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname));

    if (!isHttps && !isLocalHttp) {
      return {
        ok: false,
        error: 'Use https:// for remote Pipecat servers (or http:// for localhost / LAN).',
      };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Enter a valid URL (e.g., https://voice.yourdomain.com/api/offer).' };
  }
}

export async function testPipecatConnection(
  signalingUrl: string,
  bearerToken?: string,
): Promise<{ status: PipecatTestStatus; detail: string }> {
  const checked = validatePipecatSignalingUrl(signalingUrl);
  if (!checked.ok) {
    return { status: 'unreachable', detail: checked.error };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6000);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (bearerToken?.trim()) {
      headers.Authorization = `Bearer ${bearerToken.trim()}`;
    }

    const resp = await fetch(checked.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'ping' }),
      signal: controller.signal,
    });

    if (resp.status === 401 || resp.status === 403) {
      return {
        status: 'auth_error',
        detail: `Authentication rejected (HTTP ${resp.status}). Check your Bearer token.`,
      };
    }

    // Pipecat /api/offer returns 200 on health or 400/422/405 when probed without an SDP offer
    if (resp.ok || resp.status === 400 || resp.status === 405 || resp.status === 422) {
      return {
        status: 'ready',
        detail: `Signaling server reachable (HTTP ${resp.status}). Ready for WebRTC offer.`,
      };
    }

    return {
      status: 'unreachable',
      detail: `Unexpected HTTP ${resp.status} from signaling server.`,
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 'unreachable',
      detail: isAbort
        ? 'Connection timed out after 6s.'
        : 'Server unreachable or blocked by CORS. Verify the URL and CORS headers on your Pipecat worker.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

// =============================================================================
// Shared Local Tool Executor (used by Pipecat DataChannel + Server UI Action Sync)
// =============================================================================

function truncate(text: string, max = 38): string {
  const clean = text.trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function makeActionId(): string {
  return `va_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function applyUiActionToFirestore(
  action: ServerUiActionPayload,
  bridge: VoiceToolBridge,
): Promise<void> {
  const posts = bridge.getPosts();
  if (action.tool === 'resolve_decision' && action.post_id && action.outcome) {
    const post = posts.find((p) => p.id === action.post_id);
    if (post && post.status === 'active') {
      await bridge.resolveDecision(post, action.outcome);
    }
  } else if (action.tool === 'save_post' && action.post_id) {
    const cardIdx = typeof action.card_index === 'number' ? action.card_index : null;
    const alreadySaved = bridge
      .getReactions()
      .some((r) => r.post_id === action.post_id && r.type === 'save' && r.card_index === cardIdx);
    if (!alreadySaved) {
      await bridge.savePostOrCard(action.post_id, cardIdx);
    }
  } else if (action.tool === 'add_comment' && action.post_id && action.body_md) {
    await bridge.addComment(action.post_id, action.body_md);
  }
}

async function executeLocalFeedTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  bridge: VoiceToolBridge,
  callbacks: VoiceClientCallbacks,
): Promise<Record<string, unknown>> {
  const posts = bridge.getPosts().filter((p) => p.status !== 'dismissed');
  const reactions = bridge.getReactions();
  const nowIso = new Date().toISOString();

  const findPost = (rawId: unknown): PostRecord | undefined => {
    if (typeof rawId !== 'string' || !rawId.trim()) return undefined;
    const exact = posts.find((p) => p.id === rawId.trim());
    if (exact) return exact;
    const needle = rawId.trim().toLowerCase();
    const matches = posts.filter((p) => p.title.toLowerCase().includes(needle));
    return matches.length === 1 ? matches[0] : undefined;
  };

  switch (toolName) {
    case 'read_feed': {
      const channel = typeof rawArgs.channel === 'string' ? rawArgs.channel.trim() : '';
      const priority = typeof rawArgs.priority === 'string' ? rawArgs.priority.trim() : '';
      const unreadOnly = Boolean(rawArgs.unread_only);
      const filtered = posts
        .filter((p) => (!channel ? true : p.channel === channel))
        .filter((p) => (!priority ? true : p.priority === priority))
        .filter((p) => (!unreadOnly ? true : !p.read_by_user))
        .slice(0, 8);

      callbacks.onAction({
        id: makeActionId(),
        tool: 'read_feed',
        label: `Read ${filtered.length} post${filtered.length === 1 ? '' : 's'}${channel ? ` (${channel})` : ''}`,
        timestamp: nowIso,
      });

      return {
        count: filtered.length,
        posts: filtered.map((p) => ({
          post_id: p.id,
          title: p.title,
          channel: p.channel,
          agent_name: p.agent_name,
          post_type: p.post_type,
          priority: p.priority,
          status: p.status,
          unread: !p.read_by_user,
          summary: p.body_md.replace(/\s+/g, ' ').trim().slice(0, 220),
          cards: p.cards.map((c, idx) => ({ card_index: idx, title: c.title })),
        })),
      };
    }

    case 'resolve_decision': {
      const outcome = rawArgs.outcome;
      if (outcome !== 'approved' && outcome !== 'rejected' && outcome !== 'snoozed') {
        return { error: 'outcome must be approved, rejected, or snoozed.' };
      }
      const post = findPost(rawArgs.post_id);
      if (!post) return { error: 'Decision post not found.' };
      await bridge.resolveDecision(post, outcome);
      const icon = outcome === 'approved' ? '✓' : outcome === 'rejected' ? '✕' : '⏱';
      const verb = outcome === 'approved' ? 'Approved' : outcome === 'rejected' ? 'Rejected' : 'Snoozed';
      callbacks.onAction({
        id: makeActionId(),
        tool: 'resolve_decision',
        label: `${icon} ${verb} "${truncate(post.title)}"`,
        timestamp: nowIso,
      });
      return { ok: true, post_id: post.id, title: post.title, outcome };
    }

    case 'save_post': {
      const post = findPost(rawArgs.post_id);
      if (!post) return { error: 'Post not found.' };
      const cardIndex =
        rawArgs.card_index !== undefined && rawArgs.card_index !== null
          ? Number(rawArgs.card_index)
          : null;
      const alreadySaved = reactions.some(
        (r) => r.post_id === post.id && r.type === 'save' && r.card_index === cardIndex,
      );
      if (!alreadySaved) {
        await bridge.savePostOrCard(post.id, cardIndex);
      }
      callbacks.onAction({
        id: makeActionId(),
        tool: 'save_post',
        label:
          cardIndex !== null
            ? `★ Saved Card ${cardIndex + 1} · "${truncate(post.cards[cardIndex]?.title || post.title, 28)}"`
            : `★ Saved "${truncate(post.title)}"`,
        timestamp: nowIso,
      });
      return { ok: true, post_id: post.id, card_index: cardIndex, already_saved: alreadySaved };
    }

    case 'add_comment': {
      const post = findPost(rawArgs.post_id);
      if (!post) return { error: 'Post not found.' };
      const bodyMd = typeof rawArgs.body_md === 'string' ? rawArgs.body_md.trim() : '';
      if (!bodyMd) return { error: 'body_md is required.' };
      await bridge.addComment(post.id, bodyMd);
      callbacks.onAction({
        id: makeActionId(),
        tool: 'add_comment',
        label: `Commented on "${truncate(post.title, 30)}"`,
        timestamp: nowIso,
      });
      return { ok: true, post_id: post.id };
    }

    case 'search_memory': {
      const q = typeof rawArgs.query === 'string' ? rawArgs.query.trim().toLowerCase() : '';
      if (!q) return { error: 'query is required.' };
      const savedPostIds = new Set(
        reactions.filter((r) => r.type === 'save' && r.card_index === null).map((r) => r.post_id),
      );
      const savedCards = new Set(
        reactions
          .filter((r) => r.type === 'save' && r.card_index !== null)
          .map((r) => `${r.post_id}:${r.card_index}`),
      );
      const hits: Array<Record<string, unknown>> = [];
      for (const p of posts) {
        if (
          (savedPostIds.has(p.id) || (p.post_type === 'decision' && p.status === 'resolved')) &&
          `${p.title} ${p.body_md} ${p.channel}`.toLowerCase().includes(q)
        ) {
          hits.push({
            post_id: p.id,
            title: p.title,
            channel: p.channel,
            kind: p.post_type === 'decision' && p.status === 'resolved' ? 'resolved_decision' : 'saved_post',
            outcome: p.decision_outcome,
          });
        }
        p.cards.forEach((c, idx) => {
          if (
            savedCards.has(`${p.id}:${idx}`) &&
            `${c.title} ${c.body} ${p.title}`.toLowerCase().includes(q)
          ) {
            hits.push({
              post_id: p.id,
              card_index: idx,
              title: c.title,
              channel: p.channel,
              kind: 'saved_card',
            });
          }
        });
      }
      callbacks.onAction({
        id: makeActionId(),
        tool: 'search_memory',
        label: `Searched memory: "${truncate(q, 26)}" (${hits.length})`,
        timestamp: nowIso,
      });
      return { query: q, count: hits.length, results: hits.slice(0, 6) };
    }

    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}

// =============================================================================
// Transport 1 (Default): Pipecat Self-Hosted WebRTC (SmallWebRTCTransport)
// =============================================================================

export class PipecatWebRtcClient implements ActiveVoiceTransport {
  public readonly engine: VoiceEngine = 'pipecat';
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private remoteAudioEl: HTMLAudioElement | null = null;
  private analyserCtx: AudioContext | null = null;
  private levelRaf: number | null = null;
  private disconnected = false;
  private muted = false;

  constructor(
    private readonly config: VoiceSettings['pipecat'],
    private readonly bearerToken: string,
    private readonly bridge: VoiceToolBridge,
    private readonly callbacks: VoiceClientCallbacks,
  ) {}

  async start(): Promise<void> {
    this.callbacks.onStateChange('connecting');

    const checked = validatePipecatSignalingUrl(this.config.signaling_url);
    if (!checked.ok) {
      throw new Error(checked.error);
    }

    const iceUrls =
      this.config.ice_servers.length > 0 ? this.config.ice_servers : [...DEFAULT_ICE_SERVERS];
    const iceServers: RTCIceServer[] = iceUrls
      .map((u) => u.trim())
      .filter(Boolean)
      .map((urls) => ({ urls }));

    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    this.pc = new RTCPeerConnection({ iceServers });

    for (const track of this.localStream.getAudioTracks()) {
      this.pc.addTrack(track, this.localStream);
    }

    // Create RTVI/tool data channel and also listen for server-created channels
    const outboundDc = this.pc.createDataChannel('rtvi', { ordered: true });
    this.wireDataChannel(outboundDc);
    this.pc.ondatachannel = (event) => {
      this.wireDataChannel(event.channel);
    };

    this.pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (!remoteStream) return;
      if (!this.remoteAudioEl) {
        const el = document.createElement('audio');
        el.autoplay = true;
        el.setAttribute('playsinline', 'true');
        this.remoteAudioEl = el;
      }
      this.remoteAudioEl.srcObject = remoteStream;
      void this.remoteAudioEl.play().catch(() => {});
      this.startLevelMeter(this.localStream, remoteStream);
    };

    this.pc.onconnectionstatechange = () => {
      if (this.disconnected || !this.pc) return;
      const state = this.pc.connectionState;
      if (state === 'connected') {
        this.callbacks.onStateChange('listening');
      } else if (state === 'failed' || state === 'disconnected' || state === 'closed') {
        this.callbacks.onError(`Pipecat WebRTC connection ${state}.`);
        this.disconnect();
      }
    };

    const offer = await this.pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: false,
    });
    await this.pc.setLocalDescription(offer);

    // Wait briefly for ICE candidates so raw peer-to-peer UDP works out of the box
    await this.waitForIceGathering(this.pc, 2500);

    const localDesc = this.pc.localDescription;
    if (!localDesc) {
      throw new Error('Failed to generate WebRTC SDP offer.');
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.bearerToken.trim()) {
      headers.Authorization = `Bearer ${this.bearerToken.trim()}`;
    }

    const resp = await fetch(checked.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sdp: localDesc.sdp,
        type: localDesc.type,
      }),
    });

    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Pipecat rejected the Bearer token (HTTP 401/403).');
    }
    if (!resp.ok) {
      throw new Error(`Pipecat signaling error (HTTP ${resp.status}).`);
    }

    const answer = (await resp.json()) as { sdp?: string; type?: RTCSdpType };
    if (!answer.sdp || !answer.type) {
      throw new Error('Pipecat signaling server returned an invalid SDP answer.');
    }

    await this.pc.setRemoteDescription(new RTCSessionDescription({ sdp: answer.sdp, type: answer.type }));
    this.startLevelMeter(this.localStream, null);
    this.callbacks.onStateChange('listening');
  }

  private waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }, timeoutMs);
      const onChange = () => {
        if (pc.iceGatheringState === 'complete') {
          window.clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange', onChange);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', onChange);
    });
  }

  private wireDataChannel(channel: RTCDataChannel): void {
    this.dc = channel;
    channel.onopen = () => {
      // Announce ArcFeed tool capabilities to Pipecat RTVI pipelines
      try {
        channel.send(
          JSON.stringify({
            label: 'rtvi-ai',
            type: 'client-ready',
            data: {
              app: 'ArcFeed',
              tools: ['read_feed', 'resolve_decision', 'save_post', 'add_comment', 'search_memory'],
            },
          }),
        );
      } catch {
        // ignore if peer doesn't use RTVI handshake
      }
    };

    channel.onmessage = async (event) => {
      if (this.disconnected || typeof event.data !== 'string') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = String(msg.type || '');
      const data = (msg.data && typeof msg.data === 'object' ? msg.data : msg) as Record<
        string,
        unknown
      >;

      if (msgType === 'user-transcription' || msgType === 'input_transcript') {
        const text = String(data.text || '').trim();
        if (text) this.callbacks.onTranscript('user', text);
      } else if (msgType === 'bot-transcription' || msgType === 'bot-tts-text' || msgType === 'output_transcript') {
        const text = String(data.text || '').trim();
        if (text) this.callbacks.onTranscript('assistant', text);
      } else if (msgType === 'bot-started-speaking') {
        this.callbacks.onStateChange('speaking');
      } else if (msgType === 'bot-stopped-speaking') {
        this.callbacks.onStateChange('listening');
      } else if (
        msgType === 'llm-function-call' ||
        msgType === 'function_call' ||
        msgType === 'tool_call'
      ) {
        const toolName = String(data.function_name || data.name || '');
        const toolCallId = String(data.tool_call_id || data.id || '');
        const args =
          data.arguments && typeof data.arguments === 'object'
            ? (data.arguments as Record<string, unknown>)
            : data.args && typeof data.args === 'object'
              ? (data.args as Record<string, unknown>)
              : {};

        if (!toolName) return;
        this.callbacks.onStateChange('thinking');
        const result = await executeLocalFeedTool(toolName, args, this.bridge, this.callbacks);

        if (channel.readyState === 'open') {
          channel.send(
            JSON.stringify({
              label: 'rtvi-ai',
              type: 'llm-function-call-result',
              data: {
                function_name: toolName,
                tool_call_id: toolCallId,
                arguments: args,
                result,
              },
            }),
          );
        }
      }
    };
  }

  private startLevelMeter(local: MediaStream | null, remote: MediaStream | null): void {
    if (this.levelRaf !== null) {
      cancelAnimationFrame(this.levelRaf);
      this.levelRaf = null;
    }
    if (!local && !remote) return;

    try {
      if (!this.analyserCtx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.analyserCtx = new AudioCtx();
      }
      const ctx = this.analyserCtx;
      const localAnalyser = local ? ctx.createAnalyser() : null;
      const remoteAnalyser = remote ? ctx.createAnalyser() : null;

      if (local && localAnalyser) {
        localAnalyser.fftSize = 256;
        ctx.createMediaStreamSource(local).connect(localAnalyser);
      }
      if (remote && remoteAnalyser) {
        remoteAnalyser.fftSize = 256;
        ctx.createMediaStreamSource(remote).connect(remoteAnalyser);
      }

      const buf = new Uint8Array(128);
      const tick = () => {
        if (this.disconnected) return;
        let peak = 0;
        const sampleAnalyser = (an: AnalyserNode | null, disabled: boolean) => {
          if (!an || disabled) return 0;
          an.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          return Math.min(1, Math.sqrt(sum / buf.length) * 4);
        };

        const localLv = sampleAnalyser(localAnalyser, this.muted);
        const remoteLv = sampleAnalyser(remoteAnalyser, false);
        peak = Math.max(localLv, remoteLv);
        this.callbacks.onAudioLevel(peak);
        this.levelRaf = requestAnimationFrame(tick);
      };
      this.levelRaf = requestAnimationFrame(tick);
    } catch {
      // Non-fatal if AudioContext is unavailable
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
  }

  disconnect(): void {
    if (this.disconnected) return;
    this.disconnected = true;

    if (this.levelRaf !== null) {
      cancelAnimationFrame(this.levelRaf);
      this.levelRaf = null;
    }
    try {
      this.dc?.close();
    } catch {
      // ignore
    }
    try {
      this.pc?.close();
    } catch {
      // ignore
    }
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) {
        t.stop();
      }
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.pause();
      this.remoteAudioEl.srcObject = null;
      this.remoteAudioEl = null;
    }
    if (this.analyserCtx && this.analyserCtx.state !== 'closed') {
      void this.analyserCtx.close().catch(() => {});
    }
    this.analyserCtx = null;
    this.dc = null;
    this.pc = null;
    this.localStream = null;
    this.callbacks.onEnded();
  }
}

// =============================================================================
// Transport 2 (Cloud API): Gemini Live via Authenticated WebSocket Proxy
// =============================================================================

export class GeminiLiveVoiceClient implements ActiveVoiceTransport {
  public readonly engine: VoiceEngine = 'gemini_live';
  private ws: WebSocket | null = null;
  private mic = new MicPcmStreamer();
  private playback: PcmPlaybackQueue;
  private disconnected = false;

  constructor(
    private readonly config: VoiceSettings['gemini_live'],
    private readonly bridge: VoiceToolBridge,
    private readonly callbacks: VoiceClientCallbacks,
  ) {
    this.playback = new PcmPlaybackQueue((speaking) => {
      if (!this.disconnected) {
        this.callbacks.onStateChange(speaking ? 'speaking' : 'listening');
      }
    });
  }

  async start(): Promise<void> {
    this.callbacks.onStateChange('connecting');
    const idToken = await this.bridge.getIdToken();

    const allowedChannels = this.config.allowed_channels.filter(isValidChannel);
    const scopedChannels =
      allowedChannels.length > 0 ? allowedChannels : [...DEFAULT_GEMINI_VOICE_CHANNELS];

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/voice/gemini`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      const fail = (message: string) => {
        if (!settled) {
          settled = true;
          reject(new Error(message));
        } else {
          this.callbacks.onError(message);
        }
      };

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            idToken,
            authorName: this.bridge.getAuthorName(),
            model: this.config.model || 'gemini-4-live',
            allowed_channels: scopedChannels,
          }),
        );
      };

      ws.onmessage = async (event) => {
        if (this.disconnected) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          try {
            await this.mic.start({
              onPcmChunk: (base64Pcm16k) => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN && !this.disconnected) {
                  this.ws.send(JSON.stringify({ type: 'audio', data: base64Pcm16k }));
                }
              },
              onLevel: (rms) => {
                if (!this.disconnected) this.callbacks.onAudioLevel(rms);
              },
            });
            this.callbacks.onStateChange('listening');
            if (!settled) {
              settled = true;
              resolve();
            }
          } catch (micErr) {
            const detail =
              micErr instanceof Error
                ? micErr.message
                : 'Microphone permission denied.';
            fail(detail);
            this.disconnect();
          }
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          const outLevel = this.playback.enqueueBase64Pcm24k(msg.data);
          this.callbacks.onAudioLevel(outLevel);
          return;
        }

        if (msg.type === 'interrupted') {
          this.playback.interrupt();
          this.callbacks.onStateChange('listening');
          return;
        }

        if (msg.type === 'state' && msg.state === 'thinking') {
          this.callbacks.onStateChange('thinking');
          return;
        }

        if (msg.type === 'input_transcript' && typeof msg.text === 'string' && msg.text.trim()) {
          this.callbacks.onTranscript('user', msg.text.trim());
          return;
        }

        if (msg.type === 'output_transcript' && typeof msg.text === 'string' && msg.text.trim()) {
          this.callbacks.onTranscript('assistant', msg.text.trim());
          return;
        }

        if (msg.type === 'ui_action' && msg.action && typeof msg.action === 'object') {
          const action = msg.action as ServerUiActionPayload;
          this.callbacks.onAction({
            id: action.id,
            tool: action.tool,
            label: action.label,
            timestamp: action.timestamp,
          });
          // Persist immediately to Firestore so live feed updates with zero lag
          void applyUiActionToFirestore(action, this.bridge).catch((err) => {
            console.error('[ArcFeed Voice] Failed to sync UI action:', err);
          });
          return;
        }

        if (msg.type === 'error') {
          const errMsg =
            typeof msg.message === 'string'
              ? msg.message
              : 'Gemini Live voice session error.';
          fail(errMsg);
          return;
        }

        if (msg.type === 'closed') {
          this.disconnect();
        }
      };

      ws.onerror = () => {
        fail('Unable to connect to ArcFeed Gemini Live voice proxy.');
      };

      ws.onclose = (ev) => {
        if (!settled) {
          fail(ev.reason || 'Gemini Live voice connection closed.');
        }
        this.disconnect();
      };
    });
  }

  setMuted(muted: boolean): void {
    this.mic.setMuted(muted);
  }

  disconnect(): void {
    if (this.disconnected) return;
    this.disconnected = true;

    this.mic.stop();
    this.playback.close();

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'end' }));
        }
        this.ws.close(1000, 'Ended');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.callbacks.onEnded();
  }
}
