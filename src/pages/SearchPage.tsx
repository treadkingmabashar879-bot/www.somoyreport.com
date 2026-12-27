import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Clock, Database, History, Search, TrendingUp } from 'lucide-react';
import { ArticleCard } from '../components/ArticleCard';
import { ArticleMediaFrame } from '../components/ArticleMediaFrame';
import { ArticleShareBar } from '../components/ArticleShareBar';
import { SeoHead } from '../components/SeoHead';
import { usePortal } from '../context/PortalContext';
import {
  cacheArticlesToArchive,
  fetchServerArchiveMirror,
  queryLocalArchiveArticles,
} from '../lib/evergreenArchive';
import { db } from '../lib/firebase';
import { getArticleHeadline, getArticleSummary, getCategoryName, UI_COPY } from '../lib/i18n';
import {
  computePublishedYear,
  extractQueryTokens,
  getArticleSortMs,
  matchesArticleSearch,
  type ArchiveDateRange,
} from '../lib/searchIndex';
import type { Article } from '../types/news';

interface SearchPageProps {
  initialQuery: string;
  initialTag: string;
  onNavigate: (path: string) => void;
}

const ARCHIVE_PAGE_SIZE = 100;

export function SearchPage({ initialQuery, initialTag, onNavigate }: SearchPageProps) {
  const { lang, categories, authors, tags } = usePortal();
  const t = UI_COPY[lang];

  const [keyword, setKeyword] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedAuthor, setSelectedAuthor] = useState('all');
  const [selectedLang, setSelectedLang] = useState<'all' | 'bn' | 'en'>('all');
  const [selectedTag, setSelectedTag] = useState(initialTag);
  const [dateFilter, setDateFilter] = useState<ArchiveDateRange>('all');
  const [selectedYear, setSelectedYear] = useState<number | 'all'>('all');

  const [articlesMap, setArticlesMap] = useState<Map<string, Article>>(new Map());
  const [loading, setLoading] = useState(true);
  const [searchingDeep, setSearchingDeep] = useState(false);
  const [loadingOlderArchive, setLoadingOlderArchive] = useState(false);
  const [hasMoreArchive, setHasMoreArchive] = useState(true);
  const [usingArchiveFallback, setUsingArchiveFallback] = useState(false);
  const [pageSize, setPageSize] = useState(12);

  const lastCursorRef = useRef<QueryDocumentSnapshot | null>(null);

  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('cdp_recent_searches');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    setKeyword(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setSelectedTag(initialTag);
  }, [initialTag]);

  const mergeArticlesIntoPool = useCallback((incoming: Article[], syncLocal = true) => {
    if (!incoming.length) return;
    setArticlesMap((prev) => {
      const next = new Map(prev);
      for (const art of incoming) {
        next.set(art.id, art);
      }
      return next;
    });
    if (syncLocal) {
      void cacheArticlesToArchive(incoming, { syncServerMirror: true });
    }
  }, []);

  // 1. Instant Evergreen Local Cache hydration + initial Firestore archive batch
  useEffect(() => {
    let active = true;

    async function bootstrapArchive() {
      setLoading(true);
      setUsingArchiveFallback(false);

      // Instant 0ms read from local IndexedDB Evergreen Archive
      const localCached = await queryLocalArchiveArticles({ statusFilter: 'published' });
      if (active && localCached.length > 0) {
        mergeArticlesIntoPool(localCached, false);
        setLoading(false);
      }

      try {
        const snap = await getDocs(
          query(
            collection(db, 'articles'),
            where('status', '==', 'published'),
            orderBy('publishedAt', 'desc'),
            limit(ARCHIVE_PAGE_SIZE)
          )
        ).catch(() =>
          getDocs(query(collection(db, 'articles'), where('status', '==', 'published'), limit(ARCHIVE_PAGE_SIZE)))
        );

        if (!active) return;
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) }));
        lastCursorRef.current = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
        setHasMoreArchive(snap.docs.length >= ARCHIVE_PAGE_SIZE);
        mergeArticlesIntoPool(rows, true);
      } catch {
        if (!active) return;
        setUsingArchiveFallback(true);
        const serverRows = await fetchServerArchiveMirror({ limit: 500 });
        if (active && serverRows.length > 0) {
          mergeArticlesIntoPool(serverRows, false);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void bootstrapArchive();
    return () => {
      active = false;
    };
  }, [mergeArticlesIntoPool]);

  // 2. Indexed 20-year deep lookup whenever keyword, year, or tag changes
  useEffect(() => {
    const cleanQ = keyword.trim();
    const hasFilter = cleanQ.length >= 2 || selectedYear !== 'all' || Boolean(selectedTag);
    if (!hasFilter) return;

    let active = true;
    const timer = setTimeout(async () => {
      setSearchingDeep(true);
      try {
        const tokens = extractQueryTokens(cleanQ);
        const queries: Promise<Article[]>[] = [];

        // Indexed token search in Firestore -> finds 20-year-old articles directly regardless of collection size
        if (tokens.length > 0) {
          queries.push(
            getDocs(
              query(
                collection(db, 'articles'),
                where('status', '==', 'published'),
                where('searchTokens', 'array-contains-any', tokens.slice(0, 10)),
                limit(80)
              )
            )
              .then((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) })))
              .catch(() => [])
          );
        }

        // Indexed yearly archive query -> pulls articles from any past year (e.g., 2006..2026)
        if (selectedYear !== 'all') {
          queries.push(
            getDocs(
              query(
                collection(db, 'articles'),
                where('status', '==', 'published'),
                where('publishedYear', '==', selectedYear),
                orderBy('publishedAt', 'desc'),
                limit(120)
              )
            )
              .catch(() =>
                getDocs(
                  query(
                    collection(db, 'articles'),
                    where('status', '==', 'published'),
                    where('publishedYear', '==', selectedYear),
                    limit(120)
                  )
                )
              )
              .then((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) })))
              .catch(() => [])
          );
        }

        // Indexed tag query
        if (selectedTag) {
          queries.push(
            getDocs(
              query(
                collection(db, 'articles'),
                where('status', '==', 'published'),
                where('tags', 'array-contains', selectedTag),
                limit(80)
              )
            )
              .then((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) })))
              .catch(() => [])
          );
        }

        // Local IndexedDB + Express archive mirror lookup (zero Firestore read cost)
        queries.push(
          queryLocalArchiveArticles({
            keyword: cleanQ,
            yearFilter: selectedYear,
            tag: selectedTag,
            statusFilter: 'published',
          })
        );
        queries.push(
          fetchServerArchiveMirror({
            keyword: cleanQ,
            year: selectedYear,
            tag: selectedTag,
            limit: 120,
          })
        );

        const resolvedGroups = await Promise.all(queries);
        if (!active) return;
        const combined = resolvedGroups.flat();
        mergeArticlesIntoPool(combined, true);
      } finally {
        if (active) setSearchingDeep(false);
      }
    }, 260);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [keyword, selectedYear, selectedTag, mergeArticlesIntoPool]);

  const handleLoadOlderArchive = async () => {
    if (!lastCursorRef.current || loadingOlderArchive) return;
    setLoadingOlderArchive(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'articles'),
          where('status', '==', 'published'),
          orderBy('publishedAt', 'desc'),
          startAfter(lastCursorRef.current),
          limit(ARCHIVE_PAGE_SIZE)
        )
      );
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) }));
      lastCursorRef.current = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      setHasMoreArchive(snap.docs.length >= ARCHIVE_PAGE_SIZE);
      mergeArticlesIntoPool(rows, true);
    } catch {
      setUsingArchiveFallback(true);
      setHasMoreArchive(false);
    } finally {
      setLoadingOlderArchive(false);
    }
  };

  const articles = useMemo(
    () =>
      Array.from(articlesMap.values()).sort(
        (a, b) => getArticleSortMs(b) - getArticleSortMs(a)
      ),
    [articlesMap]
  );

  const availableYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>();
    for (let y = currentYear; y >= currentYear - 22; y--) {
      years.add(y);
    }
    articles.forEach((a) => years.add(computePublishedYear(a)));
    return Array.from(years).sort((a, b) => b - a);
  }, [articles]);

  const saveRecentSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const next = [clean, ...recentSearches.filter((x) => x !== clean)].slice(0, 6);
    setRecentSearches(next);
    try {
      localStorage.setItem('cdp_recent_searches', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveRecentSearch(keyword);
  };

  const results = useMemo(
    () =>
      articles.filter((a) =>
        matchesArticleSearch(a, {
          keyword,
          category: selectedCategory,
          authorId: selectedAuthor,
          language: selectedLang,
          tag: selectedTag,
          dateFilter,
          yearFilter: selectedYear,
        })
      ),
    [articles, keyword, selectedCategory, selectedAuthor, selectedLang, selectedTag, dateFilter, selectedYear]
  );

  const popular = useMemo(
    () => [...articles].sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0)).slice(0, 5),
    [articles]
  );

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8">
      <SeoHead
        title={lang === 'bn' ? 'সংবাদ ও ২০ বছরের আর্কাইভ অনুসন্ধান' : 'Search & 20-Year News Archive'}
        canonicalPath="/search"
      />

      <div className="border-b-2 border-[#0B1B36] pb-4 mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="font-editorial text-3xl font-bold text-[#0B1B36]">
            {lang === 'bn' ? 'সংবাদ ও ২০ বছরের আর্কাইভ অনুসন্ধান' : 'Search & 20-Year Archive'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {lang === 'bn'
              ? `মোট ${articles.length.toLocaleString()} টি সংরক্ষিত প্রতিবেদন থেকে তাৎক্ষণিক অনুসন্ধান`
              : `Searching across ${articles.length.toLocaleString()} indexed archive reports`}
          </p>
        </div>
        {usingArchiveFallback && (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
            <Database className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'অটো-রিকভারি আর্কাইভ সক্রিয়' : 'Evergreen Local Archive Active'}</span>
          </div>
        )}
      </div>

      {/* Filter & Search Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-slate-50 border border-slate-200 rounded-md p-5 mb-8 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
            />
          </div>
          <button
            type="submit"
            className="px-6 py-2.5 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap"
          >
            {t.searchButton}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব বিভাগ' : 'All Categories'}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {getCategoryName(c, lang)}
              </option>
            ))}
          </select>

          <select
            value={selectedAuthor}
            onChange={(e) => setSelectedAuthor(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব প্রতিবেদক' : 'All Authors'}</option>
            {authors.map((a) => (
              <option key={a.id} value={a.id}>
                {lang === 'bn' ? a.nameBn : a.nameEn}
              </option>
            ))}
          </select>

          <select
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value as 'all' | 'bn' | 'en')}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব ভাষা' : 'All Languages'}</option>
            <option value="bn">বাংলা</option>
            <option value="en">English</option>
          </select>

          <select
            value={selectedYear === 'all' ? 'all' : String(selectedYear)}
            onChange={(e) => setSelectedYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'সব বছর (২০ বছর+)' : 'All Years (20Y+)'}</option>
            {availableYears.map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as ArchiveDateRange)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="all">{lang === 'bn' ? 'যেকোনো সময়' : 'Any Date'}</option>
            <option value="today">{lang === 'bn' ? 'গত ২৪ ঘণ্টা' : 'Last 24 Hours'}</option>
            <option value="7d">{lang === 'bn' ? 'গত ৭ দিন' : 'Past 7 Days'}</option>
            <option value="30d">{lang === 'bn' ? 'গত ৩০ দিন' : 'Past 30 Days'}</option>
            <option value="1y">{lang === 'bn' ? 'গত ১ বছর' : 'Past 1 Year'}</option>
            <option value="5y">{lang === 'bn' ? 'গত ৫ বছর' : 'Past 5 Years'}</option>
          </select>
        </div>

        {selectedTag && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>
              {lang === 'bn' ? 'নির্বাচিত ট্যাগ:' : 'Filtered by tag:'} <strong>#{selectedTag}</strong>
            </span>
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              className="text-[#B91C1C] underline"
            >
              {lang === 'bn' ? 'মুছুন' : 'Clear'}
            </button>
          </div>
        )}
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 mb-4 tabular-nums">
            <span>
              {results.length} {lang === 'bn' ? 'টি ফলাফল পাওয়া গেছে' : 'matching reports'}
            </span>
            {searchingDeep && (
              <span className="text-[#0B1B36] animate-pulse">
                {lang === 'bn' ? 'আর্কাইভ অনুসন্ধান চলছে...' : 'Searching deep archive...'}
              </span>
            )}
          </div>

          {loading ? (
            <div className="space-y-4 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 bg-slate-100 rounded" />
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="border border-slate-200 rounded p-8 text-center text-sm text-slate-600 space-y-3">
              <p>
                {lang === 'bn'
                  ? 'এই মুহূর্তে সংরক্ষিত তালিকায় মিল পাওয়া যায়নি। আরও পুরোনো আর্কাইভ লোড করে দেখতে পারেন।'
                  : 'No published reports matched in the current window.'}
              </p>
              {hasMoreArchive && (
                <button
                  type="button"
                  disabled={loadingOlderArchive}
                  onClick={() => void handleLoadOlderArchive()}
                  className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>
                    {loadingOlderArchive
                      ? lang === 'bn'
                        ? 'লোড হচ্ছে...'
                        : 'Loading...'
                      : lang === 'bn'
                      ? 'আরও পুরোনো আর্কাইভ লোড করুন'
                      : 'Load Older Archive'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-200">
                {results.slice(0, pageSize).map((item) => {
                  const itemHeadline = getArticleHeadline(item, lang);
                  const itemSummary = getArticleSummary(item, lang);
                  return (
                    <article key={item.id} className="py-5 first:pt-0 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/article/${item.slug}`)}
                        className="w-full text-left grid grid-cols-1 sm:grid-cols-12 gap-4 group"
                      >
                        <div className="sm:col-span-8 space-y-1.5">
                          <div className="text-xs font-semibold text-[#B91C1C] uppercase">
                            {item.categorySlug} · {computePublishedYear(item)}
                          </div>
                          <h2 className="font-editorial text-xl font-bold text-[#0B1B36] group-hover:text-[#B91C1C]">
                            {itemHeadline}
                          </h2>
                          <p className="text-sm text-slate-600 line-clamp-2">{itemSummary}</p>
                          <div className="text-xs text-slate-500">{item.authorName}</div>
                        </div>
                        {(item.featuredImage || item.videoUrl) && (
                          <div className="sm:col-span-4">
                            <ArticleMediaFrame
                              article={item}
                              headline={itemHeadline}
                              categoryLabel={item.categorySlug}
                            />
                          </div>
                        )}
                      </button>
                      <ArticleShareBar
                        slug={item.slug}
                        articleId={item.id}
                        headline={itemHeadline}
                        summary={itemSummary}
                        variant="card"
                        className="mt-1 pt-2"
                      />
                    </article>
                  );
                })}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                {pageSize < results.length && (
                  <button
                    type="button"
                    onClick={() => setPageSize((p) => p + 12)}
                    className="px-5 py-2 text-xs font-semibold border border-[#0B1B36] text-[#0B1B36] rounded hover:bg-[#0B1B36] hover:text-white"
                  >
                    {lang === 'bn' ? 'আরও ফলাফল দেখুন' : 'Load More Results'}
                  </button>
                )}
                {hasMoreArchive && (
                  <button
                    type="button"
                    disabled={loadingOlderArchive}
                    onClick={() => void handleLoadOlderArchive()}
                    className="px-5 py-2 text-xs font-semibold bg-slate-100 border border-slate-300 text-[#0B1B36] rounded hover:bg-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>
                      {loadingOlderArchive
                        ? lang === 'bn'
                          ? 'পুরোনো আর্কাইভ লোড হচ্ছে...'
                          : 'Loading older archive...'
                        : lang === 'bn'
                        ? 'আরও পুরোনো আর্কাইভ লোড করুন'
                        : 'Load Older Archive'}
                    </span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Discovery Sidebar */}
        <aside className="lg:col-span-4 space-y-8">
          {recentSearches.length > 0 && (
            <div className="border border-slate-200 rounded p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B1B36] mb-3">
                <Clock className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'সাম্প্রতিক অনুসন্ধান' : 'Latest Searches'}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setKeyword(term)}
                    className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="border-b-2 border-[#0B1B36] pb-2 mb-3 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#B91C1C]" />
              <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.trendingTopics}</h2>
            </div>
            <div className="divide-y divide-slate-200">
              {tags.map((tg) => (
                <button
                  key={tg.id}
                  type="button"
                  onClick={() => setSelectedTag(tg.slug)}
                  className="w-full py-2 text-left text-sm text-slate-700 hover:text-[#B91C1C]"
                >
                  #{lang === 'bn' ? tg.nameBn : tg.nameEn}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="border-b-2 border-[#B91C1C] pb-2 mb-3">
              <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.mustRead}</h2>
            </div>
            {popular.map((p) => (
              <ArticleCard key={p.id} article={p} variant="compact" onNavigate={onNavigate} />
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
