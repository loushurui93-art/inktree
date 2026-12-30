import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useAssetUrl } from '../hooks/useAssetUrl';

export function ImageLightbox() {
  const asset = useAppStore((s) => s.lightboxAsset);
  const setLightboxAsset = useAppStore((s) => s.setLightboxAsset);
  const url = useAssetUrl(asset ?? undefined);

  useEffect(() => {
    if (!asset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxAsset(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asset, setLightboxAsset]);

  if (!asset) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={() => setLightboxAsset(null)}
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
    >
      <button
        type="button"
        onClick={() => setLightboxAsset(null)}
        className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 ink-transition"
        aria-label="关闭预览"
      >
        <X className="w-5 h-5" />
      </button>
      {url ? (
        <img
          src={url}
          alt={asset.alt || '节点插图'}
          className="max-w-[92vw] max-h-[88vh] rounded-lg object-contain shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <div className="text-white/80 text-sm">正在加载图片...</div>
      )}
    </div>
  );
}
