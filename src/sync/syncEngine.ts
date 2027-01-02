import type { Folder, MindMapDocument, StoredAsset } from '../types/document';
import {
  SyncAuthError,
  SyncConflictError,
  SyncNetworkError,
  SyncRateLimitError,
  type FoldersSyncMeta,
  type SyncAdapter,
  type SyncConfig,
  type SyncConflict,
  type SyncMetaRecord,
} from '../types/sync';
import { collectAssetHashes, generateId } from '../core/treeOps';
import { importFromJson } from '../core/markdownCodec';
import { GithubSyncAdapter } from './githubAdapter';
import { WebDavSyncAdapter } from './webdavAdapter';

export interface SyncStorePort {
  getAllDocuments(): Promise<MindMapDocument[]>;
  putDocument(doc: MindMapDocument): Promise<void>;
  deleteDocumentHard(id: string): Promise<void>;
  getAllFolders(): Promise<Folder[]>;
  putFoldersBulk(folders: Folder[]): Promise<void>;
  getAllSyncMeta(): Promise<SyncMetaRecord[]>;
  putSyncMeta(meta: SyncMetaRecord): Promise<void>;
  deleteSyncMeta(docId: string): Promise<void>;
  getFoldersSyncMeta(): Promise<FoldersSyncMeta>;
  saveFoldersSyncMeta(meta: FoldersSyncMeta): Promise<void>;
  getAsset(hash: string): Promise<StoredAsset | undefined>;
  markAssetSyncedRemote(hash: string, remoteKey: string): Promise<void>;
}

export interface SyncRunResult {
  uploaded: number;
  downloaded: number;
  deletedRemote: number;
  trashedLocal: number;
  conflicts: SyncConflict[];
  errors: string[];
  rateLimitedRetryMs?: number;
}

export function createSyncAdapter(config: SyncConfig): SyncAdapter | null {
  if (config.provider === 'github') {
    return new GithubSyncAdapter(config);
  }
  if (config.provider === 'webdav') {
    return new WebDavSyncAdapter(config);
  }
  return null;
}

function mergeFolders(local: Folder[], remote: Folder[]): Folder[] {
  const map = new Map<string, Folder>();
  for (const f of remote) map.set(f.id, f);
  for (const f of local) {
    const existing = map.get(f.id);
    if (!existing || f.updatedAt >= existing.updatedAt) {
      map.set(f.id, f);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('读取图片字节失败'));
    reader.readAsArrayBuffer(blob);
  });
  return new Uint8Array(buf);
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  const count = Math.min(limit, items.length);
  let cursor = 0;
  const workers = Array.from({ length: count }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(workers);
}

async function uploadMissingAssets(
  adapter: SyncAdapter,
  port: SyncStorePort,
  doc: MindMapDocument
): Promise<void> {
  const hashes = collectAssetHashes(doc.root);
  for (const hash of hashes) {
    const asset = await port.getAsset(hash);
    if (!asset) continue;
    if (asset.syncedRemotes?.includes(adapter.remoteKey)) continue;
    const bytes = await blobToUint8Array(asset.blob);
    await adapter.writeAsset(hash, bytes, asset.mimeType || 'image/webp');
    await port.markAssetSyncedRemote(hash, adapter.remoteKey);
  }
}

export async function runSyncCycle(
  adapter: SyncAdapter,
  port: SyncStorePort
): Promise<SyncRunResult> {
  const result: SyncRunResult = {
    uploaded: 0,
    downloaded: 0,
    deletedRemote: 0,
    trashedLocal: 0,
    conflicts: [],
    errors: [],
  };

  const remoteKey = adapter.remoteKey;

  try {
    // 1. Sync folders.json (last-write-wins merge per folder ID)
    const localFolders = await port.getAllFolders();
    const rawFoldersMeta = await port.getFoldersSyncMeta();
    const foldersMetaMatches =
      !rawFoldersMeta.remoteKey || rawFoldersMeta.remoteKey === remoteKey;
    const foldersMeta: FoldersSyncMeta = foldersMetaMatches
      ? rawFoldersMeta
      : { remoteKey, lastSyncedRemoteVersion: null, lastSyncedAt: null, localDirty: true };

    const remoteFoldersFile = await adapter.readFolders();
    if (remoteFoldersFile) {
      try {
        const remoteFolders = JSON.parse(remoteFoldersFile.content) as Folder[];
        if (Array.isArray(remoteFolders)) {
          const merged = mergeFolders(localFolders, remoteFolders);
          const mergedJson = JSON.stringify(merged, null, 2);
          await port.putFoldersBulk(merged);

          const needsRemotePush =
            foldersMeta.localDirty ||
            JSON.stringify(remoteFolders.slice().sort((a, b) => a.id.localeCompare(b.id))) !==
              JSON.stringify(merged.slice().sort((a, b) => a.id.localeCompare(b.id)));

          if (needsRemotePush) {
            const saved = await adapter.writeFolders(mergedJson, remoteFoldersFile.version);
            await port.saveFoldersSyncMeta({
              remoteKey,
              lastSyncedRemoteVersion: saved.version,
              lastSyncedAt: Date.now(),
              localDirty: false,
            });
          } else {
            await port.saveFoldersSyncMeta({
              remoteKey,
              lastSyncedRemoteVersion: remoteFoldersFile.version,
              lastSyncedAt: Date.now(),
              localDirty: false,
            });
          }
        }
      } catch (err) {
        if (
          err instanceof SyncAuthError ||
          err instanceof SyncRateLimitError ||
          err instanceof SyncNetworkError
        ) {
          throw err;
        }
        result.errors.push(`folders.json 解析或同步失败：${err instanceof Error ? err.message : String(err)}`);
      }
    } else if (localFolders.length > 0) {
      const saved = await adapter.writeFolders(JSON.stringify(localFolders, null, 2), null);
      await port.saveFoldersSyncMeta({
        remoteKey,
        lastSyncedRemoteVersion: saved.version,
        lastSyncedAt: Date.now(),
        localDirty: false,
      });
    }

    // 2. Three-way sync for maps
    const [remoteList, localDocs, metaList] = await Promise.all([
      adapter.listMaps(),
      port.getAllDocuments(),
      port.getAllSyncMeta(),
    ]);

    const remoteById = new Map(remoteList.map((r) => [r.id, r]));
    const localById = new Map(localDocs.map((d) => [d.id, d]));
    const metaById = new Map(metaList.map((m) => [m.docId, m]));

    const allDocIds = new Set<string>([
      ...remoteById.keys(),
      ...localById.keys(),
      ...metaById.keys(),
    ]);

    const downloadTasks: Array<{ docId: string; localTitle?: string; kind: 'new' | 'update' }> = [];

    for (const docId of allDocIds) {
      const remoteMeta = remoteById.get(docId);
      const localDoc = localById.get(docId);
      const rawMeta = metaById.get(docId);
      // If user switched to a different remoteKey (e.g. GitHub -> WebDAV or another repo),
      // treat baseline as un-synced so local documents upload safely instead of being trashed!
      const meta: SyncMetaRecord | undefined =
        rawMeta && (!rawMeta.remoteKey || rawMeta.remoteKey === remoteKey)
          ? rawMeta
          : undefined;

      // Queue read-only downloads to run concurrently (3-wide pool)
      if (remoteMeta && !localDoc) {
        downloadTasks.push({ docId, kind: 'new' });
        continue;
      }
      if (localDoc && remoteMeta) {
        const remoteChanged =
          !meta?.lastSyncedRemoteVersion || remoteMeta.version !== meta.lastSyncedRemoteVersion;
        const localDirty = !meta || Boolean(meta.localDirty);
        if (remoteChanged && !localDirty) {
          downloadTasks.push({ docId, localTitle: localDoc.title, kind: 'update' });
          continue;
        }
      }

      try {
        // Case A: Locally permanently purged on THIS remote -> delete remote copy
        if (!localDoc && meta?.localPurged) {
          if (remoteMeta) {
            await adapter.deleteMap(docId, remoteMeta.version);
            result.deletedRemote += 1;
          }
          await port.deleteSyncMeta(docId);
          continue;
        }

        // Case C: Only exists locally (not on remote)
        if (localDoc && !remoteMeta) {
          if (!meta?.lastSyncedRemoteVersion) {
            // Brand new local document (or first sync to a newly switched remote)
            await uploadMissingAssets(adapter, port, localDoc);
            const written = await adapter.writeMap(docId, JSON.stringify(localDoc, null, 2), null);
            await port.putSyncMeta({
              docId,
              remoteKey,
              lastSyncedRemoteVersion: written.version,
              lastSyncedAt: Date.now(),
              localDirty: false,
            });
            result.uploaded += 1;
          } else if (meta.localDirty) {
            // Remote deleted while local also edited -> conflict!
            result.conflicts.push({
              id: generateId('cf'),
              docId,
              docTitle: localDoc.title,
              localDoc,
              remoteDoc: null,
              remoteVersion: null,
              reason: 'remote_deleted',
              detectedAt: Date.now(),
            });
          } else {
            // Remote deleted cleanly -> soft-trash locally to prevent accidental loss
            if (localDoc.deletedAt === null) {
              await port.putDocument({ ...localDoc, deletedAt: Date.now() });
              result.trashedLocal += 1;
            } else {
              await port.deleteDocumentHard(docId);
            }
            await port.deleteSyncMeta(docId);
          }
          continue;
        }

        // Case D: Exists both locally and remotely
        if (localDoc && remoteMeta) {
          const remoteChanged =
            !meta?.lastSyncedRemoteVersion || remoteMeta.version !== meta.lastSyncedRemoteVersion;
          const localDirty = !meta || Boolean(meta.localDirty);

          if (!remoteChanged && !localDirty) {
            continue;
          }

          if (remoteChanged && !localDirty) {
            const fetched = await adapter.readMap(docId);
            if (!fetched) continue;
            const remoteDoc = importFromJson(fetched.content);
            remoteDoc.id = docId;
            await port.putDocument(remoteDoc);
            await port.putSyncMeta({
              docId,
              remoteKey,
              lastSyncedRemoteVersion: fetched.version,
              lastSyncedAt: Date.now(),
              localDirty: false,
            });
            result.downloaded += 1;
            continue;
          }

          if (!remoteChanged && localDirty) {
            try {
              await uploadMissingAssets(adapter, port, localDoc);
              const written = await adapter.writeMap(
                docId,
                JSON.stringify(localDoc, null, 2),
                meta?.lastSyncedRemoteVersion ?? remoteMeta.version
              );
              await port.putSyncMeta({
                docId,
                remoteKey,
                lastSyncedRemoteVersion: written.version,
                lastSyncedAt: Date.now(),
                localDirty: false,
              });
              result.uploaded += 1;
            } catch (err) {
              if (err instanceof SyncConflictError) {
                const latest = await adapter.readMap(docId);
                if (latest) {
                  const remoteDoc = importFromJson(latest.content);
                  remoteDoc.id = docId;
                  result.conflicts.push({
                    id: generateId('cf'),
                    docId,
                    docTitle: localDoc.title,
                    localDoc,
                    remoteDoc,
                    remoteVersion: latest.version,
                    reason: 'both_modified',
                    detectedAt: Date.now(),
                  });
                }
              } else {
                throw err;
              }
            }
            continue;
          }

          // Both remote changed and local dirty (or newly switched remote with same docId)
          const latest = await adapter.readMap(docId);
          if (latest) {
            const remoteDoc = importFromJson(latest.content);
            remoteDoc.id = docId;
            // Auto-skip conflict if identical content
            if (
              JSON.stringify(remoteDoc.root) === JSON.stringify(localDoc.root) &&
              remoteDoc.title === localDoc.title &&
              remoteDoc.deletedAt === localDoc.deletedAt
            ) {
              await port.putSyncMeta({
                docId,
                remoteKey,
                lastSyncedRemoteVersion: latest.version,
                lastSyncedAt: Date.now(),
                localDirty: false,
              });
              continue;
            }
            result.conflicts.push({
              id: generateId('cf'),
              docId,
              docTitle: localDoc.title,
              localDoc,
              remoteDoc,
              remoteVersion: latest.version,
              reason: 'both_modified',
              detectedAt: Date.now(),
            });
          }
        }
      } catch (err) {
        if (
          err instanceof SyncAuthError ||
          err instanceof SyncRateLimitError ||
          err instanceof SyncNetworkError
        ) {
          throw err;
        }
        result.errors.push(
          `导图 ${localDoc?.title ?? docId} 同步异常：${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    // Run queued read-only downloads with bounded concurrency (writes remain strictly sequential)
    let fatalDownloadError: unknown = null;
    await runWithConcurrency(downloadTasks, 3, async (task) => {
      if (fatalDownloadError) return;
      try {
        const fetched = await adapter.readMap(task.docId);
        if (!fetched) return;
        const remoteDoc = importFromJson(fetched.content);
        remoteDoc.id = task.docId;
        await port.putDocument(remoteDoc);
        await port.putSyncMeta({
          docId: task.docId,
          remoteKey,
          lastSyncedRemoteVersion: fetched.version,
          lastSyncedAt: Date.now(),
          localDirty: false,
        });
        result.downloaded += 1;
      } catch (err) {
        if (
          err instanceof SyncAuthError ||
          err instanceof SyncRateLimitError ||
          err instanceof SyncNetworkError
        ) {
          fatalDownloadError = err;
          return;
        }
        result.errors.push(
          `导图 ${task.localTitle ?? task.docId} 拉取异常：${err instanceof Error ? err.message : String(err)}`
        );
      }
    });
    if (fatalDownloadError) throw fatalDownloadError;

    return result;
  } catch (err) {
    if (err instanceof SyncRateLimitError) {
      return { ...result, rateLimitedRetryMs: err.retryAfterMs };
    }
    throw err;
  }
}

export async function resolveConflictAction(
  adapter: SyncAdapter,
  port: SyncStorePort,
  conflict: SyncConflict,
  choice: 'keep_remote' | 'keep_local' | 'save_as_copy'
): Promise<{ createdCopy?: MindMapDocument }> {
  const remoteKey = adapter.remoteKey;

  if (choice === 'keep_remote') {
    if (conflict.remoteDoc) {
      await port.putDocument(conflict.remoteDoc);
      await port.putSyncMeta({
        docId: conflict.docId,
        remoteKey,
        lastSyncedRemoteVersion: conflict.remoteVersion,
        lastSyncedAt: Date.now(),
        localDirty: false,
      });
    } else {
      await port.deleteDocumentHard(conflict.docId);
      await port.deleteSyncMeta(conflict.docId);
    }
    return {};
  }

  if (choice === 'keep_local') {
    await uploadMissingAssets(adapter, port, conflict.localDoc);
    const written = await adapter.writeMap(
      conflict.docId,
      JSON.stringify(conflict.localDoc, null, 2),
      conflict.remoteVersion
    );
    await port.putDocument(conflict.localDoc);
    await port.putSyncMeta({
      docId: conflict.docId,
      remoteKey,
      lastSyncedRemoteVersion: written.version,
      lastSyncedAt: Date.now(),
      localDirty: false,
    });
    return {};
  }

  // save_as_copy: keep remote on original id, save local as new copy
  const copyId = generateId('doc');
  const now = Date.now();
  const copyDoc: MindMapDocument = {
    ...conflict.localDoc,
    id: copyId,
    title: `${conflict.localDoc.title}（本地副本）`,
    updatedAt: now,
    createdAt: now,
    deletedAt: null,
  };

  if (conflict.remoteDoc) {
    await port.putDocument(conflict.remoteDoc);
    await port.putSyncMeta({
      docId: conflict.docId,
      remoteKey,
      lastSyncedRemoteVersion: conflict.remoteVersion,
      lastSyncedAt: now,
      localDirty: false,
    });
  } else {
    await port.deleteDocumentHard(conflict.docId);
    await port.deleteSyncMeta(conflict.docId);
  }

  await port.putDocument(copyDoc);
  await port.putSyncMeta({
    docId: copyId,
    remoteKey,
    lastSyncedRemoteVersion: null,
    lastSyncedAt: null,
    localDirty: true,
  });

  try {
    await uploadMissingAssets(adapter, port, copyDoc);
    const written = await adapter.writeMap(copyId, JSON.stringify(copyDoc, null, 2), null);
    await port.putSyncMeta({
      docId: copyId,
      remoteKey,
      lastSyncedRemoteVersion: written.version,
      lastSyncedAt: Date.now(),
      localDirty: false,
    });
  } catch {
    // Will upload on next sync cycle
  }

  return { createdCopy: copyDoc };
}
