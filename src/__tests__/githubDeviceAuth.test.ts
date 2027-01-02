import { afterEach, describe, expect, it } from 'vitest';
import {
  autoProvisionGithubSyncRepo,
  pollGithubDeviceToken,
  requestGithubDeviceCode,
} from '../sync/githubDeviceAuth';
import { getHttpClient, setHttpClient, type HttpRequest, type HttpResponse } from '../sync/httpClient';
import { SyncNetworkError } from '../types/sync';

const originalClient = getHttpClient();

afterEach(() => {
  setHttpClient(originalClient);
});

function mockResp(
  status: number,
  body = '',
  headers: Record<string, string> = {}
): HttpResponse {
  return {
    status,
    statusText: '',
    headers,
    text: async () => body,
    bytes: async () => new TextEncoder().encode(body),
  };
}

describe('githubDeviceAuth', () => {
  it('requestGithubDeviceCode posts form-encoded client_id and scope without client_secret', async () => {
    let captured: HttpRequest | undefined;
    setHttpClient({
      async request(req: HttpRequest) {
        captured = req;
        return mockResp(
          200,
          JSON.stringify({
            device_code: 'dev_123',
            user_code: 'WDJB-MJHT',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 5,
          })
        );
      },
    });

    const res = await requestGithubDeviceCode('Ov23liTestClient', 'repo');
    expect(captured?.method).toBe('POST');
    expect(captured?.url).toBe('https://github.com/login/device/code');
    expect(captured?.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    const bodyStr = String(captured?.body ?? '');
    expect(bodyStr).toContain('client_id=Ov23liTestClient');
    expect(bodyStr).toContain('scope=repo');
    expect(bodyStr).not.toContain('client_secret');
    expect(res).toEqual({
      deviceCode: 'dev_123',
      userCode: 'WDJB-MJHT',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
      interval: 5,
    });
  });

  it('pollGithubDeviceToken handles pending, slow_down, expired, denied, and authorized without client_secret', async () => {
    const queue = [
      { error: 'authorization_pending' },
      { error: 'slow_down', interval: 12 },
      { error: 'expired_token' },
      { error: 'access_denied' },
      { access_token: 'gho_abc', token_type: 'bearer', scope: 'repo' },
    ];
    const bodies: string[] = [];

    setHttpClient({
      async request(req: HttpRequest) {
        bodies.push(String(req.body ?? ''));
        return mockResp(200, JSON.stringify(queue.shift()));
      },
    });

    expect(await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).toEqual({
      status: 'pending',
    });
    expect(await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).toEqual({
      status: 'pending',
      interval: 12,
    });
    expect((await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).status).toBe('expired');
    expect((await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).status).toBe('denied');
    expect(await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).toEqual({
      status: 'authorized',
      accessToken: 'gho_abc',
      tokenType: 'bearer',
      scope: 'repo',
    });

    for (const body of bodies) {
      expect(body).not.toContain('client_secret');
      expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code');
    }
  });

  it('autoProvisionGithubSyncRepo reuses existing inktree-data repo from /user/repos without creating a new one', async () => {
    const calls: string[] = [];
    setHttpClient({
      async request(req: HttpRequest) {
        calls.push(`${req.method} ${req.url}`);
        if (req.url.endsWith('/user')) {
          return mockResp(200, JSON.stringify({ login: 'alice' }));
        }
        if (req.url.includes('/user/repos')) {
          return mockResp(
            200,
            JSON.stringify([
              {
                name: 'inktree-data',
                full_name: 'alice/inktree-data',
                private: true,
                default_branch: 'main',
                size: 12,
                owner: { login: 'alice' },
                permissions: { push: true },
              },
            ])
          );
        }
        return mockResp(404);
      },
    });

    const res = await autoProvisionGithubSyncRepo('gho_token', 'inktree-data', 'inktree');
    expect(res.ok).toBe(true);
    expect(res.createdRepo).toBe(false);
    expect(res.config).toEqual({
      provider: 'github',
      owner: 'alice',
      repo: 'inktree-data',
      branch: 'main',
      token: 'gho_token',
      basePath: 'inktree',
    });
    expect(calls.some((c) => c.startsWith('POST '))).toBe(false);
  });

  it('autoProvisionGithubSyncRepo probes GET /repos/:owner/:repo and reuses it if missing from list', async () => {
    const calls: string[] = [];
    setHttpClient({
      async request(req: HttpRequest) {
        calls.push(`${req.method} ${req.url}`);
        if (req.url.endsWith('/user')) {
          return mockResp(200, JSON.stringify({ login: 'alice' }));
        }
        if (req.url.includes('/user/repos')) {
          return mockResp(200, JSON.stringify([]));
        }
        if (req.method === 'GET' && req.url.endsWith('/repos/alice/inktree-data')) {
          return mockResp(
            200,
            JSON.stringify({
              name: 'inktree-data',
              default_branch: 'master',
              owner: { login: 'alice' },
            })
          );
        }
        return mockResp(404);
      },
    });

    const res = await autoProvisionGithubSyncRepo('gho_token', 'inktree-data', 'notes');
    expect(res.ok).toBe(true);
    expect(res.createdRepo).toBe(false);
    expect(res.config?.branch).toBe('master');
    expect(res.config?.basePath).toBe('notes');
    expect(calls.some((c) => c.startsWith('POST '))).toBe(false);
  });

  it('autoProvisionGithubSyncRepo creates private repo via POST /user/repos when repo does not exist', async () => {
    let postBody: Record<string, unknown> | undefined;
    setHttpClient({
      async request(req: HttpRequest) {
        if (req.url.endsWith('/user')) {
          return mockResp(200, JSON.stringify({ login: 'alice' }));
        }
        if (req.method === 'GET' && req.url.includes('/user/repos')) {
          return mockResp(200, JSON.stringify([]));
        }
        if (req.method === 'GET' && req.url.endsWith('/repos/alice/inktree-data')) {
          return mockResp(404, '{"message":"Not Found"}');
        }
        if (req.method === 'POST' && req.url.endsWith('/user/repos')) {
          postBody = JSON.parse(String(req.body ?? '{}')) as Record<string, unknown>;
          return mockResp(
            201,
            JSON.stringify({
              name: 'inktree-data',
              full_name: 'alice/inktree-data',
              private: true,
              default_branch: 'main',
              size: 1,
              owner: { login: 'alice' },
              permissions: { push: true },
            })
          );
        }
        return mockResp(404);
      },
    });

    const res = await autoProvisionGithubSyncRepo('gho_token', 'inktree-data', 'inktree');
    expect(res.ok).toBe(true);
    expect(res.createdRepo).toBe(true);
    expect(postBody).toMatchObject({
      name: 'inktree-data',
      private: true,
      auto_init: true,
    });
    expect(res.config).toEqual({
      provider: 'github',
      owner: 'alice',
      repo: 'inktree-data',
      branch: 'main',
      token: 'gho_token',
      basePath: 'inktree',
    });
  });

  it('autoProvisionGithubSyncRepo preserves custom apiBaseUrl across returned config', async () => {
    setHttpClient({
      async request(req: HttpRequest) {
        if (req.url.endsWith('/user')) {
          return mockResp(200, JSON.stringify({ login: 'alice' }));
        }
        if (req.url.includes('/user/repos')) {
          return mockResp(
            200,
            JSON.stringify([
              {
                name: 'inktree-data',
                full_name: 'alice/inktree-data',
                private: true,
                default_branch: 'main',
                size: 12,
                owner: { login: 'alice' },
                permissions: { push: true },
              },
            ])
          );
        }
        return mockResp(404);
      },
    });

    const res = await autoProvisionGithubSyncRepo(
      'gho_token',
      'inktree-data',
      'inktree',
      'https://gh-proxy.example.workers.dev'
    );
    expect(res.ok).toBe(true);
    expect(res.config?.apiBaseUrl).toBe('https://gh-proxy.example.workers.dev');
  });

  it('pollGithubDeviceToken returns network_error on transient SyncNetworkError or 502/503', async () => {
    setHttpClient({
      async request() {
        throw new SyncNetworkError('网络超时', false);
      },
    });
    expect((await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).status).toBe(
      'network_error'
    );

    setHttpClient({
      async request() {
        return mockResp(503, 'Service Unavailable');
      },
    });
    expect((await pollGithubDeviceToken('dev_123', 'Ov23liTestClient')).status).toBe(
      'network_error'
    );
  });
});
