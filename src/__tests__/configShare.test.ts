import { describe, expect, it } from 'vitest';
import {
  decodeSyncConfigCode,
  encodeSyncConfigCode,
  inspectSyncConfigCode,
} from '../sync/configShare';
import type { SyncConfig } from '../types/sync';

describe('configShare', () => {
  const ghCfg: SyncConfig = {
    provider: 'github',
    owner: 'loushurui93-art',
    repo: 'inktree-data',
    branch: 'main',
    token: 'github_pat_example_123456',
    basePath: 'inktree',
  };

  const davCfg: SyncConfig = {
    provider: 'webdav',
    url: 'https://dav.jianguoyun.com/dav/InkTree',
    username: 'user@example.com',
    password: 'app-password-中文测试',
  };

  it('round-trips plain GitHub and WebDAV config codes', async () => {
    const code1 = await encodeSyncConfigCode(ghCfg);
    expect(inspectSyncConfigCode(code1)).toEqual({ valid: true, encrypted: false });
    expect(await decodeSyncConfigCode(code1)).toEqual(ghCfg);

    const code2 = await encodeSyncConfigCode(davCfg);
    expect(inspectSyncConfigCode(code2)).toEqual({ valid: true, encrypted: false });
    expect(await decodeSyncConfigCode(code2)).toEqual(davCfg);
  });

  it('round-trips AES-GCM PIN-encrypted config codes and rejects wrong PIN', async () => {
    const code = await encodeSyncConfigCode(ghCfg, '246810');
    expect(inspectSyncConfigCode(code)).toEqual({ valid: true, encrypted: true });
    expect(code).not.toContain('github_pat_example');

    const decoded = await decodeSyncConfigCode(code, '246810');
    expect(decoded).toEqual(ghCfg);

    await expect(decodeSyncConfigCode(code, '')).rejects.toThrow(/口令/);
    await expect(decodeSyncConfigCode(code, '000000')).rejects.toThrow(/口令|损坏/);
  });

  it('round-trips optional apiBaseUrl for GitHub config', async () => {
    const withProxy: SyncConfig = {
      ...ghCfg,
      apiBaseUrl: 'https://gh-proxy.example.workers.dev',
    };
    const code = await encodeSyncConfigCode(withProxy, '135790');
    expect(await decodeSyncConfigCode(code, '135790')).toEqual(withProxy);
  });

  it('rejects invalid prefixes and unconfigured provider', async () => {
    expect(inspectSyncConfigCode('hello-world')).toEqual({ valid: false, encrypted: false });
    await expect(decodeSyncConfigCode('hello-world')).rejects.toThrow();
    await expect(encodeSyncConfigCode({ provider: 'none' })).rejects.toThrow();
  });
});
