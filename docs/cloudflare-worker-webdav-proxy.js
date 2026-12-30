/**
 * 墨纲 · InkTree — 个人专属 WebDAV CORS 转发脚本（Cloudflare Worker）
 *
 * 用途：
 *   iPhone Safari PWA（纯浏览器环境）受 CORS 跨域限制，无法直连坚果云 WebDAV。
 *   你可以在自己的 Cloudflare 账号部署本脚本（免费额度每天 10 万次请求，存纯文本导图绰绰有余）。
 *   Windows / Android 原生客户端（阶段三 Tauri 2.0）可直接连接坚果云，无需部署此脚本。
 *
 * 安全说明：
 *   本脚本严格限制「允许的来源域名 (ALLOWED_ORIGIN)」和「目标 WebDAV 根路径 (TARGET_WEBDAV_BASE)」，
 *   不会成为公共开放代理，也不会记录或修改你的账号密码。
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
    const targetBase = (env.TARGET_WEBDAV_BASE || DEFAULT_TARGET_WEBDAV_BASE).replace(/\/+$/, '');
    const requestOrigin = request.headers.get('Origin') || '';

    if (requestOrigin && requestOrigin !== allowedOrigin) {
      return new Response('Forbidden origin', { status: 403 });
    }

    const headers = corsHeaders(requestOrigin || allowedOrigin);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const relativePath = url.pathname.replace(/^\/+/, '');
    if (relativePath.includes('..')) {
      return new Response('Invalid path', { status: 400, headers });
    }

    const upstreamUrl = relativePath ? `${targetBase}/${relativePath}${url.search}` : `${targetBase}/`;
    const forwardHeaders = new Headers();
    for (const name of ['authorization', 'content-type', 'depth', 'if-match', 'overwrite', 'if-none-match']) {
      const value = request.headers.get(name);
      if (value) forwardHeaders.set(name, value);
    }

    const upstreamResp = await fetch(upstreamUrl, {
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
