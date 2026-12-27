import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { ArrowRight, Camera, Play, TrendingUp } from 'lucide-react';
import { AdSlot } from '../components/AdSlot';
import { ArticleCard } from '../components/ArticleCard';
import { ArticleMediaFrame } from '../components/ArticleMediaFrame';
import { ArticleShareBar } from '../components/ArticleShareBar';
import { BreakingTicker } from '../components/BreakingTicker';
import { EditorialFeedShowcase } from '../components/EditorialFeedShowcase';
import { NewsletterBox } from '../components/NewsletterBox';
import { SafeImage } from '../components/SafeImage';
import { SeoHead } from '../components/SeoHead';
import { TopNewsSlider } from '../components/TopNewsSlider';
import { usePortal } from '../context/PortalContext';
import {
  cacheArticlesToArchive,
  fetchServerArchiveMirror,
  getAllLocalArchivedArticles,
} from '../lib/evergreenArchive';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatRelativeTime, getArticleHeadline, getArticleSummary, getCategoryName, UI_COPY } from '../lib/i18n';
import { DEFAULT_HOMEPAGE_SECTIONS } from '../lib/seedData';
import { EDITORIAL_SLIDER_TAG, selectEditorialSlides } from '../lib/slider';
import type { Article, HomepageSectionConfig } from '../types/news';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { lang, settings, categories, tags } = usePortal();
  const t = UI_COPY[lang];
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchLimit, setFetchLimit] = useState(60);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sliderExtras, setSliderExtras] = useState<Article[]>([]);

  useEffect(() => {
    let active = true;
    const isExpanding = articles.length > 0;
    async function loadPublishedArticles() {
      if (isExpanding) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);

      // Instant hydration from local Evergreen Archive so visitors see the feed immediately
      if (!isExpanding) {
        const localFeed = await getAllLocalArchivedArticles({ statusFilter: 'published' });
        if (active && localFeed.length > 0) {
          setArticles(localFeed.slice(0, fetchLimit));
          setLoading(false);
        }
      }

      try {
        const sliderQ = query(
          collection(db, 'articles'),
          where('status', '==', 'published'),
          where('tags', 'array-contains', EDITORIAL_SLIDER_TAG),
          limit(10)
        );
        const q = query(
          collection(db, 'articles'),
          where('status', '==', 'published'),
          orderBy('publishedAt', 'desc'),
          limit(fetchLimit)
        );
        const [snap, sliderSnap] = await Promise.all([q ? getDocs(q) : Promise.resolve(null), getDocs(sliderQ).catch(() => null)]);
        if (!active) return;
        const rows = snap
          ? snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Article, 'id'>),
            }))
          : [];
        const sliderRows = sliderSnap
          ? sliderSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Article, 'id'>),
            }))
          : [];
        if (rows.length > 0) {
          setArticles(rows);
          void cacheArticlesToArchive([...rows, ...sliderRows], { syncServerMirror: true });
        }
        if (sliderRows.length > 0) {
          setSliderExtras(sliderRows);
        }
      } catch {
        if (!active) return;
        // Fallback query without composite index if index is still building
        try {
          const fallbackQ = query(
            collection(db, 'articles'),
            where('status', '==', 'published'),
            limit(fetchLimit)
          );
          const snap = await getDocs(fallbackQ);
          if (!active) return;
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Article, 'id'>),
          }));
          setArticles(rows);
          void cacheArticlesToArchive(rows, { syncServerMirror: true });
        } catch (fallbackErr) {
          // Seamless Evergreen Auto-Recovery: serve from local IndexedDB / Express Server Archive Mirror
          const [localFeed, serverFeed] = await Promise.all([
            getAllLocalArchivedArticles({ statusFilter: 'published' }),
            fetchServerArchiveMirror({ limit: fetchLimit }),
          ]);
          const recovered = serverFeed.length > 0 ? serverFeed : localFeed;
          if (!active) return;
          if (recovered.length > 0) {
            setArticles(recovered.slice(0, fetchLimit));
            setErrorMsg(null);
          } else {
            try {
              handleFirestoreError(fallbackErr, OperationType.LIST, 'articles');
            } catch (formattedErr) {
              setErrorMsg(formattedErr instanceof Error ? formattedErr.message : 'Unable to load articles.');
            }
          }
        }
      } finally {
        if (active) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    }
    loadPublishedArticles();
    return () => {
      active = false;
    };
  }, [fetchLimit]);

  const sections = useMemo<HomepageSectionConfig[]>(() => {
    const configured = settings.homepageSections?.length
      ? settings.homepageSections
      : DEFAULT_HOMEPAGE_SECTIONS;
    return [...configured].filter((s) => s.enabled).sort((a, b) => a.order - b.order);
  }, [settings.homepageSections]);

  const sliderPool = useMemo(() => {
    const map = new Map<string, Article>();
    sliderExtras.forEach((a) => map.set(a.id, a));
    articles.forEach((a) => {
      if (!map.has(a.id)) map.set(a.id, a);
    });
    return Array.from(map.values());
  }, [articles, sliderExtras]);

  const heroArticle = useMemo(() => {
    const topSliderLead = selectEditorialSlides(sliderPool, 1)[0];
    if (topSliderLead) {
      return (
        articles.find((a) => a.id !== topSliderLead.id && a.homepagePlacement === 'hero') ||
        articles.find((a) => a.id !== topSliderLead.id && a.isFeatured) ||
        articles.find((a) => a.id !== topSliderLead.id) ||
        articles[0]
      );
    }
    return (
      articles.find((a) => a.homepagePlacement === 'hero') ||
      articles.find((a) => a.isFeatured) ||
      articles[0]
    );
  }, [articles, sliderPool]);

  const sideLeadArticles = useMemo(() => {
    const excluded = new Set(heroArticle ? [heroArticle.id] : []);
    const preferred = articles.filter(
      (a) => !excluded.has(a.id) && (a.homepagePlacement === 'lead_side' || a.isFeatured)
    );
    const fill = articles.filter((a) => !excluded.has(a.id) && !preferred.some((p) => p.id === a.id));
    return [...preferred, ...fill].slice(0, 4);
  }, [articles, heroArticle]);

  const mostReadArticles = useMemo(
    () => [...articles].sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0)).slice(0, 6),
    [articles]
  );

  const byCategory = (slugs: string[], count = 4) =>
    articles.filter((a) => slugs.includes(a.categorySlug) || (a.subcategorySlug && slugs.includes(a.subcategorySlug))).slice(0, count);

  const renderSectionHeader = (title: string, targetCategory?: string) => (
    <div className="flex items-center justify-between border-b-2 border-[#0B1B36] pb-2 mb-5">
      <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[#0B1B36]">{title}</h2>
      {targetCategory && (
        <button
          type="button"
          onClick={() => onNavigate(`/category/${targetCategory}`)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline whitespace-nowrap"
        >
          <span>{lang === 'bn' ? 'সব দেখুন' : 'View All'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <div className="bg-white">
      <SeoHead
        title={lang === 'bn' ? settings.brandNameBn : settings.brandNameEn}
        description={settings.seoDescriptionDefault}
        canonicalPath="/"
      />

      {/* Breaking Ticker */}
      {sections.some((s) => s.key === 'breaking_ticker') && (
        <BreakingTicker articles={articles} onNavigate={onNavigate} />
      )}

      <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-10 sm:space-y-12">
        {!loading && !errorMsg && sliderPool.length > 0 && (
          <TopNewsSlider articles={sliderPool} onNavigate={onNavigate} />
        )}

        <AdSlot position="homepage_top" />

        {loading && (
          <div className="space-y-8 animate-pulse">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 aspect-[4/3] bg-slate-200 rounded-sm" />
              <div className="hidden lg:block lg:col-span-5 bg-slate-100 rounded-sm border border-slate-200" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-6 space-y-4">
                <div className="aspect-[16/10] bg-slate-200 rounded" />
                <div className="h-8 bg-slate-200 rounded w-5/6" />
              </div>
              <div className="lg:col-span-3 space-y-4">
                <div className="h-28 bg-slate-200 rounded" />
                <div className="h-28 bg-slate-200 rounded" />
              </div>
              <div className="lg:col-span-3 space-y-4">
                <div className="h-12 bg-slate-200 rounded" />
                <div className="h-12 bg-slate-200 rounded" />
              </div>
            </div>
          </div>
        )}

        {!loading && errorMsg && (
          <div className="border border-red-200 bg-red-50 rounded p-6 text-sm text-red-800">
            {errorMsg}
          </div>
        )}

        {!loading && !errorMsg && articles.length === 0 && (
          <div className="border border-slate-200 bg-slate-50 rounded-md p-10 text-center space-y-4">
            <h1 className="font-editorial text-2xl font-bold text-[#0B1B36]">{t.noArticlesYet}</h1>
            <p className="text-sm text-slate-600 max-w-xl mx-auto">
              {lang === 'bn'
                ? 'সংবাদ কক্ষ থেকে প্রথম প্রতিবেদন প্রকাশ করতে অথবা প্রারম্ভিক ডেটা যুক্ত করতে অ্যাডমিন ড্যাশবোর্ডে প্রবেশ করুন।'
                : 'Sign in to the Editorial Admin Dashboard to initialize the newsroom catalog and publish your first reports.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="px-5 py-2.5 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 transition-colors"
            >
              {t.adminPanel}
            </button>
          </div>
        )}

        {!loading && articles.length > 0 &&
          sections.map((section) => {
            if (section.key === 'breaking_ticker') return null;

            if (section.key === 'hero' && heroArticle) {
              const heroHeadline = getArticleHeadline(heroArticle, lang);
              const heroSummary = getArticleSummary(heroArticle, lang);
              const heroCat = categories.find((c) => c.slug === heroArticle.categorySlug);

              return (
                <section key={section.id} className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-8 border-b border-slate-200">
                  {/* Lead Story (6 cols) */}
                  <div className="lg:col-span-6">
                    <article className="group">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/article/${heroArticle.slug}`)}
                        className="w-full text-left"
                      >
                        <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                          {heroArticle.isBreaking && (
                            <span className="font-bold text-[#B91C1C] uppercase tracking-wider">
                              {t.breaking}
                            </span>
                          )}
                          {heroArticle.isBreaking && <span aria-hidden="true">·</span>}
                          <span className="font-semibold text-[#0B1B36] uppercase tracking-wide">
                            {heroCat ? getCategoryName(heroCat, lang) : heroArticle.categorySlug}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatRelativeTime(heroArticle.publishedAt || heroArticle.createdAt, lang)}
                          </span>
                        </div>

                        <h1 className="font-editorial text-2xl sm:text-4xl font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-[1.2] mb-4">
                          {heroHeadline}
                        </h1>
                      </button>

                      <ArticleMediaFrame
                        article={heroArticle}
                        headline={heroHeadline}
                        categoryLabel={lang === 'bn' ? settings.brandNameBn : settings.brandNameEn}
                        inlinePlayable
                        onFallbackClick={() => onNavigate(`/article/${heroArticle.slug}`)}
                        className="mb-4"
                      />

                      {heroSummary && (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/article/${heroArticle.slug}`)}
                          className="w-full text-left"
                        >
                          <p className="text-base text-slate-600 leading-relaxed mb-3 hover:text-[#0B1B36]">
                            {heroSummary}
                          </p>
                        </button>
                      )}

                      <ArticleShareBar
                        slug={heroArticle.slug}
                        articleId={heroArticle.id}
                        headline={heroHeadline}
                        summary={heroSummary}
                        variant="card"
                        className="mb-4 mt-1"
                      />

                      {/* Al Jazeera-inspired quick live updates / sub-bullets */}
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        {articles
                          .filter((a) => a.id !== heroArticle.id)
                          .slice(0, 3)
                          .map((rel) => (
                            <button
                              key={rel.id}
                              type="button"
                              onClick={() => onNavigate(`/article/${rel.slug}`)}
                              className="w-full text-left flex items-start gap-2.5 text-sm text-[#0B1B36] hover:text-[#B91C1C] transition-colors"
                            >
                              <span className="text-[#B91C1C] font-bold mt-0.5">•</span>
                              <span className="font-medium line-clamp-1">{getArticleHeadline(rel, lang)}</span>
                            </button>
                          ))}
                      </div>
                    </article>
                  </div>

                  {/* Middle Column: Featured Side Stories (3 cols) */}
                  <div className="lg:col-span-3 lg:border-l lg:border-r lg:border-slate-200 lg:px-6 space-y-5">
                    {sideLeadArticles.slice(0, 3).map((item, idx) => (
                      <div key={item.id} className={idx > 0 ? 'pt-4 border-t border-slate-200' : ''}>
                        <ArticleCard article={item} variant="medium" onNavigate={onNavigate} />
                      </div>
                    ))}
                  </div>

                  {/* Right Rail: Must Read + Sidebar Ad (3 cols) */}
                  <div className="lg:col-span-3 space-y-6">
                    <div>
                      <div className="border-b-2 border-[#B91C1C] pb-2 mb-3">
                        <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.mustRead}</h2>
                      </div>
                      <ol className="divide-y divide-slate-200">
                        {mostReadArticles.slice(0, 5).map((item, index) => (
                          <li key={item.id} className="py-3 first:pt-1 flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onNavigate(`/article/${item.slug}`)}
                              className="flex-1 min-w-0 text-left flex items-start gap-3 group"
                            >
                              <span className="font-editorial text-xl font-bold text-slate-300 group-hover:text-[#B91C1C] tabular-nums leading-none mt-0.5">
                                {index + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-[#0B1B36] group-hover:text-[#B91C1C] leading-snug line-clamp-2">
                                  {getArticleHeadline(item, lang)}
                                </div>
                                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                                  {formatRelativeTime(item.publishedAt || item.createdAt, lang)}
                                </div>
                              </div>
                            </button>
                            <ArticleShareBar
                              slug={item.slug}
                              articleId={item.id}
                              headline={getArticleHeadline(item, lang)}
                              variant="minimal"
                            />
                          </li>
                        ))}
                      </ol>
                    </div>

                    <AdSlot position="homepage_sidebar" />
                  </div>
                </section>
              );
            }

            if (section.key === 'latest') {
              const latestItems = articles.slice(0, 8);
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'latest')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {latestItems.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                  <AdSlot position="between_sections" className="mt-8" />
                </section>
              );
            }

            if (section.key === 'bangladesh') {
              const items = byCategory(['bangladesh'], 5);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'bangladesh')}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    <div className="lg:col-span-6">
                      <ArticleCard article={items[0]} variant="hero" onNavigate={onNavigate} />
                    </div>
                    <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
                      {items.slice(1).map((item) => (
                        <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                      ))}
                    </div>
                  </div>
                </section>
              );
            }

            if (section.key === 'international') {
              const items = byCategory(['international'], 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'international')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'politics') {
              const items = byCategory(['politics'], 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'politics')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'business_economy') {
              const items = byCategory(['business', 'economy'], 5);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'business')}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    <div className="lg:col-span-4 space-y-2 border-b lg:border-b-0 lg:border-r border-slate-200 pb-6 lg:pb-0 lg:pr-6">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                        {lang === 'bn' ? 'বাজার ও বাণিজ্য' : 'Markets & Trade Briefs'}
                      </div>
                      {items.map((item) => (
                        <ArticleCard key={item.id} article={item} variant="compact" onNavigate={onNavigate} />
                      ))}
                    </div>
                    <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
                      {items.slice(0, 2).map((item) => (
                        <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                      ))}
                    </div>
                  </div>
                </section>
              );
            }

            if (section.key === 'sports') {
              const items = byCategory(['sports'], 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'sports')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'technology') {
              const items = byCategory(['technology'], 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'technology')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'entertainment') {
              const items = byCategory(['entertainment', 'lifestyle'], 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'entertainment')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'education_health') {
              const items = byCategory(['education', 'health'], 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'health')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="medium" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'opinion') {
              const items = articles.filter((a) => a.categorySlug === 'opinion' || a.formatType === 'opinion').slice(0, 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'opinion')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => (
                      <ArticleCard key={item.id} article={item} variant="opinion" onNavigate={onNavigate} />
                    ))}
                  </div>
                </section>
              );
            }

            if (section.key === 'video') {
              const items = articles
                .filter(
                  (a) =>
                    a.categorySlug === 'video' ||
                    a.formatType === 'video' ||
                    Boolean(a.videoUrl && a.videoUrl.trim())
                )
                .slice(0, 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id} className="bg-[#0B1B36] text-white rounded-md p-6 sm:p-8">
                  <div className="flex items-center justify-between border-b border-slate-700 pb-3 mb-6">
                    <div className="flex items-center gap-2.5">
                      <Play className="w-5 h-5 text-[#B91C1C] fill-current" />
                      <h2 className="font-editorial text-2xl font-bold text-white">
                        {lang === 'bn' ? section.titleBn : section.titleEn}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/category/video')}
                      className="text-xs font-semibold text-amber-300 hover:underline"
                    >
                      {lang === 'bn' ? 'সব ভিডিও' : 'All Videos'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => {
                      const videoSummary = getArticleSummary(item, lang);
                      const openVideoStory = () => onNavigate(`/article/${item.slug}`);
                      return (
                        <article key={item.id} className="group flex flex-col">
                          <button type="button" onClick={openVideoStory} className="w-full text-left">
                            <h3 className="font-editorial text-base font-semibold text-white group-hover:text-amber-300 leading-snug mb-2.5">
                              {getArticleHeadline(item, lang)}
                            </h3>
                          </button>
                          <ArticleMediaFrame
                            article={item}
                            headline={getArticleHeadline(item, lang)}
                            categoryLabel={lang === 'bn' ? 'ভিডিও' : 'Video'}
                            darkSurface
                            inlinePlayable
                            onFallbackClick={openVideoStory}
                            className="mb-2.5"
                          />
                          {videoSummary && (
                            <button type="button" onClick={openVideoStory} className="w-full text-left mb-1">
                              <p className="text-xs text-slate-300 leading-relaxed line-clamp-2 hover:text-white">
                                {videoSummary}
                              </p>
                            </button>
                          )}
                          <ArticleShareBar
                            slug={item.slug}
                            articleId={item.id}
                            headline={getArticleHeadline(item, lang)}
                            summary={videoSummary}
                            variant="card"
                            dark
                            className="mt-auto"
                          />
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            }

            if (section.key === 'gallery') {
              const items = articles
                .filter(
                  (a) =>
                    a.categorySlug === 'gallery' ||
                    a.formatType === 'gallery' ||
                    Boolean(a.galleryImages && a.galleryImages.length > 0)
                )
                .slice(0, 4);
              if (items.length === 0) return null;
              return (
                <section key={section.id}>
                  {renderSectionHeader(lang === 'bn' ? section.titleBn : section.titleEn, 'gallery')}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {items.map((item) => {
                      const gallerySummary = getArticleSummary(item, lang);
                      const galleryHeadline = getArticleHeadline(item, lang);
                      return (
                        <article key={item.id} className="group flex flex-col h-full">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/article/${item.slug}`)}
                            className="w-full text-left flex flex-col flex-1"
                          >
                            <h3 className="font-editorial text-base font-semibold text-[#0B1B36] group-hover:text-[#B91C1C] leading-snug mb-2.5">
                              {galleryHeadline}
                            </h3>
                            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-sm bg-slate-100 mb-2.5">
                              <SafeImage
                                src={item.featuredImage}
                                alt={galleryHeadline}
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                              />
                              <div className="absolute bottom-2.5 right-2.5 px-2 py-1 bg-black/75 text-white text-xs rounded-sm flex items-center gap-1">
                                <Camera className="w-3.5 h-3.5" />
                                <span>{item.galleryImages?.length || 1}</span>
                              </div>
                            </div>
                            {gallerySummary && (
                              <p className="text-xs text-slate-600 leading-relaxed line-clamp-2 mb-1">
                                {gallerySummary}
                              </p>
                            )}
                          </button>
                          <ArticleShareBar
                            slug={item.slug}
                            articleId={item.id}
                            headline={galleryHeadline}
                            summary={gallerySummary}
                            variant="card"
                            className="mt-auto"
                          />
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            }

            if (section.key === 'most_read_trending') {
              return (
                <section key={section.id} className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6 border-t border-slate-200">
                  <div className="lg:col-span-8">
                    {renderSectionHeader(t.mustRead)}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
                      {mostReadArticles.map((item, idx) => (
                        <div key={item.id} className="py-3 border-b border-slate-200 flex flex-col justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/article/${item.slug}`)}
                            className="w-full text-left flex items-start gap-3 group"
                          >
                            <span className="font-editorial text-2xl font-bold text-slate-300 group-hover:text-[#B91C1C] tabular-nums leading-none">
                              {idx + 1}
                            </span>
                            <div>
                              <h3 className="font-semibold text-sm text-[#0B1B36] group-hover:text-[#B91C1C] leading-snug">
                                {getArticleHeadline(item, lang)}
                              </h3>
                              <span className="text-xs text-slate-500 tabular-nums">
                                {item.viewsCount || 0} {lang === 'bn' ? 'বার পঠিত' : 'reads'}
                              </span>
                            </div>
                          </button>
                          <ArticleShareBar
                            slug={item.slug}
                            articleId={item.id}
                            headline={getArticleHeadline(item, lang)}
                            variant="card"
                            className="mt-1 pt-2"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-4">
                    <div className="border-b-2 border-[#0B1B36] pb-2 mb-5 flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#B91C1C]" />
                      <h2 className="font-editorial text-xl font-bold text-[#0B1B36]">{t.trendingTopics}</h2>
                    </div>
                    <div className="divide-y divide-slate-200">
                      {tags.map((tag) => (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => onNavigate(`/search?tag=${encodeURIComponent(tag.slug)}`)}
                          className="w-full py-2.5 text-left flex items-center justify-between text-sm font-medium text-slate-700 hover:text-[#B91C1C] transition-colors"
                        >
                          <span>#{lang === 'bn' ? tag.nameBn : tag.nameEn}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              );
            }

            if (section.key === 'newsletter') {
              return <NewsletterBox key={section.id} />;
            }

            return null;
          })}

        {!loading && !errorMsg && articles.length > 0 && (
          <EditorialFeedShowcase
            articles={articles}
            onNavigate={onNavigate}
            hasMoreServer={articles.length >= fetchLimit && fetchLimit < 150}
            loadingMore={loadingMore}
            onLoadMoreServer={() => setFetchLimit((prev) => Math.min(prev + 40, 150))}
          />
        )}
      </main>
    </div>
  );
}
