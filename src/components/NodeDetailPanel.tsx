import { useEffect, useRef, useState } from 'react';
import { ExternalLink, ImagePlus, Link2, Tag, Trash2, X } from 'lucide-react';
import type { PriorityLevel, ProgressValue } from '../types/document';
import { findNode } from '../core/treeOps';
import { sanitizeSafeUrl } from '../core/urlSafety';
import { SafeMarkdownNote } from '../core/safeMarkdown';
import { openExternalUrl } from '../tauri/bridge';
import { useAppStore } from '../store/useAppStore';
import { ImageThumb } from './ImageThumb';

const PROGRESS_OPTIONS: Array<ProgressValue | undefined> = [undefined, 0, 25, 50, 75, 100];
const PRIORITY_OPTIONS: Array<{ value: PriorityLevel | undefined; label: string }> = [
  { value: undefined, label: '无' },
  { value: 1, label: 'P1' },
  { value: 2, label: 'P2' },
  { value: 3, label: 'P3' },
];

export function NodeDetailPanel() {
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const documents = useAppStore((s) => s.documents);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);

  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const patchNode = useAppStore((s) => s.patchNode);
  const attachImageToNode = useAppStore((s) => s.attachImageToNode);
  const removeImageFromNode = useAppStore((s) => s.removeImageFromNode);
  const setLightboxAsset = useAppStore((s) => s.setLightboxAsset);

  const [tagDraft, setTagDraft] = useState('');
  const [notePreview, setNotePreview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNotePreview(false);
  }, [selectedNodeId]);

  useEffect(() => {
    if (!inspectorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectorOpen, setInspectorOpen]);

  if (!inspectorOpen) return null;

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;
  const node = activeDoc && selectedNodeId ? findNode(activeDoc.root, selectedNodeId) : activeDoc?.root ?? null;
  if (!node) return null;
  const rawLinkUrl = node.link?.url ?? '';
  const safeLinkUrl = sanitizeSafeUrl(rawLinkUrl);
  const hasInvalidLink = Boolean(rawLinkUrl.trim() && !safeLinkUrl);

  const handleAddTag = () => {
    const clean = tagDraft.trim().replace(/^#+/, '');
    if (!clean) return;
    const next = Array.from(new Set([...(node.tags ?? []), clean]));
    patchNode(node.id, { tags: next });
    setTagDraft('');
  };

  const handleRemoveTag = (tag: string) => {
    const next = (node.tags ?? []).filter((t) => t !== tag);
    patchNode(node.id, { tags: next.length > 0 ? next : undefined });
  };

  const panelBody = (
    <div className="flex flex-col h-full bg-[var(--bg-surface)]">
      <div className="flex items-center justify-between px-4 h-14 border-b border-[var(--border-hairline)] shrink-0">
        <h2 className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate">
          节点属性
        </h2>
        <button
          type="button"
          onClick={() => setInspectorOpen(false)}
          className="p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] ink-transition cursor-pointer"
          aria-label="关闭节点属性"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto ink-scroll p-4 space-y-5">
        {/* Selected node summary */}
        <div className="text-[13.5px] font-medium text-[var(--text-primary)] pb-3 border-b border-[var(--border-hairline)] break-words">
          {node.text || '（空节点）'}
        </div>

        {/* Status: Todo */}
        <section className="space-y-2">
          <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">待办状态</label>
          <div className="inline-flex w-full p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            {[
              { value: undefined, label: '无' },
              { value: 'open' as const, label: '待办' },
              { value: 'done' as const, label: '已完成' },
            ].map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => patchNode(node.id, { todo: opt.value })}
                className={`flex-1 h-7 rounded-md text-[12.5px] ink-transition cursor-pointer ${
                  node.todo === opt.value
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] font-medium shadow-[var(--shadow-card)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Priority */}
        <section className="space-y-2">
          <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">优先级</label>
          <div className="inline-flex w-full p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            {PRIORITY_OPTIONS.map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => patchNode(node.id, { priority: opt.value })}
                className={`flex-1 h-7 rounded-md text-[12.5px] tabular-nums ink-transition cursor-pointer ${
                  node.priority === opt.value
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] font-medium shadow-[var(--shadow-card)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Progress */}
        <section className="space-y-2">
          <label className="text-[12.5px] font-medium text-[var(--text-secondary)]">进度</label>
          <div className="grid grid-cols-6 gap-1 p-0.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            {PROGRESS_OPTIONS.map((opt) => (
              <button
                key={String(opt)}
                type="button"
                onClick={() => patchNode(node.id, { progress: opt })}
                className={`h-7 rounded-md text-[11.5px] tabular-nums ink-transition cursor-pointer ${
                  node.progress === opt
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] font-medium shadow-[var(--shadow-card)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt === undefined ? '无' : `${opt}%`}
              </button>
            ))}
          </div>
        </section>

        {/* Markdown Note */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="node-note-input" className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              备注（支持多行 / Markdown）
            </label>
            {node.note?.trim() && (
              <button
                type="button"
                onClick={() => setNotePreview((v) => !v)}
                className="text-[12px] text-[var(--accent)] hover:underline cursor-pointer"
              >
                {notePreview ? '编辑' : '预览'}
              </button>
            )}
          </div>
          {notePreview && node.note?.trim() ? (
            <div
              onClick={() => setNotePreview(false)}
              className="min-h-[96px] p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] text-[var(--text-secondary)] leading-relaxed cursor-text"
              title="点击切回编辑"
            >
              <SafeMarkdownNote text={node.note} />
            </div>
          ) : (
            <textarea
              id="node-note-input"
              rows={4}
              value={node.note ?? ''}
              onChange={(e) => patchNode(node.id, { note: e.target.value || undefined })}
              placeholder="补充背景说明、要点或草稿... 支持 **加粗**、*斜体*、`代码`、- 列表、[链接](url)"
              className="w-full p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-y ink-transition leading-relaxed"
            />
          )}
        </section>

        {/* Hyperlink */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
            <Link2 className="w-3.5 h-3.5" />
            <span>超链接</span>
          </div>
          <input
            type="url"
            value={node.link?.url ?? ''}
            onChange={(e) => {
              const url = e.target.value.trim();
              patchNode(node.id, {
                link: url ? { url, label: node.link?.label } : undefined,
              });
            }}
            placeholder="https://example.com"
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] focus:outline-none focus:border-[var(--accent)] ink-transition"
          />
          {hasInvalidLink && (
            <p className="text-[11.5px] text-[var(--semantic-danger)]">
              仅支持 http://、https:// 或 mailto: 链接
            </p>
          )}
          {safeLinkUrl && (
            <a
              href={safeLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                void openExternalUrl(safeLinkUrl);
              }}
              className="inline-flex items-center gap-1 text-[12px] text-[var(--accent)] hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              打开链接
            </a>
          )}
          {node.link?.url && (
            <input
              type="text"
              value={node.link?.label ?? ''}
              onChange={(e) =>
                patchNode(node.id, {
                  link: { url: node.link!.url, label: e.target.value || undefined },
                })
              }
              placeholder="链接显示名称（可选）"
              className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] focus:outline-none focus:border-[var(--accent)] ink-transition"
            />
          )}
        </section>

        {/* Tags */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
            <Tag className="w-3.5 h-3.5" />
            <span>标签</span>
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTag();
                }
              }}
              placeholder="输入标签后按回车"
              className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[13px] focus:outline-none focus:border-[var(--accent)] ink-transition"
            />
            <button
              type="button"
              onClick={handleAddTag}
              className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-tint)] hover:text-[var(--accent)] text-[12.5px] font-medium ink-transition cursor-pointer"
            >
              添加
            </button>
          </div>
          {node.tags && node.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {node.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[12px] text-[var(--text-secondary)]"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="hover:text-[var(--semantic-danger)] cursor-pointer"
                    aria-label={`删除标签 ${tag}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Images */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>节点插图</span>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-[12.5px] text-[var(--accent)] hover:underline cursor-pointer"
            >
              选择图片
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void attachImageToNode(node.id, file);
                e.target.value = '';
              }}
            />
          </div>
          <p className="text-[11.5px] text-[var(--text-muted)]">
            自动压缩为 WebP 并与导图 JSON 分离存储，跨端同步只上传一次。
          </p>
          {node.images && node.images.length > 0 && (
            <div className="space-y-2">
              {node.images.map((img) => (
                <div
                  key={img.hash}
                  className="relative group flex items-center justify-between gap-2 p-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                >
                  <ImageThumb
                    image={img}
                    maxWidth={180}
                    maxHeight={96}
                    onClick={(asset) => setLightboxAsset(asset)}
                  />
                  <button
                    type="button"
                    onClick={() => removeImageFromNode(node.id, img.hash)}
                    className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-bg)] cursor-pointer"
                    title="移除图片"
                    aria-label="移除图片"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop right side panel */}
      <aside className="hidden lg:block w-[296px] shrink-0 h-full border-l border-[var(--border-hairline)]">
        {panelBody}
      </aside>

      {/* Mobile & Tablet bottom sheet / overlay */}
      <div className="lg:hidden fixed inset-0 z-40 flex items-end sm:items-stretch sm:justify-end">
        <div
          className="fixed inset-0 bg-black/35"
          onClick={() => setInspectorOpen(false)}
          aria-hidden="true"
        />
        <div className="relative z-10 w-full sm:w-[320px] max-h-[82vh] sm:max-h-full sm:h-full rounded-t-2xl sm:rounded-none overflow-hidden shadow-2xl safe-bottom">
          {panelBody}
        </div>
      </div>
    </>
  );
}
