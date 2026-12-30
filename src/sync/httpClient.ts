import { SyncNetworkError } from '../types/sync';

export interface HttpRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | ArrayBuffer;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  text: () => Promise<string>;
  bytes: () => Promise<Uint8Array>;
}

export interface HttpClient {
  request(req: HttpRequest): Promise<HttpResponse>;
}

function normalizeHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

const defaultBrowserHttpClient: HttpClient = {
  async request(req: HttpRequest): Promise<HttpResponse> {
    try {
      let bodyInit: BodyInit | undefined;
      if (req.body instanceof Uint8Array) {
        const copy = new Uint8Array(req.body.byteLength);
        copy.set(req.body);
        bodyInit = copy;
      } else {
        bodyInit = req.body;
      }
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: bodyInit,
        cache: 'no-store',
      });
      return {
        status: res.status,
        statusText: res.statusText,
        headers: normalizeHeaders(res.headers),
        text: () => res.text(),
        bytes: async () => new Uint8Array(await res.arrayBuffer()),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isCorsLikely =
        typeof window !== 'undefined' &&
        (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed'));
      throw new SyncNetworkError(
        isCorsLikely
          ? '请求被网络或浏览器跨域（CORS）拦截，请检查网络连通性或转发地址配置'
          : `网络请求失败：${msg}`,
        isCorsLikely
      );
    }
  },
};

let activeClient: HttpClient = defaultBrowserHttpClient;

/**
 * Allows Stage 3 Tauri 2.0 shell to plug in @tauri-apps/plugin-http
 * so Windows and Android native apps bypass browser CORS restrictions directly.
 */
export function setHttpClient(client: HttpClient): void {
  activeClient = client;
}

export function getHttpClient(): HttpClient {
  return activeClient;
}
