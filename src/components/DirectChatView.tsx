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
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock,
  Edit3,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { useUiLayout } from '../lib/uiTheme';
import { AgentAvatar, formatRelativeTime } from './AgentAvatar';
import { ChatIcon } from './ArcIcons';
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

function modeBadgeStyle(mode: DirectChatConnectionMode): { label: string; className: string } {
  if (mode === 'live_api') {
    return {
      label: 'Live API',
      className: 'bg-[#6366F1]/14 text-[#A5B4FC] border-[#6366F1]/30',
    };
  }
  if (mode === 'local') {
    return {
      label: 'Local',
      className: 'bg-[#10B981]/14 text-[#6EE7B7] border-[#10B981]/30',
    };
  }
  return {
    label: 'MCP Inbox',
    className: 'bg-[#F59E0B]/14 text-[#FCD34D] border-[#F59E0B]/30',
  };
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
  const { isBento } = useUiLayout();
  const capabilities = getRuntimeConfig()?.directChatCapabilities;

  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileThreadsOpen, setMobileThreadsOpen] = useState(false);
  const [desktopPickerOpen, setDesktopPickerOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
  const pickerRef = useRef<HTMLDivElement | null>(null);

  // Merge registered agents with built-in presets so every requested agent is immediately pickable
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

    const missingPresets: AgentOption[] = [];
    for (const preset of DEFAULT_AGENT_PRESETS) {
      const alreadyHas = registeredOptions.some((opt) => {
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

    return [...registeredOptions, ...missingPresets];
  }, [agents, capabilities?.anthropicAvailable]);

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

  // Close desktop agent picker dropdown on outside click
  useEffect(() => {
    if (!desktopPickerOpen) return;
    const handler = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setDesktopPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [desktopPickerOpen]);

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

  const renderGroupedSidebarList = () => (
    <div className="flex h-full flex-col">
      {/* Desktop / Drawer Agent Picker Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-3">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-[var(--text-primary)]">Conversations</div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {directChats.filter((c) => !c.archived).length} active threads
          </div>
        </div>

        <div className="relative" ref={pickerRef}>
          <button
            type="button"
            onClick={() => setDesktopPickerOpen((v) => !v)}
            className="arc-btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
            <ChevronDown className="h-3 w-3 opacity-80" />
          </button>

          {desktopPickerOpen && (
            <div
              className="absolute right-0 top-[calc(100%+6px)] z-50 w-64 overflow-hidden rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
              role="menu"
            >
              <div className="border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Start New Chat With
              </div>
              <div className="max-h-72 overflow-y-auto py-1">
                {agentOptions.map((opt) => {
                  const badge = modeBadgeStyle(opt.connectionMode);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleStartNewChat(opt)}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-surface-hover)]"
                    >
                      <AgentAvatar
                        name={opt.name}
                        platform={opt.platform}
                        lastActiveAt={opt.lastActiveAt}
                        customAvatarUrl={customAvatars[opt.id]}
                        size="xs"
                        showStatusDot={opt.registered}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                          {opt.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                          <span>{badge.label}</span>
                          {opt.isFinance && (
                            <span className="inline-flex items-center gap-0.5 text-[#FBBF24]">
                              <Lock className="h-2.5 w-2.5" /> Finance
                            </span>
                          )}
                        </div>
                      </div>
                      <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Grouped Thread List */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-4">
        {groupedChats.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--border-subtle)] px-3.5 py-6 text-center">
            <ChatIcon className="mx-auto mb-2 h-6 w-6 text-[var(--text-muted)]" />
            <p className="text-[12.5px] font-medium text-[var(--text-primary)]">No chats yet</p>
            <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">
              Pick an agent to start a multi-turn thread.
            </p>
          </div>
        ) : (
          groupedChats.map((group) => {
            const matchedOpt = agentOptions.find((o) => o.id === group.agentId);
            return (
              <div key={group.agentId} className="space-y-1">
                <div className="flex items-center justify-between px-2 py-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <AgentAvatar
                      name={group.agentName}
                      platform={group.agentPlatform}
                      lastActiveAt={matchedOpt?.lastActiveAt ?? null}
                      customAvatarUrl={customAvatars[group.agentId]}
                      size="xs"
                      showStatusDot={false}
                    />
                    <span className="truncate text-[11.5px] font-semibold text-[var(--text-secondary)]">
                      {group.agentName}
                    </span>
                    <span className="text-[10.5px] text-[var(--text-muted)]">
                      ({group.chats.length})
                    </span>
                  </div>
                  {matchedOpt && (
                    <button
                      type="button"
                      onClick={() => void handleStartNewChat(matchedOpt)}
                      title={`New chat with ${group.agentName}`}
                      aria-label={`New chat with ${group.agentName}`}
                      className="rounded-md p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  {group.chats.map((chat) => {
                    const isSelected = chat.id === selectedChatId;
                    const badge = modeBadgeStyle(chat.connection_mode);
                    const isEditing = editingChatId === chat.id;
                    const isConfirmingDelete = confirmDeleteId === chat.id;

                    return (
                      <div
                        key={chat.id}
                        className={`group relative rounded-[11px] border transition-colors ${
                          isSelected
                            ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]'
                            : 'border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void commitRename(chat.id);
                            }}
                            className="flex items-center gap-1.5 p-2"
                          >
                            <input
                              type="text"
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              autoFocus
                              maxLength={140}
                              className="arc-input h-8 flex-1 px-2 text-[12px]"
                            />
                            <button
                              type="submit"
                              aria-label="Save thread title"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingChatId(null)}
                              aria-label="Cancel rename"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedChatId(chat.id);
                              setMobileThreadsOpen(false);
                              setConfirmDeleteId(null);
                            }}
                            className="flex w-full items-start gap-2.5 px-2.5 py-2 text-left"
                          >
                            <AgentAvatar
                              name={chat.agent_name}
                              platform={chat.agent_platform}
                              lastActiveAt={matchedOpt?.lastActiveAt ?? null}
                              customAvatarUrl={customAvatars[chat.agent_id]}
                              size="xs"
                              showStatusDot={false}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                                  {chat.title}
                                </span>
                                <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                                  {formatRelativeTime(chat.last_message_at)}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                {chat.archived && (
                                  <span className="text-[10px] text-[var(--text-muted)]">
                                    Archived
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        )}

                        {!isEditing && (
                          <div className="flex items-center justify-end gap-1 px-2 pb-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1 text-[10.5px]">
                                <span className="text-[#F87171]">Delete?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void onDeleteChat(chat.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="rounded bg-[#EF4444] px-1.5 py-0.5 font-semibold text-white"
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[var(--text-secondary)]"
                                >
                                  No
                                </button>
                              </div>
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
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--text-primary)]"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onArchiveChat(chat.id, !chat.archived)}
                                  title={chat.archived ? 'Restore thread' : 'Archive thread'}
                                  aria-label={chat.archived ? 'Restore thread' : 'Archive thread'}
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--text-primary)]"
                                >
                                  <Archive className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(chat.id)}
                                  title="Delete thread"
                                  aria-label="Delete thread"
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[#EF4444]/15 hover:text-[#F87171]"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer toggle for archived threads */}
      {archivedCount > 0 && (
        <div className="border-t border-[var(--border-subtle)] px-3 py-2">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Archive className="h-3.5 w-3.5" />
              {showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}
            </span>
          </button>
        </div>
      )}
    </div>
  );

  const isFinanceActive =
    activeAgentOption?.isFinance ??
    (activeChat?.agent_name.toLowerCase().includes('finance') || false);

  return (
    <section className="flex flex-col gap-3">
      {/* Mobile Horizontal Scrollable Agent Picker Strip (< md) */}
      <div className="md:hidden">
        <div className="mb-1.5 flex items-center justify-between px-0.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Start or Switch Agent Chat
          </span>
          <button
            type="button"
            onClick={() => setMobileThreadsOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-semibold text-[var(--text-primary)]"
          >
            <PanelLeftOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Threads ({directChats.filter((c) => !c.archived).length})</span>
          </button>
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {agentOptions.map((opt) => {
            const isActiveAgent = activeChat?.agent_id === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void handleSelectOrCreateForAgent(opt, false)}
                className={`flex shrink-0 items-center gap-2 rounded-[12px] border px-2.5 py-2 transition-colors ${
                  isActiveAgent
                    ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                }`}
              >
                <AgentAvatar
                  name={opt.name}
                  platform={opt.platform}
                  lastActiveAt={opt.lastActiveAt}
                  customAvatarUrl={customAvatars[opt.id]}
                  size="xs"
                  showStatusDot={opt.registered}
                />
                <span className="whitespace-nowrap text-[12px] font-medium text-[var(--text-primary)]">
                  {opt.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Chat Container */}
      <div
        className={`arc-card relative flex h-[calc(100vh-220px)] min-h-[520px] overflow-hidden ${
          isBento ? 'rounded-[20px]' : 'rounded-[12px]'
        }`}
      >
        {/* Desktop & Tablet Collapsible Agent-Grouped Sidebar */}
        {sidebarOpen && (
          <aside className="hidden w-[280px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-inset)]/40 md:flex md:flex-col">
            {renderGroupedSidebarList()}
          </aside>
        )}

        {/* Mobile Slide-Over Threads Drawer */}
        {mobileThreadsOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={() => setMobileThreadsOpen(false)}
            />
            <div className="relative z-10 flex h-full w-[85vw] max-w-[320px] flex-col border-r border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-3">
                <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Agent Threads
                </span>
                <button
                  type="button"
                  onClick={() => setMobileThreadsOpen(false)}
                  aria-label="Close threads drawer"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1">{renderGroupedSidebarList()}</div>
            </div>
          </div>
        )}

        {/* Right Conversation Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Active Thread Header */}
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                title={sidebarOpen ? 'Collapse conversations' : 'Expand conversations'}
                aria-label={sidebarOpen ? 'Collapse conversations' : 'Expand conversations'}
                className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] md:flex"
              >
                {sidebarOpen ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" />
                )}
              </button>

              {activeChat ? (
                <>
                  <AgentAvatar
                    name={activeChat.agent_name}
                    platform={activeChat.agent_platform}
                    lastActiveAt={activeAgentOption?.lastActiveAt ?? null}
                    customAvatarUrl={customAvatars[activeChat.agent_id]}
                    size="sm"
                    showStatusDot={activeAgentOption?.registered ?? false}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                        {activeChat.title}
                      </h2>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span>{activeChat.agent_name}</span>
                      <span>·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isFinanceActive ? 'text-[#FBBF24]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <Lock className="h-3 w-3" />
                        {isFinanceActive
                          ? '#finance-private only'
                          : '#finance-private excluded'}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <ChatIcon className="h-5 w-5 text-[var(--accent)]" active />
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Direct Chat
                  </h2>
                </div>
              )}
            </div>

            {activeChat && (
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Connection mode selector */}
                <div className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-0.5 text-[11px]">
                  {(['live_api', 'local', 'mcp_inbox'] as DirectChatConnectionMode[]).map(
                    (mode) => {
                      const active = activeChat.connection_mode === mode;
                      const label =
                        mode === 'live_api'
                          ? 'Live API'
                          : mode === 'local'
                            ? 'Local'
                            : 'MCP Inbox';
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => void handleSwitchMode(mode)}
                          className={`rounded-md px-2 py-1 font-medium transition-colors ${
                            active
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    },
                  )}
                </div>

                {activeChat.connection_mode === 'local' && (
                  <button
                    type="button"
                    onClick={() => setLocalConfigOpen((v) => !v)}
                    title="Configure Local AI endpoint"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Endpoint</span>
                  </button>
                )}

                {activeAgentOption && (
                  <button
                    type="button"
                    onClick={() => void handleStartNewChat(activeAgentOption)}
                    title="Start fresh session with this agent"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">New Session</span>
                  </button>
                )}

                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handlePromoteThread}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-semibold text-[var(--accent)] hover:brightness-110"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    <span>Promote to Feed Card</span>
                  </button>
                )}
              </div>
            )}
          </header>

          {/* Local AI Browser Endpoint Popover */}
          {localConfigOpen && activeChat?.connection_mode === 'local' && (
            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-3">
              <div className="flex flex-wrap items-end gap-2.5">
                <div className="min-w-[200px] flex-1">
                  <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                    Local Ollama / OpenAI-Compatible Endpoint (called directly from your browser)
                  </label>
                  <input
                    type="url"
                    value={localConfig.endpoint}
                    onChange={(e) =>
                      setLocalConfig((prev) => ({ ...prev, endpoint: e.target.value }))
                    }
                    placeholder="http://localhost:11434/api/chat"
                    className="arc-input h-9 w-full px-3 text-[12.5px]"
                  />
                </div>
                <div className="w-40">
                  <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                    Model
                  </label>
                  <input
                    type="text"
                    value={localConfig.model}
                    onChange={(e) =>
                      setLocalConfig((prev) => ({ ...prev, model: e.target.value }))
                    }
                    placeholder="llama3.2"
                    className="arc-input h-9 w-full px-3 text-[12.5px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveLocalConfig}
                  className="arc-btn-primary h-9 px-3 text-[12px] font-semibold"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {/* Message Timeline */}
          <div className="flex-1 overflow-y-auto px-3.5 py-4 sm:px-5">
            {!activeChat ? (
              <div className="mx-auto flex h-full max-w-lg flex-col items-center justify-center text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <ChatIcon className="h-6 w-6" active />
                </div>
                <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Start a Direct Conversation
                </h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  Chat directly with any registered agent across concurrent threads. Live API and
                  Local agents stream immediately with scoped ArcFeed memory; MCP agents pick up
                  queued prompts from their inbox.
                </p>
                <div className="mt-5 grid w-full grid-cols-2 gap-2 sm:grid-cols-3">
                  {agentOptions.map((opt) => {
                    const badge = modeBadgeStyle(opt.connectionMode);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void handleStartNewChat(opt)}
                        className="flex flex-col items-center gap-2 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-3 text-center transition-colors hover:border-[var(--accent)]/45 hover:bg-[var(--bg-surface-hover)]"
                      >
                        <AgentAvatar
                          name={opt.name}
                          platform={opt.platform}
                          lastActiveAt={opt.lastActiveAt}
                          customAvatarUrl={customAvatars[opt.id]}
                          size="sm"
                          showStatusDot={opt.registered}
                        />
                        <div className="w-full truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                          {opt.name}
                        </div>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : messagesLoading ? (
              <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">
                Loading thread messages…
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {messages.length === 0 && (
                  <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-inset)]/50 p-4 text-[12.5px] text-[var(--text-secondary)]">
                    <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                      <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                      <span>
                        {activeChat.connection_mode === 'mcp_inbox'
                          ? `${activeChat.agent_name} · MCP Inbox Queue Ready`
                          : `${activeChat.agent_name} · Ready with Scoped Memory`}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed">
                      {activeChat.connection_mode === 'mcp_inbox'
                        ? 'Messages you send here are queued into this agent’s direct_chat_queue (via get_mentions_inbox). When the agent responds using reply_direct_chat, the reply appears right in this thread.'
                        : isFinanceActive
                          ? 'This thread is strictly isolated to #finance-private memory and posts.'
                          : 'Replies automatically pull relevant saved items and recent posts from this agent’s allowed channels, strictly excluding #finance-private.'}
                    </p>
                    {!activeAgentOption?.registered &&
                      activeChat.connection_mode === 'mcp_inbox' && (
                        <button
                          type="button"
                          onClick={onOpenAgentSetup}
                          className="mt-2.5 inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline"
                        >
                          Connect {activeChat.agent_name} credentials in Agents →
                        </button>
                      )}
                  </div>
                )}

                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <div className="mt-0.5 shrink-0">
                          <AgentAvatar
                            name={activeChat.agent_name}
                            platform={activeChat.agent_platform}
                            lastActiveAt={activeAgentOption?.lastActiveAt ?? null}
                            customAvatarUrl={customAvatars[activeChat.agent_id]}
                            size="xs"
                            showStatusDot={false}
                          />
                        </div>
                      )}

                      <div
                        className={`group max-w-[86%] rounded-[16px] border px-3.5 py-2.5 sm:max-w-[78%] ${
                          isUser
                            ? 'border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
                          <span className="font-semibold text-[var(--text-secondary)]">
                            {msg.author_name}
                          </span>
                          <span>{formatRelativeTime(msg.created_at)}</span>
                        </div>

                        <div className="text-[13.5px] leading-relaxed">
                          <SafeMarkdown content={msg.content} />
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/60 pt-1.5">
                          <div className="flex items-center gap-1.5">
                            {msg.status === 'queued' && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/35 bg-[#F59E0B]/12 px-1.5 py-0.5 text-[10.5px] font-medium text-[#FCD34D]">
                                <Clock className="h-3 w-3" />
                                Queued for agent pickup
                              </span>
                            )}
                            {msg.promoted_post_id && (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#34D399]">
                                <Check className="h-3 w-3" />
                                Promoted to Feed
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handlePromoteSingleMessage(msg)}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--accent)]"
                          >
                            <ArrowUpRight className="h-3 w-3" />
                            <span>Promote to Feed Card</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {streamingText !== null && (
                  <div className="flex justify-start gap-2.5">
                    <div className="mt-0.5 shrink-0">
                      <AgentAvatar
                        name={activeChat.agent_name}
                        platform={activeChat.agent_platform}
                        lastActiveAt={activeAgentOption?.lastActiveAt ?? null}
                        customAvatarUrl={customAvatars[activeChat.agent_id]}
                        size="xs"
                        showStatusDot={false}
                      />
                    </div>
                    <div className="max-w-[82%] rounded-[16px] border border-[var(--accent)]/35 bg-[var(--bg-inset)] px-3.5 py-2.5">
                      <div className="mb-1 text-[11px] font-semibold text-[var(--accent)]">
                        {activeChat.agent_name} · Streaming…
                      </div>
                      <div className="text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                        {streamingText ? (
                          <SafeMarkdown content={streamingText} />
                        ) : (
                          <span className="text-[var(--text-muted)]">Thinking…</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {streamScopeNote && (
                  <div className="text-center text-[11px] text-[var(--text-muted)]">
                    {streamScopeNote}
                  </div>
                )}

                {chatError && (
                  <div className="rounded-[12px] border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-[12.5px] text-[#FCA5A5]">
                    {chatError}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Message Composer Bar */}
          {activeChat && (
            <form
              onSubmit={handleSendMessage}
              className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:px-4"
            >
              <div className="mx-auto flex max-w-3xl items-end gap-2">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendMessage();
                    }
                  }}
                  rows={1}
                  placeholder={
                    activeChat.connection_mode === 'mcp_inbox'
                      ? `Queue a direct prompt for ${activeChat.agent_name}…`
                      : `Message ${activeChat.agent_name}…`
                  }
                  disabled={sending}
                  className="arc-input max-h-36 min-h-[44px] flex-1 resize-none px-3.5 py-2.5 text-[13.5px] leading-snug"
                />
                <button
                  type="submit"
                  disabled={sending || draft.trim().length === 0}
                  aria-label="Send message"
                  className="arc-btn-primary inline-flex h-[44px] shrink-0 items-center gap-1.5 px-4 text-[13px] font-semibold disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {activeChat.connection_mode === 'mcp_inbox' ? 'Queue' : 'Send'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
};
