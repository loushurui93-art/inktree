/**
 * Optional Cloudflare Worker proxy for accelerating https://api.github.com access
 * when mobile/browser networks cannot reach GitHub directly.
 *
 * Security design:
 * - Strictly proxies ONLY https://api.github.com paths matching /user, /user/repos, or /repos/*
 * - Enforces an explicit Origin allowlist (configure env.ALLOWED_ORIGINS as comma-separated origins)
 * - Forwards Authorization / Accept / If-None-Match / X-GitHub-Api-Version / Content-Type only
 * - Never logs tokens, headers, or request bodies
 *
 * Deploy:
 * 1. Create a new Cloudflare Worker and paste this script.
 * 2. Optional: set environment variable ALLOWED_ORIGINS (e.g. "https://loushurui93-art.github.io").
 * 3. Put your Worker URL (e.g. https://your-worker.workers.dev) into InkTree:
 *    云端同步设置 -> GitHub -> 高级选项 -> GitHub API 加速地址.
 */

const DEFAULT_ALLOWED_ORIGINS = [
  'https://loushurui93-art.github.io',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
  'http://localhost:5173',
];

const ALLOWED_PATH_RE = /^\/(?:user(?:\/repos)?|repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/.*)?)$/;

const FORWARD_REQUEST_HEADERS = [
  'authorization',
  'accept',
  'if-none-match',
  'x-github-api-version',
  'content-type',
];

const EXPOSE_RESPONSE_HEADERS = 'ETag, X-RateLimit-Remaining, X-OAuth-Scopes';

function getAllowedOrigins(env) {
  const custom = env && typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
  if (!custom.trim()) return DEFAULT_ALLOWED_ORIGINS;
  return custom
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCorsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Accept, If-None-Match, X-GitHub-Api-Version, Content-Type',
    'Access-Control-Expose-Headers': EXPOSE_RESPONSE_HEADERS,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigins = getAllowedOrigins(env);

    // Native apps may omit Origin; browser requests must match the allowlist strictly.
    if (origin && !allowedOrigins.includes(origin)) {
      return new Response(JSON.stringify({ message: 'Origin not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const corsHeaders = origin ? buildCorsHeaders(origin) : {};

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const incomingUrl = new URL(request.url);
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(incomingUrl.pathname);
    } catch {
      return new Response(JSON.stringify({ message: 'Malformed path' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    if (
      decodedPath.includes('..') ||
      decodedPath.includes('\\') ||
      !ALLOWED_PATH_RE.test(incomingUrl.pathname)
    ) {
      return new Response(JSON.stringify({ message: 'Path not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method)) {
      return new Response(JSON.stringify({ message: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    const targetUrl = `https://api.github.com${incomingUrl.pathname}${incomingUrl.search}`;
    const outHeaders = new Headers();
    outHeaders.set('User-Agent', 'InkTree-GitHub-Proxy/1.0');
    for (const name of FORWARD_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) outHeaders.set(name, value);
    }

    const init = {
      method: request.method,
      headers: outHeaders,
    };
    if (request.method === 'POST' || request.method === 'PUT' || request.method === 'DELETE') {
      init.body = await request.arrayBuffer();
    }

    const upstream = await fetch(targetUrl, init);
    const respHeaders = new Headers(corsHeaders);
    const passHeaders = ['content-type', 'etag', 'x-ratelimit-remaining', 'x-oauth-scopes', 'cache-control'];
    for (const h of passHeaders) {
      const v = upstream.headers.get(h);
      if (v) respHeaders.set(h, v);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  },
};
