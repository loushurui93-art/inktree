import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Folder, MindMapDocument, StoredAsset, ThemeMode } from '../types/document';
import type { FoldersSyncMeta, SyncConfig, SyncMetaRecord } from '../types/sync';
import { isTauriRuntime, loadNativeSyncConfig, saveNativeSyncConfig } from '../tauri/bridge';

interface InkTreeDB extends DBSchema {
  documents: {
    key: string;
    value: MindMapDocument;
  };
  folders: {
    key: string;
    value: Folder;
  };
  assets: {
    key: string;
    value: StoredAsset;
  };
  syncMeta: {
    key: string;
    value: SyncMetaRecord;
  };
  kv: {
    key: string;
    value: { key: string; value: unknown };
  };
}

const DB_NAME = 'inktree_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<InkTreeDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<InkTreeDB>> {
  if (!dbPromise) {
    dbPromise = openDB<InkTreeDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('documents')) {
          db.createObjectStore('documents', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('folders')) {
          db.createObjectStore('folders', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('assets')) {
          db.createObjectStore('assets', { keyPath: 'hash' });
        }
        if (!db.objectStoreNames.contains('syncMeta')) {
          db.createObjectStore('syncMeta', { keyPath: 'docId' });
        }
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllDocuments(): Promise<MindMapDocument[]> {
  const db = await getDb();
  return db.getAll('documents');
}

export async function getDocumentById(id: string): Promise<MindMapDocument | undefined> {
  const db = await getDb();
  return db.get('documents', id);
}

export async function putDocument(doc: MindMapDocument): Promise<void> {
  const db = await getDb();
  await db.put('documents', doc);
}

export async function deleteDocumentHard(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('documents', id);
}

export async function getAllFolders(): Promise<Folder[]> {
  const db = await getDb();
  return db.getAll('folders');
}

export async function putFolder(folder: Folder): Promise<void> {
  const db = await getDb();
  await db.put('folders', folder);
}

export async function putFoldersBulk(folders: Folder[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('folders', 'readwrite');
  for (const f of folders) {
    await tx.store.put(f);
  }
  await tx.done;
}

export async function getAllAssets(): Promise<StoredAsset[]> {
  const db = await getDb();
  return db.getAll('assets');
}

export async function getAsset(hash: string): Promise<StoredAsset | undefined> {
  const db = await getDb();
  return db.get('assets', hash);
}

export async function putAsset(asset: StoredAsset): Promise<void> {
  const db = await getDb();
  await db.put('assets', asset);
}

export async function markAssetSyncedRemote(hash: string, remoteKey: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('assets', hash);
  if (!existing) return;
  const list = new Set(existing.syncedRemotes ?? []);
  list.add(remoteKey);
  await db.put('assets', { ...existing, syncedRemotes: Array.from(list) });
}

export async function pruneUnusedAssets(referencedHashes: Set<string>): Promise<number> {
  const db = await getDb();
  const keys = await db.getAllKeys('assets');
  let removed = 0;
  const tx = db.transaction('assets', 'readwrite');
  for (const key of keys) {
    if (!referencedHashes.has(key)) {
      await tx.store.delete(key);
      removed += 1;
    }
  }
  await tx.done;
  return removed;
}

export async function resetSyncMetaForNewRemote(newRemoteKey: string): Promise<void> {
  const db = await getDb();
  const metas = await db.getAll('syncMeta');
  const tx = db.transaction('syncMeta', 'readwrite');
  for (const meta of metas) {
    if (meta.remoteKey !== newRemoteKey) {
      await tx.store.put({
        docId: meta.docId,
        remoteKey: newRemoteKey,
        lastSyncedRemoteVersion: null,
        lastSyncedAt: null,
        localDirty: true,
        localPurged: false,
      });
    }
  }
  await tx.done;
  const fMeta = await loadFoldersSyncMeta();
  if (fMeta.remoteKey !== newRemoteKey) {
    await saveFoldersSyncMeta({
      remoteKey: newRemoteKey,
      lastSyncedRemoteVersion: null,
      lastSyncedAt: null,
      localDirty: true,
    });
  }
}

export async function getAllSyncMeta(): Promise<SyncMetaRecord[]> {
  const db = await getDb();
  return db.getAll('syncMeta');
}

export async function getSyncMeta(docId: string): Promise<SyncMetaRecord | undefined> {
  const db = await getDb();
  return db.get('syncMeta', docId);
}

export async function putSyncMeta(record: SyncMetaRecord): Promise<void> {
  const db = await getDb();
  await db.put('syncMeta', record);
}

export async function deleteSyncMeta(docId: string): Promise<void> {
  const db = await getDb();
  await db.delete('syncMeta', docId);
}

async function getKv<T>(key: string): Promise<T | undefined> {
  const db = await getDb();
  const entry = await db.get('kv', key);
  return entry?.value as T | undefined;
}

async function setKv<T>(key: string, value: T): Promise<void> {
  const db = await getDb();
  await db.put('kv', { key, value });
}

export async function loadSyncConfig(): Promise<SyncConfig> {
  if (isTauriRuntime()) {
    const nativeCfg = await loadNativeSyncConfig();
    if (nativeCfg) return nativeCfg;
  }
  const cfg = await getKv<SyncConfig>('syncConfig');
  return cfg ?? { provider: 'none' };
}

export async function saveSyncConfig(cfg: SyncConfig): Promise<void> {
  await setKv('syncConfig', cfg);
  if (isTauriRuntime()) {
    await saveNativeSyncConfig(cfg);
  }
}

export async function loadFoldersSyncMeta(): Promise<FoldersSyncMeta> {
  return (
    (await getKv<FoldersSyncMeta>('foldersSyncMeta')) ?? {
      lastSyncedRemoteVersion: null,
      lastSyncedAt: null,
      localDirty: false,
    }
  );
}

export async function saveFoldersSyncMeta(meta: FoldersSyncMeta): Promise<void> {
  await setKv('foldersSyncMeta', meta);
}

export async function loadThemeMode(): Promise<ThemeMode> {
  return (await getKv<ThemeMode>('themeMode')) ?? 'system';
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  await setKv('themeMode', mode);
}

export async function loadLastActiveDocId(): Promise<string | null> {
  return (await getKv<string | null>('lastActiveDocId')) ?? null;
}

export async function saveLastActiveDocId(id: string | null): Promise<void> {
  await setKv('lastActiveDocId', id);
}
