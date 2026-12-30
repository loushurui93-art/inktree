import { describe, expect, it } from 'vitest';
import { base64ToBytes, base64ToUtf8, bytesToBase64, utf8ToBase64 } from '../sync/base64';

describe('base64 UTF-8 and binary safety', () => {
  it('encodes and decodes Chinese text and emoji losslessly', () => {
    const sample = '墨纲 · InkTree：本地优先 + 自带云端 🧠✨\n第二行测试「引号」';
    const encoded = utf8ToBase64(sample);
    expect(base64ToUtf8(encoded)).toBe(sample);
  });

  it('handles large binary payloads without call-stack overflow', () => {
    const bytes = new Uint8Array(100_000);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = i % 256;
    }
    const encoded = bytesToBase64(bytes);
    const decoded = base64ToBytes(encoded);
    expect(decoded.length).toBe(bytes.length);
    expect(decoded[0]).toBe(0);
    expect(decoded[99_999]).toBe(99_999 % 256);
  });
});
