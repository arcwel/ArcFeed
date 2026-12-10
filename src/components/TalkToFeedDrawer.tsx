import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  MicOff,
  PhoneOff,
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
import { useModalFocus } from '../lib/useModalFocus';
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
  /** Hide the floating mic on phones (Chat puts a mic in its composer instead). */
  hideFabOnPhone?: boolean;
}

/** Other screens open Talk to Feed by dispatching this window event. */
export const OPEN_TALK_TO_FEED_EVENT = 'arcfeed:open-talk-to-feed';

const WAVEFORM_WEIGHTS = [0.42, 0.72, 1.0, 0.85, 0.95, 0.85, 1.0, 0.72, 0.42];

/** Below Tailwind's sm breakpoint the drawer is a modal bottom sheet; above it, a side panel. */
const PHONE_QUERY = '(max-width: 639.98px)';

function usePhoneLayout(): boolean {
  const [isPhone, setIsPhone] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia(PHONE_QUERY).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const onChange = () => setIsPhone(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isPhone;
}

interface VoiceErrorCopy {
  message: string;
  hint: string;
}

/** Turn a raw transport error ("Failed to fetch", DOMException names...) into one plain line and its fix. */
function describeVoiceError(raw: string, engine: VoiceSettings['engine']): VoiceErrorCopy {
  const text = raw.toLowerCase();
  if (/notallowed|permission denied|permission dismissed/.test(text)) {
    return {
      message: 'Microphone access is blocked',
      hint: 'Allow the microphone for this site in your browser, then retry.',
    };
  }
  if (/notfound|requested device not found|no microphone/.test(text)) {
    return {
      message: 'No microphone found',
      hint: 'Connect a microphone, then retry.',
    };
  }
  if (/401|403|bearer|token|unauthori[sz]ed/.test(text)) {
    return {
      message: 'The voice server turned down the sign-in',
      hint: 'Check the access token in Voice settings.',
    };
  }
  if (engine === 'gemini_live') {
    return {
      message: "Couldn't reach Gemini Live",
      hint: 'Check the Gemini Live setup in Voice settings.',
    };
  }
  if (/signaling endpoint url is required|enter a valid url|use https:\/\//.test(text)) {
    return {
      message: "The voice server address isn't valid",
      hint: 'Check the server address in Voice settings.',
    };
  }
  return {
    message: "Couldn't reach the voice server",
    hint: 'Check the server address in Voice settings.',
  };
}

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
  hideFabOnPhone = false,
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
        console.warn('[Talk to Feed]', message);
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
      console.warn('[Talk to Feed]', msg);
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

  // Hide the mic while scrolling down, bring it back on scroll up (prototype .mic.tuck).
  const [micTucked, setMicTucked] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) < 8) return;
      setMicTucked(y > lastY && y > 120);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Focus goes to the heading on open, Tab stays inside, Escape closes, and focus returns to
  // whatever opened it (the mic, or the header / rail button that fired the open event),
  // falling back to the mic. On phones the sheet is modal, so the page behind goes inert.
  const isPhone = usePhoneLayout();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const micButtonRef = useRef<HTMLButtonElement | null>(null);
  useModalFocus(drawerOpen, drawerRef, {
    onClose: () => setDrawerOpen(false),
    initialFocus: drawerHeadingRef,
    restoreFocusTo: micButtonRef,
    inertOthers: isPhone,
  });

  const micClickRef = useRef(handleFloatingMicClick);
  micClickRef.current = handleFloatingMicClick;
  useEffect(() => {
    const onOpen = () => micClickRef.current();
    window.addEventListener(OPEN_TALK_TO_FEED_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TALK_TO_FEED_EVENT, onOpen);
  }, []);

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

  const errorCopy = errorMessage ? describeVoiceError(errorMessage, voiceSettings.engine) : null;
  const isError = sessionState === 'error' && errorCopy !== null;

  const engineDot = isActive
    ? sessionState === 'speaking' || sessionState === 'listening'
      ? 'bg-[var(--success)]'
      : 'bg-[var(--warning)]'
    : sessionState === 'error'
      ? 'bg-[var(--danger)]'
      : 'bg-[var(--text-muted)]';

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
              ? (errorCopy?.message ?? 'Voice stopped')
              : 'Ready';

  return (
    <>
      {/* Compact Bottom-Sheet Voice Drawer */}
      {drawerOpen && typeof document !== 'undefined' && createPortal(
        <div className="contents">
        {/* Phones: the sheet is modal, so dim the inert page behind it; tap to close. */}
        <div
          className="ovl-scrim fixed inset-0 z-50 sm:hidden"
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
        <div
          ref={drawerRef}
          role="dialog"
          aria-modal={isPhone ? 'true' : undefined}
          aria-labelledby="talk-to-feed-title"
          className="ovl-voice fixed inset-x-0 bottom-0 z-50 mx-auto w-full overflow-hidden rounded-t-[var(--card-radius)] border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] pb-safe sm:inset-x-auto sm:bottom-[164px] sm:right-6 sm:w-[400px] lg:bottom-[92px] sm:rounded-[var(--card-radius)] sm:border"
        >
          {/* Drawer Header */}
          <div
            className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2 pl-4 pr-2"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <h2
                ref={drawerHeadingRef}
                tabIndex={-1}
                id="talk-to-feed-title"
                className="truncate text-[17px] font-[850] text-[var(--text-primary)] outline-none"
              >
                Talk to Feed
              </h2>
              <span className="ovl-engine">
                <span className={`ovl-engine-dot ${engineDot}`} aria-hidden="true" />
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
                className="flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                aria-label="Voice settings"
                title="Voice settings"
              >
                <SettingsIcon className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-[var(--control-radius)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                aria-label="Minimize drawer"
                title="Minimize"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Live Waveform & State */}
          <div className="px-4 py-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div
                  className="text-[15px] font-semibold text-[var(--text-primary)]"
                  role={isError ? 'alert' : undefined}
                  aria-live={isError ? undefined : 'polite'}
                >
                  {statusLabel}
                </div>
                <div className="mt-1 text-[13px] leading-snug text-[var(--text-secondary)]">
                  {isError
                    ? errorCopy.hint
                    : isActive
                      ? 'Ask to read briefs, approve decisions, save cards, or search memory.'
                      : 'Tap Start talking for hands-free voice control.'}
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
                            ? 'bg-[var(--accent)] opacity-60'
                            : 'bg-[var(--accent)]'
                          : 'bg-[var(--border-strong)]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Subtle Action Indicators */}
            {actions.length > 0 && (
              <div className="mt-2.5 space-y-1">
                {actions.slice(0, 3).map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--control-radius)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--text-primary)]"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]" aria-hidden="true" />
                      <span className="truncate">{act.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[13px] tabular-nums text-[var(--text-muted)]">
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
              <div className="mt-3 max-h-32 space-y-2 overflow-y-auto rounded-[var(--control-radius)] bg-[var(--bg-surface)] p-3">
                {transcripts.slice(-4).map((entry) => (
                  <p key={entry.id} className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    <span className="mr-1.5 font-semibold text-[var(--text-primary)]">
                      {entry.speaker === 'user' ? 'You' : 'Feed'}:
                    </span>
                    {entry.text}
                  </p>
                ))}
              </div>
            )}

            {/* Controls Row: Mute & End (or Start) */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {isActive ? (
                <>
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    aria-pressed={muted}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--control-radius)] border text-sm font-semibold text-[var(--text-primary)] transition-colors ${
                      muted
                        ? 'border-[var(--text-primary)] bg-[var(--bg-surface-hover)]'
                        : 'border-[var(--border-strong)] bg-transparent hover:bg-[var(--bg-surface-hover)]'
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
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--control-radius)] bg-[var(--danger)] text-sm font-semibold text-[var(--bg-canvas)] transition-opacity hover:opacity-90"
                  >
                    <PhoneOff className="h-4 w-4" />
                    End
                  </button>
                </>
              ) : isError ? (
                <>
                  <button
                    type="button"
                    onClick={() => void startSession()}
                    className="arc-btn-primary flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--control-radius)] text-sm font-semibold"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenVoiceSettings();
                    }}
                    className="arc-btn-secondary flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--control-radius)] text-sm font-semibold"
                  >
                    Voice settings
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void startSession()}
                    className="arc-btn-primary flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--control-radius)] text-sm font-semibold"
                  >
                    <MicDuotoneIcon className="h-4 w-4" active />
                    Start talking
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="arc-btn-secondary flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--control-radius)] text-sm font-semibold"
                  >
                    Close
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        </div>,
        document.body,
      )}

      {/* Floating Microphone Button (Bottom-Right above mobile tab bar, zero overlap) */}
      <button
        type="button"
        ref={micButtonRef}
        onClick={handleFloatingMicClick}
        aria-label={
          isActive ? 'Open active Talk to Feed voice drawer' : 'Start Talk to Feed voice assistant'
        }
        title={`Talk to Feed (${engineLabel})`}
        className={`fixed bottom-[calc(var(--tabbar)+12px+env(safe-area-inset-bottom))] right-4 z-40 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[var(--accent)] text-[var(--text-ink)] ovl-mic transition-colors hover:bg-[var(--accent-hover)] sm:bottom-[96px] sm:right-6 lg:bottom-6 ${hideFabOnPhone ? 'max-sm:hidden' : ''} ${
          micTucked && !drawerOpen ? 'pointer-events-none translate-y-[calc(100%+24px)] opacity-0' : ''
        } ${
          isActive ? 'ring-2 ring-[var(--text-ink)] ring-offset-2 ring-offset-[var(--bg-canvas)]' : ''
        }`}
      >
        {isActive && muted ? (
          <MicOff className="h-5 w-5 text-[var(--text-ink)]" />
        ) : (
          <MicDuotoneIcon
            className={`h-5.5 w-5.5 ${
              'text-[var(--text-ink)]'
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
