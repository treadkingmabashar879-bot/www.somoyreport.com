import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { AdSlot } from '../components/AdSlot';
import { ArticleCard } from '../components/ArticleCard';
import { SafeImage } from '../components/SafeImage';
import { SeoHead } from '../components/SeoHead';
import { usePortal } from '../context/PortalContext';
import {
  articleMatchesSectionSlug,
  getArticleTimestampMs,
  getQuerySlugsForSection,
  LATEST_VIRTUAL_CATEGORY,
} from '../lib/categories';
import {
  cacheArticlesToArchive,
  fetchServerArchiveMirror,
  queryLocalArchiveArticles,
} from '../lib/evergreenArchive';
import { db } from '../lib/firebase';
import { getCategoryName, UI_COPY } from '../lib/i18n';
import type { Article } from '../types/news';

interface CategoryPageProps {
  slug: string;
  onNavigate: (path: string) => void;
}

export function CategoryPage({ slug, onNavigate }: CategoryPageProps) {
  const { lang, categories } = usePortal();
  const t = UI_COPY[lang];
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMoreRemote, setLoadingMoreRemote] = useState(false);
  const [hasMoreRemote, setHasMoreRemote] = useState(true);
  const [visibleCount, setVisibleCount] = useState(12);
  const [subFilter, setSubFilter] = useState<string>('all');
  const lastCatCursorRef = useRef<QueryDocumentSnapshot | null>(null);

  const normalizedSlug = slug.toLowerCase().trim();
  const category =
    normalizedSlug === 'latest'
      ? LATEST_VIRTUAL_CATEGORY
      : categories.find((c) => c.slug === normalizedSlug) ||
        (normalizedSlug === 'world' ? categories.find((c) => c.slug === 'international') : undefined) ||
        (normalizedSlug === 'photos' ? categories.find((c) => c.slug === 'gallery') : undefined);

  const subcategories = useMemo(
    () => (category ? categories.filter((c) => c.parentId === category.id) : []),
    [categories, category]
  );

  useEffect(() => {
    setSubFilter('all');
    setVisibleCount(12);
    lastCatCursorRef.current = null;
    setHasMoreRemote(true);
    let active = true;

    async function loadSectionArticles() {
      setLoading(true);
      const localMatches = (await queryLocalArchiveArticles({ statusFilter: 'published' })).filter((art) =>
        articleMatchesSectionSlug(art, normalizedSlug)
      );
      if (active && localMatches.length > 0) {
        setArticles(localMatches.sort((a, b) => getArticleTimestampMs(b) - getArticleTimestampMs(a)));
        setLoading(false);
      }

      try {
        const directSlugs = getQuerySlugsForSection(normalizedSlug);

        // Fetch recent published pool so cross-category/format/latest/subcategory stories auto-collect immediately
        const recentPoolPromise = getDocs(
          query(
            collection(db, 'articles'),
            where('status', '==', 'published'),
            orderBy('publishedAt', 'desc'),
            limit(80)
          )
        ).catch(() =>
          getDocs(query(collection(db, 'articles'), where('status', '==', 'published'), limit(80)))
        );

        // Also run a direct categorySlug filter query (unless 'latest') so older stories in that category never miss
        const directCatPromise =
          normalizedSlug === 'latest'
            ? Promise.resolve(null)
            : getDocs(
                query(
                  collection(db, 'articles'),
                  where('status', '==', 'published'),
                  where('categorySlug', 'in', directSlugs),
                  orderBy('publishedAt', 'desc'),
                  limit(60)
                )
              ).catch(() =>
                getDocs(
                  query(
                    collection(db, 'articles'),
                    where('status', '==', 'published'),
                    where('categorySlug', 'in', directSlugs),
                    limit(60)
                  )
                ).catch(() => null)
              );

        const [recentSnap, directSnap] = await Promise.all([recentPoolPromise, directCatPromise]);
        if (!active) return;

        if (directSnap && directSnap.docs.length > 0) {
          lastCatCursorRef.current = directSnap.docs[directSnap.docs.length - 1];
          setHasMoreRemote(directSnap.docs.length >= 60);
        } else if (recentSnap.docs.length > 0) {
          lastCatCursorRef.current = recentSnap.docs[recentSnap.docs.length - 1];
          setHasMoreRemote(recentSnap.docs.length >= 80);
        } else {
          setHasMoreRemote(false);
        }

        const merged = new Map<string, Article>();
        for (const a of localMatches) {
          merged.set(a.id, a);
        }
        for (const snap of [directSnap, recentSnap]) {
          if (!snap) continue;
          for (const d of snap.docs) {
            merged.set(d.id, { id: d.id, ...(d.data() as Omit<Article, 'id'>) });
          }
        }

        const allFetched = Array.from(merged.values());
        void cacheArticlesToArchive(allFetched, { syncServerMirror: true });

        const matched = allFetched
          .filter((art) => articleMatchesSectionSlug(art, normalizedSlug))
          .sort((a, b) => getArticleTimestampMs(b) - getArticleTimestampMs(a));

        setArticles(matched);
      } catch {
        if (!active) return;
        const serverFallback = (
          await fetchServerArchiveMirror({
            category: normalizedSlug === 'latest' ? 'all' : normalizedSlug,
            limit: 120,
          })
        )
          .filter((art) => articleMatchesSectionSlug(art, normalizedSlug))
          .sort((a, b) => getArticleTimestampMs(b) - getArticleTimestampMs(a));

        if (serverFallback.length > 0) {
          setArticles(serverFallback);
        } else if (localMatches.length === 0) {
          setArticles([]);
        }
        setHasMoreRemote(false);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSectionArticles();
    return () => {
      active = false;
    };
  }, [normalizedSlug]);

  const handleLoadOlderCategoryArchive = async () => {
    if (!lastCatCursorRef.current || loadingMoreRemote) return;
    setLoadingMoreRemote(true);
    try {
      const directSlugs = getQuerySlugsForSection(normalizedSlug);
      const q =
        normalizedSlug === 'latest'
          ? query(
              collection(db, 'articles'),
              where('status', '==', 'published'),
              orderBy('publishedAt', 'desc'),
              startAfter(lastCatCursorRef.current),
              limit(60)
            )
          : query(
              collection(db, 'articles'),
              where('status', '==', 'published'),
              where('categorySlug', 'in', directSlugs),
              orderBy('publishedAt', 'desc'),
              startAfter(lastCatCursorRef.current),
              limit(60)
            );

      const snap = await getDocs(q);
      const nextRows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) }));
      lastCatCursorRef.current = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      setHasMoreRemote(snap.docs.length >= 60);

      if (nextRows.length > 0) {
        void cacheArticlesToArchive(nextRows, { syncServerMirror: true });
        setArticles((prev) => {
          const map = new Map<string, Article>(prev.map((p) => [p.id, p]));
          nextRows.forEach((r) => {
            if (articleMatchesSectionSlug(r, normalizedSlug)) map.set(r.id, r);
          });
          return Array.from(map.values()).sort(
            (a, b) => getArticleTimestampMs(b) - getArticleTimestampMs(a)
          );
        });
        setVisibleCount((prev) => prev + nextRows.length);
      }
    } catch {
      setHasMoreRemote(false);
    } finally {
      setLoadingMoreRemote(false);
    }
  };

  const filtered = useMemo(() => {
    if (subFilter === 'all') return articles;
    return articles.filter((a) => a.subcategorySlug === subFilter);
  }, [articles, subFilter]);

  const title = category
    ? lang === 'bn'
      ? category.nameBn || category.nameEn
      : category.nameEn || category.nameBn
    : slug;
  const description = category
    ? lang === 'bn'
      ? category.descriptionBn || category.descriptionEn
      : category.descriptionEn || category.descriptionBn
    : '';

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8">
      <SeoHead
        title={category && 'seoTitle' in category ? category.seoTitle || title : title}
        description={category && 'seoDescription' in category ? category.seoDescription || description : description}
        canonicalPath={`/category/${slug}`}
      />

      {/* Category Masthead */}
      <div className="border-b-2 border-[#0B1B36] pb-5 mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#B91C1C] mb-1">
            {lang === 'bn' ? 'সংবাদ বিভাগ' : 'Section'}
          </div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-[#0B1B36]">{title}</h1>
          {description && <p className="text-sm text-slate-600 mt-2 max-w-2xl">{description}</p>}
        </div>

        {category && 'imageUrl' in category && category.imageUrl && (
          <div className="w-full md:w-56 h-24 rounded-sm overflow-hidden bg-slate-100 shrink-0">
            <SafeImage src={category.imageUrl} alt={title} className="w-full h-full object-cover" />
          </div>
        )}
      </div>

      {subcategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-6">
          <button
            type="button"
            onClick={() => setSubFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
              subFilter === 'all'
                ? 'bg-[#0B1B36] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {lang === 'bn' ? 'সব' : 'All'}
          </button>
          {subcategories.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => setSubFilter(sub.slug)}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                subFilter === sub.slug
                  ? 'bg-[#0B1B36] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {getCategoryName(sub, lang)}
            </button>
          ))}
        </div>
      )}

      <AdSlot position="homepage_top" className="mb-8" />

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 animate-pulse">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="space-y-3">
              <div className="aspect-[16/10] bg-slate-200 rounded" />
              <div className="h-5 bg-slate-200 rounded w-5/6" />
              <div className="h-4 bg-slate-200 rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-slate-200 bg-slate-50 rounded p-10 text-center text-sm text-slate-600">
          {t.noArticlesYet}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {filtered.slice(0, visibleCount).map((item) => (
              <ArticleCard
                key={item.id}
                article={item}
                variant="medium"
                inlinePlayable={normalizedSlug === 'video'}
                onNavigate={onNavigate}
              />
            ))}
          </div>

          {(visibleCount < filtered.length || hasMoreRemote) && (
            <div className="mt-10 text-center flex flex-wrap justify-center gap-3">
              {visibleCount < filtered.length && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 12)}
                  className="px-6 py-2.5 text-sm font-semibold border border-[#0B1B36] text-[#0B1B36] rounded hover:bg-[#0B1B36] hover:text-white transition-colors"
                >
                  {lang === 'bn' ? 'আরও সংবাদ লোড করুন' : 'Load More Stories'}
                </button>
              )}
              {hasMoreRemote && (
                <button
                  type="button"
                  disabled={loadingMoreRemote}
                  onClick={() => void handleLoadOlderCategoryArchive()}
                  className="px-6 py-2.5 text-sm font-semibold bg-slate-100 border border-slate-300 text-[#0B1B36] rounded hover:bg-slate-200 transition-colors disabled:opacity-50"
                >
                  {loadingMoreRemote
                    ? lang === 'bn'
                      ? 'পুরোনো আর্কাইভ লোড হচ্ছে...'
                      : 'Loading older archive...'
                    : lang === 'bn'
                    ? 'আরও পুরোনো আর্কাইভ লোড করুন'
                    : 'Load Older Archive'}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
