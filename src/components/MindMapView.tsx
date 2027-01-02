import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  Edit3,
  Minus,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  computeMindMapLayout,
  resolveMindMapArrowTarget,
  type NodeSize,
} from '../core/mindMapLayout';
import type { MapLayout } from '../types/document';
import { findNode } from '../core/treeOps';
import { useAppStore } from '../store/useAppStore';
import { MindMapNodeCard } from './MindMapNodeCard';

const LAYOUT_OPTIONS: Array<{ value: MapLayout; label: string }> = [
  { value: 'logic-right', label: '逻辑图' },
  { value: 'mind-both', label: '脑图' },
  { value: 'tree-down', label: '树状图' },
];

export function MindMapView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const documents = useAppStore((s) => s.documents);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const editingNodeId = useAppStore((s) => s.editingNodeId);
  const revealTick = useAppStore((s) => s.revealTick);

  const setSelectedNodeId = useAppStore((s) => s.setSelectedNodeId);
  const setEditingNodeId = useAppStore((s) => s.setEditingNodeId);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setLightboxAsset = useAppStore((s) => s.setLightboxAsset);
  const setDocumentLayout = useAppStore((s) => s.setDocumentLayout);
  const updateNodeText = useAppStore((s) => s.updateNodeText);
  const patchNode = useAppStore((s) => s.patchNode);
  const addChildNode = useAppStore((s) => s.addChildNode);
  const addSiblingAfter = useAppStore((s) => s.addSiblingAfter);
  const removeNode = useAppStore((s) => s.removeNode);
  const reparent = useAppStore((s) => s.reparent);
  const toggleNodeCollapse = useAppStore((s) => s.toggleNodeCollapse);
  const setAllNodesCollapsed = useAppStore((s) => s.setAllNodesCollapsed);
  const attachImageToNode = useAppStore((s) => s.attachImageToNode);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const viewRef = useRef({ scale: 1, offset: { x: 0, y: 0 } });
  viewRef.current = { scale, offset };
  const [allCollapsed, setAllCollapsed] = useState(false);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const draggedNodeIdRef = useRef<string | null>(null);

  const sizesRef = useRef<Map<string, NodeSize>>(new Map());
  const [measureTick, setMeasureTick] = useState(0);
  const rafRef = useRef<number | null>(null);

  const handleMeasure = useCallback((id: string, width: number, height: number) => {
    const prev = sizesRef.current.get(id);
    if (prev && Math.abs(prev.width - width) < 2 && Math.abs(prev.height - height) < 2) {
      return;
    }
    sizesRef.current.set(id, { width, height });
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        setMeasureTick((t) => t + 1);
      });
    }
  }, []);

  const layoutResult = useMemo(() => {
    if (!activeDoc) return null;
    // measureTick triggers recalculation after DOM ResizeObserver updates sizesRef
    void measureTick;
    return computeMindMapLayout(activeDoc.root, activeDoc.layout, sizesRef.current);
  }, [activeDoc, measureTick]);

  const fitView = useCallback(() => {
    const el = containerRef.current;
    if (!el || !layoutResult) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const pad = 72;
    const contentW = Math.max(120, layoutResult.bounds.width + pad * 2);
    const contentH = Math.max(120, layoutResult.bounds.height + pad * 2);
    const nextScale = Math.max(0.24, Math.min(1.15, Math.min(rect.width / contentW, rect.height / contentH)));

    const centerX = (layoutResult.bounds.minX + layoutResult.bounds.maxX) / 2;
    const centerY = (layoutResult.bounds.minY + layoutResult.bounds.maxY) / 2;

    setScale(nextScale);
    setOffset({
      x: rect.width / 2 - centerX * nextScale,
      y: rect.height / 2 - centerY * nextScale,
    });
  }, [layoutResult]);

  // Smoothly center viewport onto matched node when triggered by in-document search
  useEffect(() => {
    if (revealTick <= 0 || !selectedNodeId || !layoutResult || !containerRef.current) return;
    const item = layoutResult.nodes.find((n) => n.node.id === selectedNodeId);
    if (!item) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    setOffset({
      x: rect.width / 2 - (item.x + item.width / 2) * scale,
      y: rect.height / 2 - (item.y + item.height / 2) * scale,
    });
    // Only re-center when revealTick increments
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealTick]);

  // Auto-fit once ResizeObserver has measured real card sizes on doc load / layout change
  const lastFitKeyRef = useRef<string>('');
  const pendingFitRef = useRef<boolean>(false);
  const fitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!activeDoc) return;
    const key = `${activeDoc.id}:${activeDoc.layout}`;
    if (lastFitKeyRef.current !== key) {
      lastFitKeyRef.current = key;
      pendingFitRef.current = true;
    }
    if (pendingFitRef.current && layoutResult) {
      if (fitTimerRef.current !== null) window.clearTimeout(fitTimerRef.current);
      fitTimerRef.current = window.setTimeout(() => {
        fitTimerRef.current = null;
        pendingFitRef.current = false;
        fitView();
      }, 90);
    }
    return () => {
      if (fitTimerRef.current !== null) {
        window.clearTimeout(fitTimerRef.current);
        fitTimerRef.current = null;
      }
    };
  }, [activeDoc?.id, activeDoc?.layout, measureTick, layoutResult, fitView]);

  // Keyboard shortcuts inside MindMap view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeDoc || editingNodeId) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      const targetId = selectedNodeId ?? activeDoc.root.id;
      if (e.key === 'Tab') {
        e.preventDefault();
        addChildNode(targetId, '');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (targetId === activeDoc.root.id) addChildNode(targetId, '');
        else addSiblingAfter(targetId, '');
      } else if (e.key === ' ' || e.key === 'F2') {
        e.preventDefault();
        setEditingNodeId(targetId);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (targetId !== activeDoc.root.id) {
          e.preventDefault();
          removeNode(targetId);
        }
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        if (!layoutResult) return;
        const nextId = resolveMindMapArrowTarget(
          layoutResult.nodes,
          activeDoc.root,
          targetId,
          e.key
        );
        if (nextId) {
          e.preventDefault();
          setSelectedNodeId(nextId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDoc, layoutResult, selectedNodeId, editingNodeId, addChildNode, addSiblingAfter, removeNode, setEditingNodeId, setSelectedNodeId, undo, redo]);

  // Paste image directly onto selected node
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!activeDoc || editingNodeId) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            void attachImageToNode(selectedNodeId ?? activeDoc.root.id, file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeDoc, editingNodeId, selectedNodeId, attachImageToNode]);

  // Pointer-based smooth pan + 2-finger pinch-to-zoom (works across mouse, Android tablet, iPhone)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    midX: number;
    midY: number;
    ox: number;
    oy: number;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editingNodeId) setEditingNodeId(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      panStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = e.currentTarget.getBoundingClientRect();
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        scale,
        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
        ox: offset.x,
        oy: offset.y,
      };
      panStartRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const ps = pinchStartRef.current;
      const nextScale = Math.max(0.2, Math.min(2.5, ps.scale * (dist / ps.dist)));
      const worldX = (ps.midX - ps.ox) / ps.scale;
      const worldY = (ps.midY - ps.oy) / ps.scale;
      setScale(nextScale);
      setOffset({ x: midX - worldX * nextScale, y: midY - worldY * nextScale });
      return;
    }

    if (pointersRef.current.size === 1 && panStartRef.current) {
      setOffset({
        x: panStartRef.current.ox + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.oy + (e.clientY - panStartRef.current.y),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (pointersRef.current.size === 0) panStartRef.current = null;
  };

  // Non-passive native wheel listener: trackpad 2-finger pan + cursor-centered zoom without browser warnings
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { scale: curScale, offset: curOffset } = viewRef.current;
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > 0) {
        setOffset({
          x: curOffset.x - e.deltaX,
          y: curOffset.y - e.deltaY,
        });
        return;
      }
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const delta = e.deltaY < 0 ? 1.1 : 0.91;
      const nextScale = Math.max(0.2, Math.min(2.5, curScale * delta));
      const worldX = (mx - curOffset.x) / curScale;
      const worldY = (my - curOffset.y) / curScale;
      setScale(nextScale);
      setOffset({ x: mx - worldX * nextScale, y: my - worldY * nextScale });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activeDoc?.id]);

  const zoomBy = (factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const nextScale = Math.max(0.2, Math.min(2.5, scale * factor));
    const worldX = (mx - offset.x) / scale;
    const worldY = (my - offset.y) / scale;
    setScale(nextScale);
    setOffset({ x: mx - worldX * nextScale, y: my - worldY * nextScale });
  };

  if (!activeDoc || !layoutResult) return null;

  const selectedNode = selectedNodeId ? findNode(activeDoc.root, selectedNodeId) : null;
  const isSelectedRoot = selectedNode?.id === activeDoc.root.id;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative flex-1 h-full w-full overflow-hidden bg-[var(--bg-canvas)] mindmap-dot-bg cursor-grab active:cursor-grabbing select-none"
      style={{ touchAction: 'none' }}
      aria-label="思维导图画布"
    >
      {/* Mobile layout switcher floating top */}
      <div
        className="md:hidden absolute top-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface)]/95 border border-[var(--border-hairline)] shadow-[var(--shadow-card)]"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {LAYOUT_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-pressed={activeDoc.layout === opt.value}
            onClick={() => void setDocumentLayout(opt.value)}
            className={`h-7 px-2.5 rounded-md text-[12px] whitespace-nowrap ink-transition cursor-pointer ${
              activeDoc.layout === opt.value
                ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-medium'
                : 'bg-transparent text-[var(--text-secondary)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Transformed Canvas Stage */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          transformOrigin: '0 0',
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
          willChange: 'transform',
        }}
      >
        {/* SVG Edges Layer */}
        <svg
          className="overflow-visible pointer-events-none"
          style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1 }}
        >
          {layoutResult.edges.map((edge) => (
            <path
              key={edge.id}
              d={edge.path}
              fill="none"
              stroke={edge.depth === 1 ? 'var(--border-strong)' : 'var(--connector)'}
              strokeWidth={edge.depth === 1 ? 2 : 1.5}
              strokeLinecap="round"
            />
          ))}
        </svg>

        {/* HTML Node Cards Layer */}
        {layoutResult.nodes.map((item) => (
          <MindMapNodeCard
            key={item.id}
            item={item}
            isSelected={selectedNodeId === item.id}
            isEditing={editingNodeId === item.id}
            isDropTarget={dropTargetId === item.id && draggedNodeIdRef.current !== item.id}
            onSelect={(id) => setSelectedNodeId(id)}
            onStartEdit={(id) => setEditingNodeId(id)}
            onFinishEdit={() => setEditingNodeId(null)}
            onTextChange={(id, text) => updateNodeText(id, text)}
            onToggleCollapse={(id) => toggleNodeCollapse(id)}
            onToggleTodo={(id) => {
              const n = findNode(activeDoc.root, id);
              if (n) patchNode(id, { todo: n.todo === 'done' ? 'open' : 'done' });
            }}
            onOpenInspector={(id) => {
              setSelectedNodeId(id);
              setInspectorOpen(true);
            }}
            onOpenImage={(img) => setLightboxAsset(img)}
            onMeasure={handleMeasure}
            onDragStartNode={(id) => {
              draggedNodeIdRef.current = id;
            }}
            onDragOverNode={(id) => setDropTargetId(id)}
            onDropOnNode={(targetId) => {
              const sourceId = draggedNodeIdRef.current;
              draggedNodeIdRef.current = null;
              setDropTargetId(null);
              if (sourceId && sourceId !== targetId) {
                reparent(sourceId, targetId);
              }
            }}
          />
        ))}
      </div>

      {/* Selected-node quick action bar (handy on iPhone & Android Tablet) */}
      {selectedNode && (
        <div
          className="absolute bottom-16 sm:bottom-4 left-1/2 sm:left-4 sm:translate-x-0 -translate-x-1/2 z-20 flex items-center gap-0.5 p-1 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-hairline)] shadow-[var(--shadow-float)] safe-bottom"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setEditingNodeId(selectedNode.id)}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] ink-transition whitespace-nowrap cursor-pointer"
            title="编辑文字"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span className="sm:hidden">编辑</span>
          </button>
          <button
            type="button"
            onClick={() => addChildNode(selectedNode.id, '')}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[12.5px] text-[var(--accent)] hover:bg-[var(--accent-tint)] ink-transition whitespace-nowrap cursor-pointer"
            title="添加子节点 (Tab)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>子节点</span>
          </button>
          {!isSelectedRoot && (
            <button
              type="button"
              onClick={() => addSiblingAfter(selectedNode.id, '')}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] ink-transition whitespace-nowrap cursor-pointer"
              title="添加同级节点 (Enter)"
            >
              <span>+同级</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setInspectorOpen(true)}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] ink-transition whitespace-nowrap cursor-pointer"
            title="节点备注、标签与插图"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          {!isSelectedRoot && (
            <button
              type="button"
              onClick={() => removeNode(selectedNode.id)}
              className="inline-flex items-center h-8 px-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-bg)] ink-transition cursor-pointer"
              title="删除节点"
              aria-label="删除节点"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Zoom & Fit Controls */}
      <div
        className="absolute bottom-4 right-4 z-20 flex items-center gap-0.5 p-1 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-hairline)] shadow-[var(--shadow-float)]"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => zoomBy(0.85)}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          title="缩小"
          aria-label="缩小"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={fitView}
          className="px-2 h-7 rounded-lg text-[12px] tabular-nums text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          title="点击居中适应"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.18)}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          title="放大"
          aria-label="放大"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
        <button
          type="button"
          onClick={fitView}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          title="居中适应屏幕"
          aria-label="居中适应屏幕"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            const next = !allCollapsed;
            setAllCollapsed(next);
            setAllNodesCollapsed(next);
          }}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          title={allCollapsed ? '展开全部节点' : '折叠全部节点'}
          aria-label={allCollapsed ? '展开全部节点' : '折叠全部节点'}
        >
          {allCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
