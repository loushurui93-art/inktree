import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { countAllNodes, diffMindTrees } from '../core/treeOps';
import { useAppStore } from '../store/useAppStore';

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ConflictModal() {
  const conflicts = useAppStore((s) => s.conflicts);
  const resolveConflict = useAppStore((s) => s.resolveConflict);
  const [showDiff, setShowDiff] = useState(false);

  const conflict = conflicts[0] ?? null;
  const diff = useMemo(() => {
    if (!conflict) return { added: [], modified: [], removed: [] };
    return diffMindTrees(conflict.remoteDoc?.root ?? null, conflict.localDoc.root);
  }, [conflict]);

  if (!conflict) return null;

  const localCount = countAllNodes(conflict.localDoc.root);
  const remoteCount = conflict.remoteDoc ? countAllNodes(conflict.remoteDoc.root) : 0;
  const totalChanges = diff.added.length + diff.modified.length + diff.removed.length;

  const previewItems = [
    ...diff.added.map((text) => ({ kind: 'add' as const, text })),
    ...diff.modified.map((text) => ({ kind: 'mod' as const, text })),
    ...diff.removed.map((text) => ({ kind: 'rem' as const, text })),
  ].slice(0, 12);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="同步冲突处理"
    >
      <div className="w-full max-w-[460px] max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-float)] p-5 space-y-4 overflow-y-auto ink-scroll">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[var(--semantic-danger)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              检测到跨端同步冲突
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              导图「{conflict.docTitle}」
              {conflict.reason === 'remote_deleted'
                ? '已在云端被删除，但本地仍有未上传修改。'
                : '在本地和云端同时发生了修改。'}
              请选择要保留的版本：
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-[12.5px]">
          <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-1">
            <div className="font-medium text-[var(--text-primary)]">本地版本</div>
            <div className="text-[var(--text-muted)] tabular-nums">
              {fmtTime(conflict.localDoc.updatedAt)}
            </div>
            <div className="text-[var(--text-secondary)] tabular-nums">{localCount} 个节点</div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-1">
            <div className="font-medium text-[var(--text-primary)]">云端版本</div>
            {conflict.remoteDoc ? (
              <>
                <div className="text-[var(--text-muted)] tabular-nums">
                  {fmtTime(conflict.remoteDoc.updatedAt)}
                </div>
                <div className="text-[var(--text-secondary)] tabular-nums">
                  {remoteCount} 个节点
                </div>
              </>
            ) : (
              <div className="text-[var(--semantic-danger)]">已在云端删除</div>
            )}
          </div>
        </div>

        {totalChanges > 0 && (
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDiff((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span className="tabular-nums">
                查看节点差异（+{diff.added.length} / ~{diff.modified.length} / -{diff.removed.length}）
              </span>
              {showDiff ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showDiff && (
              <div className="px-3 pb-2.5 pt-1 border-t border-[var(--border-hairline)] space-y-1 max-h-[160px] overflow-y-auto ink-scroll text-[12px]">
                {previewItems.map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2 leading-snug">
                    <span
                      className={`font-mono font-bold shrink-0 ${
                        item.kind === 'add'
                          ? 'text-[var(--accent)]'
                          : item.kind === 'mod'
                            ? 'text-[var(--semantic-warn)]'
                            : 'text-[var(--semantic-danger)]'
                      }`}
                    >
                      {item.kind === 'add' ? '+' : item.kind === 'mod' ? '~' : '-'}
                    </span>
                    <span className="text-[var(--text-primary)] break-words min-w-0">
                      {item.text}
                    </span>
                  </div>
                ))}
                {totalChanges > previewItems.length && (
                  <p className="text-[11px] text-[var(--text-muted)] pt-0.5 tabular-nums">
                    还有 {totalChanges - previewItems.length} 处变动未展开
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            type="button"
            onClick={() => void resolveConflict(conflict.id, 'keep_remote')}
            className="flex-1 h-9 rounded-lg border border-[var(--border-strong)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] ink-transition cursor-pointer"
          >
            保留云端
          </button>
          <button
            type="button"
            onClick={() => void resolveConflict(conflict.id, 'keep_local')}
            className="flex-1 h-9 rounded-lg border border-[var(--accent)] text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--accent-tint)] ink-transition cursor-pointer"
          >
            保留本地
          </button>
          <button
            type="button"
            onClick={() => void resolveConflict(conflict.id, 'save_as_copy')}
            className="flex-1 h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium ink-transition cursor-pointer"
          >
            另存为副本
          </button>
        </div>
      </div>
    </div>
  );
}
