import { AlertTriangle } from 'lucide-react';
import { countAllNodes } from '../core/treeOps';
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

  if (conflicts.length === 0) return null;
  const conflict = conflicts[0];

  const localCount = countAllNodes(conflict.localDoc.root);
  const remoteCount = conflict.remoteDoc ? countAllNodes(conflict.remoteDoc.root) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="同步冲突处理"
    >
      <div className="w-full max-w-[460px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-float)] p-5 space-y-4">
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
