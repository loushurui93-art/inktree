import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  ImageUp,
  Loader2,
  Lock,
  LogIn,
  Plus,
  QrCode,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type { SyncConfig } from '../types/sync';
import { createSyncAdapter } from '../sync/syncEngine';
import {
  createGithubSyncRepo,
  inspectGithubToken,
  parseGithubRepoInput,
  type GithubRepoOption,
} from '../sync/githubAdapter';
import {
  autoProvisionGithubSyncRepo,
  pollGithubDeviceToken,
  requestGithubDeviceCode,
} from '../sync/githubDeviceAuth';
import {
  decodeSyncConfigCode,
  encodeSyncConfigCode,
  generateQrDataUrl,
  inspectSyncConfigCode,
  scanQrFromImageFile,
} from '../sync/configShare';
import {
  getNativeProxyUrl,
  isTauriRuntime,
  loadNativeDesktopProxy,
  openExternalUrl,
  saveNativeDesktopProxy,
} from '../tauri/bridge';
import { getHttpClient } from '../sync/httpClient';
import { useAppStore } from '../store/useAppStore';

const NUTSTORE_DEFAULT_URL = 'https://dav.jianguoyun.com/dav/InkTree';
const GH_NEW_REPO_URL = 'https://github.com/new?name=inktree-data&visibility=private';
const GH_NEW_PAT_URL =
  'https://github.com/settings/personal-access-tokens/new?name=InkTree+Sync';
const NUTSTORE_SECURITY_URL = 'https://www.jianguoyun.com/d/admin#options';

type ModalMode = 'setup' | 'transfer';
type TransferTab = 'export' | 'import';

type DeviceFlowState =
  | { stage: 'idle' }
  | { stage: 'requesting' }
  | {
      stage: 'waiting';
      deviceCode: string;
      userCode: string;
      verificationUri: string;
      expiresAt: number;
      intervalSec: number;
    }
  | { stage: 'provisioning' };

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function SyncSettingsModal() {
  const open = useAppStore((s) => s.syncModalOpen);
  const currentConfig = useAppStore((s) => s.syncConfig);
  const lastSyncTime = useAppStore((s) => s.lastSyncTime);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const syncError = useAppStore((s) => s.syncError);
  const setSyncModalOpen = useAppStore((s) => s.setSyncModalOpen);
  const saveSyncConfigAndRun = useAppStore((s) => s.saveSyncConfigAndRun);
  const clearSyncConfig = useAppStore((s) => s.clearSyncConfig);
  const pushToast = useAppStore((s) => s.pushToast);

  const isNative = isTauriRuntime();
  const [mode, setMode] = useState<ModalMode>('setup');
  const [tab, setTab] = useState<'github' | 'webdav'>('github');

  // GitHub state
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [repoInput, setRepoInput] = useState('');
  const [branch, setBranch] = useState('main');
  const [token, setToken] = useState('');
  const [basePath, setBasePath] = useState('inktree');
  const [ghApiBase, setGhApiBase] = useState('');
  const [ghRepos, setGhRepos] = useState<GithubRepoOption[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [creatingRepo, setCreatingRepo] = useState(false);
  const [showGhGuide, setShowGhGuide] = useState(true);
  const [showGhAdvanced, setShowGhAdvanced] = useState(false);
  const [showManualGithub, setShowManualGithub] = useState(() => !isTauriRuntime());

  // GitHub OAuth Device Flow state
  const [deviceFlow, setDeviceFlow] = useState<DeviceFlowState>({ stage: 'idle' });
  const [remainingSec, setRemainingSec] = useState(0);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [copiedDeviceKey, setCopiedDeviceKey] = useState<'code' | 'url' | null>(null);
  const deviceSessionRef = useRef(0);
  const pollTimeoutRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);

  // WebDAV state
  const [davUrl, setDavUrl] = useState(NUTSTORE_DEFAULT_URL);
  const [davUser, setDavUser] = useState('');
  const [davPass, setDavPass] = useState('');
  const [davProxy, setDavProxy] = useState('');
  const [showDavGuide, setShowDavGuide] = useState(true);
  const [showDavAdvanced, setShowDavAdvanced] = useState(false);

  // Shared UI state
  const [showSecret, setShowSecret] = useState(false);
  const [testing, setTesting] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [nativeProxyDraft, setNativeProxyDraft] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Cross-device Transfer state
  const [transferTab, setTransferTab] = useState<TransferTab>('export');
  const [exportPin, setExportPin] = useState('');
  const [exportedCode, setExportedCode] = useState('');
  const [exportedQr, setExportedQr] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [importPin, setImportPin] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const qrFileRef = useRef<HTMLInputElement>(null);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const clearDeviceTimers = useCallback(() => {
    if (pollTimeoutRef.current !== null) {
      window.clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  const cancelDeviceFlow = useCallback(() => {
    deviceSessionRef.current += 1;
    clearDeviceTimers();
    setDeviceFlow({ stage: 'idle' });
    setRemainingSec(0);
  }, [clearDeviceTimers]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      cancelDeviceFlow();
      return;
    }
    cancelDeviceFlow();
    setMode('setup');
    setTestResult(null);
    setTransferError(null);
    setDeviceError(null);
    setCopiedDeviceKey(null);
    setGhRepos([]);

    const unconfigured = currentConfig.provider === 'none';
    setShowGhGuide(unconfigured);
    setShowDavGuide(unconfigured);
    setShowGhAdvanced(false);
    setShowDavAdvanced(false);
    setShowManualGithub(!isNative || currentConfig.provider === 'github');
    if (isNative) {
      setNativeProxyDraft(getNativeProxyUrl() ?? '');
      void loadNativeDesktopProxy().then((val) => setNativeProxyDraft(val ?? ''));
    }

    if (currentConfig.provider === 'github') {
      setTab('github');
      setOwner(currentConfig.owner);
      setRepo(currentConfig.repo);
      setRepoInput(
        currentConfig.owner && currentConfig.repo
          ? `${currentConfig.owner}/${currentConfig.repo}`
          : currentConfig.repo
      );
      setBranch(currentConfig.branch || 'main');
      setToken(currentConfig.token);
      setBasePath(currentConfig.basePath || 'inktree');
      setGhApiBase(currentConfig.apiBaseUrl ?? '');
    } else if (currentConfig.provider === 'webdav') {
      setTab('webdav');
      setDavUrl(currentConfig.url || NUTSTORE_DEFAULT_URL);
      setDavUser(currentConfig.username);
      setDavPass(currentConfig.password);
      setDavProxy(currentConfig.proxyUrl ?? '');
      if (!isNative && currentConfig.url.includes('jianguoyun.com') && !currentConfig.proxyUrl) {
        setShowDavAdvanced(true);
      }
    } else {
      setDavUrl(NUTSTORE_DEFAULT_URL);
    }
  }, [open, currentConfig, isNative, stopCamera, cancelDeviceFlow]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        cancelDeviceFlow();
        setSyncModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setSyncModalOpen, stopCamera, cancelDeviceFlow]);

  useEffect(() => {
    return () => {
      stopCamera();
      cancelDeviceFlow();
    };
  }, [stopCamera, cancelDeviceFlow]);

  const buildConfig = useCallback((): SyncConfig => {
    if (tab === 'github') {
      const parsed = parseGithubRepoInput(repoInput);
      const finalOwner = (owner.trim() || parsed.owner || '').trim();
      const finalRepo = (repo.trim() || parsed.repo || '').trim();
      return {
        provider: 'github',
        owner: finalOwner,
        repo: finalRepo,
        branch: branch.trim() || 'main',
        token: token.trim(),
        basePath: basePath.trim() || 'inktree',
        ...(ghApiBase.trim() ? { apiBaseUrl: ghApiBase.trim() } : {}),
      };
    }
    return {
      provider: 'webdav',
      url: (davUrl.trim() || NUTSTORE_DEFAULT_URL).trim(),
      username: davUser.trim(),
      password: davPass,
      proxyUrl: davProxy.trim() || undefined,
    };
  }, [tab, owner, repo, repoInput, branch, token, basePath, ghApiBase, davUrl, davUser, davPass, davProxy]);

  // Generate QR & config code whenever export view is open
  useEffect(() => {
    if (!open || mode !== 'transfer' || transferTab !== 'export') return;
    let cancelled = false;
    const cfg = buildConfig();
    if (
      (cfg.provider === 'github' && !cfg.token) ||
      (cfg.provider === 'webdav' && (!cfg.username || !cfg.password))
    ) {
      setExportedCode('');
      setExportedQr('');
      setTransferError('请先填写当前的云端账号/令牌信息，再生成同步二维码');
      return;
    }

    setTransferError(null);
    void (async () => {
      try {
        const code = await encodeSyncConfigCode(cfg, exportPin);
        const qr = await generateQrDataUrl(code);
        if (!cancelled) {
          setExportedCode(code);
          setExportedQr(qr);
        }
      } catch (err) {
        if (!cancelled) {
          setExportedCode('');
          setExportedQr('');
          setTransferError(err instanceof Error ? err.message : '生成二维码失败');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, mode, transferTab, exportPin, buildConfig]);

  if (!open) return null;

  const handleAutoDetectGithub = async (overrideToken?: string) => {
    const tk = (overrideToken ?? token).trim();
    if (!tk) {
      setTestResult({ ok: false, message: '请先粘贴 GitHub 访问令牌（Token）' });
      return;
    }
    setDetecting(true);
    setTestResult(null);
    const res = await inspectGithubToken(tk, ghApiBase.trim() || undefined);
    setDetecting(false);

    if (res.username && !owner.trim()) {
      setOwner(res.username);
    }
    if (res.repos.length > 0) {
      setGhRepos(res.repos);
      const best = res.repos[0];
      setOwner(best.owner);
      setRepo(best.name);
      setRepoInput(best.fullName);
      setBranch(best.defaultBranch || 'main');
      setShowGhGuide(false);
    } else if (res.username) {
      setOwner(res.username);
    }
    setTestResult({ ok: res.ok, message: res.message });
  };

  const handleCreateGithubRepo = async () => {
    setCreatingRepo(true);
    setTestResult(null);
    const desiredName = (repo.trim() || 'inktree-data').replace(/[^A-Za-z0-9_.-]/g, '-');
    const res = await createGithubSyncRepo(token, desiredName, ghApiBase.trim() || undefined);
    setCreatingRepo(false);
    if (res.ok && res.repo) {
      setGhRepos((prev) => [res.repo!, ...prev.filter((r) => r.fullName !== res.repo!.fullName)]);
      setOwner(res.repo.owner);
      setRepo(res.repo.name);
      setRepoInput(res.repo.fullName);
      setBranch(res.repo.defaultBranch || 'main');
      setShowGhGuide(false);
    }
    setTestResult({ ok: res.ok, message: res.message });
  };

  const handleRepoInputChange = (val: string) => {
    setRepoInput(val);
    const parsed = parseGithubRepoInput(val);
    if (parsed.owner) setOwner(parsed.owner);
    if (parsed.repo) setRepo(parsed.repo);
  };

  const runConnectionTest = async (cfg: SyncConfig) => {
    setTesting(true);
    setTestResult(null);
    if (isNative) {
      await saveNativeDesktopProxy(nativeProxyDraft);
    }
    const adapter = createSyncAdapter(cfg);
    if (!adapter) {
      setTesting(false);
      return;
    }
    const res = await adapter.testConnection();
    setTestResult(res);
    setTesting(false);
  };

  const runNetworkDiagnostics = async () => {
    setDiagnosing(true);
    setTestResult(null);
    if (isNative) {
      await saveNativeDesktopProxy(nativeProxyDraft);
    }
    const started = performance.now();
    const proxyHint = isNative
      ? nativeProxyDraft.trim()
        ? `当前代理：${nativeProxyDraft.trim()}`
        : '当前代理：跟随系统环境'
      : '当前模式：浏览器/PWA';
    try {
      if (tab === 'github') {
        const base = (ghApiBase.trim() || 'https://api.github.com').replace(/\/+$/, '');
        const res = await getHttpClient().request({
          url: `${base}/zen`,
          method: 'GET',
          headers: { Accept: 'text/plain' },
          timeoutMs: 12_000,
          retries: 0,
        });
        const ms = Math.round(performance.now() - started);
        if (res.status >= 200 && res.status < 400) {
          setTestResult({
            ok: true,
            message: `网络诊断正常：GitHub API 响应 ${ms}ms（HTTP ${res.status}，${proxyHint}）`,
          });
        } else {
          setTestResult({
            ok: false,
            message: `GitHub API 返回异常 HTTP ${res.status}（耗时 ${ms}ms，${proxyHint}）`,
          });
        }
      } else {
        const root = (davProxy.trim() || davUrl.trim() || NUTSTORE_DEFAULT_URL).replace(/\/+$/, '');
        const res = await getHttpClient().request({
          url: `${root}/`,
          method: 'PROPFIND',
          headers: { Depth: '0' },
          timeoutMs: 12_000,
          retries: 0,
        });
        const ms = Math.round(performance.now() - started);
        if (res.status === 200 || res.status === 207 || res.status === 401 || res.status === 404) {
          setTestResult({
            ok: true,
            message: `网络诊断正常：WebDAV 可达，响应 ${ms}ms（HTTP ${res.status}，${proxyHint}）`,
          });
        } else {
          setTestResult({
            ok: false,
            message: `WebDAV 返回异常 HTTP ${res.status}（耗时 ${ms}ms，${proxyHint}）`,
          });
        }
      }
    } catch (err) {
      const ms = Math.round(performance.now() - started);
      setTestResult({
        ok: false,
        message: `网络诊断失败（耗时 ${ms}ms，${proxyHint}）：${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    } finally {
      setDiagnosing(false);
    }
  };

  const handleSave = async () => {
    if (isNative) {
      await saveNativeDesktopProxy(nativeProxyDraft);
    }
    const cfg = buildConfig();
    if (cfg.provider === 'github' && (!cfg.token || !cfg.owner || !cfg.repo)) {
      setTestResult({
        ok: false,
        message: '请先填入访问令牌并选择（或粘贴）目标仓库，再保存同步',
      });
      return;
    }
    if (cfg.provider === 'webdav' && (!cfg.url || !cfg.username || !cfg.password)) {
      setTestResult({
        ok: false,
        message: '请完整填写账号和应用密码',
      });
      return;
    }
    await saveSyncConfigAndRun(cfg);
  };

  const applyImportedCode = async (rawCode: string, pin: string) => {
    setTransferError(null);
    try {
      const decoded = await decodeSyncConfigCode(rawCode, pin);
      if (decoded.provider === 'github') {
        setTab('github');
        setOwner(decoded.owner);
        setRepo(decoded.repo);
        setRepoInput(decoded.owner && decoded.repo ? `${decoded.owner}/${decoded.repo}` : decoded.repo);
        setBranch(decoded.branch || 'main');
        setToken(decoded.token);
        setBasePath(decoded.basePath || 'inktree');
        setGhApiBase(decoded.apiBaseUrl ?? '');
        setShowGhGuide(false);
      } else if (decoded.provider === 'webdav') {
        setTab('webdav');
        setDavUrl(decoded.url);
        setDavUser(decoded.username);
        setDavPass(decoded.password);
        setDavProxy(decoded.proxyUrl ?? '');
        setShowDavGuide(false);
      }
      stopCamera();
      setMode('setup');
      setImportCode('');
      setImportPin('');
      pushToast('已导入配置，正在自动验证连接', 'success');
      await runConnectionTest(decoded);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : '导入配置失败');
    }
  };

  const handleStartCamera = async () => {
    setTransferError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setTransferError('当前设备不支持摄像头扫码，请使用「识别二维码图片」或粘贴配置码');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);

      const { default: jsQR } = await import('jsqr');
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      scanTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || !ctx || video.readyState < 2) return;
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!w || !h) return;
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(video, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const hit = jsQR(imageData.data, w, h);
        if (hit?.data) {
          stopCamera();
          setImportCode(hit.data);
          const info = inspectSyncConfigCode(hit.data);
          if (info.valid && !info.encrypted) {
            void applyImportedCode(hit.data, '');
          }
        }
      }, 260);
    } catch {
      stopCamera();
      setTransferError('无法打开摄像头，请检查权限或改用图片识别 / 粘贴配置码');
    }
  };

  const handleScanImage = async (file: File) => {
    setTransferError(null);
    try {
      const text = await scanQrFromImageFile(file);
      setImportCode(text);
      const info = inspectSyncConfigCode(text);
      if (info.valid && !info.encrypted) {
        await applyImportedCode(text, '');
      }
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : '识别二维码图片失败');
    }
  };

  const handleCopyCode = async () => {
    if (!exportedCode) return;
    const ok = await copyTextToClipboard(exportedCode);
    if (ok) {
      setCopiedCode(true);
      pushToast('已复制配置码', 'success');
      window.setTimeout(() => setCopiedCode(false), 1800);
    } else {
      pushToast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleCopyWithToast = async (text: string, label = '链接') => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      pushToast(`已复制${label}`, 'success');
    } else {
      pushToast('复制失败，请手动复制', 'error');
    }
    return ok;
  };

  const handleStartDeviceFlow = async () => {
    cancelDeviceFlow();
    const sessionId = ++deviceSessionRef.current;
    setDeviceFlow({ stage: 'requesting' });
    setDeviceError(null);
    setTestResult(null);

    try {
      const res = await requestGithubDeviceCode();
      if (sessionId !== deviceSessionRef.current) return;

      const expiresAt = Date.now() + res.expiresIn * 1000;
      setRemainingSec(Math.ceil((expiresAt - Date.now()) / 1000));
      setDeviceFlow({
        stage: 'waiting',
        deviceCode: res.deviceCode,
        userCode: res.userCode,
        verificationUri: res.verificationUri,
        expiresAt,
        intervalSec: res.interval,
      });

      countdownIntervalRef.current = window.setInterval(() => {
        if (sessionId !== deviceSessionRef.current) return;
        const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
        setRemainingSec(left);
      }, 1000);

      let consecutiveNetErrors = 0;

      const pollOnce = async (delaySec: number) => {
        if (sessionId !== deviceSessionRef.current) return;
        if (Date.now() >= expiresAt) {
          cancelDeviceFlow();
          setDeviceError('授权码已过期，请重新点击获取');
          return;
        }

        const poll = await pollGithubDeviceToken(res.deviceCode);
        if (sessionId !== deviceSessionRef.current) return;

        if (poll.status === 'network_error') {
          consecutiveNetErrors += 1;
          if (consecutiveNetErrors <= 3) {
            setDeviceError(`网络短暂波动（第 ${consecutiveNetErrors}/3 次重试），请保持当前授权码…`);
            pollTimeoutRef.current = window.setTimeout(() => {
              void pollOnce(delaySec);
            }, Math.max(delaySec, 5) * 1000);
            return;
          }
          cancelDeviceFlow();
          setDeviceError(`连续多次网络异常，已停止等待：${poll.message}`);
          return;
        }

        consecutiveNetErrors = 0;
        if (poll.status === 'pending') {
          setDeviceError(null);
          const nextDelay = poll.interval
            ? Math.max(delaySec + 5, poll.interval)
            : delaySec;
          pollTimeoutRef.current = window.setTimeout(() => {
            void pollOnce(nextDelay);
          }, nextDelay * 1000);
          return;
        }

        if (poll.status === 'expired' || poll.status === 'denied' || poll.status === 'error') {
          cancelDeviceFlow();
          setDeviceError(poll.message);
          return;
        }

        // Authorized: stop timers and auto-provision + bind repository
        clearDeviceTimers();
        setDeviceFlow({ stage: 'provisioning' });
        const targetBasePath = basePath.trim() || 'inktree';
        const prov = await autoProvisionGithubSyncRepo(
          poll.accessToken,
          'inktree-data',
          targetBasePath,
          ghApiBase.trim() || undefined
        );
        if (sessionId !== deviceSessionRef.current) return;

        if (prov.ok && prov.config) {
          setToken(prov.config.token);
          setOwner(prov.config.owner);
          setRepo(prov.config.repo);
          setRepoInput(`${prov.config.owner}/${prov.config.repo}`);
          setBranch(prov.config.branch || 'main');
          setBasePath(prov.config.basePath || 'inktree');
          setDeviceFlow({ stage: 'idle' });
          setRemainingSec(0);
          pushToast(prov.message, 'success');
          await saveSyncConfigAndRun(prov.config);
        } else {
          setToken(poll.accessToken);
          setDeviceFlow({ stage: 'idle' });
          setRemainingSec(0);
          setShowManualGithub(true);
          setTestResult({ ok: false, message: prov.message });
        }
      };

      pollTimeoutRef.current = window.setTimeout(() => {
        void pollOnce(res.interval);
      }, res.interval * 1000);
    } catch (err) {
      if (sessionId !== deviceSessionRef.current) return;
      cancelDeviceFlow();
      setDeviceError(err instanceof Error ? err.message : '无法发起 GitHub 一键授权');
    }
  };

  const importCodeInfo = inspectSyncConfigCode(importCode);
  const showPwaNutstoreHint =
    !isNative && tab === 'webdav' && davUrl.includes('jianguoyun.com') && !davProxy.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      onClick={() => {
        stopCamera();
        cancelDeviceFlow();
        setSyncModalOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="云端同步设置"
    >
      <div
        className="w-full max-w-[540px] max-h-[92vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-float)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 h-14 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {mode === 'transfer' ? (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode('setup');
                }}
                className="inline-flex items-center gap-1 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                返回
              </button>
            ) : (
              <Cloud className="w-4 h-4 text-[var(--accent)] shrink-0" />
            )}
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
              {mode === 'transfer' ? '多端扫码 / 配置码' : '云端同步设置'}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mode === 'setup' && (
              <button
                type="button"
                onClick={() => {
                  cancelDeviceFlow();
                  setTransferError(null);
                  setTransferTab(currentConfig.provider === 'none' && !token && !davPass ? 'import' : 'export');
                  setMode('transfer');
                }}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] ink-transition cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>扫码同步配置</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                stopCamera();
                cancelDeviceFlow();
                setSyncModalOpen(false);
              }}
              className="p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto ink-scroll p-5 space-y-4">
          {mode === 'transfer' ? (
            <div className="space-y-4">
              <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                一台设备配好后，另外两台设备只需扫码或粘贴配置码即可自动填好全部参数，全程离线不经过任何服务器。
              </p>

              <div className="inline-flex w-full p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setTransferTab('export');
                    setTransferError(null);
                  }}
                  className={`flex-1 h-8 rounded-md text-[13px] font-medium ink-transition cursor-pointer ${
                    transferTab === 'export'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'bg-transparent text-[var(--text-secondary)]'
                  }`}
                >
                  导出给其他设备
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTransferTab('import');
                    setTransferError(null);
                  }}
                  className={`flex-1 h-8 rounded-md text-[13px] font-medium ink-transition cursor-pointer ${
                    transferTab === 'import'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'bg-transparent text-[var(--text-secondary)]'
                  }`}
                >
                  从其他设备导入
                </button>
              </div>

              {transferTab === 'export' ? (
                <div className="space-y-3">
                  <Field label="可选：设置保护口令（如 4–6 位数字，发送到手机/微信更安心）">
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        value={exportPin}
                        onChange={(e) => setExportPin(e.target.value)}
                        placeholder="留空则生成明文配置码"
                        className={`${inputCls} pl-8`}
                      />
                    </div>
                  </Field>

                  {exportedQr && (
                    <div className="flex flex-col items-center gap-3 p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
                      <img
                        src={exportedQr}
                        alt="同步配置二维码"
                        className="w-[188px] h-[188px] rounded-lg bg-white p-1.5 border border-[var(--border-hairline)]"
                      />
                      <p className="text-[12px] text-[var(--text-muted)] text-center">
                        {exportPin.trim()
                          ? '已使用 AES-256 加密，另一端扫码后需输入此口令'
                          : '包含当前云端凭据，请仅在你自己的设备间扫码使用'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode()}
                        className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium ink-transition cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedCode ? '已复制' : '一键复制配置码'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => (cameraActive ? stopCamera() : void handleStartCamera())}
                      className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] ink-transition cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      {cameraActive ? '停止扫码' : '摄像头扫码'}
                    </button>
                    <button
                      type="button"
                      onClick={() => qrFileRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] ink-transition cursor-pointer"
                    >
                      <ImageUp className="w-4 h-4" />
                      识别截图二维码
                    </button>
                    <input
                      ref={qrFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleScanImage(f);
                        e.target.value = '';
                      }}
                    />
                  </div>

                  {cameraActive && (
                    <div className="rounded-xl overflow-hidden border border-[var(--accent)] bg-black">
                      <video ref={videoRef} playsInline muted className="w-full max-h-[220px] object-cover" />
                    </div>
                  )}

                  <Field label="或直接粘贴配置码">
                    <textarea
                      rows={3}
                      value={importCode}
                      onChange={(e) => {
                        setImportCode(e.target.value);
                        setTransferError(null);
                      }}
                      placeholder="inktree-sync:v1:..."
                      className="w-full p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[12.5px] focus:outline-none focus:border-[var(--accent)] resize-none leading-relaxed"
                    />
                  </Field>

                  {importCodeInfo.encrypted && (
                    <Field label="输入保护口令以解密">
                      <input
                        type="password"
                        value={importPin}
                        onChange={(e) => setImportPin(e.target.value)}
                        placeholder="导出时设置的口令"
                        className={inputCls}
                      />
                    </Field>
                  )}

                  <button
                    type="button"
                    disabled={!importCode.trim()}
                    onClick={() => void applyImportedCode(importCode, importPin)}
                    className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-[13px] font-medium ink-transition cursor-pointer"
                  >
                    导入并自动填表
                  </button>
                </div>
              )}

              {transferError && (
                <div className="flex items-start gap-2 p-3 rounded-lg border bg-[var(--semantic-danger-bg)] border-[var(--semantic-danger)] text-[var(--semantic-danger)] text-[12.5px]">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{transferError}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                {isNative
                  ? '墨纲不设中心化服务器，凭据仅保存在当前设备本地安全存储，数据直接读写你的个人云端。'
                  : '墨纲不设中心化服务器，凭据仅保存在当前设备浏览器本地，数据直接读写你的个人云端。'}
              </p>

              {syncStatus === 'error' && syncError && (
                <div className="flex items-start gap-2 p-3 rounded-lg border bg-[var(--semantic-danger-bg)] border-[var(--semantic-danger)] text-[var(--semantic-danger)] text-[12.5px]">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium">上次同步失败原因</div>
                    <div className="break-words">{syncError}</div>
                  </div>
                </div>
              )}

              {/* Provider segmented control */}
              <div className="inline-flex w-full p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('github');
                    setTestResult(null);
                  }}
                  className={`flex-1 h-8 px-2 rounded-md text-[13px] font-medium whitespace-nowrap ink-transition cursor-pointer ${
                    tab === 'github'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'bg-transparent text-[var(--text-secondary)]'
                  }`}
                >
                  GitHub 私有仓库<span className="hidden sm:inline">（推荐）</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    cancelDeviceFlow();
                    setTab('webdav');
                    setTestResult(null);
                    if (!davUrl.trim()) setDavUrl(NUTSTORE_DEFAULT_URL);
                  }}
                  className={`flex-1 h-8 px-2 rounded-md text-[13px] font-medium whitespace-nowrap ink-transition cursor-pointer ${
                    tab === 'webdav'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                      : 'bg-transparent text-[var(--text-secondary)]'
                  }`}
                >
                  WebDAV（坚果云）
                </button>
              </div>

              {tab === 'github' ? (
                <div className="space-y-3.5">
                  {isNative ? (
                    <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-3.5 space-y-3">
                      {deviceFlow.stage === 'idle' || deviceFlow.stage === 'requesting' ? (
                        <>
                          <div className="space-y-1">
                            <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                              一键登录 GitHub（自动建私有库并绑定）
                            </p>
                            <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
                              无需手动建库和勾选权限，授权后自动创建并绑定私有仓库 inktree-data。
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={deviceFlow.stage === 'requesting'}
                            onClick={() => void handleStartDeviceFlow()}
                            className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-[13px] font-medium ink-transition cursor-pointer"
                          >
                            {deviceFlow.stage === 'requesting' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <LogIn className="w-4 h-4" />
                            )}
                            {deviceFlow.stage === 'requesting'
                              ? '正在获取授权码…'
                              : '一键登录 GitHub 自动建库'}
                          </button>
                        </>
                      ) : deviceFlow.stage === 'waiting' ? (
                        <div className="space-y-3">
                          <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
                            请在任意浏览器（如 Edge）打开授权页，输入下方 8 位验证码并点 Authorize：
                          </p>
                          <div className="flex items-center justify-center py-2.5 px-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] font-mono text-[22px] font-bold tracking-[0.18em] select-all text-[var(--text-primary)]">
                            {deviceFlow.userCode}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopyWithToast(deviceFlow.userCode, '验证码').then((ok) => {
                                  if (ok) {
                                    setCopiedDeviceKey('code');
                                    window.setTimeout(() => setCopiedDeviceKey((k) => (k === 'code' ? null : k)), 1800);
                                  }
                                });
                              }}
                              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] ink-transition cursor-pointer"
                            >
                              {copiedDeviceKey === 'code' ? (
                                <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedDeviceKey === 'code' ? '已复制' : '复制验证码'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopyWithToast(deviceFlow.verificationUri, '授权链接').then((ok) => {
                                  if (ok) {
                                    setCopiedDeviceKey('url');
                                    window.setTimeout(() => setCopiedDeviceKey((k) => (k === 'url' ? null : k)), 1800);
                                  }
                                });
                              }}
                              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] ink-transition cursor-pointer"
                            >
                              {copiedDeviceKey === 'url' ? (
                                <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedDeviceKey === 'url' ? '已复制' : '复制授权链接'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void copyTextToClipboard(deviceFlow.userCode).then((ok) => {
                                  if (ok) {
                                    pushToast(
                                      `已复制验证码 ${deviceFlow.userCode}，请在浏览器粘贴确认`,
                                      'success'
                                    );
                                  }
                                  void openExternalUrl(deviceFlow.verificationUri);
                                });
                              }}
                              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-medium ink-transition cursor-pointer"
                            >
                              打开授权页
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-0.5 text-[12px] text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
                              等待你在浏览器中完成授权（剩余 {formatCountdown(remainingSec)}）…
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                cancelDeviceFlow();
                                setDeviceError(null);
                              }}
                              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 shrink-0 cursor-pointer"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 py-2 text-[12.5px] font-medium text-[var(--accent)]">
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>
                            授权成功！正在自动检查/新建私有仓库 inktree-data 并开始同步…
                          </span>
                        </div>
                      )}

                      {deviceError && (
                        <div className="flex items-start gap-2 p-2.5 rounded-lg border bg-[var(--semantic-danger-bg)] border-[var(--semantic-danger)] text-[var(--semantic-danger)] text-[12px]">
                          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{deviceError}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)] leading-relaxed">
                      桌面/安卓客户端支持一键授权自动建库；网页版 / iPhone PWA 推荐点右上角「扫码同步配置」2 秒导入，或使用下方令牌手动绑定。
                    </div>
                  )}

                  {isNative && (
                    <button
                      type="button"
                      onClick={() => setShowManualGithub((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showManualGithub ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>或使用手动令牌绑定（仅授权单个私有仓库）</span>
                    </button>
                  )}

                  {(!isNative || showManualGithub) && (
                    <div className="space-y-3.5">
                      {/* Collapsible 2-step guide */}
                      <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setShowGhGuide(!showGhGuide)}
                          className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <span>新手 2 步绑定指南（约 1 分钟）</span>
                          {showGhGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        {showGhGuide && (
                          <div className="px-3.5 pb-3 pt-1.5 space-y-2.5 border-t border-[var(--border-hairline)] text-[12px] text-[var(--text-secondary)]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>1. 新建私有库（建议勾上 README）</span>
                              <ExternalLinkActions
                                url={GH_NEW_REPO_URL}
                                label="去建私有库"
                                onCopied={() => pushToast('已复制建库链接', 'success')}
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="leading-relaxed">
                                2. 生成令牌（Permissions 点 + Add permissions → 勾选 Contents → 改为 Read and write）
                              </span>
                              <ExternalLinkActions
                                url={GH_NEW_PAT_URL}
                                label="去生成令牌"
                                onCopied={() => pushToast('已复制令牌链接', 'success')}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                  {/* Step 1: Token + Auto-detect */}
                  <Field label="第一步：粘贴访问令牌（Token）">
                    <div className="flex gap-2">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type={showSecret ? 'text' : 'password'}
                          value={token}
                          onChange={(e) => {
                            const val = e.target.value;
                            setToken(val);
                            const trimmed = val.trim();
                            if (
                              !owner.trim() &&
                              !repo.trim() &&
                              /^(github_pat_|ghp_)/.test(trimmed) &&
                              trimmed.length >= 30
                            ) {
                              void handleAutoDetectGithub(trimmed);
                            }
                          }}
                          placeholder="github_pat_... 或 ghp_..."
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
                      <button
                        type="button"
                        disabled={detecting || !token.trim()}
                        onClick={() => void handleAutoDetectGithub()}
                        className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-[var(--accent)] bg-[var(--accent-tint)] text-[var(--accent)] text-[12.5px] font-medium hover:opacity-90 disabled:opacity-45 shrink-0 ink-transition cursor-pointer"
                      >
                        {detecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        自动识别
                      </button>
                    </div>
                  </Field>

                  {/* Step 2: Pick discovered repo OR paste repo URL */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                        第二步：选择或粘贴同步仓库
                      </span>
                      {token.trim() && !ghRepos.some((r) => r.name.toLowerCase() === 'inktree-data') && (
                        <button
                          type="button"
                          disabled={creatingRepo}
                          onClick={() => void handleCreateGithubRepo()}
                          className="inline-flex items-center gap-1 text-[12px] text-[var(--accent)] hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {creatingRepo ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                          一键建库 inktree-data
                        </button>
                      )}
                    </div>

                    {ghRepos.length > 0 && (
                      <select
                        value={owner && repo ? `${owner}/${repo}` : ''}
                        onChange={(e) => {
                          const picked = ghRepos.find((r) => r.fullName === e.target.value);
                          if (picked) {
                            setOwner(picked.owner);
                            setRepo(picked.name);
                            setRepoInput(picked.fullName);
                            setBranch(picked.defaultBranch || 'main');
                            setTestResult(null);
                          }
                        }}
                        aria-label="选择已识别的 GitHub 仓库"
                        className={inputCls}
                      >
                        {ghRepos.map((r) => (
                          <option key={r.fullName} value={r.fullName}>
                            {r.fullName}（{r.isPrivate ? '私有' : '公开'}
                            {r.isEmpty ? ' · 空仓库' : ''}）
                          </option>
                        ))}
                      </select>
                    )}

                    <input
                      type="text"
                      value={repoInput}
                      onChange={(e) => handleRepoInputChange(e.target.value)}
                      placeholder="粘贴仓库网址（如 https://github.com/你/inktree-data）或 用户名/仓库名"
                      className={inputCls}
                    />
                  </div>

                  {/* Collapsible Advanced Options */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowGhAdvanced(!showGhAdvanced)}
                      className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showGhAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>高级选项（用户名 / 分支 / 目录）</span>
                    </button>
                    {showGhAdvanced && (
                      <div className="mt-2.5 space-y-2.5 p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <Field label="GitHub 用户名">
                            <input
                              type="text"
                              value={owner}
                              onChange={(e) => setOwner(e.target.value)}
                              placeholder="your-username"
                              className={inputCls}
                            />
                          </Field>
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
                        <Field label="GitHub API 加速地址（可选，无梯子时填自建 Worker）">
                          <input
                            type="url"
                            value={ghApiBase}
                            onChange={(e) => setGhApiBase(e.target.value)}
                            placeholder="留空默认直连 https://api.github.com"
                            className={inputCls}
                          />
                        </Field>
                        {isNative && (
                          <Field label="本机代理地址（仅当前桌面/平板生效，不写入二维码）">
                            <input
                              type="text"
                              value={nativeProxyDraft}
                              onChange={(e) => setNativeProxyDraft(e.target.value)}
                              placeholder="如 http://127.0.0.1:7897 或 socks5://127.0.0.1:7897，留空跟随系统"
                              className={inputCls}
                            />
                          </Field>
                        )}
                      </div>
                    )}
                  </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {/* Collapsible Nutstore 2-step guide */}
                  <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowDavGuide(!showDavGuide)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>坚果云 2 步获取应用密码</span>
                      {showDavGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    {showDavGuide && (
                      <div className="px-3.5 pb-3 pt-1 space-y-1.5 border-t border-[var(--border-hairline)] text-[12px] text-[var(--text-secondary)]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>1. 进入「安全选项 → 第三方应用管理」添加 InkTree</span>
                          <ExternalLinkActions
                            url={NUTSTORE_SECURITY_URL}
                            label="去坚果云"
                            onCopied={() => pushToast('已复制坚果云链接', 'success')}
                          />
                        </div>
                        <p>2. 复制生成的应用密码（注意不是你的登录密码）填入下方即可。</p>
                      </div>
                    )}
                  </div>

                  {/* Only 2 primary fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="坚果云邮箱 / 账号">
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

                  {isNative ? (
                    <p className="text-[12px] text-[var(--accent)] font-medium">
                      当前为原生客户端，已自动直连坚果云 WebDAV，无需配置转发地址。
                    </p>
                  ) : (
                    showPwaNutstoreHint && (
                      <p className="text-[12px] text-[var(--semantic-warn)] leading-relaxed">
                        浏览器 / iPhone PWA 受跨域限制无法直连坚果云，请在下方填入个人转发地址，或切换至「GitHub 私有仓库」免转发直连。
                      </p>
                    )
                  )}

                  {/* Collapsible Advanced Options */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowDavAdvanced(!showDavAdvanced)}
                      className="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showDavAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>高级选项（自定义 WebDAV / 转发地址）</span>
                    </button>
                    {showDavAdvanced && (
                      <div className="mt-2.5 space-y-2.5 p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                              WebDAV 服务器地址
                            </span>
                            <button
                              type="button"
                              onClick={() => setDavUrl(NUTSTORE_DEFAULT_URL)}
                              className="text-[11.5px] text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              恢复坚果云默认
                            </button>
                          </div>
                          <input
                            type="url"
                            value={davUrl}
                            onChange={(e) => setDavUrl(e.target.value)}
                            placeholder={NUTSTORE_DEFAULT_URL}
                            className={inputCls}
                          />
                        </div>
                        <Field label="CORS 转发地址（仅纯浏览器 / iPhone PWA 连坚果云时需要）">
                          <input
                            type="url"
                            value={davProxy}
                            onChange={(e) => setDavProxy(e.target.value)}
                            placeholder="https://your-worker.workers.dev"
                            className={inputCls}
                          />
                        </Field>
                        {isNative && (
                          <Field label="本机代理地址（仅当前桌面/平板生效，不写入二维码）">
                            <input
                              type="text"
                              value={nativeProxyDraft}
                              onChange={(e) => setNativeProxyDraft(e.target.value)}
                              placeholder="如 http://127.0.0.1:7897 或 socks5://127.0.0.1:7897，留空跟随系统"
                              className={inputCls}
                            />
                          </Field>
                        )}
                      </div>
                    )}
                  </div>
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
            </>
          )}
        </div>

        {/* Footer (only in setup mode) */}
        {mode === 'setup' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void runConnectionTest(buildConfig())}
                disabled={testing || diagnosing}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 ink-transition cursor-pointer"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                测试连接
              </button>
              <button
                type="button"
                onClick={() => void runNetworkDiagnostics()}
                disabled={diagnosing || testing}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50 ink-transition cursor-pointer"
                title="测量云端接口连通性与往返延迟"
              >
                {diagnosing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Activity className="w-3.5 h-3.5" />
                )}
                网络诊断
              </button>
              {currentConfig.provider !== 'none' && (
                <button
                  type="button"
                  onClick={() => {
                    cancelDeviceFlow();
                    void clearSyncConfig();
                  }}
                  className="h-8 px-2.5 rounded-lg text-[12.5px] text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-bg)] ink-transition cursor-pointer"
                >
                  清除凭据
                </button>
              )}
              {lastSyncTime && (
                <span className="hidden sm:inline text-[11.5px] text-[var(--text-muted)] tabular-nums">
                  上次同步{' '}
                  {new Date(lastSyncTime).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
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
        )}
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

function ExternalLinkActions({
  url,
  label,
  copyLabel = '复制链接',
  onCopied,
}: {
  url: string;
  label: string;
  copyLabel?: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopied(true);
      onCopied?.();
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => void openExternalUrl(url)}
        className="inline-flex items-center gap-1 text-[var(--accent)] font-medium hover:underline cursor-pointer"
      >
        {label}
        <ExternalLink className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={() => void handleCopy()}
        title="复制链接到其他浏览器打开"
        className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] ink-transition cursor-pointer"
      >
        {copied ? (
          <Check className="w-3 h-3 text-[var(--accent)]" />
        ) : (
          <Copy className="w-3 h-3" />
        )}
        {copied ? '已复制' : copyLabel}
      </button>
    </div>
  );
}
