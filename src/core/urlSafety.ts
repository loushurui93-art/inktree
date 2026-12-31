const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const DOMAIN_LIKE_RE = /^[\w-]+(?:\.[\w-]+)+(?:[:/?#]|$)/i;

/**
 * Validates and normalizes user-supplied or imported URLs.
 * Allows only http:, https:, and mailto: protocols to prevent javascript:/data:/vbscript: XSS.
 */
export function sanitizeSafeUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject control chars or embedded whitespace at start
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;

  let candidate = trimmed;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(candidate);
  if (!hasScheme && DOMAIN_LIKE_RE.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function isSafeUrl(raw: string | undefined | null): boolean {
  return sanitizeSafeUrl(raw) !== null;
}
