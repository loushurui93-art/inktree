import type { MindMapDocument } from './document';

export interface RemoteFileMeta {
  id: string;
  path: string;
  version: string;
  updatedAt?: number;
}

export interface SyncMetaRecord {
  docId: string;
  remoteKey?: string;
  lastSyncedRemoteVersion: string | null;
  lastSyncedAt: number | null;
  localDirty: boolean;
  localPurged?: boolean;
}

export interface FoldersSyncMeta {
  remoteKey?: string;
  lastSyncedRemoteVersion: string | null;
  lastSyncedAt: number | null;
  localDirty: boolean;
}

export interface GithubSyncConfig {
  provider: 'github';
  owner: string;
  repo: string;
  branch: string;
  token: string;
  basePath: string;
  apiBaseUrl?: string;
}

export interface WebDavSyncConfig {
  provider: 'webdav';
  url: string;
  username: string;
  password: string;
  proxyUrl?: string;
}

export interface DisabledSyncConfig {
  provider: 'none';
}

export type SyncConfig = DisabledSyncConfig | GithubSyncConfig | WebDavSyncConfig;

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'conflict' | 'unconfigured';

export interface SyncConflict {
  id: string;
  docId: string;
  docTitle: string;
  localDoc: MindMapDocument;
  remoteDoc: MindMapDocument | null; // null if remote was deleted while local was dirty
  remoteVersion: string | null;
  reason: 'both_modified' | 'remote_deleted';
  detectedAt: number;
}

export interface SyncAdapter {
  readonly remoteKey: string;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  listMaps(): Promise<RemoteFileMeta[]>;
  readMap(id: string): Promise<{ content: string; version: string } | null>;
  writeMap(id: string, content: string, expectedVersion: string | null): Promise<{ version: string }>;
  deleteMap(id: string, expectedVersion?: string | null): Promise<void>;
  readFolders(): Promise<{ content: string; version: string } | null>;
  writeFolders(content: string, expectedVersion: string | null): Promise<{ version: string }>;
  readAsset(hash: string, mimeType?: string): Promise<Uint8Array | null>;
  writeAsset(hash: string, bytes: Uint8Array, mimeType: string): Promise<void>;
}

export class SyncConflictError extends Error {
  public readonly remoteVersion?: string;
  constructor(message = '云端文件已被其他设备更新', remoteVersion?: string) {
    super(message);
    this.name = 'SyncConflictError';
    this.remoteVersion = remoteVersion;
  }
}

export class SyncRateLimitError extends Error {
  public readonly retryAfterMs: number;
  constructor(message = '云端请求过于频繁，已自动放慢同步节奏', retryAfterMs = 60_000) {
    super(message);
    this.name = 'SyncRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export class SyncAuthError extends Error {
  constructor(message = '云端凭据无效或权限不足') {
    super(message);
    this.name = 'SyncAuthError';
  }
}

export class SyncNetworkError extends Error {
  public readonly isCorsLikely: boolean;
  constructor(message = '网络连接失败', isCorsLikely = false) {
    super(message);
    this.name = 'SyncNetworkError';
    this.isCorsLikely = isCorsLikely;
  }
}
