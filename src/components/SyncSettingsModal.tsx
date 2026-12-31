import { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Eye, EyeOff, Loader2, X, XCircle } from 'lucide-react';
import type { SyncConfig } from '../types/sync';
import { createSyncAdapter } from '../sync/syncEngine';
import { isTauriRuntime } from '../tauri/bridge';
import { useAppStore } from '../store/useAppStore';

export function SyncSettingsModal() {
  const open = useAppStore((s) => s.syncModalOpen);
  const currentConfig = useAppStore((s) => s.syncConfig);
  const lastSyncTime = useAppStore((s) => s.lastSyncTime);
  const setSyncModalOpen = useAppStore((s) => s.setSyncModalOpen);
  const saveSyncConfigAndRun = useAppStore((s) => s.saveSyncConfigAndRun);
  const clearSyncConfig = useAppStore((s) => s.clearSyncConfig);

  const [tab, setTab] = useState<'github' | 'webdav'>('github');
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [token, setToken] = useState('');
  const [basePath, setBasePath] = useState('inktree');

  const [davUrl, setDavUrl] = useState('');
  const [davUser, setDavUser] = useState('');
  const [davPass, setDavPass] = useState('');
  const [davProxy, setDavProxy] = useState('');

  const [showSecret, setShowSecret] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    if (currentConfig.provider === 'github') {
      setTab('github');
      setOwner(currentConfig.owner);
      setRepo(currentConfig.repo);
      setBranch(currentConfig.branch || 'main');
      setToken(currentConfig.token);
      setBasePath(currentConfig.basePath || 'inktree');
    } else if (currentConfig.provider === 'webdav') {
      setTab('webdav');
      setDavUrl(currentConfig.url);
      setDavUser(currentConfig.username);
      setDavPass(currentConfig.password);
      setDavProxy(currentConfig.proxyUrl ?? '');
    }
  }, [open, currentConfig]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSyncModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setSyncModalOpen]);

  if (!open) return null;

  const buildConfig = (): SyncConfig => {
    if (tab === 'github') {
      return {
        provider: 'github',
        owner: owner.trim(),
        repo: repo.trim(),
        branch: branch.trim() || 'main',
        token: token.trim(),
        basePath: basePath.trim() || 'inktree',
      };
    }
    return {
      provider: 'webdav',
      url: davUrl.trim(),
      username: davUser.trim(),
      password: davPass,
      proxyUrl: davProxy.trim() || undefined,
    };
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const adapter = createSyncAdapter(buildConfig());
    if (!adapter) {
      setTesting(false);
      return;
    }
    const res = await adapter.testConnection();
    setTestResult(res);
    setTesting(false);
  };

  const handleSave = async () => {
    const cfg = buildConfig();
    await saveSyncConfigAndRun(cfg);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={() => setSyncModalOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="云端同步设置"
    >
      <div
        className="w-full max-w-[520px] max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-float)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 h-14 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              自带云端（BYOC）同步设置
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSyncModalOpen(false)}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto ink-scroll p-5 space-y-4">
          <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
            墨纲不设中心化服务器，凭据仅保存在当前设备浏览器本地，数据直接读写你的个人云端。
          </p>

          {/* Provider segmented control */}
          <div className="inline-flex w-full p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => {
                setTab('github');
                setTestResult(null);
              }}
              className={`flex-1 h-8 rounded-md text-[13px] font-medium ink-transition cursor-pointer ${
                tab === 'github'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              GitHub 私有仓库
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('webdav');
                setTestResult(null);
              }}
              className={`flex-1 h-8 rounded-md text-[13px] font-medium ink-transition cursor-pointer ${
                tab === 'webdav'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              WebDAV（坚果云等）
            </button>
          </div>

          {tab === 'github' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="GitHub 用户名 / 组织">
                  <input
                    type="text"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    placeholder="your-username"
                    className={inputCls}
                  />
                </Field>
                <Field label="仓库名（推荐私有）">
                  <input
                    type="text"
                    value={repo}
                    onChange={(e) => setRepo(e.target.value)}
                    placeholder="inktree-data"
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="分支">
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    className={inputCls}
                  />
                </Field>
                <Field label="同步目录">
                  <input
                    type="text"
                    value={basePath}
                    onChange={(e) => setBasePath(e.target.value)}
                    placeholder="inktree"
                    className={inputCls}
                  />
                </Field>
              </div>
              <Field label="访问令牌（Fine-grained PAT）">
                <div className="relative">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="github_pat_..."
                    className={`${inputCls} pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret(!showSecret)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    aria-label="显示或隐藏令牌"
                  >
                    {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </Field>
              <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                推荐全端（含 iPhone Safari PWA）使用，原生支持跨域直连。申请 Token 时仅需勾选单个私有仓库的 Contents 读写权限。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setDavUrl('https://dav.jianguoyun.com/dav/InkTree');
                    setTestResult(null);
                  }}
                  className="text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  填入坚果云模板
                </button>
              </div>
              <Field label="WebDAV 服务器地址">
                <input
                  type="url"
                  value={davUrl}
                  onChange={(e) => setDavUrl(e.target.value)}
                  placeholder="https://dav.jianguoyun.com/dav/InkTree"
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="账号 / 邮箱">
                  <input
                    type="text"
                    value={davUser}
                    onChange={(e) => setDavUser(e.target.value)}
                    placeholder="name@example.com"
                    className={inputCls}
                  />
                </Field>
                <Field label="应用密码">
                  <div className="relative">
                    <input
                      type={showSecret ? 'text' : 'password'}
                      value={davPass}
                      onChange={(e) => setDavPass(e.target.value)}
                      placeholder="第三方应用密码"
                      className={`${inputCls} pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret(!showSecret)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      aria-label="显示或隐藏密码"
                    >
                      {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </Field>
              </div>
              <Field label="可选 CORS 转发地址（仅浏览器 / iPhone PWA 连接坚果云时需要）">
                <input
                  type="url"
                  value={davProxy}
                  onChange={(e) => setDavProxy(e.target.value)}
                  placeholder="https://your-worker.workers.dev"
                  className={inputCls}
                />
              </Field>
              <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                {isTauriRuntime() ? (
                  <span className="text-[var(--accent)] font-medium">
                    当前为原生客户端，可直接连接坚果云 WebDAV，无需配置转发地址。
                  </span>
                ) : (
                  'Windows / Android 原生安装包可直接连接坚果云。纯浏览器 / iPhone PWA 受跨域限制，可部署仓库内的 docs/cloudflare-worker-webdav-proxy.js 转发脚本。'
                )}
              </p>
            </div>
          )}

          {testResult && (
            <div
              className={`flex items-start gap-2 p-3 rounded-lg border text-[12.5px] ${
                testResult.ok
                  ? 'bg-[var(--accent-tint)] border-[var(--accent)] text-[var(--accent)]'
                  : 'bg-[var(--semantic-danger-bg)] border-[var(--semantic-danger)] text-[var(--semantic-danger)]'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 ink-transition cursor-pointer"
            >
              {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              测试连接
            </button>
            {currentConfig.provider !== 'none' && (
              <button
                type="button"
                onClick={() => void clearSyncConfig()}
                className="h-8 px-2.5 rounded-lg text-[12.5px] text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-bg)] ink-transition cursor-pointer"
              >
                清除凭据
              </button>
            )}
            {lastSyncTime && (
              <span className="hidden sm:inline text-[11.5px] text-[var(--text-muted)] tabular-nums">
                上次同步 {new Date(lastSyncTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium ink-transition cursor-pointer"
          >
            保存并同步
          </button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  'w-full h-9 px-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] ink-transition';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[12px] font-medium text-[var(--text-secondary)]">{label}</span>
      {children}
    </label>
  );
}
