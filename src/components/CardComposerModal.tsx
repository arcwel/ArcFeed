import type { User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Link2,
  Lock,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  COMPOSER_CHANNELS,
  FINANCE_PRIVATE_CHANNEL,
  isFinanceAgent,
  isSafeHttpUrl,
  SAVED_CHANNEL,
  slugifyAgentHandle,
  type AgentPlatform,
  type AgentRecord,
  type CarouselCard,
  type PostPriority,
  type PostRecord,
  type PostType,
} from '../../shared/types';
import { useUiLayout } from '../lib/uiTheme';
import { AgentAvatar } from './AgentAvatar';
import {
  BriefTypeIcon,
  CarouselTypeIcon,
  DecisionTypeIcon,
  ImageTypeIcon,
} from './ArcIcons';
import type { PromoteToCardDraft } from './DirectChatView';

interface CardComposerModalProps {
  open: boolean;
  user: User;
  agents: AgentRecord[];
  activeChannels: string[];
  customAvatars: Record<string, string>;
  initialDraft?: PromoteToCardDraft | null;
  onClose: () => void;
  onPublish: (input: {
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
  }) => Promise<PostRecord>;
  onPublished?: (post: PostRecord, draft?: PromoteToCardDraft | null) => void;
}

interface SlideDraft {
  id: string;
  title: string;
  body: string;
  image_url: string;
  link_url: string;
  link_label: string;
}

interface MentionChipOption {
  handle: string;
  label: string;
  platform: AgentPlatform;
  agentId?: string;
  financeAllowed: boolean;
}

const BASE_MENTION_CHIPS: MentionChipOption[] = [
  { handle: 'claude', label: '@Claude', platform: 'claude', financeAllowed: false },
  { handle: 'fable', label: '@Fable', platform: 'claude', financeAllowed: false },
  { handle: 'claudefinance', label: '@ClaudeFinance', platform: 'claude', financeAllowed: true },
  { handle: 'dots', label: '@Dots', platform: 'chatgpt', financeAllowed: false },
  { handle: 'gemini', label: '@Gemini', platform: 'gemini', financeAllowed: false },
  { handle: 'localt3', label: '@LocalT3', platform: 'local_t3', financeAllowed: true },
  { handle: 'muse', label: '@Muse', platform: 'muse', financeAllowed: false },
];

const DEFAULT_DECISION_ACTIONS = ['Approve', 'Reject', 'Snooze 4h'];

function makeSlide(index: number): SlideDraft {
  return {
    id: `slide_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    body: '',
    image_url: '',
    link_url: '',
    link_label: '',
  };
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const CardComposerModal: React.FC<CardComposerModalProps> = ({
  open,
  user,
  agents,
  activeChannels,
  customAvatars,
  initialDraft,
  onClose,
  onPublish,
  onPublished,
}) => {
  const { isBento } = useUiLayout();

  const [postType, setPostType] = useState<PostType>('brief');
  const [channel, setChannel] = useState<string>('#ops-inbox');
  const [priority, setPriority] = useState<PostPriority>('normal');
  const [title, setTitle] = useState('');
  const [bodyMd, setBodyMd] = useState('');
  const [sourceApp, setSourceApp] = useState('User');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');

  // Image card state
  const [primaryImageUrl, setPrimaryImageUrl] = useState('');
  const [comparisonImageUrl, setComparisonImageUrl] = useState('');

  // Carousel card state (2–10 slides)
  const [slides, setSlides] = useState<SlideDraft[]>(() => [makeSlide(1), makeSlide(2)]);

  // Decision card state
  const [decisionActions, setDecisionActions] = useState<string[]>([...DEFAULT_DECISION_ACTIONS]);
  const [newActionLabel, setNewActionLabel] = useState('');

  // @Mention chips
  const [selectedMentions, setSelectedMentions] = useState<string[]>([]);

  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Ordered channel options: primary composer channels first, plus any other active channels (never #saved)
  const channelOptions = useMemo(() => {
    const set = new Set<string>(COMPOSER_CHANNELS);
    for (const ch of activeChannels) {
      if (ch !== SAVED_CHANNEL) set.add(ch);
    }
    return Array.from(set);
  }, [activeChannels]);

  // Combine standard @mention chips with any custom registered agent handles
  const allMentionChips = useMemo<MentionChipOption[]>(() => {
    const list: MentionChipOption[] = [...BASE_MENTION_CHIPS];
    const seen = new Set(list.map((c) => c.handle));

    for (const agent of agents) {
      const handle = slugifyAgentHandle(agent.name);
      if (!handle || seen.has(handle)) continue;
      seen.add(handle);
      list.push({
        handle,
        label: `@${agent.name}`,
        platform: agent.platform,
        agentId: agent.id,
        financeAllowed: isFinanceAgent(agent) || agent.platform === 'local_t3',
      });
    }
    return list;
  }, [agents]);

  const isFinanceChannel = channel === FINANCE_PRIVATE_CHANNEL;

  const visibleMentionChips = useMemo(
    () => (isFinanceChannel ? allMentionChips.filter((c) => c.financeAllowed) : allMentionChips),
    [allMentionChips, isFinanceChannel],
  );

  // Privacy Guardrail: immediately strip non-finance mentions if user switches to #finance-private
  useEffect(() => {
    if (!isFinanceChannel) return;
    const allowedSet = new Set(
      allMentionChips.filter((c) => c.financeAllowed).map((c) => c.handle),
    );
    setSelectedMentions((prev) => prev.filter((m) => allowedSet.has(m)));
  }, [isFinanceChannel, allMentionChips]);

  // Reset or hydrate form when modal opens
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
    setUploadingSlot(null);

    if (initialDraft) {
      setPostType(initialDraft.post_type ?? 'brief');
      setChannel(
        initialDraft.channel && initialDraft.channel !== SAVED_CHANNEL
          ? initialDraft.channel
          : '#ops-inbox',
      );
      setPriority('normal');
      setTitle(initialDraft.title ?? '');
      setBodyMd(initialDraft.body_md ?? '');
      setSourceApp(initialDraft.source_app || 'User');
      setLinkUrl('');
      setLinkLabel('');
      setPrimaryImageUrl('');
      setComparisonImageUrl('');
      setSlides([makeSlide(1), makeSlide(2)]);
      setDecisionActions([...DEFAULT_DECISION_ACTIONS]);
      setSelectedMentions(initialDraft.mentions ?? []);
    } else {
      setPostType('brief');
      setChannel('#ops-inbox');
      setPriority('normal');
      setTitle('');
      setBodyMd('');
      setSourceApp('User');
      setLinkUrl('');
      setLinkLabel('');
      setPrimaryImageUrl('');
      setComparisonImageUrl('');
      setSlides([makeSlide(1), makeSlide(2)]);
      setDecisionActions([...DEFAULT_DECISION_ACTIONS]);
      setSelectedMentions([]);
    }
  }, [open, initialDraft]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const uploadImageFile = async (
    file: File,
    slotKey: string,
    onUrl: (url: string) => void,
  ) => {
    if (!file.type.startsWith('image/')) {
      setError('Please select a PNG, JPEG, WEBP, or GIF image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Image must be under 4 MB.');
      return;
    }
    setError(null);
    setUploadingSlot(slotKey);
    try {
      const dataUrl = await fileToDataUrl(file);
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/internal/uploads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ dataUrl, filename: file.name }),
      });
      const json = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !json.url) {
        throw new Error(json.error || 'Image upload failed.');
      }
      onUrl(json.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload image.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const toggleMention = (handle: string) => {
    setSelectedMentions((prev) =>
      prev.includes(handle) ? prev.filter((h) => h !== handle) : [...prev, handle],
    );
  };

  const updateSlide = (id: string, patch: Partial<SlideDraft>) => {
    setSlides((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveSlide = (index: number, delta: -1 | 1) => {
    setSlides((prev) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  };

  const removeSlide = (id: string) => {
    setSlides((prev) => (prev.length > 2 ? prev.filter((s) => s.id !== id) : prev));
  };

  const addSlide = () => {
    if (slides.length >= 10) return;
    setSlides((prev) => [...prev, makeSlide(prev.length + 1)]);
  };

  const addDecisionAction = () => {
    const clean = newActionLabel.trim().slice(0, 48);
    if (!clean || decisionActions.length >= 6) return;
    if (decisionActions.some((a) => a.toLowerCase() === clean.toLowerCase())) return;
    setDecisionActions((prev) => [...prev, clean]);
    setNewActionLabel('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Enter a headline or card title.');
      return;
    }

    if (postType === 'brief' && linkUrl.trim() && !isSafeHttpUrl(linkUrl)) {
      setError('Link URL must be a valid http(s) URL.');
      return;
    }

    const imageUrls: string[] = [];
    if (postType === 'image') {
      if (!primaryImageUrl.trim() || !isSafeHttpUrl(primaryImageUrl)) {
        setError('Provide a valid primary image URL or upload an image.');
        return;
      }
      imageUrls.push(primaryImageUrl.trim());
      if (comparisonImageUrl.trim()) {
        if (!isSafeHttpUrl(comparisonImageUrl)) {
          setError('Comparison image must be a valid http(s) URL or uploaded image.');
          return;
        }
        imageUrls.push(comparisonImageUrl.trim());
      }
    }

    const compiledCards: CarouselCard[] = [];
    if (postType === 'carousel') {
      if (slides.length < 2 || slides.length > 10) {
        setError('Carousels require between 2 and 10 slides.');
        return;
      }
      for (let i = 0; i < slides.length; i++) {
        const s = slides[i];
        if (!s.title.trim()) {
          setError(`Slide ${i + 1} needs a title.`);
          return;
        }
        if (s.image_url.trim() && !isSafeHttpUrl(s.image_url)) {
          setError(`Slide ${i + 1} image URL must be a valid http(s) URL.`);
          return;
        }
        if (s.link_url.trim() && !isSafeHttpUrl(s.link_url)) {
          setError(`Slide ${i + 1} link URL must be a valid http(s) URL.`);
          return;
        }
        compiledCards.push({
          title: s.title.trim(),
          body: s.body.trim(),
          ...(s.image_url.trim() ? { image_url: s.image_url.trim() } : {}),
          ...(s.link_url.trim() ? { link_url: s.link_url.trim() } : {}),
          ...(s.link_label.trim() ? { link_label: s.link_label.trim() } : {}),
        });
      }
    }

    const cleanDecisionActions =
      postType === 'decision'
        ? decisionActions.map((a) => a.trim()).filter(Boolean)
        : [];
    if (postType === 'decision' && cleanDecisionActions.length === 0) {
      setError('Add at least one action button for a decision card.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await onPublish({
        channel,
        post_type: postType,
        priority,
        title: cleanTitle,
        body_md: bodyMd.trim(),
        source_app: sourceApp.trim() || 'User',
        image_urls: imageUrls,
        cards: compiledCards,
        link_url: postType === 'brief' && linkUrl.trim() ? linkUrl.trim() : null,
        link_label: postType === 'brief' && linkLabel.trim() ? linkLabel.trim() : null,
        decision_actions: cleanDecisionActions,
        mentions: selectedMentions,
      });
      onPublished?.(created, initialDraft);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish card.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create Feed Card"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl ${
          isBento
            ? 'rounded-t-[24px] sm:rounded-[22px]'
            : 'rounded-t-[16px] sm:rounded-[14px]'
        }`}
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              {initialDraft ? 'Promote to Feed Card' : 'Compose Feed Card'}
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Post notes, visual assets, carousels, or decisions directly to your agents.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close card composer"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Composer Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Card Format Selector */}
          <div>
            <label className="mb-2 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Card Format
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'brief', label: 'Brief', Icon: BriefTypeIcon },
                  { id: 'carousel', label: 'Carousel', Icon: CarouselTypeIcon },
                  { id: 'image', label: 'Image', Icon: ImageTypeIcon },
                  { id: 'decision', label: 'Decision', Icon: DecisionTypeIcon },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = postType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPostType(id)}
                    className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-[12px] border px-2 py-2 text-[12px] font-semibold transition-colors sm:flex-row sm:gap-1.5 ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Routing Row: Channel + Priority */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="composer-channel"
                className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
              >
                Destination Channel
              </label>
              <select
                id="composer-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="arc-input h-11 w-full px-3 text-[13px] font-medium"
              >
                {channelOptions.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch === FINANCE_PRIVATE_CHANNEL ? `${ch} (Private)` : ch}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Priority
              </span>
              <div className="grid h-11 grid-cols-3 gap-1.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-1">
                {(['urgent', 'normal', 'low'] as PostPriority[]).map((p) => {
                  const active = priority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`rounded-lg text-[12px] font-semibold capitalize transition-colors ${
                        active
                          ? p === 'urgent'
                            ? 'bg-[#EF4444]/20 text-[#FCA5A5]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Target Agent @Mention Chips with Privacy Guardrail */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Route to Agents (@Mention)
              </span>
              {isFinanceChannel && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/35 bg-[#F59E0B]/12 px-2 py-0.5 text-[11px] font-medium text-[#FCD34D]">
                  <Lock className="h-3 w-3" />
                  Privacy Lock: #finance-private restricted to @ClaudeFinance &amp; @LocalT3
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleMentionChips.map((chip) => {
                const selected = selectedMentions.includes(chip.handle);
                return (
                  <button
                    key={chip.handle}
                    type="button"
                    onClick={() => toggleMention(chip.handle)}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <AgentAvatar
                      name={chip.label}
                      platform={chip.platform}
                      lastActiveAt={null}
                      customAvatarUrl={chip.agentId ? customAvatars[chip.agentId] : undefined}
                      size="xs"
                      showStatusDot={false}
                    />
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Title & Source Tag */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="composer-title"
                className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
              >
                Title *
              </label>
              <input
                id="composer-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={240}
                placeholder={
                  postType === 'decision'
                    ? 'e.g. Approve Q3 vendor contract renewal?'
                    : postType === 'carousel'
                      ? 'e.g. Product launch creative options'
                      : postType === 'image'
                        ? 'e.g. Homepage hero layout direction'
                        : 'Headline or directive for your agents'
                }
                className="arc-input h-11 w-full px-3 text-[13.5px]"
              />
            </div>

            <div>
              <label
                htmlFor="composer-source"
                className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
              >
                Source Tag
              </label>
              <input
                id="composer-source"
                type="text"
                value={sourceApp}
                onChange={(e) => setSourceApp(e.target.value)}
                maxLength={80}
                placeholder="User"
                className="arc-input h-11 w-full px-3 text-[13px]"
              />
            </div>
          </div>

          {/* Body / Caption / Recommendation Summary */}
          <div>
            <label
              htmlFor="composer-body"
              className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
            >
              {postType === 'decision'
                ? 'Recommendation & Impact Summary (Markdown)'
                : postType === 'image'
                  ? 'Caption / Notes (Markdown)'
                  : 'Body (Markdown supported)'}
            </label>
            <textarea
              id="composer-body"
              rows={postType === 'carousel' ? 2 : 4}
              value={bodyMd}
              onChange={(e) => setBodyMd(e.target.value)}
              maxLength={12000}
              placeholder={
                postType === 'decision'
                  ? 'Outline the trade-offs, recommendation, and impact so the decision record is crystal clear…'
                  : 'Write Markdown notes, bullet points, or agent instructions…'
              }
              className="arc-input w-full px-3 py-2.5 text-[13.5px] leading-relaxed"
            />
          </div>

          {/* BRIEF-specific Link Pill */}
          {postType === 'brief' && (
            <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Optional Link Pill</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com/reference"
                  className="arc-input h-10 w-full px-3 text-[12.5px]"
                />
                <input
                  type="text"
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                  maxLength={120}
                  placeholder="Optional link label"
                  className="arc-input h-10 w-full px-3 text-[12.5px]"
                />
              </div>
            </div>
          )}

          {/* IMAGE-specific Upload & Comparison Slot */}
          {postType === 'image' && (
            <div className="space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                <ImageIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Image Assets (Primary + Optional Side-by-Side Comparison)</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Primary Image */}
                <div className="space-y-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                      Primary Image *
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-surface-hover)]">
                      <Upload className="h-3 w-3" />
                      <span>{uploadingSlot === 'img_primary' ? 'Uploading…' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void uploadImageFile(file, 'img_primary', setPrimaryImageUrl);
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={primaryImageUrl}
                    onChange={(e) => setPrimaryImageUrl(e.target.value)}
                    placeholder="Paste image URL or upload"
                    className="arc-input h-9 w-full px-2.5 text-[12px]"
                  />
                  {primaryImageUrl && isSafeHttpUrl(primaryImageUrl) && (
                    <img
                      src={primaryImageUrl}
                      alt="Primary preview"
                      className="h-28 w-full rounded-lg border border-[var(--border-subtle)] object-cover"
                    />
                  )}
                </div>

                {/* Comparison Image */}
                <div className="space-y-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                      Comparison Slot (Optional)
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-surface-hover)]">
                      <Upload className="h-3 w-3" />
                      <span>{uploadingSlot === 'img_compare' ? 'Uploading…' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void uploadImageFile(file, 'img_compare', setComparisonImageUrl);
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={comparisonImageUrl}
                    onChange={(e) => setComparisonImageUrl(e.target.value)}
                    placeholder="Optional side-by-side image URL"
                    className="arc-input h-9 w-full px-2.5 text-[12px]"
                  />
                  {comparisonImageUrl && isSafeHttpUrl(comparisonImageUrl) && (
                    <img
                      src={comparisonImageUrl}
                      alt="Comparison preview"
                      className="h-28 w-full rounded-lg border border-[var(--border-subtle)] object-cover"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* CAROUSEL Multi-Slide Builder (2–10 slides) */}
          {postType === 'carousel' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Carousel Slides ({slides.length} / 10)
                </span>
                <button
                  type="button"
                  onClick={addSlide}
                  disabled={slides.length >= 10}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent)] disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Slide</span>
                </button>
              </div>

              <div className="space-y-3">
                {slides.map((slide, idx) => (
                  <div
                    key={slide.id}
                    className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Slide {idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Move slide ${idx + 1} up`}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSlide(idx, 1)}
                          disabled={idx === slides.length - 1}
                          aria-label={`Move slide ${idx + 1} down`}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSlide(slide.id)}
                          disabled={slides.length <= 2}
                          aria-label={`Remove slide ${idx + 1}`}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[#F87171] disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => updateSlide(slide.id, { title: e.target.value })}
                      maxLength={200}
                      placeholder={`Slide ${idx + 1} title *`}
                      className="arc-input h-9 w-full px-3 text-[13px]"
                    />
                    <textarea
                      rows={2}
                      value={slide.body}
                      onChange={(e) => updateSlide(slide.id, { body: e.target.value })}
                      maxLength={2000}
                      placeholder="Slide details (Markdown)"
                      className="arc-input w-full px-3 py-2 text-[12.5px]"
                    />

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={slide.image_url}
                          onChange={(e) => updateSlide(slide.id, { image_url: e.target.value })}
                          placeholder="Optional slide image URL"
                          className="arc-input h-9 flex-1 px-2.5 text-[12px]"
                        />
                        <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--accent)]">
                          <Upload className="h-3 w-3" />
                          <span>{uploadingSlot === slide.id ? '…' : 'Img'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                void uploadImageFile(file, slide.id, (url) =>
                                  updateSlide(slide.id, { image_url: url }),
                                );
                              }
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="url"
                          value={slide.link_url}
                          onChange={(e) => updateSlide(slide.id, { link_url: e.target.value })}
                          placeholder="Link URL"
                          className="arc-input h-9 w-full px-2.5 text-[12px]"
                        />
                        <input
                          type="text"
                          value={slide.link_label}
                          onChange={(e) => updateSlide(slide.id, { link_label: e.target.value })}
                          placeholder="Link label"
                          className="arc-input h-9 w-full px-2.5 text-[12px]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* DECISION-specific Configurable Action Buttons */}
          {postType === 'decision' && (
            <div className="space-y-2.5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-inset)]/60 p-3.5">
              <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
                Decision Action Buttons ({decisionActions.length} / 6)
              </div>
              <div className="flex flex-wrap gap-2">
                {decisionActions.map((action, idx) => (
                  <div
                    key={`${action}_${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)]"
                  >
                    <span>{action}</span>
                    {decisionActions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionActions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${action}`}
                        className="text-[var(--text-muted)] hover:text-[#F87171]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {decisionActions.length < 6 && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newActionLabel}
                    onChange={(e) => setNewActionLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addDecisionAction();
                      }
                    }}
                    maxLength={48}
                    placeholder="Add custom action (e.g. Request Revision)"
                    className="arc-input h-9 flex-1 px-3 text-[12.5px]"
                  />
                  <button
                    type="button"
                    onClick={addDecisionAction}
                    className="arc-btn-secondary h-9 px-3 text-[12px] font-semibold"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-[12px] border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-[12.5px] text-[#FCA5A5]">
              {error}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5">
          <div className="text-[11.5px] text-[var(--text-muted)]">
            Publishing to <span className="font-semibold text-[var(--text-primary)]">{channel}</span>
            {selectedMentions.length > 0 && (
              <span> · {selectedMentions.length} agent{selectedMentions.length === 1 ? '' : 's'} notified</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="arc-btn-secondary min-h-[42px] px-4 text-[13px] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || Boolean(uploadingSlot)}
              className="arc-btn-primary inline-flex min-h-[42px] items-center gap-1.5 px-4 text-[13px] font-semibold disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submitting ? 'Publishing…' : 'Publish Card'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
};
