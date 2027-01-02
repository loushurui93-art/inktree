import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function DocSearchBar() {
  const open = useAppStore((s) => s.docSearchOpen);
  const query = useAppStore((s) => s.docSearchQuery);
  const matchIds = useAppStore((s) => s.docSearchMatchIds);
  const matchIndex = useAppStore((s) => s.docSearchIndex);

  const setDocSearchQuery = useAppStore((s) => s.setDocSearchQuery);
  const stepDocSearch = useAppStore((s) => s.stepDocSearch);
  const closeDocSearch = useAppStore((s) => s.closeDocSearch);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [open]);

  if (!open) return null;

  const hasQuery = Boolean(query.trim());
  const countText = !hasQuery
    ? ''
    : matchIds.length === 0
      ? '无匹配'
      : `${matchIndex + 1} / ${matchIds.length}`;

  return (
    <div
      className="absolute top-3 right-3 sm:right-4 z-30 flex items-center gap-1 h-10 pl-3 pr-1.5 w-[min(320px,calc(100vw-24px))] rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur border border-[var(--border-strong)] shadow-[var(--shadow-float)]"
      role="search"
      aria-label="文档内搜索"
    >
      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => setDocSearchQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            closeDocSearch();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            stepDocSearch(e.shiftKey ? -1 : 1);
          }
        }}
        placeholder="搜索当前导图节点..."
        className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
      />
      {countText && (
        <span
          className={`px-1 text-[11.5px] tabular-nums whitespace-nowrap shrink-0 ${
            matchIds.length === 0 ? 'text-[var(--semantic-danger)]' : 'text-[var(--text-muted)]'
          }`}
        >
          {countText}
        </span>
      )}
      <button
        type="button"
        disabled={matchIds.length === 0}
        onClick={() => stepDocSearch(-1)}
        className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer shrink-0"
        title="上一个 (Shift+Enter)"
        aria-label="上一个匹配"
      >
        <ChevronUp className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        disabled={matchIds.length === 0}
        onClick={() => stepDocSearch(1)}
        className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer shrink-0"
        title="下一个 (Enter)"
        aria-label="下一个匹配"
      >
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={closeDocSearch}
        className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
        title="关闭 (Esc)"
        aria-label="关闭搜索"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
