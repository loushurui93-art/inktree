import { useEffect, useRef } from 'react';
import { CheckSquare, ExternalLink, FileText, Square } from 'lucide-react';
import type { LayoutNode } from '../core/mindMapLayout';
import type { NodeImageRef } from '../types/document';
import { sanitizeSafeUrl } from '../core/urlSafety';
import { openExternalUrl } from '../tauri/bridge';
import { ProgressRing } from './ProgressRing';
import { ImageThumb } from './ImageThumb';

interface MindMapNodeCardProps {
  item: LayoutNode;
  isSelected: boolean;
  isEditing: boolean;
  isDropTarget: boolean;
  onSelect: (id: string) => void;
  onStartEdit: (id: string) => void;
  onFinishEdit: () => void;
  onTextChange: (id: string, text: string) => void;
  onToggleCollapse: (id: string) => void;
  onToggleTodo: (id: string) => void;
  onOpenInspector: (id: string) => void;
  onOpenImage: (img: NodeImageRef) => void;
  onMeasure: (id: string, width: number, height: number) => void;
  onDragStartNode: (id: string) => void;
  onDragOverNode: (id: string | null) => void;
  onDropOnNode: (targetId: string) => void;
}

const PRIORITY_STYLE: Record<1 | 2 | 3, string> = {
  1: 'text-[var(--semantic-danger)] bg-[var(--semantic-danger-bg)]',
  2: 'text-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)]',
  3: 'text-[var(--text-secondary)] bg-[var(--bg-subtle)]',
};

export function MindMapNodeCard({
  item,
  isSelected,
  isEditing,
  isDropTarget,
  onSelect,
  onStartEdit,
  onFinishEdit,
  onTextChange,
  onToggleCollapse,
  onToggleTodo,
  onOpenInspector,
  onOpenImage,
  onMeasure,
  onDragStartNode,
  onDragOverNode,
  onDropOnNode,
}: MindMapNodeCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);

  const { node, depth, x, y, hiddenCount, side } = item;
  const isRoot = depth === 0;
  const isL1 = depth === 1;
  const hasChildren = node.children.length > 0;
  const safeLinkUrl = sanitizeSafeUrl(node.link?.url);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const report = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 10 && h > 10) onMeasure(node.id, w, h);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [node.id, onMeasure, node.text, node.tags?.length, node.images?.length, node.todo, node.progress]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [isEditing]);

  // Collapse pill position depending on layout side
  const collapsePosStyle: React.CSSProperties =
    side === 'left'
      ? { left: -12, top: '50%', transform: 'translateY(-50%)' }
      : side === 'down'
        ? { left: '50%', bottom: -12, transform: 'translateX(-50%)' }
        : { right: -12, top: '50%', transform: 'translateY(-50%)' };

  return (
    <div
      ref={cardRef}
      data-map-node-id={node.id}
      draggable={!isRoot && !isEditing}
      onDragStart={(e) => {
        if (isRoot || isEditing) return;
        e.stopPropagation();
        e.dataTransfer.setData('text/inktree-map-node', node.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStartNode(node.id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDragOverNode(node.id);
      }}
      onDragLeave={(e) => {
        e.stopPropagation();
        onDragOverNode(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDragOverNode(null);
        onDropOnNode(node.id);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(node.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit(node.id);
      }}
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: 'max-content',
        maxWidth: isRoot ? 280 : 252,
        minWidth: isRoot ? 112 : 76,
      }}
      className={`group rounded-[10px] border ink-transition select-none cursor-pointer ${
        isRoot
          ? 'px-4 py-2.5 bg-[var(--bg-surface)] border-[var(--accent)] border-2 shadow-[var(--shadow-card)]'
          : isL1
            ? 'px-3.5 py-2 bg-[var(--bg-surface)] border-[var(--border-strong)] shadow-[var(--shadow-card)]'
            : 'px-3 py-1.5 bg-[var(--bg-surface)] border-[var(--border-hairline)]'
      } ${isSelected ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-canvas)]' : ''} ${
        isDropTarget ? 'bg-[var(--accent-tint)] border-[var(--accent)] ring-2 ring-[var(--accent)]' : ''
      }`}
    >
      <div className="flex items-start gap-1.5">
        {node.todo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleTodo(node.id);
            }}
            className="mt-0.5 shrink-0 text-[var(--accent)] cursor-pointer"
            aria-label="切换待办状态"
          >
            {node.todo === 'done' ? (
              <CheckSquare className="w-3.5 h-3.5" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            )}
          </button>
        )}

        {node.priority && (
          <span
            className={`mt-0.5 px-1 rounded text-[10.5px] font-medium shrink-0 tabular-nums ${PRIORITY_STYLE[node.priority]}`}
          >
            P{node.priority}
          </span>
        )}

        {node.progress !== undefined && (
          <span className="mt-1 shrink-0">
            <ProgressRing value={node.progress} size={13} />
          </span>
        )}

        {isEditing ? (
          <textarea
            ref={textareaRef}
            rows={1}
            value={node.text}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              onTextChange(node.id, e.currentTarget.value);
            }}
            onChange={(e) => {
              onTextChange(node.id, e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${e.target.scrollHeight}px`;
            }}
            onBlur={onFinishEdit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.nativeEvent.isComposing || composingRef.current) return;
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
                e.preventDefault();
                onFinishEdit();
              }
            }}
            className={`bg-transparent resize-none focus:outline-none min-w-[60px] w-full leading-snug ${
              isRoot
                ? 'font-serif-ink text-[16px] font-semibold'
                : isL1
                  ? 'text-[14px] font-medium'
                  : 'text-[13px]'
            } text-[var(--text-primary)]`}
          />
        ) : (
          <span
            className={`break-words leading-snug whitespace-pre-wrap ${
              isRoot
                ? 'font-serif-ink text-[16px] font-semibold text-[var(--text-primary)]'
                : isL1
                  ? 'text-[14px] font-medium text-[var(--text-primary)]'
                  : 'text-[13px] text-[var(--text-primary)]'
            } ${node.todo === 'done' ? 'line-through text-[var(--text-muted)]' : ''}`}
          >
            {node.text || '（空节点）'}
          </span>
        )}

        {node.note?.trim() && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenInspector(node.id);
            }}
            className="mt-0.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
            title="查看备注"
            aria-label="查看备注"
          >
            <FileText className="w-3.5 h-3.5" />
          </button>
        )}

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
            className="mt-0.5 shrink-0 text-[var(--accent)] hover:opacity-80"
            title={safeLinkUrl}
            aria-label="打开超链接"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {/* Tags */}
      {node.tags && node.tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {node.tags.slice(0, 4).map((tag) => (
            <span
              key={tag}
              className="px-1.5 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[11px] leading-none text-[var(--text-secondary)] whitespace-nowrap"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Image thumbnail */}
      {node.images && node.images.length > 0 && (
        <div className="mt-1.5">
          <ImageThumb
            image={node.images[0]}
            maxWidth={180}
            maxHeight={100}
            onClick={onOpenImage}
          />
        </div>
      )}

      {/* Collapse button */}
      {hasChildren && !isRoot && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse(node.id);
          }}
          style={collapsePosStyle}
          className={`absolute z-10 min-w-[18px] h-[18px] px-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[10.5px] font-medium tabular-nums flex items-center justify-center ink-transition cursor-pointer ${
            hiddenCount > 0
              ? 'opacity-100 text-[var(--accent)] border-[var(--accent)]'
              : 'opacity-0 group-hover:opacity-100 text-[var(--text-secondary)]'
          }`}
          title={hiddenCount > 0 ? `展开 ${hiddenCount} 个节点` : '折叠分支'}
          aria-label={hiddenCount > 0 ? `展开 ${hiddenCount} 个节点` : '折叠分支'}
        >
          {hiddenCount > 0 ? hiddenCount : '−'}
        </button>
      )}
    </div>
  );
}
