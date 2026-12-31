import { afterEach, describe, expect, it } from 'vitest';
import { GithubSyncAdapter } from '../sync/githubAdapter';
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
});
