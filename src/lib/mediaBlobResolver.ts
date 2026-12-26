import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';

const CANONICAL_MEDIA_RE =
  /(?:^|\/)uploads\/(med_[a-z0-9]+_[a-z0-9]+\.(?:jpg|jpeg|png|webp|gif|avif|mp4|m4v|webm|mov|ogv|3gp))$/i;

const resolvedBlobUrlCache = new Map<string, string>();
const inFlightHydrations = new Map<string, Promise<string | null>>();

export function extractCanonicalMediaFileName(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const cleaned = rawUrl.trim().split('#')[0].split('?')[0];
  if (!cleaned) return null;
  const match = cleaned.match(CANONICAL_MEDIA_RE);
  return match ? match[1] : null;
}

export function getCachedMediaBlobUrl(rawUrl?: string | null): string | null {
  const fileName = extractCanonicalMediaFileName(rawUrl);
  if (!fileName) return null;
  return resolvedBlobUrlCache.get(fileName) || null;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binStr = atob(base64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

export async function hydrateMediaBlobToObjectUrl(rawUrl?: string | null): Promise<string | null> {
  const fileName = extractCanonicalMediaFileName(rawUrl);
  if (!fileName) return null;

  const existing = resolvedBlobUrlCache.get(fileName);
  if (existing) return existing;

  const pending = inFlightHydrations.get(fileName);
  if (pending) return pending;

  const task = (async (): Promise<string | null> => {
    try {
      const blobId = fileName.replace(/\./g, '_');
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(blobId)) return null;

      const metaSnap = await getDoc(doc(db, 'media_blobs', blobId));
      if (!metaSnap.exists()) return null;

      const meta = metaSnap.data() as {
        status?: string;
        chunkCount?: number;
        mimeType?: string;
      };

      const chunkCount = Number(meta.chunkCount || 0);
      if (meta.status !== 'ready' || !Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > 80) {
        return null;
      }

      const parts: Uint8Array[] = new Array(chunkCount);
      const BATCH_SIZE = 6;

      for (let start = 0; start < chunkCount; start += BATCH_SIZE) {
        const end = Math.min(chunkCount, start + BATCH_SIZE);
        const indices: number[] = [];
        for (let idx = start; idx < end; idx++) indices.push(idx);

        await Promise.all(
          indices.map(async (idx) => {
            const chunkSnap = await getDoc(doc(db, 'media_blobs', blobId, 'chunks', String(idx)));
            if (!chunkSnap.exists()) {
              throw new Error(`Missing media chunk ${idx}`);
            }
            const chunkData = chunkSnap.data() as { dataBase64?: string };
            if (!chunkData.dataBase64) {
              throw new Error(`Empty media chunk ${idx}`);
            }
            parts[idx] = base64ToUint8Array(chunkData.dataBase64);
          })
        );
      }

      const blob = new Blob(parts as BlobPart[], {
        type: meta.mimeType || 'application/octet-stream',
      });
      if (!blob.size) return null;

      const objectUrl = URL.createObjectURL(blob);
      resolvedBlobUrlCache.set(fileName, objectUrl);
      return objectUrl;
    } catch {
      return null;
    } finally {
      inFlightHydrations.delete(fileName);
    }
  })();

  inFlightHydrations.set(fileName, task);
  return task;
}

export function useResolvedMediaSrc(rawSrc?: string | null) {
  const normalized = rawSrc?.trim() || '';
  const cached = getCachedMediaBlobUrl(normalized);

  const [hydratedFor, setHydratedFor] = useState<{ src: string; blobUrl: string } | null>(() =>
    cached && normalized ? { src: normalized, blobUrl: cached } : null
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const attemptingRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    attemptingRef.current = null;
    const hit = getCachedMediaBlobUrl(normalized);
    if (hit && normalized) {
      setHydratedFor({ src: normalized, blobUrl: hit });
      setFailedSrc(null);
    } else {
      setHydratedFor((prev) => (prev?.src === normalized ? prev : null));
      setFailedSrc((prev) => (prev === normalized ? prev : null));
    }
  }, [normalized]);

  const resolvedSrc =
    hydratedFor && hydratedFor.src === normalized
      ? hydratedFor.blobUrl
      : cached || normalized;

  const isHydratedBlob = Boolean(
    (hydratedFor && hydratedFor.src === normalized) || cached
  );
  const exhausted = Boolean(normalized && failedSrc === normalized);

  const handleMediaError = useCallback(async (): Promise<boolean> => {
    if (!normalized) return false;
    const canonical = extractCanonicalMediaFileName(normalized);
    const alreadyTriedHydration =
      attemptingRef.current === normalized ||
      (hydratedFor && hydratedFor.src === normalized) ||
      Boolean(cached);

    if (!canonical || alreadyTriedHydration) {
      if (mountedRef.current) setFailedSrc(normalized);
      return false;
    }

    attemptingRef.current = normalized;
    const blobUrl = await hydrateMediaBlobToObjectUrl(normalized);
    if (!mountedRef.current) return Boolean(blobUrl);

    if (blobUrl) {
      setHydratedFor({ src: normalized, blobUrl });
      setFailedSrc(null);
      return true;
    }

    setFailedSrc(normalized);
    return false;
  }, [normalized, hydratedFor, cached]);

  return {
    resolvedSrc,
    isHydratedBlob,
    exhausted,
    handleMediaError,
  };
}
