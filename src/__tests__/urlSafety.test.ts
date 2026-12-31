import { describe, expect, it } from 'vitest';
import { isSafeUrl, sanitizeSafeUrl } from '../core/urlSafety';
import { importFromJson } from '../core/markdownCodec';

describe('urlSafety', () => {
  it('blocks dangerous protocols and control characters', () => {
    expect(sanitizeSafeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeSafeUrl('  JaVaScRiPt:alert(1)  ')).toBeNull();
    expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeSafeUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeSafeUrl('file:///etc/passwd')).toBeNull();
    expect(isSafeUrl('javascript:void(0)')).toBe(false);
    expect(sanitizeSafeUrl('https://evil.com/\nfoo')).toBeNull();
  });

  it('allows http, https, mailto and prefixes bare domains', () => {
    expect(sanitizeSafeUrl('https://github.com/loushurui93-art/inktree')).toBe(
      'https://github.com/loushurui93-art/inktree'
    );
    expect(sanitizeSafeUrl('http://localhost:5173/')).toBe('http://localhost:5173/');
    expect(sanitizeSafeUrl('mailto:test@example.com')).toBe('mailto:test@example.com');
    expect(sanitizeSafeUrl('example.com/docs')).toBe('https://example.com/docs');
    expect(isSafeUrl('https://example.com')).toBe(true);
  });

  it('strips unsafe links during JSON import', () => {
    const raw = JSON.stringify({
      id: 'doc_xss',
      title: 'XSS 测试',
      root: {
        id: 'r',
        text: 'Root',
        link: { url: 'javascript:alert(1)', label: 'bad' },
        children: [
          {
            id: 'c1',
            text: 'Safe',
            link: { url: 'https://example.com', label: 'good' },
            children: [],
          },
        ],
      },
    });
    const doc = importFromJson(raw);
    expect(doc.root.link).toBeUndefined();
    expect(doc.root.children[0].link?.url).toBe('https://example.com/');
  });
});
