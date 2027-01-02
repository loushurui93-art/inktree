import { RefreshCw } from 'lucide-react';
import type { NodeImageRef } from '../types/document';
import { useAssetResource } from '../hooks/useAssetUrl';

interface ImageThumbProps {
  image: NodeImageRef;
  maxWidth?: number;
  maxHeight?: number;
  onClick?: (image: NodeImageRef) => void;
  className?: string;
}

export function ImageThumb({
  image,
  maxWidth = 180,
  maxHeight = 112,
  onClick,
  className = '',
}: ImageThumbProps) {
  const { url, status, retry } = useAssetResource(image);

  const aspect = image.width / Math.max(1, image.height);
  const displayW = Math.min(maxWidth, Math.round(maxHeight * aspect));
  const displayH = Math.min(maxHeight, Math.round(displayW / Math.max(0.2, aspect)));

  if (status === 'error') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          retry();
        }}
        className={`rounded-md border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-bg)]/40 flex flex-col items-center justify-center gap-1 px-2 text-[11px] text-[var(--semantic-danger)] hover:opacity-85 ink-transition cursor-pointer ${className}`}
        style={{ width: Math.max(96, displayW), height: Math.max(54, displayH) }}
        title="点击重新加载图片"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>加载失败 · 重试</span>
      </button>
    );
  }

  if (!url) {
    return (
      <div
        className={`rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-center text-[12px] text-[var(--text-muted)] ${className}`}
        style={{ width: Math.max(72, displayW), height: Math.max(48, displayH) }}
      >
        加载中
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(image);
      }}
      className={`block rounded-md overflow-hidden border border-[var(--border-hairline)] hover:border-[var(--accent)] ink-transition cursor-zoom-in p-0 bg-transparent ${className}`}
      title="点击查看大图"
    >
      <img
        src={url}
        alt={image.alt || '节点插图'}
        className="block object-cover"
        style={{ width: 'auto', maxWidth, height: 'auto', maxHeight }}
        draggable={false}
      />
    </button>
  );
}
