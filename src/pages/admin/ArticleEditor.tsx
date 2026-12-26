import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import { Archive, Eye, Image as ImageIcon, Save, Trash2, Upload, Video as VideoIcon, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import {
  backupDeletedArticle,
  cacheArticlesToArchive,
  hydrateArchivedArticle,
  isQuotaOrStorageError,
  queuePendingArticleWrite,
} from '../../lib/evergreenArchive';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  extractVideoPosterFile,
  isSupportedImageFile,
  isSupportedVideoFile,
  uploadMediaFile,
} from '../../lib/mediaUpload';
import { clampText, sanitizeHtml, toSlug } from '../../lib/sanitize';
import { computePublishedYear, extractSearchTokens } from '../../lib/searchIndex';
import {
  EDITORIAL_SLIDER_TAG,
  hasEditorialSliderDesignation,
  SLIDER_DESK_ATTRIBUTION,
} from '../../lib/slider';
import { classifyVideoSource } from '../../lib/videoUtils';
import type {
  Article,
  ArticleFormatType,
  ArticleLanguage,
  ArticleStatus,
  Author,
  Category,
  HomepagePlacement,
  MediaItem,
  TagItem,
  WorkflowStage,
} from '../../types/news';

interface ArticleEditorProps {
  existingArticle: Article | null;
  categories: Category[];
  authors: Author[];
  tags: TagItem[];
  mediaItems: MediaItem[];
  onSaved: () => Promise<void>;
  onCancel: () => void;
}

export function ArticleEditor({
  existingArticle,
  categories,
  authors,
  tags,
  mediaItems,
  onSaved,
  onCancel,
}: ArticleEditorProps) {
  const { user, portalUser, isAdmin } = usePortal();

  const [headlineBn, setHeadlineBn] = useState(existingArticle?.headlineBn || '');
  const [headlineEn, setHeadlineEn] = useState(existingArticle?.headlineEn || '');
  const [subheadlineBn, setSubheadlineBn] = useState(existingArticle?.subheadlineBn || '');
  const [subheadlineEn, setSubheadlineEn] = useState(existingArticle?.subheadlineEn || '');
  const [summaryBn, setSummaryBn] = useState(existingArticle?.summaryBn || '');
  const [summaryEn, setSummaryEn] = useState(existingArticle?.summaryEn || '');
  const [contentBn, setContentBn] = useState(existingArticle?.contentBn || '');
  const [contentEn, setContentEn] = useState(existingArticle?.contentEn || '');
  const [featuredImage, setFeaturedImage] = useState(existingArticle?.featuredImage || '');
  const [imageCaption, setImageCaption] = useState(existingArticle?.imageCaption || '');
  const [imageCredit, setImageCredit] = useState(existingArticle?.imageCredit || '');
  const [categorySlug, setCategorySlug] = useState(
    existingArticle?.categorySlug || categories[0]?.slug || 'bangladesh'
  );
  const [subcategorySlug, setSubcategorySlug] = useState(existingArticle?.subcategorySlug || '');
  const [selectedTags, setSelectedTags] = useState<string[]>(existingArticle?.tags || []);
  const [authorId, setAuthorId] = useState(
    existingArticle?.authorId || authors[0]?.id || 'staff-author'
  );
  const [sourceAttribution, setSourceAttribution] = useState(
    existingArticle ? (existingArticle.sourceAttribution ?? '') : ''
  );
  const [language, setLanguage] = useState<ArticleLanguage>(existingArticle?.language || 'both');
  const [seoTitle, setSeoTitle] = useState(existingArticle?.seoTitle || '');
  const [seoDescription, setSeoDescription] = useState(existingArticle?.seoDescription || '');
  const [seoKeywords, setSeoKeywords] = useState(existingArticle?.seoKeywords || '');
  const [slug, setSlug] = useState(existingArticle?.slug || '');
  const [isFeatured, setIsFeatured] = useState(Boolean(existingArticle?.isFeatured));
  const [isBreaking, setIsBreaking] = useState(Boolean(existingArticle?.isBreaking));
  const [commentsEnabled, setCommentsEnabled] = useState(existingArticle?.commentsEnabled !== false);
  const [homepagePlacement, setHomepagePlacement] = useState<HomepagePlacement>(
    existingArticle?.homepagePlacement || 'standard'
  );
  const [showInTopSlider, setShowInTopSlider] = useState<boolean>(
    Boolean(existingArticle && hasEditorialSliderDesignation(existingArticle))
  );
  const [status, setStatus] = useState<ArticleStatus>(existingArticle?.status || 'draft');
  const [workflowStage, setWorkflowStage] = useState<WorkflowStage>(
    existingArticle?.workflowStage || 'reporter'
  );
  const [formatType, setFormatType] = useState<ArticleFormatType>(
    existingArticle?.formatType || 'article'
  );
  const [videoUrl, setVideoUrl] = useState(existingArticle?.videoUrl || '');
  const [galleryUrlsText, setGalleryUrlsText] = useState(
    (existingArticle?.galleryImages || []).join('\n')
  );
  const [correctionNotice, setCorrectionNotice] = useState(existingArticle?.correctionNotice || '');
  const [scheduledDate, setScheduledDate] = useState('');

  const [activeEditorLang, setActiveEditorLang] = useState<'bn' | 'en'>('bn');
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mediaPickerTarget, setMediaPickerTarget] = useState<'image' | 'video' | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [autoSaveText, setAutoSaveText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);

  const draftCacheKey = `cdp_cms_autosave_${existingArticle?.id || 'new'}`;

  // Auto-save local draft every 4s when fields change
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          draftCacheKey,
          JSON.stringify({ headlineBn, headlineEn, summaryBn, summaryEn, contentBn, contentEn })
        );
        setAutoSaveText(`Draft auto-saved locally at ${new Date().toLocaleTimeString()}`);
      } catch {
        // ignore storage quota errors
      }
    }, 3000);
    return () => clearTimeout(timer);
  }, [headlineBn, headlineEn, summaryBn, summaryEn, contentBn, contentEn, draftCacheKey]);

  const insertFormatTag = (tagHtml: string) => {
    if (activeEditorLang === 'bn') {
      setContentBn((prev) => `${prev}\n${tagHtml}`);
    } else {
      setContentEn((prev) => `${prev}\n${tagHtml}`);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!isSupportedImageFile(file)) {
      setErrorMsg('Please select a valid image file (JPEG, PNG, WebP).');
      e.target.value = '';
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setErrorMsg('Image exceeds 50MB upload limit.');
      e.target.value = '';
      return;
    }
    setUploading(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setFeaturedImage(uploaded.url);

      try {
        const mediaId = `med_${Date.now()}`;
        await setDoc(doc(db, 'media', mediaId), {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          type: 'image',
          fileName: (file.name || 'news-photo.jpg').slice(0, 200),
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          altText: (headlineEn || headlineBn || file.name || 'News photo').slice(0, 280),
          caption: imageCaption.slice(0, 380),
          copyrightCredit: imageCredit.slice(0, 180),
          uploadedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal media catalog error
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      e.target.value = '';
      setUploading(false);
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!isSupportedVideoFile(file)) {
      setErrorMsg('Please select a valid video file (MP4, WebM, MOV).');
      e.target.value = '';
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setErrorMsg('Video exceeds 50MB upload limit.');
      e.target.value = '';
      return;
    }
    setUploadingVideo(true);
    setErrorMsg(null);
    try {
      const posterFilePromise = !featuredImage.trim()
        ? extractVideoPosterFile(file).catch(() => null)
        : Promise.resolve(null);
      const uploaded = await uploadMediaFile(file);
      setVideoUrl(uploaded.url);
      if (formatType === 'article') {
        setFormatType('video');
      }

      const posterFile = await posterFilePromise;
      if (posterFile) {
        try {
          const posterUploaded = await uploadMediaFile(posterFile);
          setFeaturedImage((prev) => (prev.trim() ? prev : posterUploaded.url));
        } catch {
          // non-fatal poster generation error
        }
      }

      try {
        const mediaId = `med_${Date.now()}`;
        await setDoc(doc(db, 'media', mediaId), {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          type: 'video',
          fileName: (file.name || 'news-video.mp4').slice(0, 200),
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          altText: (headlineEn || headlineBn || file.name || 'News video').slice(0, 280),
          caption: imageCaption.slice(0, 380),
          copyrightCredit: imageCredit.slice(0, 180),
          uploadedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal media catalog error
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      e.target.value = '';
      setUploadingVideo(false);
    }
  };

  const handleSave = async (targetStatus?: ArticleStatus) => {
    if (!user) return;
    setErrorMsg(null);

    const finalStatus = targetStatus || status;
    // Enforce RBAC for non-admins
    if (!isAdmin && (finalStatus === 'published' || finalStatus === 'scheduled' || finalStatus === 'archived')) {
      setErrorMsg('Reporters and Authors may save Draft or submit Pending Review. An Editor or Admin must publish.');
      return;
    }

    if (!headlineBn.trim() && !headlineEn.trim()) {
      setErrorMsg('Provide at least a Bengali or English headline.');
      return;
    }

    const computedSlug = toSlug(slug || headlineEn || headlineBn || `news-${Date.now()}`);

    // Prevent accidental duplicate publishing by checking existing slug (skip gracefully if quota/offline)
    try {
      const dupSnap = await getDocs(
        query(collection(db, 'articles'), where('slug', '==', computedSlug), limit(3))
      );
      const conflicting = dupSnap.docs.find((d) => d.id !== existingArticle?.id);
      if (conflicting) {
        setErrorMsg(`Duplicate slug "${computedSlug}" already exists. Adjust the URL slug to prevent duplicate publishing.`);
        return;
      }
    } catch {
      // Proceed cleanly when offline or under read quota pressure
    }

    const selectedAuthor = authors.find((a) => a.id === authorId);
    const authorName =
      selectedAuthor?.nameEn ||
      selectedAuthor?.nameBn ||
      portalUser?.displayName ||
      user.displayName ||
      'Editorial Desk';

    const wordCount = `${contentBn} ${contentEn}`.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    const readingTime = Math.max(1, Math.min(120, Math.ceil(wordCount / 180)));

    const articleId = existingArticle?.id || `art_${Date.now().toString(36)}`;
    const galleryImages = galleryUrlsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 24);

    const existingCreatedAt =
      existingArticle?.createdAt &&
      typeof (existingArticle.createdAt as { toMillis?: unknown }).toMillis === 'function'
        ? existingArticle.createdAt
        : serverTimestamp();
    const existingPublishedAt =
      existingArticle?.publishedAt &&
      typeof (existingArticle.publishedAt as { toMillis?: unknown }).toMillis === 'function'
        ? existingArticle.publishedAt
        : serverTimestamp();

    const cleanedTags = selectedTags
      .filter((tagSlug) => tagSlug !== EDITORIAL_SLIDER_TAG)
      .slice(0, showInTopSlider ? 11 : 12);
    const finalTags = showInTopSlider ? [...cleanedTags, EDITORIAL_SLIDER_TAG] : cleanedTags;
    const finalSourceAttribution =
      !showInTopSlider && sourceAttribution === SLIDER_DESK_ATTRIBUTION ? '' : sourceAttribution;

    const computedYear = computePublishedYear({
      publishedYear: existingArticle?.publishedYear,
      publishedAt: existingArticle?.publishedAt,
      createdAt: existingArticle?.createdAt,
    });

    const baseDocForTokens: Partial<Article> = {
      slug: computedSlug,
      headlineBn: clampText(headlineBn, 300),
      headlineEn: clampText(headlineEn, 300),
      subheadlineBn: clampText(subheadlineBn, 400),
      subheadlineEn: clampText(subheadlineEn, 400),
      summaryBn: clampText(summaryBn, 1000),
      summaryEn: clampText(summaryEn, 1000),
      contentBn: contentBn.slice(0, 120000),
      contentEn: contentEn.slice(0, 120000),
      categorySlug,
      subcategorySlug: clampText(subcategorySlug, 80),
      tags: finalTags,
      authorName: clampText(authorName, 120),
      seoKeywords: clampText(seoKeywords, 400),
      publishedYear: computedYear,
    };
    const searchTokens = extractSearchTokens(baseDocForTokens);

    const payload: Record<string, unknown> = {
      slug: computedSlug,
      headlineBn: clampText(headlineBn, 300),
      headlineEn: clampText(headlineEn, 300),
      subheadlineBn: clampText(subheadlineBn, 400),
      subheadlineEn: clampText(subheadlineEn, 400),
      summaryBn: clampText(summaryBn, 1000),
      summaryEn: clampText(summaryEn, 1000),
      contentBn: contentBn.slice(0, 120000),
      contentEn: contentEn.slice(0, 120000),
      featuredImage: clampText(featuredImage, 1000),
      imageCaption: clampText(imageCaption, 400),
      imageCredit: clampText(imageCredit, 200),
      categorySlug,
      subcategorySlug: clampText(subcategorySlug, 80),
      tags: finalTags,
      authorId: selectedAuthor?.id || 'staff-author',
      authorName: clampText(authorName, 120),
      authorAvatar: clampText(selectedAuthor?.avatarUrl || '', 500),
      sourceAttribution: clampText(finalSourceAttribution, 200),
      language,
      seoTitle: clampText(seoTitle || headlineEn || headlineBn, 180),
      seoDescription: clampText(seoDescription || summaryEn || summaryBn, 400),
      seoKeywords: clampText(seoKeywords, 400),
      isFeatured,
      isBreaking,
      commentsEnabled,
      homepagePlacement,
      status: finalStatus,
      workflowStage: finalStatus === 'published' ? 'published' : workflowStage,
      readingTime,
      viewsCount: existingArticle?.viewsCount ?? 0,
      correctionNotice: clampText(correctionNotice, 600),
      formatType,
      videoUrl: clampText(videoUrl, 1000),
      galleryImages,
      publishedYear: computedYear,
      searchTokens,
      createdBy: existingArticle?.createdBy || user.uid,
      createdAt: existingCreatedAt,
      updatedAt: serverTimestamp(),
    };

    if (finalStatus === 'published') {
      payload.publishedAt = existingPublishedAt;
    }
    if (finalStatus === 'scheduled' && scheduledDate) {
      payload.scheduledAt = Timestamp.fromDate(new Date(scheduledDate));
    }

    const nowMs = Date.now();
    const localSnapshot = hydrateArchivedArticle({
      ...payload,
      id: articleId,
      publishedAtMs:
        finalStatus === 'published'
          ? (existingArticle?.publishedAt && 'toMillis' in existingArticle.publishedAt
              ? existingArticle.publishedAt.toMillis()
              : nowMs)
          : 0,
      createdAtMs:
        existingArticle?.createdAt && 'toMillis' in existingArticle.createdAt
          ? existingArticle.createdAt.toMillis()
          : nowMs,
      updatedAtMs: nowMs,
    });

    setSaving(true);
    setVaultNotice(null);
    try {
      await setDoc(doc(db, 'articles', articleId), payload);
      void cacheArticlesToArchive([localSnapshot], {
        syncServerMirror: finalStatus === 'published',
      });
    } catch (error) {
      if (isQuotaOrStorageError(error)) {
        const reason = error instanceof Error ? error.message : 'Firestore write limit reached';
        await queuePendingArticleWrite(articleId, payload, reason);
        await cacheArticlesToArchive([localSnapshot]);
        localStorage.removeItem(draftCacheKey);
        setVaultNotice(
          'ডাটাবেইজ কোটা বা নেটওয়ার্ক সাময়িকভাবে পূর্ণ হওয়ায় সংবাদটি নিরাপদ ব্যাকআপ কিউতে (Evergreen Vault) সংরক্ষণ করা হয়েছে। কোনো সংবাদ হারায়নি — জায়গা/সংযোগ স্বাভাবিক হলেই এটি স্বয়ংক্রিয়ভাবে ডাটাবেইজে যুক্ত হবে।'
        );
        setSaving(false);
        return;
      }
      try {
        handleFirestoreError(error, OperationType.WRITE, `articles/${articleId}`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
      } finally {
        setSaving(false);
      }
      return;
    }

    try {
      await setDoc(doc(db, 'activity_logs', `log_${Date.now()}`), {
        actorUid: user.uid,
        actorEmail: user.email || '',
        actorRole: portalUser?.role || 'staff',
        action: existingArticle ? 'UPDATE_ARTICLE' : 'CREATE_ARTICLE',
        targetType: 'article',
        targetId: articleId,
        details: `${finalStatus.toUpperCase()}: ${computedSlug}`.slice(0, 500),
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-fatal audit log error (intentionally skipped if quota tight)
    }

    try {
      localStorage.removeItem(draftCacheKey);
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!existingArticle || !isAdmin) return;
    setSaving(true);
    try {
      // Always capture a recovery backup copy in IndexedDB before permanent removal
      await backupDeletedArticle(existingArticle);
      await deleteDoc(doc(db, 'articles', existingArticle.id));
      setConfirmDeleteOpen(false);
      await onSaved();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `articles/${existingArticle.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#0B1B36]">
            {existingArticle ? 'Edit News Report' : 'Compose News Report'}
          </h2>
          {autoSaveText && <p className="text-[11px] text-slate-400">{autoSaveText}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-2 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="px-3 py-2 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('draft')}
            className="px-3 py-2 text-xs font-semibold border border-[#0B1B36] text-[#0B1B36] rounded hover:bg-slate-50"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('pending_review')}
            className="px-3 py-2 text-xs font-semibold bg-amber-600 text-white rounded hover:bg-amber-700"
          >
            Submit Review
          </button>
          {isAdmin && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('published')}
              className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Publishing...' : 'Publish Now'}</span>
            </button>
          )}
          {existingArticle && isAdmin && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmDeleteOpen(true)}
              className="p-2 text-red-600 border border-red-200 rounded hover:bg-red-50"
              title="Archive or Delete article"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {confirmDeleteOpen && existingArticle && isAdmin && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-950 space-y-1">
            <div className="font-bold">সংবাদ সুরক্ষা সতর্কতা (Zero-Loss Protection)</div>
            <p>
              নিউজ কখনো না হারাতে স্থায়ীভাবে মুছে ফেলার বদলে <strong>Archive</strong> করে রাখতে পারেন। স্থায়ীভাবে মুছলেও এর একটি ব্যাকআপ কপি Recovery Vault-এ রাখা হবে।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setConfirmDeleteOpen(false);
                void handleSave('archived');
              }}
              className="px-3 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 inline-flex items-center gap-1"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archive Safely</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleConfirmDelete()}
              className="px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded hover:bg-red-700"
            >
              Delete (With Backup)
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(false)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 bg-white rounded"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {vaultNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-medium rounded">
          {vaultNotice}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-medium rounded">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Editorial Content */}
        <div className="lg:col-span-8 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Bilingual Editorial Content
              </span>
              <div className="flex gap-1 bg-slate-100 p-1 rounded">
                <button
                  type="button"
                  onClick={() => setActiveEditorLang('bn')}
                  className={`px-3 py-1 text-xs font-semibold rounded ${
                    activeEditorLang === 'bn' ? 'bg-white text-[#0B1B36] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  বাংলা সংস্করণ
                </button>
                <button
                  type="button"
                  onClick={() => setActiveEditorLang('en')}
                  className={`px-3 py-1 text-xs font-semibold rounded ${
                    activeEditorLang === 'en' ? 'bg-white text-[#0B1B36] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  English Edition
                </button>
              </div>
            </div>

            {activeEditorLang === 'bn' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    শিরোনাম (Headline BN)
                  </label>
                  <input
                    type="text"
                    value={headlineBn}
                    onChange={(e) => setHeadlineBn(e.target.value)}
                    placeholder="বাংলা শিরোনাম লিখুন..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    উপ-শিরোনাম (Subheadline BN)
                  </label>
                  <input
                    type="text"
                    value={subheadlineBn}
                    onChange={(e) => setSubheadlineBn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    সংক্ষিপ্ত বিবরণ (Summary BN)
                  </label>
                  <textarea
                    rows={2}
                    value={summaryBn}
                    onChange={(e) => setSummaryBn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Headline (English)
                  </label>
                  <input
                    type="text"
                    value={headlineEn}
                    onChange={(e) => {
                      setHeadlineEn(e.target.value);
                      if (!existingArticle && !slug) setSlug(toSlug(e.target.value));
                    }}
                    placeholder="Enter English headline..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subheadline (English)
                  </label>
                  <input
                    type="text"
                    value={subheadlineEn}
                    onChange={(e) => setSubheadlineEn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Short Summary (English)
                  </label>
                  <textarea
                    rows={2}
                    value={summaryEn}
                    onChange={(e) => setSummaryEn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>
            )}

            {/* Rich Text Toolbar */}
            <div className="pt-2">
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 border-b-0 rounded-t px-3 py-2">
                <button type="button" onClick={() => insertFormatTag('<p>Paragraph text...</p>')} className="px-2 py-1 text-xs bg-white border border-slate-200 rounded hover:bg-slate-100">P</button>
                <button type="button" onClick={() => insertFormatTag('<h2>Section Heading</h2>')} className="px-2 py-1 text-xs font-bold bg-white border border-slate-200 rounded hover:bg-slate-100">H2</button>
                <button type="button" onClick={() => insertFormatTag('<h3>Subheading</h3>')} className="px-2 py-1 text-xs font-semibold bg-white border border-slate-200 rounded hover:bg-slate-100">H3</button>
                <button type="button" onClick={() => insertFormatTag('<blockquote>“Quote text...”</blockquote>')} className="px-2 py-1 text-xs italic bg-white border border-slate-200 rounded hover:bg-slate-100">Quote</button>
                <button type="button" onClick={() => insertFormatTag('<ul>\n  <li>Bullet point</li>\n</ul>')} className="px-2 py-1 text-xs bg-white border border-slate-200 rounded hover:bg-slate-100">List</button>
                <button
                  type="button"
                  onClick={() => insertFormatTag(`<figure><img src="${featuredImage || '/src/assets/images/news_diplomacy_summit_1797798967452.jpg'}" alt="News photo" /><figcaption>Caption</figcaption></figure>`)}
                  className="px-2 py-1 text-xs bg-white border border-slate-200 rounded hover:bg-slate-100 flex items-center gap-1"
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>Inline Image</span>
                </button>
              </div>
              <textarea
                rows={12}
                value={activeEditorLang === 'bn' ? contentBn : contentEn}
                onChange={(e) =>
                  activeEditorLang === 'bn' ? setContentBn(e.target.value) : setContentEn(e.target.value)
                }
                placeholder={
                  activeEditorLang === 'bn'
                    ? 'মূল সংবাদ লিখুন (HTML অনুচ্ছেদ ও ফরম্যাটিং সমর্থিত)...'
                    : 'Write full report body (supports <p>, <h2>, <blockquote>, <img>)...'
                }
                className="w-full p-3 text-sm font-mono border border-slate-300 rounded-b focus:outline-none focus:border-[#0B1B36]"
              />
            </div>
          </div>

          {/* SEO & Attribution */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              SEO Metadata & Corrections
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Custom URL Slug</label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(toSlug(e.target.value))}
                  placeholder="auto-generated-from-headline"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Source Attribution</label>
                <input
                  type="text"
                  value={sourceAttribution}
                  onChange={(e) => setSourceAttribution(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SEO Title</label>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SEO Description</label>
              <textarea
                rows={2}
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">SEO Keywords</label>
                <input
                  type="text"
                  value={seoKeywords}
                  onChange={(e) => setSeoKeywords(e.target.value)}
                  placeholder="Bangladesh, Economy, Parliament"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Correction / Update Notice</label>
                <input
                  type="text"
                  value={correctionNotice}
                  onChange={(e) => setCorrectionNotice(e.target.value)}
                  placeholder="Optional editorial correction..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Publishing Sidebar */}
        <div className="lg:col-span-4 space-y-5">
          {/* Publishing Controls */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Publishing & Placement
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ArticleStatus)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
                >
                  <option value="draft">Draft</option>
                  <option value="pending_review">Pending Review</option>
                  {isAdmin && <option value="scheduled">Scheduled</option>}
                  {isAdmin && <option value="published">Published</option>}
                  {isAdmin && <option value="archived">Archived</option>}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Workflow Stage</label>
                <select
                  value={workflowStage}
                  onChange={(e) => setWorkflowStage(e.target.value as WorkflowStage)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
                >
                  <option value="reporter">Reporter</option>
                  <option value="desk_editor">Desk Editor</option>
                  <option value="chief_editor">Chief Editor</option>
                  {isAdmin && <option value="published">Published</option>}
                </select>
              </div>
            </div>

            {status === 'scheduled' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Schedule Date/Time</label>
                <input
                  type="datetime-local"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Language</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as ArticleLanguage)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
                >
                  <option value="both">Bengali & English</option>
                  <option value="bn">Bengali Only</option>
                  <option value="en">English Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Format</label>
                <select
                  value={formatType}
                  onChange={(e) => setFormatType(e.target.value as ArticleFormatType)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
                >
                  <option value="article">Standard Article</option>
                  <option value="opinion">Opinion / Editorial</option>
                  <option value="video">Video Report</option>
                  <option value="gallery">Photo Gallery</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Homepage Placement</label>
              <select
                value={homepagePlacement}
                onChange={(e) => setHomepagePlacement(e.target.value as HomepagePlacement)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
              >
                <option value="standard">Standard Section</option>
                <option value="hero">Lead Hero Story</option>
                <option value="lead_side">Lead Side Column</option>
                <option value="section">Section Spotlight</option>
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#B91C1C]">
                <input
                  type="checkbox"
                  checked={showInTopSlider}
                  onChange={(e) => setShowInTopSlider(e.target.checked)}
                />
                <span>৪:৩ টপ স্লাইডারে পাবলিশ করুন (Top 4:3 Slider Option)</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} />
                <span>Featured News</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={isBreaking} onChange={(e) => setIsBreaking(e.target.checked)} />
                <span>Breaking News Ticker</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={commentsEnabled} onChange={(e) => setCommentsEnabled(e.target.checked)} />
                <span>Enable Reader Comments</span>
              </label>
            </div>
          </div>

          {/* Taxonomy & Author */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Category, Author & Tags
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Category</label>
              <select
                value={categorySlug}
                onChange={(e) => {
                  const next = e.target.value;
                  setCategorySlug(next);
                  if (next === 'video') setFormatType('video');
                  else if (next === 'gallery') setFormatType('gallery');
                  else if (next === 'opinion') setFormatType('opinion');
                }}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.nameEn} ({c.nameBn})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Subcategory (Optional)</label>
              <input
                type="text"
                value={subcategorySlug}
                onChange={(e) => setSubcategorySlug(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Author</label>
              <select
                value={authorId}
                onChange={(e) => setAuthorId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded"
              >
                {authors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nameEn} — {a.roleTitle}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tags</label>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tg) => {
                  const active = selectedTags.includes(tg.slug);
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() =>
                        setSelectedTags((prev) =>
                          active ? prev.filter((s) => s !== tg.slug) : [...prev, tg.slug]
                        )
                      }
                      className={`px-2.5 py-1 text-[11px] rounded border ${
                        active
                          ? 'bg-[#0B1B36] text-white border-[#0B1B36]'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      #{tg.nameEn}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Featured Media Upload */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Featured Media & Credit
            </h3>
            {featuredImage && (
              <img
                src={featuredImage}
                alt="Preview"
                referrerPolicy="no-referrer"
                className="w-full aspect-[16/10] object-cover rounded border border-slate-200"
              />
            )}
            <div className="flex gap-2">
              <label className="flex-1 cursor-pointer px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-[#0B1B36] rounded text-center flex items-center justify-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Uploading...' : 'Upload Image'}</span>
                <input type="file" accept="image/*" onChange={handleImageUpload} className="sr-only" />
              </label>
              <button
                type="button"
                onClick={() => setMediaPickerTarget('image')}
                className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded hover:bg-slate-50"
              >
                Library
              </button>
            </div>
            <input
              type="text"
              value={featuredImage}
              onChange={(e) => setFeaturedImage(e.target.value)}
              placeholder="Or paste verified image URL..."
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            />
            <input
              type="text"
              value={imageCaption}
              onChange={(e) => setImageCaption(e.target.value)}
              placeholder="Image caption"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            />
            <input
              type="text"
              value={imageCredit}
              onChange={(e) => setImageCredit(e.target.value)}
              placeholder="Photographer / copyright credit"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            />

            {/* Video Upload / URL (Plays in 4:3 Top Slider & Article Page) */}
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0B1B36] flex items-center gap-1.5">
                  <VideoIcon className="w-3.5 h-3.5 text-[#B91C1C]" />
                  <span>Video Upload / Slider Video</span>
                </span>
                {videoUrl && (
                  <button
                    type="button"
                    onClick={() => setVideoUrl('')}
                    className="text-[11px] text-red-600 hover:underline"
                  >
                    Clear Video
                  </button>
                )}
              </div>

              {(() => {
                const vid = classifyVideoSource(videoUrl);
                if (vid.kind === 'native') {
                  return (
                    <video
                      src={vid.src}
                      poster={featuredImage || undefined}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full aspect-[4/3] object-cover rounded border border-slate-200 bg-black"
                    />
                  );
                }
                if (vid.kind === 'embed') {
                  return (
                    <iframe
                      src={vid.src}
                      title="Video preview"
                      allowFullScreen
                      className="w-full aspect-[4/3] rounded border border-slate-200 bg-black"
                    />
                  );
                }
                return null;
              })()}

              <div className="flex gap-2">
                <label className="flex-1 cursor-pointer px-3 py-2 text-xs font-semibold bg-[#B91C1C] hover:bg-red-800 text-white rounded text-center flex items-center justify-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingVideo ? 'Uploading Video...' : 'Upload Video (MP4/MOV)'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    onChange={handleVideoUpload}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setMediaPickerTarget('video')}
                  className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded hover:bg-slate-50"
                >
                  Videos
                </button>
              </div>
              <input
                type="text"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="Or paste MP4 / YouTube / Vimeo URL..."
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>

            {formatType === 'gallery' && (
              <textarea
                rows={3}
                value={galleryUrlsText}
                onChange={(e) => setGalleryUrlsText(e.target.value)}
                placeholder="Gallery image URLs (one per line)"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
              />
            )}
          </div>
        </div>
      </div>

      {/* Media Picker Modal */}
      {mediaPickerTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full max-h-[80vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-[#0B1B36]">
                {mediaPickerTarget === 'video' ? 'Select Video from Media Library' : 'Select Image from Media Library'}
              </h3>
              <button type="button" onClick={() => setMediaPickerTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {mediaItems.filter((m) => m.type === mediaPickerTarget).length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                {mediaPickerTarget === 'video'
                  ? 'No uploaded videos yet. Use Upload Video above.'
                  : 'No uploaded images yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {mediaItems
                  .filter((m) => m.type === mediaPickerTarget)
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (mediaPickerTarget === 'video') {
                          setVideoUrl(m.url);
                          if (formatType === 'article') setFormatType('video');
                        } else {
                          setFeaturedImage(m.url);
                          if (m.caption) setImageCaption(m.caption);
                          if (m.copyrightCredit) setImageCredit(m.copyrightCredit);
                        }
                        setMediaPickerTarget(null);
                      }}
                      className="border border-slate-200 rounded overflow-hidden hover:border-[#0B1B36] text-left"
                    >
                      {m.type === 'video' ? (
                        <video
                          src={m.url}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-24 object-cover bg-black"
                        />
                      ) : (
                        <img src={m.url} alt={m.fileName} className="w-full h-24 object-cover" />
                      )}
                      <div className="p-1.5 text-[11px] truncate">{m.fileName}</div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pre-Publish Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="text-xs font-bold uppercase text-[#B91C1C]">
                Editorial Preview ({activeEditorLang.toUpperCase()})
              </span>
              <button type="button" onClick={() => setShowPreview(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <h1 className="font-editorial text-3xl font-bold text-[#0B1B36]">
              {activeEditorLang === 'bn' ? headlineBn || headlineEn : headlineEn || headlineBn}
            </h1>
            <p className="text-sm text-slate-600">
              {activeEditorLang === 'bn' ? summaryBn || summaryEn : summaryEn || summaryBn}
            </p>
            {featuredImage && (
              <img src={featuredImage} alt="Preview" className="w-full max-h-80 object-cover rounded" />
            )}
            <div
              className="article-prose"
              dangerouslySetInnerHTML={{
                __html: sanitizeHtml(activeEditorLang === 'bn' ? contentBn || contentEn : contentEn || contentBn),
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
