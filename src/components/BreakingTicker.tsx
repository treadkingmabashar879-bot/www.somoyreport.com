import { usePortal } from '../context/PortalContext';
import { getArticleHeadline, UI_COPY } from '../lib/i18n';
import type { Article } from '../types/news';

interface BreakingTickerProps {
  articles: Article[];
  onNavigate: (path: string) => void;
}

export function BreakingTicker({ articles, onNavigate }: BreakingTickerProps) {
  const { lang, notifications } = usePortal();
  const t = UI_COPY[lang];

  const breakingItems = articles.filter((a) => a.isBreaking);
  const activeAlerts = notifications.filter((n) => n.isActive);

  if (breakingItems.length === 0 && activeAlerts.length === 0) return null;

  const tickerEntries: { id: string; text: string; slug?: string }[] = [
    ...activeAlerts.map((n) => ({
      id: `alert-${n.id}`,
      text: (lang === 'bn' ? n.titleBn || n.titleEn : n.titleEn || n.titleBn) || '',
      slug: n.articleSlug,
    })),
    ...breakingItems.map((a) => ({
      id: `art-${a.id}`,
      text: getArticleHeadline(a, lang),
      slug: a.slug,
    })),
  ].filter((entry) => entry.text.trim().length > 0);

  if (tickerEntries.length === 0) return null;

  const loopItems = tickerEntries.length > 1 ? [...tickerEntries, ...tickerEntries] : tickerEntries;

  return (
    <div className="bg-[#B91C1C] text-white border-b border-red-900/30 no-print">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-10 flex items-center gap-4 overflow-hidden">
        <span className="bg-white text-[#B91C1C] px-2.5 py-0.5 text-[11px] font-bold tracking-wider uppercase rounded-sm shrink-0">
          {t.breaking}
        </span>

        <div className="flex-1 overflow-hidden relative">
          <div className={tickerEntries.length > 1 ? 'animate-ticker gap-8 items-center' : 'flex items-center'}>
            {loopItems.map((item, idx) => (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                onClick={() => item.slug && onNavigate(`/article/${item.slug}`)}
                className="text-sm font-medium text-white hover:underline whitespace-nowrap shrink-0 flex items-center gap-6"
              >
                <span>{item.text}</span>
                {tickerEntries.length > 1 && (
                  <span aria-hidden="true" className="text-red-200/70">·</span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
