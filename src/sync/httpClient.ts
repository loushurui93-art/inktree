import { SyncNetworkError } from '../types/sync';

export const DEFAULT_HTTP_TIMEOUT_MS = 25_000;
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'PROPFIND']);
const RETRY_DELAYS_MS = [600, 1500];

export interface HttpRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | ArrayBuffer;
  timeoutMs?: number;
  retries?: number;
}

export function shouldRetryStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

function sleepWithJitter(baseMs: number): Promise<void> {
  const jitter = Math.floor(Math.random() * 150);
  return new Promise((resolve) => globalThis.setTimeout(resolve, baseMs + jitter));
}

export async function executeWithTransientRetry(
  req: HttpRequest,
  runner: () => Promise<HttpResponse>
): Promise<HttpResponse> {
  const method = req.method.toUpperCase();
  const maxRetries = req.retries ?? (IDEMPOTENT_METHODS.has(method) ? 2 : 0);

  let attempt = 0;
  while (true) {
    try {
      const res = await runner();
      if (attempt < maxRetries && shouldRetryStatus(res.status)) {
        await sleepWithJitter(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
        attempt += 1;
        continue;
      }
      return res;
    } catch (err) {
      const canRetry =
        attempt < maxRetries && err instanceof SyncNetworkError && !err.isCorsLikely;
      if (!canRetry) throw err;
      await sleepWithJitter(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
      attempt += 1;
    }
  }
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
    return executeWithTransientRetry(req, async () => {
      const controller = new AbortController();
      const timeoutMs = req.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
      const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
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
          signal: controller.signal,
        });
        return {
          status: res.status,
          statusText: res.statusText,
          headers: normalizeHeaders(res.headers),
          text: () => res.text(),
          bytes: async () => new Uint8Array(await res.arrayBuffer()),
        };
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new SyncNetworkError('网络请求超时，请检查网络连接或代理设置', false);
        }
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
      } finally {
        globalThis.clearTimeout(timer);
      }
    });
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
