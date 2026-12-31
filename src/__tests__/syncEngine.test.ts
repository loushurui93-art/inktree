import { describe, expect, it } from 'vitest';
import type { Folder, MindMapDocument, StoredAsset } from '../types/document';
import { SyncConflictError, type FoldersSyncMeta, type RemoteFileMeta, type SyncAdapter, type SyncMetaRecord } from '../types/sync';
import { createDocument } from '../core/treeOps';
import { resolveConflictAction, runSyncCycle, type SyncStorePort } from '../sync/syncEngine';

class MemoryAdapter implements SyncAdapter {
  public readonly remoteKey = 'mem:test';
  public maps = new Map<string, { content: string; version: string }>();
  public foldersFile: { content: string; version: string } | null = null;
  public assets = new Map<string, Uint8Array>();
  public opLog: string[] = [];
  private seq = 1;

  private nextVersion() {
    return `v${this.seq++}`;
  }

  async testConnection() {
    return { ok: true, message: 'ok' };
  }
  async listMaps(): Promise<RemoteFileMeta[]> {
    return Array.from(this.maps.entries()).map(([id, data]) => ({
      id,
      path: `maps/${id}.json`,
      version: data.version,
    }));
  }
  async readMap(id: string) {
    return this.maps.get(id) ?? null;
  }
  async writeMap(id: string, content: string, expectedVersion: string | null) {
    const existing = this.maps.get(id);
    if (expectedVersion && existing && existing.version !== expectedVersion) {
      throw new SyncConflictError('conflict', existing.version);
    }
    const version = this.nextVersion();
    this.maps.set(id, { content, version });
    this.opLog.push(`writeMap:${id}`);
    return { version };
  }
  async deleteMap(id: string) {
    this.maps.delete(id);
    this.opLog.push(`deleteMap:${id}`);
  }
  async readFolders() {
    return this.foldersFile;
  }
  async writeFolders(content: string) {
    const version = this.nextVersion();
    this.foldersFile = { content, version };
    return { version };
  }
  async readAsset(hash: string) {
    return this.assets.get(hash) ?? null;
  }
  async writeAsset(hash: string, bytes: Uint8Array) {
    this.assets.set(hash, bytes);
    this.opLog.push(`writeAsset:${hash}`);
  }
}

function createMemoryPort(): {
  port: SyncStorePort;
  docs: Map<string, MindMapDocument>;
  metas: Map<string, SyncMetaRecord>;
  assets: Map<string, StoredAsset>;
} {
  const docs = new Map<string, MindMapDocument>();
  const folders = new Map<string, Folder>();
  const metas = new Map<string, SyncMetaRecord>();
  const assets = new Map<string, StoredAsset>();
  let foldersMeta: FoldersSyncMeta = {
    lastSyncedRemoteVersion: null,
    lastSyncedAt: null,
    localDirty: false,
  };

  const port: SyncStorePort = {
    async getAllDocuments() {
      return Array.from(docs.values());
    },
    async putDocument(doc) {
      docs.set(doc.id, doc);
    },
    async deleteDocumentHard(id) {
      docs.delete(id);
    },
    async getAllFolders() {
      return Array.from(folders.values());
    },
    async putFoldersBulk(list) {
      for (const f of list) folders.set(f.id, f);
    },
    async getAllSyncMeta() {
      return Array.from(metas.values());
    },
    async putSyncMeta(m) {
      metas.set(m.docId, m);
    },
    async deleteSyncMeta(docId) {
      metas.delete(docId);
    },
    async getFoldersSyncMeta() {
      return foldersMeta;
    },
    async saveFoldersSyncMeta(m) {
      foldersMeta = m;
    },
    async getAsset(hash) {
      return assets.get(hash);
    },
    async markAssetSyncedRemote(hash, remoteKey) {
      const a = assets.get(hash);
      if (a) {
        a.syncedRemotes = Array.from(new Set([...(a.syncedRemotes ?? []), remoteKey]));
      }
    },
  };

  return { port, docs, metas, assets };
}

describe('syncEngine 3-way sync', () => {
  it('uploads referenced assets before map JSON on initial upload', async () => {
    const adapter = new MemoryAdapter();
    const { port, docs, assets } = createMemoryPort();

    const doc = createDocument('含插图导图');
    doc.root.images = [{ hash: 'abc123', width: 100, height: 100, mimeType: 'image/webp' }];
    docs.set(doc.id, doc);
    assets.set('abc123', {
      hash: 'abc123',
      mimeType: 'image/webp',
      blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' }),
      width: 100,
      height: 100,
    });

    const res = await runSyncCycle(adapter, port);
    expect(res.uploaded).toBe(1);
    expect(adapter.opLog).toEqual(['writeAsset:abc123', `writeMap:${doc.id}`]);
  });

  it('downloads remote new docs and soft-trashes clean docs deleted remotely', async () => {
    const adapter = new MemoryAdapter();
    const { port, docs, metas } = createMemoryPort();

    const remoteDoc = createDocument('手机端新建');
    adapter.maps.set(remoteDoc.id, { content: JSON.stringify(remoteDoc), version: 'v10' });

    const localClean = createDocument('已在别处删除');
    docs.set(localClean.id, localClean);
    metas.set(localClean.id, {
      docId: localClean.id,
      lastSyncedRemoteVersion: 'v1',
      lastSyncedAt: Date.now(),
      localDirty: false,
    });

    const res = await runSyncCycle(adapter, port);
    expect(res.downloaded).toBe(1);
    expect(res.trashedLocal).toBe(1);
    expect(docs.get(remoteDoc.id)?.title).toBe('手机端新建');
    expect(docs.get(localClean.id)?.deletedAt).not.toBeNull();
  });

  it('detects both_modified conflicts and resolves keep_local / save_as_copy', async () => {
    const adapter = new MemoryAdapter();
    const { port, docs, metas } = createMemoryPort();

    const doc = createDocument('原始导图');
    await adapter.writeMap(doc.id, JSON.stringify(doc), null);
    const syncedVersion = (await adapter.readMap(doc.id))!.version;

    // Simulate another device modifying remote
    const remoteEdited: MindMapDocument = { ...doc, title: '云端修改版', updatedAt: Date.now() + 1000 };
    remoteEdited.root = { ...remoteEdited.root, text: '云端修改版' };
    await adapter.writeMap(doc.id, JSON.stringify(remoteEdited), syncedVersion);

    // Local also edited offline
    const localEdited: MindMapDocument = { ...doc, title: '本地修改版', updatedAt: Date.now() + 2000 };
    localEdited.root = { ...localEdited.root, text: '本地修改版' };
    docs.set(doc.id, localEdited);
    metas.set(doc.id, {
      docId: doc.id,
      lastSyncedRemoteVersion: syncedVersion,
      lastSyncedAt: Date.now(),
      localDirty: true,
    });

    const res = await runSyncCycle(adapter, port);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0].reason).toBe('both_modified');

    // Resolve with save_as_copy
    const resolved = await resolveConflictAction(adapter, port, res.conflicts[0], 'save_as_copy');
    expect(resolved.createdCopy).toBeDefined();
    expect(docs.get(doc.id)?.title).toBe('云端修改版');
    expect(docs.get(resolved.createdCopy!.id)?.title).toContain('本地副本');
  });

  it('uploads local docs safely without trashing when switching remoteKey', async () => {
    const adapter = new MemoryAdapter();
    const { port, docs, metas } = createMemoryPort();

    const doc = createDocument('切换云端前已同步');
    docs.set(doc.id, doc);
    // Previously synced to a DIFFERENT cloud remote
    metas.set(doc.id, {
      docId: doc.id,
      remoteKey: 'github:old-user/old-repo@main:inktree',
      lastSyncedRemoteVersion: 'old-sha-123',
      lastSyncedAt: Date.now() - 10_000,
      localDirty: false,
    });

    const res = await runSyncCycle(adapter, port);
    expect(res.trashedLocal).toBe(0);
    expect(res.uploaded).toBe(1);
    expect(docs.get(doc.id)?.deletedAt).toBeNull();
    expect(adapter.maps.has(doc.id)).toBe(true);
    expect(metas.get(doc.id)?.remoteKey).toBe(adapter.remoteKey);
  });

  it('isolates a corrupted remote JSON file without aborting other docs', async () => {
    const adapter = new MemoryAdapter();
    const { port, docs } = createMemoryPort();

    const goodDoc = createDocument('正常远端导图');
    adapter.maps.set('bad_doc', { content: '{not-valid-json', version: 'v1' });
    adapter.maps.set(goodDoc.id, { content: JSON.stringify(goodDoc), version: 'v2' });

    const res = await runSyncCycle(adapter, port);
    expect(res.downloaded).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(docs.get(goodDoc.id)?.title).toBe('正常远端导图');
  });
});
