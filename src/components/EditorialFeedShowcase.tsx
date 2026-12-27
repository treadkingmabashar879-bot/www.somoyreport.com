import { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, Clock } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  formatRelativeTime,
  getArticleHeadline,
  getArticleSummary,
  getCategoryName,
  UI_COPY,
} from '../lib/i18n';
import type { Article } from '../types/news';
import { ArticleMediaFrame } from './ArticleMediaFrame';
import { ArticleShareBar } from './ArticleShareBar';

interface EditorialFeedShowcaseProps {
  articles: Article[];
  onNavigate: (path: string) => void;
  hasMoreServer?: boolean;
  loadingMore?: boolean;
  onLoadMoreServer?: () => void;
}

const FILTER_SLUGS = [
  { slug: 'all', labelBn: 'সব খবর', labelEn: 'All Stories' },
  { slug: 'bangladesh', labelBn: 'বাংলাদেশ', labelEn: 'Bangladesh' },
  { slug: 'politics', labelBn: 'রাজনীতি', labelEn: 'Politics' },
  { slug: 'international', labelBn: 'বিশ্ব', labelEn: 'World' },
  { slug: 'economy', labelBn: 'অর্থনীতি', labelEn: 'Economy' },
  { slug: 'sports', labelBn: 'খেলা', labelEn: 'Sports' },
  { slug: 'technology', labelBn: 'প্রযুক্তি', labelEn: 'Technology' },
];

export function EditorialFeedShowcase({
  articles,
  onNavigate,
  hasMoreServer = false,
  loadingMore = false,
  onLoadMoreServer,
}: EditorialFeedShowcaseProps) {
  const { lang, categories } = usePortal();
  const t = UI_COPY[lang];
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [extraBatchCount, setExtraBatchCount] = useState(1);

  const getCatLabel = (slug: string) => {
    const found = categories.find((c) => c.slug === slug);
    return found ? getCategoryName(found, lang) : slug;
  };

  // Base pool preserves existing top sections above; shows fresh deeper stream first
  const filteredArticles = useMemo(() => {
    if (activeFilter === 'all') {
      return articles.length > 10 ? articles.slice(4) : articles;
    }
    if (activeFilter === 'economy') {
      return articles.filter(
        (a) => a.categorySlug === 'economy' || a.categorySlug === 'business'
      );
    }
    return articles.filter(
      (a) => a.categorySlug === activeFilter || a.subcategorySlug === activeFilter
    );
  }, [articles, activeFilter]);

  const maxVisible = extraBatchCount * 10;
  const visiblePool = filteredArticles.slice(0, maxVisible);

  // Split visible items into diverse editorial layout patterns matching classic Bengali broadsheet rhythm
  const horizontalBriefs = visiblePool.slice(0, 2);
  const dualSplitPair = visiblePool.slice(2, 4);
  const spotlightLead = visiblePool[4];
  const trioGridItems = visiblePool.slice(5, 8);
  const lowerFeedRows = visiblePool.slice(8);

  const hasMoreLocal = visiblePool.length < filteredArticles.length;

  const handleLoadMore = () => {
    setExtraBatchCount((prev) => prev + 1);
    if (!hasMoreLocal && hasMoreServer && onLoadMoreServer) {
      onLoadMoreServer();
    }
  };

  if (articles.length === 0) return null;

  return (
    <section
      aria-label={lang === 'bn' ? 'বিশেষ সংবাদ প্রবাহ' : 'Extended Editorial Digest'}
      className="pt-8 border-t-2 border-[#0B1B36] space-y-8"
    >
      {/* Section Header + Interactive Category Segmented Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[#0B1B36]">
            {lang === 'bn' ? 'সংবাদ প্রবাহ ও বিশেষ আয়োজন' : 'Extended News Digest'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'bn'
              ? 'জাতীয়, আন্তর্জাতিক ও বিশ্লেষণমূলক প্রতিবেদন এক নজরে'
              : 'Curated multi-format national, global, and feature dispatches'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={lang === 'bn' ? 'সংবাদ বিভাগ বাছাই' : 'Filter digest'}
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
        >
          {FILTER_SLUGS.map((tab) => {
            const active = activeFilter === tab.slug;
            return (
              <button
                key={tab.slug}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveFilter(tab.slug);
                  setExtraBatchCount(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#0B1B36] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {lang === 'bn' ? tab.labelBn : tab.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {visiblePool.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 border border-slate-200 bg-slate-50 rounded-sm">
          {t.noArticlesYet}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Feature 1: Classic Bengali Broadsheet Split Rows (Headline + Summary Left, Media Right) */}
          {horizontalBriefs.length > 0 && (
            <div className="divide-y divide-slate-200">
              {horizontalBriefs.map((item) => {
                const headline = getArticleHeadline(item, lang);
                const summary = getArticleSummary(item, lang);
                const relTime = formatRelativeTime(item.publishedAt || item.createdAt, lang);
                const catLabel = getCatLabel(item.categorySlug);
                const openStory = () => onNavigate(`/article/${item.slug}`);

                return (
                  <article key={item.id} className="py-5 first:pt-0 space-y-2.5">
                    <div className="flex items-start justify-between gap-4 sm:gap-6">
                      <button
                        type="button"
                        onClick={openStory}
                        className="flex-1 min-w-0 text-left group space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C]">
                          <span>{catLabel}</span>
                          {item.isBreaking && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="uppercase tracking-wide">{t.breaking}</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-editorial text-lg sm:text-xl font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug">
                          {headline}
                        </h3>
                      </button>

                      <div className="w-32 sm:w-48 md:w-56 shrink-0">
                        <ArticleMediaFrame
                          article={item}
                          headline={headline}
                          categoryLabel={catLabel}
                          aspectClass="aspect-[16/10]"
                          inlinePlayable
                          onFallbackClick={openStory}
                        />
                      </div>
                    </div>

                    {(summary || relTime || item.readingTime) && (
                      <button type="button" onClick={openStory} className="w-full text-left space-y-2 group">
                        {summary && (
                          <p className="text-sm text-slate-600 leading-relaxed line-clamp-2 sm:line-clamp-3 group-hover:text-[#0B1B36]">
                            {summary}
                          </p>
                        )}

                        <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                          {relTime && <span>{relTime}</span>}
                          {item.readingTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {item.readingTime} {t.minRead}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    )}

                    <ArticleShareBar
                      slug={item.slug}
                      articleId={item.id}
                      headline={headline}
                      summary={summary}
                      variant="card"
                      className="mt-2 pt-2"
                    />
                  </article>
                );
              })}
            </div>
          )}

          {/* Feature 2: 2-Column Editorial Divider Pair (Headline Above Media, Details Below) */}
          {dualSplitPair.length > 0 && (
            <div className="pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 gap-y-6 sm:gap-y-0">
              {dualSplitPair.map((item, idx) => {
                const headline = getArticleHeadline(item, lang);
                const summary = getArticleSummary(item, lang);
                const relTime = formatRelativeTime(item.publishedAt || item.createdAt, lang);
                const catLabel = getCatLabel(item.categorySlug);
                const openStory = () => onNavigate(`/article/${item.slug}`);

                return (
                  <article
                    key={item.id}
                    className={`flex flex-col h-full ${
                      idx === 0 ? 'sm:pr-6 pb-6 sm:pb-0' : 'pt-6 sm:pt-0 sm:pl-6'
                    }`}
                  >
                    <button type="button" onClick={openStory} className="w-full text-left group">
                      <div className="flex items-center gap-1.5 text-xs mb-1.5">
                        <span className="font-semibold text-[#B91C1C]">{catLabel}</span>
                        {relTime && (
                          <>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <span className="text-slate-500 tabular-nums">{relTime}</span>
                          </>
                        )}
                      </div>

                      <h3 className="font-editorial text-lg font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug mb-3">
                        {headline}
                      </h3>
                    </button>

                    <ArticleMediaFrame
                      article={item}
                      headline={headline}
                      categoryLabel={catLabel}
                      inlinePlayable
                      onFallbackClick={openStory}
                      className="mb-3"
                    />

                    {summary && (
                      <button type="button" onClick={openStory} className="w-full text-left mb-1 group">
                        <p className="text-sm text-slate-600 leading-relaxed line-clamp-2 group-hover:text-[#0B1B36]">
                          {summary}
                        </p>
                      </button>
                    )}

                    <ArticleShareBar
                      slug={item.slug}
                      articleId={item.id}
                      headline={headline}
                      summary={summary}
                      variant="card"
                      className="mt-auto"
                    />
                  </article>
                );
              })}
            </div>
          )}

          {/* Feature 3: Spotlight Feature Card (Wide Editorial Canvas with Clean Surface Contrast) */}
          {spotlightLead && (
            <div className="bg-[#F7F8FA] border border-slate-200 rounded-sm p-5 sm:p-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-6 space-y-3">
                  <button
                    type="button"
                    onClick={() => onNavigate(`/article/${spotlightLead.slug}`)}
                    className="w-full text-left group space-y-2.5"
                  >
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#B91C1C] uppercase tracking-wide">
                        {getCatLabel(spotlightLead.categorySlug)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{lang === 'bn' ? 'বিশেষ প্রতিবেদন' : 'Special Feature'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatRelativeTime(spotlightLead.publishedAt || spotlightLead.createdAt, lang)}
                      </span>
                    </div>

                    <h3 className="font-editorial text-xl sm:text-2xl font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug">
                      {getArticleHeadline(spotlightLead, lang)}
                    </h3>

                    {getArticleSummary(spotlightLead, lang) && (
                      <p className="text-sm text-slate-600 leading-relaxed line-clamp-3">
                        {getArticleSummary(spotlightLead, lang)}
                      </p>
                    )}

                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1B36] group-hover:text-[#B91C1C] pt-1">
                      <span>{t.readMore}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>

                  <ArticleShareBar
                    slug={spotlightLead.slug}
                    articleId={spotlightLead.id}
                    headline={getArticleHeadline(spotlightLead, lang)}
                    summary={getArticleSummary(spotlightLead, lang)}
                    variant="card"
                    className="border-slate-200/80"
                  />
                </div>

                <div className="lg:col-span-6">
                  <ArticleMediaFrame
                    article={spotlightLead}
                    headline={getArticleHeadline(spotlightLead, lang)}
                    categoryLabel={getCatLabel(spotlightLead.categorySlug)}
                    aspectClass="aspect-[16/10]"
                    inlinePlayable
                    onFallbackClick={() => onNavigate(`/article/${spotlightLead.slug}`)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Feature 4: 3-Column Feature Trio */}
          {trioGridItems.length > 0 && (
            <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-6">
              {trioGridItems.map((item) => {
                const headline = getArticleHeadline(item, lang);
                const summary = getArticleSummary(item, lang);
                const catLabel = getCatLabel(item.categorySlug);
                const relTime = formatRelativeTime(item.publishedAt || item.createdAt, lang);
                const openStory = () => onNavigate(`/article/${item.slug}`);

                return (
                  <article key={item.id} className="group flex flex-col h-full">
                    <button type="button" onClick={openStory} className="w-full text-left">
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1.5">
                        <span className="font-semibold text-[#B91C1C]">{catLabel}</span>
                        {relTime && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{relTime}</span>
                          </>
                        )}
                      </div>

                      <h3 className="font-editorial text-base sm:text-lg font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug mb-2.5">
                        {headline}
                      </h3>
                    </button>

                    <ArticleMediaFrame
                      article={item}
                      headline={headline}
                      categoryLabel={catLabel}
                      inlinePlayable
                      onFallbackClick={openStory}
                      className="mb-2.5"
                    />

                    {summary && (
                      <button type="button" onClick={openStory} className="w-full text-left mb-1">
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-2 group-hover:text-[#0B1B36]">
                          {summary}
                        </p>
                      </button>
                    )}

                    <ArticleShareBar
                      slug={item.slug}
                      articleId={item.id}
                      headline={headline}
                      summary={summary}
                      variant="card"
                      className="mt-auto"
                    />
                  </article>
                );
              })}
            </div>
          )}

          {/* Feature 5: Additional Paginated Horizontal Split News Rows */}
          {lowerFeedRows.length > 0 && (
            <div className="pt-4 border-t border-slate-200 divide-y divide-slate-200">
              {lowerFeedRows.map((item) => {
                const headline = getArticleHeadline(item, lang);
                const summary = getArticleSummary(item, lang);
                const catLabel = getCatLabel(item.categorySlug);
                const relTime = formatRelativeTime(item.publishedAt || item.createdAt, lang);
                const openStory = () => onNavigate(`/article/${item.slug}`);

                return (
                  <article key={item.id} className="py-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-4 sm:gap-6">
                      <button type="button" onClick={openStory} className="flex-1 min-w-0 text-left group space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-semibold text-[#B91C1C]">{catLabel}</span>
                          {relTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{relTime}</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-editorial text-base sm:text-lg font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug">
                          {headline}
                        </h3>
                        {summary && (
                          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-2">
                            {summary}
                          </p>
                        )}
                      </button>

                      <div className="w-28 sm:w-40 shrink-0">
                        <ArticleMediaFrame
                          article={item}
                          headline={headline}
                          categoryLabel={catLabel}
                          aspectClass="aspect-[16/10]"
                          inlinePlayable
                          onFallbackClick={openStory}
                        />
                      </div>
                    </div>

                    <ArticleShareBar
                      slug={item.slug}
                      articleId={item.id}
                      headline={headline}
                      summary={summary}
                      variant="card"
                      className="mt-1 pt-2"
                    />
                  </article>
                );
              })}
            </div>
          )}

          {/* Load More Control */}
          {(hasMoreLocal || hasMoreServer) && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="px-6 py-2.5 text-xs sm:text-sm font-semibold border border-[#0B1B36] text-[#0B1B36] rounded-sm hover:bg-[#0B1B36] hover:text-white transition-colors inline-flex items-center gap-2 disabled:opacity-50"
              >
                <span>
                  {loadingMore
                    ? lang === 'bn'
                      ? 'লোড হচ্ছে...'
                      : 'Loading...'
                    : lang === 'bn'
                    ? 'আরও সংবাদ দেখুন'
                    : 'Load More News'}
                </span>
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
