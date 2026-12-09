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
          className="my-2 overflow-x-auto rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] p-3 font-mono text-xs text-[#E5E5E5]"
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
          ? 'mt-2 mb-1 text-base font-semibold text-[#F5F5F5]'
          : 'mt-2 mb-1 text-sm font-semibold text-[#F5F5F5]';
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
        <ul key={`ul-${i}`} className="my-1.5 space-y-1 pl-4 list-disc marker:text-[#356CF6]">
          {items.map((item, idx) => (
            <li key={idx} className="text-sm leading-relaxed text-[#D4D4D4]">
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
        <ol key={`ol-${i}`} className="my-1.5 space-y-1 pl-5 list-decimal marker:text-[#A3A3A3]">
          {items.map((item, idx) => (
            <li key={idx} className="text-sm leading-relaxed text-[#D4D4D4]">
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
      <p key={`p-${i}`} className="my-1.5 text-sm leading-relaxed text-[#D4D4D4] break-words">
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
      // Markdown link [label](url) -> compact domain pill with label
      const label = match[2];
      const url = trimTrailingPunctuation(match[3]);
      if (isSafeHttpUrl(url)) {
        nodes.push(<DomainLinkPill key={key} url={url} label={label} />);
      } else {
        nodes.push(label);
      }
    } else if (match[4]) {
      // Raw URL -> compact clickable domain pill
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
      // Inline code
      nodes.push(
        <code
          key={key}
          className="rounded bg-[#1F1F1F] px-1.5 py-0.5 font-mono text-[12px] text-[#F5F5F5]"
        >
          {match[6]}
        </code>,
      );
    } else if (match[7] && match[8]) {
      // Bold
      nodes.push(
        <strong key={key} className="font-semibold text-[#F5F5F5]">
          {match[8]}
        </strong>,
      );
    } else if (match[9] && match[10]) {
      // Italic
      nodes.push(
        <em key={key} className="italic text-[#E5E5E5]">
          {match[10]}
        </em>,
      );
    } else if (match[11]) {
      // @mention (preserve leading whitespace)
      const full = match[11];
      const leadingSpace = full.startsWith(' ') ? ' ' : '';
      const handle = full.trim();
      if (leadingSpace) nodes.push(leadingSpace);
      nodes.push(
        <span key={key} className="font-mono text-[13px] font-medium text-[#356CF6]">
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
      className="mx-0.5 inline-flex max-w-[240px] items-center gap-1 rounded-full border border-[#356CF6]/70 bg-[#0A0A0A] px-2.5 py-0.5 align-middle font-mono text-[11px] font-medium text-[#F5F5F5] hover:bg-[#356CF6] hover:text-white transition-colors whitespace-nowrap"
    >
      <span className="truncate">{display}</span>
      <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
};
