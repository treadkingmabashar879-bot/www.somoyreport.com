import { Newspaper } from 'lucide-react';
import { useResolvedMediaSrc } from '../lib/mediaBlobResolver';
import { isSafeUrl } from '../lib/sanitize';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function SafeImage({ src, alt, className = '', fallbackLabel }: SafeImageProps) {
  const safeInput = src && isSafeUrl(src) ? src : '';
  const { resolvedSrc, exhausted, handleMediaError } = useResolvedMediaSrc(safeInput);

  if (!safeInput || exhausted) {
    return (
      <div
        className={`bg-gradient-to-br from-slate-100 via-slate-200 to-slate-100 flex flex-col items-center justify-center text-slate-400 p-4 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Newspaper className="w-8 h-8 mb-2 text-slate-400/80" />
        {fallbackLabel && (
          <span className="text-xs font-medium text-slate-500 text-center line-clamp-2 max-w-[200px]">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        void handleMediaError();
      }}
      className={className}
    />
  );
}
