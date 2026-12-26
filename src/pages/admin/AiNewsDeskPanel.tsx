import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { getAiPhotoHint, type AiDeskConfig, type AiDraftedArticle } from '../../lib/aiDesk';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatPortalDate } from '../../lib/i18n';
import { isSupportedImageFile, uploadMediaFile } from '../../lib/mediaUpload';
import { clampText, sanitizeHtml, toSlug } from '../../lib/sanitize';
import type { Article, Category, MediaItem } from '../../types/news';

interface AiNewsDeskPanelProps {
  articles: Article[];
  categories: Category[];
  mediaItems: MediaItem[];
  aiConfig: AiDeskConfig | null;
  aiRunning: boolean;
  aiBannerMsg: string | null;
  serverPendingDrafts?: AiDraftedArticle[];
  onSyncServerPending?: () => Promise<void>;
  onRunNow: (overrideCategories?: string[], overrideCount?: number) => Promise<void>;
  onUpdateConfig: (patch: Partial<AiDeskConfig>) => Promise<void>;
  onEditArticle: (article: Article) => void;
  onRefresh: () => Promise<void>;
}

const SELECTABLE_CATEGORIES = [
  { slug: 'bangladesh', label: 'বাংলাদেশ / Bangladesh' },
  { slug: 'politics', label: 'রাজনীতি / Politics' },
  { slug: 'international', label: 'বিশ্ব / World' },
  { slug: 'business', label: 'বাণিজ্য / Business' },
  { slug: 'economy', label: 'অর্থনীতি / Economy' },
  { slug: 'opinion', label: 'মতামত / Opinion' },
  { slug: 'sports', label: 'খেলা / Sports' },
  { slug: 'entertainment', label: 'বিনোদন / Entertainment' },
  { slug: 'jobs', label: 'চাকরি / Jobs' },
  { slug: 'lifestyle', label: 'জীবনযাপন / Lifestyle' },
  { slug: 'technology', label: 'প্রযুক্তি / Technology' },
  { slug: 'education', label: 'শিক্ষা / Education' },
  { slug: 'health', label: 'স্বাস্থ্য / Health' },
];

export function AiNewsDeskPanel({
  articles,
  categories,
  mediaItems,
  aiConfig,
  aiRunning,
  aiBannerMsg,
  serverPendingDrafts = [],
  onSyncServerPending,
  onRunNow,
  onUpdateConfig,
  onEditArticle,
  onRefresh,
}: AiNewsDeskPanelProps) {
  const { user, portalUser, isAdmin } = usePortal();

  const [previewLangMap, setPreviewLangMap] = useState<Record<string, 'bn' | 'en'>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [localPhotos, setLocalPhotos] = useState<Record<string, string>>({});
  const [localCaptions, setLocalCaptions] = useState<Record<string, string>>({});
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [pickerArticleId, setPickerArticleId] = useState<string | null>(null);
  const [cardError, setCardError] = useState<Record<string, string>>({});

  const pendingQueue = useMemo(
    () => articles.filter((a) => a.status === 'pending_review'),
    [articles]
  );

  const visibleServerDrafts = useMemo(() => {
    const existingHeadlines = new Set(
      pendingQueue
        .flatMap((a) => [a.headlineBn, a.headlineEn])
        .filter(Boolean)
        .map((t) => String(t).trim().toLowerCase())
    );
    return serverPendingDrafts.filter((d) => {
      const bn = d.headlineBn.trim().toLowerCase();
      const en = d.headlineEn.trim().toLowerCase();
      return !(bn && existingHeadlines.has(bn)) && !(en && existingHeadlines.has(en));
    });
  }, [pendingQueue, serverPendingDrafts]);

  const didMountSyncRef = useRef(false);
  useEffect(() => {
    if (didMountSyncRef.current) return;
    didMountSyncRef.current = true;
    if (onSyncServerPending && pendingQueue.length === 0 && visibleServerDrafts.length === 0) {
      onSyncServerPending().catch(() => {});
    }
  }, [onSyncServerPending, pendingQueue.length, visibleServerDrafts.length]);

  const getLangFor = (id: string): 'bn' | 'en' => previewLangMap[id] || 'bn';

  const getPhotoFor = (art: Article): string =>
    localPhotos[art.id] !== undefined ? localPhotos[art.id] : art.featuredImage || '';

  const getCaptionFor = (art: Article): string =>
    localCaptions[art.id] !== undefined ? localCaptions[art.id] : art.imageCaption || '';

  const handlePhotoUpload = async (art: Article, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!isSupportedImageFile(file)) {
      setCardError((prev) => ({ ...prev, [art.id]: 'অনুগ্রহ করে সঠিক ছবি (JPEG, PNG, WebP) আপলোড করুন।' }));
      e.target.value = '';
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setCardError((prev) => ({ ...prev, [art.id]: 'ছবির সাইজ ৫০ এমবি-র কম হতে হবে।' }));
      e.target.value = '';
      return;
    }
    setUploadingId(art.id);
    setCardError((prev) => ({ ...prev, [art.id]: '' }));
    try {
      const uploaded = await uploadMediaFile(file);

      setLocalPhotos((prev) => ({ ...prev, [art.id]: uploaded.url }));

      try {
        await setDoc(doc(db, 'media', `med_${Date.now()}`), {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          type: 'image',
          fileName: (file.name || 'news-photo.jpg').slice(0, 200),
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          altText: (art.headlineBn || art.headlineEn || file.name || 'News photo').slice(0, 280),
          caption: getCaptionFor(art).slice(0, 380),
          copyrightCredit: '',
          uploadedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal media catalog record failure
      }

      await updateDoc(doc(db, 'articles', art.id), {
        featuredImage: clampText(uploaded.url, 1000),
        updatedAt: serverTimestamp(),
      });

      try {
        await onRefresh();
      } catch {
        // keep optimistic localPhotos state if refresh fails
      }
    } catch (err) {
      setCardError((prev) => ({
        ...prev,
        [art.id]: err instanceof Error ? err.message : 'ছবি আপলোড করতে সমস্যা হয়েছে।',
      }));
    } finally {
      e.target.value = '';
      setUploadingId(null);
    }
  };

  const handleSavePhotoUrl = async (art: Article, url: string, caption?: string) => {
    setLocalPhotos((prev) => ({ ...prev, [art.id]: url }));
    if (caption !== undefined) {
      setLocalCaptions((prev) => ({ ...prev, [art.id]: caption }));
    }
    setCardError((prev) => ({ ...prev, [art.id]: '' }));
    try {
      await updateDoc(doc(db, 'articles', art.id), {
        featuredImage: clampText(url, 1000),
        imageCaption: clampText(caption !== undefined ? caption : getCaptionFor(art), 400),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // will also be saved upon Approve & Publish
    }
  };

  const handleApprovePublish = async (art: Article) => {
    if (!user || !isAdmin) return;
    const chosenPhoto = getPhotoFor(art).trim();
    if (!chosenPhoto) {
      setCardError((prev) => ({
        ...prev,
        [art.id]: 'প্রকাশ করার আগে অনুগ্রহ করে এই সংবাদের জন্য একটি ছবি আপলোড বা লাইব্রেরি থেকে যুক্ত করুন।',
      }));
      return;
    }

    setPublishingId(art.id);
    setCardError((prev) => ({ ...prev, [art.id]: '' }));
    const hasFirestoreTimestamp =
      art.publishedAt && typeof (art.publishedAt as { toMillis?: unknown }).toMillis === 'function';
    try {
      await updateDoc(doc(db, 'articles', art.id), {
        featuredImage: clampText(chosenPhoto, 1000),
        imageCaption: clampText(getCaptionFor(art), 400),
        sourceAttribution: '',
        status: 'published',
        workflowStage: 'published',
        publishedAt: hasFirestoreTimestamp ? art.publishedAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `articles/${art.id}`);
      } catch (err) {
        setCardError((prev) => ({
          ...prev,
          [art.id]: err instanceof Error ? err.message : 'পাবলিশ করতে ব্যর্থ হয়েছে।',
        }));
      } finally {
        setPublishingId(null);
      }
      return;
    }

    try {
      await setDoc(doc(db, 'activity_logs', `log_pub_${Date.now()}`), {
        actorUid: user.uid,
        actorEmail: user.email || '',
        actorRole: portalUser?.role || 'admin',
        action: 'APPROVE_AI_ARTICLE',
        targetType: 'article',
        targetId: art.id,
        details: `Approved & published with photo: ${art.slug}`.slice(0, 500),
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-fatal audit log error
    }

    try {
      await onRefresh();
    } catch {
      // non-fatal refresh error after successful publish
    } finally {
      setPublishingId(null);
    }
  };

  const handleApprovePublishServerDraft = async (draft: AiDraftedArticle) => {
    if (!user || !isAdmin) return;
    const chosenPhoto = (localPhotos[draft.draftKey] || '').trim();
    if (!chosenPhoto) {
      setCardError((prev) => ({
        ...prev,
        [draft.draftKey]: 'প্রকাশ করার আগে অনুগ্রহ করে এই সংবাদের জন্য একটি ছবি আপলোড বা লাইব্রেরি থেকে যুক্ত করুন।',
      }));
      return;
    }

    setPublishingId(draft.draftKey);
    setCardError((prev) => ({ ...prev, [draft.draftKey]: '' }));
    try {
      let safeSlug = toSlug(draft.slug || draft.headlineEn || `news-${Date.now()}`);
      if (safeSlug.length < 2) {
        safeSlug = `news-${Date.now().toString(36)}`;
      }
      try {
        const dupCheck = await getDocs(query(collection(db, 'articles'), where('slug', '==', safeSlug), limit(1)));
        if (!dupCheck.empty) {
          safeSlug = toSlug(`${safeSlug}-${Date.now().toString(36).slice(-4)}`);
        }
      } catch {
        safeSlug = toSlug(`${safeSlug}-${Date.now().toString(36).slice(-4)}`);
      }
      const articleId = `art_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const plainWords = `${draft.contentBn} ${draft.contentEn}`
        .replace(/<[^>]+>/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      const readingTime = Math.max(2, Math.min(120, Math.ceil(plainWords / 180)));

      await setDoc(doc(db, 'articles', articleId), {
        slug: safeSlug,
        headlineBn: clampText(draft.headlineBn, 300),
        headlineEn: clampText(draft.headlineEn, 300),
        subheadlineBn: clampText(draft.subheadlineBn, 400),
        subheadlineEn: clampText(draft.subheadlineEn, 400),
        summaryBn: clampText(draft.summaryBn, 1000),
        summaryEn: clampText(draft.summaryEn, 1000),
        contentBn: draft.contentBn.slice(0, 120000),
        contentEn: draft.contentEn.slice(0, 120000),
        featuredImage: clampText(chosenPhoto, 1000),
        imageCaption: clampText(localCaptions[draft.draftKey] || '', 400),
        imageCredit: '',
        categorySlug: toSlug(draft.categorySlug || 'bangladesh') || 'bangladesh',
        subcategorySlug: '',
        tags: (draft.tags || []).slice(0, 12),
        authorId: 'ai-news-desk',
        authorName: 'Editorial Desk',
        authorAvatar: '',
        sourceAttribution: '',
        language: 'both',
        seoTitle: clampText(draft.seoTitle || draft.headlineEn || draft.headlineBn, 180),
        seoDescription: clampText(draft.seoDescription || draft.summaryEn || draft.summaryBn, 400),
        seoKeywords: clampText(draft.seoKeywords, 400),
        isFeatured: Boolean(draft.isFeatured),
        isBreaking: Boolean(draft.isBreaking),
        commentsEnabled: true,
        homepagePlacement: draft.isFeatured ? 'section' : 'standard',
        status: 'published',
        workflowStage: 'published',
        readingTime,
        viewsCount: 0,
        correctionNotice: '',
        formatType: 'article',
        videoUrl: '',
        galleryImages: [],
        createdBy: user.uid,
        publishedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'articles');
      } catch (err) {
        setCardError((prev) => ({
          ...prev,
          [draft.draftKey]: err instanceof Error ? err.message : 'পাবলিশ করতে ব্যর্থ হয়েছে।',
        }));
      } finally {
        setPublishingId(null);
      }
      return;
    }

    try {
      await fetch('/api/ai-desk/ack-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftKeys: [draft.draftKey] }),
      });
      if (onSyncServerPending) await onSyncServerPending();
      await onRefresh();
    } catch {
      // non-fatal sync/refresh error after successful publish
    } finally {
      setPublishingId(null);
    }
  };

  const handleUploadForServerDraft = async (draft: AiDraftedArticle, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!isSupportedImageFile(file)) {
      setCardError((prev) => ({ ...prev, [draft.draftKey]: 'অনুগ্রহ করে সঠিক ছবি (JPEG, PNG, WebP) আপলোড করুন।' }));
      e.target.value = '';
      return;
    }
    setUploadingId(draft.draftKey);
    setCardError((prev) => ({ ...prev, [draft.draftKey]: '' }));
    try {
      const uploaded = await uploadMediaFile(file);
      setLocalPhotos((prev) => ({ ...prev, [draft.draftKey]: uploaded.url }));
      try {
        await setDoc(doc(db, 'media', `med_${Date.now()}`), {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          type: 'image',
          fileName: (file.name || 'news-photo.jpg').slice(0, 200),
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          altText: (draft.headlineBn || draft.headlineEn || file.name || 'News photo').slice(0, 280),
          caption: (localCaptions[draft.draftKey] || '').slice(0, 380),
          copyrightCredit: '',
          uploadedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal media catalog record failure
      }
    } catch (err) {
      setCardError((prev) => ({
        ...prev,
        [draft.draftKey]: err instanceof Error ? err.message : 'ছবি আপলোড করতে সমস্যা হয়েছে।',
      }));
    } finally {
      e.target.value = '';
      setUploadingId(null);
    }
  };

  const handleDiscard = async (art: Article) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'articles', art.id));
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `articles/${art.id}`);
    }
  };

  const handleDiscardServerDraft = async (draft: AiDraftedArticle) => {
    if (!isAdmin) return;
    try {
      await fetch('/api/ai-desk/ack-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftKeys: [draft.draftKey] }),
      });
      if (onSyncServerPending) await onSyncServerPending();
    } catch {
      // ignore network error
    }
  };

  const toggleFocusCategory = async (slug: string) => {
    if (!aiConfig) return;
    const current = aiConfig.focusCategories || [];
    const exists = current.includes(slug);
    const next = exists ? current.filter((c) => c !== slug) : [...current, slug];
    if (next.length === 0) return;
    await onUpdateConfig({ focusCategories: next });
  };

  const nextRunText = useMemo(() => {
    if (!aiConfig?.enabled) return 'স্বয়ংক্রিয় শিডিউল বন্ধ আছে';
    if (!aiConfig.nextRunAt) return 'অ্যাডমিন প্যানেল খোলা থাকলে প্রতি ২৪ ঘণ্টায় চলবে';
    const diffMs = Date.parse(aiConfig.nextRunAt) - Date.now();
    if (diffMs <= 0) return 'পরবর্তী ব্যাচ এখনই প্রস্তুত';
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.floor((diffMs % 3600000) / 60000);
    return `${hrs} ঘণ্টা ${mins} মিনিট পর স্বয়ংক্রিয়ভাবে চলবে`;
  }, [aiConfig]);

  return (
    <div className="space-y-6">
      {/* AI News Desk Header & 24-Hour Schedule Control */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded bg-[#0B1B36] text-white flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#0B1B36]">
                  AI News Desk — ২৪ ঘণ্টার স্বয়ংক্রিয় সংবাদ সংগ্রহ ও অনুমোদন
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-amber-50 text-amber-800 border border-amber-200">
                  {pendingQueue.length + visibleServerDrafts.length} টি নিউজ ছবি ও অনুমোদনের অপেক্ষায়
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                প্রতি ২৪ ঘণ্টায় একবার এআই দেশের গুরুত্বপূর্ণ খবর বাংলা ও ইংরেজিতে লিখে পাঠাবে। নতুন সংবাদ এলে বা ২৪ ঘণ্টার মধ্যে পাবলিশ না করলে পুরোনো অপ্রকাশিত ড্রাফট স্বয়ংক্রিয়ভাবে চলে যাবে।
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={aiRunning}
            onClick={() => onRunNow()}
            className="px-4 py-2.5 text-xs font-semibold bg-[#0B1B36] hover:bg-slate-800 text-white rounded flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
          >
            {aiRunning ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{aiRunning ? 'এআই নতুন নিউজ সংগ্রহ করছে...' : 'এখনই দেশের গুরুত্বপূর্ণ নিউজ আনুন'}</span>
          </button>
        </div>

        {/* 24-Hour Schedule & Batch Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#0B1B36]">২৪ ঘণ্টার অটো-শিডিউল</span>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(aiConfig?.enabled)}
                  onChange={(e) => onUpdateConfig({ enabled: e.target.checked })}
                />
                <span className="font-medium text-slate-700">
                  {aiConfig?.enabled ? 'চালু (ON)' : 'বন্ধ (OFF)'}
                </span>
              </label>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{nextRunText}</span>
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#0B1B36]">প্রতি ব্যাচে নিউজ সংখ্যা</span>
              <select
                value={aiConfig?.articlesPerRun || 5}
                onChange={(e) => onUpdateConfig({ articlesPerRun: Number(e.target.value) })}
                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
              >
                <option value={3}>৩টি সংবাদ</option>
                <option value={5}>৫টি সংবাদ</option>
                <option value={8}>৮টি সংবাদ</option>
              </select>
            </div>
            <div className="text-[11px] text-slate-500">
              সর্বশেষ সংগ্রহ:{' '}
              {aiConfig?.lastRunAt ? formatPortalDate(new Date(aiConfig.lastRunAt), 'bn') : 'এখনো চালানো হয়নি'}
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded space-y-1.5">
            <div className="font-semibold text-[#0B1B36]">কার্যপ্রণালী (Workflow)</div>
            <ol className="text-[11px] text-slate-600 space-y-0.5 list-decimal list-inside">
              <li>প্রতি ২৪ ঘণ্টায় একবার নতুন সংবাদ সংগ্রহ হবে</li>
              <li>ছবি যুক্ত করে Approve &amp; Publish চাপুন</li>
              <li>অপ্রকাশিত পুরোনো ড্রাফট স্বয়ংক্রিয়ভাবে মুছে যাবে</li>
            </ol>
          </div>
        </div>

        {/* Category Focus Filter */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            কোন কোন বিভাগের গুরুত্বপূর্ণ খবর সংগ্রহ করা হবে
          </div>
          <div className="flex flex-wrap gap-2">
            {SELECTABLE_CATEGORIES.map((cat) => {
              const active = (aiConfig?.focusCategories || []).includes(cat.slug);
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => toggleFocusCategory(cat.slug)}
                  className={`px-3 py-1.5 text-xs rounded border transition-colors ${
                    active
                      ? 'bg-[#0B1B36] text-white border-[#0B1B36]'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {(aiBannerMsg || aiConfig?.lastRunMessage) && (
          <div
            className={`p-3 text-xs font-medium rounded border ${
              aiConfig?.lastRunStatus === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {aiBannerMsg || aiConfig?.lastRunMessage}
          </div>
        )}
      </div>

      {/* Pending Photo & Admin Approval Queue */}
      <div className="space-y-4">
        {visibleServerDrafts.length > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#0B1B36]">
              <strong>{visibleServerDrafts.length} টি নতুন সংবাদ</strong> সার্ভারে প্রস্তুত আছে। আপনি এখান থেকেই ছবি যুক্ত করে সরাসরি পাবলিশ করতে পারবেন।
            </div>
            {onSyncServerPending && (
              <button
                type="button"
                onClick={() => onSyncServerPending()}
                className="px-3.5 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap"
              >
                তালিকায় সিঙ্ক করুন
              </button>
            )}
          </div>
        )}
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0B1B36]">
            ছবি যুক্ত ও অনুমোদনের অপেক্ষায় থাকা সংবাদ ({pendingQueue.length + visibleServerDrafts.length})
          </h3>
        </div>

        {visibleServerDrafts.map((draft) => {
          const langView = getLangFor(draft.draftKey);
          const photoUrl = localPhotos[draft.draftKey] || '';
          const captionVal = localCaptions[draft.draftKey] || '';
          const isExpanded = expandedId === draft.draftKey;
          const catObj = categories.find((c) => c.slug === draft.categorySlug);
          const err = cardError[draft.draftKey];
          const displayHeadline = langView === 'bn' ? draft.headlineBn || draft.headlineEn : draft.headlineEn || draft.headlineBn;
          const displaySubheadline = langView === 'bn' ? draft.subheadlineBn || draft.subheadlineEn : draft.subheadlineEn || draft.subheadlineBn;
          const displaySummary = langView === 'bn' ? draft.summaryBn || draft.summaryEn : draft.summaryEn || draft.summaryBn;
          const displayContent = langView === 'bn' ? draft.contentBn || draft.contentEn : draft.contentEn || draft.contentBn;

          return (
            <div key={draft.draftKey} className="bg-white border border-blue-200 rounded-lg p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide">
                    <span className="px-2 py-0.5 bg-blue-50 text-[#0B1B36] rounded">
                      {catObj ? `${catObj.nameBn} (${catObj.nameEn})` : draft.categorySlug}
                    </span>
                    {draft.isBreaking && (
                      <span className="px-2 py-0.5 bg-red-600 text-white rounded">BREAKING</span>
                    )}
                    {draft.isFeatured && (
                      <span className="px-2 py-0.5 bg-blue-600 text-white rounded">FEATURED</span>
                    )}
                  </div>
                  <div className="flex bg-slate-100 p-0.5 rounded text-[11px] font-semibold">
                    <button type="button" onClick={() => setPreviewLangMap((p) => ({ ...p, [draft.draftKey]: 'bn' }))} className={`px-2.5 py-1 rounded ${langView === 'bn' ? 'bg-white text-[#0B1B36] shadow-sm' : 'text-slate-500'}`}>বাংলা</button>
                    <button type="button" onClick={() => setPreviewLangMap((p) => ({ ...p, [draft.draftKey]: 'en' }))} className={`px-2.5 py-1 rounded ${langView === 'en' ? 'bg-white text-[#0B1B36] shadow-sm' : 'text-slate-500'}`}>English</button>
                  </div>
                </div>
                <h4 className="font-editorial text-xl font-bold text-[#0B1B36] leading-snug">{displayHeadline}</h4>
                {displaySubheadline && <p className="text-sm font-medium text-slate-600">{displaySubheadline}</p>}
                {displaySummary && <p className="text-xs text-slate-700 bg-slate-50 border border-slate-100 p-3 rounded leading-relaxed">{displaySummary}</p>}
                <button type="button" onClick={() => setExpandedId(isExpanded ? null : draft.draftKey)} className="text-xs font-semibold text-[#2563EB] hover:underline inline-flex items-center gap-1">
                  {isExpanded ? <><ChevronUp className="w-3.5 h-3.5" /><span>মূল প্রতিবেদন সংক্ষিপ্ত করুন</span></> : <><ChevronDown className="w-3.5 h-3.5" /><span>সম্পূর্ণ বিস্তারিত সংবাদ পড়ুন</span></>}
                </button>
                {isExpanded && <div className="mt-3 pt-3 border-t border-slate-100 article-prose text-sm max-h-96 overflow-y-auto pr-2" dangerouslySetInnerHTML={{ __html: sanitizeHtml(displayContent) }} />}
              </div>
              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0B1B36]">অ্যাডমিন ফটো সংযুক্তি</span>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${photoUrl ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{photoUrl ? 'ছবি যুক্ত হয়েছে' : 'ছবি প্রয়োজন'}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded p-2">
                    <strong>ছবির পরামর্শ:</strong> {draft.photoSuggestionBn}
                  </div>
                  {photoUrl ? (
                    <div className="relative aspect-[16/9] rounded overflow-hidden border border-slate-200 bg-white">
                      <img src={photoUrl} alt={displayHeadline} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <div className="aspect-[16/9] rounded border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-xs text-slate-400 p-4 text-center">
                      <ImageIcon className="w-6 h-6 mb-1.5 text-slate-300" />
                      <span>পাবলিশ করার আগে ছবি আপলোড বা লাইব্রেরি থেকে যুক্ত করুন</span>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <label className="relative flex-1 cursor-pointer px-3 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 text-center flex items-center justify-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingId === draft.draftKey ? 'আপলোড হচ্ছে...' : 'ছবি আপলোড করুন'}</span>
                      <input type="file" accept="image/*" onChange={(e) => handleUploadForServerDraft(draft, e)} className="sr-only" />
                    </label>
                    <button type="button" onClick={() => setPickerArticleId(draft.draftKey)} className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded hover:bg-slate-100 text-[#0B1B36]">লাইব্রেরি</button>
                  </div>
                  <input type="text" value={photoUrl} onChange={(e) => setLocalPhotos((p) => ({ ...p, [draft.draftKey]: e.target.value }))} placeholder="অথবা ছবির লিংক দিন (URL)..." className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded" />
                  <input type="text" value={captionVal} onChange={(e) => setLocalCaptions((p) => ({ ...p, [draft.draftKey]: e.target.value }))} placeholder="ছবির ক্যাপশন (ঐচ্ছিক)..." className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded" />
                  {err && <div className="p-2 text-[11px] font-medium bg-red-50 border border-red-200 text-red-700 rounded">{err}</div>}
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center gap-2">
                  <button type="button" disabled={publishingId === draft.draftKey} onClick={() => handleApprovePublishServerDraft(draft)} className="flex-1 py-2.5 px-3 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded flex items-center justify-center gap-1.5 disabled:opacity-60">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{publishingId === draft.draftKey ? 'পাবলিশ হচ্ছে...' : 'Approve & Publish'}</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDiscardServerDraft(draft)}
                      title="বাতিল ও মুছে ফেলুন"
                      className="p-2.5 text-red-600 bg-white border border-red-200 rounded hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {pendingQueue.length === 0 && visibleServerDrafts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
            <Bot className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-[#0B1B36]">
              অনুমোদনের জন্য কোনো নতুন ড্রাফট অপেক্ষায় নেই
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              প্রতি ২৪ ঘণ্টায় এআই নিজেই নতুন জাতীয় সংবাদ সংগ্রহ করে এখানে পাঠাবে এবং পুরোনো অপ্রকাশিত ড্রাফট স্বয়ংক্রিয়ভাবে সরে যাবে। চাইলে উপরের বাটনে ক্লিক করে এখনই নতুন ব্যাচ আনতে পারেন।
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {pendingQueue.map((art) => {
              const langView = getLangFor(art.id);
              const photoUrl = getPhotoFor(art);
              const captionVal = getCaptionFor(art);
              const hint = getAiPhotoHint(art.slug);
              const isExpanded = expandedId === art.id;
              const catObj = categories.find((c) => c.slug === art.categorySlug);
              const err = cardError[art.id];

              const displayHeadline =
                (langView === 'bn'
                  ? art.headlineBn || art.headlineEn
                  : art.headlineEn || art.headlineBn) || art.slug;
              const displaySubheadline =
                (langView === 'bn'
                  ? art.subheadlineBn || art.subheadlineEn
                  : art.subheadlineEn || art.subheadlineBn) || '';
              const displaySummary =
                (langView === 'bn'
                  ? art.summaryBn || art.summaryEn
                  : art.summaryEn || art.summaryBn) || '';
              const displayContent =
                (langView === 'bn'
                  ? art.contentBn || art.contentEn
                  : art.contentEn || art.contentBn) || '';

              return (
                <div
                  key={art.id}
                  className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 lg:grid-cols-12 gap-6"
                >
                  {/* Left: AI Written Report Preview */}
                  <div className="lg:col-span-7 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide">
                        <span className="px-2 py-0.5 bg-slate-100 text-[#0B1B36] rounded">
                          {catObj ? `${catObj.nameBn} (${catObj.nameEn})` : art.categorySlug}
                        </span>
                        {art.isBreaking && (
                          <span className="px-2 py-0.5 bg-red-600 text-white rounded">BREAKING</span>
                        )}
                        {art.isFeatured && (
                          <span className="px-2 py-0.5 bg-blue-600 text-white rounded">FEATURED</span>
                        )}
                        <span className="text-slate-400 font-normal normal-case">
                          {formatPortalDate(art.createdAt || new Date(), 'bn')}
                        </span>
                      </div>

                      <div className="flex bg-slate-100 p-0.5 rounded text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setPreviewLangMap((p) => ({ ...p, [art.id]: 'bn' }))}
                          className={`px-2.5 py-1 rounded ${
                            langView === 'bn' ? 'bg-white text-[#0B1B36] shadow-sm' : 'text-slate-500'
                          }`}
                        >
                          বাংলা
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewLangMap((p) => ({ ...p, [art.id]: 'en' }))}
                          className={`px-2.5 py-1 rounded ${
                            langView === 'en' ? 'bg-white text-[#0B1B36] shadow-sm' : 'text-slate-500'
                          }`}
                        >
                          English
                        </button>
                      </div>
                    </div>

                    <h4 className="font-editorial text-xl font-bold text-[#0B1B36] leading-snug">
                      {displayHeadline}
                    </h4>

                    {displaySubheadline && (
                      <p className="text-sm font-medium text-slate-600">{displaySubheadline}</p>
                    )}

                    {displaySummary && (
                      <p className="text-xs text-slate-700 bg-slate-50 border border-slate-100 p-3 rounded leading-relaxed">
                        {displaySummary}
                      </p>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : art.id)}
                        className="text-xs font-semibold text-[#2563EB] hover:underline inline-flex items-center gap-1"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>মূল প্রতিবেদন সংক্ষিপ্ত করুন</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>সম্পূর্ণ বিস্তারিত সংবাদ পড়ুন ({art.readingTime || 3} মিনিট)</span>
                          </>
                        )}
                      </button>

                      {isExpanded && (
                        <div
                          className="mt-3 pt-3 border-t border-slate-100 article-prose text-sm max-h-96 overflow-y-auto pr-2"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(displayContent) }}
                        />
                      )}
                    </div>

                    {art.tags && art.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {art.tags.map((tg) => (
                          <span key={tg} className="text-[11px] text-slate-500">
                            #{tg}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right: Admin Photo Attachment & Approve Actions */}
                  <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#0B1B36] flex items-center gap-1.5">
                          <ImageIcon className="w-4 h-4 text-[#0B1B36]" />
                          <span>অ্যাডমিন ফটো সংযুক্তি</span>
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                            photoUrl
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {photoUrl ? 'ছবি যুক্ত হয়েছে' : 'ছবি প্রয়োজন'}
                        </span>
                      </div>

                      {hint && (
                        <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded p-2">
                          <strong>ছবির পরামর্শ:</strong> {hint.bn}
                        </div>
                      )}

                      {photoUrl ? (
                        <div className="relative aspect-[16/9] rounded overflow-hidden border border-slate-200 bg-white">
                          <img
                            src={photoUrl}
                            alt={displayHeadline}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="aspect-[16/9] rounded border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-xs text-slate-400 p-4 text-center">
                          <ImageIcon className="w-6 h-6 mb-1.5 text-slate-300" />
                          <span>পাবলিশ করার আগে নিচের বাটন থেকে ছবি আপলোড বা সিলেক্ট করুন</span>
                        </div>
                      )}

                      <div className="flex gap-2">
                        <label className="relative flex-1 cursor-pointer px-3 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 text-center flex items-center justify-center gap-1.5">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingId === art.id ? 'আপলোড হচ্ছে...' : 'ছবি আপলোড করুন'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handlePhotoUpload(art, e)}
                            className="sr-only"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setPickerArticleId(art.id)}
                          className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded hover:bg-slate-100 text-[#0B1B36]"
                        >
                          লাইব্রেরি
                        </button>
                      </div>

                      <input
                        type="text"
                        value={photoUrl}
                        onChange={(e) => handleSavePhotoUrl(art, e.target.value)}
                        placeholder="অথবা ছবির লিংক দিন (URL)..."
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                      />

                      <input
                        type="text"
                        value={captionVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalCaptions((p) => ({ ...p, [art.id]: val }));
                        }}
                        placeholder="ছবির ক্যাপশন (ঐচ্ছিক)..."
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                      />

                      {err && (
                        <div className="p-2 text-[11px] font-medium bg-red-50 border border-red-200 text-red-700 rounded">
                          {err}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={publishingId === art.id}
                          onClick={() => handleApprovePublish(art)}
                          className="flex-1 py-2.5 px-3 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {publishingId === art.id ? 'পাবলিশ হচ্ছে...' : 'Approve & Publish'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditArticle(art)}
                        title="পূর্ণ এডিটরে খুলুন"
                        className="px-3 py-2.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-100 text-slate-700 flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>এডিট</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDiscard(art)}
                          title="বাতিল ও মুছে ফেলুন"
                          className="p-2.5 text-red-600 bg-white border border-red-200 rounded hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Media Picker Modal */}
      {pickerArticleId && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full max-h-[80vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-[#0B1B36]">মিডিয়া লাইব্রেরি থেকে ছবি নির্বাচন করুন</h3>
              <button type="button" onClick={() => setPickerArticleId(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {mediaItems.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                মিডিয়া লাইব্রেরিতে এখনো কোনো ছবি আপলোড করা হয়নি।
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {mediaItems.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      const target = articles.find((a) => a.id === pickerArticleId);
                      if (target) {
                        handleSavePhotoUrl(target, m.url, m.caption || undefined);
                      } else if (pickerArticleId) {
                        setLocalPhotos((prev) => ({ ...prev, [pickerArticleId]: m.url }));
                        if (m.caption) setLocalCaptions((prev) => ({ ...prev, [pickerArticleId]: m.caption! }));
                      }
                      setPickerArticleId(null);
                    }}
                    className="border border-slate-200 rounded overflow-hidden hover:border-[#0B1B36] text-left"
                  >
                    <img src={m.url} alt={m.fileName} className="w-full h-24 object-cover" />
                    <div className="p-1.5 text-[11px] truncate">{m.fileName}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
