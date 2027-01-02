import type { SyncConfig } from '../types/sync';
import { base64ToBytes, bytesToBase64, utf8ToBase64, base64ToUtf8 } from './base64';

const CONFIG_PREFIX = 'inktree-sync:v1:';
const PLAIN_PREFIX = `${CONFIG_PREFIX}plain:`;
const ENC_PREFIX = `${CONFIG_PREFIX}enc:`;

function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const std = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = std.length % 4 === 0 ? '' : '='.repeat(4 - (std.length % 4));
  return std + pad;
}

function validateSyncConfigPayload(raw: unknown): SyncConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error('配置码内容无效');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.provider === 'github') {
    const owner = typeof obj.owner === 'string' ? obj.owner.trim() : '';
    const repo = typeof obj.repo === 'string' ? obj.repo.trim() : '';
    const token = typeof obj.token === 'string' ? obj.token.trim() : '';
    const branch = typeof obj.branch === 'string' && obj.branch.trim() ? obj.branch.trim() : 'main';
    const basePath =
      typeof obj.basePath === 'string' && obj.basePath.trim() ? obj.basePath.trim() : 'inktree';
    const rawApiBase = typeof obj.apiBaseUrl === 'string' ? obj.apiBaseUrl.trim() : '';
    const apiBaseUrl = /^https?:\/\//i.test(rawApiBase) ? rawApiBase : undefined;
    if (!token) throw new Error('GitHub 配置码缺少访问令牌');
    return {
      provider: 'github',
      owner,
      repo,
      branch,
      token,
      basePath,
      ...(apiBaseUrl ? { apiBaseUrl } : {}),
    };
  }
  if (obj.provider === 'webdav') {
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    const username = typeof obj.username === 'string' ? obj.username.trim() : '';
    const password = typeof obj.password === 'string' ? obj.password : '';
    const proxyUrl =
      typeof obj.proxyUrl === 'string' && obj.proxyUrl.trim() ? obj.proxyUrl.trim() : undefined;
    if (!url || !username || !password) throw new Error('WebDAV 配置码信息不完整');
    return { provider: 'webdav', url, username, password, ...(proxyUrl ? { proxyUrl } : {}) };
  }
  throw new Error('不支持的云端配置类型');
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function inspectSyncConfigCode(raw: string): { valid: boolean; encrypted: boolean } {
  const trimmed = raw.trim();
  if (trimmed.startsWith(ENC_PREFIX) && trimmed.length > ENC_PREFIX.length) {
    return { valid: true, encrypted: true };
  }
  if (trimmed.startsWith(PLAIN_PREFIX) && trimmed.length > PLAIN_PREFIX.length) {
    return { valid: true, encrypted: false };
  }
  return { valid: false, encrypted: false };
}

export async function encodeSyncConfigCode(
  config: SyncConfig,
  passphrase?: string
): Promise<string> {
  if (config.provider === 'none') {
    throw new Error('请先填写有效的云端配置');
  }
  const json = JSON.stringify(config);
  const cleanPass = passphrase?.trim() ?? '';

  if (!cleanPass) {
    return `${PLAIN_PREFIX}${toBase64Url(utf8ToBase64(json))}`;
  }

  if (!globalThis.crypto?.subtle) {
    throw new Error('当前环境不支持加密导出，请留空口令或在 HTTPS/客户端中使用');
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(cleanPass, salt);
  const plainBytes = new TextEncoder().encode(json);
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBytes
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const combined = new Uint8Array(salt.byteLength + iv.byteLength + cipherBytes.byteLength);
  combined.set(salt, 0);
  combined.set(iv, salt.byteLength);
  combined.set(cipherBytes, salt.byteLength + iv.byteLength);

  return `${ENC_PREFIX}${toBase64Url(bytesToBase64(combined))}`;
}

export async function decodeSyncConfigCode(
  rawCode: string,
  passphrase?: string
): Promise<SyncConfig> {
  const trimmed = rawCode.trim();

  if (trimmed.startsWith(PLAIN_PREFIX)) {
    const payload = trimmed.slice(PLAIN_PREFIX.length);
    try {
      const json = base64ToUtf8(fromBase64Url(payload));
      return validateSyncConfigPayload(JSON.parse(json));
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : '配置码格式错误');
    }
  }

  if (trimmed.startsWith(ENC_PREFIX)) {
    const cleanPass = passphrase?.trim() ?? '';
    if (!cleanPass) {
      throw new Error('该配置码已加密，请输入保护口令');
    }
    if (!globalThis.crypto?.subtle) {
      throw new Error('当前环境不支持解密，请在 HTTPS 或客户端中使用');
    }
    try {
      const payload = trimmed.slice(ENC_PREFIX.length);
      const combined = base64ToBytes(fromBase64Url(payload));
      if (combined.byteLength <= 28) {
        throw new Error('配置码已损坏');
      }
      const salt = combined.subarray(0, 16);
      const iv = combined.subarray(16, 28);
      const ciphertext = combined.subarray(28);
      const key = await deriveAesKey(cleanPass, salt);
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        ciphertext
      );
      const json = new TextDecoder('utf-8').decode(plainBuf);
      return validateSyncConfigPayload(JSON.parse(json));
    } catch {
      throw new Error('解密口令错误或配置码已损坏');
    }
  }

  throw new Error('未识别的配置码格式，请确认以 inktree-sync:v1: 开头');
}

export async function generateQrDataUrl(text: string): Promise<string> {
  const { default: QRCode } = await import('qrcode');
  return QRCode.toDataURL(text, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1C1B19',
      light: '#FFFFFF',
    },
  });
}

export async function scanQrFromImageFile(file: File | Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取二维码图片'));
      el.src = url;
    });
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持二维码识别');
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const { default: jsQR } = await import('jsqr');
    const decoded = jsQR(imageData.data, width, height);
    if (!decoded?.data) {
      throw new Error('未在图片中识别到有效二维码');
    }
    return decoded.data;
  } finally {
    URL.revokeObjectURL(url);
  }
}
