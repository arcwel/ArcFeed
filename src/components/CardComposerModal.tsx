import type { User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Lock,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { useModalFocus } from '../lib/useModalFocus';
import { AgentAvatar } from './AgentAvatar';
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

/**
 * Used only when no agents are connected yet. Once agents exist, the chips come from the
 * connected agents themselves (one chip per agent), so names never appear twice.
 */
const FALLBACK_MENTION_CHIPS: MentionChipOption[] = [
  { handle: 'claude', label: '@Claude', platform: 'claude', financeAllowed: false },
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

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  tone?: 'danger';
}

/** Segmented radio chips: role=radiogroup with roving focus and arrow-key selection. */
function Segmented<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
}: {
  labelledBy: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (next: T) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (index - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div className="cmp-seg" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((opt, i) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            data-tone={opt.tone}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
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
  const headingRef = useRef<HTMLHeadingElement>(null);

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

  // One chip per connected agent (the server matches the slug of the agent's name).
  // With no agents connected yet, fall back to the short default roster.
  const allMentionChips = useMemo<MentionChipOption[]>(() => {
    const list: MentionChipOption[] = [];
    const seen = new Set<string>();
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
    return list.length > 0 ? list : FALLBACK_MENTION_CHIPS;
  }, [agents]);

  const isFinanceChannel = channel === FINANCE_PRIVATE_CHANNEL;

  const visibleMentionChips = useMemo(
    () => (isFinanceChannel ? allMentionChips.filter((c) => c.financeAllowed) : allMentionChips),
    [allMentionChips, isFinanceChannel],
  );

  const financeChipNames = useMemo(() => {
    const names = allMentionChips.filter((c) => c.financeAllowed).map((c) => c.label);
    if (names.length === 0) return '';
    if (names.length === 1) return names[0];
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }, [allMentionChips]);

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

  // Focus in on open, Tab trapped inside, Escape closes (not while publishing), page behind
  // made inert, focus back to the opener on close.
  const overlayRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  useModalFocus(open, overlayRef, {
    onClose: () => {
      if (!submittingRef.current) onClose();
    },
    initialFocus: headingRef,
  });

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

  const titlePlaceholder =
    postType === 'decision'
      ? 'Approve the Q3 vendor contract renewal?'
      : postType === 'carousel'
        ? 'Product launch creative options'
        : postType === 'image'
          ? 'Homepage hero layout direction'
          : 'What happened';

  const bodyLabel =
    postType === 'decision'
      ? 'Recommendation and impact'
      : postType === 'image'
        ? 'Caption'
        : 'Details';

  const renderUploadInput = (slotKey: string, onUrl: (url: string) => void) => (
    <input
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      className="sr-only"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) {
          void uploadImageFile(file, slotKey, onUrl);
        }
        e.target.value = '';
      }}
    />
  );

  return createPortal(
    <div
      ref={overlayRef}
      className="cmp-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="composer-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="cmp-sheet">
        {/* Sticky header */}
        <div className="cmp-head">
          <div className="cmp-grab" aria-hidden="true" />
          <div className="cmp-head-row">
            <h2 id="composer-heading" ref={headingRef} tabIndex={-1}>
              {initialDraft ? 'Promote to card' : 'New card'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close card composer"
              className="cmp-ib"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="cmp-body">
          <div className="cmp-field">
            <span id="composer-format" className="cmp-label">
              Format
            </span>
            <Segmented<PostType>
              labelledBy="composer-format"
              value={postType}
              onChange={setPostType}
              options={[
                { value: 'brief', label: 'Brief' },
                { value: 'carousel', label: 'Carousel' },
                { value: 'image', label: 'Image' },
                { value: 'decision', label: 'Decision' },
              ]}
            />
          </div>

          {/* Brief: optional link pill */}
          {postType === 'brief' && (
            <div className="cmp-pair">
              <div className="cmp-field">
                <label htmlFor="composer-link-url" className="cmp-label">
                  Link <small>optional</small>
                </label>
                <input
                  id="composer-link-url"
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://… shows as a domain pill"
                  className="arc-input cmp-input"
                />
              </div>
              <div className="cmp-field">
                <label htmlFor="composer-link-label" className="cmp-label">
                  Link label <small>optional</small>
                </label>
                <input
                  id="composer-link-label"
                  type="text"
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                  maxLength={120}
                  placeholder="Read the spec"
                  className="arc-input cmp-input"
                />
              </div>
            </div>
          )}

          {/* Carousel: 2 to 10 slides */}
          {postType === 'carousel' && (
            <div className="cmp-field">
              <span className="cmp-label">
                Slides <small>2 to 10 · {slides.length} added</small>
              </span>
              <ol className="cmp-slides">
                {slides.map((slide, idx) => (
                  <li key={slide.id} className="cmp-slide">
                    <div className="cmp-slide-head">
                      <span className="cmp-slide-num">{idx + 1}</span>
                      <span className="cmp-slide-name">Slide {idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => moveSlide(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move slide ${idx + 1} up`}
                        className="cmp-ib"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSlide(idx, 1)}
                        disabled={idx === slides.length - 1}
                        aria-label={`Move slide ${idx + 1} down`}
                        className="cmp-ib"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSlide(slide.id)}
                        disabled={slides.length <= 2}
                        aria-label={`Remove slide ${idx + 1}`}
                        className="cmp-ib cmp-ib-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => updateSlide(slide.id, { title: e.target.value })}
                      maxLength={200}
                      placeholder={`Title for slide ${idx + 1}`}
                      aria-label={`Slide ${idx + 1} title (required)`}
                      className="arc-input cmp-input"
                    />
                    <textarea
                      rows={2}
                      value={slide.body}
                      onChange={(e) => updateSlide(slide.id, { body: e.target.value })}
                      maxLength={2000}
                      placeholder="Slide details, Markdown works here"
                      aria-label={`Slide ${idx + 1} details`}
                      className="arc-input cmp-input cmp-textarea-sm"
                    />
                    <div className="cmp-row">
                      <input
                        type="text"
                        value={slide.image_url}
                        onChange={(e) => updateSlide(slide.id, { image_url: e.target.value })}
                        placeholder="https://… image URL"
                        aria-label={`Slide ${idx + 1} image URL`}
                        className="arc-input cmp-input"
                      />
                      <label className="cmp-btn">
                        <ImageIcon className="h-4 w-4" />
                        <span>{uploadingSlot === slide.id ? 'Uploading…' : 'Image'}</span>
                        {renderUploadInput(slide.id, (url) =>
                          updateSlide(slide.id, { image_url: url }),
                        )}
                      </label>
                    </div>
                    <div className="cmp-pair cmp-pair-tight">
                      <input
                        type="url"
                        value={slide.link_url}
                        onChange={(e) => updateSlide(slide.id, { link_url: e.target.value })}
                        placeholder="https://… link"
                        aria-label={`Slide ${idx + 1} link URL`}
                        className="arc-input cmp-input"
                      />
                      <input
                        type="text"
                        value={slide.link_label}
                        onChange={(e) => updateSlide(slide.id, { link_label: e.target.value })}
                        placeholder="Link label"
                        aria-label={`Slide ${idx + 1} link label`}
                        className="arc-input cmp-input"
                      />
                    </div>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                onClick={addSlide}
                disabled={slides.length >= 10}
                className="cmp-btn cmp-btn-start"
              >
                <Plus className="h-4 w-4" />
                <span>Add slide</span>
              </button>
            </div>
          )}

          {/* Image: primary plus optional comparison */}
          {postType === 'image' && (
            <div className="cmp-drops">
              <div className="cmp-field">
                <span className="cmp-label">Image</span>
                <label className="cmp-drop">
                  <Upload className="h-5 w-5" />
                  <span>{uploadingSlot === 'img_primary' ? 'Uploading…' : 'Upload an image'}</span>
                  {renderUploadInput('img_primary', setPrimaryImageUrl)}
                </label>
                <input
                  type="text"
                  value={primaryImageUrl}
                  onChange={(e) => setPrimaryImageUrl(e.target.value)}
                  placeholder="or paste https://… image URL"
                  aria-label="Primary image URL"
                  className="arc-input cmp-input"
                />
                {primaryImageUrl && isSafeHttpUrl(primaryImageUrl) && (
                  <img src={primaryImageUrl} alt="Primary preview" className="cmp-preview" />
                )}
              </div>

              <div className="cmp-field">
                <span className="cmp-label">
                  Comparison <small>optional</small>
                </span>
                <label className="cmp-drop">
                  <Upload className="h-5 w-5" />
                  <span>
                    {uploadingSlot === 'img_compare' ? 'Uploading…' : 'Second image to compare'}
                  </span>
                  {renderUploadInput('img_compare', setComparisonImageUrl)}
                </label>
                <input
                  type="text"
                  value={comparisonImageUrl}
                  onChange={(e) => setComparisonImageUrl(e.target.value)}
                  placeholder="or paste https://… image URL"
                  aria-label="Comparison image URL"
                  className="arc-input cmp-input"
                />
                {comparisonImageUrl && isSafeHttpUrl(comparisonImageUrl) && (
                  <img src={comparisonImageUrl} alt="Comparison preview" className="cmp-preview" />
                )}
              </div>
            </div>
          )}

          {/* Decision: configurable action buttons */}
          {postType === 'decision' && (
            <div className="cmp-field">
              <span className="cmp-label">
                Actions <small>{decisionActions.length} of 6</small>
              </span>
              <ul className="cmp-chips">
                {decisionActions.map((action, idx) => (
                  <li key={`${action}_${idx}`} className="cmp-chip cmp-chip-static">
                    <span>{action}</span>
                    {decisionActions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionActions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${action}`}
                        className="cmp-chip-x"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {decisionActions.length < 6 && (
                <div className="cmp-row">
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
                    placeholder="Add an action, like Ship Friday"
                    aria-label="Add an action"
                    className="arc-input cmp-input"
                  />
                  <button type="button" onClick={addDecisionAction} className="cmp-btn">
                    Add
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="cmp-field">
            <label htmlFor="composer-channel" className="cmp-label">
              Channel
            </label>
            <select
              id="composer-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="arc-input cmp-input"
            >
              {channelOptions.map((ch) => (
                <option key={ch} value={ch}>
                  {ch === FINANCE_PRIVATE_CHANNEL ? `${ch} (private)` : ch}
                </option>
              ))}
            </select>
          </div>

          <div className="cmp-field">
            <span id="composer-priority" className="cmp-label">
              Priority
            </span>
            <Segmented<PostPriority>
              labelledBy="composer-priority"
              value={priority}
              onChange={setPriority}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'normal', label: 'Normal' },
                { value: 'urgent', label: 'Urgent', tone: 'danger' },
              ]}
            />
          </div>

          <div className="cmp-field">
            <span id="composer-mentions" className="cmp-label">
              Mention
            </span>
            <div className="cmp-chips" role="group" aria-labelledby="composer-mentions">
              {visibleMentionChips.map((chip) => {
                const selected = selectedMentions.includes(chip.handle);
                return (
                  <button
                    key={chip.handle}
                    type="button"
                    onClick={() => toggleMention(chip.handle)}
                    aria-pressed={selected}
                    className="cmp-chip"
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
            {isFinanceChannel && (
              <p className="cmp-locknote">
                <Lock className="h-4 w-4" />
                <span>
                  #finance-private: only finance agents
                  {financeChipNames ? `, like ${financeChipNames},` : ''} can be mentioned
                </span>
              </p>
            )}
          </div>

          <div className="cmp-pair cmp-pair-title">
            <div className="cmp-field">
              <label htmlFor="composer-title" className="cmp-label">
                Title
              </label>
              <input
                id="composer-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={240}
                placeholder={titlePlaceholder}
                aria-required="true"
                className="arc-input cmp-input"
              />
            </div>
            <div className="cmp-field">
              <label htmlFor="composer-source" className="cmp-label">
                Source
              </label>
              <input
                id="composer-source"
                type="text"
                value={sourceApp}
                onChange={(e) => setSourceApp(e.target.value)}
                maxLength={80}
                placeholder="User"
                className="arc-input cmp-input"
              />
            </div>
          </div>

          <div className="cmp-field">
            <label htmlFor="composer-body" className="cmp-label">
              {bodyLabel} <small>Markdown works here</small>
            </label>
            <textarea
              id="composer-body"
              rows={postType === 'carousel' ? 2 : 4}
              value={bodyMd}
              onChange={(e) => setBodyMd(e.target.value)}
              maxLength={12000}
              placeholder={
                postType === 'decision'
                  ? 'The trade-offs, what you recommend, and what it changes'
                  : 'Notes, bullet points, or instructions for your agents'
              }
              className="arc-input cmp-input cmp-textarea"
            />
          </div>

          {error && (
            <p className="cmp-error" role="alert">
              {error}
            </p>
          )}
        </div>

        {/* Sticky footer */}
        <div className="cmp-foot">
          <p className="cmp-foot-note">
            Publishing to <b>{channel}</b>
            {selectedMentions.length > 0 && (
              <span>
                {' '}
                · {selectedMentions.length} agent{selectedMentions.length === 1 ? '' : 's'} notified
              </span>
            )}
          </p>
          <div className="cmp-foot-acts">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="cmp-btn cmp-btn-ghost cmp-cancel"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || Boolean(uploadingSlot)}
              className="arc-btn-primary cmp-btn cmp-btn-go"
            >
              {submitting ? 'Publishing…' : 'Publish card'}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
};
