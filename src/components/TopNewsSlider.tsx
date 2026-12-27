import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { useAutoPauseOutOfView } from '../hooks/useAutoPauseOutOfView';
import {
  formatRelativeTime,
  getArticleHeadline,
  getArticleSummary,
  getCategoryName,
  UI_COPY,
} from '../lib/i18n';
import { useResolvedMediaSrc } from '../lib/mediaBlobResolver';
import { isSafeUrl } from '../lib/sanitize';
import { selectEditorialSlides } from '../lib/slider';
import {
  classifyVideoSource,
  getVideoPosterThumbnail,
  withVideoPreviewFrame,
} from '../lib/videoUtils';
import type { Article } from '../types/news';
import { ArticleShareBar } from './ArticleShareBar';

function HydratedSliderImage({
  src,
  alt,
  loading,
  className,
  onExhausted,
}: {
  src: string;
  alt: string;
  loading?: 'lazy' | 'eager';
  className: string;
  onExhausted: () => void;
}) {
  const { resolvedSrc, handleMediaError } = useResolvedMediaSrc(src);
  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => {
        void handleMediaError().then((recovered) => {
          if (!recovered) onExhausted();
        });
      }}
      className={className}
    />
  );
}

function HydratedQueueVideo({
  src,
  className,
  onExhausted,
}: {
  src: string;
  className: string;
  onExhausted: () => void;
}) {
  const { resolvedSrc, handleMediaError } = useResolvedMediaSrc(src);
  return (
    <video
      src={withVideoPreviewFrame(resolvedSrc)}
      muted
      playsInline
      preload="metadata"
      onError={() => {
        void handleMediaError().then((recovered) => {
          if (!recovered) onExhausted();
        });
      }}
      className={className}
    />
  );
}

interface TopNewsSliderProps {
  articles: Article[];
  onNavigate: (path: string) => void;
}

export function TopNewsSlider({ articles, onNavigate }: TopNewsSliderProps) {
  const { lang, categories, settings } = usePortal();
  const t = UI_COPY[lang];
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [isVideoPaused, setIsVideoPaused] = useState(false);
  const [videoLockAuto, setVideoLockAuto] = useState(false);
  const [activeEmbedId, setActiveEmbedId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [failedVideos, setFailedVideos] = useState<Record<string, boolean>>({});
  const activeVideoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  // Strict editorial-only slides: NO automatic news fill. Shows video if video, picture if picture.
  const slides = useMemo(() => selectEditorialSlides(articles, 8), [articles]);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, slides.length]);

  const selectSlide = useCallback((nextIdx: number) => {
    setActiveIndex(nextIdx);
    setActiveEmbedId(null);
    setVideoLockAuto(false);
    setIsVideoPaused(false);
    setIsMuted(true);
  }, []);

  const goNext = useCallback(() => {
    if (slides.length <= 1) return;
    selectSlide((activeIndex + 1) % slides.length);
  }, [slides.length, activeIndex, selectSlide]);

  const goPrev = useCallback(() => {
    if (slides.length <= 1) return;
    selectSlide((activeIndex - 1 + slides.length) % slides.length);
  }, [slides.length, activeIndex, selectSlide]);

  useEffect(() => {
    if (slides.length <= 1 || isPaused || videoLockAuto || activeEmbedId) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(goNext, 6000);
    return () => window.clearInterval(timer);
  }, [slides.length, isPaused, videoLockAuto, activeEmbedId, goNext]);

  const slideSignature = useMemo(
    () => slides.map((s) => `${s.id}:${s.videoUrl || ''}:${s.featuredImage || ''}`).join('|'),
    [slides]
  );

  useEffect(() => {
    setFailedImages({});
    setFailedVideos({});
  }, [slideSignature]);

  const activeSlide = slides[activeIndex] || slides[0];
  const activeVideoInfo = classifyVideoSource(activeSlide?.videoUrl);
  const activeNativeVideoActive = Boolean(
    activeSlide && activeVideoInfo.kind === 'native' && !failedVideos[activeSlide.id]
  );
  const activeVideoMedia = useResolvedMediaSrc(
    activeNativeVideoActive && activeVideoInfo.kind === 'native' ? activeVideoInfo.src : null
  );
  const activePosterMedia = useResolvedMediaSrc(
    activeSlide?.featuredImage && isSafeUrl(activeSlide.featuredImage)
      ? activeSlide.featuredImage
      : null
  );
  const activeEmbedActive = Boolean(
    activeSlide && activeVideoInfo.kind === 'embed' && activeEmbedId === activeSlide.id
  );

  useEffect(() => {
    if (!activeNativeVideoActive || !activeVideoRef.current) return;
    const vid = activeVideoRef.current;
    vid.muted = isMuted;
    const tryPlay = () => {
      vid
        .play()
        .then(() => {
          setIsVideoPaused(false);
        })
        .catch(() => {
          setIsVideoPaused(true);
        });
    };
    tryPlay();
  }, [activeSlide?.id, activeSlide?.videoUrl, activeVideoMedia.resolvedSrc, activeNativeVideoActive, isMuted]);

  const handlePauseOnScrollOut = useCallback(() => {
    const vid = activeVideoRef.current;
    if (vid && !vid.paused) {
      vid.pause();
    }
    setIsVideoPaused(true);
    setActiveEmbedId(null);
  }, []);

  const { containerRef: sliderFrameRef, notifyStarted } = useAutoPauseOutOfView<HTMLDivElement>({
    isActive: (activeNativeVideoActive && !isVideoPaused) || activeEmbedActive,
    onPauseRequired: handlePauseOnScrollOut,
  });

  if (slides.length === 0) return null;

  const activeHeadline = getArticleHeadline(activeSlide, lang);
  const activeSummary = getArticleSummary(activeSlide, lang);
  const activeCategory = categories.find((c) => c.slug === activeSlide.categorySlug);
  const activeCategoryLabel = activeCategory
    ? getCategoryName(activeCategory, lang)
    : activeSlide.categorySlug;

  const formatSlideNumber = (num: number) =>
    new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      minimumIntegerDigits: 2,
    }).format(num);

  const handleTogglePlayPause = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = activeVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (!isMuted) notifyStarted();
      vid.play().catch(() => {});
      setIsVideoPaused(false);
    } else {
      vid.pause();
      setIsVideoPaused(true);
    }
    setVideoLockAuto(true);
  };

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (activeVideoRef.current) {
      activeVideoRef.current.muted = nextMuted;
      if (!nextMuted && activeVideoRef.current.paused) {
        activeVideoRef.current.play().catch(() => {});
        setIsVideoPaused(false);
      }
    }
    if (!nextMuted) {
      notifyStarted();
      setVideoLockAuto(true);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    setIsPaused(true);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartX.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    touchStartX.current = null;
    setIsPaused(false);
    if (startX === null || endX === null) return;
    const delta = startX - endX;
    if (Math.abs(delta) > 40) {
      if (delta > 0) goNext();
      else goPrev();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  };

  return (
    <section
      aria-label={lang === 'bn' ? 'শীর্ষ সংবাদ স্লাইডার' : 'Top News Slider'}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      onKeyDown={handleKeyDown}
      className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
    >
      {/* Primary 4:3 Aspect-Ratio Slider Frame (Supports Images, Uploaded MP4/WebM/MOV Videos & Embeds) */}
      <div
        ref={sliderFrameRef}
        className="lg:col-span-7 relative w-full aspect-[4/3] overflow-hidden rounded-sm bg-[#0B1B36] border border-slate-200 group"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {slides.map((slide, idx) => {
          const isCurrent = idx === activeIndex;
          const slideHeadline = getArticleHeadline(slide, lang);
          const hasImage =
            Boolean(slide.featuredImage && isSafeUrl(slide.featuredImage)) &&
            !failedImages[slide.id];
          const videoSrcInfo = classifyVideoSource(slide.videoUrl);
          const ytPoster = !hasImage ? getVideoPosterThumbnail(slide.videoUrl) : null;
          const showNativeVideo =
            isCurrent && videoSrcInfo.kind === 'native' && !failedVideos[slide.id];
          const showEmbedIframe =
            isCurrent && videoSrcInfo.kind === 'embed' && activeEmbedId === slide.id;

          return (
            <div
              key={slide.id}
              aria-hidden={!isCurrent}
              className={`absolute inset-0 transition-opacity duration-500 ease-out ${
                isCurrent ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
              }`}
            >
              {showEmbedIframe ? (
                <iframe
                  src={`${videoSrcInfo.src}${videoSrcInfo.src.includes('?') ? '&' : '?'}autoplay=1`}
                  title={slideHeadline}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full bg-black"
                />
              ) : showNativeVideo ? (
                <video
                  ref={activeVideoRef}
                  src={activeVideoMedia.resolvedSrc || videoSrcInfo.src}
                  poster={hasImage ? activePosterMedia.resolvedSrc || slide.featuredImage : undefined}
                  muted={isMuted}
                  autoPlay
                  loop
                  playsInline
                  preload="auto"
                  onPlay={() => setIsVideoPaused(false)}
                  onPause={() => setIsVideoPaused(true)}
                  onError={() => {
                    void activeVideoMedia.handleMediaError().then((recovered) => {
                      if (!recovered) {
                        setFailedVideos((prev) => ({
                          ...prev,
                          [slide.id]: true,
                        }));
                      }
                    });
                  }}
                  className="w-full h-full object-cover bg-black"
                />
              ) : (hasImage || ytPoster) ? (
                <HydratedSliderImage
                  src={(hasImage ? slide.featuredImage : ytPoster) || ''}
                  alt={slideHeadline}
                  onExhausted={() =>
                    setFailedImages((prev) => ({
                      ...prev,
                      [slide.id]: true,
                    }))
                  }
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.02]"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0B1B36] via-[#13294B] to-[#1D3B66] flex items-center justify-center p-8">
                  <div className="text-center space-y-2 opacity-85">
                    <div className="font-editorial text-2xl sm:text-3xl font-bold tracking-wide text-amber-200/90">
                      {lang === 'bn' ? settings.brandNameBn : settings.brandNameEn}
                    </div>
                    <div className="text-xs tracking-widest uppercase text-slate-300">
                      {videoSrcInfo.kind !== 'none'
                        ? lang === 'bn'
                          ? 'ভিডিও প্রতিবেদন'
                          : 'Video Report'
                        : lang === 'bn'
                        ? 'সত্যের পথে, সময়ের সাথে'
                        : 'Special Report'}
                    </div>
                  </div>
                </div>
              )}

              {/* Measured Editorial Scrim for >= 4.5:1 text contrast (hidden during active embed playback) */}
              {!showEmbedIframe && (
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/15 pointer-events-none" />
              )}
            </div>
          );
        })}

        {/* Top Bar: Counter + Video Controls */}
        <div className="absolute top-3 left-3 right-3 z-30 flex items-center justify-between pointer-events-none">
          <div className="flex items-center gap-2 pointer-events-auto">
            <span className="bg-black/65 backdrop-blur-xs text-white px-2.5 py-1 text-xs font-medium tabular-nums rounded-sm">
              {formatSlideNumber(activeIndex + 1)} / {formatSlideNumber(slides.length)}
            </span>
            {activeVideoInfo.kind !== 'none' && !failedVideos[activeSlide.id] && (
              <span className="bg-[#B91C1C]/90 text-white px-2 py-1 text-[11px] font-bold uppercase tracking-wide rounded-sm flex items-center gap-1">
                <Play className="w-3 h-3 fill-current" />
                <span>{lang === 'bn' ? 'ভিডিও' : 'Video'}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            {activeNativeVideoActive && (
              <>
                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={
                    isVideoPaused
                      ? lang === 'bn'
                        ? 'ভিডিও চালান'
                        : 'Play video'
                      : lang === 'bn'
                      ? 'ভিডিও থামান'
                      : 'Pause video'
                  }
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/85 text-white flex items-center justify-center transition-colors"
                >
                  {isVideoPaused ? (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  ) : (
                    <Pause className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={
                    isMuted
                      ? lang === 'bn'
                        ? 'শব্দ চালু করুন'
                        : 'Unmute video'
                      : lang === 'bn'
                      ? 'নীরব করুন'
                      : 'Mute video'
                  }
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/85 text-white flex items-center justify-center transition-colors"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </>
            )}

            {activeVideoInfo.kind === 'embed' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!activeEmbedActive) notifyStarted();
                  setActiveEmbedId(activeEmbedActive ? null : activeSlide.id);
                }}
                aria-label={
                  activeEmbedActive
                    ? lang === 'bn'
                      ? 'ভিডিও বন্ধ করুন'
                      : 'Close video'
                    : lang === 'bn'
                    ? 'ভিডিও চালান'
                    : 'Play video'
                }
                className="px-3 h-9 rounded-full bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-semibold flex items-center gap-1.5 shadow transition-colors"
              >
                {activeEmbedActive ? (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'বন্ধ' : 'Close'}</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{lang === 'bn' ? 'ভিডিও দেখুন' : 'Watch'}</span>
                  </>
                )}
              </button>
            )}

            <ArticleShareBar
              slug={activeSlide.slug}
              articleId={activeSlide.id}
              headline={activeHeadline}
              summary={activeSummary}
              variant="minimal"
              dark
            />
          </div>
        </div>

        {/* Center Play Trigger for Embed Videos or Paused/Autoplay-Blocked Native Videos */}
        {((activeVideoInfo.kind === 'embed' && !activeEmbedActive) ||
          (activeNativeVideoActive && isVideoPaused)) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (activeVideoInfo.kind === 'embed') {
                notifyStarted();
                setActiveEmbedId(activeSlide.id);
              } else {
                handleTogglePlayPause(e);
              }
            }}
            aria-label={lang === 'bn' ? 'স্লাইডারে ভিডিও চালান' : 'Play video in slider'}
            className="absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2 z-25 w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#B91C1C]/95 hover:bg-[#B91C1C] text-white flex items-center justify-center shadow-xl transition-transform hover:scale-105"
          >
            <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ml-0.5" />
          </button>
        )}

        {/* Clickable Caption & Headline Overlay (Hidden while iframe embed is actively playing) */}
        {!activeEmbedActive && (
          <button
            type="button"
            onClick={() => onNavigate(`/article/${activeSlide.slug}`)}
            className="absolute inset-x-0 bottom-0 z-20 p-4 sm:p-6 pb-9 sm:pb-10 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-200 mb-1.5 sm:mb-2">
              {activeSlide.isBreaking && (
                <>
                  <span className="font-bold text-red-400 uppercase tracking-wider">
                    {t.breaking}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-semibold text-amber-300 uppercase tracking-wide">
                {activeCategoryLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-slate-300">
                {formatRelativeTime(activeSlide.publishedAt || activeSlide.createdAt, lang)}
              </span>
            </div>

            <h2 className="font-editorial text-xl sm:text-2xl lg:text-[28px] font-bold text-white leading-[1.24] line-clamp-3 group-hover:text-amber-200 transition-colors">
              {activeHeadline}
            </h2>

            {activeSummary && (
              <p className="hidden sm:line-clamp-2 text-sm text-slate-200/90 mt-2 leading-relaxed max-w-2xl">
                {activeSummary}
              </p>
            )}
          </button>
        )}

        {/* Prev / Next Navigation Buttons */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label={lang === 'bn' ? 'পূর্ববর্তী স্লাইড' : 'Previous slide'}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/45 hover:bg-black/75 text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label={lang === 'bn' ? 'পরবর্তী স্লাইড' : 'Next slide'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/45 hover:bg-black/75 text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {/* Bottom Interactive Slide Indicators */}
        {slides.length > 1 && !activeEmbedActive && (
          <div
            role="tablist"
            aria-label={lang === 'bn' ? 'স্লাইড তালিকা' : 'Slide indicators'}
            className="absolute inset-x-0 bottom-3 z-30 flex items-center justify-center gap-1.5 px-4"
          >
            {slides.map((slide, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`${lang === 'bn' ? 'স্লাইড' : 'Slide'} ${idx + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectSlide(idx);
                  }}
                  className="py-1.5 px-0.5 focus:outline-none"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all duration-200 ${
                      isCurrent ? 'w-7 bg-[#B91C1C]' : 'w-2.5 bg-white/55 hover:bg-white/85'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Companion Slide Queue (Syncs with 4:3 Slider) */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col border border-slate-200 rounded-sm bg-white overflow-visible">
        <div className="px-4 py-3 border-b border-slate-200 bg-[#F8FAFC] flex items-center justify-between">
          <h2 className="font-editorial text-base font-bold text-[#0B1B36]">
            {lang === 'bn' ? 'শীর্ষ স্লাইডার সংবাদ' : 'Featured Headlines'}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/category/latest')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline whitespace-nowrap"
          >
            <span>{lang === 'bn' ? 'সর্বশেষ' : 'Latest'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-slate-200 flex flex-col justify-start">
          {slides.map((slide, idx) => {
            const isCurrent = idx === activeIndex;
            const slideHeadline = getArticleHeadline(slide, lang);
            const catObj = categories.find((c) => c.slug === slide.categorySlug);
            const catLabel = catObj ? getCategoryName(catObj, lang) : slide.categorySlug;
            const hasThumb =
              Boolean(slide.featuredImage && isSafeUrl(slide.featuredImage)) &&
              !failedImages[slide.id];
            const vidInfo = classifyVideoSource(slide.videoUrl);
            const queueYtThumb = !hasThumb ? getVideoPosterThumbnail(slide.videoUrl) : null;
            const hasNativeVidThumb =
              !hasThumb && vidInfo.kind === 'native' && !failedVideos[slide.id];

            return (
              <div
                key={slide.id}
                className={`flex-1 flex items-center gap-3 px-4 py-2.5 transition-colors ${
                  isCurrent ? 'bg-[#FDF6F6]' : 'bg-white hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isCurrent) {
                      onNavigate(`/article/${slide.slug}`);
                    } else {
                      selectSlide(idx);
                    }
                  }}
                  className="flex-1 min-w-0 flex items-center gap-3 text-left group"
                >
                  <span
                    className={`font-editorial text-lg font-bold tabular-nums shrink-0 w-6 ${
                      isCurrent ? 'text-[#B91C1C]' : 'text-slate-300 group-hover:text-slate-500'
                    }`}
                  >
                    {formatSlideNumber(idx + 1)}
                  </span>

                  <div className="relative w-16 aspect-[4/3] shrink-0 overflow-hidden rounded-sm bg-[#0B1B36]">
                    {(hasThumb || queueYtThumb) ? (
                      <HydratedSliderImage
                        src={(hasThumb ? slide.featuredImage : queueYtThumb) || ''}
                        alt={slideHeadline}
                        loading="lazy"
                        onExhausted={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [slide.id]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : hasNativeVidThumb ? (
                      <HydratedQueueVideo
                        src={vidInfo.src}
                        onExhausted={() =>
                          setFailedVideos((prev) => ({
                            ...prev,
                            [slide.id]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-amber-200">
                        SR
                      </div>
                    )}
                    {vidInfo.kind !== 'none' && (
                      <span className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-[#B91C1C] text-white flex items-center justify-center">
                        <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C] truncate">
                      {catLabel}
                      {vidInfo.kind !== 'none' ? ` · ${lang === 'bn' ? 'ভিডিও' : 'Video'}` : ''}
                    </div>
                    <h3
                      className={`text-sm leading-snug line-clamp-2 ${
                        isCurrent
                          ? 'font-bold text-[#0B1B36]'
                          : 'font-semibold text-slate-700 group-hover:text-[#0B1B36]'
                      }`}
                    >
                      {slideHeadline}
                    </h3>
                  </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <ArticleShareBar
                    slug={slide.slug}
                    articleId={slide.id}
                    headline={slideHeadline}
                    summary={getArticleSummary(slide, lang)}
                    variant="minimal"
                  />
                  <button
                    type="button"
                    onClick={() => onNavigate(`/article/${slide.slug}`)}
                    aria-label={`${lang === 'bn' ? 'সংবাদ পড়ুন:' : 'Read:'} ${slideHeadline}`}
                    className="p-2 text-slate-400 hover:text-[#B91C1C] shrink-0 rounded transition-colors"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </section>
  );
}
