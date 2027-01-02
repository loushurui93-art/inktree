import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MoreHorizontal,
  Plus,
  Square,
  CheckSquare,
  Trash2,
} from 'lucide-react';
import type { MindNode } from '../types/document';
import { countDescendants } from '../core/treeOps';
import { sanitizeSafeUrl } from '../core/urlSafety';
import { SafeMarkdownNote } from '../core/safeMarkdown';
import { openExternalUrl } from '../tauri/bridge';
import { useAppStore } from '../store/useAppStore';
import { ProgressRing } from './ProgressRing';
import { ImageThumb } from './ImageThumb';

interface OutlineRowProps {
  node: MindNode;
  depth: number;
  hasChildren: boolean;
  isRootRow: boolean;
  isSelected: boolean;
  shouldFocusEdit: boolean;
  onNavigateVertical: (nodeId: string, dir: -1 | 1) => void;
  onDragStartNode: (nodeId: string) => void;
  onDropOnNode: (targetId: string) => void;
}

const PRIORITY_STYLE: Record<1 | 2 | 3, string> = {
  1: 'text-[var(--semantic-danger)] bg-[var(--semantic-danger-bg)]',
  2: 'text-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)]',
  3: 'text-[var(--text-secondary)] bg-[var(--bg-subtle)]',
};

export function OutlineRow({
  node,
  depth,
  hasChildren,
  isRootRow,
  isSelected,
  shouldFocusEdit,
  onNavigateVertical,
  onDragStartNode,
  onDropOnNode,
}: OutlineRowProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  const [dragOver, setDragOver] = useState(false);

  const setSelectedNodeId = useAppStore((s) => s.setSelectedNodeId);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const setFocusedNodeId = useAppStore((s) => s.setFocusedNodeId);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setLightboxAsset = useAppStore((s) => s.setLightboxAsset);
  const updateNodeText = useAppStore((s) => s.updateNodeText);
  const patchNode = useAppStore((s) => s.patchNode);
  const addSiblingAfter = useAppStore((s) => s.addSiblingAfter);
  const addChildNode = useAppStore((s) => s.addChildNode);
  const removeNode = useAppStore((s) => s.removeNode);
  const indent = useAppStore((s) => s.indent);
  const outdent = useAppStore((s) => s.outdent);
  const moveUp = useAppStore((s) => s.moveUp);
  const moveDown = useAppStore((s) => s.moveDown);
  const toggleNodeCollapse = useAppStore((s) => s.toggleNodeCollapse);
  const attachImageToNode = useAppStore((s) => s.attachImageToNode);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  // Auto-resize textarea cleanly on text changes AND container width changes (mobile/rotate/sidebar toggle)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;

    const resize = () => {
      el.style.height = 'auto';
      el.style.height = `${Math.max(isRootRow ? 40 : 26, el.scrollHeight)}px`;
    };

    resize();
    let rafId = window.requestAnimationFrame(resize);

    if (typeof ResizeObserver !== 'undefined') {
      let lastWidth = el.clientWidth;
      const ro = new ResizeObserver(() => {
        if (el.clientWidth === lastWidth) return;
        lastWidth = el.clientWidth;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(resize);
      });
      ro.observe(el);
      return () => {
        window.cancelAnimationFrame(rafId);
        ro.disconnect();
      };
    }

    return () => window.cancelAnimationFrame(rafId);
  }, [node.text, isRootRow, depth]);

  useEffect(() => {
    if (shouldFocusEdit && inputRef.current) {
      inputRef.current.focus();
      const len = inputRef.current.value.length;
      inputRef.current.setSelectionRange(len, len);
      setEditingNodeId(null);
    }
  }, [shouldFocusEdit, setEditingNodeId]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Strict Chinese IME composition guard
    if (e.nativeEvent.isComposing || composingRef.current) return;

    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }

    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      moveUp(node.id);
      return;
    }
    if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      moveDown(node.id);
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (isRootRow) {
        addChildNode(node.id, '');
      } else {
        addSiblingAfter(node.id, '');
      }
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        outdent(node.id);
      } else {
        indent(node.id);
      }
      return;
    }

    if (e.key === 'ArrowUp' && !e.shiftKey) {
      const el = e.currentTarget;
      if (el.selectionStart === 0 && el.selectionEnd === 0) {
        e.preventDefault();
        onNavigateVertical(node.id, -1);
      }
      return;
    }

    if (e.key === 'ArrowDown' && !e.shiftKey) {
      const el = e.currentTarget;
      if (el.selectionStart === el.value.length && el.selectionEnd === el.value.length) {
        e.preventDefault();
        onNavigateVertical(node.id, 1);
      }
      return;
    }

    if (e.key === 'Backspace' && node.text === '' && !isRootRow) {
      e.preventDefault();
      onNavigateVertical(node.id, -1);
      removeNode(node.id);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void attachImageToNode(node.id, file);
          return;
        }
      }
    }
  };

  const hiddenCount = node.collapsed ? countDescendants(node) : 0;
  const safeLinkUrl = sanitizeSafeUrl(node.link?.url);

  return (
    <div
      data-node-id={node.id}
      draggable={!isRootRow}
      onDragStart={(e) => {
        if (isRootRow) return;
        e.dataTransfer.setData('text/inktree-node', node.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStartNode(node.id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onDropOnNode(node.id);
      }}
      className={`group relative flex items-start gap-1 py-1.5 pr-2 rounded-lg ink-transition ${
        dragOver ? 'bg-[var(--accent-tint)] ring-1 ring-[var(--accent)]' : ''
      } ${isSelected && !isRootRow ? 'bg-[var(--bg-subtle)]/55' : ''}`}
      style={{ paddingLeft: `${depth * 24 + 4}px` }}
      onClick={() => setSelectedNodeId(node.id)}
    >
      {/* Subtle vertical guide lines */}
      {depth > 0 &&
        Array.from({ length: depth }).map((_, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="absolute top-0 bottom-0 w-px bg-[var(--border-hairline)] pointer-events-none"
            style={{ left: `${i * 24 + 34}px` }}
          />
        ))}

      {/* Collapse chevron */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggleNodeCollapse(node.id);
        }}
        className={`${isRootRow ? 'mt-3' : 'mt-1'} w-5 h-5 flex items-center justify-center rounded shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] ink-transition cursor-pointer ${
          hasChildren ? 'opacity-75 group-hover:opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        aria-label={node.collapsed ? '展开子节点' : '折叠子节点'}
      >
        {node.collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {/* Clickable focus bullet (Mubu soul feature) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setFocusedNodeId(node.id);
        }}
        className={`${isRootRow ? 'mt-3' : 'mt-1.5'} w-5 h-5 flex items-center justify-center rounded-full shrink-0 hover:bg-[var(--accent-tint)] ink-transition cursor-pointer`}
        title="聚焦查看此分支"
        aria-label="聚焦查看此分支"
      >
        <span
          className={`block rounded-full ink-transition ${
            node.collapsed
              ? 'w-2.5 h-2.5 bg-[var(--accent)] ring-4 ring-[var(--accent-tint)]'
              : isRootRow
                ? 'w-2.5 h-2.5 bg-[var(--accent)]'
                : 'w-2 h-2 bg-[var(--text-muted)] group-hover:bg-[var(--accent)]'
          }`}
        />
      </button>

      {/* Main Content */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-start gap-2">
          {/* Inline todo checkbox */}
          {node.todo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                patchNode(node.id, { todo: node.todo === 'done' ? 'open' : 'done' });
              }}
              className="mt-1 shrink-0 text-[var(--accent)] cursor-pointer"
              aria-label={node.todo === 'done' ? '标记为未完成' : '标记为已完成'}
            >
              {node.todo === 'done' ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4 text-[var(--text-muted)] hover:text-[var(--accent)]" />
              )}
            </button>
          )}

          {/* Priority badge */}
          {node.priority && (
            <span
              className={`mt-1 px-1.5 py-0 rounded text-[11px] font-medium shrink-0 tabular-nums ${PRIORITY_STYLE[node.priority]}`}
            >
              P{node.priority}
            </span>
          )}

          {/* Progress ring */}
          {node.progress !== undefined && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const steps: Array<0 | 25 | 50 | 75 | 100> = [0, 25, 50, 75, 100];
                const idx = steps.indexOf(node.progress ?? 0);
                patchNode(node.id, { progress: steps[(idx + 1) % steps.length] });
              }}
              className="mt-1.5 shrink-0 cursor-pointer"
              title={`进度 ${node.progress}%（点击切换）`}
            >
              <ProgressRing value={node.progress} size={14} />
            </button>
          )}

          <textarea
            ref={inputRef}
            rows={1}
            value={node.text}
            placeholder={isRootRow ? '输入主题标题' : '输入想法...'}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              updateNodeText(node.id, e.currentTarget.value);
            }}
            onFocus={() => setSelectedNodeId(node.id)}
            onChange={(e) => updateNodeText(node.id, e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            className={`flex-1 min-w-0 bg-transparent resize-none overflow-hidden break-words whitespace-pre-wrap focus:outline-none ${
              isRootRow
                ? 'font-serif-ink text-[26px] sm:text-[28px] font-semibold tracking-tight leading-[1.35] py-0.5 text-[var(--text-primary)]'
                : depth === 1
                  ? 'text-[15.5px] font-medium leading-relaxed text-[var(--text-primary)]'
                  : 'text-[15px] leading-relaxed text-[var(--text-primary)]'
            } ${node.todo === 'done' ? 'line-through text-[var(--text-muted)]' : ''}`}
          />

          {/* Collapsed count */}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleNodeCollapse(node.id);
              }}
              className="mt-1 px-1.5 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[11.5px] text-[var(--text-secondary)] tabular-nums shrink-0 hover:bg-[var(--accent-tint)] hover:text-[var(--accent)] cursor-pointer"
              title="点击展开"
            >
              {hiddenCount}
            </button>
          )}
        </div>

        {/* Tags & Hyperlink row */}
        {((node.tags && node.tags.length > 0) || safeLinkUrl) && (
          <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
            {node.tags?.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[12px] text-[var(--text-secondary)]"
              >
                #{tag}
              </span>
            ))}
            {safeLinkUrl && (
              <a
                href={safeLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void openExternalUrl(safeLinkUrl);
                }}
                className="inline-flex items-center gap-1 text-[12.5px] text-[var(--accent)] hover:underline break-all"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span>{node.link?.label?.trim() || safeLinkUrl}</span>
              </a>
            )}
          </div>
        )}

        {/* Markdown Note preview */}
        {node.note?.trim() && (
          <div
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedNodeId(node.id);
              setInspectorOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setSelectedNodeId(node.id);
                setInspectorOpen(true);
              }
            }}
            className="block text-left pl-0.5 text-[13px] text-[var(--text-secondary)] leading-relaxed line-clamp-3 hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          >
            <SafeMarkdownNote text={node.note} />
          </div>
        )}

        {/* Image thumbnails */}
        {node.images && node.images.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1 pl-0.5">
            {node.images.map((img) => (
              <ImageThumb
                key={img.hash}
                image={img}
                maxWidth={220}
                maxHeight={132}
                onClick={(asset) => setLightboxAsset(asset)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Subtle hover/selected actions */}
      <div
        className={`mt-0.5 flex items-center gap-0.5 shrink-0 ink-transition ${
          isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addChildNode(node.id, '');
          }}
          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-tint)] cursor-pointer"
          title="添加子节点"
          aria-label="添加子节点"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedNodeId(node.id);
            setInspectorOpen(true);
          }}
          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          title="备注、标签与插图"
          aria-label="打开节点属性"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
        {!isRootRow && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removeNode(node.id);
            }}
            className="hidden sm:inline-flex p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-bg)] cursor-pointer"
            title="删除节点"
            aria-label="删除节点"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
