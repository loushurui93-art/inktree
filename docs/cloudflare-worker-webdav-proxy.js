/**
 * 墨纲 · InkTree — 个人专属 WebDAV CORS 转发脚本（Cloudflare Worker）
 *
 * 用途：
 *   iPhone Safari PWA（纯浏览器环境）受 CORS 跨域限制，无法直连坚果云 WebDAV。
 *   你可以在自己的 Cloudflare 账号部署本脚本（免费额度每天 10 万次请求，存纯文本导图绰绰有余）。
 *   Windows / Android 原生客户端（Tauri 2.0）可直接连接坚果云，无需部署此脚本。
 *
 * 安全说明：
 *   本脚本严格校验「允许的浏览器来源域名 (ALLOWED_ORIGIN)」，拒绝无 Origin 的非浏览器调用，
 *   并对解码后的相对路径与目标 URL 进行前缀锁定，防止路径穿越与 SSRF。
 *
 * 部署步骤：
 *   1. 登录 Cloudflare Dashboard → Workers & Pages → Create Worker。
 *   2. 将本文件内容完整粘贴进 Worker 编辑器。
 *   3. 修改下方 ALLOWED_ORIGIN 和 TARGET_WEBDAV_BASE（或配置为环境变量）。
 *   4. 点击 Deploy，把生成的 https://xxx.workers.dev 地址填入墨纲「同步设置 → CORS 转发地址」。
 */

const DEFAULT_ALLOWED_ORIGIN = 'https://yourname.github.io';
const DEFAULT_TARGET_WEBDAV_BASE = 'https://dav.jianguoyun.com/dav/InkTree';

const ALLOWED_METHODS = 'GET, PUT, DELETE, HEAD, MKCOL, PROPFIND, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type, Depth, If-Match, Overwrite, Destination';
const EXPOSE_HEADERS = 'ETag, Last-Modified, Content-Length, Content-Type';

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Expose-Headers': EXPOSE_HEADERS,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const allowedOrigin = (env.ALLOWED_ORIGIN || DEFAULT_ALLOWED_ORIGIN).replace(/\/+$/, '');
    const targetBaseStr = (env.TARGET_WEBDAV_BASE || DEFAULT_TARGET_WEBDAV_BASE).replace(/\/+$/, '');
    const requestOrigin = request.headers.get('Origin') || '';

    // Reject missing or mismatched Origin to prevent non-browser abuse
    if (!requestOrigin || requestOrigin !== allowedOrigin) {
      return new Response('Forbidden origin', { status: 403 });
    }

    const headers = corsHeaders(allowedOrigin);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const rawRelative = url.pathname.replace(/^\/+/, '');
    let decodedRelative = '';
    try {
      decodedRelative = decodeURIComponent(rawRelative);
    } catch {
      return new Response('Malformed path encoding', { status: 400, headers });
    }

    if (
      decodedRelative.includes('..') ||
      decodedRelative.includes('\\') ||
      decodedRelative.includes('\0')
    ) {
      return new Response('Invalid path', { status: 400, headers });
    }

    const baseUrl = new URL(`${targetBaseStr}/`);
    const upstreamUrl = new URL(rawRelative, baseUrl);
    if (
      upstreamUrl.origin !== baseUrl.origin ||
      !upstreamUrl.pathname.startsWith(baseUrl.pathname)
    ) {
      return new Response('Invalid upstream target', { status: 400, headers });
    }
    upstreamUrl.search = url.search;

    const forwardHeaders = new Headers();
    for (const name of ['authorization', 'content-type', 'depth', 'if-match', 'overwrite', 'if-none-match']) {
      const value = request.headers.get(name);
      if (value) forwardHeaders.set(name, value);
    }

    const upstreamResp = await fetch(upstreamUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body: ['GET', 'HEAD', 'OPTIONS'].includes(request.method) ? undefined : request.body,
      redirect: 'manual',
    });

    const respHeaders = new Headers(upstreamResp.headers);
    for (const [k, v] of Object.entries(headers)) {
      respHeaders.set(k, v);
    }

    return new Response(upstreamResp.body, {
      status: upstreamResp.status,
      statusText: upstreamResp.statusText,
      headers: respHeaders,
    });
  },
};
