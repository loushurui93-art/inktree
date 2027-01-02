import { useEffect, useRef, useState } from 'react';
import { Archive, Download, FileCode2, FileImage, FileJson, FileText, Network, Upload, X } from 'lucide-react';
import { computeMindMapLayout } from '../core/mindMapLayout';
import { exportToOpml, importFromOpml } from '../core/opmlCodec';
import {
  exportToJson,
  exportToMarkdown,
  exportWorkspaceBackup,
  importFromJson,
  importFromMarkdown,
  tryParseWorkspaceBackup,
  type EmbeddedBackupAsset,
} from '../core/markdownCodec';
import { buildStandaloneSvg, exportSvgAsPng, sanitizeFilename, saveOrShareFile } from '../core/exportCanvas';
import { collectAssetHashes, collectAssetRefs } from '../core/treeOps';
import { getAllAssets } from '../storage/db';
import { bytesToBase64 } from '../sync/base64';
import { useAppStore } from '../store/useAppStore';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

export function ExportModal() {
  const open = useAppStore((s) => s.exportModalOpen);
  const documents = useAppStore((s) => s.documents);
  const folders = useAppStore((s) => s.folders);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);

  const setExportModalOpen = useAppStore((s) => s.setExportModalOpen);
  const importDocument = useAppStore((s) => s.importDocument);
  const importWorkspaceBackup = useAppStore((s) => s.importWorkspaceBackup);
  const ensureAssetLocal = useAppStore((s) => s.ensureAssetLocal);
  const pushToast = useAppStore((s) => s.pushToast);

  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [mdText, setMdText] = useState('');
  const [busy, setBusy] = useState(false);
  const [embedImages, setEmbedImages] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setExportModalOpen]);

  if (!open) return null;
  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  const collectDataUrls = async (): Promise<Map<string, string>> => {
    const map = new Map<string, string>();
    if (!activeDoc) return map;
    const refs = collectAssetRefs(activeDoc.root);
    for (const ref of refs) {
      const blob = await ensureAssetLocal(ref);
      if (blob) {
        map.set(ref.hash, await blobToDataUrl(blob));
      }
    }
    return map;
  };

  const handleExportSvg = async () => {
    if (!activeDoc) return;
    setBusy(true);
    try {
      const layout = computeMindMapLayout(activeDoc.root, activeDoc.layout);
      const dataUrls = await collectDataUrls();
      const { svg } = buildStandaloneSvg(activeDoc, layout, dataUrls, resolvedTheme);
      const saved = await saveOrShareFile(
        new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
        `${sanitizeFilename(activeDoc.title)}.svg`
      );
      if (saved) pushToast('已导出 SVG 矢量图', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportPng = async () => {
    if (!activeDoc) return;
    setBusy(true);
    try {
      const layout = computeMindMapLayout(activeDoc.root, activeDoc.layout);
      const dataUrls = await collectDataUrls();
      const { svg, width, height } = buildStandaloneSvg(activeDoc, layout, dataUrls, resolvedTheme);
      const saved = await exportSvgAsPng(
        svg,
        width,
        height,
        `${sanitizeFilename(activeDoc.title)}.png`
      );
      if (saved) pushToast('已导出高清 PNG 图片', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导出 PNG 失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportMd = async () => {
    if (!activeDoc) return;
    const md = exportToMarkdown(activeDoc);
    const saved = await saveOrShareFile(
      new Blob([md], { type: 'text/markdown;charset=utf-8' }),
      `${sanitizeFilename(activeDoc.title)}.md`
    );
    if (saved) pushToast('已导出 Markdown 文件', 'success');
  };

  const handleExportJson = async () => {
    if (!activeDoc) return;
    const json = exportToJson(activeDoc);
    const saved = await saveOrShareFile(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `${sanitizeFilename(activeDoc.title)}.json`
    );
    if (saved) pushToast('已导出 JSON 数据', 'success');
  };

  const handleExportOpml = async () => {
    if (!activeDoc) return;
    const opml = exportToOpml(activeDoc);
    const saved = await saveOrShareFile(
      new Blob([opml], { type: 'text/x-opml;charset=utf-8' }),
      `${sanitizeFilename(activeDoc.title)}.opml`
    );
    if (saved) pushToast('已导出 OPML 文件（兼容幕布）', 'success');
  };

  const handleExportWorkspace = async () => {
    setBusy(true);
    try {
      let embeddedAssets: EmbeddedBackupAsset[] | undefined;
      if (embedImages) {
        const referencedHashes = new Set<string>();
        for (const doc of documents) {
          for (const h of collectAssetHashes(doc.root)) {
            referencedHashes.add(h);
          }
        }
        if (referencedHashes.size > 0) {
          const allAssets = await getAllAssets();
          const picked: EmbeddedBackupAsset[] = [];
          for (const a of allAssets) {
            if (!referencedHashes.has(a.hash)) continue;
            const buf =
              typeof a.blob.arrayBuffer === 'function'
                ? await a.blob.arrayBuffer()
                : await new Promise<ArrayBuffer>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result as ArrayBuffer);
                    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
                    reader.readAsArrayBuffer(a.blob);
                  });
            picked.push({
              hash: a.hash,
              mimeType: a.mimeType || 'image/webp',
              width: a.width,
              height: a.height,
              dataBase64: bytesToBase64(new Uint8Array(buf)),
            });
          }
          if (picked.length > 0) embeddedAssets = picked;
        }
      }
      const json = exportWorkspaceBackup(folders, documents, embeddedAssets);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const saved = await saveOrShareFile(
        new Blob([json], { type: 'application/json;charset=utf-8' }),
        `inktree-backup-${dateStamp}.json`
      );
      if (saved) {
        pushToast(
          embeddedAssets && embeddedAssets.length > 0
            ? `已导出全库备份（${documents.length} 篇导图、${embeddedAssets.length} 张图片）`
            : `已导出全库备份（${documents.length} 篇导图）`,
          'success'
        );
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '全库备份失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImportText = async () => {
    if (!mdText.trim()) return;
    const doc = importFromMarkdown(mdText);
    await importDocument(doc);
    setMdText('');
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json')) {
        const backup = tryParseWorkspaceBackup(text);
        if (backup) {
          await importWorkspaceBackup(backup);
        } else {
          const doc = importFromJson(text);
          await importDocument(doc);
        }
      } else if (lower.endsWith('.opml') || lower.endsWith('.xml')) {
        const baseName = file.name.replace(/\.(opml|xml)$/i, '');
        const doc = importFromOpml(text, baseName || '导入的 OPML 导图');
        await importDocument(doc);
      } else {
        const baseName = file.name.replace(/\.(md|markdown|txt)$/i, '');
        const doc = importFromMarkdown(text, baseName || '导入的导图');
        await importDocument(doc);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导入文件失败', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={() => setExportModalOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="导入与导出"
    >
      <div
        className="w-full max-w-[460px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-float)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 h-14 border-b border-[var(--border-hairline)]">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">导入与导出</h2>
          <button
            type="button"
            onClick={() => setExportModalOpen(false)}
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="inline-flex w-full p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-md text-[13px] font-medium ink-transition cursor-pointer ${
                tab === 'export'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              导出当前导图
            </button>
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-md text-[13px] font-medium ink-transition cursor-pointer ${
                tab === 'import'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              导入文件 / 文本
            </button>
          </div>

          {tab === 'export' ? (
            <div className="space-y-3">
              {activeDoc ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <ExportButton
                    icon={<FileImage className="w-5 h-5" />}
                    title="PNG 高清图"
                    desc="适合分享与演示"
                    disabled={busy}
                    onClick={() => void handleExportPng()}
                  />
                  <ExportButton
                    icon={<FileCode2 className="w-5 h-5" />}
                    title="SVG 矢量图"
                    desc="无限缩放不失真"
                    disabled={busy}
                    onClick={() => void handleExportSvg()}
                  />
                  <ExportButton
                    icon={<FileText className="w-5 h-5" />}
                    title="Markdown"
                    desc="兼容笔记软件"
                    onClick={() => void handleExportMd()}
                  />
                  <ExportButton
                    icon={<FileJson className="w-5 h-5" />}
                    title="JSON 数据"
                    desc="单篇结构备份"
                    onClick={() => void handleExportJson()}
                  />
                  <div className="col-span-2">
                    <button
                      type="button"
                      onClick={() => void handleExportOpml()}
                      className="w-full flex items-center justify-center gap-2 h-9 px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)] hover:bg-[var(--accent-tint)] text-[13px] font-medium text-[var(--text-primary)] ink-transition cursor-pointer"
                    >
                      <Network className="w-4 h-4 text-[var(--accent)]" />
                      <span>OPML（幕布 / WorkFlowy 通用）</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-center text-[13px] text-[var(--text-muted)] py-4">
                  当前未选择导图，可直接导出下方全库备份
                </p>
              )}

              <label className="flex items-center gap-2 px-1 text-[12px] text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={embedImages}
                  onChange={(e) => setEmbedImages(e.target.checked)}
                  className="accent-[var(--accent)] w-3.5 h-3.5 rounded cursor-pointer"
                />
                <span>同时内嵌本地图片资源（完全离线迁移）</span>
              </label>

              <button
                type="button"
                onClick={() => void handleExportWorkspace()}
                disabled={busy || documents.length === 0}
                className="w-full flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:border-[var(--accent)] hover:bg-[var(--accent-tint)] disabled:opacity-45 text-[13px] font-medium text-[var(--text-primary)] ink-transition cursor-pointer"
              >
                <Archive className="w-4 h-4 text-[var(--accent)]" />
                <span>备份全部文档与文件夹（JSON）</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] text-[var(--text-secondary)]">
                  粘贴 Markdown 大纲，或直接选择 .md / .opml / .json 文件
                </span>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer shrink-0"
                >
                  选择文件
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".md,.markdown,.txt,.json,.opml,.xml"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportFile(file);
                    e.target.value = '';
                  }}
                />
              </div>
              <textarea
                rows={6}
                value={mdText}
                onChange={(e) => setMdText(e.target.value)}
                placeholder={'# 我的计划\n- 第一阶段\n  - [ ] 完成调研\n  - [x] 搭建原型\n- 第二阶段'}
                className="w-full p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] focus:outline-none focus:border-[var(--accent)] resize-none leading-relaxed"
              />
              <button
                type="button"
                disabled={!mdText.trim()}
                onClick={() => void handleImportText()}
                className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-[13px] font-medium ink-transition cursor-pointer"
              >
                生成导图
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ExportButton({
  icon,
  title,
  desc,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex flex-col items-start gap-1 p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)] hover:bg-[var(--accent-tint)] disabled:opacity-50 text-left ink-transition cursor-pointer"
    >
      <span className="text-[var(--accent)]">{icon}</span>
      <span className="text-[13.5px] font-medium text-[var(--text-primary)]">{title}</span>
      <span className="text-[12px] text-[var(--text-muted)]">{desc}</span>
    </button>
  );
}
