import { SyncNetworkError, type GithubSyncConfig } from '../types/sync';
import { createGithubSyncRepo, inspectGithubToken } from './githubAdapter';
import { getHttpClient } from './httpClient';

export const GITHUB_OAUTH_CLIENT_ID =
  (import.meta.env.VITE_GITHUB_OAUTH_CLIENT_ID as string | undefined)?.trim() ||
  'Ov23li2UYI78fpta1T9Z';

export interface GithubDeviceCodeResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export type GithubDevicePollResult =
  | { status: 'pending'; interval?: number }
  | { status: 'authorized'; accessToken: string; tokenType: string; scope: string }
  | { status: 'expired'; message: string }
  | { status: 'denied'; message: string }
  | { status: 'network_error'; message: string }
  | { status: 'error'; message: string };

export interface AutoBindGithubResult {
  ok: boolean;
  config?: GithubSyncConfig;
  createdRepo?: boolean;
  message: string;
}

interface RawDeviceCodePayload {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  expires_in?: number | string;
  interval?: number | string;
  error?: string;
  error_description?: string;
}

interface RawDeviceTokenPayload {
  access_token?: string;
  token_type?: string;
  scope?: string;
  interval?: number | string;
  error?: string;
  error_description?: string;
}

interface RawRepoDetail {
  name?: string;
  default_branch?: string;
  owner?: { login?: string };
}

function githubApiHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

export async function requestGithubDeviceCode(
  clientId: string = GITHUB_OAUTH_CLIENT_ID,
  scope = 'repo'
): Promise<GithubDeviceCodeResponse> {
  const cleanClientId = clientId.trim();
  if (!cleanClientId) {
    throw new Error('未配置 GitHub OAuth Client ID');
  }

  try {
    const res = await getHttpClient().request({
      url: 'https://github.com/login/device/code',
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: cleanClientId,
        scope,
      }).toString(),
    });

    const data = JSON.parse(await res.text()) as RawDeviceCodePayload;
    if (!res.status || res.status >= 400 || !data.device_code || !data.user_code || !data.verification_uri) {
      throw new Error(data.error_description || data.error || '无法获取 GitHub 设备授权码');
    }

    return {
      deviceCode: data.device_code,
      userCode: data.user_code,
      verificationUri: data.verification_uri,
      expiresIn: Number(data.expires_in) || 900,
      interval: Math.max(5, Number(data.interval) || 5),
    };
  } catch (err) {
    if (err instanceof SyncNetworkError && err.isCorsLikely) {
      throw new Error(
        'GitHub 一键设备授权受浏览器跨域限制，请在 Windows / 安卓原生客户端中使用；网页版 / iPhone PWA 推荐通过「扫码同步配置」导入。'
      );
    }
    throw err instanceof Error ? err : new Error('请求 GitHub 设备授权码失败');
  }
}

export async function pollGithubDeviceToken(
  deviceCode: string,
  clientId: string = GITHUB_OAUTH_CLIENT_ID
): Promise<GithubDevicePollResult> {
  const cleanClientId = clientId.trim();
  const cleanDeviceCode = deviceCode.trim();
  if (!cleanClientId || !cleanDeviceCode) {
    return { status: 'error', message: '缺少设备授权参数' };
  }

  try {
    const res = await getHttpClient().request({
      url: 'https://github.com/login/oauth/access_token',
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: cleanClientId,
        device_code: cleanDeviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }).toString(),
    });

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return { status: 'network_error', message: `GitHub 服务暂时繁忙（HTTP ${res.status}），正在重试…` };
    }

    const data = JSON.parse(await res.text()) as RawDeviceTokenPayload;
    if (data.access_token) {
      return {
        status: 'authorized',
        accessToken: data.access_token,
        tokenType: data.token_type || 'bearer',
        scope: data.scope || '',
      };
    }

    if (data.error === 'authorization_pending') {
      return { status: 'pending' };
    }
    if (data.error === 'slow_down') {
      return {
        status: 'pending',
        interval: Math.max(10, Number(data.interval) || 10),
      };
    }
    if (data.error === 'expired_token') {
      return { status: 'expired', message: '授权码已过期，请重新点击获取' };
    }
    if (data.error === 'access_denied') {
      return { status: 'denied', message: '你取消了 GitHub 授权' };
    }

    return {
      status: 'error',
      message: data.error_description || data.error || 'GitHub 授权失败',
    };
  } catch (err) {
    if (err instanceof SyncNetworkError && err.isCorsLikely) {
      return {
        status: 'error',
        message: '授权请求被浏览器跨域拦截，请在桌面或安卓客户端中重试',
      };
    }
    if (err instanceof SyncNetworkError) {
      return {
        status: 'network_error',
        message: err.message || '网络波动，正在自动重试轮询…',
      };
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : '轮询 GitHub 授权状态失败',
    };
  }
}

export async function autoProvisionGithubSyncRepo(
  token: string,
  desiredRepoName = 'inktree-data',
  basePath = 'inktree',
  apiBaseUrl = 'https://api.github.com'
): Promise<AutoBindGithubResult> {
  const cleanToken = token.trim();
  const cleanRepoName = desiredRepoName.trim() || 'inktree-data';
  const cleanBasePath = basePath.trim() || 'inktree';
  const apiBase = apiBaseUrl.replace(/\/+$/, '');
  const customApiBase =
    apiBase && apiBase.toLowerCase() !== 'https://api.github.com' ? apiBase : undefined;
  const apiOpt = customApiBase ? { apiBaseUrl: customApiBase } : {};

  if (!cleanToken) {
    return { ok: false, message: '缺少 GitHub 访问令牌' };
  }

  const inspected = await inspectGithubToken(cleanToken, apiBase);
  const targetLower = cleanRepoName.toLowerCase();
  const usernameLower = inspected.username?.toLowerCase();

  // 1. Check existing writable repos returned by /user/repos
  const matchingRepos = inspected.repos.filter((r) => r.name.toLowerCase() === targetLower);
  const ownedMatch = usernameLower
    ? matchingRepos.find((r) => r.owner.toLowerCase() === usernameLower)
    : undefined;
  const bestMatch = ownedMatch ?? matchingRepos[0];

  if (bestMatch) {
    return {
      ok: true,
      createdRepo: false,
      config: {
        provider: 'github',
        owner: bestMatch.owner,
        repo: bestMatch.name,
        branch: bestMatch.defaultBranch || 'main',
        token: cleanToken,
        basePath: cleanBasePath,
        ...apiOpt,
      },
      message: `已登录 @${bestMatch.owner} 并自动绑定已有仓库 ${bestMatch.owner}/${bestMatch.name}`,
    };
  }

  // 2. Probe GET /repos/:owner/:repo directly when username is known
  if (inspected.username) {
    try {
      const probeRes = await getHttpClient().request({
        url: `${apiBase}/repos/${encodeURIComponent(inspected.username)}/${encodeURIComponent(cleanRepoName)}`,
        method: 'GET',
        headers: githubApiHeaders(cleanToken),
      });
      if (probeRes.status === 200) {
        const detail = JSON.parse(await probeRes.text()) as RawRepoDetail;
        const owner = detail.owner?.login || inspected.username;
        const repo = detail.name || cleanRepoName;
        const branch = detail.default_branch || 'main';
        return {
          ok: true,
          createdRepo: false,
          config: {
            provider: 'github',
            owner,
            repo,
            branch,
            token: cleanToken,
            basePath: cleanBasePath,
            ...apiOpt,
          },
          message: `已登录 @${owner} 并自动绑定已有仓库 ${owner}/${repo}`,
        };
      }
    } catch {
      // Proceed to creation attempt
    }
  }

  // 3. Create new private repository with auto_init
  const created = await createGithubSyncRepo(cleanToken, cleanRepoName, apiBase);
  if (created.ok && created.repo) {
    return {
      ok: true,
      createdRepo: true,
      config: {
        provider: 'github',
        owner: created.repo.owner,
        repo: created.repo.name,
        branch: created.repo.defaultBranch || 'main',
        token: cleanToken,
        basePath: cleanBasePath,
        ...apiOpt,
      },
      message: `已登录 @${created.repo.owner} 并自动创建私有仓库 ${created.repo.owner}/${created.repo.name}`,
    };
  }

  return {
    ok: false,
    message: created.message || '自动创建同步仓库失败，请手动选择或创建仓库',
  };
}
