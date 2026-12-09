import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  MicOff,
  PhoneOff,
  Sparkles,
} from 'lucide-react';
import type {
  PostRecord,
  ReactionRecord,
  VoiceActionEvent,
  VoiceSettings,
} from '../../shared/types';
import {
  GeminiLiveVoiceClient,
  getPipecatBearerToken,
  PipecatWebRtcClient,
  type ActiveVoiceTransport,
  type VoiceSessionState,
  type VoiceToolBridge,
  type VoiceTranscriptEntry,
} from '../lib/voiceClients';
import { useUiLayout } from '../lib/uiTheme';
import { MicDuotoneIcon, SettingsIcon } from './ArcIcons';

interface TalkToFeedDrawerProps {
  userId: string;
  authorName: string;
  voiceSettings: VoiceSettings;
  posts: PostRecord[];
  reactions: ReactionRecord[];
  disconnectSignal: number;
  getIdToken: () => Promise<string>;
  onResolveDecision: (
    post: PostRecord,
    outcome: 'approved' | 'rejected' | 'snoozed',
  ) => Promise<void>;
  onSavePostOrCard: (postId: string, cardIndex: number | null) => Promise<void>;
  onAddComment: (postId: string, bodyMd: string) => Promise<void>;
  onOpenVoiceSettings: () => void;
}

const WAVEFORM_WEIGHTS = [0.42, 0.72, 1.0, 0.85, 0.95, 0.85, 1.0, 0.72, 0.42];

export const TalkToFeedDrawer: React.FC<TalkToFeedDrawerProps> = ({
  userId,
  authorName,
  voiceSettings,
  posts,
  reactions,
  disconnectSignal,
  getIdToken,
  onResolveDecision,
  onSavePostOrCard,
  onAddComment,
  onOpenVoiceSettings,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sessionState, setSessionState] = useState<VoiceSessionState>('idle');
  const [muted, setMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([]);
  const [actions, setActions] = useState<VoiceActionEvent[]>([]);

  const clientRef = useRef<ActiveVoiceTransport | null>(null);
  const latestPostsRef = useRef(posts);
  const latestReactionsRef = useRef(reactions);
  const latestAuthorRef = useRef(authorName);
  const latestCallbacksRef = useRef({
    onResolveDecision,
    onSavePostOrCard,
    onAddComment,
    getIdToken,
  });

  latestPostsRef.current = posts;
  latestReactionsRef.current = reactions;
  latestAuthorRef.current = authorName;
  latestCallbacksRef.current = {
    onResolveDecision,
    onSavePostOrCard,
    onAddComment,
    getIdToken,
  };

  const endSession = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.disconnect();
      clientRef.current = null;
    }
    setSessionState('idle');
    setMuted(false);
    setAudioLevel(0);
  }, []);

  // Disconnect immediately when the user switches voice engines in Settings
  useEffect(() => {
    if (disconnectSignal > 0) {
      endSession();
    }
  }, [disconnectSignal, endSession]);

  // Ensure clean teardown on unmount
  useEffect(() => {
    return () => {
      if (clientRef.current) {
        clientRef.current.disconnect();
        clientRef.current = null;
      }
    };
  }, []);

  const appendTranscript = useCallback((speaker: 'user' | 'assistant', text: string) => {
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.speaker === speaker && Date.now() - Date.parse(last.timestamp) < 4000) {
        const merged = `${last.text} ${text}`.replace(/\s+/g, ' ').trim();
        return [...prev.slice(0, -1), { ...last, text: merged, timestamp: new Date().toISOString() }];
      }
      const next: VoiceTranscriptEntry = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        speaker,
        text,
        timestamp: new Date().toISOString(),
      };
      return [...prev.slice(-11), next];
    });
  }, []);

  const startSession = useCallback(async () => {
    if (clientRef.current) {
      clientRef.current.disconnect();
      clientRef.current = null;
    }

    setErrorMessage(null);
    setMuted(false);
    setSessionState('connecting');

    const bridge: VoiceToolBridge = {
      getPosts: () => latestPostsRef.current,
      getReactions: () => latestReactionsRef.current,
      resolveDecision: (post, outcome) =>
        latestCallbacksRef.current.onResolveDecision(post, outcome),
      savePostOrCard: (postId, cardIndex) =>
        latestCallbacksRef.current.onSavePostOrCard(postId, cardIndex),
      addComment: (postId, bodyMd) => latestCallbacksRef.current.onAddComment(postId, bodyMd),
      getIdToken: () => latestCallbacksRef.current.getIdToken(),
      getAuthorName: () => latestAuthorRef.current,
    };

    const callbacks = {
      onStateChange: (nextState: VoiceSessionState) => setSessionState(nextState),
      onAudioLevel: (level: number) => setAudioLevel(level),
      onTranscript: (speaker: 'user' | 'assistant', text: string) =>
        appendTranscript(speaker, text),
      onAction: (action: VoiceActionEvent) =>
        setActions((prev) => [action, ...prev].slice(0, 8)),
      onError: (message: string) => {
        setErrorMessage(message);
        setSessionState('error');
      },
      onEnded: () => {
        clientRef.current = null;
        setAudioLevel(0);
        setSessionState((prev) => (prev === 'error' ? 'error' : 'idle'));
      },
    };

    const transport: ActiveVoiceTransport =
      voiceSettings.engine === 'gemini_live'
        ? new GeminiLiveVoiceClient(voiceSettings.gemini_live, bridge, callbacks)
        : new PipecatWebRtcClient(
            voiceSettings.pipecat,
            getPipecatBearerToken(userId),
            bridge,
            callbacks,
          );

    clientRef.current = transport;

    try {
      await transport.start();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not start voice session. Check microphone access and voice settings.';
      setErrorMessage(msg);
      setSessionState('error');
      transport.disconnect();
      clientRef.current = null;
    }
  }, [voiceSettings, userId, appendTranscript]);

  const handleFloatingMicClick = () => {
    if (!drawerOpen) {
      setDrawerOpen(true);
      if (sessionState === 'idle' || sessionState === 'error') {
        void startSession();
      }
    } else {
      setDrawerOpen(false);
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    clientRef.current?.setMuted(nextMuted);
    if (nextMuted) setAudioLevel(0);
  };

  const isActive =
    sessionState === 'connecting' ||
    sessionState === 'listening' ||
    sessionState === 'thinking' ||
    sessionState === 'speaking';

  const engineLabel =
    voiceSettings.engine === 'gemini_live' ? 'Gemini Live' : 'Pipecat WebRTC';

  const statusLabel =
    sessionState === 'connecting'
      ? 'Connecting...'
      : sessionState === 'thinking'
        ? 'Thinking'
        : sessionState === 'speaking'
          ? 'Speaking'
          : sessionState === 'listening'
            ? muted
              ? 'Muted'
              : 'Listening'
            : sessionState === 'error'
              ? 'Connection Error'
              : 'Ready';

  const { isBento } = useUiLayout();

  return (
    <>
      {/* Compact Bottom-Sheet Voice Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-label="Talk to Feed voice assistant"
          className={`fixed inset-x-0 bottom-0 z-50 mx-auto w-full overflow-hidden border-t border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl pb-safe sm:inset-x-auto sm:bottom-[9.5rem] sm:right-6 sm:w-[390px] sm:border lg:bottom-22 ${
            isBento ? 'rounded-t-3xl sm:rounded-[22px]' : 'rounded-t-xl sm:rounded-xl'
          }`}
          style={{ boxShadow: '0 24px 60px rgba(0, 0, 0, 0.72)' }}
        >
          {/* Drawer Header */}
          <div
            className={`flex items-center justify-between gap-2 px-4 py-3 ${
              isBento ? 'border-b border-[var(--border-subtle)]' : 'slate-card-header'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isActive
                    ? sessionState === 'speaking' || sessionState === 'listening'
                      ? 'bg-[var(--accent)]'
                      : 'bg-[#F59E0B]'
                    : sessionState === 'error'
                      ? 'bg-[#EF4444]'
                      : 'bg-[var(--text-muted)]'
                }`}
              />
              <span className="truncate text-xs font-bold text-[var(--text-primary)]">
                Talk to Feed
              </span>
              <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                {engineLabel}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenVoiceSettings();
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] transition-colors"
                aria-label="Voice Settings"
                title="Voice Settings"
              >
                <SettingsIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] transition-colors"
                aria-label="Minimize drawer"
                title="Minimize"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Live Waveform & State */}
          <div className="px-4 py-3.5">
            <div className="arc-inset flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {statusLabel}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  {isActive
                    ? 'Ask to read briefs, approve decisions, save cards, or search memory.'
                    : 'Tap Start to begin hands-free voice control.'}
                </div>
              </div>

              {/* Minimalist 9-bar live audio waveform */}
              <div className="flex h-8 shrink-0 items-center gap-1" aria-hidden="true">
                {WAVEFORM_WEIGHTS.map((weight, idx) => {
                  const base = isActive ? (muted ? 0.14 : 0.2 + audioLevel * 0.8) : 0.14;
                  const heightPx = Math.max(4, Math.round(base * weight * 28));
                  return (
                    <span
                      key={idx}
                      style={{ height: `${heightPx}px` }}
                      className={`w-[3px] rounded-full transition-[height] duration-75 ${
                        isActive && !muted
                          ? sessionState === 'thinking'
                            ? 'bg-[var(--accent)] opacity-75 animate-pulse'
                            : 'bg-[var(--accent)]'
                          : 'bg-[var(--border-strong)]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Error Banner */}
            {errorMessage && (
              <div className="mt-2.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                <p>{errorMessage}</p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void startSession()}
                    className="font-semibold text-[var(--text-primary)] underline underline-offset-2"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenVoiceSettings();
                    }}
                    className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Voice Settings
                  </button>
                </div>
              </div>
            )}

            {/* Subtle Action Indicators */}
            {actions.length > 0 && (
              <div className="mt-2.5 space-y-1">
                {actions.slice(0, 3).map((act) => (
                  <div
                    key={act.id}
                    className="arc-inset flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-[var(--text-primary)]"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                      <span className="truncate">{act.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                      {new Date(act.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Live Transcript */}
            {transcripts.length > 0 && (
              <div className="arc-inset mt-2.5 max-h-28 space-y-1.5 overflow-y-auto p-2.5">
                {transcripts.slice(-4).map((entry) => (
                  <p key={entry.id} className="text-xs leading-relaxed text-[#CBD5E1]">
                    <span className="mr-1.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                      {entry.speaker === 'user' ? 'You' : 'Feed'}:
                    </span>
                    {entry.text}
                  </p>
                ))}
              </div>
            )}

            {/* Controls Row: Mute & End (or Start) */}
            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              {isActive ? (
                <>
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors ${
                      muted
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {muted ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <MicDuotoneIcon className="h-4 w-4" />
                    )}
                    {muted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      endSession();
                      setDrawerOpen(false);
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/15 text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/25 transition-colors"
                  >
                    <PhoneOff className="h-4 w-4" />
                    End
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void startSession()}
                    className="arc-btn-primary flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold"
                  >
                    <MicDuotoneIcon className="h-4 w-4" active />
                    Start Voice
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="arc-btn-secondary flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold"
                  >
                    Close
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Microphone Button (Bottom-Right above mobile tab bar, zero overlap) */}
      <button
        type="button"
        onClick={handleFloatingMicClick}
        aria-label={
          isActive ? 'Open active Talk to Feed voice drawer' : 'Start Talk to Feed voice assistant'
        }
        title={`Talk to Feed (${engineLabel})`}
        className={`fixed right-4 z-40 flex h-[52px] w-[52px] items-center justify-center shadow-2xl transition-all lg:bottom-6 lg:right-6 ${
          isBento
            ? 'bottom-[calc(5.5rem+env(safe-area-inset-bottom))] rounded-full border-2 bg-[#141418] text-white'
            : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] rounded-xl border bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]'
        } ${
          isActive
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
            : isBento
              ? 'border-[var(--accent)] hover:scale-105'
              : 'border-[var(--border-strong)] hover:border-[var(--accent)] hover:bg-[var(--bg-surface-hover)]'
        }`}
      >
        {isActive && muted ? (
          <MicOff className="h-5 w-5 text-[var(--text-secondary)]" />
        ) : (
          <MicDuotoneIcon
            className={`h-5.5 w-5.5 ${
              isActive ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
            }`}
            active={isActive}
          />
        )}
        {isActive && (
          <span
            className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-surface-elevated)]"
            aria-hidden="true"
          />
        )}
      </button>
    </>
  );
};
