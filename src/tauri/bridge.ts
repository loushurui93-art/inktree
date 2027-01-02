import type { SyncConfig } from '../types/sync';
import { SyncNetworkError } from '../types/sync';
import { sanitizeSafeUrl } from '../core/urlSafety';
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  executeWithTransientRetry,
  setHttpClient,
  type HttpRequest,
  type HttpResponse,
} from '../sync/httpClient';

const STORE_FILENAME = 'inktree-credentials.json';
const SYNC_CONFIG_KEY = 'syncConfig';
const DESKTOP_PROXY_KEY = 'desktopProxyUrl';

let bridgeInitialized = false;
let activeNativeProxyUrl: string | null = null;

export function setNativeProxyUrl(url: string | null): void {
  const clean = url?.trim() || '';
  activeNativeProxyUrl = clean || null;
}

export function getNativeProxyUrl(): string | null {
  return activeNativeProxyUrl;
}

export async function loadNativeDesktopProxy(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { Store } = await import('@tauri-apps/plugin-store');
    const store = await Store.load(STORE_FILENAME);
    const val = await store.get<string>(DESKTOP_PROXY_KEY);
    const clean = typeof val === 'string' ? val.trim() : '';
    return clean || null;
  } catch {
    return null;
  }
}

export async function saveNativeDesktopProxy(url: string | null): Promise<void> {
  const clean = url?.trim() || '';
  setNativeProxyUrl(clean || null);
  if (!isTauriRuntime()) return;
  try {
    const { Store } = await import('@tauri-apps/plugin-store');
    const store = await Store.load(STORE_FILENAME);
    if (clean) {
      await store.set(DESKTOP_PROXY_KEY, clean);
    } else {
      await store.delete(DESKTOP_PROXY_KEY);
    }
    await store.save();
  } catch {
    // Non-fatal
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function normalizeHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

export async function initTauriBridge(): Promise<void> {
  if (!isTauriRuntime() || bridgeInitialized) return;
  bridgeInitialized = true;

  activeNativeProxyUrl = await loadNativeDesktopProxy();
  const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');

  setHttpClient({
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

          const res = await tauriFetch(req.url, {
            method: req.method,
            headers: req.headers,
            body: bodyInit,
            connectTimeout: Math.min(15_000, timeoutMs),
            signal: controller.signal,
            ...(activeNativeProxyUrl ? { proxy: { all: activeNativeProxyUrl } } : {}),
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
            throw new SyncNetworkError('原生网络请求超时，请检查网络或代理设置', false);
          }
          const msg = err instanceof Error ? err.message : String(err);
          throw new SyncNetworkError(`原生网络请求失败：${msg}`, false);
        } finally {
          globalThis.clearTimeout(timer);
        }
      });
    },
  });
}

export async function openExternalUrl(rawUrl: string): Promise<void> {
  const safeUrl = sanitizeSafeUrl(rawUrl);
  if (!safeUrl) return;
  if (isTauriRuntime()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(safeUrl);
      return;
    } catch {
      // Fallback to browser open if opener fails
    }
  }
  window.open(safeUrl, '_blank', 'noopener,noreferrer');
}

export async function loadNativeSyncConfig(): Promise<SyncConfig | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { Store } = await import('@tauri-apps/plugin-store');
    const store = await Store.load(STORE_FILENAME);
    const val = await store.get<SyncConfig>(SYNC_CONFIG_KEY);
    return val ?? null;
  } catch {
    return null;
  }
}

export async function saveNativeSyncConfig(cfg: SyncConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { Store } = await import('@tauri-apps/plugin-store');
    const store = await Store.load(STORE_FILENAME);
    await store.set(SYNC_CONFIG_KEY, cfg);
    await store.save();
  } catch {
    // Fallback remains in IndexedDB
  }
}
