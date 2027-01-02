import { afterEach, describe, expect, it } from 'vitest';
import {
  clearGithubEtagCache,
  GithubSyncAdapter,
  inspectGithubToken,
  parseGithubRepoInput,
} from '../sync/githubAdapter';
import { clearWebDavCache, WebDavSyncAdapter } from '../sync/webdavAdapter';
import { getHttpClient, setHttpClient, type HttpRequest, type HttpResponse } from '../sync/httpClient';
import { SyncConflictError, SyncNetworkError } from '../types/sync';

const originalClient = getHttpClient();

afterEach(() => {
  setHttpClient(originalClient);
  clearGithubEtagCache();
  clearWebDavCache();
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

describe('sync adapters', () => {
  it('GithubSyncAdapter.writeAsset sends PUT directly without redundant GET and ignores 422 sha exists', async () => {
    const methods: string[] = [];
    setHttpClient({
      async request(req: HttpRequest) {
        methods.push(req.method);
        return mockResp(422, JSON.stringify({ message: 'Invalid request.\n\n"sha" wasn\'t supplied.' }));
      },
    });

    const adapter = new GithubSyncAdapter({
      provider: 'github',
      owner: 'alice',
      repo: 'inktree-data',
      branch: 'main',
      token: 'ghp_test',
      basePath: 'inktree',
    });

    await adapter.writeAsset('deadbeef', new Uint8Array([1, 2, 3]), 'image/webp');
    expect(methods).toEqual(['PUT']);
  });

  it('GithubSyncAdapter rejects path traversal in basePath', () => {
    expect(
      () =>
        new GithubSyncAdapter({
          provider: 'github',
          owner: 'alice',
          repo: 'inktree-data',
          branch: 'main',
          token: 'ghp_test',
          basePath: '../secret',
        })
    ).toThrow();
  });

  it('WebDavSyncAdapter parses PROPFIND XML safely with malformed percent-encoding and ignores self dir', async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <D:multistatus xmlns:D="DAV:">
        <D:response>
          <D:href>/dav/InkTree/maps/</D:href>
          <D:propstat><D:prop></D:prop></D:propstat>
        </D:response>
        <D:response>
          <D:href>/dav/InkTree/maps/doc_100%ZZ.json</D:href>
          <D:propstat><D:prop><D:getetag>"abc123"</D:getetag></D:prop></D:propstat>
        </D:response>
        <D:response>
          <D:href>/dav/InkTree/maps/doc_ok.json</D:href>
          <D:propstat><D:prop><D:getetag>W/"etag-2"</D:getetag></D:prop></D:propstat>
        </D:response>
      </D:multistatus>`;

    setHttpClient({
      async request(req: HttpRequest) {
        if (req.method === 'MKCOL') return mockResp(405);
        if (req.method === 'PROPFIND') return mockResp(207, xml);
        return mockResp(404);
      },
    });

    const adapter = new WebDavSyncAdapter({
      provider: 'webdav',
      url: 'https://dav.jianguoyun.com/dav/InkTree',
      username: 'u@example.com',
      password: 'secret',
    });

    const list = await adapter.listMaps();
    expect(list.map((m) => [m.id, m.version])).toEqual([
      ['doc_100%ZZ', 'abc123'],
      ['doc_ok', 'etag-2'],
    ]);
  });

  it('WebDavSyncAdapter throws SyncConflictError on HEAD ETag mismatch', async () => {
    setHttpClient({
      async request(req: HttpRequest) {
        if (req.method === 'MKCOL') return mockResp(405);
        if (req.method === 'HEAD') return mockResp(200, '', { etag: '"server-new-etag"' });
        return mockResp(200);
      },
    });

    const adapter = new WebDavSyncAdapter({
      provider: 'webdav',
      url: 'https://dav.jianguoyun.com/dav/InkTree',
      username: 'u@example.com',
      password: 'secret',
    });

    await expect(adapter.writeMap('doc1', '{}', 'old-etag')).rejects.toBeInstanceOf(
      SyncConflictError
    );
  });

  it('parseGithubRepoInput handles HTTPS URL, SSH URL, owner/repo, and bare repo name', () => {
    expect(parseGithubRepoInput('https://github.com/alice/inktree-data')).toEqual({
      owner: 'alice',
      repo: 'inktree-data',
    });
    expect(parseGithubRepoInput('https://github.com/alice/inktree-data.git/tree/main')).toEqual({
      owner: 'alice',
      repo: 'inktree-data',
    });
    expect(parseGithubRepoInput('git@github.com:alice/inktree-data.git')).toEqual({
      owner: 'alice',
      repo: 'inktree-data',
    });
    expect(parseGithubRepoInput('alice/inktree-data')).toEqual({
      owner: 'alice',
      repo: 'inktree-data',
    });
    expect(parseGithubRepoInput('inktree-data')).toEqual({
      repo: 'inktree-data',
    });
  });

  it('inspectGithubToken discovers single-repo Fine-grained PAT even when /user returns 403', async () => {
    setHttpClient({
      async request(req: HttpRequest) {
        if (req.url.endsWith('/user')) return mockResp(403, '{"message":"Resource not accessible"}');
        if (req.url.includes('/user/repos')) {
          return mockResp(
            200,
            JSON.stringify([
              {
                name: 'other-repo',
                full_name: 'alice/other-repo',
                private: false,
                default_branch: 'master',
                size: 100,
                owner: { login: 'alice' },
                permissions: { push: true },
              },
              {
                name: 'inktree-data',
                full_name: 'alice/inktree-data',
                private: true,
                default_branch: 'main',
                size: 0,
                owner: { login: 'alice' },
                permissions: { push: true },
              },
            ])
          );
        }
        return mockResp(404);
      },
    });

    const res = await inspectGithubToken('github_pat_test');
    expect(res.ok).toBe(true);
    expect(res.username).toBe('alice');
    expect(res.repos[0].fullName).toBe('alice/inktree-data');
    expect(res.repos[0].isEmpty).toBe(true);
  });

  it('GithubSyncAdapter treats 409 empty repository as empty map list without throwing', async () => {
    setHttpClient({
      async request() {
        return mockResp(409, JSON.stringify({ message: 'Git Repository is empty.' }));
      },
    });

    const adapter = new GithubSyncAdapter({
      provider: 'github',
      owner: 'alice',
      repo: 'inktree-data',
      branch: 'main',
      token: 'ghp_test',
      basePath: 'inktree',
    });

    expect(await adapter.listMaps()).toEqual([]);
    expect(await adapter.readFolders()).toBeNull();
  });

  it('GithubSyncAdapter caches listMaps and readFolders with ETag 304 and invalidates on write', async () => {
    const sentIfNoneMatch: Array<string | undefined> = [];
    let callIdx = 0;

    setHttpClient({
      async request(req: HttpRequest) {
        if (req.method === 'GET' && req.url.includes('/contents/inktree/maps')) {
          sentIfNoneMatch.push(req.headers?.['If-None-Match']);
          callIdx += 1;
          if (callIdx === 1) {
            return mockResp(
              200,
              JSON.stringify([{ name: 'doc1.json', path: 'inktree/maps/doc1.json', sha: 'sha1', type: 'file' }]),
              { etag: '"maps-etag-1"' }
            );
          }
          if (callIdx === 2) {
            return mockResp(304, '', { etag: '"maps-etag-1"' });
          }
          return mockResp(
            200,
            JSON.stringify([{ name: 'doc1.json', path: 'inktree/maps/doc1.json', sha: 'sha2', type: 'file' }]),
            { etag: '"maps-etag-2"' }
          );
        }
        if (req.method === 'PUT' && req.url.includes('/contents/inktree/maps/doc1.json')) {
          return mockResp(200, JSON.stringify({ content: { sha: 'sha2' } }));
        }
        if (req.method === 'GET' && req.url.includes('/contents/inktree/folders.json')) {
          if (req.headers?.['If-None-Match'] === '"fld-etag-1"') {
            return mockResp(304, '', { etag: '"fld-etag-1"' });
          }
          return mockResp(
            200,
            JSON.stringify({ sha: 'fsha1', encoding: 'base64', content: btoa('[]') }),
            { etag: '"fld-etag-1"' }
          );
        }
        if (req.method === 'PUT' && req.url.includes('/contents/inktree/folders.json')) {
          return mockResp(200, JSON.stringify({ content: { sha: 'fsha2' } }));
        }
        return mockResp(404);
      },
    });

    const cfg = {
      provider: 'github' as const,
      owner: 'alice',
      repo: 'inktree-data',
      branch: 'main',
      token: 'ghp_test',
      basePath: 'inktree',
    };

    const a1 = new GithubSyncAdapter(cfg);
    const list1 = await a1.listMaps();
    expect(list1).toEqual([{ id: 'doc1', path: 'inktree/maps/doc1.json', version: 'sha1' }]);

    // Fresh adapter instance reuses cached ETag & handles 304
    const a2 = new GithubSyncAdapter(cfg);
    const list2 = await a2.listMaps();
    expect(list2).toEqual(list1);
    expect(sentIfNoneMatch).toEqual([undefined, '"maps-etag-1"']);

    // Writing invalidates maps cache
    await a2.writeMap('doc1', '{}', 'sha1');
    const list3 = await a2.listMaps();
    expect(list3[0].version).toBe('sha2');
    expect(sentIfNoneMatch[2]).toBeUndefined();

    // Folders ETag 304 and invalidation
    const f1 = await a2.readFolders();
    const f2 = await a2.readFolders();
    expect(f1).toEqual({ content: '[]', version: 'fsha1' });
    expect(f2).toEqual(f1);
    await a2.writeFolders('[]', 'fsha1');
  });

  it('defaultBrowserHttpClient aborts timed-out requests with SyncNetworkError', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new Error('The operation was aborted.');
          e.name = 'AbortError';
          reject(e);
        });
      })) as typeof fetch;

    try {
      await expect(
        originalClient.request({
          url: 'https://example.com/slow',
          method: 'GET',
          timeoutMs: 20,
          retries: 0,
        })
      ).rejects.toBeInstanceOf(SyncNetworkError);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('WebDavSyncAdapter caches ensured dirs across instances and supports folders ETag 304', async () => {
    let mkcolCount = 0;
    const sentIfNoneMatch: Array<string | undefined> = [];

    setHttpClient({
      async request(req: HttpRequest) {
        if (req.method === 'MKCOL') {
          mkcolCount += 1;
          return mockResp(405);
        }
        if (req.method === 'PROPFIND') {
          return mockResp(207, '<D:multistatus xmlns:D="DAV:"></D:multistatus>');
        }
        if (req.method === 'GET' && req.url.endsWith('/folders.json')) {
          sentIfNoneMatch.push(req.headers?.['If-None-Match']);
          if (req.headers?.['If-None-Match'] === '"dav-fld-1"') {
            return mockResp(304, '', { etag: '"dav-fld-1"' });
          }
          return mockResp(200, '[]', { etag: '"dav-fld-1"' });
        }
        return mockResp(404);
      },
    });

    const cfg = {
      provider: 'webdav' as const,
      url: 'https://dav.jianguoyun.com/dav/InkTreeTest',
      username: 'u@example.com',
      password: 'secret',
    };

    const a1 = new WebDavSyncAdapter(cfg);
    await a1.listMaps();
    expect(mkcolCount).toBe(3);

    // Second fresh instance skips redundant MKCOL
    const a2 = new WebDavSyncAdapter(cfg);
    await a2.listMaps();
    expect(mkcolCount).toBe(3);

    const f1 = await a2.readFolders();
    const f2 = await a2.readFolders();
    expect(f1).toEqual({ content: '[]', version: 'dav-fld-1' });
    expect(f2).toEqual(f1);
    expect(sentIfNoneMatch).toEqual([undefined, '"dav-fld-1"']);
  });

  it('defaultBrowserHttpClient retries transient 503 on GET and does not retry 401 or POST', async () => {
    const origFetch = globalThis.fetch;
    let getAttempts = 0;
    let authAttempts = 0;
    let postAttempts = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/flaky')) {
        getAttempts += 1;
        return new Response('err', { status: getAttempts === 1 ? 503 : 200 });
      }
      if (url.includes('/unauth')) {
        authAttempts += 1;
        return new Response('no', { status: 401 });
      }
      if (init?.method === 'POST') {
        postAttempts += 1;
        return new Response('err', { status: 503 });
      }
      return new Response('ok', { status: 200 });
    }) as typeof fetch;

    try {
      const r1 = await originalClient.request({ url: 'https://example.com/flaky', method: 'GET' });
      expect(r1.status).toBe(200);
      expect(getAttempts).toBe(2);

      const r2 = await originalClient.request({ url: 'https://example.com/unauth', method: 'GET' });
      expect(r2.status).toBe(401);
      expect(authAttempts).toBe(1);

      const r3 = await originalClient.request({ url: 'https://example.com/write', method: 'POST' });
      expect(r3.status).toBe(503);
      expect(postAttempts).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
