import { usePortal } from '../context/PortalContext';
import { isSafeUrl, sanitizeAdHtml } from '../lib/sanitize';
import type { AdPosition } from '../types/news';

interface AdSlotProps {
  position: AdPosition;
  className?: string;
}

export function AdSlot({ position, className = '' }: AdSlotProps) {
  const { activeAds, lang } = usePortal();

  // Strictly hide advertisements unless admin has enabled and configured valid code/URL
  const ad = activeAds.find(
    (item) => item.isActive && item.position === position && item.codeOrUrl.trim().length > 0
  );

  if (!ad) return null;

  const label = lang === 'bn' ? 'বিজ্ঞাপন' : 'Advertisement';

  if (ad.provider === 'image_banner' || ad.provider === 'sponsored') {
    if (!isSafeUrl(ad.codeOrUrl)) return null;
    const href = isSafeUrl(ad.targetUrl) ? ad.targetUrl : undefined;
    return (
      <div className={`border border-slate-200 bg-slate-50/70 p-3 text-center ${className}`}>
        <div className="text-[11px] tracking-wider uppercase text-slate-400 mb-2">{label}</div>
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer sponsored" className="block">
            <img
              src={ad.codeOrUrl}
              alt={ad.altText || ad.title}
              referrerPolicy="no-referrer"
              className="mx-auto max-h-72 w-auto object-contain rounded"
            />
          </a>
        ) : (
          <img
            src={ad.codeOrUrl}
            alt={ad.altText || ad.title}
            referrerPolicy="no-referrer"
            className="mx-auto max-h-72 w-auto object-contain rounded"
          />
        )}
      </div>
    );
  }

  // Custom HTML / AdSense / GAM container (sanitized safely)
  const cleanHtml = sanitizeAdHtml(ad.codeOrUrl);
  if (!cleanHtml.trim()) return null;

  return (
    <div className={`border border-slate-200 bg-slate-50/70 p-3 text-center ${className}`}>
      <div className="text-[11px] tracking-wider uppercase text-slate-400 mb-2">{label}</div>
      <div
        className="mx-auto overflow-hidden text-sm text-slate-700"
        dangerouslySetInnerHTML={{ __html: cleanHtml }}
      />
    </div>
  );
}
