import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Download,
  ListTree,
  Network,
  PanelLeft,
  Redo2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import type { MapLayout } from '../types/document';
import { useAppStore } from '../store/useAppStore';

const LAYOUT_OPTIONS: Array<{ value: MapLayout; label: string }> = [
  { value: 'logic-right', label: '逻辑图' },
  { value: 'mind-both', label: '脑图' },
  { value: 'tree-down', label: '树状图' },
];

export function TopBar() {
  const documents = useAppStore((s) => s.documents);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const activeView = useAppStore((s) => s.activeView);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const syncConfig = useAppStore((s) => s.syncConfig);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const conflicts = useAppStore((s) => s.conflicts);
  const historyByDoc = useAppStore((s) => s.historyByDoc);

  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setDocumentLayout = useAppStore((s) => s.setDocumentLayout);
  const renameDocument = useAppStore((s) => s.renameDocument);
  const setSyncModalOpen = useAppStore((s) => s.setSyncModalOpen);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const docSearchOpen = useAppStore((s) => s.docSearchOpen);
  const openDocSearch = useAppStore((s) => s.openDocSearch);
  const closeDocSearch = useAppStore((s) => s.closeDocSearch);
  const triggerSyncNow = useAppStore((s) => s.triggerSyncNow);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;
  const [titleDraft, setTitleDraft] = useState(activeDoc?.title ?? '');
  const [isComposing, setIsComposing] = useState(false);

  useEffect(() => {
    setTitleDraft(activeDoc?.title ?? '');
  }, [activeDoc?.id, activeDoc?.title]);

  const stack = activeDoc ? historyByDoc[activeDoc.id] : undefined;
  const canUndo = Boolean(stack && stack.past.length > 0);
  const canRedo = Boolean(stack && stack.future.length > 0);

  const handleTitleCommit = () => {
    if (!activeDoc) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(activeDoc.title);
      return;
    }
    if (trimmed !== activeDoc.title) {
      void renameDocument(activeDoc.id, trimmed);
    }
  };

  const renderSyncPill = () => {
    const isUnconfigured = syncConfig.provider === 'none';
    const isError = syncStatus === 'error';
    const isConflict = syncStatus === 'conflict' || conflicts.length > 0;
    const isSyncing = syncStatus === 'syncing';
    const isOffline = syncStatus === 'offline';

    const label = isConflict
      ? `冲突 (${conflicts.length})`
      : isSyncing
        ? '同步中'
        : isOffline
          ? '离线'
          : isError
            ? '重试同步'
            : syncStatus === 'synced'
              ? '已同步'
              : isUnconfigured
                ? '连接云端'
                : '同步';

    const colorClass = isConflict || isError
      ? 'border-[var(--semantic-danger)] text-[var(--semantic-danger)] bg-[var(--semantic-danger-bg)]'
      : isSyncing
        ? 'border-[var(--semantic-warn)] text-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)]'
        : syncStatus === 'synced'
          ? 'border-[var(--border-hairline)] text-[var(--accent)] bg-[var(--accent-tint)]'
          : 'border-[var(--border-hairline)] text-[var(--text-secondary)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]';

    return (
      <button
        type="button"
        onClick={() => {
          if (isUnconfigured || isError) {
            setSyncModalOpen(true);
          } else {
            void triggerSyncNow(false);
          }
        }}
        className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-[12.5px] font-medium whitespace-nowrap shrink-0 ink-transition cursor-pointer ${colorClass}`}
        title={isUnconfigured ? '配置 GitHub 或 WebDAV 云端同步' : '点击立即同步'}
      >
        {isConflict ? (
          <AlertTriangle className="w-3.5 h-3.5" />
        ) : isOffline ? (
          <CloudOff className="w-3.5 h-3.5" />
        ) : isSyncing ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Cloud className="w-3.5 h-3.5" />
        )}
        <span className="hidden sm:inline">{label}</span>
      </button>
    );
  };

  return (
    <header className="shrink-0 h-14 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3 bg-[var(--bg-canvas)] border-b border-[var(--border-hairline)] safe-top">
      {/* Left: Sidebar Toggle + Editable Title */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="p-2 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition shrink-0 cursor-pointer"
          aria-label={sidebarOpen ? '收起侧栏' : '展开侧栏'}
          title={sidebarOpen ? '收起侧栏' : '展开侧栏'}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        {activeDoc ? (
          <input
            type="text"
            value={titleDraft}
            onCompositionStart={() => setIsComposing(true)}
            onCompositionEnd={(e) => {
              setIsComposing(false);
              setTitleDraft(e.currentTarget.value);
            }}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={handleTitleCommit}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || isComposing) return;
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            aria-label="文档标题"
            className="min-w-0 flex-1 max-w-[320px] bg-transparent text-[15px] font-medium text-[var(--text-primary)] px-1.5 py-1 rounded border border-transparent hover:border-[var(--border-hairline)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none truncate ink-transition"
          />
        ) : (
          <span className="text-[14px] text-[var(--text-muted)]">未选择文档</span>
        )}
      </div>

      {/* Center: Connected Segmented View Switcher + Layout Picker */}
      {activeDoc && (
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="视图切换"
            className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'outline'}
              onClick={() => setActiveView('outline')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[13px] font-medium whitespace-nowrap ink-transition cursor-pointer ${
                activeView === 'outline'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              <span>大纲</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'mindmap'}
              onClick={() => setActiveView('mindmap')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[13px] font-medium whitespace-nowrap ink-transition cursor-pointer ${
                activeView === 'mindmap'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>导图</span>
            </button>
          </div>

          {activeView === 'mindmap' && (
            <div
              role="group"
              aria-label="导图布局"
              className="hidden md:inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
            >
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={activeDoc.layout === opt.value}
                  onClick={() => void setDocumentLayout(opt.value)}
                  className={`h-7 px-2.5 rounded-md text-[12.5px] whitespace-nowrap ink-transition cursor-pointer ${
                    activeDoc.layout === opt.value
                      ? 'bg-[var(--bg-surface)] text-[var(--accent)] font-medium shadow-[var(--shadow-card)]'
                      : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right: Undo/Redo, Inspector, Export, Sync Pill */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {activeDoc && (
          <>
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className={`${
                canUndo ? 'inline-flex' : 'hidden sm:inline-flex'
              } p-2 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:pointer-events-none ink-transition cursor-pointer`}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="hidden sm:inline-flex p-2 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:pointer-events-none ink-transition cursor-pointer"
              title="重做 (Ctrl+Shift+Z)"
              aria-label="重做"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => (docSearchOpen ? closeDocSearch() : openDocSearch())}
              className={`p-2 rounded-md ink-transition cursor-pointer ${
                docSearchOpen
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
              title="文档内搜索 (Ctrl+F)"
              aria-label="文档内搜索"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen(!inspectorOpen)}
              className={`p-2 rounded-md ink-transition cursor-pointer ${
                inspectorOpen
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
              title="节点属性（备注、标签、插图）"
              aria-label="节点属性"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="hidden sm:inline-flex p-2 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
              title="导出 PNG / SVG / Markdown / JSON"
              aria-label="导出"
            >
              <Download className="w-4 h-4" />
            </button>
          </>
        )}
        {renderSyncPill()}
      </div>
    </header>
  );
}
