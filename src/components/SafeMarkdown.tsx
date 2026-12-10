import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { extractDomainLabel, isSafeHttpUrl } from '../../shared/types';

interface SafeMarkdownProps {
  content: string;
  className?: string;
}

/**
 * Renders Markdown safely via React elements (zero innerHTML / dangerouslySetInnerHTML).
 * Converts raw URLs and Markdown links into compact clickable domain pills so long URLs
 * never overflow cards, and highlights @mentions.
 */
export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({ content, className = '' }) => {
  if (!content) return null;

  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push(
        <pre
          key={`code-${i}`}
          className="my-2 overflow-x-auto rounded-[var(--control-radius)] border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3 font-mono text-[13px] text-[var(--text-primary)]"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClass =
        level === 1
          ? 'mt-2 mb-1 text-base font-semibold text-[var(--text-primary)]'
          : 'mt-2 mb-1 text-sm font-semibold text-[var(--text-primary)]';
      blocks.push(
        <div key={`h-${i}`} className={headingClass}>
          {renderInline(text, `h-${i}`)}
        </div>,
      );
      i++;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${i}`}
          className="my-1.5 list-disc space-y-1 pl-4 marker:text-[var(--accent-text)]"
        >
          {items.map((item, idx) => (
            <li key={idx} className="text-[14px] leading-relaxed text-[var(--text-primary)]">
              {renderInline(item, `li-${i}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${i}`}
          className="my-1.5 list-decimal space-y-1 pl-5 marker:text-[var(--text-secondary)]"
        >
          {items.map((item, idx) => (
            <li key={idx} className="text-[14px] leading-relaxed text-[var(--text-primary)]">
              {renderInline(item, `oli-${i}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Regular paragraph (combine consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p
        key={`p-${i}`}
        className="my-1.5 text-[14px] leading-[1.6] text-[var(--text-primary)] break-words first:mt-0 last:mb-0"
      >
        {renderInline(paraLines.join(' '), `p-${i}`)}
      </p>,
    );
  }

  return <div className={className}>{blocks}</div>;
};

// Tokenize inline markdown: [label](url), raw https:// URLs, `code`, **bold**, *italic*, @mention
const INLINE_TOKEN_RE =
  /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<>"'`)\]]+)|(`([^`]+)`)|(\*\*([^*]+)\*\*)|(\*([^*]+)\*)|((?:^|\s)@[a-zA-Z0-9_-]{1,40}\b)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${tokenIdx++}`;

    if (match[1] && match[2] && match[3]) {
      const label = match[2];
      const url = trimTrailingPunctuation(match[3]);
      if (isSafeHttpUrl(url)) {
        nodes.push(<DomainLinkPill key={key} url={url} label={label} />);
      } else {
        nodes.push(label);
      }
    } else if (match[4]) {
      const raw = match[4];
      const cleaned = trimTrailingPunctuation(raw);
      const trailing = raw.slice(cleaned.length);
      if (isSafeHttpUrl(cleaned)) {
        nodes.push(<DomainLinkPill key={key} url={cleaned} />);
        if (trailing) nodes.push(trailing);
      } else {
        nodes.push(raw);
      }
    } else if (match[5] && match[6]) {
      nodes.push(
        <code
          key={key}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 font-mono text-[13px] text-[var(--text-primary)]"
        >
          {match[6]}
        </code>,
      );
    } else if (match[7] && match[8]) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text-primary)]">
          {match[8]}
        </strong>,
      );
    } else if (match[9] && match[10]) {
      nodes.push(
        <em key={key} className="italic text-[var(--text-ink)]">
          {match[10]}
        </em>,
      );
    } else if (match[11]) {
      const full = match[11];
      const leadingSpace = full.startsWith(' ') ? ' ' : '';
      const handle = full.trim();
      if (leadingSpace) nodes.push(leadingSpace);
      nodes.push(
        <span
          key={key}
          className="font-semibold text-[var(--accent-text)]"
        >
          {handle}
        </span>,
      );
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function trimTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:!?]+$/, '');
}

export const DomainLinkPill: React.FC<{ url: string; label?: string | null }> = ({
  url,
  label,
}) => {
  if (!isSafeHttpUrl(url)) return null;
  const domain = extractDomainLabel(url);
  const display = label && label.trim().length > 0 ? `${label.trim()} · ${domain}` : domain;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      className="mx-0.5 inline-flex max-w-[230px] items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 align-middle font-mono text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors whitespace-nowrap"
    >
      <span className="truncate">{display}</span>
      <ArrowUpRight className="h-3 w-3 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
    </a>
  );
};
