import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Film, Play } from 'lucide-react';
import { useAutoPauseOutOfView } from '../hooks/useAutoPauseOutOfView';
import { useResolvedMediaSrc } from '../lib/mediaBlobResolver';
import { isSafeUrl } from '../lib/sanitize';
import {
  classifyVideoSource,
  getVideoPosterThumbnail,
  withVideoPreviewFrame,
} from '../lib/videoUtils';
import type { Article } from '../types/news';
import { SafeImage } from './SafeImage';

interface ArticleMediaFrameProps {
  article: Article;
  headline: string;
  categoryLabel?: string;
  aspectClass?: string;
  inlinePlayable?: boolean;
  darkSurface?: boolean;
  onFallbackClick?: () => void;
  className?: string;
}

export function ArticleMediaFrame({
  article,
  headline,
  categoryLabel,
  aspectClass = 'aspect-[16/10]',
  inlinePlayable = false,
  darkSurface = false,
  onFallbackClick,
  className = '',
}: ArticleMediaFrameProps) {
  const [videoFailed, setVideoFailed] = useState(false);
  const [nativePlaying, setNativePlaying] = useState(false);
  const [hasStartedOnce, setHasStartedOnce] = useState(false);
  const [embedActive, setEmbedActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handlePauseOnScrollOut = useCallback(() => {
    const el = videoRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    setNativePlaying(false);
    setEmbedActive(false);
  }, []);

  const { containerRef, notifyStarted } = useAutoPauseOutOfView<HTMLDivElement>({
    isActive: nativePlaying || embedActive,
    onPauseRequired: handlePauseOnScrollOut,
  });

  const hasImage = Boolean(article.featuredImage && isSafeUrl(article.featuredImage));
  const vidSource = classifyVideoSource(article.videoUrl);
  const ytThumb = getVideoPosterThumbnail(article.videoUrl);
  const isVideoItem = article.formatType === 'video' || vidSource.kind !== 'none';

  const videoMedia = useResolvedMediaSrc(vidSource.kind === 'native' ? vidSource.src : null);
  const posterMedia = useResolvedMediaSrc(hasImage ? article.featuredImage : null);

  useEffect(() => {
    setVideoFailed(false);
    setNativePlaying(false);
    setHasStartedOnce(false);
  }, [article.id, article.videoUrl]);

  const handleStartNativePlayback = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = videoRef.current;
    setHasStartedOnce(true);
    setNativePlaying(true);
    notifyStarted();
    if (el) {
      el.muted = false;
      try {
        if (el.currentTime < 0.25) el.currentTime = 0;
      } catch {
        // ignore seek guard
      }
      void el.play().catch(() => {
        el.muted = true;
        void el.play().catch(() => {});
      });
    }
  };

  // Inline click-to-play for native MP4/WebM/MOV videos (shows actual video scene before click, plays on click)
  if (inlinePlayable && vidSource.kind === 'native' && !videoFailed) {
    return (
      <div
        ref={containerRef}
        className={`relative ${aspectClass} w-full overflow-hidden rounded-sm bg-slate-900 ${className}`}
      >
        <video
          ref={videoRef}
          src={
            hasStartedOnce || nativePlaying
              ? videoMedia.resolvedSrc
              : withVideoPreviewFrame(videoMedia.resolvedSrc)
          }
          poster={hasImage ? posterMedia.resolvedSrc : undefined}
          muted={!nativePlaying}
          controls={nativePlaying}
          playsInline
          preload="auto"
          onPlay={() => {
            setHasStartedOnce(true);
            setNativePlaying(true);
            notifyStarted();
          }}
          onLoadedMetadata={(e) => {
            if (!nativePlaying && !hasStartedOnce && e.currentTarget.currentTime === 0) {
              try {
                e.currentTarget.currentTime = 0.15;
              } catch {
                // ignore seek error on partial streams
              }
            }
          }}
          onError={() => {
            void videoMedia.handleMediaError().then((recovered) => {
              if (!recovered) {
                setNativePlaying(false);
                setVideoFailed(true);
              }
            });
          }}
          className="w-full h-full object-cover bg-slate-900"
        />

        {!nativePlaying && (
          <button
            type="button"
            onClick={handleStartNativePlayback}
            aria-label={headline}
            className="absolute inset-0 bg-black/15 hover:bg-black/25 transition-colors flex items-center justify-center group/vid"
          >
            <span className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-[#B91C1C] text-white flex items-center justify-center shadow-lg group-hover/vid:scale-105 transition-transform">
              <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
            </span>
          </button>
        )}
      </div>
    );
  }

  // Inline click-to-play for YouTube / Facebook / Vimeo embeds
  if (inlinePlayable && vidSource.kind === 'embed') {
    if (embedActive) {
      return (
        <div
          ref={containerRef}
          className={`relative ${aspectClass} w-full overflow-hidden rounded-sm bg-black ${className}`}
        >
          <iframe
            src={`${vidSource.src}${vidSource.src.includes('?') ? '&' : '?'}autoplay=1`}
            title={headline}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            className="w-full h-full bg-black"
          />
        </div>
      );
    }

    const posterSrc = hasImage ? article.featuredImage : ytThumb || '';
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          notifyStarted();
          setEmbedActive(true);
        }}
        aria-label={headline}
        className={`relative ${aspectClass} w-full overflow-hidden rounded-sm bg-[#0B1B36] block text-left group/vid ${className}`}
      >
        {posterSrc ? (
          <SafeImage
            src={posterSrc}
            alt={headline}
            fallbackLabel={categoryLabel}
            className="w-full h-full object-cover group-hover/vid:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#0B1B36] to-[#1E3A5F] text-slate-300 gap-2">
            <Film className="w-7 h-7 opacity-60" />
          </div>
        )}
        <div className="absolute inset-0 bg-black/20 group-hover/vid:bg-black/30 transition-colors flex items-center justify-center">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-[#B91C1C] text-white flex items-center justify-center shadow-lg group-hover/vid:scale-105 transition-transform">
            <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
          </div>
        </div>
      </button>
    );
  }

  // Fallback or static preview frame
  const canRenderVideoElement = vidSource.kind === 'native' && !videoFailed;
  const hasVisualPreview = hasImage || canRenderVideoElement || Boolean(ytThumb);

  const renderPreviewContent = () => {
    if (hasImage) {
      return (
        <SafeImage
          src={article.featuredImage}
          alt={headline}
          fallbackLabel={categoryLabel}
          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
        />
      );
    }

    if (canRenderVideoElement) {
      return (
        <video
          src={withVideoPreviewFrame(videoMedia.resolvedSrc)}
          muted
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => {
            if (e.currentTarget.currentTime === 0) {
              try {
                e.currentTarget.currentTime = 0.15;
              } catch {
                // ignore
              }
            }
          }}
          onError={() => {
            void videoMedia.handleMediaError().then((recovered) => {
              if (!recovered) setVideoFailed(true);
            });
          }}
          className="w-full h-full object-cover bg-slate-900 group-hover:scale-[1.02] transition-transform duration-200"
        />
      );
    }

    if (ytThumb) {
      return (
        <SafeImage
          src={ytThumb}
          alt={headline}
          fallbackLabel={categoryLabel}
          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
        />
      );
    }

    if (isVideoItem) {
      return (
        <div className="w-full h-full bg-gradient-to-br from-[#0B1B36] via-[#13294B] to-[#1D3B66] flex flex-col items-center justify-center text-slate-200 gap-2 p-3">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-[#B91C1C] text-white flex items-center justify-center shadow-lg">
            <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
          </div>
          <span className="text-[11px] sm:text-xs font-medium tracking-wide text-slate-300 text-center line-clamp-1">
            {categoryLabel || 'Video'}
          </span>
        </div>
      );
    }

    return (
      <SafeImage
        src={article.featuredImage}
        alt={headline}
        fallbackLabel={categoryLabel}
        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
      />
    );
  };

  // Never render a second Play circle when renderPreviewContent already rendered the centered fallback badge
  const showPlayBadge = isVideoItem && hasVisualPreview;

  const frameBody = (
    <div
      className={`relative ${aspectClass} w-full overflow-hidden rounded-sm ${
        darkSurface || isVideoItem ? 'bg-[#0B1B36]' : 'bg-slate-100'
      } ${className}`}
    >
      {renderPreviewContent()}

      {showPlayBadge && (
        <div
          className={`absolute pointer-events-none ${
            darkSurface || inlinePlayable
              ? 'inset-0 bg-black/20 flex items-center justify-center'
              : 'bottom-2.5 left-2.5 w-9 h-9 rounded-full bg-[#B91C1C] text-white flex items-center justify-center shadow-md'
          }`}
        >
          {darkSurface || inlinePlayable ? (
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-[#B91C1C] text-white flex items-center justify-center shadow-lg">
              <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
            </div>
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </div>
      )}

      {article.formatType === 'gallery' && (
        <div className="absolute bottom-2.5 left-2.5 px-2 py-1 rounded-sm bg-black/75 text-white text-[11px] flex items-center gap-1">
          <Camera className="w-3.5 h-3.5" />
          <span>{article.galleryImages?.length || 1}</span>
        </div>
      )}
    </div>
  );

  if (onFallbackClick) {
    return (
      <button
        type="button"
        onClick={onFallbackClick}
        aria-label={headline}
        className="w-full block text-left group"
      >
        {frameBody}
      </button>
    );
  }

  return frameBody;
}
