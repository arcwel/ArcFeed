import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  Mic,
  Check,
  Clock,
  List,
  Lock,
  PanelLeft,
  Pencil,
  Plus,
  Share,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OPEN_TALK_TO_FEED_EVENT } from './TalkToFeedDrawer';
import {
  FINANCE_PRIVATE_CHANNEL,
  inferConnectionMode,
  isFinanceAgent,
  type AgentPlatform,
  type AgentRecord,
  type DirectChatConnectionMode,
  type DirectChatMessageRecord,
  type DirectChatRecord,
  type PostType,
} from '../../shared/types';
import { db, getRuntimeConfig } from '../firebase';
import { generateDocId } from '../lib/crypto';
import { AgentAvatar } from './AgentAvatar';
import { SafeMarkdown } from './SafeMarkdown';

export interface PromoteToCardDraft {
  title: string;
  body_md: string;
  channel?: string;
  post_type?: PostType;
  source_app?: string;
  mentions?: string[];
  sourceChatId?: string;
  sourceMessageId?: string;
}

interface DirectChatViewProps {
  user: User;
  agents: AgentRecord[];
  directChats: DirectChatRecord[];
  customAvatars: Record<string, string>;
  onCreateChat: (input: {
    agent_id: string;
    agent_name: string;
    agent_platform: AgentPlatform;
    connection_mode: DirectChatConnectionMode;
    title?: string;
  }) => Promise<DirectChatRecord>;
  onRenameChat: (chatId: string, title: string) => Promise<void>;
  onArchiveChat: (chatId: string, archived: boolean) => Promise<void>;
  onDeleteChat: (chatId: string) => Promise<void>;
  onPromoteToCard: (draft: PromoteToCardDraft) => void;
  onOpenAgentSetup: () => void;
}

interface AgentOption {
  id: string;
  name: string;
  platform: AgentPlatform;
  lastActiveAt: string | null;
  connectionMode: DirectChatConnectionMode;
  readChannels: string[];
  registered: boolean;
  isFinance: boolean;
}

const DEFAULT_AGENT_PRESETS: Array<{
  id: string;
  name: string;
  platform: AgentPlatform;
  connectionMode: DirectChatConnectionMode;
  readChannels: string[];
  isFinance: boolean;
}> = [
  {
    id: 'preset_claude_main',
    name: 'Claude Main',
    platform: 'claude',
    connectionMode: 'mcp_inbox',
    readChannels: ['#main', '#ops-inbox', '#work-projects', '#creative-studio', '#docs-research'],
    isFinance: false,
  },
  {
    id: 'preset_claude_finance',
    name: 'Claude Finance',
    platform: 'claude',
    connectionMode: 'mcp_inbox',
    readChannels: [FINANCE_PRIVATE_CHANNEL],
    isFinance: true,
  },
  {
    id: 'preset_chatgpt_dots',
    name: 'ChatGPT / Dots',
    platform: 'chatgpt',
    connectionMode: 'mcp_inbox',
    readChannels: ['#main', '#ops-inbox', '#work-projects', '#docs-research'],
    isFinance: false,
  },
  {
    id: 'preset_gemini_antigravity',
    name: 'Gemini / Antigravity',
    platform: 'gemini',
    connectionMode: 'live_api',
    readChannels: ['#main', '#ops-inbox', '#work-projects', '#creative-studio', '#docs-research'],
    isFinance: false,
  },
  {
    id: 'preset_local_t3',
    name: 'Local AI (T3)',
    platform: 'local_t3',
    connectionMode: 'local',
    readChannels: ['#main', '#ops-inbox', '#work-projects', '#local-private'],
    isFinance: false,
  },
  {
    id: 'preset_meta_muse',
    name: 'Meta Muse',
    platform: 'muse',
    connectionMode: 'mcp_inbox',
    readChannels: ['#main', '#creative-studio', '#ops-inbox'],
    isFinance: false,
  },
];

const LOCAL_OLLAMA_STORAGE_KEY = 'arcfeed_local_ai_browser_config_v1';

interface LocalBrowserConfig {
  endpoint: string;
  model: string;
}

function readLocalBrowserConfig(): LocalBrowserConfig {
  if (typeof window === 'undefined') {
    return { endpoint: 'http://localhost:11434/api/chat', model: 'llama3.2' };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_OLLAMA_STORAGE_KEY);
    if (!raw) return { endpoint: 'http://localhost:11434/api/chat', model: 'llama3.2' };
    const parsed = JSON.parse(raw) as Partial<LocalBrowserConfig>;
    return {
      endpoint: parsed.endpoint?.trim() || 'http://localhost:11434/api/chat',
      model: parsed.model?.trim() || 'llama3.2',
    };
  } catch {
    return { endpoint: 'http://localhost:11434/api/chat', model: 'llama3.2' };
  }
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

const MODE_LABELS: Record<DirectChatConnectionMode, string> = {
  live_api: 'Live API',
  local: 'Local',
  mcp_inbox: 'MCP Inbox',
};

function modeLabel(mode: DirectChatConnectionMode): string {
  return MODE_LABELS[mode] ?? 'MCP Inbox';
}

/** Compact age for the thread list: now, 22m, 6h, Mon, Dec 3 */
function shortAgo(iso: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'now';
  const diffMin = Math.floor(Math.max(0, Date.now() - ts) / 60000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const date = new Date(ts);
  if (diffHr < 24 * 7) return date.toLocaleDateString([], { weekday: 'short' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Clock time for a message: 09:04, or Mon 09:04 when it is not from today */
function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay ? time : `${date.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/** Day separator label: Today, Yesterday, or a short date */
function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Label under an avatar in the phone agent strip: the agent's short name, never cut mid-word.
 * "Gemini / Antigravity" -> "Gemini", "Local AI (T3)" -> "Local AI", "Claude Finance" -> "Finance".
 */
function shortAgentLabel(name: string, isFinance: boolean): string {
  if (isFinance) return 'Finance';
  const head = name.includes('/') ? name.split('/')[0] ?? name : name;
  const cleaned = head.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  return cleaned || name;
}

function autoTitleFromPrompt(prompt: string, agentName: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return `Chat with ${agentName}`;
  const firstSentence = cleaned.split(/[.!?\n]/)[0]?.trim() || cleaned;
  if (firstSentence.length <= 46) return firstSentence;
  return `${firstSentence.slice(0, 44).trim()}…`;
}

export const DirectChatView: React.FC<DirectChatViewProps> = ({
  user,
  agents,
  directChats,
  customAvatars,
  onCreateChat,
  onRenameChat,
  onArchiveChat,
  onDeleteChat,
  onPromoteToCard,
  onOpenAgentSetup,
}) => {
  const capabilities = getRuntimeConfig()?.directChatCapabilities;

  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileThreadsOpen, setMobileThreadsOpen] = useState(false);
  const [desktopPickerOpen, setDesktopPickerOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pickerAnchor, setPickerAnchor] = useState<'pane' | 'drawer' | 'phone'>('pane');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [headerEditing, setHeaderEditing] = useState(false);
  const [headerTitle, setHeaderTitle] = useState('');

  const [messages, setMessages] = useState<DirectChatMessageRecord[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [streamScopeNote, setStreamScopeNote] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const [localConfigOpen, setLocalConfigOpen] = useState(false);
  const [localConfig, setLocalConfig] = useState<LocalBrowserConfig>(() => readLocalBrowserConfig());

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Chat lists only the agents that are actually connected. The built-in roster is kept
  // separately as a quiet "Not connected" group whose rows open agent setup, so a message is
  // never queued for an agent that has no inbox to read it.
  const agentOptions = useMemo<AgentOption[]>(() => {
    const registeredOptions: AgentOption[] = agents.map((a) => {
      let mode = inferConnectionMode(a);
      if (a.platform === 'claude' && capabilities?.anthropicAvailable) {
        mode = 'live_api';
      }
      return {
        id: a.id,
        name: a.name,
        platform: a.platform,
        lastActiveAt: a.last_active_at,
        connectionMode: mode,
        readChannels: a.read_channels,
        registered: true,
        isFinance: isFinanceAgent(a),
      };
    });

    return registeredOptions;
  }, [agents, capabilities?.anthropicAvailable]);

  const notConnectedPresets = useMemo<AgentOption[]>(() => {
    const missingPresets: AgentOption[] = [];
    for (const preset of DEFAULT_AGENT_PRESETS) {
      const alreadyHas = agentOptions.some((opt) => {
        if (preset.isFinance) return opt.isFinance;
        if (preset.platform === 'claude') return opt.platform === 'claude' && !opt.isFinance;
        return opt.platform === preset.platform;
      });
      if (!alreadyHas) {
        missingPresets.push({
          id: preset.id,
          name: preset.name,
          platform: preset.platform,
          lastActiveAt: null,
          connectionMode: preset.connectionMode,
          readChannels: preset.readChannels,
          registered: false,
          isFinance: preset.isFinance,
        });
      }
    }

    return missingPresets;
  }, [agentOptions]);

  // Select most recent non-archived chat by default
  useEffect(() => {
    if (selectedChatId && directChats.some((c) => c.id === selectedChatId)) {
      return;
    }
    const firstActive = directChats.find((c) => !c.archived) ?? directChats[0] ?? null;
    setSelectedChatId(firstActive ? firstActive.id : null);
  }, [directChats, selectedChatId]);

  const activeChat = useMemo(
    () => directChats.find((c) => c.id === selectedChatId) ?? null,
    [directChats, selectedChatId],
  );

  const activeAgentOption = useMemo(() => {
    if (!activeChat) return null;
    return (
      agentOptions.find((a) => a.id === activeChat.agent_id) ?? {
        id: activeChat.agent_id,
        name: activeChat.agent_name,
        platform: activeChat.agent_platform,
        lastActiveAt: null,
        connectionMode: activeChat.connection_mode,
        readChannels: activeChat.agent_name.toLowerCase().includes('finance')
          ? [FINANCE_PRIVATE_CHANNEL]
          : ['#main', '#ops-inbox', '#work-projects'],
        registered: false,
        isFinance: activeChat.agent_name.toLowerCase().includes('finance'),
      }
    );
  }, [activeChat, agentOptions]);

  // Group conversations under each agent, sorted by most recent activity
  const groupedChats = useMemo(() => {
    const visible = directChats.filter((c) => (showArchived ? true : !c.archived));
    const map = new Map<
      string,
      {
        agentId: string;
        agentName: string;
        agentPlatform: AgentPlatform;
        latestTs: number;
        chats: DirectChatRecord[];
      }
    >();

    for (const chat of visible) {
      const ts = Date.parse(chat.last_message_at || chat.created_at) || 0;
      const existing = map.get(chat.agent_id);
      if (existing) {
        existing.chats.push(chat);
        if (ts > existing.latestTs) existing.latestTs = ts;
      } else {
        map.set(chat.agent_id, {
          agentId: chat.agent_id,
          agentName: chat.agent_name,
          agentPlatform: chat.agent_platform,
          latestTs: ts,
          chats: [chat],
        });
      }
    }

    return Array.from(map.values())
      .map((group) => ({
        ...group,
        chats: [...group.chats].sort(
          (a, b) => Date.parse(b.last_message_at) - Date.parse(a.last_message_at),
        ),
      }))
      .sort((a, b) => b.latestTs - a.latestTs);
  }, [directChats, showArchived]);

  const archivedCount = useMemo(
    () => directChats.filter((c) => c.archived).length,
    [directChats],
  );

  // Close the new-chat picker and the mode menu on outside click or Escape
  useEffect(() => {
    if (!desktopPickerOpen && !modeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (desktopPickerOpen && !target?.closest('[data-chat-picker]')) setDesktopPickerOpen(false);
      if (modeMenuOpen && !target?.closest('[data-chat-modemenu]')) setModeMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setDesktopPickerOpen(false);
      setModeMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [desktopPickerOpen, modeMenuOpen]);

  // Close the phone threads drawer with Escape
  useEffect(() => {
    if (!mobileThreadsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileThreadsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileThreadsOpen]);

  // Leave header rename and the mode menu when the thread changes
  useEffect(() => {
    setHeaderEditing(false);
    setModeMenuOpen(false);
  }, [selectedChatId]);

  // Live Firestore subcollection listener for active chat messages
  useEffect(() => {
    if (!selectedChatId) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }

    setMessagesLoading(true);
    setChatError(null);
    setStreamScopeNote(null);

    const msgsQ = query(
      collection(db, 'direct_chats', selectedChatId, 'messages'),
      where('user_id', '==', user.uid),
      limit(150),
    );

    const unsub = onSnapshot(
      msgsQ,
      (snap) => {
        const list: DirectChatMessageRecord[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              chat_id: String(raw.chat_id ?? selectedChatId),
              user_id: String(raw.user_id ?? user.uid),
              role: (raw.role === 'agent' || raw.role === 'system' ? raw.role : 'user') as
                | 'user'
                | 'agent'
                | 'system',
              author_name: String(raw.author_name ?? ''),
              content: String(raw.content ?? ''),
              status: (raw.status ?? 'sent') as DirectChatMessageRecord['status'],
              promoted_post_id: raw.promoted_post_id ? String(raw.promoted_post_id) : null,
              created_at: toIso(raw.created_at),
            };
          })
          .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
        setMessages(list);
        setMessagesLoading(false);
      },
      (err) => {
        console.error('[DirectChat] Messages listener error:', err);
        setMessagesLoading(false);
      },
    );

    return () => unsub();
  }, [selectedChatId, user.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamingText]);

  const handleStartNewChat = useCallback(
    async (option: AgentOption) => {
      setDesktopPickerOpen(false);
      setMobileThreadsOpen(false);
      setChatError(null);
      try {
        const created = await onCreateChat({
          agent_id: option.id,
          agent_name: option.name,
          agent_platform: option.platform,
          connection_mode: option.connectionMode,
          title: `New ${option.name} thread`,
        });
        setSelectedChatId(created.id);
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Unable to start conversation.');
      }
    },
    [onCreateChat],
  );

  const handleSelectOrCreateForAgent = useCallback(
    async (option: AgentOption, forceNew = false) => {
      if (!forceNew) {
        const existing = directChats.find((c) => c.agent_id === option.id && !c.archived);
        if (existing) {
          setSelectedChatId(existing.id);
          setDesktopPickerOpen(false);
          setMobileThreadsOpen(false);
          return;
        }
      }
      await handleStartNewChat(option);
    },
    [directChats, handleStartNewChat],
  );

  const handleSaveLocalConfig = () => {
    try {
      window.localStorage.setItem(LOCAL_OLLAMA_STORAGE_KEY, JSON.stringify(localConfig));
    } catch {
      // Ignore storage errors
    }
    setLocalConfigOpen(false);
  };

  const handleSwitchMode = async (mode: DirectChatConnectionMode) => {
    if (!activeChat || activeChat.connection_mode === mode) return;
    try {
      await updateDoc(doc(db, 'direct_chats', activeChat.id), {
        connection_mode: mode,
        last_message_preview: activeChat.last_message_preview,
        message_count: activeChat.message_count,
        last_message_at: serverTimestamp(),
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to switch connection mode.');
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeChat || sending) return;
    const content = draft.trim();
    if (!content) return;

    setDraft('');
    setChatError(null);
    setSending(true);

    const userMsgId = generateDocId('msg');
    const authorName = user.displayName || user.email?.split('@')[0] || 'You';
    const isFirstMessage = messages.length === 0 && activeChat.message_count === 0;
    const nextTitle = isFirstMessage
      ? autoTitleFromPrompt(content, activeChat.agent_name)
      : activeChat.title;

    const mode = activeChat.connection_mode;
    const initialStatus: DirectChatMessageRecord['status'] =
      mode === 'mcp_inbox' ? 'queued' : 'sent';

    const userMessageRecord: DirectChatMessageRecord = {
      id: userMsgId,
      chat_id: activeChat.id,
      user_id: user.uid,
      role: 'user',
      author_name: authorName.slice(0, 80),
      content: content.slice(0, 16000),
      status: initialStatus,
      promoted_post_id: null,
      created_at: new Date().toISOString(),
    };

    try {
      // 1. Write user message to Firestore subcollection & update parent thread metadata
      await setDoc(doc(db, 'direct_chats', activeChat.id, 'messages', userMsgId), {
        chat_id: activeChat.id,
        user_id: user.uid,
        role: 'user',
        author_name: userMessageRecord.author_name,
        content: userMessageRecord.content,
        status: initialStatus,
        promoted_post_id: null,
        created_at: serverTimestamp(),
      });

      const nextCount = Math.max(activeChat.message_count, messages.length) + 1;
      await updateDoc(doc(db, 'direct_chats', activeChat.id), {
        title: nextTitle,
        last_message_preview: content.replace(/\s+/g, ' ').slice(0, 180),
        message_count: nextCount,
        last_message_at: serverTimestamp(),
      });

      const idToken = await user.getIdToken();

      // 2a. MCP / Polling Mode -> queue into Express direct_chat_queue for agent pickup
      if (mode === 'mcp_inbox') {
        const resp = await fetch('/api/internal/direct-chat/queue', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            chat: {
              ...activeChat,
              title: nextTitle,
              last_message_preview: content.replace(/\s+/g, ' ').slice(0, 180),
              message_count: nextCount,
            },
            message: userMessageRecord,
          }),
        });
        if (!resp.ok) {
          throw new Error('Queued locally in Firestore, but server inbox queue sync failed.');
        }
        setSending(false);
        return;
      }

      // 2b. Browser-Local Ollama/OpenAI Mode (if Local AI and no server LOCAL_AI_ENDPOINT)
      if (mode === 'local' && !capabilities?.serverLocalAiAvailable) {
        const endpoint = localConfig.endpoint.trim();
        let replyText = '';
        try {
          setStreamingText('Connecting to local endpoint…');
          const localResp = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: localConfig.model || 'llama3.2',
              stream: false,
              messages: [
                {
                  role: 'system',
                  content: `You are ${activeChat.agent_name} inside the user's private ArcFeed workspace. Keep responses clear, practical, and formatted in Markdown.`,
                },
                ...messages.slice(-12).map((m) => ({
                  role: m.role === 'agent' ? 'assistant' : 'user',
                  content: m.content,
                })),
                { role: 'user', content },
              ],
            }),
          });
          if (!localResp.ok) {
            throw new Error(`Local endpoint returned HTTP ${localResp.status}`);
          }
          const json = (await localResp.json()) as {
            message?: { content?: string };
            choices?: Array<{ message?: { content?: string } }>;
          };
          replyText =
            json.message?.content ?? json.choices?.[0]?.message?.content ?? '';
        } catch {
          // Local endpoint unreachable from browser -> gracefully queue for MCP/local polling pickup!
          setStreamingText(null);
          await updateDoc(doc(db, 'direct_chats', activeChat.id, 'messages', userMsgId), {
            content: userMessageRecord.content,
            status: 'queued',
          });
          await fetch('/api/internal/direct-chat/queue', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              chat: {
                ...activeChat,
                title: nextTitle,
                message_count: nextCount,
              },
              message: { ...userMessageRecord, status: 'queued' },
            }),
          }).catch(() => {});
          setChatError(
            `Could not reach ${endpoint} directly from your browser. Message was queued for Local AI agent pickup instead.`,
          );
          setSending(false);
          return;
        }

        setStreamingText(null);
        if (replyText.trim()) {
          const agentMsgId = generateDocId('msg');
          await setDoc(doc(db, 'direct_chats', activeChat.id, 'messages', agentMsgId), {
            chat_id: activeChat.id,
            user_id: user.uid,
            role: 'agent',
            author_name: activeChat.agent_name.slice(0, 80),
            content: replyText.trim().slice(0, 16000),
            status: 'delivered',
            promoted_post_id: null,
            created_at: serverTimestamp(),
          });
          await updateDoc(doc(db, 'direct_chats', activeChat.id), {
            last_message_preview: replyText.replace(/\s+/g, ' ').trim().slice(0, 180),
            message_count: nextCount + 1,
            last_message_at: serverTimestamp(),
          });
        }
        setSending(false);
        return;
      }

      // 2c. Server-side Live API SSE Streaming (/api/chat/stream with scoped search_memory)
      setStreamingText('');
      const resp = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          chatId: activeChat.id,
          agentId: activeChat.agent_id,
          agentName: activeChat.agent_name,
          agentPlatform: activeChat.agent_platform,
          userMessage: content,
          history: messages.slice(-14).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      if (!resp.ok || !resp.body) {
        const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Chat stream failed (HTTP ${resp.status}).`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let streamErr: string | null = null;

      while (true) {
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
            const payload = JSON.parse(dataLine.slice(6)) as {
              text?: string;
              fullText?: string;
              error?: string;
              scoped_channels?: string[];
              memory_hits?: number;
            };
            if (eventName === 'meta' && Array.isArray(payload.scoped_channels)) {
              setStreamScopeNote(
                `Context: ${payload.scoped_channels.join(', ') || 'no channels'} · ${payload.memory_hits ?? 0} memory match${payload.memory_hits === 1 ? '' : 'es'}`,
              );
            } else if (eventName === 'delta' && payload.text) {
              accumulated += payload.text;
              setStreamingText(accumulated);
            } else if (eventName === 'done' && typeof payload.fullText === 'string') {
              accumulated = payload.fullText;
            } else if (eventName === 'error' && payload.error) {
              streamErr = payload.error;
            }
          } catch {
            // Skip malformed SSE frame
          }
        }
      }

      setStreamingText(null);
      if (streamErr) {
        setChatError(streamErr);
      } else if (accumulated.trim().length > 0) {
        const agentMsgId = generateDocId('msg');
        await setDoc(doc(db, 'direct_chats', activeChat.id, 'messages', agentMsgId), {
          chat_id: activeChat.id,
          user_id: user.uid,
          role: 'agent',
          author_name: activeChat.agent_name.slice(0, 80),
          content: accumulated.trim().slice(0, 16000),
          status: 'delivered',
          promoted_post_id: null,
          created_at: serverTimestamp(),
        });
        await updateDoc(doc(db, 'direct_chats', activeChat.id), {
          last_message_preview: accumulated.replace(/\s+/g, ' ').trim().slice(0, 180),
          message_count: nextCount + 1,
          last_message_at: serverTimestamp(),
        });
      }
    } catch (err) {
      setStreamingText(null);
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handlePromoteSingleMessage = (msg: DirectChatMessageRecord) => {
    if (!activeChat) return;
    const finance = activeAgentOption?.isFinance ?? activeChat.agent_name.toLowerCase().includes('finance');
    onPromoteToCard({
      title: activeChat.title || `Note from ${msg.author_name}`,
      body_md: msg.content,
      channel: finance ? FINANCE_PRIVATE_CHANNEL : '#ops-inbox',
      post_type: 'brief',
      source_app: `${activeChat.agent_name} Chat`,
      sourceChatId: activeChat.id,
      sourceMessageId: msg.id,
    });
  };

  const handlePromoteThread = () => {
    if (!activeChat || messages.length === 0) return;
    const finance = activeAgentOption?.isFinance ?? activeChat.agent_name.toLowerCase().includes('finance');
    const summaryMd = messages
      .slice(-8)
      .map((m) => `**${m.author_name}:** ${m.content}`)
      .join('\n\n---\n\n');
    onPromoteToCard({
      title: activeChat.title,
      body_md: summaryMd.slice(0, 11500),
      channel: finance ? FINANCE_PRIVATE_CHANNEL : '#ops-inbox',
      post_type: 'brief',
      source_app: `${activeChat.agent_name} Chat`,
      sourceChatId: activeChat.id,
    });
  };

  const commitRename = async (chatId: string) => {
    const trimmed = editingTitle.trim();
    setEditingChatId(null);
    if (!trimmed) return;
    await onRenameChat(chatId, trimmed);
  };

  const startHeaderRename = () => {
    if (!activeChat) return;
    setHeaderTitle(activeChat.title);
    setHeaderEditing(true);
  };

  const commitHeaderRename = async () => {
    if (!activeChat) return;
    const trimmed = headerTitle.trim();
    setHeaderEditing(false);
    if (!trimmed || trimmed === activeChat.title) return;
    try {
      await onRenameChat(activeChat.id, trimmed);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to rename thread.');
    }
  };

  const openPicker = (anchor: 'pane' | 'drawer' | 'phone') => {
    setModeMenuOpen(false);
    setPickerAnchor(anchor);
    setDesktopPickerOpen((open) => !(open && pickerAnchor === anchor));
  };

  const activeCount = directChats.filter((c) => !c.archived).length;

  // Shared icon-button look: 44px target, quiet until hovered
  const iconBtn =
    'grid h-11 w-11 shrink-0 place-items-center rounded-[var(--control-radius)] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]';

  /** Roster agents that are not connected: listed quietly, each row opens agent setup. */
  const renderNotConnected = (onDone: () => void, variant: 'menu' | 'page') =>
    notConnectedPresets.length > 0 ? (
      <div
        role="group"
        aria-label="Not connected"
        className={variant === 'menu' ? 'mt-1 border-t border-[var(--border-subtle)] pt-1' : 'mt-6'}
      >
        <div className="px-2 pb-1 pt-2 text-[13px] font-semibold text-[var(--text-muted)]">
          Not connected
        </div>
        {notConnectedPresets.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role={variant === 'menu' ? 'menuitem' : undefined}
            onClick={() => {
              onDone();
              onOpenAgentSetup();
            }}
            className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <AgentAvatar
              name={opt.name}
              platform={opt.platform}
              lastActiveAt={null}
              size="xs"
              showStatusDot={false}
            />
            <span className="min-w-0 flex-1 truncate">{opt.name}</span>
            <span className="shrink-0 text-[13px] font-semibold text-[var(--accent-text)]">
              Set up
            </span>
          </button>
        ))}
      </div>
    ) : null;

  const renderAgentPicker = (anchor: 'pane' | 'drawer' | 'phone') =>
    desktopPickerOpen && pickerAnchor === anchor ? (
      <div
        data-chat-picker
        role="menu"
        aria-label="New conversation with"
        className={`absolute ${anchor === 'pane' ? 'left-0' : 'right-0'} top-[calc(100%+4px)] z-50 w-[280px] max-w-[calc(100vw-24px)] rounded-[var(--control-radius)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-1 shadow-[var(--card-shadow)]`}
      >
        <div className="px-2 pb-1 pt-2 text-[13px] font-semibold text-[var(--text-muted)]">
          New conversation with
        </div>
        <div className="max-h-[min(420px,70vh)] overflow-y-auto">
          {agentOptions.length === 0 && (
            <p className="px-2 py-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              No agents connected yet.
            </p>
          )}
          {agentOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => void handleStartNewChat(opt)}
              className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)]"
            >
              <AgentAvatar
                name={opt.name}
                platform={opt.platform}
                lastActiveAt={opt.lastActiveAt}
                customAvatarUrl={customAvatars[opt.id]}
                size="xs"
                showStatusDot={opt.registered}
              />
              <span className="min-w-0 flex-1 truncate">{opt.name}</span>
              {opt.isFinance && (
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" aria-label="Finance only" />
              )}
              <span className="shrink-0 text-[13px] font-medium text-[var(--text-muted)]">
                {modeLabel(opt.connectionMode)}
              </span>
            </button>
          ))}
          {renderNotConnected(() => setDesktopPickerOpen(false), 'menu')}
        </div>
      </div>
    ) : null;

  const renderThreadList = (variant: 'pane' | 'drawer') => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] pl-4 pr-2">
        <h2 className="mr-auto text-[16px] font-bold text-[var(--text-primary)]">Threads</h2>
        <div className="relative" data-chat-picker>
          <button
            type="button"
            onClick={() => openPicker(variant)}
            aria-label="New conversation"
            aria-haspopup="menu"
            aria-expanded={desktopPickerOpen && pickerAnchor === variant}
            className={iconBtn}
          >
            <Plus className="h-5 w-5" />
          </button>
          {renderAgentPicker(variant)}
        </div>
        {variant === 'pane' ? (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Hide threads"
            title="Hide threads"
            className={iconBtn}
          >
            <PanelLeft className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMobileThreadsOpen(false)}
            aria-label="Close threads"
            className={iconBtn}
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {groupedChats.length === 0 ? (
          <p className="px-2 py-6 text-[14px] leading-relaxed text-[var(--text-muted)]">
            No threads yet. Start one with the + button or pick an agent.
          </p>
        ) : (
          groupedChats.map((group) => {
            const matchedOpt = agentOptions.find((o) => o.id === group.agentId);
            const headingId = `tg-${variant}-${group.agentId}`;
            return (
              <section key={group.agentId} aria-labelledby={headingId} className="group/tg pt-2">
                <div className="flex min-h-11 items-center gap-2 pl-2">
                  <h3
                    id={headingId}
                    className="mr-auto truncate text-[13px] font-[650] text-[var(--text-secondary)]"
                  >
                    {group.agentName}
                  </h3>
                  {matchedOpt && (
                    <button
                      type="button"
                      onClick={() => void handleStartNewChat(matchedOpt)}
                      title={`New chat with ${group.agentName}`}
                      aria-label={`New chat with ${group.agentName}`}
                      className={`${iconBtn} text-[var(--text-muted)] md:opacity-0 md:focus-visible:opacity-100 md:group-hover/tg:opacity-100`}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="grid gap-0.5">
                  {group.chats.map((chat) => {
                    const isSelected = chat.id === selectedChatId;
                    const isEditing = editingChatId === chat.id;
                    const isConfirmingDelete = confirmDeleteId === chat.id;

                    if (isEditing) {
                      return (
                        <form
                          key={chat.id}
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitRename(chat.id);
                          }}
                          className="flex items-center gap-1 rounded-[var(--control-radius)] bg-[var(--bg-surface-hover)] p-1"
                        >
                          <label className="sr-only" htmlFor={`rename-${variant}-${chat.id}`}>
                            Thread title
                          </label>
                          <input
                            id={`rename-${variant}-${chat.id}`}
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingChatId(null);
                            }}
                            autoFocus
                            maxLength={140}
                            className="arc-input h-11 min-w-0 flex-1 px-3 text-[14px] md:h-9"
                          />
                          <button
                            type="submit"
                            aria-label="Save thread title"
                            className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--control-radius)] bg-[var(--accent)] text-[var(--text-ink)] hover:bg-[var(--accent-hover)] md:h-9 md:w-9"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingChatId(null)}
                            aria-label="Cancel rename"
                            className={`${iconBtn} md:h-9 md:w-9`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </form>
                      );
                    }

                    return (
                      <div key={chat.id} className="group/row relative">
                        <button
                          type="button"
                          aria-current={isSelected ? 'true' : undefined}
                          onClick={() => {
                            setSelectedChatId(chat.id);
                            setMobileThreadsOpen(false);
                            setConfirmDeleteId(null);
                          }}
                          className={`grid min-h-11 w-full grid-cols-[24px_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-0.5 rounded-[var(--control-radius)] p-2 text-left transition-colors duration-150 ${
                            isSelected
                              ? 'bg-[var(--bg-surface-hover)]'
                              : 'hover:bg-[var(--bg-surface-elevated)]'
                          }`}
                        >
                          <span className="row-span-2 self-start">
                            <AgentAvatar
                              name={chat.agent_name}
                              platform={chat.agent_platform}
                              lastActiveAt={matchedOpt?.lastActiveAt ?? null}
                              customAvatarUrl={customAvatars[chat.agent_id]}
                              size="xs"
                              showStatusDot={false}
                            />
                          </span>
                          <span className="truncate text-[14px] font-[550] text-[var(--text-primary)]">
                            {chat.title}
                          </span>
                          <time
                            dateTime={chat.last_message_at}
                            className="font-mono text-[13px] text-[var(--text-muted)]"
                          >
                            {shortAgo(chat.last_message_at)}
                          </time>
                          <span className="col-start-2 col-end-[-1] truncate text-[13px] text-[var(--text-muted)]">
                            <span className="font-semibold text-[var(--text-secondary)]">
                              {modeLabel(chat.connection_mode)}
                            </span>
                            {' · '}
                            {chat.last_message_preview || 'No messages yet'}
                            {chat.archived && ' · Archived'}
                          </span>
                        </button>

                        {/* Row actions: under the selected row on phones, on hover at desktop sizes */}
                        <div
                          className={`items-center justify-end gap-0.5 px-1 pb-1 md:absolute md:right-1 md:top-1 md:rounded-[var(--control-radius)] md:bg-[var(--bg-surface-elevated)] md:p-0.5 md:shadow-lg ${
                            isConfirmingDelete
                              ? 'flex'
                              : `hidden md:group-focus-within/row:flex md:group-hover/row:flex ${
                                  isSelected ? 'max-md:flex' : ''
                                }`
                          }`}
                        >
                          {isConfirmingDelete ? (
                            <>
                              <span className="px-2 text-[13px] font-semibold text-[var(--danger)]">
                                Delete thread?
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  void onDeleteChat(chat.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="inline-flex h-11 items-center rounded-[6px] bg-[var(--danger)] px-3 text-[13px] font-semibold text-[var(--bg-canvas)] md:h-8"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="inline-flex h-11 items-center rounded-[6px] px-3 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] md:h-8"
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingChatId(chat.id);
                                  setEditingTitle(chat.title);
                                }}
                                title="Rename thread"
                                aria-label="Rename thread"
                                className={`${iconBtn} md:h-8 md:w-8`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onArchiveChat(chat.id, !chat.archived)}
                                title={chat.archived ? 'Restore thread' : 'Archive thread'}
                                aria-label={chat.archived ? 'Restore thread' : 'Archive thread'}
                                className={`${iconBtn} md:h-8 md:w-8`}
                              >
                                {chat.archived ? (
                                  <ArchiveRestore className="h-4 w-4" />
                                ) : (
                                  <Archive className="h-4 w-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(chat.id)}
                                title="Delete thread"
                                aria-label="Delete thread"
                                className={`${iconBtn} hover:text-[var(--danger)] md:h-8 md:w-8`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>

      {archivedCount > 0 && (
        <div className="shrink-0 border-t border-[var(--border-subtle)] p-2">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="flex min-h-11 w-full items-center gap-2 rounded-[var(--control-radius)] px-2 text-[13px] font-semibold text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Archive className="h-4 w-4" />
            {showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}
          </button>
        </div>
      )}
    </div>
  );

  const isFinanceActive =
    activeAgentOption?.isFinance ??
    (activeChat?.agent_name.toLowerCase().includes('finance') || false);

  const agentAvatarFor = (size: 'xs' | 'sm') =>
    activeChat ? (
      <AgentAvatar
        name={activeChat.agent_name}
        platform={activeChat.agent_platform}
        lastActiveAt={activeAgentOption?.lastActiveAt ?? null}
        customAvatarUrl={customAvatars[activeChat.agent_id]}
        size={size}
        showStatusDot={size === 'sm' ? (activeAgentOption?.registered ?? false) : false}
      />
    ) : null;

  return (
    <section className="arc-chat flex min-w-0 flex-col" aria-label="Direct chat">
      {/* Phones: the screen title lives in the tab bar; the thread header row below carries
          the Threads drawer trigger and the new-conversation picker, so no extra title row. */}
      <h2 className="sr-only md:hidden">Chat</h2>

      {/* Phones: connected agents, full short names; the last item opens agent setup */}
      <div
        role="group"
        aria-label="Agents"
        className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 pt-2 md:hidden"
      >
        {agentOptions.map((opt) => {
          const isActiveAgent = activeChat?.agent_id === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isActiveAgent}
              aria-label={opt.name}
              title={opt.name}
              onClick={() => void handleSelectOrCreateForAgent(opt, false)}
              className={`grid w-[84px] shrink-0 content-start justify-items-center gap-1 rounded-[var(--control-radius)] px-1 py-1 text-center text-[13px] font-semibold leading-4 transition-colors duration-150 ${
                isActiveAgent ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <AgentAvatar
                name={opt.name}
                platform={opt.platform}
                lastActiveAt={opt.lastActiveAt}
                customAvatarUrl={customAvatars[opt.id]}
                size="md"
                selected={isActiveAgent}
                showStatusDot={opt.registered}
              />
              <span className="line-clamp-2 break-words">{shortAgentLabel(opt.name, opt.isFinance)}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenAgentSetup}
          className="grid w-[84px] shrink-0 content-start justify-items-center gap-1 rounded-[var(--control-radius)] px-1 py-1 text-center text-[13px] font-semibold leading-4 text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text-primary)]"
        >
          <span className="grid h-10 w-10 place-items-center rounded-[12px] border border-dashed border-[var(--border-strong)]">
            <Plus className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>{agentOptions.length === 0 ? 'Connect' : 'Add agent'}</span>
        </button>
      </div>

      {/* Split view: thread pane + conversation (one bordered panel from md up) */}
      <div className="md:flex md:h-[calc(100dvh-200px)] md:min-h-[520px] lg:h-[calc(100dvh-72px)] md:overflow-hidden md:rounded-[var(--card-radius)] md:border md:border-[var(--border-subtle)] md:bg-[var(--bg-canvas)]">
        {sidebarOpen && (
          <aside
            aria-label="Threads"
            className="hidden w-[288px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] md:flex md:flex-col lg:w-[300px]"
          >
            {renderThreadList('pane')}
          </aside>
        )}

        {/* Phones: threads drawer */}
        {mobileThreadsOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="arc-scrim fixed inset-0"
              aria-hidden="true"
              onClick={() => setMobileThreadsOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Threads"
              className="pt-safe relative z-10 flex h-full w-[86vw] max-w-[340px] flex-col rounded-r-[var(--card-radius)] border-r border-[var(--border-strong)] bg-[var(--bg-surface)]"
            >
              {renderThreadList('drawer')}
            </div>
          </div>
        )}

        {/* Conversation */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-[calc(57px+env(safe-area-inset-top))] z-20 -mx-4 flex min-h-12 items-center gap-0.5 border-b border-[var(--border-subtle)] bg-[var(--header-bg)] px-1 py-0.5 backdrop-blur-[18px] sm:-mx-6 md:static md:mx-0 md:min-h-14 md:gap-1 md:bg-transparent md:py-1 md:pl-4 md:pr-1 md:backdrop-blur-none">
            {/* Phones: Threads drawer trigger */}
            <button
              type="button"
              onClick={() => setMobileThreadsOpen(true)}
              aria-haspopup="dialog"
              aria-label={`Threads, ${activeCount} active`}
              title="Threads"
              className={`${iconBtn} md:hidden`}
            >
              <List className="h-5 w-5" />
            </button>

            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Show threads"
                title="Show threads"
                className={`${iconBtn} -ml-2 hidden md:grid`}
              >
                <PanelLeft className="h-5 w-5" />
              </button>
            )}

            {activeChat ? (
              <>
                <span className="mr-1.5 shrink-0 md:hidden">{agentAvatarFor('xs')}</span>
                <span className="mr-1 hidden shrink-0 md:inline-flex">{agentAvatarFor('sm')}</span>

                {headerEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void commitHeaderRename();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1"
                  >
                    <label className="sr-only" htmlFor="arc-chat-title">
                      Thread title
                    </label>
                    <input
                      id="arc-chat-title"
                      type="text"
                      value={headerTitle}
                      onChange={(e) => setHeaderTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setHeaderEditing(false);
                      }}
                      autoFocus
                      maxLength={140}
                      className="h-9 min-w-0 flex-1 rounded-[6px] bg-[var(--bg-surface-elevated)] px-2 text-[17px] font-bold tracking-[-0.01em] text-[var(--text-primary)] shadow-[0_0_0_2px_var(--accent-hover)] outline-none focus-visible:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Save thread title"
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--control-radius)] bg-[var(--accent)] text-[var(--text-ink)] hover:bg-[var(--accent-hover)]"
                    >
                      <Check className="h-[18px] w-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeaderEditing(false)}
                      aria-label="Cancel rename"
                      className={iconBtn}
                    >
                      <X className="h-[18px] w-[18px]" />
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="grid min-w-0 flex-1">
                      <h2 className="flex min-w-0 items-center gap-1.5 text-[15px] font-bold leading-6 tracking-[-0.01em] text-[var(--text-primary)] md:px-1 md:text-[17px] md:leading-8">
                        <span className="truncate">{activeChat.title}</span>
                        {isFinanceActive && (
                          <Lock
                            className="h-3.5 w-3.5 shrink-0 text-[var(--warning)] md:hidden"
                            aria-label="#finance-private only"
                          />
                        )}
                      </h2>
                      <p className="hidden truncate px-1 text-[13px] text-[var(--text-muted)] md:block">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          {modeLabel(activeChat.connection_mode)}
                        </span>
                        {' · '}
                        {activeChat.agent_name}
                        {isFinanceActive && (
                          <span className="text-[var(--warning)]">
                            {' · '}
                            <Lock className="inline h-3 w-3 align-[-1px]" aria-hidden="true" />{' '}
                            #finance-private only
                          </span>
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={startHeaderRename}
                      aria-label="Rename thread"
                      title="Rename thread"
                      className={`${iconBtn} hidden md:grid`}
                    >
                      <Pencil className="h-[18px] w-[18px]" />
                    </button>

                    {/* Connection mode, endpoint settings and new session live in one menu */}
                    <div className="relative" data-chat-modemenu>
                      <button
                        type="button"
                        onClick={() => {
                          setDesktopPickerOpen(false);
                          setModeMenuOpen((v) => !v);
                        }}
                        aria-haspopup="menu"
                        aria-expanded={modeMenuOpen}
                        aria-label={`Connection: ${modeLabel(activeChat.connection_mode)}`}
                        title="Connection mode"
                        className="grid h-11 min-w-11 shrink-0 place-items-center rounded-[var(--control-radius)] px-0 text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] lg:px-1"
                      >
                        <SlidersHorizontal className="h-[18px] w-[18px] lg:hidden" />
                        <span className="hidden h-7 items-center rounded-[6px] border border-[var(--border-strong)] px-2 text-[13px] font-semibold lg:inline-flex">
                          {modeLabel(activeChat.connection_mode)}
                        </span>
                      </button>
                      {modeMenuOpen && (
                        <div
                          role="menu"
                          aria-label="Connection mode"
                          className="absolute right-0 top-[calc(100%+4px)] z-50 w-[260px] rounded-[var(--control-radius)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-1 shadow-[var(--card-shadow)]"
                        >
                          <div className="px-2 pb-1 pt-2 text-[13px] font-semibold text-[var(--text-muted)]">
                            <span className="md:hidden">{activeChat.agent_name} · </span>
                            Connection
                          </div>
                          {(['live_api', 'local', 'mcp_inbox'] as DirectChatConnectionMode[]).map(
                            (mode) => {
                              const active = activeChat.connection_mode === mode;
                              return (
                                <button
                                  key={mode}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={active}
                                  onClick={() => {
                                    setModeMenuOpen(false);
                                    void handleSwitchMode(mode);
                                  }}
                                  className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)]"
                                >
                                  <span className="flex-1">{modeLabel(mode)}</span>
                                  {active && <Check className="h-4 w-4 text-[var(--accent-text)]" />}
                                </button>
                              );
                            },
                          )}
                          <div className="my-1 h-px bg-[var(--border-subtle)]" />
                          {activeChat.connection_mode === 'local' && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setModeMenuOpen(false);
                                setLocalConfigOpen((v) => !v);
                              }}
                              className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)]"
                            >
                              <SlidersHorizontal className="h-4 w-4 text-[var(--text-muted)]" />
                              Local endpoint
                            </button>
                          )}
                          {activeAgentOption && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setModeMenuOpen(false);
                                void handleStartNewChat(activeAgentOption);
                              }}
                              className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)]"
                            >
                              <Plus className="h-4 w-4 text-[var(--text-muted)]" />
                              New session with {activeAgentOption.name}
                            </button>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setModeMenuOpen(false);
                              startHeaderRename();
                            }}
                            className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)] md:hidden"
                          >
                            <Pencil className="h-4 w-4 text-[var(--text-muted)]" />
                            Rename thread
                          </button>
                          {messages.length > 0 && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setModeMenuOpen(false);
                                handlePromoteThread();
                              }}
                              className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-2 text-left text-[14px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-surface-hover)] md:hidden"
                            >
                              <Share className="h-4 w-4 text-[var(--text-muted)]" />
                              Promote thread to Feed Card
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={handlePromoteThread}
                        aria-label="Promote thread to Feed Card"
                        title="Promote thread to Feed Card"
                        className="hidden h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[var(--control-radius)] px-3 text-[14px] font-semibold text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] md:inline-flex"
                      >
                        <Share className="h-[18px] w-[18px]" />
                        <span className="hidden whitespace-nowrap sm:inline">Promote to Feed Card</span>
                      </button>
                    )}
                  </>
                )}
              </>
            ) : (
              <h2 className="flex-1 px-1 text-[15px] font-bold tracking-[-0.01em] text-[var(--text-primary)] md:text-[17px]">
                No thread open
              </h2>
            )}

            {/* Phones: new-conversation picker */}
            {!headerEditing && (
              <div className="relative md:hidden" data-chat-picker>
                <button
                  type="button"
                  onClick={() => openPicker('phone')}
                  aria-label="New conversation"
                  aria-haspopup="menu"
                  aria-expanded={desktopPickerOpen && pickerAnchor === 'phone'}
                  className={iconBtn}
                >
                  <Plus className="h-5 w-5" />
                </button>
                {renderAgentPicker('phone')}
              </div>
            )}
          </header>

          {/* Local AI browser endpoint settings */}
          {localConfigOpen && activeChat?.connection_mode === 'local' && (
            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
              <div className="mx-auto flex max-w-[720px] flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <label
                    htmlFor="arc-local-endpoint"
                    className="mb-1 block text-[13px] font-semibold text-[var(--text-secondary)]"
                  >
                    Local endpoint (Ollama or OpenAI-compatible, called from this browser)
                  </label>
                  <input
                    id="arc-local-endpoint"
                    type="url"
                    value={localConfig.endpoint}
                    onChange={(e) =>
                      setLocalConfig((prev) => ({ ...prev, endpoint: e.target.value }))
                    }
                    placeholder="http://localhost:11434/api/chat"
                    className="arc-input h-11 w-full px-3 font-mono text-[13px]"
                  />
                </div>
                <div className="w-40">
                  <label
                    htmlFor="arc-local-model"
                    className="mb-1 block text-[13px] font-semibold text-[var(--text-secondary)]"
                  >
                    Model
                  </label>
                  <input
                    id="arc-local-model"
                    type="text"
                    value={localConfig.model}
                    onChange={(e) =>
                      setLocalConfig((prev) => ({ ...prev, model: e.target.value }))
                    }
                    placeholder="llama3.2"
                    className="arc-input h-11 w-full px-3 font-mono text-[13px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveLocalConfig}
                  className="arc-btn-primary h-11 rounded-[var(--control-radius)] px-4 text-[14px] font-semibold"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {/* Message timeline: the page scrolls on phones, the pane scrolls from md up */}
          <div className="min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
            {!activeChat ? (
              <div className="mx-auto max-w-[480px] px-4 py-10">
                <h3 className="text-[20px] font-bold tracking-[-0.01em] text-[var(--text-primary)]">
                  Start a conversation
                </h3>
                <p className="mt-1 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  Live API and Local agents stream replies with scoped ArcFeed memory. MCP agents
                  pick up queued prompts from their inbox.
                </p>
                <div className="mt-4 grid gap-0.5">
                  {agentOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleStartNewChat(opt)}
                      className="flex min-h-11 items-center gap-3 rounded-[var(--control-radius)] px-2 py-1 text-left transition-colors duration-150 hover:bg-[var(--bg-surface-elevated)]"
                    >
                      <AgentAvatar
                        name={opt.name}
                        platform={opt.platform}
                        lastActiveAt={opt.lastActiveAt}
                        customAvatarUrl={customAvatars[opt.id]}
                        size="xs"
                        showStatusDot={opt.registered}
                      />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text-primary)]">
                        {opt.name}
                      </span>
                      <span className="text-[13px] font-semibold text-[var(--text-secondary)]">
                        {modeLabel(opt.connectionMode)}
                      </span>
                    </button>
                  ))}
                </div>
                {agentOptions.length === 0 && (
                  <button
                    type="button"
                    onClick={onOpenAgentSetup}
                    className="arc-btn-primary mt-4 inline-flex min-h-11 items-center gap-2 rounded-[var(--control-radius)] px-4 text-[14px] font-semibold"
                  >
                    <Plus className="h-4 w-4" />
                    Connect an agent
                  </button>
                )}
                {renderNotConnected(() => {}, 'page')}
              </div>
            ) : messagesLoading ? (
              <p className="px-4 py-10 text-center text-[13px] text-[var(--text-muted)]">
                Loading messages…
              </p>
            ) : (
              <div className="mx-auto grid max-w-[720px] gap-5 px-4 pb-[calc(var(--tabbar)+120px+env(safe-area-inset-bottom))] pt-5 md:px-6 md:pb-6 md:pt-6">
                {messages.length === 0 && (
                  <div className="mx-auto max-w-[440px] py-6 text-center text-[14px] leading-relaxed text-[var(--text-muted)]">
                    <p>
                      {activeChat.connection_mode === 'mcp_inbox'
                        ? `${activeChat.agent_name} reads its MCP inbox on a schedule, so replies arrive here when it next checks in.`
                        : `Replies from ${activeChat.agent_name} stream in as it writes.`}
                    </p>
                    <p className="mt-1">
                      {isFinanceActive
                        ? 'This thread only sees #finance-private memory and posts.'
                        : 'It can draw on its allowed channels; #finance-private stays out.'}
                    </p>
                    {!activeAgentOption?.registered &&
                      activeChat.connection_mode === 'mcp_inbox' && (
                        <button
                          type="button"
                          onClick={onOpenAgentSetup}
                          className="mt-2 inline-flex min-h-11 items-center px-2 text-[14px] font-semibold text-[var(--accent-text)] hover:underline"
                        >
                          Connect {activeChat.agent_name} in Agents
                        </button>
                      )}
                  </div>
                )}

                {messages.map((msg, index) => {
                  const isUser = msg.role === 'user';
                  const day = dayLabel(msg.created_at);
                  const dayNote =
                    index === 0 || dayLabel(messages[index - 1].created_at) !== day ? (
                      <p
                        key={`day-${msg.id}`}
                        className="justify-self-center text-[13px] text-[var(--text-muted)]"
                      >
                        {day}
                      </p>
                    ) : null;

                  if (isUser) {
                    return [
                      dayNote,
                      <div
                        key={msg.id}
                        className="group/msg grid max-w-[min(85%,520px)] justify-items-end gap-1 justify-self-end"
                      >
                        <div className="arc-chat-bubble rounded-[16px_16px_4px_16px] bg-[var(--bg-surface-hover)] px-3 py-2 text-[15px] leading-[1.5] text-[var(--text-primary)]">
                          <SafeMarkdown content={msg.content} />
                        </div>
                        <div className="flex items-center gap-1 text-[13px] text-[var(--text-muted)]">
                          <button
                            type="button"
                            onClick={() => handlePromoteSingleMessage(msg)}
                            aria-label="Promote message to Feed Card"
                            title="Promote to Feed Card"
                            className="-my-3 grid h-11 w-11 place-items-center rounded-[6px] text-[var(--text-muted)] transition-opacity duration-150 hover:text-[var(--text-primary)] md:h-7 md:w-7 md:opacity-0 md:focus-visible:opacity-100 md:group-hover/msg:opacity-100"
                          >
                            <Share className="h-3.5 w-3.5" />
                          </button>
                          <time dateTime={msg.created_at} className="font-mono">
                            {clockTime(msg.created_at)}
                          </time>
                          {msg.status === 'queued' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="whitespace-nowrap">Queued for agent pickup</span>
                            </>
                          )}
                          {msg.promoted_post_id && (
                            <>
                              <span aria-hidden="true">·</span>
                              <Check className="h-3.5 w-3.5 text-[var(--success)]" aria-hidden="true" />
                              <span>Promoted</span>
                            </>
                          )}
                        </div>
                      </div>,
                    ];
                  }

                  return [
                    dayNote,
                    <div key={msg.id} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3">
                      <div className="row-span-3 pt-0.5">{agentAvatarFor('xs')}</div>
                      <div className="text-[13px] leading-7 text-[var(--text-muted)]">
                        <b className="mr-2 font-[650] text-[var(--text-primary)]">
                          {msg.author_name || activeChat.agent_name}
                        </b>
                        <time dateTime={msg.created_at} className="font-mono text-[13px]">
                          {clockTime(msg.created_at)}
                        </time>
                      </div>
                      <div className="arc-chat-text text-[15px] leading-[1.55] text-[var(--text-primary)]">
                        <SafeMarkdown content={msg.content} />
                      </div>
                      <div className="-ml-2 mt-1 flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handlePromoteSingleMessage(msg)}
                          className="inline-flex min-h-11 items-center gap-2 rounded-[6px] px-2 text-[13px] font-semibold text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)] md:min-h-9"
                        >
                          <Share className="h-3.5 w-3.5" />
                          Promote to Feed Card
                        </button>
                        {msg.promoted_post_id && (
                          <span className="inline-flex items-center gap-1 px-2 text-[13px] font-semibold text-[var(--success)]">
                            <Check className="h-3.5 w-3.5" />
                            Promoted to Feed
                          </span>
                        )}
                      </div>
                    </div>,
                  ];
                })}

                {streamingText !== null && (
                  <div className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3" aria-live="polite">
                    <div className="row-span-2 pt-0.5">{agentAvatarFor('xs')}</div>
                    <div className="text-[13px] leading-7 text-[var(--text-muted)]">
                      <b className="mr-2 font-[650] text-[var(--text-primary)]">
                        {activeChat.agent_name}
                      </b>
                      <span className="font-mono text-[13px]">writing</span>
                    </div>
                    <div className="arc-chat-text text-[15px] leading-[1.55] text-[var(--text-primary)]">
                      {streamingText ? (
                        <>
                          <SafeMarkdown content={streamingText} />
                          <span className="arc-chat-caret" aria-hidden="true" />
                        </>
                      ) : (
                        <span className="text-[var(--text-muted)]">
                          Thinking
                          <span className="arc-chat-caret" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {streamScopeNote && (
                  <p className="justify-self-center text-center text-[13px] text-[var(--text-muted)]">
                    {streamScopeNote}
                  </p>
                )}

                {chatError && (
                  <p
                    role="alert"
                    className="border-l-2 border-[var(--danger)] pl-3 text-[13px] leading-relaxed text-[var(--danger)]"
                  >
                    {chatError}
                  </p>
                )}

                <div
                  ref={messagesEndRef}
                  className="scroll-mb-[calc(var(--tabbar)+96px+env(safe-area-inset-bottom))] md:scroll-mb-0"
                />
              </div>
            )}
          </div>

          {/* Composer: fixed above the tab bar on phones, docked under the pane from md up */}
          {activeChat && (
            <form
              onSubmit={handleSendMessage}
              className="fixed inset-x-0 bottom-[calc(var(--tabbar)+env(safe-area-inset-bottom))] z-30 border-t border-[var(--border-subtle)] bg-[var(--header-bg)] px-3 py-2 backdrop-blur-[18px] md:static md:z-auto md:border-t-0 md:bg-transparent md:px-6 md:pb-6 md:pt-2 md:backdrop-blur-none"
            >
              <div className="mx-auto flex max-w-[720px] items-end gap-2 rounded-[var(--card-radius)] border border-[var(--field-line)] bg-[var(--bg-surface)] py-1 pl-3 pr-1 transition-colors duration-150 focus-within:border-[var(--accent-hover)]">
                <label className="sr-only" htmlFor="arc-chat-input">
                  Message
                </label>
                <textarea
                  id="arc-chat-input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  rows={1}
                  placeholder={`Message ${activeChat.agent_name}`}
                  disabled={sending}
                  className="max-h-[120px] min-h-10 flex-1 resize-none border-0 bg-transparent py-2 text-[15px] leading-[1.5] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus-visible:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event(OPEN_TALK_TO_FEED_EVENT))}
                  aria-label="Talk to Feed"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--control-radius)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] sm:hidden"
                >
                  <Mic className="h-[18px] w-[18px]" />
                </button>
                <button
                  type="submit"
                  disabled={sending || draft.trim().length === 0}
                  aria-label={
                    activeChat.connection_mode === 'mcp_inbox' ? 'Queue message' : 'Send message'
                  }
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--control-radius)] bg-[var(--accent)] text-[var(--text-ink)] transition-[background-color,transform] duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.94] disabled:opacity-50 disabled:hover:bg-[var(--accent)]"
                >
                  <ArrowUp className="h-[18px] w-[18px]" />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
};
