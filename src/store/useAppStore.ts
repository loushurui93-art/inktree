import { create } from 'zustand';
import type {
  Folder,
  MapLayout,
  MindMapDocument,
  MindNode,
  NodeImageRef,
  ResolvedTheme,
  SidebarFilterMode,
  ThemeMode,
  ViewMode,
} from '../types/document';
import type { SyncConfig, SyncConflict, SyncStatus } from '../types/sync';
import {
  cloneNodeWithFreshIds,
  collectAssetHashes,
  createDocument,
  deleteNode,
  findMatchingNodeIds,
  findNode,
  findNodePath,
  generateId,
  indentNode,
  insertChild,
  insertSiblingAfter,
  moveNodeDown,
  moveNodeUp,
  outdentNode,
  reparentNode,
  setAllCollapsed,
  toggleCollapse,
  updateNode,
} from '../core/treeOps';
import type { WorkspaceBackup } from '../core/markdownCodec';
import { base64ToBytes } from '../sync/base64';
import { processImageFile } from '../core/imageProcessor';
import {
  deleteDocumentHard,
  deleteSyncMeta,
  getAllDocuments,
  getAllFolders,
  getAllSyncMeta,
  getAsset,
  getSyncMeta,
  loadFoldersSyncMeta,
  loadLastActiveDocId,
  loadSyncConfig,
  loadThemeMode,
  markAssetSyncedRemote,
  pruneUnusedAssets,
  putAsset,
  putDocument,
  putFolder,
  putFoldersBulk,
  putSyncMeta,
  resetSyncMetaForNewRemote,
  saveFoldersSyncMeta,
  saveLastActiveDocId,
  saveSyncConfig,
  saveThemeMode,
} from '../storage/db';
import { createSeedData } from '../storage/seedData';
import {
  createSyncAdapter,
  resolveConflictAction,
  runSyncCycle,
  type SyncStorePort,
} from '../sync/syncEngine';
import { initTauriBridge } from '../tauri/bridge';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface HistoryStack {
  past: MindNode[];
  future: MindNode[];
}

const MAX_HISTORY = 80;
const DEBOUNCE_SYNC_MS = 3500;
const DEBOUNCE_SAVE_MS = 250;
const TEXT_UNDO_BURST_MS = 1200;
const POLL_INTERVAL_MS = 45_000;

let syncDebounceTimer: number | null = null;
let pollTimer: number | null = null;
let syncInFlight = false;
let syncPendingRerun = false;
let backoffMs = 0;

// Grouped typing undo burst tracker
let lastTextUndo: { docId: string; nodeId: string; timestamp: number } | null = null;

// Pending debounced IDB saves keyed by docId so rapid typing doesn't hammer IndexedDB
const pendingSaves = new Map<string, { timer: number; doc: MindMapDocument }>();

// Concurrent in-flight asset download deduplication keyed by asset hash
const inFlightAssetLoads = new Map<string, Promise<Blob | null>>();

async function flushPendingSaves(): Promise<void> {
  if (pendingSaves.size === 0) return;
  const entries = Array.from(pendingSaves.values());
  pendingSaves.clear();
  for (const entry of entries) {
    window.clearTimeout(entry.timer);
  }
  await Promise.all(entries.map((entry) => markDocDirtyAndSave(entry.doc)));
}

function scheduleDebouncedDocSave(doc: MindMapDocument, onSaved?: () => void): void {
  const existing = pendingSaves.get(doc.id);
  if (existing) {
    window.clearTimeout(existing.timer);
  }
  const timer = window.setTimeout(() => {
    pendingSaves.delete(doc.id);
    void markDocDirtyAndSave(doc).then(() => onSaved?.());
  }, DEBOUNCE_SAVE_MS);
  pendingSaves.set(doc.id, { timer, doc });
}

async function pruneOrphanAssets(docs: MindMapDocument[]): Promise<void> {
  const referenced = new Set<string>();
  for (const d of docs) {
    for (const h of collectAssetHashes(d.root)) {
      referenced.add(h);
    }
  }
  await pruneUnusedAssets(referenced);
}

const dbSyncPort: SyncStorePort = {
  getAllDocuments,
  putDocument,
  deleteDocumentHard,
  getAllFolders,
  putFoldersBulk,
  getAllSyncMeta,
  putSyncMeta,
  deleteSyncMeta,
  getFoldersSyncMeta: loadFoldersSyncMeta,
  saveFoldersSyncMeta,
  getAsset,
  markAssetSyncedRemote,
};

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyThemeToDom(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (resolved === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const meta = document.getElementById('meta-theme-color');
  if (meta) {
    meta.setAttribute('content', resolved === 'dark' ? '#161614' : '#FAF9F6');
  }
}

export interface AppState {
  initialized: boolean;
  documents: MindMapDocument[];
  folders: Folder[];
  activeDocId: string | null;
  activeView: ViewMode;
  selectedNodeId: string | null;
  editingNodeId: string | null;
  focusedNodeId: string | null;
  filterMode: SidebarFilterMode;
  selectedFolderId: string | null;
  searchQuery: string;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  syncModalOpen: boolean;
  exportModalOpen: boolean;
  lightboxAsset: NodeImageRef | null;
  syncConfig: SyncConfig;
  syncStatus: SyncStatus;
  lastSyncTime: number | null;
  syncError: string | null;
  conflicts: SyncConflict[];
  toasts: ToastItem[];
  assetVersion: number;
  historyByDoc: Record<string, HistoryStack>;
  docSearchOpen: boolean;
  docSearchQuery: string;
  docSearchMatchIds: string[];
  docSearchIndex: number;
  revealTick: number;

  // Lifecycle
  initApp: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => void;
  setActiveView: (view: ViewMode) => void;
  setSidebarOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setSyncModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setLightboxAsset: (asset: NodeImageRef | null) => void;
  setSearchQuery: (q: string) => void;
  openDocSearch: () => void;
  closeDocSearch: () => void;
  setDocSearchQuery: (q: string) => void;
  stepDocSearch: (dir: 1 | -1) => void;
  revealNode: (nodeId: string) => void;
  setFilter: (mode: SidebarFilterMode, folderId?: string | null) => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;

  // Document & folder ops
  selectDocument: (id: string) => void;
  createNewDocument: (title?: string, folderId?: string | null) => Promise<MindMapDocument>;
  importDocument: (doc: MindMapDocument) => Promise<void>;
  duplicateDocument: (id: string) => Promise<void>;
  importWorkspaceBackup: (backup: WorkspaceBackup) => Promise<void>;
  renameDocument: (id: string, title: string) => Promise<void>;
  togglePinDocument: (id: string) => Promise<void>;
  moveDocumentToFolder: (id: string, folderId: string | null) => Promise<void>;
  trashDocument: (id: string) => Promise<void>;
  restoreDocument: (id: string) => Promise<void>;
  purgeDocument: (id: string) => Promise<void>;
  setDocumentLayout: (layout: MapLayout) => Promise<void>;
  createFolder: (name: string) => Promise<Folder>;
  renameFolder: (id: string, name: string) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;

  // Node selection & editing
  setSelectedNodeId: (id: string | null) => void;
  setEditingNodeId: (id: string | null) => void;
  setFocusedNodeId: (id: string | null) => void;
  updateNodeText: (nodeId: string, text: string) => void;
  patchNode: (nodeId: string, patch: Partial<MindNode>) => void;
  addSiblingAfter: (targetId: string, text?: string) => string | null;
  addChildNode: (parentId: string, text?: string) => string | null;
  removeNode: (targetId: string) => void;
  indent: (targetId: string) => void;
  outdent: (targetId: string) => void;
  moveUp: (targetId: string) => void;
  moveDown: (targetId: string) => void;
  reparent: (sourceId: string, targetParentId: string, insertIndex?: number) => void;
  toggleNodeCollapse: (nodeId: string) => void;
  setAllNodesCollapsed: (collapsed: boolean) => void;
  attachImageToNode: (nodeId: string, file: File | Blob) => Promise<void>;
  removeImageFromNode: (nodeId: string, hash: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Sync
  saveSyncConfigAndRun: (config: SyncConfig) => Promise<void>;
  clearSyncConfig: () => Promise<void>;
  triggerSyncNow: (silent?: boolean) => Promise<void>;
  resolveConflict: (conflictId: string, choice: 'keep_remote' | 'keep_local' | 'save_as_copy') => Promise<void>;
  ensureAssetLocal: (ref: NodeImageRef) => Promise<Blob | null>;
}

function scheduleDebouncedSync(trigger: () => Promise<void>): void {
  if (syncDebounceTimer !== null) {
    window.clearTimeout(syncDebounceTimer);
  }
  syncDebounceTimer = window.setTimeout(() => {
    syncDebounceTimer = null;
    void trigger();
  }, DEBOUNCE_SYNC_MS);
}

async function markDocDirtyAndSave(doc: MindMapDocument): Promise<void> {
  await putDocument(doc);
  const existing = await getSyncMeta(doc.id);
  await putSyncMeta({
    docId: doc.id,
    lastSyncedRemoteVersion: existing?.lastSyncedRemoteVersion ?? null,
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    localDirty: true,
    localPurged: false,
  });
}

async function markFoldersDirty(): Promise<void> {
  const existing = await loadFoldersSyncMeta();
  await saveFoldersSyncMeta({ ...existing, localDirty: true });
}

export const useAppStore = create<AppState>((set, get) => {
  const applyRootMutation = (
    mutator: (root: MindNode) => { root: MindNode; selectId?: string | null; editId?: string | null },
    options?: {
      recordHistory?: boolean;
      syncTitleFromRoot?: boolean;
      debounceSave?: boolean;
    }
  ) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc || doc.deletedAt !== null) return;

    const result = mutator(doc.root);
    if (result.root === doc.root) return;

    const recordHistory = options?.recordHistory !== false;
    const prevStack = state.historyByDoc[doc.id] ?? { past: [], future: [] };
    const nextStack: HistoryStack = recordHistory
      ? {
          past: [...prevStack.past.slice(-(MAX_HISTORY - 1)), doc.root],
          future: [],
        }
      : prevStack;

    const updatedDoc: MindMapDocument = {
      ...doc,
      root: result.root,
      title: options?.syncTitleFromRoot ? result.root.text || doc.title : doc.title,
      updatedAt: Date.now(),
    };

    set((s) => ({
      documents: s.documents.map((d) => (d.id === doc.id ? updatedDoc : d)),
      historyByDoc: recordHistory ? { ...s.historyByDoc, [doc.id]: nextStack } : s.historyByDoc,
      selectedNodeId: result.selectId !== undefined ? result.selectId : s.selectedNodeId,
      editingNodeId: result.editId !== undefined ? result.editId : s.editingNodeId,
    }));

    const afterSave = () => {
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    };

    if (options?.debounceSave) {
      scheduleDebouncedDocSave(updatedDoc, afterSave);
    } else {
      const pending = pendingSaves.get(updatedDoc.id);
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingSaves.delete(updatedDoc.id);
      }
      void markDocDirtyAndSave(updatedDoc).then(afterSave);
    }
  };

  return {
    initialized: false,
    documents: [],
    folders: [],
    activeDocId: null,
    activeView: 'outline',
    selectedNodeId: null,
    editingNodeId: null,
    focusedNodeId: null,
    filterMode: 'all',
    selectedFolderId: null,
    searchQuery: '',
    themeMode: 'system',
    resolvedTheme: 'light',
    sidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
    inspectorOpen: false,
    syncModalOpen: false,
    exportModalOpen: false,
    lightboxAsset: null,
    syncConfig: { provider: 'none' },
    syncStatus: 'unconfigured',
    lastSyncTime: null,
    syncError: null,
    conflicts: [],
    toasts: [],
    assetVersion: 0,
    historyByDoc: {},
    docSearchOpen: false,
    docSearchQuery: '',
    docSearchMatchIds: [],
    docSearchIndex: 0,
    revealTick: 0,

    initApp: async () => {
      if (get().initialized) return;

      await initTauriBridge();

      const [themeMode, syncConfig, lastActiveDocId] = await Promise.all([
        loadThemeMode(),
        loadSyncConfig(),
        loadLastActiveDocId(),
      ]);
      const resolved = resolveTheme(themeMode);
      applyThemeToDom(resolved);

      let [docs, folders] = await Promise.all([getAllDocuments(), getAllFolders()]);

      if (docs.length === 0) {
        const seed = createSeedData();
        folders = seed.folders;
        docs = seed.documents;
        await putFoldersBulk(folders);
        for (const d of docs) {
          await putDocument(d);
        }
      }

      const activeDocs = docs.filter((d) => d.deletedAt === null);
      const initialActive =
        (lastActiveDocId && activeDocs.find((d) => d.id === lastActiveDocId)?.id) ||
        activeDocs.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)[0]
          ?.id ||
        null;

      const initialDoc = docs.find((d) => d.id === initialActive);
      const initialStatus: SyncStatus =
        syncConfig.provider === 'none'
          ? 'unconfigured'
          : typeof navigator !== 'undefined' && !navigator.onLine
            ? 'offline'
            : 'idle';

      set({
        initialized: true,
        documents: docs,
        folders,
        activeDocId: initialActive,
        selectedNodeId: initialDoc?.root.id ?? null,
        themeMode,
        resolvedTheme: resolved,
        syncConfig,
        syncStatus: initialStatus,
      });

      // Listen for system theme changes
      if (typeof window !== 'undefined') {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        mq.addEventListener('change', () => {
          if (get().themeMode === 'system') {
            const next = resolveTheme('system');
            applyThemeToDom(next);
            set({ resolvedTheme: next });
          }
        });

        window.addEventListener('online', () => {
          set((s) => ({ assetVersion: s.assetVersion + 1 }));
          if (get().syncConfig.provider !== 'none') {
            void get().triggerSyncNow(true);
          }
        });
        window.addEventListener('beforeunload', (e) => {
          void flushPendingSaves();
          const hasPendingSync =
            get().syncConfig.provider !== 'none' &&
            (get().syncStatus === 'syncing' || syncDebounceTimer !== null || pendingSaves.size > 0);
          if (hasPendingSync) {
            e.preventDefault();
            e.returnValue = '';
          }
        });
        window.addEventListener('offline', () => {
          if (get().syncConfig.provider !== 'none') {
            set({ syncStatus: 'offline' });
          }
        });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') {
            void flushPendingSaves();
          } else if (document.visibilityState === 'visible' && get().syncConfig.provider !== 'none') {
            void get().triggerSyncNow(true);
          }
        });
        window.addEventListener('pagehide', () => {
          void flushPendingSaves();
        });

        // Initial silent background sync if configured
        if (syncConfig.provider !== 'none' && navigator.onLine) {
          void get().triggerSyncNow(true);
        }

        // Polite foreground polling (backs off automatically on rate limit)
        if (pollTimer !== null) window.clearInterval(pollTimer);
        pollTimer = window.setInterval(() => {
          if (document.visibilityState === 'visible' && get().syncConfig.provider !== 'none') {
            if (backoffMs > 0) {
              backoffMs = Math.max(0, backoffMs - POLL_INTERVAL_MS);
              return;
            }
            void get().triggerSyncNow(true);
          }
        }, POLL_INTERVAL_MS);
      }
    },

    setThemeMode: (mode) => {
      const resolved = resolveTheme(mode);
      applyThemeToDom(resolved);
      set({ themeMode: mode, resolvedTheme: resolved });
      void saveThemeMode(mode);
    },

    setActiveView: (view) => set({ activeView: view, editingNodeId: null }),
    setSidebarOpen: (open) => set({ sidebarOpen: open }),
    setInspectorOpen: (open) => set({ inspectorOpen: open }),
    setSyncModalOpen: (open) => set({ syncModalOpen: open }),
    setExportModalOpen: (open) => set({ exportModalOpen: open }),
    setLightboxAsset: (asset) => set({ lightboxAsset: asset }),
    setSearchQuery: (q) => set({ searchQuery: q }),
    openDocSearch: () => set({ docSearchOpen: true }),
    closeDocSearch: () =>
      set({ docSearchOpen: false, docSearchQuery: '', docSearchMatchIds: [], docSearchIndex: 0 }),
    setDocSearchQuery: (q) => {
      const state = get();
      const doc = state.documents.find((d) => d.id === state.activeDocId && d.deletedAt === null);
      if (!doc || !q.trim()) {
        set({ docSearchQuery: q, docSearchMatchIds: [], docSearchIndex: 0 });
        return;
      }
      const matchIds = findMatchingNodeIds(doc.root, q);
      set({ docSearchQuery: q, docSearchMatchIds: matchIds, docSearchIndex: 0 });
      if (matchIds.length > 0) {
        get().revealNode(matchIds[0]);
      }
    },
    stepDocSearch: (dir) => {
      const { docSearchMatchIds, docSearchIndex } = get();
      if (docSearchMatchIds.length === 0) return;
      const nextIdx =
        (docSearchIndex + dir + docSearchMatchIds.length) % docSearchMatchIds.length;
      set({ docSearchIndex: nextIdx });
      get().revealNode(docSearchMatchIds[nextIdx]);
    },
    revealNode: (nodeId) => {
      const state = get();
      const doc = state.documents.find((d) => d.id === state.activeDocId && d.deletedAt === null);
      if (!doc) return;
      const path = findNodePath(doc.root, nodeId);
      if (path.length === 0) return;

      // Expand any collapsed ancestors (UI-only reveal, does not pollute undo history or mark dirty)
      const ancestorsToExpand = path.slice(0, -1).filter((n) => n.collapsed);
      let nextDocs = state.documents;
      if (ancestorsToExpand.length > 0) {
        let nextRoot = doc.root;
        for (const anc of ancestorsToExpand) {
          nextRoot = updateNode(nextRoot, anc.id, (n) => ({ ...n, collapsed: false }));
        }
        nextDocs = state.documents.map((d) => (d.id === doc.id ? { ...d, root: nextRoot } : d));
      }

      const insideFocused =
        !state.focusedNodeId || path.some((n) => n.id === state.focusedNodeId);

      set({
        documents: nextDocs,
        focusedNodeId: insideFocused ? state.focusedNodeId : null,
        selectedNodeId: nodeId,
        revealTick: state.revealTick + 1,
      });
    },
    setFilter: (mode, folderId = null) => set({ filterMode: mode, selectedFolderId: folderId }),

    pushToast: (message, tone = 'info') => {
      const id = generateId('toast');
      set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }));
      window.setTimeout(() => get().dismissToast(id), 3200);
    },

    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    selectDocument: (id) => {
      void flushPendingSaves();
      lastTextUndo = null;
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      set({
        activeDocId: id,
        selectedNodeId: doc.root.id,
        editingNodeId: null,
        focusedNodeId: null,
        inspectorOpen: false,
        docSearchOpen: false,
        docSearchQuery: '',
        docSearchMatchIds: [],
        docSearchIndex: 0,
        sidebarOpen: typeof window !== 'undefined' && window.innerWidth >= 1024 ? get().sidebarOpen : false,
      });
      void saveLastActiveDocId(id);
    },

    createNewDocument: async (title = '未命名导图', folderId) => {
      const targetFolder =
        folderId !== undefined
          ? folderId
          : get().filterMode === 'folder'
            ? get().selectedFolderId
            : null;
      const doc = createDocument(title, targetFolder);
      await markDocDirtyAndSave(doc);
      set((s) => ({
        documents: [doc, ...s.documents],
        activeDocId: doc.id,
        selectedNodeId: doc.root.children[0]?.id ?? doc.root.id,
        editingNodeId: doc.root.children[0]?.id ?? null,
        focusedNodeId: null,
        filterMode: s.filterMode === 'trash' ? 'all' : s.filterMode,
        sidebarOpen: typeof window !== 'undefined' && window.innerWidth >= 1024 ? s.sidebarOpen : false,
      }));
      void saveLastActiveDocId(doc.id);
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
      return doc;
    },

    importDocument: async (doc) => {
      const existingIds = new Set(get().documents.map((d) => d.id));
      const safeId = !doc.id || existingIds.has(doc.id) ? generateId('doc') : doc.id;
      const cleanDoc: MindMapDocument = {
        ...doc,
        id: safeId,
        updatedAt: Date.now(),
        deletedAt: null,
      };
      await markDocDirtyAndSave(cleanDoc);
      set((s) => ({
        documents: [cleanDoc, ...s.documents],
        activeDocId: cleanDoc.id,
        selectedNodeId: cleanDoc.root.id,
        focusedNodeId: null,
        filterMode: 'all',
        exportModalOpen: false,
      }));
      void saveLastActiveDocId(cleanDoc.id);
      get().pushToast(`已导入「${cleanDoc.title}」`, 'success');
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    duplicateDocument: async (id) => {
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      const now = Date.now();
      const baseTitle = doc.title || doc.root.text || '未命名导图';
      const copyTitle = `${baseTitle}（副本）`;
      const clonedRoot = cloneNodeWithFreshIds(doc.root, true);
      clonedRoot.text = copyTitle;
      const copyDoc: MindMapDocument = {
        ...doc,
        id: generateId('doc'),
        title: copyTitle,
        pinned: false,
        root: clonedRoot,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await markDocDirtyAndSave(copyDoc);
      set((s) => ({
        documents: [copyDoc, ...s.documents],
        activeDocId: copyDoc.id,
        selectedNodeId: copyDoc.root.id,
        focusedNodeId: null,
        filterMode: s.filterMode === 'trash' ? 'all' : s.filterMode,
      }));
      void saveLastActiveDocId(copyDoc.id);
      get().pushToast(`已创建副本「${copyTitle}」`, 'success');
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    importWorkspaceBackup: async (backup) => {
      const mergedFoldersMap = new Map<string, Folder>();
      for (const f of get().folders) mergedFoldersMap.set(f.id, f);
      let importedFoldersCount = 0;
      for (const f of backup.folders) {
        const existing = mergedFoldersMap.get(f.id);
        if (!existing || f.updatedAt >= existing.updatedAt) {
          mergedFoldersMap.set(f.id, f);
          importedFoldersCount += 1;
        }
      }
      const mergedFolders = Array.from(mergedFoldersMap.values()).sort(
        (a, b) => a.createdAt - b.createdAt
      );
      await putFoldersBulk(mergedFolders);
      if (importedFoldersCount > 0) await markFoldersDirty();

      const mergedDocsMap = new Map<string, MindMapDocument>();
      for (const d of get().documents) mergedDocsMap.set(d.id, d);
      let importedDocsCount = 0;
      for (const d of backup.documents) {
        const existing = mergedDocsMap.get(d.id);
        if (!existing || d.updatedAt >= existing.updatedAt) {
          const cleanDoc: MindMapDocument = {
            ...d,
            updatedAt: Math.max(d.updatedAt, Date.now()),
          };
          await markDocDirtyAndSave(cleanDoc);
          mergedDocsMap.set(cleanDoc.id, cleanDoc);
          importedDocsCount += 1;
        }
      }
      const mergedDocs = Array.from(mergedDocsMap.values());
      const firstActive = mergedDocs.find((d) => d.deletedAt === null) ?? null;

      let restoredAssetsCount = 0;
      if (Array.isArray(backup.assets) && backup.assets.length > 0) {
        for (const a of backup.assets) {
          try {
            const bytes = base64ToBytes(a.dataBase64);
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            const blob = new Blob([copy], { type: a.mimeType || 'image/webp' });
            await putAsset({
              hash: a.hash,
              mimeType: a.mimeType || 'image/webp',
              blob,
              width: a.width,
              height: a.height,
            });
            restoredAssetsCount += 1;
          } catch {
            // Skip malformed embedded asset
          }
        }
      }

      set((s) => ({
        folders: mergedFolders,
        documents: mergedDocs,
        activeDocId:
          s.activeDocId && mergedDocs.some((d) => d.id === s.activeDocId && d.deletedAt === null)
            ? s.activeDocId
            : firstActive?.id ?? null,
        selectedNodeId: firstActive?.root.id ?? s.selectedNodeId,
        assetVersion: restoredAssetsCount > 0 ? s.assetVersion + 1 : s.assetVersion,
        exportModalOpen: false,
      }));
      get().pushToast(
        restoredAssetsCount > 0
          ? `已导入全库备份：${importedDocsCount} 篇导图、${importedFoldersCount} 个文件夹、${restoredAssetsCount} 张图片`
          : `已导入全库备份：${importedDocsCount} 篇导图、${importedFoldersCount} 个文件夹`,
        'success'
      );
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    renameDocument: async (id, title) => {
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      const safeTitle = title.trim() || '未命名导图';
      if (doc.title === safeTitle && doc.root.text === safeTitle) return;
      const updated: MindMapDocument = {
        ...doc,
        title: safeTitle,
        root: { ...doc.root, text: safeTitle },
        updatedAt: Date.now(),
      };
      set((s) => ({ documents: s.documents.map((d) => (d.id === id ? updated : d)) }));
      await markDocDirtyAndSave(updated);
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    togglePinDocument: async (id) => {
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      const updated: MindMapDocument = { ...doc, pinned: !doc.pinned, updatedAt: Date.now() };
      set((s) => ({ documents: s.documents.map((d) => (d.id === id ? updated : d)) }));
      await markDocDirtyAndSave(updated);
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    moveDocumentToFolder: async (id, folderId) => {
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      const updated: MindMapDocument = { ...doc, folderId, updatedAt: Date.now() };
      set((s) => ({ documents: s.documents.map((d) => (d.id === id ? updated : d)) }));
      await markDocDirtyAndSave(updated);
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    trashDocument: async (id) => {
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      const updated: MindMapDocument = { ...doc, deletedAt: Date.now(), updatedAt: Date.now() };
      const remaining = get().documents.filter((d) => d.id !== id && d.deletedAt === null);
      const nextActive = get().activeDocId === id ? remaining[0]?.id ?? null : get().activeDocId;
      set((s) => ({
        documents: s.documents.map((d) => (d.id === id ? updated : d)),
        activeDocId: nextActive,
        selectedNodeId: nextActive ? get().documents.find((d) => d.id === nextActive)?.root.id ?? null : null,
        focusedNodeId: null,
        inspectorOpen: get().activeDocId === id ? false : s.inspectorOpen,
      }));
      await markDocDirtyAndSave(updated);
      get().pushToast('已移入回收站', 'info');
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    restoreDocument: async (id) => {
      const doc = get().documents.find((d) => d.id === id);
      if (!doc) return;
      const updated: MindMapDocument = { ...doc, deletedAt: null, updatedAt: Date.now() };
      set((s) => ({
        documents: s.documents.map((d) => (d.id === id ? updated : d)),
        activeDocId: id,
        selectedNodeId: updated.root.id,
        filterMode: 'all',
      }));
      await markDocDirtyAndSave(updated);
      get().pushToast('已恢复导图', 'success');
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    purgeDocument: async (id) => {
      await deleteDocumentHard(id);
      const existingMeta = await getSyncMeta(id);
      if (existingMeta?.lastSyncedRemoteVersion) {
        await putSyncMeta({
          docId: id,
          lastSyncedRemoteVersion: existingMeta.lastSyncedRemoteVersion,
          lastSyncedAt: existingMeta.lastSyncedAt,
          localDirty: true,
          localPurged: true,
        });
      } else {
        await deleteSyncMeta(id);
      }
      const remainingDocs = get().documents.filter((d) => d.id !== id);
      set((s) => ({
        documents: remainingDocs,
        activeDocId: s.activeDocId === id ? null : s.activeDocId,
      }));
      void pruneOrphanAssets(remainingDocs);
      get().pushToast('已永久删除', 'info');
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    setDocumentLayout: async (layout) => {
      const doc = get().documents.find((d) => d.id === get().activeDocId);
      if (!doc || doc.layout === layout) return;
      const updated: MindMapDocument = { ...doc, layout, updatedAt: Date.now() };
      set((s) => ({ documents: s.documents.map((d) => (d.id === doc.id ? updated : d)) }));
      await markDocDirtyAndSave(updated);
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    createFolder: async (name) => {
      const now = Date.now();
      const folder: Folder = {
        id: generateId('fld'),
        name: name.trim() || '新建文件夹',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await putFolder(folder);
      await markFoldersDirty();
      set((s) => ({ folders: [...s.folders, folder] }));
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
      return folder;
    },

    renameFolder: async (id, name) => {
      const folder = get().folders.find((f) => f.id === id);
      if (!folder) return;
      const updated: Folder = { ...folder, name: name.trim() || folder.name, updatedAt: Date.now() };
      await putFolder(updated);
      await markFoldersDirty();
      set((s) => ({ folders: s.folders.map((f) => (f.id === id ? updated : f)) }));
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    deleteFolder: async (id) => {
      const folder = get().folders.find((f) => f.id === id);
      if (!folder) return;
      const updatedFolder: Folder = { ...folder, deletedAt: Date.now(), updatedAt: Date.now() };
      await putFolder(updatedFolder);
      await markFoldersDirty();

      const docsToUpdate = get().documents.filter((d) => d.folderId === id);
      for (const d of docsToUpdate) {
        await markDocDirtyAndSave({ ...d, folderId: null, updatedAt: Date.now() });
      }
      set((s) => ({
        folders: s.folders.map((f) => (f.id === id ? updatedFolder : f)),
        documents: s.documents.map((d) => (d.folderId === id ? { ...d, folderId: null } : d)),
        filterMode: s.selectedFolderId === id ? 'all' : s.filterMode,
        selectedFolderId: s.selectedFolderId === id ? null : s.selectedFolderId,
      }));
      if (get().syncConfig.provider !== 'none') {
        scheduleDebouncedSync(() => get().triggerSyncNow(true));
      }
    },

    setSelectedNodeId: (id) => set({ selectedNodeId: id }),
    setEditingNodeId: (id) => set({ editingNodeId: id }),
    setFocusedNodeId: (id) => set({ focusedNodeId: id }),

    updateNodeText: (nodeId, text) => {
      const activeDoc = get().documents.find((d) => d.id === get().activeDocId);
      if (!activeDoc) return;
      const isRoot = activeDoc.root.id === nodeId;
      const now = Date.now();
      const shouldRecordUndo =
        !lastTextUndo ||
        lastTextUndo.docId !== activeDoc.id ||
        lastTextUndo.nodeId !== nodeId ||
        now - lastTextUndo.timestamp > TEXT_UNDO_BURST_MS;
      lastTextUndo = { docId: activeDoc.id, nodeId, timestamp: now };

      applyRootMutation(
        (root) => ({
          root: updateNode(root, nodeId, (node) => (node.text === text ? node : { ...node, text })),
        }),
        { recordHistory: shouldRecordUndo, syncTitleFromRoot: isRoot, debounceSave: true }
      );
    },

    patchNode: (nodeId, patch) => {
      applyRootMutation((root) => ({
        root: updateNode(root, nodeId, (node) => ({ ...node, ...patch })),
      }));
    },

    addSiblingAfter: (targetId, text = '') => {
      let createdId: string | null = null;
      applyRootMutation((root) => {
        const res = insertSiblingAfter(root, targetId, text);
        createdId = res.newNodeId;
        return { root: res.root, selectId: res.newNodeId, editId: res.newNodeId };
      });
      return createdId;
    },

    addChildNode: (parentId, text = '') => {
      let createdId: string | null = null;
      applyRootMutation((root) => {
        const res = insertChild(root, parentId, text);
        createdId = res.newNodeId;
        return { root: res.root, selectId: res.newNodeId, editId: res.newNodeId };
      });
      return createdId;
    },

    removeNode: (targetId) => {
      applyRootMutation((root) => {
        const res = deleteNode(root, targetId);
        return { root: res.root, selectId: res.nextFocusId, editId: null };
      });
    },

    indent: (targetId) => {
      applyRootMutation((root) => ({
        root: indentNode(root, targetId),
        selectId: targetId,
      }));
    },

    outdent: (targetId) => {
      applyRootMutation((root) => ({
        root: outdentNode(root, targetId),
        selectId: targetId,
      }));
    },

    moveUp: (targetId) => {
      applyRootMutation((root) => ({
        root: moveNodeUp(root, targetId),
        selectId: targetId,
      }));
    },

    moveDown: (targetId) => {
      applyRootMutation((root) => ({
        root: moveNodeDown(root, targetId),
        selectId: targetId,
      }));
    },

    reparent: (sourceId, targetParentId, insertIndex) => {
      applyRootMutation((root) => ({
        root: reparentNode(root, sourceId, targetParentId, insertIndex),
        selectId: sourceId,
      }));
    },

    toggleNodeCollapse: (nodeId) => {
      applyRootMutation((root) => ({ root: toggleCollapse(root, nodeId) }), { recordHistory: false });
    },

    setAllNodesCollapsed: (collapsed) => {
      applyRootMutation((root) => ({ root: setAllCollapsed(root, collapsed) }), {
        recordHistory: false,
      });
    },

    attachImageToNode: async (nodeId, file) => {
      try {
        const processed = await processImageFile(file);
        await putAsset({
          hash: processed.hash,
          mimeType: processed.mimeType,
          blob: processed.blob,
          width: processed.width,
          height: processed.height,
        });
        const ref: NodeImageRef = {
          hash: processed.hash,
          width: processed.width,
          height: processed.height,
          mimeType: processed.mimeType,
        };
        applyRootMutation((root) => ({
          root: updateNode(root, nodeId, (node) => ({
            ...node,
            images: [...(node.images ?? []), ref],
          })),
        }));
        set((s) => ({ assetVersion: s.assetVersion + 1 }));
        get().pushToast('已添加压缩插图', 'success');
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '添加图片失败', 'error');
      }
    },

    removeImageFromNode: (nodeId, hash) => {
      applyRootMutation((root) => ({
        root: updateNode(root, nodeId, (node) => ({
          ...node,
          images: (node.images ?? []).filter((img) => img.hash !== hash),
        })),
      }));
      void pruneOrphanAssets(get().documents);
    },

    undo: () => {
      lastTextUndo = null;
      const state = get();
      const doc = state.documents.find((d) => d.id === state.activeDocId);
      if (!doc) return;
      const stack = state.historyByDoc[doc.id];
      if (!stack || stack.past.length === 0) return;
      const prevRoot = stack.past[stack.past.length - 1];
      const updatedDoc: MindMapDocument = {
        ...doc,
        root: prevRoot,
        title: prevRoot.text || doc.title,
        updatedAt: Date.now(),
      };
      set((s) => ({
        documents: s.documents.map((d) => (d.id === doc.id ? updatedDoc : d)),
        historyByDoc: {
          ...s.historyByDoc,
          [doc.id]: {
            past: stack.past.slice(0, -1),
            future: [doc.root, ...stack.future.slice(0, MAX_HISTORY - 1)],
          },
        },
        selectedNodeId: findNode(prevRoot, s.selectedNodeId ?? '') ? s.selectedNodeId : prevRoot.id,
        focusedNodeId: s.focusedNodeId && findNode(prevRoot, s.focusedNodeId) ? s.focusedNodeId : null,
      }));
      void markDocDirtyAndSave(updatedDoc).then(() => {
        if (get().syncConfig.provider !== 'none') {
          scheduleDebouncedSync(() => get().triggerSyncNow(true));
        }
      });
    },

    redo: () => {
      lastTextUndo = null;
      const state = get();
      const doc = state.documents.find((d) => d.id === state.activeDocId);
      if (!doc) return;
      const stack = state.historyByDoc[doc.id];
      if (!stack || stack.future.length === 0) return;
      const nextRoot = stack.future[0];
      const updatedDoc: MindMapDocument = {
        ...doc,
        root: nextRoot,
        title: nextRoot.text || doc.title,
        updatedAt: Date.now(),
      };
      set((s) => ({
        documents: s.documents.map((d) => (d.id === doc.id ? updatedDoc : d)),
        historyByDoc: {
          ...s.historyByDoc,
          [doc.id]: {
            past: [...stack.past.slice(-(MAX_HISTORY - 1)), doc.root],
            future: stack.future.slice(1),
          },
        },
        selectedNodeId: findNode(nextRoot, s.selectedNodeId ?? '') ? s.selectedNodeId : nextRoot.id,
        focusedNodeId: s.focusedNodeId && findNode(nextRoot, s.focusedNodeId) ? s.focusedNodeId : null,
      }));
      void markDocDirtyAndSave(updatedDoc).then(() => {
        if (get().syncConfig.provider !== 'none') {
          scheduleDebouncedSync(() => get().triggerSyncNow(true));
        }
      });
    },

    canUndo: () => {
      const docId = get().activeDocId;
      return Boolean(docId && (get().historyByDoc[docId]?.past.length ?? 0) > 0);
    },

    canRedo: () => {
      const docId = get().activeDocId;
      return Boolean(docId && (get().historyByDoc[docId]?.future.length ?? 0) > 0);
    },

    saveSyncConfigAndRun: async (config) => {
      await flushPendingSaves();
      const prevAdapter = createSyncAdapter(get().syncConfig);
      const nextAdapter = createSyncAdapter(config);
      if (nextAdapter && prevAdapter?.remoteKey !== nextAdapter.remoteKey) {
        await resetSyncMetaForNewRemote(nextAdapter.remoteKey);
      }
      await saveSyncConfig(config);
      backoffMs = 0;
      set({
        syncConfig: config,
        syncStatus: config.provider === 'none' ? 'unconfigured' : 'idle',
        syncError: null,
        syncModalOpen: false,
      });
      if (config.provider !== 'none') {
        await get().triggerSyncNow(false);
      }
    },

    clearSyncConfig: async () => {
      const cfg: SyncConfig = { provider: 'none' };
      await saveSyncConfig(cfg);
      backoffMs = 0;
      set({
        syncConfig: cfg,
        syncStatus: 'unconfigured',
        syncError: null,
        conflicts: [],
      });
      get().pushToast('已清除本地云端凭据', 'info');
    },

    triggerSyncNow: async (silent = false) => {
      const { syncConfig } = get();
      if (syncConfig.provider === 'none') {
        set({ syncStatus: 'unconfigured' });
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        set({ syncStatus: 'offline' });
        return;
      }
      if (syncInFlight) {
        syncPendingRerun = true;
        return;
      }
      syncInFlight = true;
      set({ syncStatus: 'syncing', syncError: null });

      try {
        await flushPendingSaves();
        const adapter = createSyncAdapter(syncConfig);
        if (!adapter) {
          set({ syncStatus: 'unconfigured' });
          return;
        }
        const res = await runSyncCycle(adapter, dbSyncPort);
        const [freshDocs, freshFolders] = await Promise.all([getAllDocuments(), getAllFolders()]);

        const activeId = get().activeDocId;
        const activeDoc = freshDocs.find((d) => d.id === activeId && d.deletedAt === null) ?? null;
        const fallbackDoc = freshDocs.find((d) => d.deletedAt === null) ?? null;
        const nextActiveDoc = activeDoc ?? fallbackDoc;
        const nextActive = nextActiveDoc?.id ?? null;

        const prevSelected = get().selectedNodeId;
        const prevFocused = get().focusedNodeId;
        const nextSelected =
          nextActiveDoc && prevSelected && findNode(nextActiveDoc.root, prevSelected)
            ? prevSelected
            : nextActiveDoc?.root.id ?? null;
        const nextFocused =
          nextActiveDoc && prevFocused && findNode(nextActiveDoc.root, prevFocused)
            ? prevFocused
            : null;

        if (res.rateLimitedRetryMs) {
          backoffMs = res.rateLimitedRetryMs;
          set({
            documents: freshDocs,
            folders: freshFolders,
            activeDocId: nextActive,
            selectedNodeId: nextSelected,
            focusedNodeId: nextFocused,
            syncStatus: 'error',
            syncError: '触发云端请求频率限制，已自动放慢轮询',
          });
          return;
        }

        backoffMs = 0;
        const partialError = res.errors.length > 0 ? res.errors[0] : null;
        set({
          documents: freshDocs,
          folders: freshFolders,
          activeDocId: nextActive,
          selectedNodeId: nextSelected,
          focusedNodeId: nextFocused,
          conflicts: res.conflicts,
          lastSyncTime: Date.now(),
          syncStatus: res.conflicts.length > 0 ? 'conflict' : partialError ? 'error' : 'synced',
          syncError: partialError,
        });

        if (!silent) {
          if (res.conflicts.length > 0) {
            get().pushToast(`发现 ${res.conflicts.length} 处同步冲突，请选择保留版本`, 'info');
          } else if (partialError) {
            get().pushToast(`部分导图同步异常：${partialError}`, 'error');
          } else {
            get().pushToast('云端同步完成', 'success');
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '同步失败';
        set({ syncStatus: 'error', syncError: message });
        if (!silent) {
          get().pushToast(message, 'error');
        }
      } finally {
        syncInFlight = false;
        if (syncPendingRerun) {
          syncPendingRerun = false;
          scheduleDebouncedSync(() => get().triggerSyncNow(true));
        }
      }
    },

    resolveConflict: async (conflictId, choice) => {
      const conflict = get().conflicts.find((c) => c.id === conflictId);
      const adapter = createSyncAdapter(get().syncConfig);
      if (!conflict || !adapter) return;
      try {
        await resolveConflictAction(adapter, dbSyncPort, conflict, choice);
        const freshDocs = await getAllDocuments();
        const remaining = get().conflicts.filter((c) => c.id !== conflictId);
        set({
          documents: freshDocs,
          conflicts: remaining,
          syncStatus: remaining.length > 0 ? 'conflict' : 'synced',
          lastSyncTime: Date.now(),
        });
        get().pushToast('冲突已解决', 'success');
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '解决冲突失败', 'error');
      }
    },

    ensureAssetLocal: async (ref) => {
      const existing = await getAsset(ref.hash);
      if (existing) return existing.blob;

      const inFlight = inFlightAssetLoads.get(ref.hash);
      if (inFlight) return inFlight;

      const adapter = createSyncAdapter(get().syncConfig);
      if (!adapter) return null;

      const task = (async (): Promise<Blob | null> => {
        try {
          const bytes = await adapter.readAsset(ref.hash, ref.mimeType);
          if (!bytes) return null;
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const blob = new Blob([copy], { type: ref.mimeType || 'image/webp' });
          await putAsset({
            hash: ref.hash,
            mimeType: ref.mimeType || 'image/webp',
            blob,
            width: ref.width,
            height: ref.height,
            syncedRemotes: [adapter.remoteKey],
          });
          set((s) => ({ assetVersion: s.assetVersion + 1 }));
          return blob;
        } catch {
          return null;
        } finally {
          inFlightAssetLoads.delete(ref.hash);
        }
      })();

      inFlightAssetLoads.set(ref.hash, task);
      return task;
    },
  };
});
