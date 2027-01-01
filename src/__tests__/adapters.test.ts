import { afterEach, describe, expect, it } from 'vitest';
import { GithubSyncAdapter, inspectGithubToken, parseGithubRepoInput } from '../sync/githubAdapter';
import { WebDavSyncAdapter } from '../sync/webdavAdapter';
import { getHttpClient, setHttpClient, type HttpRequest, type HttpResponse } from '../sync/httpClient';
import { SyncConflictError } from '../types/sync';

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
});
