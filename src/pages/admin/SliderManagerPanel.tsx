import React, { useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  Play,
  Star,
  Trash2,
  Upload,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  extractVideoPosterFile,
  isSupportedImageFile,
  isSupportedVideoFile,
  uploadMediaFile,
} from '../../lib/mediaUpload';
import { clampText, isSafeUrl, toSlug } from '../../lib/sanitize';
import {
  EDITORIAL_SLIDER_TAG,
  selectEditorialSlides,
  SLIDER_DESK_ATTRIBUTION,
} from '../../lib/slider';
import { classifyVideoSource } from '../../lib/videoUtils';
import type { Article, Author, Category, MediaItem } from '../../types/news';

interface SliderManagerPanelProps {
  articles: Article[];
  categories: Category[];
  authors: Author[];
  mediaItems: MediaItem[];
  onRefresh: () => Promise<void>;
  onEditArticle: (article: Article) => void;
  onNavigatePublic: (path: string) => void;
}

export function SliderManagerPanel({
  articles,
  categories,
  authors,
  mediaItems,
  onRefresh,
  onEditArticle,
  onNavigatePublic,
}: SliderManagerPanelProps) {
  const { user, portalUser, isAdmin } = usePortal();

  const [headlineBn, setHeadlineBn] = useState('');
  const [headlineEn, setHeadlineEn] = useState('');
  const [summaryBn, setSummaryBn] = useState('');
  const [categorySlug, setCategorySlug] = useState(categories[0]?.slug || 'bangladesh');
  const [videoUrl, setVideoUrl] = useState('');
  const [featuredImage, setFeaturedImage] = useState('');
  const [isBreaking, setIsBreaking] = useState(false);

  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<'video' | 'image' | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [selectedExistingId, setSelectedExistingId] = useState('');

  // Strict editorial-only slides: NO automatic news fill
  const activeSlides = useMemo(() => selectEditorialSlides(articles, 12), [articles]);

  const nonSliderCandidates = useMemo(() => {
    const activeIds = new Set(activeSlides.map((a) => a.id));
    return articles.filter((a) => {
      if (a.status !== 'published' || activeIds.has(a.id)) return false;
      const hasImg = Boolean(a.featuredImage && isSafeUrl(a.featuredImage));
      const hasVid = classifyVideoSource(a.videoUrl).kind !== 'none';
      return hasImg || hasVid;
    });
  }, [articles, activeSlides]);

  const handleVideoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setStatusMsg(null);

    if (!isSupportedVideoFile(file)) {
      setStatusMsg({
        type: 'err',
        text: 'অনুগ্রহ করে সঠিক ভিডিও ফাইল (MP4, WebM, MOV) নির্বাচন করুন।',
      });
      e.target.value = '';
      return;
    }
    if (file.size > 38 * 1024 * 1024) {
      setStatusMsg({ type: 'err', text: 'ভিডিও ফাইলের সাইজ ৩৮ এমবি-র কম হতে হবে।' });
      e.target.value = '';
      return;
    }

    setUploadingVideo(true);
    try {
      const posterFilePromise = !featuredImage.trim()
        ? extractVideoPosterFile(file).catch(() => null)
        : Promise.resolve(null);
      const uploaded = await uploadMediaFile(file);
      setVideoUrl(uploaded.url);

      const posterFile = await posterFilePromise;
      if (posterFile) {
        try {
          const posterUploaded = await uploadMediaFile(posterFile);
          setFeaturedImage((prev) => (prev.trim() ? prev : posterUploaded.url));
        } catch {
          // non-fatal poster capture error
        }
      }

      setStatusMsg({
        type: 'ok',
        text: 'ভিডিও ও কভার দৃশ্য সফলভাবে আপলোড হয়েছে। এখন শিরোনাম দিয়ে পাবলিশ করুন।',
      });

      try {
        await setDoc(doc(db, 'media', `med_${Date.now().toString(36)}`), {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          type: 'video',
          fileName: (file.name || 'slider-video.mp4').slice(0, 200),
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          altText: (headlineBn || headlineEn || file.name || 'Slider video').slice(0, 280),
          caption: '',
          copyrightCredit: '',
          uploadedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal media catalog error
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'ভিডিও আপলোড করতে ব্যর্থ হয়েছে।',
      });
    } finally {
      e.target.value = '';
      setUploadingVideo(false);
    }
  };

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setStatusMsg(null);

    if (!isSupportedImageFile(file)) {
      setStatusMsg({
        type: 'err',
        text: 'কভার ছবির জন্য সঠিক ইমেজ (JPEG, PNG, WebP) নির্বাচন করুন।',
      });
      e.target.value = '';
      return;
    }

    setUploadingImage(true);
    try {
      const uploaded = await uploadMediaFile(file);
      setFeaturedImage(uploaded.url);
      try {
        await setDoc(doc(db, 'media', `med_${Date.now().toString(36)}`), {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          type: 'image',
          fileName: (file.name || 'slider-cover.jpg').slice(0, 200),
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          altText: (headlineBn || headlineEn || file.name || 'Slider cover').slice(0, 280),
          caption: '',
          copyrightCredit: '',
          uploadedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-fatal
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'ছবি আপলোড করতে ব্যর্থ হয়েছে।',
      });
    } finally {
      e.target.value = '';
      setUploadingImage(false);
    }
  };

  const handlePublishToSlider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    setStatusMsg(null);

    if (!headlineBn.trim() && !headlineEn.trim()) {
      setStatusMsg({ type: 'err', text: 'স্লাইডারের জন্য একটি শিরোনাম (বাংলা বা ইংরেজি) দিন।' });
      return;
    }

    if (!videoUrl.trim() && !featuredImage.trim()) {
      setStatusMsg({ type: 'err', text: 'কমপক্ষে একটি ভিডিও অথবা ছবি আপলোড বা লিংক যুক্ত করুন।' });
      return;
    }

    if (videoUrl.trim() && !isSafeUrl(videoUrl.trim())) {
      setStatusMsg({ type: 'err', text: 'ভিডিও URL টি সঠিক নয়।' });
      return;
    }

    if (featuredImage.trim() && !isSafeUrl(featuredImage.trim())) {
      setStatusMsg({ type: 'err', text: 'ছবির URL টি সঠিক নয়।' });
      return;
    }

    setPublishing(true);
    try {
      const baseSlug = toSlug(headlineEn || headlineBn || `slider-${Date.now().toString(36)}`);
      let finalSlug = baseSlug;
      const dupSnap = await getDocs(
        query(collection(db, 'articles'), where('slug', '==', finalSlug), limit(1))
      );
      if (!dupSnap.empty) {
        finalSlug = `${baseSlug.slice(0, 140)}-${Date.now().toString(36).slice(-5)}`;
      }

      const selectedAuthor = authors[0];
      const authorName =
        selectedAuthor?.nameEn ||
        selectedAuthor?.nameBn ||
        portalUser?.displayName ||
        user.displayName ||
        'Editorial Desk';

      const articleId = `art_${Date.now().toString(36)}`;
      const hasVideo = Boolean(videoUrl.trim());
      const bnText = headlineBn.trim();
      const enText = headlineEn.trim();
      const summaryText = summaryBn.trim() || bnText || enText;

      await setDoc(doc(db, 'articles', articleId), {
        slug: finalSlug,
        headlineBn: clampText(bnText, 300),
        headlineEn: clampText(enText, 300),
        subheadlineBn: '',
        subheadlineEn: '',
        summaryBn: clampText(summaryText, 1000),
        summaryEn: clampText(enText || summaryText, 1000),
        contentBn: bnText ? `<p>${bnText}</p>${summaryBn.trim() ? `<p>${summaryBn.trim()}</p>` : ''}` : '',
        contentEn: enText ? `<p>${enText}</p>` : '',
        featuredImage: clampText(featuredImage.trim(), 1000),
        imageCaption: clampText(bnText || enText, 400),
        imageCredit: '',
        categorySlug: categorySlug || 'bangladesh',
        subcategorySlug: '',
        tags: [EDITORIAL_SLIDER_TAG],
        authorId: selectedAuthor?.id || 'staff-author',
        authorName: clampText(authorName, 120),
        authorAvatar: clampText(selectedAuthor?.avatarUrl || '', 500),
        sourceAttribution: SLIDER_DESK_ATTRIBUTION,
        language: bnText && enText ? 'both' : bnText ? 'bn' : 'en',
        seoTitle: clampText(enText || bnText, 180),
        seoDescription: clampText(summaryText, 400),
        seoKeywords: '',
        isFeatured: true,
        isBreaking,
        commentsEnabled: true,
        homepagePlacement: 'hero',
        status: 'published',
        workflowStage: 'published',
        readingTime: 1,
        viewsCount: 0,
        correctionNotice: '',
        formatType: hasVideo ? 'video' : 'article',
        videoUrl: clampText(videoUrl.trim(), 1000),
        galleryImages: [],
        createdBy: user.uid,
        publishedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setHeadlineBn('');
      setHeadlineEn('');
      setSummaryBn('');
      setVideoUrl('');
      setFeaturedImage('');
      setIsBreaking(false);
      setStatusMsg({
        type: 'ok',
        text: '৪:৩ স্লাইডারে সফলভাবে পাবলিশ হয়েছে! এখনই লাইভ পোর্টালে দেখতে পারবেন।',
      });
      await onRefresh();
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, 'articles');
      } catch (err) {
        setStatusMsg({
          type: 'err',
          text: err instanceof Error ? err.message : 'স্লাইডারে পাবলিশ করতে ব্যর্থ হয়েছে।',
        });
      }
    } finally {
      setPublishing(false);
    }
  };

  const handlePinToHero = async (art: Article) => {
    if (!isAdmin) return;
    setUpdatingId(art.id);
    try {
      // Ensure selected slide is first by keeping only it as 'hero' within slider items
      const othersToDemote = activeSlides.filter(
        (s) => s.id !== art.id && s.homepagePlacement === 'hero'
      );
      await Promise.all(
        othersToDemote.map((other) => {
          const nextTags = Array.from(
            new Set([...(other.tags || []).slice(0, 11), EDITORIAL_SLIDER_TAG])
          );
          return updateDoc(doc(db, 'articles', other.id), {
            tags: nextTags,
            homepagePlacement: 'section',
            updatedAt: serverTimestamp(),
          });
        })
      );
      const artTags = Array.from(
        new Set([...(art.tags || []).slice(0, 11), EDITORIAL_SLIDER_TAG])
      );
      await updateDoc(doc(db, 'articles', art.id), {
        tags: artTags,
        isFeatured: true,
        homepagePlacement: 'hero',
        updatedAt: serverTimestamp(),
      });
      await onRefresh();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDemoteFromSlider = async (art: Article) => {
    if (!isAdmin) return;
    setUpdatingId(art.id);
    try {
      const cleanedTags = (art.tags || []).filter((t) => t !== EDITORIAL_SLIDER_TAG);
      await updateDoc(doc(db, 'articles', art.id), {
        tags: cleanedTags,
        sourceAttribution:
          art.sourceAttribution === SLIDER_DESK_ATTRIBUTION ? '' : art.sourceAttribution || '',
        isFeatured: false,
        homepagePlacement: 'standard',
        updatedAt: serverTimestamp(),
      });
      await onRefresh();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAddExistingToSlider = async () => {
    if (!isAdmin || !selectedExistingId) return;
    const target = articles.find((a) => a.id === selectedExistingId);
    if (!target) return;
    setUpdatingId(target.id);
    setStatusMsg(null);
    try {
      const nextTags = Array.from(
        new Set([...(target.tags || []).slice(0, 11), EDITORIAL_SLIDER_TAG])
      );
      await updateDoc(doc(db, 'articles', target.id), {
        tags: nextTags,
        isFeatured: true,
        homepagePlacement: 'hero',
        updatedAt: serverTimestamp(),
      });
      setSelectedExistingId('');
      setStatusMsg({
        type: 'ok',
        text: 'নির্বাচিত সংবাদটি ৪:৩ স্লাইডারে যুক্ত করা হয়েছে।',
      });
      await onRefresh();
    } finally {
      setUpdatingId(null);
    }
  };

  const previewVideo = classifyVideoSource(videoUrl);
  const filteredLibrary = useMemo(
    () =>
      mediaItems.filter((m) =>
        pickerTarget === 'video' ? m.type === 'video' : m.type === 'image'
      ),
    [mediaItems, pickerTarget]
  );

  return (
    <div className="space-y-6">
      {/* Quick Upload Video / Slide to 4:3 Top Slider */}
      <form
        onSubmit={handlePublishToSlider}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded bg-[#B91C1C] text-white flex items-center justify-center shrink-0">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0B1B36]">
                ৪:৩ টপ স্লাইডারে ভিডিও / ছবি আপলোড করুন
              </h2>
              <p className="text-xs text-slate-500">
                সরাসরি MP4, WebM, MOV ভিডিও (সর্বোচ্চ ৩৮ এমবি) বা YouTube লিংক আপলোড করলে তা স্থায়ীভাবে সংরক্ষিত থাকবে এবং ৪:৩ স্লাইডারে সরাসরি প্লে হবে।
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigatePublic('/')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded hover:bg-slate-50 text-[#0B1B36]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>লাইভ স্লাইডার দেখুন</span>
          </button>
        </div>

        {statusMsg && (
          <div
            className={`p-3 rounded text-xs font-medium flex items-center gap-2 border ${
              statusMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {statusMsg.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: 4:3 Live Video/Cover Preview */}
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-semibold text-slate-700">৪:৩ স্লাইডার প্রিভিউ</div>
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded border border-slate-200 bg-[#0B1B36]">
              {previewVideo.kind === 'native' ? (
                <video
                  src={previewVideo.src}
                  poster={isSafeUrl(featuredImage) ? featuredImage : undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-cover bg-black"
                />
              ) : previewVideo.kind === 'embed' ? (
                <iframe
                  src={previewVideo.src}
                  title="Video Preview"
                  allowFullScreen
                  className="w-full h-full bg-black"
                />
              ) : isSafeUrl(featuredImage) ? (
                <img
                  src={featuredImage}
                  alt="Cover preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 p-6 text-center space-y-2">
                  <VideoIcon className="w-8 h-8 text-slate-400" />
                  <span className="text-xs">ভিডিও আপলোড করুন অথবা কভার ছবি যুক্ত করুন</span>
                </div>
              )}
            </div>

            {/* Video Upload & Library Buttons */}
            <div className="space-y-2 p-3 bg-slate-50 border border-slate-200 rounded">
              <div className="text-xs font-bold text-[#0B1B36] flex items-center justify-between">
                <span>১. ভিডিও আপলোড বা লিংক (MP4 / WebM / MOV / YouTube)</span>
                {videoUrl && (
                  <button
                    type="button"
                    onClick={() => setVideoUrl('')}
                    className="text-[11px] text-red-600 hover:underline"
                  >
                    ভিডিও মুছুন
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <label className="relative flex-1 cursor-pointer px-3 py-2 text-xs font-semibold bg-[#B91C1C] hover:bg-red-800 text-white rounded text-center flex items-center justify-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingVideo ? 'ভিডিও আপলোড হচ্ছে...' : 'ভিডিও আপলোড করুন'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    onChange={handleVideoFileSelect}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setPickerTarget('video')}
                  className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded hover:bg-slate-100 text-[#0B1B36]"
                >
                  লাইব্রেরি
                </button>
              </div>
              <input
                type="text"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="অথবা YouTube / MP4 ভিডিও লিংক দিন..."
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
              />
            </div>

            {/* Optional Poster / Cover Image */}
            <div className="space-y-2 p-3 bg-slate-50 border border-slate-200 rounded">
              <div className="text-xs font-bold text-[#0B1B36] flex items-center justify-between">
                <span>২. কভার / থাম্বনেইল ছবি (ঐচ্ছিক)</span>
                {featuredImage && (
                  <button
                    type="button"
                    onClick={() => setFeaturedImage('')}
                    className="text-[11px] text-red-600 hover:underline"
                  >
                    ছবি মুছুন
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <label className="relative flex-1 cursor-pointer px-3 py-2 text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-[#0B1B36] rounded text-center flex items-center justify-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{uploadingImage ? 'আপলোড হচ্ছে...' : 'ছবি আপলোড'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageFileSelect}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setPickerTarget('image')}
                  className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded hover:bg-slate-100 text-[#0B1B36]"
                >
                  লাইব্রেরি
                </button>
              </div>
              <input
                type="text"
                value={featuredImage}
                onChange={(e) => setFeaturedImage(e.target.value)}
                placeholder="অথবা ছবির লিংক দিন..."
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
              />
            </div>
          </div>

          {/* Right: Slide Headline & Metadata */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  স্লাইড শিরোনাম (বাংলা) *
                </label>
                <input
                  type="text"
                  value={headlineBn}
                  onChange={(e) => setHeadlineBn(e.target.value)}
                  placeholder="যেমন: ঢাকার নতুন মেট্রো স্টেশন উদ্বোধন ও সরাসরি প্রতিবেদন"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Slide Headline (English - Optional)
                </label>
                <input
                  type="text"
                  value={headlineEn}
                  onChange={(e) => setHeadlineEn(e.target.value)}
                  placeholder="Optional English headline..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)
                </label>
                <textarea
                  rows={3}
                  value={summaryBn}
                  onChange={(e) => setSummaryBn(e.target.value)}
                  placeholder="স্লাইডারের নিচে ও বিস্তারিত পেজে দেখানোর জন্য সংক্ষিপ্ত বিবরণ..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বিভাগ (Category)
                  </label>
                  <select
                    value={categorySlug}
                    onChange={(e) => setCategorySlug(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.slug}>
                        {c.nameBn} ({c.nameEn})
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 py-2">
                  <input
                    type="checkbox"
                    checked={isBreaking}
                    onChange={(e) => setIsBreaking(e.target.checked)}
                  />
                  <span>ব্রেকিং নিউজ টিকারে যুক্ত করুন</span>
                </label>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={publishing || uploadingVideo || uploadingImage}
                className="px-5 py-2.5 text-xs font-semibold bg-[#0B1B36] hover:bg-slate-800 text-white rounded flex items-center gap-2 disabled:opacity-60"
              >
                <Layers className="w-4 h-4" />
                <span>{publishing ? 'পাবলিশ হচ্ছে...' : '৪:৩ স্লাইডারে পাবলিশ করুন'}</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Active Editorial Slides in Top 4:3 Slider */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#0B1B36]">
              বর্তমানে ৪:৩ স্লাইডারে প্রদর্শিত সংবাদ ({activeSlides.length}টি)
            </h3>
            <p className="text-xs text-slate-500">
              স্লাইডারে কোনো অটোমেটিক নিউজ দেখাবে না — শুধুমাত্র এখান থেকে বা স্লাইডার অপশনে পাবলিশ করা ভিডিও বা ছবি প্রদর্শিত হবে।
            </p>
          </div>

          {nonSliderCandidates.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={selectedExistingId}
                onChange={(e) => setSelectedExistingId(e.target.value)}
                className="max-w-[230px] px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="">প্রকাশিত নিউজ থেকে বাছাই করুন...</option>
                {nonSliderCandidates.slice(0, 30).map((cand) => (
                  <option key={cand.id} value={cand.id}>
                    {classifyVideoSource(cand.videoUrl).kind !== 'none' ? '🎬 ' : '🖼️ '}
                    {(cand.headlineBn || cand.headlineEn || '').slice(0, 50)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedExistingId || updatingId === selectedExistingId}
                onClick={handleAddExistingToSlider}
                className="px-3 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                স্লাইডারে দিন
              </button>
            </div>
          )}
        </div>

        {activeSlides.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            স্লাইডারে এখনো কোনো কনটেন্ট পাবলিশ করা হয়নি। উপরের ফর্ম থেকে ভিডিও বা ছবি পাবলিশ করুন।
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeSlides.map((art, idx) => {
              const vidInfo = classifyVideoSource(art.videoUrl);
              const isBusy = updatingId === art.id;
              return (
                <div
                  key={art.id}
                  className="border border-slate-200 rounded overflow-hidden flex flex-col bg-white"
                >
                  <div className="relative aspect-[4/3] bg-[#0B1B36] overflow-hidden">
                    {vidInfo.kind === 'native' ? (
                      <video
                        src={vidInfo.src}
                        poster={isSafeUrl(art.featuredImage) ? art.featuredImage : undefined}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                    ) : isSafeUrl(art.featuredImage) ? (
                      <img
                        src={art.featuredImage}
                        alt={art.headlineBn || art.headlineEn || ''}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs font-bold text-amber-200">
                        SOMOY REPORT
                      </div>
                    )}
                    <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/75 text-white text-[11px] font-bold rounded-sm">
                      স্লাইড {idx + 1}
                    </div>
                    <div
                      className={`absolute top-2 right-2 px-2 py-0.5 text-white text-[11px] font-bold rounded-sm flex items-center gap-1 ${
                        vidInfo.kind !== 'none' ? 'bg-[#B91C1C]' : 'bg-[#0B1B36]/85'
                      }`}
                    >
                      {vidInfo.kind !== 'none' ? (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>ভিডিও</span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="w-3 h-3" />
                          <span>ছবি</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="p-3 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase text-[#B91C1C]">
                        {art.categorySlug}
                        {idx === 0 ? ' · প্রথম স্লাইড' : ''}
                      </div>
                      <h4 className="text-xs font-bold text-[#0B1B36] line-clamp-2 mt-0.5">
                        {art.headlineBn || art.headlineEn}
                      </h4>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={isBusy || idx === 0}
                        onClick={() => handlePinToHero(art)}
                        className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <Star className="w-3 h-3" />
                        <span>প্রথমে রাখুন</span>
                      </button>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onEditArticle(art)}
                          className="text-[11px] font-semibold text-slate-700 hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDemoteFromSlider(art)}
                          title="স্লাইডার থেকে সরান"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:text-red-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>সরান</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Media Picker Modal (Filtered for Videos or Images) */}
      {pickerTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full max-h-[80vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-[#0B1B36]">
                {pickerTarget === 'video' ? 'লাইব্রেরি থেকে ভিডিও নির্বাচন করুন' : 'লাইব্রেরি থেকে ছবি নির্বাচন করুন'}
              </h3>
              <button type="button" onClick={() => setPickerTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {filteredLibrary.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                {pickerTarget === 'video'
                  ? 'লাইব্রেরিতে এখনো কোনো ভিডিও আপলোড করা হয়নি। উপরের বাটন থেকে ভিডিও আপলোড করুন।'
                  : 'লাইব্রেরিতে কোনো ছবি পাওয়া যায়নি।'}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filteredLibrary.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (pickerTarget === 'video') setVideoUrl(m.url);
                      else setFeaturedImage(m.url);
                      setPickerTarget(null);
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
    </div>
  );
}
