import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { Check, Copy, Search, Trash2, Upload } from 'lucide-react';
import { SafeImage } from '../../components/SafeImage';
import { usePortal } from '../../context/PortalContext';
import { db, handleFirestoreError, OperationType, storage } from '../../lib/firebase';
import { hydrateMediaBlobToObjectUrl } from '../../lib/mediaBlobResolver';
import { isSupportedImageFile, isSupportedMediaFile, uploadMediaFile } from '../../lib/mediaUpload';
import type { MediaItem } from '../../types/news';

interface MediaLibraryPanelProps {
  mediaItems: MediaItem[];
  onRefresh: () => Promise<void>;
}

export function MediaLibraryPanel({ mediaItems, onRefresh }: MediaLibraryPanelProps) {
  const { user, isAdmin } = usePortal();
  const [searchTerm, setSearchTerm] = useState('');
  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');
  const [copyrightCredit, setCopyrightCredit] = useState('');
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return mediaItems;
    return mediaItems.filter((m) =>
      `${m.fileName} ${m.altText || ''} ${m.caption || ''}`.toLowerCase().includes(q)
    );
  }, [mediaItems, searchTerm]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setErrorMsg(null);

    const isImage = isSupportedImageFile(file);
    if (!isSupportedMediaFile(file)) {
      setErrorMsg('Unsupported file format. Upload JPEG, PNG, WebP, MP4, WebM, or MOV.');
      e.target.value = '';
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setErrorMsg('File exceeds 50MB maximum upload limit.');
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const uploaded = await uploadMediaFile(file);

      const id = `med_${Date.now().toString(36)}`;
      await setDoc(doc(db, 'media', id), {
        url: uploaded.url,
        storagePath: uploaded.storagePath,
        type: isImage ? 'image' : 'video',
        fileName: (file.name || 'media-upload.jpg').slice(0, 200),
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        altText: (altText || file.name || 'Uploaded media').slice(0, 280),
        caption: caption.slice(0, 380),
        copyrightCredit: copyrightCredit.slice(0, 180),
        uploadedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      setAltText('');
      setCaption('');
      setCopyrightCredit('');
      await onRefresh();
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, 'media');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
      }
    } finally {
      e.target.value = '';
      setUploading(false);
    }
  };

  const handleDelete = async (item: MediaItem) => {
    if (!user) return;
    if (!isAdmin && item.uploadedBy !== user.uid) return;
    try {
      if (item.storagePath?.startsWith('firestore:media_blobs/')) {
        const blobId = item.storagePath.replace('firestore:media_blobs/', '').trim();
        if (blobId) {
          const metaRef = doc(db, 'media_blobs', blobId);
          const metaSnap = await getDoc(metaRef).catch(() => null);
          const chunkCount = Number(metaSnap?.data()?.chunkCount || 0);
          for (let i = 0; i < Math.min(chunkCount, 80); i++) {
            await deleteDoc(doc(db, 'media_blobs', blobId, 'chunks', String(i))).catch(() => {});
          }
          await deleteDoc(metaRef).catch(() => {});
        }
      } else if (item.storagePath) {
        await deleteObject(ref(storage, item.storagePath)).catch(() => {});
      }
      await deleteDoc(doc(db, 'media', item.id));
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `media/${item.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-bold text-[#0B1B36]">Upload to Cloud Storage Media Library</h2>
        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded">
            {errorMsg}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={altText}
            onChange={(e) => setAltText(e.target.value)}
            placeholder="Alt text (SEO accessibility)"
            className="px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption"
            className="px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={copyrightCredit}
            onChange={(e) => setCopyrightCredit(e.target.value)}
            placeholder="Photographer / Copyright credit"
            className="px-3 py-2 text-xs border border-slate-300 rounded"
          />
        </div>
        <label className="relative inline-flex cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800">
          <Upload className="w-4 h-4" />
          <span>{uploading ? 'Uploading to Cloud Storage...' : 'Choose Image or Video (Max 50MB)'}</span>
          <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime,video/*" onChange={handleUpload} className="sr-only" />
        </label>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0B1B36]">
            Stored Media Assets ({filtered.length})
          </h3>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search filename or caption..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            No media files uploaded yet. Upload images or videos above.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filtered.map((item) => (
              <div key={item.id} className="border border-slate-200 rounded overflow-hidden flex flex-col">
                <div className="aspect-[16/10] bg-slate-100 overflow-hidden">
                  {item.type === 'video' ? (
                    <video
                      src={item.url}
                      controls
                      playsInline
                      preload="metadata"
                      onError={(e) => {
                        const videoEl = e.currentTarget;
                        if (videoEl.dataset.hydrated === '1') return;
                        videoEl.dataset.hydrated = '1';
                        void hydrateMediaBlobToObjectUrl(item.url).then((blobUrl) => {
                          if (blobUrl) videoEl.src = blobUrl;
                        });
                      }}
                      className="w-full h-full object-cover bg-black"
                    />
                  ) : (
                    <SafeImage
                      src={item.url}
                      alt={item.altText || item.fileName}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="p-2.5 flex-1 flex flex-col justify-between space-y-2 text-xs">
                  <div>
                    <div className="font-semibold text-[#0B1B36] truncate">{item.fileName}</div>
                    {item.copyrightCredit && (
                      <div className="text-[11px] text-slate-400 truncate">© {item.copyrightCredit}</div>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(item.url);
                        setCopiedId(item.id);
                        setTimeout(() => setCopiedId(null), 1800);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700"
                    >
                      {copiedId === item.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedId === item.id ? 'Copied' : 'Copy URL'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="text-red-600 hover:text-red-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
