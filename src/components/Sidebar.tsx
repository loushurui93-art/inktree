import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Copy,
  FilePlus2,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Moon,
  Pin,
  RotateCcw,
  Search,
  Sun,
  Trash2,
  Upload,
  X,
  Check,
  Pencil,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { searchDocumentMatch } from '../core/treeOps';

function formatShortDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function Sidebar() {
  const documents = useAppStore((s) => s.documents);
  const folders = useAppStore((s) => s.folders);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const filterMode = useAppStore((s) => s.filterMode);
  const selectedFolderId = useAppStore((s) => s.selectedFolderId);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const syncConfig = useAppStore((s) => s.syncConfig);

  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const setFilter = useAppStore((s) => s.setFilter);
  const selectDocument = useAppStore((s) => s.selectDocument);
  const createNewDocument = useAppStore((s) => s.createNewDocument);
  const duplicateDocument = useAppStore((s) => s.duplicateDocument);
  const togglePinDocument = useAppStore((s) => s.togglePinDocument);
  const trashDocument = useAppStore((s) => s.trashDocument);
  const restoreDocument = useAppStore((s) => s.restoreDocument);
  const purgeDocument = useAppStore((s) => s.purgeDocument);
  const moveDocumentToFolder = useAppStore((s) => s.moveDocumentToFolder);
  const createFolder = useAppStore((s) => s.createFolder);
  const renameFolder = useAppStore((s) => s.renameFolder);
  const deleteFolder = useAppStore((s) => s.deleteFolder);
  const setThemeMode = useAppStore((s) => s.setThemeMode);
  const setSyncModalOpen = useAppStore((s) => s.setSyncModalOpen);
  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);

  const [newFolderName, setNewFolderName] = useState('');
  const [addingFolder, setAddingFolder] = useState(false);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderText, setRenamingFolderText] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);
  const [confirmPurgeDocId, setConfirmPurgeDocId] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  const armConfirm = (setter: (id: string | null) => void, id: string) => {
    if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    setter(id);
    confirmTimerRef.current = window.setTimeout(() => {
      confirmTimerRef.current = null;
      setter(null);
    }, 4000);
  };

  useEffect(() => {
    setConfirmDeleteFolderId(null);
    setConfirmPurgeDocId(null);
  }, [filterMode, selectedFolderId]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const activeFolders = useMemo(
    () => folders.filter((f) => !f.deletedAt),
    [folders]
  );

  const counts = useMemo(() => {
    const nonDeleted = documents.filter((d) => d.deletedAt === null);
    return {
      all: nonDeleted.length,
      pinned: nonDeleted.filter((d) => d.pinned).length,
      trash: documents.filter((d) => d.deletedAt !== null).length,
    };
  }, [documents]);

  const filteredDocs = useMemo(() => {
    return documents
      .filter((doc) => {
        if (filterMode === 'trash') return doc.deletedAt !== null;
        if (doc.deletedAt !== null) return false;
        if (filterMode === 'pinned' && !doc.pinned) return false;
        if (filterMode === 'folder' && doc.folderId !== selectedFolderId) return false;
        return searchDocumentMatch(doc, searchQuery);
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [documents, filterMode, selectedFolderId, searchQuery]);

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setAddingFolder(false);
      return;
    }
    const created = await createFolder(trimmed);
    setNewFolderName('');
    setAddingFolder(false);
    setFilter('folder', created.id);
  };

  const handleRenameFolder = async (id: string) => {
    const trimmed = renamingFolderText.trim();
    if (trimmed) await renameFolder(id, trimmed);
    setRenamingFolderId(null);
  };

  const syncLabel =
    syncConfig.provider === 'none'
      ? '未配置云端'
      : syncStatus === 'synced'
        ? '已同步'
        : syncStatus === 'syncing'
          ? '同步中'
          : syncStatus === 'conflict'
            ? '有冲突'
            : syncStatus === 'offline'
              ? '离线'
              : syncStatus === 'error'
                ? '同步异常'
                : '云端同步';

  const sidebarContent = (
    <aside
      className="flex flex-col h-full w-[264px] shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-hairline)] safe-top safe-bottom select-none"
      aria-label="文档导航"
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg
            width="22"
            height="22"
            viewBox="0 0 128 128"
            fill="none"
            className="shrink-0"
            aria-hidden="true"
          >
            <path d="M28 64 C50 64, 50 36, 78 36 L92 36" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" />
            <path d="M28 64 L92 64" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" />
            <path d="M28 64 C50 64, 50 92, 78 92 L92 92" stroke="var(--connector)" strokeWidth="8" strokeLinecap="round" />
            <circle cx="24" cy="64" r="12" fill="var(--accent)" />
            <circle cx="96" cy="36" r="8" fill="var(--bg-sidebar)" stroke="var(--accent)" strokeWidth="6" />
            <circle cx="96" cy="64" r="8" fill="var(--accent)" />
            <circle cx="96" cy="92" r="8" fill="var(--bg-sidebar)" stroke="var(--text-muted)" strokeWidth="6" />
          </svg>
          <span className="font-serif-ink text-[18px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
            墨纲
          </span>
          <span className="text-[12px] text-[var(--text-muted)] tracking-wide">InkTree</span>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] ink-transition"
          aria-label="关闭侧栏"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Action + Search */}
      <div className="p-3 space-y-2.5 border-b border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => void createNewDocument('未命名导图')}
          className="w-full flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13.5px] font-medium ink-transition cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" />
          新建导图
        </button>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索标题或节点内容"
            className="w-full h-8 pl-8 pr-7 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] ink-transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="清空搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Navigation + List */}
      <div className="flex-1 overflow-y-auto ink-scroll px-2 py-2.5 space-y-4">
        {/* Core Filters */}
        <nav className="space-y-0.5" aria-label="快捷筛选">
          <FilterItem
            icon={<FileText className="w-4 h-4" />}
            label="全部文档"
            count={counts.all}
            active={filterMode === 'all'}
            onClick={() => setFilter('all')}
          />
          <FilterItem
            icon={<Pin className="w-4 h-4" />}
            label="已置顶"
            count={counts.pinned}
            active={filterMode === 'pinned'}
            onClick={() => setFilter('pinned')}
          />
          <FilterItem
            icon={<Trash2 className="w-4 h-4" />}
            label="回收站"
            count={counts.trash}
            active={filterMode === 'trash'}
            onClick={() => setFilter('trash')}
          />
        </nav>

        {/* Folders */}
        <div className="space-y-1">
          <div className="flex items-center justify-between px-2.5 py-0.5">
            <span className="text-[12px] font-medium text-[var(--text-muted)]">文件夹</span>
            <button
              type="button"
              onClick={() => {
                setAddingFolder(true);
                setNewFolderName('');
              }}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] ink-transition"
              title="新建文件夹"
              aria-label="新建文件夹"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
          {addingFolder && (
            <div className="px-2 flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') void handleCreateFolder();
                  if (e.key === 'Escape') setAddingFolder(false);
                }}
                placeholder="文件夹名称"
                className="flex-1 h-7 px-2 rounded bg-[var(--bg-surface)] border border-[var(--accent)] text-[13px] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCreateFolder()}
                className="p-1 rounded text-[var(--accent)] hover:bg-[var(--accent-tint)]"
                aria-label="确认创建"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="space-y-0.5">
            {activeFolders.map((folder) => {
              const count = documents.filter(
                (d) => d.deletedAt === null && d.folderId === folder.id
              ).length;
              const isRenaming = renamingFolderId === folder.id;
              if (isRenaming) {
                return (
                  <div key={folder.id} className="px-2 flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={renamingFolderText}
                      onChange={(e) => setRenamingFolderText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter') void handleRenameFolder(folder.id);
                        if (e.key === 'Escape') setRenamingFolderId(null);
                      }}
                      onBlur={() => void handleRenameFolder(folder.id)}
                      className="flex-1 h-7 px-2 rounded bg-[var(--bg-surface)] border border-[var(--accent)] text-[13px] focus:outline-none"
                    />
                  </div>
                );
              }
              const isFolderSelected =
                filterMode === 'folder' && selectedFolderId === folder.id;
              return (
                <div key={folder.id} className="group flex items-center">
                  <button
                    type="button"
                    onClick={() => setFilter('folder', folder.id)}
                    className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 h-8 rounded-md text-[13px] ink-transition cursor-pointer ${
                      isFolderSelected
                        ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-medium'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FolderIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate flex-1 text-left">{folder.name}</span>
                    <span className="text-[12px] text-[var(--text-muted)] tabular-nums hidden lg:inline lg:group-hover:hidden">
                      {count}
                    </span>
                  </button>
                  <div
                    className={`${
                      isFolderSelected || confirmDeleteFolderId === folder.id
                        ? 'flex'
                        : 'flex lg:hidden lg:group-hover:flex'
                    } items-center pr-1 gap-0.5 shrink-0`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteFolderId(null);
                        setRenamingFolderId(folder.id);
                        setRenamingFolderText(folder.name);
                      }}
                      className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      title="重命名文件夹"
                      aria-label="重命名文件夹"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    {confirmDeleteFolderId === folder.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteFolderId(null);
                          void deleteFolder(folder.id);
                        }}
                        className="px-1.5 h-5 rounded bg-[var(--semantic-danger-bg)] text-[11px] font-medium text-[var(--semantic-danger)] whitespace-nowrap cursor-pointer"
                      >
                        确认删?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => armConfirm(setConfirmDeleteFolderId, folder.id)}
                        className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer"
                        title="删除文件夹"
                        aria-label="删除文件夹"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {activeFolders.length === 0 && !addingFolder && (
              <p className="px-2.5 text-[12px] text-[var(--text-muted)]">暂无文件夹</p>
            )}
          </div>
        </div>

        {/* Document List */}
        <div className="space-y-1">
          <div className="px-2.5 py-0.5 text-[12px] font-medium text-[var(--text-muted)]">
            {filterMode === 'trash'
              ? '回收站内容'
              : filterMode === 'pinned'
                ? '置顶文档'
                : filterMode === 'folder'
                  ? activeFolders.find((f) => f.id === selectedFolderId)?.name || '文件夹'
                  : '最近导图'}
          </div>
          <div className="space-y-0.5">
            {filteredDocs.map((doc) => {
              const active = doc.id === activeDocId;
              return (
                <div
                  key={doc.id}
                  className={`group rounded-md px-2.5 py-2 ink-transition ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => selectDocument(doc.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        {doc.pinned && filterMode !== 'trash' && (
                          <Pin className="w-3 h-3 text-[var(--accent)] shrink-0" />
                        )}
                        <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                          {doc.title || '未命名导图'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[12px] text-[var(--text-muted)] tabular-nums">
                        <span>{formatShortDate(doc.updatedAt)}</span>
                        {doc.folderId && filterMode !== 'folder' && (
                          <span className="truncate max-w-[110px]">
                            {activeFolders.find((f) => f.id === doc.folderId)?.name}
                          </span>
                        )}
                      </div>
                    </button>
                  </div>

                  {/* Quick hover / active / touch actions */}
                  <div
                    className={`mt-1.5 ${
                      active || filterMode === 'trash' || confirmPurgeDocId === doc.id
                        ? 'flex'
                        : 'flex lg:hidden lg:group-hover:flex'
                    } items-center justify-between gap-1 pt-1 border-t border-[var(--border-hairline)]`}
                  >
                    {filterMode === 'trash' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmPurgeDocId(null);
                            void restoreDocument(doc.id);
                          }}
                          className="inline-flex items-center gap-1 text-[12px] text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          恢复
                        </button>
                        {confirmPurgeDocId === doc.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmPurgeDocId(null);
                              void purgeDocument(doc.id);
                            }}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--semantic-danger-bg)] text-[11.5px] font-medium text-[var(--semantic-danger)] cursor-pointer"
                          >
                            确认彻底删除?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => armConfirm(setConfirmPurgeDocId, doc.id)}
                            className="inline-flex items-center gap-1 text-[12px] text-[var(--semantic-danger)] hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            彻底删除
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => void togglePinDocument(doc.id)}
                            className={`p-1 rounded hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0 ${
                              doc.pinned ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                            }`}
                            title={doc.pinned ? '取消置顶' : '置顶'}
                            aria-label={doc.pinned ? '取消置顶' : '置顶'}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void duplicateDocument(doc.id)}
                            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                            title="创建副本"
                            aria-label="创建副本"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          {activeFolders.length > 0 && (
                            <select
                              value={doc.folderId ?? ''}
                              onChange={(e) =>
                                void moveDocumentToFolder(doc.id, e.target.value || null)
                              }
                              aria-label="移动到文件夹"
                              className="h-5 text-[11.5px] bg-transparent border border-[var(--border-hairline)] rounded px-1 text-[var(--text-secondary)] max-w-[96px] focus:outline-none focus:border-[var(--accent)]"
                            >
                              <option value="">未分类</option>
                              {activeFolders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void trashDocument(doc.id)}
                          className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-bg)] cursor-pointer shrink-0"
                          title="移入回收站"
                          aria-label="移入回收站"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredDocs.length === 0 && (
              <p className="px-2.5 py-4 text-center text-[12.5px] text-[var(--text-muted)]">
                {filterMode === 'trash' ? '回收站为空' : searchQuery ? '没有匹配的导图' : '暂无导图'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Footer Utilities */}
      <div className="p-2.5 border-t border-[var(--border-hairline)] space-y-1">
        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="w-full flex items-center gap-2 px-2.5 h-8 rounded-md text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          导入 / 导出
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            className="flex-1 flex items-center gap-2 px-2.5 h-8 rounded-md text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer min-w-0"
          >
            <Cloud
              className={`w-3.5 h-3.5 shrink-0 ${
                syncStatus === 'conflict' || syncStatus === 'error'
                  ? 'text-[var(--semantic-danger)]'
                  : syncStatus === 'synced'
                    ? 'text-[var(--accent)]'
                    : ''
              }`}
            />
            <span className="truncate">{syncLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="p-2 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
            title={resolvedTheme === 'dark' ? '切换浅色纸墨' : '切换深色夜墨'}
            aria-label="切换主题"
          >
            {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      {sidebarOpen && <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>}

      {/* Mobile & Tablet drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/35"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}

function FilterItem({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-2.5 h-8 rounded-md text-[13px] ink-transition cursor-pointer ${
        active
          ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-medium'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 text-left truncate">{label}</span>
      <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{count}</span>
    </button>
  );
}
