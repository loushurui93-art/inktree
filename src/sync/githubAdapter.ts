import {
  SyncAuthError,
  SyncConflictError,
  SyncRateLimitError,
  type GithubSyncConfig,
  type RemoteFileMeta,
  type SyncAdapter,
} from '../types/sync';
import { base64ToBytes, base64ToUtf8, bytesToBase64, utf8ToBase64 } from './base64';
import { getHttpClient, type HttpResponse } from './httpClient';

function trimSlashes(s: string): string {
  return s.replace(/^\/+|\/+$/g, '');
}

function sanitizeBasePath(raw: string): string {
  const cleaned = trimSlashes(raw || 'inktree');
  if (!cleaned) return 'inktree';
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.some((seg) => seg === '..' || seg === '.' || seg.includes('\\'))) {
    throw new Error('同步目录路径非法，不能包含 .. 或 \\');
  }
  return segments.join('/');
}

function encodePathSegments(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function extFromMime(mimeType?: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  return 'webp';
}

export interface GithubRepoOption {
  owner: string;
  name: string;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  canPush: boolean;
  isEmpty: boolean;
}

export function parseGithubRepoInput(raw: string): { owner?: string; repo?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return {};

  // SSH format: git@github.com:owner/repo.git
  const sshMatch = trimmed.match(/^git@[^:]+:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (sshMatch) {
    return { owner: sshMatch[1].trim(), repo: sshMatch[2].trim() };
  }

  // Full URL: https://github.com/owner/repo(/tree/main|...)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2) {
        return {
          owner: parts[0],
          repo: parts[1].replace(/\.git$/i, ''),
        };
      }
      if (parts.length === 1) return { owner: parts[0] };
    } catch {
      // fall through
    }
  }

  // Shorthand owner/repo
  const slashMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  if (slashMatch) {
    return { owner: slashMatch[1], repo: slashMatch[2] };
  }

  return { repo: trimmed.replace(/\.git$/i, '') };
}

function githubApiHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

interface RawGithubRepo {
  name: string;
  full_name: string;
  private: boolean;
  default_branch?: string;
  size?: number;
  owner?: { login?: string };
  permissions?: { push?: boolean };
}

function toRepoOption(item: RawGithubRepo): GithubRepoOption {
  const owner = item.owner?.login || item.full_name.split('/')[0] || '';
  return {
    owner,
    name: item.name,
    fullName: item.full_name,
    isPrivate: Boolean(item.private),
    defaultBranch: item.default_branch || 'main',
    canPush: item.permissions ? Boolean(item.permissions.push) : true,
    isEmpty: item.size === 0,
  };
}

export async function inspectGithubToken(
  token: string,
  apiBaseUrl?: string
): Promise<{ ok: boolean; username?: string; repos: GithubRepoOption[]; message: string }> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return { ok: false, repos: [], message: '请先粘贴 GitHub 访问令牌（Token）' };
  }
  const apiBase = (apiBaseUrl?.trim() || 'https://api.github.com').replace(/\/+$/, '');
  const headers = githubApiHeaders(cleanToken);

  try {
    let username: string | undefined;
    const userRes = await getHttpClient().request({
      url: `${apiBase}/user`,
      method: 'GET',
      headers,
    });
    if (userRes.status === 401) {
      return { ok: false, repos: [], message: 'Token 无效或已过期，请重新生成' };
    }
    if (userRes.status === 200) {
      const userData = JSON.parse(await userRes.text()) as { login?: string };
      username = userData.login;
    }

    const reposRes = await getHttpClient().request({
      url: `${apiBase}/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator`,
      method: 'GET',
      headers,
    });
    if (reposRes.status === 401) {
      return { ok: false, repos: [], message: 'Token 无效或已过期，请重新生成' };
    }

    let repos: GithubRepoOption[] = [];
    if (reposRes.status === 200) {
      const rawList = JSON.parse(await reposRes.text()) as RawGithubRepo[];
      if (Array.isArray(rawList)) {
        repos = rawList.map(toRepoOption).filter((r) => r.canPush);
        repos.sort((a, b) => {
          const score = (r: GithubRepoOption) =>
            (r.name.toLowerCase().includes('inktree') ? 4 : 0) + (r.isPrivate ? 2 : 0);
          return score(b) - score(a);
        });
      }
    }

    if (!username && repos.length > 0) {
      username = repos[0].owner;
    }

    if (repos.length > 0) {
      return {
        ok: true,
        username,
        repos,
        message: `识别成功：已找到 ${repos.length} 个可写入仓库`,
      };
    }

    if (username) {
      return {
        ok: true,
        username,
        repos: [],
        message: `已识别账号 ${username}，但该 Token 暂未授权任何可写入仓库`,
      };
    }

    return {
      ok: false,
      repos: [],
      message: 'Token 权限不足，请确认勾选了目标仓库的 Contents 读写权限',
    };
  } catch (err) {
    return { ok: false, repos: [], message: err instanceof Error ? err.message : '自动识别失败' };
  }
}

export async function createGithubSyncRepo(
  token: string,
  repoName = 'inktree-data',
  apiBaseUrl?: string
): Promise<{ ok: boolean; repo?: GithubRepoOption; message: string }> {
  const cleanToken = token.trim();
  const cleanName = repoName.trim() || 'inktree-data';
  if (!cleanToken) {
    return { ok: false, message: '请先填写访问令牌（Token）' };
  }
  const apiBase = (apiBaseUrl?.trim() || 'https://api.github.com').replace(/\/+$/, '');
  try {
    const res = await getHttpClient().request({
      url: `${apiBase}/user/repos`,
      method: 'POST',
      headers: githubApiHeaders(cleanToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: cleanName,
        private: true,
        auto_init: true,
        description: '墨纲 InkTree 思维导图私有同步仓库',
      }),
    });
    if (res.status === 201) {
      const created = JSON.parse(await res.text()) as RawGithubRepo;
      return {
        ok: true,
        repo: toRepoOption(created),
        message: `已自动创建私有仓库 ${created.full_name}`,
      };
    }
    if (res.status === 401) {
      return { ok: false, message: 'Token 无效或已过期' };
    }
    if (res.status === 403 || res.status === 404) {
      return {
        ok: false,
        message: '当前 Token 无自动建库权限（单仓库 Fine-grained PAT 属正常情况），请点上方「去建私有库」手动创建',
      };
    }
    const errText = await res.text();
    if (res.status === 422 && errText.toLowerCase().includes('already exists')) {
      return { ok: false, message: `仓库 ${cleanName} 已存在，请直接选择或填写` };
    }
    return { ok: false, message: `创建仓库失败（HTTP ${res.status}）` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '创建仓库失败' };
  }
}

interface GithubEtagCacheEntry {
  foldersEtag?: string;
  foldersData?: { content: string; version: string };
  mapsEtag?: string;
  mapsData?: RemoteFileMeta[];
}

const githubEtagCache = new Map<string, GithubEtagCacheEntry>();

export function clearGithubEtagCache(remoteKey?: string): void {
  if (remoteKey) {
    githubEtagCache.delete(remoteKey);
  } else {
    githubEtagCache.clear();
  }
}

export class GithubSyncAdapter implements SyncAdapter {
  public readonly remoteKey: string;
  private readonly cfg: GithubSyncConfig;
  private readonly apiBase: string;
  private readonly basePath: string;

  constructor(cfg: GithubSyncConfig) {
    this.cfg = {
      ...cfg,
      owner: cfg.owner.trim(),
      repo: cfg.repo.trim(),
      branch: cfg.branch.trim() || 'main',
      token: cfg.token.trim(),
      basePath: sanitizeBasePath(cfg.basePath || 'inktree'),
    };
    this.apiBase = (cfg.apiBaseUrl?.trim() || 'https://api.github.com').replace(/\/+$/, '');
    this.basePath = this.cfg.basePath;
    this.remoteKey = `github:${this.cfg.owner}/${this.cfg.repo}@${this.cfg.branch}:${this.basePath}`;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...extra,
    };
  }

  private repoPath(relPath: string): string {
    const clean = [this.basePath, trimSlashes(relPath)].filter(Boolean).join('/');
    return encodePathSegments(clean);
  }

  private contentUrl(relPath: string, withRef = false): string {
    const url = `${this.apiBase}/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(
      this.cfg.repo
    )}/contents/${this.repoPath(relPath)}`;
    return withRef ? `${url}?ref=${encodeURIComponent(this.cfg.branch)}` : url;
  }

  private handleCommonErrors(res: HttpResponse): void {
    if (res.status === 401) {
      throw new SyncAuthError('GitHub Token 无效或已过期，请检查配置');
    }
    if (res.status === 403 && res.headers['x-ratelimit-remaining'] === '0') {
      throw new SyncRateLimitError('GitHub API 请求达到上限，请稍后重试', 90_000);
    }
    if (res.status === 403) {
      throw new SyncAuthError('GitHub 权限不足：请确认 Token 已勾选该仓库 Contents 读写权限');
    }
    if (res.status === 429) {
      throw new SyncRateLimitError('GitHub API 限流，已自动退避', 60_000);
    }
  }

  async testConnection(): Promise<{
    ok: boolean;
    message: string;
    defaultBranch?: string;
    isEmptyRepo?: boolean;
  }> {
    try {
      if (!this.cfg.owner || !this.cfg.repo || !this.cfg.token) {
        return { ok: false, message: '请先填入访问令牌并选择（或粘贴）目标仓库' };
      }
      const res = await getHttpClient().request({
        url: `${this.apiBase}/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(
          this.cfg.repo
        )}`,
        method: 'GET',
        headers: this.headers(),
      });
      if (res.status === 200) {
        const data = JSON.parse(await res.text()) as {
          full_name?: string;
          private?: boolean;
          default_branch?: string;
          size?: number;
          permissions?: { push?: boolean };
        };
        if (data.permissions && data.permissions.push === false) {
          return {
            ok: false,
            message: `已找到仓库 ${data.full_name}，但当前 Token 没有写入权限`,
          };
        }
        const isEmptyRepo = data.size === 0;
        const kindLabel = data.private ? '私有仓库' : '公开仓库';
        return {
          ok: true,
          defaultBranch: data.default_branch || 'main',
          isEmptyRepo,
          message: isEmptyRepo
            ? `连接成功：${data.full_name}（${kindLabel}，空仓库，首次同步将自动初始化）`
            : `连接成功：${data.full_name}（${kindLabel}）`,
        };
      }
      if (res.status === 404) {
        return { ok: false, message: '未找到指定仓库，或 Token 无权访问该私有仓库' };
      }
      this.handleCommonErrors(res);
      return { ok: false, message: `连接失败（HTTP ${res.status}）` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : '连接失败' };
    }
  }

  async listMaps(): Promise<RemoteFileMeta[]> {
    const cache = githubEtagCache.get(this.remoteKey);
    const extra: Record<string, string> = {};
    if (cache?.mapsEtag && cache.mapsData) {
      extra['If-None-Match'] = cache.mapsEtag;
    }

    const res = await getHttpClient().request({
      url: this.contentUrl('maps', true),
      method: 'GET',
      headers: this.headers(extra),
    });
    if (res.status === 304 && cache?.mapsData) {
      return cache.mapsData;
    }
    if (res.status === 404) {
      if (cache) {
        delete cache.mapsEtag;
        delete cache.mapsData;
      }
      return [];
    }
    if (res.status === 409) {
      const txt = await res.text();
      if (txt.toLowerCase().includes('empty')) {
        if (cache) {
          delete cache.mapsEtag;
          delete cache.mapsData;
        }
        return [];
      }
    }
    if (res.status === 401 || res.status === 403) {
      if (cache) {
        delete cache.mapsEtag;
        delete cache.mapsData;
      }
    }
    this.handleCommonErrors(res);
    if (res.status !== 200) {
      throw new Error(`拉取云端导图列表失败（HTTP ${res.status}）`);
    }
    const items = JSON.parse(await res.text()) as Array<{
      name: string;
      path: string;
      sha: string;
      type: string;
    }>;
    const result = !Array.isArray(items)
      ? []
      : items
          .filter((item) => item.type === 'file' && item.name.endsWith('.json'))
          .map((item) => ({
            id: item.name.slice(0, -5),
            path: item.path,
            version: item.sha,
          }));
    const etag = res.headers['etag'];
    if (etag) {
      githubEtagCache.set(this.remoteKey, {
        ...cache,
        mapsEtag: etag,
        mapsData: result,
      });
    }
    return result;
  }

  private async readJsonFile(relPath: string): Promise<{ content: string; version: string } | null> {
    const res = await getHttpClient().request({
      url: this.contentUrl(relPath, true),
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    if (res.status === 409) {
      const txt = await res.text();
      if (txt.toLowerCase().includes('empty')) return null;
    }
    this.handleCommonErrors(res);
    if (res.status !== 200) {
      throw new Error(`读取云端文件失败（HTTP ${res.status}）`);
    }
    const data = JSON.parse(await res.text()) as {
      sha: string;
      content?: string;
      encoding?: string;
    };
    if (data.content && data.encoding === 'base64') {
      return { content: base64ToUtf8(data.content), version: data.sha };
    }
    // Fallback to Git Blob API for files > 1MB
    const blobRes = await getHttpClient().request({
      url: `${this.apiBase}/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(
        this.cfg.repo
      )}/git/blobs/${encodeURIComponent(data.sha)}`,
      method: 'GET',
      headers: this.headers(),
    });
    this.handleCommonErrors(blobRes);
    if (blobRes.status !== 200) {
      throw new Error(`读取云端大文件失败（HTTP ${blobRes.status}）`);
    }
    const blobData = JSON.parse(await blobRes.text()) as { content: string };
    return { content: base64ToUtf8(blobData.content), version: data.sha };
  }

  private async writeJsonFile(
    relPath: string,
    content: string,
    expectedVersion: string | null,
    commitMessage: string
  ): Promise<{ version: string }> {
    const payload: Record<string, string> = {
      message: commitMessage,
      content: utf8ToBase64(content),
      branch: this.cfg.branch,
    };
    if (expectedVersion) {
      payload.sha = expectedVersion;
    }
    const res = await getHttpClient().request({
      url: this.contentUrl(relPath, false),
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (res.status === 409) {
      throw new SyncConflictError('GitHub 云端文件已发生变更，请先处理冲突');
    }
    if (res.status === 422) {
      const txt = await res.text();
      if (txt.toLowerCase().includes('sha')) {
        throw new SyncConflictError('GitHub 文件指纹（SHA）不匹配，云端存在更新版本');
      }
      throw new Error(`GitHub 写入校验失败：${txt}`);
    }
    this.handleCommonErrors(res);
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(`写入云端文件失败（HTTP ${res.status}）`);
    }
    const data = JSON.parse(await res.text()) as { content: { sha: string } };
    return { version: data.content.sha };
  }

  async readMap(id: string): Promise<{ content: string; version: string } | null> {
    return this.readJsonFile(`maps/${id}.json`);
  }

  async writeMap(
    id: string,
    content: string,
    expectedVersion: string | null
  ): Promise<{ version: string }> {
    const res = await this.writeJsonFile(
      `maps/${id}.json`,
      content,
      expectedVersion,
      `InkTree sync map: ${id}`
    );
    const cache = githubEtagCache.get(this.remoteKey);
    if (cache) {
      delete cache.mapsEtag;
      delete cache.mapsData;
    }
    return res;
  }

  async deleteMap(id: string, expectedVersion?: string | null): Promise<void> {
    let sha = expectedVersion ?? null;
    if (!sha) {
      const existing = await this.readMap(id);
      if (!existing) return;
      sha = existing.version;
    }
    const res = await getHttpClient().request({
      url: this.contentUrl(`maps/${id}.json`, false),
      method: 'DELETE',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        message: `InkTree delete map: ${id}`,
        sha,
        branch: this.cfg.branch,
      }),
    });
    if (res.status === 404) return;
    if (res.status === 409) {
      throw new SyncConflictError('云端导图已被其他设备修改，取消删除');
    }
    this.handleCommonErrors(res);
    if (res.status !== 200) {
      throw new Error(`删除云端导图失败（HTTP ${res.status}）`);
    }
    const cache = githubEtagCache.get(this.remoteKey);
    if (cache) {
      delete cache.mapsEtag;
      delete cache.mapsData;
    }
  }

  async readFolders(): Promise<{ content: string; version: string } | null> {
    const cache = githubEtagCache.get(this.remoteKey);
    const extra: Record<string, string> = {};
    if (cache?.foldersEtag && cache.foldersData) {
      extra['If-None-Match'] = cache.foldersEtag;
    }

    const res = await getHttpClient().request({
      url: this.contentUrl('folders.json', true),
      method: 'GET',
      headers: this.headers(extra),
    });
    if (res.status === 304 && cache?.foldersData) {
      return cache.foldersData;
    }
    if (res.status === 404) {
      if (cache) {
        delete cache.foldersEtag;
        delete cache.foldersData;
      }
      return null;
    }
    if (res.status === 409) {
      const txt = await res.text();
      if (txt.toLowerCase().includes('empty')) {
        if (cache) {
          delete cache.foldersEtag;
          delete cache.foldersData;
        }
        return null;
      }
    }
    if (res.status === 401 || res.status === 403) {
      if (cache) {
        delete cache.foldersEtag;
        delete cache.foldersData;
      }
    }
    this.handleCommonErrors(res);
    if (res.status !== 200) {
      throw new Error(`读取云端文件失败（HTTP ${res.status}）`);
    }
    const data = JSON.parse(await res.text()) as {
      sha: string;
      content?: string;
      encoding?: string;
    };
    let parsed: { content: string; version: string };
    if (data.content && data.encoding === 'base64') {
      parsed = { content: base64ToUtf8(data.content), version: data.sha };
    } else {
      const blobRes = await getHttpClient().request({
        url: `${this.apiBase}/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(
          this.cfg.repo
        )}/git/blobs/${encodeURIComponent(data.sha)}`,
        method: 'GET',
        headers: this.headers(),
      });
      this.handleCommonErrors(blobRes);
      if (blobRes.status !== 200) {
        throw new Error(`读取云端大文件失败（HTTP ${blobRes.status}）`);
      }
      const blobData = JSON.parse(await blobRes.text()) as { content: string };
      parsed = { content: base64ToUtf8(blobData.content), version: data.sha };
    }

    const etag = res.headers['etag'];
    if (etag) {
      githubEtagCache.set(this.remoteKey, {
        ...cache,
        foldersEtag: etag,
        foldersData: parsed,
      });
    }
    return parsed;
  }

  async writeFolders(
    content: string,
    expectedVersion: string | null
  ): Promise<{ version: string }> {
    const res = await this.writeJsonFile(
      'folders.json',
      content,
      expectedVersion,
      'InkTree sync folders'
    );
    const cache = githubEtagCache.get(this.remoteKey);
    if (cache) {
      delete cache.foldersEtag;
      delete cache.foldersData;
    }
    return res;
  }

  async readAsset(hash: string, mimeType?: string): Promise<Uint8Array | null> {
    const ext = extFromMime(mimeType);
    const tryPaths = [`assets/${hash}.${ext}`];
    if (ext !== 'webp') tryPaths.push(`assets/${hash}.webp`);
    if (ext !== 'jpg') tryPaths.push(`assets/${hash}.jpg`);

    for (const relPath of tryPaths) {
      const res = await getHttpClient().request({
        url: this.contentUrl(relPath, true),
        method: 'GET',
        headers: this.headers(),
      });
      if (res.status === 404) continue;
      this.handleCommonErrors(res);
      if (res.status !== 200) continue;
      const data = JSON.parse(await res.text()) as {
        sha: string;
        content?: string;
        encoding?: string;
      };
      if (data.content && data.encoding === 'base64') {
        return base64ToBytes(data.content);
      }
      const blobRes = await getHttpClient().request({
        url: `${this.apiBase}/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(
          this.cfg.repo
        )}/git/blobs/${encodeURIComponent(data.sha)}`,
        method: 'GET',
        headers: this.headers(),
      });
      if (blobRes.status === 200) {
        const blobData = JSON.parse(await blobRes.text()) as { content: string };
        return base64ToBytes(blobData.content);
      }
    }
    return null;
  }

  async writeAsset(hash: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    const relPath = `assets/${hash}.${extFromMime(mimeType)}`;
    // Directly PUT without sha: immutable content-addressed asset returns 422 if already present,
    // saving a full GET blob download on every upload check.
    const res = await getHttpClient().request({
      url: this.contentUrl(relPath, false),
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        message: `InkTree upload asset: ${hash.slice(0, 12)}`,
        content: bytesToBase64(bytes),
        branch: this.cfg.branch,
      }),
    });
    if (res.status === 200 || res.status === 201) {
      return;
    }
    if (res.status === 422) {
      const txt = await res.text();
      if (txt.toLowerCase().includes('sha')) {
        // Already exists on remote (immutable content-addressed file)
        return;
      }
      throw new Error(`上传图片校验失败：${txt}`);
    }
    this.handleCommonErrors(res);
    throw new Error(`上传图片资源失败（HTTP ${res.status}）`);
  }
}
