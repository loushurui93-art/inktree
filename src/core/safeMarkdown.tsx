import { sanitizeSafeUrl } from './urlSafety';
import { openExternalUrl } from '../tauri/bridge';

export type MarkdownToken =
  | { type: 'text' | 'bold' | 'italic' | 'code'; value: string }
  | { type: 'link'; label: string; url: string };

const INLINE_PATTERN =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\((?:[^()\s]|\([^()\s]*\))+\))|(\*[^*\n]+\*)/g;

/**
 * Zero-dependency inline Markdown tokenizer.
 * Never produces raw HTML — callers render React elements directly.
 */
export function parseMarkdownInline(text: string): MarkdownToken[] {
  if (!text) return [];
  const tokens: MarkdownToken[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, start) });
    }

    const full = match[0];
    if (match[1]) {
      tokens.push({ type: 'code', value: full.slice(1, -1) });
    } else if (match[2]) {
      tokens.push({ type: 'bold', value: full.slice(2, -2) });
    } else if (match[3]) {
      const m = full.match(/^\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)$/);
      if (m) {
        const safeUrl = sanitizeSafeUrl(m[2]);
        if (safeUrl) {
          tokens.push({ type: 'link', label: m[1], url: safeUrl });
        } else {
          tokens.push({ type: 'text', value: `[${m[1]}]` });
        }
      } else {
        tokens.push({ type: 'text', value: full });
      }
    } else if (match[4]) {
      tokens.push({ type: 'italic', value: full.slice(1, -1) });
    }

    lastIndex = start + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

function renderTokens(tokens: MarkdownToken[], keyPrefix: string) {
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.type === 'code') {
      return (
        <code
          key={key}
          className="px-1 py-0.5 rounded bg-[var(--bg-subtle)] font-mono text-[0.92em] text-[var(--text-primary)]"
        >
          {tok.value}
        </code>
      );
    }
    if (tok.type === 'bold') {
      return (
        <strong key={key} className="font-semibold text-[var(--text-primary)]">
          {tok.value}
        </strong>
      );
    }
    if (tok.type === 'italic') {
      return (
        <em key={key} className="italic">
          {tok.value}
        </em>
      );
    }
    if (tok.type === 'link') {
      return (
        <a
          key={key}
          href={tok.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void openExternalUrl(tok.url);
          }}
          className="text-[var(--accent)] underline decoration-[var(--accent)]/45 hover:decoration-[var(--accent)] break-all"
        >
          {tok.label}
        </a>
      );
    }
    return <span key={key}>{tok.value}</span>;
  });
}

export function SafeMarkdownNote({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');

  return (
    <div className={`space-y-0.5 break-words ${className}`}>
      {lines.map((line, idx) => {
        const listMatch = line.match(/^(\s*)[-*]\s+(.*)$/);
        if (listMatch) {
          const indent = Math.min(24, Math.floor(listMatch[1].length / 2) * 12);
          return (
            <div
              key={idx}
              className="flex items-start gap-1.5"
              style={indent > 0 ? { paddingLeft: indent } : undefined}
            >
              <span aria-hidden="true" className="mt-[0.55em] w-1 h-1 rounded-full bg-[var(--text-muted)] shrink-0" />
              <span className="min-w-0 flex-1">{renderTokens(parseMarkdownInline(listMatch[2]), `l${idx}`)}</span>
            </div>
          );
        }
        if (!line.trim()) {
          return <div key={idx} className="h-1.5" aria-hidden="true" />;
        }
        return <div key={idx}>{renderTokens(parseMarkdownInline(line), `p${idx}`)}</div>;
      })}
    </div>
  );
}
