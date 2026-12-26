import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from './firebase';

export function isSupportedVideoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  return /\.(mp4|webm|mov|m4v|ogv|ogg|3gp)$/i.test(file.name || '');
}

export function isSupportedImageFile(file: File): boolean {
  if (isSupportedVideoFile(file)) return false;
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  if (/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '')) return true;
  // Android gallery / content URI pickers sometimes omit both MIME type and extension
  if (!mime || mime === 'application/octet-stream') {
    return !/\.(mp4|webm|mov|m4v|ogv|ogg|3gp|avi|mkv|pdf|docx?|xlsx?|zip|rar|txt|mp3|wav)$/i.test(
      file.name || ''
    );
  }
  return false;
}

export function isSupportedMediaFile(file: File): boolean {
  return isSupportedImageFile(file) || isSupportedVideoFile(file);
}

function inferVideoMimeType(file: File): string {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return mime;
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mov') return 'video/quicktime';
  if (ext === 'ogv' || ext === 'ogg') return 'video/ogg';
  if (ext === '3gp') return 'video/3gpp';
  return 'video/mp4';
}

function withTimeout<T>(promise: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(msg)), ms)),
  ]);
}

/**
 * Captures a crisp JPEG frame from a selected video file before upload so cards,
 * sliders, and mobile feeds always display the actual video scene immediately.
 */
export async function extractVideoPosterFile(videoFile: File): Promise<File | null> {
  if (typeof document === 'undefined' || !isSupportedVideoFile(videoFile)) return null;
  const objectUrl = URL.createObjectURL(videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const fail = () => {
          if (settled) return;
          settled = true;
          reject(new Error('Video frame decode failed'));
        };

        video.onloadedmetadata = () => {
          const targetSeek =
            video.duration && isFinite(video.duration) && video.duration > 0.5
              ? Math.min(0.4, video.duration * 0.15)
              : 0.1;
          try {
            video.currentTime = targetSeek;
          } catch {
            if (video.readyState >= 2) finish();
          }
        };
        video.onseeked = () => finish();
        video.onloadeddata = () => {
          // Fallback in case onseeked doesn't fire on some mobile browsers
          setTimeout(() => {
            if (video.videoWidth > 0 && video.videoHeight > 0) finish();
          }, 180);
        };
        video.onerror = () => fail();
        video.src = objectUrl;
        video.load();
      }),
      6000,
      'Video poster capture timeout'
    );

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const width = Math.max(1, Math.round(vw * scale));
    const height = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, width, height);

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
    );
    if (!jpegBlob || jpegBlob.size === 0) return null;

    const baseName = (videoFile.name || 'video').replace(/\.[^.]+$/, '') || 'video';
    return new File([jpegBlob], `${baseName}_poster.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function decodeToCanvasSource(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await withTimeout(createImageBitmap(file), 6000, 'Bitmap decode timeout');
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall back to HTMLImageElement
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await withTimeout(
      new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      }),
      6000,
      'Image decode timeout'
    );
    return {
      width: img.naturalWidth || 1,
      height: img.naturalHeight || 1,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function optimizeImageBlob(file: File): Promise<{ blob: Blob; mimeType: string; fileName: string }> {
  const safeName = file.name && file.name.trim() ? file.name.trim() : `photo_${Date.now()}.jpg`;

  // Preserve videos untouched with proper video MIME type
  if (isSupportedVideoFile(file)) {
    return {
      blob: file,
      mimeType: inferVideoMimeType(file),
      fileName: /\.(mp4|webm|mov|m4v|ogv|ogg|3gp)$/i.test(safeName) ? safeName : `${safeName}.mp4`,
    };
  }

  const fallback = {
    blob: file,
    mimeType: file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg',
    fileName: safeName,
  };

  // Preserve animated GIFs untouched
  const mimeLower = (file.type || '').toLowerCase();
  if (mimeLower === 'image/gif' || /\.gif$/i.test(safeName)) {
    return fallback;
  }

  try {
    const source = await decodeToCanvasSource(file);
    try {
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(source.width || 1, source.height || 1));
      const targetW = Math.max(1, Math.round((source.width || 1) * scale));
      const targetH = Math.max(1, Math.round((source.height || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return fallback;
      source.draw(ctx, targetW, targetH);

      let compressed = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8)
      );
      if (compressed && compressed.size > 450 * 1024) {
        compressed = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.68)
        );
      }
      if (compressed && compressed.size > 650 * 1024) {
        compressed = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.56)
        );
      }
      if (!compressed || compressed.size === 0) return fallback;

      if (compressed.size >= file.size && file.size <= 350 * 1024 && mimeLower.startsWith('image/')) {
        return fallback;
      }

      const baseName = safeName.replace(/\.[^.]+$/, '') || `photo_${Date.now()}`;
      return {
        blob: compressed,
        mimeType: 'image/jpeg',
        fileName: `${baseName}.jpg`,
      };
    } finally {
      source.cleanup();
    }
  } catch {
    return fallback;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('ফাইল পড়তে সমস্যা হয়েছে।'));
    reader.readAsDataURL(blob);
  });
}

async function parseUploadResponse(resp: Response): Promise<{
  url?: string;
  fileName?: string;
  storagePath?: string;
  mimeType?: string;
  sizeBytes?: number;
  error?: string;
}> {
  const rawText = await resp.text();
  try {
    return JSON.parse(rawText);
  } catch {
    throw new Error(`আপলোড সার্ভার ত্রুটি (${resp.status})। অনুগ্রহ করে আবার চেষ্টা করুন।`);
  }
}

function buildSafeStorageFileName(fileName: string, mimeType: string): string {
  const clean = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const extMatch = clean.match(/\.([a-zA-Z0-9]{2,5})$/);
  const rawExt = extMatch ? extMatch[1].toLowerCase() : '';
  const allowedExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'mp4', 'm4v', 'webm', 'mov', 'ogv', '3gp'];
  const ext = allowedExt.includes(rawExt)
    ? rawExt
    : mimeType.startsWith('video/')
    ? 'mp4'
    : 'jpg';
  return `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

const FIRESTORE_RAW_CHUNK_BYTES = 500 * 1024; // ~683KB base64, safely under 1MB Firestore doc limit
const MAX_FIRESTORE_BLOB_BYTES = 38 * 1024 * 1024;

async function persistBlobToFirestore(
  canonicalFileName: string,
  blob: Blob,
  mimeType: string,
  uid: string
): Promise<string> {
  const blobId = canonicalFileName.replace(/\./g, '_');
  const totalBytes = blob.size;
  const chunkCount = Math.ceil(totalBytes / FIRESTORE_RAW_CHUNK_BYTES);
  const metaRef = doc(db, 'media_blobs', blobId);

  await setDoc(metaRef, {
    blobId,
    fileName: canonicalFileName.slice(0, 200),
    mimeType: mimeType.slice(0, 100),
    sizeBytes: totalBytes,
    chunkCount,
    status: 'uploading',
    uploadedBy: uid,
    createdAt: serverTimestamp(),
  });

  const buffer = new Uint8Array(await blob.arrayBuffer());
  const BATCH_CHUNK_LIMIT = 5;
  for (let i = 0; i < chunkCount; i += BATCH_CHUNK_LIMIT) {
    const batch = writeBatch(db);
    const end = Math.min(chunkCount, i + BATCH_CHUNK_LIMIT);
    for (let idx = i; idx < end; idx++) {
      const slice = buffer.subarray(
        idx * FIRESTORE_RAW_CHUNK_BYTES,
        Math.min(totalBytes, (idx + 1) * FIRESTORE_RAW_CHUNK_BYTES)
      );
      const chunkRef = doc(db, 'media_blobs', blobId, 'chunks', String(idx));
      batch.set(chunkRef, {
        index: idx,
        dataBase64: uint8ToBase64(slice),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  await updateDoc(metaRef, {
    status: 'ready',
  });

  return `firestore:media_blobs/${blobId}`;
}

export async function uploadMediaFile(file: File): Promise<{
  url: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
}> {
  const prepared = await optimizeImageBlob(file);
  if (prepared.blob.size > MAX_FIRESTORE_BLOB_BYTES) {
    throw new Error('ফাইলের সাইজ ৩৮ এমবি-র কম হতে হবে।');
  }

  const canonicalFileName = buildSafeStorageFileName(prepared.fileName, prepared.mimeType);
  let resolvedUrl = `/uploads/${canonicalFileName}`;
  let resolvedStoragePath = `uploads/${canonicalFileName}`;
  let resolvedMime = prepared.mimeType;
  let resolvedSize = prepared.blob.size;
  let serverSaved = false;
  let firestoreSavedPath: string | null = null;
  let lastError: Error | null = null;

  // 1. Immediate disk upload to Express server for instant local & range-streaming playback
  try {
    const resp = await fetch('/api/media/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(prepared.fileName),
        'X-Mime-Type': prepared.mimeType,
        'X-Media-Id': canonicalFileName,
      },
      body: prepared.blob,
    });
    const parsed = await parseUploadResponse(resp);
    if (resp.ok && parsed.url) {
      resolvedUrl = parsed.url;
      resolvedStoragePath = parsed.storagePath || resolvedStoragePath;
      resolvedMime = parsed.mimeType || resolvedMime;
      resolvedSize = parsed.sizeBytes || resolvedSize;
      serverSaved = true;
    } else {
      lastError = new Error(parsed.error || `আপলোড ত্রুটি (${resp.status})`);
    }
  } catch (err) {
    lastError = err instanceof Error ? err : new Error('আপলোড সংযোগ ব্যর্থ হয়েছে।');
  }

  // Fallback JSON base64 upload if octet-stream was blocked and file is moderate
  if (!serverSaved && prepared.blob.size <= 18 * 1024 * 1024) {
    try {
      const dataBase64 = await blobToBase64(prepared.blob);
      const resp = await fetch('/api/media/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          mediaId: canonicalFileName,
          dataBase64,
        }),
      });
      const parsed = await parseUploadResponse(resp);
      if (resp.ok && parsed.url) {
        resolvedUrl = parsed.url;
        resolvedStoragePath = parsed.storagePath || resolvedStoragePath;
        resolvedMime = parsed.mimeType || resolvedMime;
        resolvedSize = parsed.sizeBytes || resolvedSize;
        serverSaved = true;
      } else {
        lastError = new Error(parsed.error || `আপলোড ত্রুটি (${resp.status})`);
      }
    } catch (err) {
      lastError = err instanceof Error ? err : lastError;
    }
  }

  // 2. Prefer Firebase Storage (5GB cloud bucket, keeps Firestore 100% free for 20+ years of news text)
  const currentUser = auth.currentUser;
  const finalFileName = resolvedUrl.split('/').pop() || canonicalFileName;
  const MAX_STORAGE_BYTES = 14.5 * 1024 * 1024;
  let cloudStorageUrl: string | null = null;
  let cloudStoragePath: string | null = null;

  if (currentUser && currentUser.emailVerified && prepared.blob.size <= MAX_STORAGE_BYTES) {
    try {
      const storageObjectPath = `media/${currentUser.uid}/${finalFileName}`;
      const storageRef = ref(storage, storageObjectPath);
      await uploadBytes(storageRef, prepared.blob, { contentType: resolvedMime });
      cloudStorageUrl = await getDownloadURL(storageRef);
      cloudStoragePath = storageObjectPath;
    } catch (err) {
      if (!serverSaved) {
        lastError = err instanceof Error ? err : lastError;
      }
    }
  }

  // 3. Only write binary chunks into Firestore media_blobs when neither Cloud Storage nor Express server stored the asset
  if (!cloudStorageUrl && !serverSaved && currentUser && currentUser.emailVerified) {
    try {
      firestoreSavedPath = await persistBlobToFirestore(
        finalFileName,
        prepared.blob,
        resolvedMime,
        currentUser.uid
      );
    } catch (err) {
      lastError = err instanceof Error ? err : lastError;
    }
  }

  if (cloudStorageUrl || firestoreSavedPath || serverSaved) {
    return {
      url: cloudStorageUrl || resolvedUrl,
      storagePath: cloudStoragePath || firestoreSavedPath || resolvedStoragePath,
      mimeType: resolvedMime,
      sizeBytes: resolvedSize,
    };
  }

  throw lastError || new Error('মিডিয়া আপলোড করতে ব্যর্থ হয়েছে।');
}
