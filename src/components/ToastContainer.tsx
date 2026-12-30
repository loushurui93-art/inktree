import { X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function ToastContainer() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 pointer-events-none safe-bottom">
      {toasts.map((t) => {
        const toneClass =
          t.tone === 'error'
            ? 'bg-[var(--semantic-danger-bg)] border-[var(--semantic-danger)] text-[var(--semantic-danger)]'
            : t.tone === 'success'
              ? 'bg-[var(--accent-tint)] border-[var(--accent)] text-[var(--accent)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)]';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-lg border shadow-[var(--shadow-float)] text-[13px] font-medium ${toneClass}`}
            role="status"
          >
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
