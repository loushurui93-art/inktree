import { useEffect, useState } from 'react';
import type { NodeImageRef } from '../types/document';
import { useAppStore } from '../store/useAppStore';

export function useAssetUrl(ref: NodeImageRef | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const ensureAssetLocal = useAppStore((s) => s.ensureAssetLocal);
  const assetVersion = useAppStore((s) => s.assetVersion);

  useEffect(() => {
    if (!ref?.hash) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;

    void ensureAssetLocal(ref).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [ref?.hash, ref?.mimeType, assetVersion, ensureAssetLocal]);

  return url;
}
