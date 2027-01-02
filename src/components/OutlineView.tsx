import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ListChecks,
  Plus,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react';
import {
  collectDocumentTags,
  findNodePath,
  flattenFilteredNodes,
  hasAnyTodo,
} from '../core/treeOps';
import { useAppStore } from '../store/useAppStore';
import { OutlineRow } from './OutlineRow';

export function OutlineView() {
  const documents = useAppStore((s) => s.documents);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const focusedNodeId = useAppStore((s) => s.focusedNodeId);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const editingNodeId = useAppStore((s) => s.editingNodeId);
  const revealTick = useAppStore((s) => s.revealTick);

  const setFocusedNodeId = useAppStore((s) => s.setFocusedNodeId);
  const addChildNode = useAppStore((s) => s.addChildNode);
  const reparent = useAppStore((s) => s.reparent);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const indent = useAppStore((s) => s.indent);
  const outdent = useAppStore((s) => s.outdent);
  const moveUp = useAppStore((s) => s.moveUp);
  const moveDown = useAppStore((s) => s.moveDown);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setAllNodesCollapsed = useAppStore((s) => s.setAllNodesCollapsed);
  const undo = useAppStore((s) => s.undo);
  const historyByDoc = useAppStore((s) => s.historyByDoc);

  const [onlyOpenTodo, setOnlyOpenTodo] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [allCollapsed, setAllCollapsed] = useState(false);

  const draggedNodeIdRef = useRef<string | null>(null);
  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  useEffect(() => {
    setOnlyOpenTodo(false);
    setActiveTag(null);
    setAllCollapsed(false);
  }, [activeDocId]);

  useEffect(() => {
    if (revealTick <= 0 || !selectedNodeId) return;
    const el = document.querySelector(`[data-node-id="${selectedNodeId}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [revealTick, selectedNodeId]);

  const docTags = useMemo(
    () => (activeDoc ? collectDocumentTags(activeDoc.root) : []),
    [activeDoc]
  );
  const docHasTodos = useMemo(
    () => (activeDoc ? hasAnyTodo(activeDoc.root) : false),
    [activeDoc]
  );
  const hasFilter = onlyOpenTodo || Boolean(activeTag);

  const visibleRows = useMemo(() => {
    if (!activeDoc) return [];
    return flattenFilteredNodes(activeDoc.root, focusedNodeId, {
      onlyOpenTodo,
      tag: activeTag,
    });
  }, [activeDoc, focusedNodeId, onlyOpenTodo, activeTag]);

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

        {/* Compact outline utility bar: fold all / open todo / tag chips */}
        {(activeDoc.root.children.length > 0 || hasFilter) && (
          <div className="flex flex-wrap items-center gap-1.5 mb-4 pl-2 sm:pl-6">
            <button
              type="button"
              onClick={() => {
                const next = !allCollapsed;
                setAllCollapsed(next);
                setAllNodesCollapsed(next);
              }}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] ink-transition cursor-pointer whitespace-nowrap"
              title={allCollapsed ? '展开全部节点' : '折叠全部节点'}
            >
              {allCollapsed ? (
                <ChevronsUpDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronsDownUp className="w-3.5 h-3.5" />
              )}
              <span>{allCollapsed ? '全部展开' : '全部折叠'}</span>
            </button>

            {docHasTodos && (
              <button
                type="button"
                onClick={() => setOnlyOpenTodo((v) => !v)}
                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full border text-[12px] ink-transition cursor-pointer whitespace-nowrap ${
                  onlyOpenTodo
                    ? 'border-[var(--accent)] bg-[var(--accent-tint)] text-[var(--accent)] font-medium'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>仅看未完成</span>
              </button>
            )}

            {docTags.map((tag) => {
              const selected = activeTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(selected ? null : tag)}
                  className={`inline-flex items-center h-7 px-2.5 rounded-full border text-[12px] ink-transition cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-tint)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  #{tag}
                </button>
              );
            })}

            {hasFilter && (
              <button
                type="button"
                onClick={() => {
                  setOnlyOpenTodo(false);
                  setActiveTag(null);
                }}
                className="inline-flex items-center gap-0.5 h-7 px-2 rounded-full text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                <span>清除筛选</span>
              </button>
            )}
          </div>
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

        {hasFilter && visibleRows.length <= 1 && (
          <div className="mt-6 ml-10 flex items-center gap-3 text-[13px] text-[var(--text-muted)]">
            <span>当前筛选条件下无匹配节点</span>
            <button
              type="button"
              onClick={() => {
                setOnlyOpenTodo(false);
                setActiveTag(null);
              }}
              className="text-[var(--accent)] hover:underline cursor-pointer"
            >
              清除筛选
            </button>
          </div>
        )}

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
          Enter 新建同级 · Tab 缩进 · Shift+Tab 提升 · 点击圆点聚焦分支 · Ctrl+V 粘贴插图 · Ctrl+F 搜索
        </p>
      </div>

      {/* Floating touch toolbar for mobile/tablet Outline editing */}
      {selectedNodeId && (
        <div
          className="md:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-24px)] overflow-x-auto flex items-center gap-0.5 px-2 py-1.5 rounded-full bg-[var(--bg-surface)]/95 backdrop-blur border border-[var(--border-strong)] shadow-[var(--shadow-float)] safe-bottom"
          role="toolbar"
          aria-label="大纲快捷操作"
        >
          {(() => {
            const isRootSelected =
              selectedNodeId === activeDoc.root.id || selectedNodeId === focusedNodeId;
            const canUndoNow = Boolean((historyByDoc[activeDoc.id]?.past.length ?? 0) > 0);
            const btnCls =
              'inline-flex flex-col items-center justify-center gap-0.5 min-w-[42px] h-9 px-1.5 rounded-full text-[10px] font-medium text-[var(--text-secondary)] active:bg-[var(--accent-tint)] active:text-[var(--accent)] disabled:opacity-35 disabled:pointer-events-none shrink-0 cursor-pointer';
            return (
              <>
                <button
                  type="button"
                  disabled={isRootSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => outdent(selectedNodeId)}
                  className={btnCls}
                  title="提升层级"
                  aria-label="提升层级"
                >
                  <ArrowLeftToLine className="w-3.5 h-3.5" />
                  <span>提升</span>
                </button>
                <button
                  type="button"
                  disabled={isRootSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => indent(selectedNodeId)}
                  className={btnCls}
                  title="缩进为子节点"
                  aria-label="缩进"
                >
                  <ArrowRightToLine className="w-3.5 h-3.5" />
                  <span>缩进</span>
                </button>
                <button
                  type="button"
                  disabled={isRootSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => moveUp(selectedNodeId)}
                  className={btnCls}
                  title="上移"
                  aria-label="上移"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>上移</span>
                </button>
                <button
                  type="button"
                  disabled={isRootSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => moveDown(selectedNodeId)}
                  className={btnCls}
                  title="下移"
                  aria-label="下移"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>下移</span>
                </button>
                <span className="w-px h-5 bg-[var(--border-hairline)] mx-0.5 shrink-0" />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addChildNode(selectedNodeId, '')}
                  className={`${btnCls} text-[var(--accent)]`}
                  title="添加子节点"
                  aria-label="添加子节点"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>子项</span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setInspectorOpen(true)}
                  className={btnCls}
                  title="节点属性"
                  aria-label="节点属性"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>属性</span>
                </button>
                <button
                  type="button"
                  disabled={!canUndoNow}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => undo()}
                  className={btnCls}
                  title="撤销"
                  aria-label="撤销"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>撤销</span>
                </button>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
