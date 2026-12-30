import { useMemo, useRef } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { findNodePath, flattenVisibleNodes } from '../core/treeOps';
import { useAppStore } from '../store/useAppStore';
import { OutlineRow } from './OutlineRow';

export function OutlineView() {
  const documents = useAppStore((s) => s.documents);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const focusedNodeId = useAppStore((s) => s.focusedNodeId);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const editingNodeId = useAppStore((s) => s.editingNodeId);

  const setFocusedNodeId = useAppStore((s) => s.setFocusedNodeId);
  const addChildNode = useAppStore((s) => s.addChildNode);
  const reparent = useAppStore((s) => s.reparent);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);

  const draggedNodeIdRef = useRef<string | null>(null);
  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  const visibleRows = useMemo(() => {
    if (!activeDoc) return [];
    return flattenVisibleNodes(activeDoc.root, focusedNodeId);
  }, [activeDoc, focusedNodeId]);

  const breadcrumb = useMemo(() => {
    if (!activeDoc || !focusedNodeId || focusedNodeId === activeDoc.root.id) return [];
    return findNodePath(activeDoc.root, focusedNodeId);
  }, [activeDoc, focusedNodeId]);

  if (!activeDoc) return null;

  const handleNavigateVertical = (nodeId: string, dir: -1 | 1) => {
    const idx = visibleRows.findIndex((r) => r.node.id === nodeId);
    const target = visibleRows[idx + dir];
    if (target) {
      setEditingNodeId(target.node.id);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto ink-scroll bg-[var(--bg-canvas)]">
      <div className="max-w-[760px] mx-auto px-4 sm:px-8 pt-8 pb-28">
        {/* Focus breadcrumb (only shown when zoomed into a subtree) */}
        {breadcrumb.length > 1 && (
          <nav
            aria-label="分支聚焦路径"
            className="flex items-center flex-wrap gap-1 mb-5 text-[13px] text-[var(--text-secondary)]"
          >
            {breadcrumb.map((item, idx) => {
              const isLast = idx === breadcrumb.length - 1;
              return (
                <span key={item.id} className="inline-flex items-center gap-1 min-w-0">
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                  <button
                    type="button"
                    onClick={() => setFocusedNodeId(idx === 0 ? null : item.id)}
                    className={`truncate max-w-[200px] rounded px-1.5 py-0.5 ink-transition cursor-pointer ${
                      isLast
                        ? 'text-[var(--text-primary)] font-medium'
                        : 'hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.text || '未命名节点'}
                  </button>
                </span>
              );
            })}
          </nav>
        )}

        {/* Outline rows */}
        <div className="space-y-0.5">
          {visibleRows.map((row, idx) => (
            <OutlineRow
              key={row.node.id}
              node={row.node}
              depth={row.depth}
              hasChildren={row.hasChildren}
              isRootRow={idx === 0}
              isSelected={selectedNodeId === row.node.id}
              shouldFocusEdit={editingNodeId === row.node.id}
              onNavigateVertical={handleNavigateVertical}
              onDragStartNode={(id) => {
                draggedNodeIdRef.current = id;
              }}
              onDropOnNode={(targetId) => {
                const sourceId = draggedNodeIdRef.current;
                draggedNodeIdRef.current = null;
                if (sourceId && sourceId !== targetId) {
                  reparent(sourceId, targetId);
                }
              }}
            />
          ))}
        </div>

        {/* Add item button at end */}
        <button
          type="button"
          onClick={() => addChildNode(focusedNodeId ?? activeDoc.root.id, '')}
          className="mt-4 ml-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-tint)] ink-transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>添加节点</span>
        </button>

        {/* Subtle keyboard hint footer */}
        <p className="mt-10 ml-10 hidden sm:block text-[12px] text-[var(--text-muted)]">
          Enter 新建同级 · Tab 缩进 · Shift+Tab 提升 · 点击圆点聚焦分支 · Ctrl+V 粘贴插图
        </p>
      </div>
    </div>
  );
}
