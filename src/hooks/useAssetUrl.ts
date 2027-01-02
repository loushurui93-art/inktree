import { useCallback, useEffect, useState } from 'react';
import type { NodeImageRef } from '../types/document';
import { useAppStore } from '../store/useAppStore';

export type AssetLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface AssetResource {
  url: string | null;
  status: AssetLoadStatus;
  retry: () => void;
}

export function useAssetResource(ref: NodeImageRef | undefined): AssetResource {
  const [url, setUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<AssetLoadStatus>(ref?.hash ? 'loading' : 'idle');
  const [retryTick, setRetryTick] = useState(0);
  const ensureAssetLocal = useAppStore((s) => s.ensureAssetLocal);
  const assetVersion = useAppStore((s) => s.assetVersion);

  const retry = useCallback(() => {
    setRetryTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!ref?.hash) {
      setUrl(null);
      setStatus('idle');
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setStatus('loading');

    void ensureAssetLocal(ref)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setUrl(null);
          setStatus('error');
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        setStatus('loaded');
      })
      .catch(() => {
        if (cancelled) return;
        setUrl(null);
        setStatus('error');
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [ref?.hash, ref?.mimeType, assetVersion, retryTick, ensureAssetLocal]);

  return { url, status, retry };
}

export function useAssetUrl(ref: NodeImageRef | undefined): string | null {
  return useAssetResource(ref).url;
}
