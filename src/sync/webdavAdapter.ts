import {
  SyncAuthError,
  SyncConflictError,
  SyncRateLimitError,
  type RemoteFileMeta,
  type SyncAdapter,
  type WebDavSyncConfig,
} from '../types/sync';
import { utf8ToBase64 } from './base64';
import { getHttpClient, type HttpResponse } from './httpClient';

function cleanEtag(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/^W\//, '').replace(/^"+|"+$/g, '').trim();
}

function extFromMime(mimeType?: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  return 'webp';
}

function safeDecodeURIComponent(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function findElementsByLocalName(parent: Element | Document, localName: string): Element[] {
  const result: Element[] = [];
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const name = el.localName || el.tagName.split(':').pop() || '';
    if (name.toLowerCase() === localName.toLowerCase()) {
      result.push(el);
    }
  }
  return result;
}

const ensuredWebDavDirs = new Set<string>();
const webdavFoldersEtagCache = new Map<
  string,
  { etag: string; data: { content: string; version: string } }
>();

export function clearWebDavCache(remoteKey?: string): void {
  if (remoteKey) {
    ensuredWebDavDirs.delete(remoteKey);
    webdavFoldersEtagCache.delete(remoteKey);
  } else {
    ensuredWebDavDirs.clear();
    webdavFoldersEtagCache.clear();
  }
}

export class WebDavSyncAdapter implements SyncAdapter {
  public readonly remoteKey: string;
  private readonly cfg: WebDavSyncConfig;
  private readonly baseUrl: string;
  private readonly proxyUrl: string | null;
  private readonly authHeader: string;

  constructor(cfg: WebDavSyncConfig) {
    this.cfg = {
      ...cfg,
      url: cfg.url.trim().replace(/\/+$/, ''),
      username: cfg.username.trim(),
      password: cfg.password,
      proxyUrl: cfg.proxyUrl?.trim().replace(/\/+$/, '') || undefined,
    };
    this.baseUrl = this.cfg.url;
    this.proxyUrl = this.cfg.proxyUrl ?? null;
    this.authHeader = `Basic ${utf8ToBase64(`${this.cfg.username}:${this.cfg.password}`)}`;
    this.remoteKey = `webdav:${this.baseUrl}`;
  }

  private resolveUrl(relPath: string): string {
    const root = this.proxyUrl || this.baseUrl;
    const cleanRel = relPath.replace(/^\/+/, '');
    if (!cleanRel) return `${root}/`;
    const encoded = cleanRel
      .split('/')
      .filter(Boolean)
      .map((s) => encodeURIComponent(s))
      .join('/');
    return `${root}/${encoded}`;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: this.authHeader,
      ...extra,
    };
  }

  private handleCommonErrors(res: HttpResponse): void {
    if (res.status === 401 || res.status === 403) {
      throw new SyncAuthError('WebDAV 账号或应用密码不正确，请检查配置');
    }
    if (res.status === 429 || res.status === 503) {
      throw new SyncRateLimitError('WebDAV 服务器限流（如坚果云频率限制），已自动退避', 90_000);
    }
  }

  private async mkcol(relPath: string): Promise<void> {
    const clean = relPath.replace(/^\/+|\/+$/g, '');
    const res = await getHttpClient().request({
      url: this.resolveUrl(clean),
      method: 'MKCOL',
      headers: this.headers(),
    });
    // 201 Created, 405 Method Not Allowed (already exists), 301
    if (res.status === 201 || res.status === 405 || res.status === 301) {
      return;
    }
    // 409 Conflict can mean missing parent collection -> create parent recursively then retry
    if (res.status === 409 && clean.includes('/')) {
      const parent = clean.slice(0, clean.lastIndexOf('/'));
      await this.mkcol(parent);
      const retry = await getHttpClient().request({
        url: this.resolveUrl(clean),
        method: 'MKCOL',
        headers: this.headers(),
      });
      if (retry.status === 201 || retry.status === 405 || retry.status === 301 || retry.status === 409) {
        return;
      }
      this.handleCommonErrors(retry);
      return;
    }
    if (res.status === 409) {
      return;
    }
    this.handleCommonErrors(res);
  }

  private async ensureDirs(): Promise<void> {
    if (ensuredWebDavDirs.has(this.remoteKey)) return;
    await this.mkcol('');
    await this.mkcol('maps');
    await this.mkcol('assets');
    ensuredWebDavDirs.add(this.remoteKey);
  }

  private async getLiveEtag(relPath: string): Promise<string | null> {
    const res = await getHttpClient().request({
      url: this.resolveUrl(relPath),
      method: 'HEAD',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    if (res.status === 200) {
      const etag = cleanEtag(res.headers['etag']);
      if (etag) return etag;
    }
    return null;
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      if (!this.baseUrl || !this.cfg.username || !this.cfg.password) {
        return { ok: false, message: '请完整填写服务器地址、账号和应用密码' };
      }
      const res = await getHttpClient().request({
        url: this.resolveUrl(''),
        method: 'PROPFIND',
        headers: this.headers({
          Depth: '0',
          'Content-Type': 'application/xml; charset=utf-8',
        }),
        body: '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><displayname/></prop></propfind>',
      });
      if (res.status === 207 || res.status === 200) {
        return { ok: true, message: 'WebDAV 连接成功，可正常读写' };
      }
      if (res.status === 404) {
        await this.mkcol('');
        return { ok: true, message: '已自动创建同步目录，连接成功' };
      }
      this.handleCommonErrors(res);
      return { ok: false, message: `连接失败（HTTP ${res.status}）` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : '连接失败' };
    }
  }

  async listMaps(): Promise<RemoteFileMeta[]> {
    await this.ensureDirs();
    const res = await getHttpClient().request({
      url: this.resolveUrl('maps'),
      method: 'PROPFIND',
      headers: this.headers({
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
      }),
      body: '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><getetag/><getlastmodified/></prop></propfind>',
    });
    if (res.status === 404) {
      ensuredWebDavDirs.delete(this.remoteKey);
      await this.mkcol('maps');
      return [];
    }
    this.handleCommonErrors(res);
    if (res.status !== 207 && res.status !== 200) {
      throw new Error(`拉取 WebDAV 目录失败（HTTP ${res.status}）`);
    }

    const xmlText = await res.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const responses = findElementsByLocalName(doc, 'response');
    const out: RemoteFileMeta[] = [];

    for (const resp of responses) {
      const hrefEl = findElementsByLocalName(resp, 'href')[0];
      const etagEl = findElementsByLocalName(resp, 'getetag')[0];
      const modEl = findElementsByLocalName(resp, 'getlastmodified')[0];
      if (!hrefEl?.textContent) continue;

      const decodedHref = safeDecodeURIComponent(hrefEl.textContent).replace(/\/+$/, '');
      if (decodedHref.endsWith('/maps') || decodedHref === 'maps') continue;
      const name = decodedHref.split('/').pop() || '';
      if (!name.endsWith('.json')) continue;

      const version = cleanEtag(etagEl?.textContent) || (modEl?.textContent?.trim() ?? '');
      const updatedAt = modEl?.textContent ? Date.parse(modEl.textContent) : undefined;
      out.push({
        id: name.slice(0, -5),
        path: `maps/${name}`,
        version,
        updatedAt: Number.isNaN(updatedAt) ? undefined : updatedAt,
      });
    }
    return out;
  }

  private async readJsonFile(relPath: string): Promise<{ content: string; version: string } | null> {
    const res = await getHttpClient().request({
      url: this.resolveUrl(relPath),
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    this.handleCommonErrors(res);
    if (res.status !== 200) {
      throw new Error(`读取 WebDAV 文件失败（HTTP ${res.status}）`);
    }
    const content = await res.text();
    let version = cleanEtag(res.headers['etag']);
    if (!version) {
      version = (await this.getLiveEtag(relPath)) || String(Date.now());
    }
    return { content, version };
  }

  private async writeJsonFile(
    relPath: string,
    content: string,
    expectedVersion: string | null
  ): Promise<{ version: string }> {
    await this.ensureDirs();
    const cleanExpected = cleanEtag(expectedVersion);

    // Double conflict guard: pre-check HEAD ETag because some WebDAV servers ignore If-Match
    if (cleanExpected) {
      const liveEtag = await this.getLiveEtag(relPath);
      if (liveEtag && liveEtag !== cleanExpected) {
        throw new SyncConflictError('WebDAV 云端文件已被其他设备更新', liveEtag);
      }
    }

    const reqHeaders = this.headers({
      'Content-Type': 'application/json; charset=utf-8',
      ...(cleanExpected ? { 'If-Match': `"${cleanExpected}"` } : {}),
    });

    const res = await getHttpClient().request({
      url: this.resolveUrl(relPath),
      method: 'PUT',
      headers: reqHeaders,
      body: content,
    });
    if (res.status === 409 || res.status === 412) {
      throw new SyncConflictError('WebDAV 写入冲突，云端存在更新版本');
    }
    if (res.status === 404) {
      ensuredWebDavDirs.delete(this.remoteKey);
    }
    this.handleCommonErrors(res);
    if (res.status !== 200 && res.status !== 201 && res.status !== 204) {
      throw new Error(`写入 WebDAV 文件失败（HTTP ${res.status}）`);
    }

    let version = cleanEtag(res.headers['etag']);
    if (!version) {
      version = (await this.getLiveEtag(relPath)) || String(Date.now());
    }
    return { version };
  }

  async readMap(id: string): Promise<{ content: string; version: string } | null> {
    return this.readJsonFile(`maps/${id}.json`);
  }

  async writeMap(
    id: string,
    content: string,
    expectedVersion: string | null
  ): Promise<{ version: string }> {
    return this.writeJsonFile(`maps/${id}.json`, content, expectedVersion);
  }

  async deleteMap(id: string): Promise<void> {
    const res = await getHttpClient().request({
      url: this.resolveUrl(`maps/${id}.json`),
      method: 'DELETE',
      headers: this.headers(),
    });
    if (res.status === 404 || res.status === 200 || res.status === 204) return;
    this.handleCommonErrors(res);
    throw new Error(`删除 WebDAV 文件失败（HTTP ${res.status}）`);
  }

  async readFolders(): Promise<{ content: string; version: string } | null> {
    const cached = webdavFoldersEtagCache.get(this.remoteKey);
    const res = await getHttpClient().request({
      url: this.resolveUrl('folders.json'),
      method: 'GET',
      headers: this.headers(cached?.etag ? { 'If-None-Match': cached.etag } : undefined),
    });
    if (res.status === 304 && cached) {
      return cached.data;
    }
    if (res.status === 404) {
      webdavFoldersEtagCache.delete(this.remoteKey);
      return null;
    }
    if (res.status === 401 || res.status === 403) {
      webdavFoldersEtagCache.delete(this.remoteKey);
    }
    this.handleCommonErrors(res);
    if (res.status !== 200) {
      throw new Error(`读取 WebDAV 文件失败（HTTP ${res.status}）`);
    }
    const content = await res.text();
    const rawEtag = res.headers['etag'];
    let version = cleanEtag(rawEtag);
    if (!version) {
      version = (await this.getLiveEtag('folders.json')) || String(Date.now());
    }
    const data = { content, version };
    if (rawEtag) {
      webdavFoldersEtagCache.set(this.remoteKey, { etag: rawEtag, data });
    }
    return data;
  }

  async writeFolders(
    content: string,
    expectedVersion: string | null
  ): Promise<{ version: string }> {
    const saved = await this.writeJsonFile('folders.json', content, expectedVersion);
    webdavFoldersEtagCache.delete(this.remoteKey);
    return saved;
  }

  async readAsset(hash: string, mimeType?: string): Promise<Uint8Array | null> {
    const ext = extFromMime(mimeType);
    const tryPaths = [`assets/${hash}.${ext}`];
    if (ext !== 'webp') tryPaths.push(`assets/${hash}.webp`);
    if (ext !== 'jpg') tryPaths.push(`assets/${hash}.jpg`);

    for (const relPath of tryPaths) {
      const res = await getHttpClient().request({
        url: this.resolveUrl(relPath),
        method: 'GET',
        headers: this.headers(),
      });
      if (res.status === 404) continue;
      this.handleCommonErrors(res);
      if (res.status === 200) {
        return res.bytes();
      }
    }
    return null;
  }

  async writeAsset(hash: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    await this.ensureDirs();
    const relPath = `assets/${hash}.${extFromMime(mimeType)}`;
    const head = await getHttpClient().request({
      url: this.resolveUrl(relPath),
      method: 'HEAD',
      headers: this.headers(),
    });
    if (head.status === 200) return;

    const res = await getHttpClient().request({
      url: this.resolveUrl(relPath),
      method: 'PUT',
      headers: this.headers({ 'Content-Type': mimeType || 'image/webp' }),
      body: bytes,
    });
    this.handleCommonErrors(res);
    if (res.status !== 200 && res.status !== 201 && res.status !== 204) {
      throw new Error(`上传图片到 WebDAV 失败（HTTP ${res.status}）`);
    }
  }
}
