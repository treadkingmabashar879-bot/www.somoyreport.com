import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Printer,
} from 'lucide-react';
import { AdSlot } from '../components/AdSlot';
import { ArticleCard } from '../components/ArticleCard';
import { ArticleShareBar } from '../components/ArticleShareBar';
import { SafeImage } from '../components/SafeImage';
import { SeoHead } from '../components/SeoHead';
import { usePortal } from '../context/PortalContext';
import { useAutoPauseOutOfView } from '../hooks/useAutoPauseOutOfView';
import {
  cacheArticlesToArchive,
  getAllLocalArchivedArticles,
  getLocalArchivedArticleById,
  getLocalArchivedArticleBySlug,
} from '../lib/evergreenArchive';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatPortalDate,
  getArticleContent,
  getArticleHeadline,
  getArticleSubheadline,
  getArticleSummary,
  getCategoryName,
  UI_COPY,
} from '../lib/i18n';
import { hydrateMediaBlobToObjectUrl, useResolvedMediaSrc } from '../lib/mediaBlobResolver';
import { buildArticleSharePath, pickArticleSocialImage, resolvePublicOrigin } from '../lib/publicUrl';
import { isSafeUrl, sanitizeHtml } from '../lib/sanitize';
import { classifyVideoSource } from '../lib/videoUtils';
import type { Article, CommentItem } from '../types/news';

interface ArticlePageProps {
  slug?: string;
  articleId?: string;
  onNavigate: (path: string) => void;
}

export function ArticlePage({ slug, articleId, onNavigate }: ArticlePageProps) {
  const { user, portalUser, signingIn, authError, isStaff, lang, settings, categories, signInWithGoogle } = usePortal();
  const t = UI_COPY[lang];

  const [article, setArticle] = useState<Article | null>(null);
  const [related, setRelated] = useState<Article[]>([]);
  const [popular, setPopular] = useState<Article[]>([]);
  const [prevNext, setPrevNext] = useState<{ prev?: Article; next?: Article }>({});
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [commentMsg, setCommentMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isArticleVideoPlaying, setIsArticleVideoPlaying] = useState(false);
  const articleVideoRef = useRef<HTMLVideoElement | null>(null);
  const articleIframeRef = useRef<HTMLIFrameElement | null>(null);
  const articleBodyRef = useRef<HTMLDivElement | null>(null);

  const handlePauseArticleVideo = useCallback(() => {
    const vid = articleVideoRef.current;
    if (vid && !vid.paused) {
      vid.pause();
    }
    setIsArticleVideoPlaying(false);
    const frameWin = articleIframeRef.current?.contentWindow;
    if (frameWin) {
      try {
        frameWin.postMessage(
          JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
          '*'
        );
        frameWin.postMessage(JSON.stringify({ method: 'pause' }), '*');
      } catch {
        // ignore cross-origin restrictions
      }
    }
  }, []);

  const hasEmbedVideo = Boolean(article && classifyVideoSource(article.videoUrl).kind === 'embed');
  const { containerRef: articleMediaRef, notifyStarted: notifyArticleVideoStarted } =
    useAutoPauseOutOfView<HTMLDivElement>({
      isActive: isArticleVideoPlaying || hasEmbedVideo,
      onPauseRequired: handlePauseArticleVideo,
    });

  useEffect(() => {
    let active = true;
    async function loadArticle() {
      setLoading(true);
      try {
        let art: Article | null = null;
        const cleanId = (articleId || '').trim();
        const cleanSlug = (slug || '').trim();

        if (cleanId) {
          const directSnap = await getDoc(doc(db, 'articles', cleanId)).catch(() => null);
          if (directSnap?.exists()) {
            const candidate: Article = {
              id: directSnap.id,
              ...(directSnap.data() as Omit<Article, 'id'>),
            };
            if (isStaff || candidate.status === 'published') {
              art = candidate;
            }
          }
        }

        if (!art && (cleanSlug || cleanId)) {
          const lookupSlug = cleanSlug || cleanId;
          const q = isStaff
            ? query(collection(db, 'articles'), where('slug', '==', lookupSlug), limit(1))
            : query(
                collection(db, 'articles'),
                where('status', '==', 'published'),
                where('slug', '==', lookupSlug),
                limit(1)
              );
          const snap = await getDocs(q);
          if (!snap.empty) {
            const foundDoc = snap.docs[0];
            art = { id: foundDoc.id, ...(foundDoc.data() as Omit<Article, 'id'>) };
          }
        }

        if (!active) return;

        if (!art) {
          const localFallback =
            (cleanId ? await getLocalArchivedArticleById(cleanId) : null) ||
            (cleanSlug || cleanId ? await getLocalArchivedArticleBySlug(cleanSlug || cleanId) : null);
          if (!active) return;
          setArticle(localFallback);
          setLoading(false);
          return;
        }

        setArticle(art);
        if (art.status === 'published') {
          void cacheArticlesToArchive([art], { syncServerMirror: true });
        }

        // Increment view count once per session for verified users (and ping server analytics)
        const viewKey = `cdp_viewed_${art.id}`;
        if (art.status === 'published' && !sessionStorage.getItem(viewKey)) {
          sessionStorage.setItem(viewKey, '1');
          fetch('/api/analytics/view', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ articleId: art.id, categorySlug: art.categorySlug }),
          }).catch(() => {});

          if (user?.emailVerified) {
            updateDoc(doc(db, 'articles', art.id), {
              viewsCount: increment(1),
            }).catch(() => {});
          }
        }

        // Load related, popular, and approved comments
        const [pubSnap, commSnap] = await Promise.all([
          getDocs(query(collection(db, 'articles'), where('status', '==', 'published'), limit(25))).catch(() => null),
          getDocs(
            query(
              collection(db, 'comments'),
              where('articleId', '==', art.id),
              where('status', '==', 'approved'),
              orderBy('createdAt', 'desc'),
              limit(30)
            )
          ).catch(() => null),
        ]);

        if (!active) return;
        const allPub = pubSnap
          ? pubSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) }))
          : await getAllLocalArchivedArticles({ statusFilter: 'published' });
        if (allPub.length > 0 && pubSnap) {
          void cacheArticlesToArchive(allPub);
        }
        const idx = allPub.findIndex((a) => a.id === art.id);
        setPrevNext({
          prev: idx > 0 ? allPub[idx - 1] : undefined,
          next: idx >= 0 && idx < allPub.length - 1 ? allPub[idx + 1] : undefined,
        });

        setRelated(
          allPub
            .filter((a) => a.id !== art.id && a.categorySlug === art.categorySlug)
            .slice(0, 4)
        );
        setPopular(
          [...allPub]
            .filter((a) => a.id !== art.id)
            .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0))
            .slice(0, 5)
        );

        if (commSnap) {
          setComments(commSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
        }
      } catch (error) {
        const cleanId = (articleId || '').trim();
        const cleanSlug = (slug || '').trim();
        const localFallback =
          (cleanId ? await getLocalArchivedArticleById(cleanId) : null) ||
          (cleanSlug || cleanId ? await getLocalArchivedArticleBySlug(cleanSlug || cleanId) : null);
        if (!active) return;
        if (localFallback) {
          setArticle(localFallback);
          const allLocal = await getAllLocalArchivedArticles({ statusFilter: 'published' });
          setRelated(allLocal.filter((a) => a.id !== localFallback.id && a.categorySlug === localFallback.categorySlug).slice(0, 4));
          setPopular(allLocal.filter((a) => a.id !== localFallback.id).slice(0, 5));
        } else {
          try {
            handleFirestoreError(error, OperationType.GET, `articles/${cleanId || cleanSlug}`);
          } catch (err) {
            console.error(err);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadArticle();
    return () => {
      active = false;
    };
  }, [slug, articleId, isStaff, user]);

  const headline = article ? getArticleHeadline(article, lang) : '';
  const subheadline = article ? getArticleSubheadline(article, lang) : '';
  const summary = article ? getArticleSummary(article, lang) : '';
  const rawContent = article ? getArticleContent(article, lang) : '';
  const safeContent = useMemo(() => sanitizeHtml(rawContent), [rawContent]);

  const articleVidSource = useMemo(
    () => classifyVideoSource(article?.videoUrl),
    [article?.videoUrl]
  );
  const articleVideoMedia = useResolvedMediaSrc(
    articleVidSource.kind === 'native' ? articleVidSource.src : null
  );
  const articlePosterMedia = useResolvedMediaSrc(
    article?.featuredImage && isSafeUrl(article.featuredImage) ? article.featuredImage : null
  );

  useEffect(() => {
    const container = articleBodyRef.current;
    if (!container) return;
    const imgs = Array.from(container.querySelectorAll('img'));
    const cleanups: (() => void)[] = [];

    imgs.forEach((img) => {
      const rawAttr = img.getAttribute('src') || '';
      if (!rawAttr.includes('/uploads/med_')) return;

      const tryHydrate = () => {
        if (img.dataset.hydrated === '1') return;
        img.dataset.hydrated = '1';
        void hydrateMediaBlobToObjectUrl(rawAttr).then((blobUrl) => {
          if (blobUrl) {
            img.src = blobUrl;
          }
        });
      };

      if (img.complete && img.naturalWidth === 0) {
        tryHydrate();
      } else {
        img.addEventListener('error', tryHydrate, { once: true });
        cleanups.push(() => img.removeEventListener('error', tryHydrate));
      }
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [safeContent]);

  const isUntranslatedFallback =
    article &&
    ((lang === 'bn' && !article.headlineBn && article.headlineEn) ||
      (lang === 'en' && !article.headlineEn && article.headlineBn));

  const cat = categories.find((c) => c.slug === article?.categorySlug);
  const categoryName = cat ? getCategoryName(cat, lang) : article?.categorySlug || '';

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !article || !commentBody.trim()) return;
    setCommentMsg(null);
    try {
      await addDoc(collection(db, 'comments'), {
        articleId: article.id,
        articleSlug: article.slug,
        authorUid: user.uid,
        authorName: portalUser?.displayName || user.displayName || 'Reader',
        authorPhoto: user.photoURL || '',
        body: commentBody.trim().slice(0, 2000),
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      setCommentBody('');
      setCommentMsg(t.commentSubmitted);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'comments');
      } catch (err) {
        setCommentMsg(err instanceof Error ? err.message : 'Unable to post comment.');
      }
    }
  };

  if (loading) {
    return (
      <main className="max-w-[1180px] mx-auto px-4 sm:px-6 py-12 animate-pulse space-y-6">
        <div className="h-4 bg-slate-200 rounded w-40" />
        <div className="h-12 bg-slate-200 rounded w-4/5" />
        <div className="aspect-[16/9] bg-slate-200 rounded" />
      </main>
    );
  }

  if (!article) {
    return (
      <main className="max-w-2xl mx-auto px-6 py-24 text-center space-y-4">
        <SeoHead title={lang === 'bn' ? 'প্রতিবেদন পাওয়া যায়নি' : 'Article Not Found'} noIndex />
        <h1 className="font-editorial text-3xl font-bold text-[#0B1B36]">
          {lang === 'bn' ? 'প্রতিবেদনটি পাওয়া যায়নি' : 'Article Not Found'}
        </h1>
        <p className="text-sm text-slate-600">
          {lang === 'bn'
            ? 'এই সংবাদটি সরানো হয়েছে অথবা এখনও প্রকাশিত হয়নি।'
            : 'This report may have been archived or has not been published yet.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-5 py-2.5 text-sm font-semibold bg-[#0B1B36] text-white rounded"
        >
          {t.home}
        </button>
      </main>
    );
  }

  const publicOrigin = resolvePublicOrigin();
  const socialImage = pickArticleSocialImage(article);

  const newsArticleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.seoTitle || headline,
    description: article.seoDescription || summary,
    image: socialImage ? [socialImage] : undefined,
    datePublished: article.publishedAt && 'toDate' in article.publishedAt ? article.publishedAt.toDate().toISOString() : undefined,
    dateModified: article.updatedAt && 'toDate' in article.updatedAt ? article.updatedAt.toDate().toISOString() : undefined,
    author: [{ '@type': 'Person', name: article.authorName }],
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t.home, item: `${publicOrigin}/` },
      {
        '@type': 'ListItem',
        position: 2,
        name: categoryName,
        item: `${publicOrigin}/category/${article.categorySlug}`,
      },
      { '@type': 'ListItem', position: 3, name: headline },
    ],
  };

  return (
    <div className="bg-white">
      <SeoHead
        title={article.seoTitle || headline}
        description={article.seoDescription || summary}
        keywords={article.seoKeywords}
        image={socialImage}
        canonicalPath={buildArticleSharePath(article.slug, article.id)}
        type="article"
        noIndex={article.status !== 'published'}
        authorName={article.authorName}
        categoryName={categoryName}
        jsonLd={[newsArticleJsonLd, breadcrumbJsonLd]}
      />

      <main className="max-w-[1260px] mx-auto px-4 sm:px-6 py-8">
        <AdSlot position="article_top" className="mb-6" />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Main Article Column */}
          <article className="lg:col-span-8">
            {/* Breadcrumb */}
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 mb-4 no-print">
              <button type="button" onClick={() => onNavigate('/')} className="hover:text-[#0B1B36]">
                {t.home}
              </button>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                onClick={() => onNavigate(`/category/${article.categorySlug}`)}
                className="font-semibold text-[#B91C1C] uppercase tracking-wide hover:underline"
              >
                {categoryName}
              </button>
            </nav>

            {article.status !== 'published' && (
              <div className="mb-4 px-4 py-2 bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold rounded">
                Editorial Preview Mode — Status: {article.status.toUpperCase()} (Not publicly indexed)
              </div>
            )}

            {isUntranslatedFallback && (
              <div className="mb-4 px-4 py-2 bg-slate-50 border border-slate-200 text-slate-600 text-xs rounded">
                {t.editorialNoteUntranslated}
              </div>
            )}

            <h1 className="font-editorial text-3xl sm:text-4xl lg:text-[42px] font-bold text-[#0B1B36] leading-[1.18] mb-3">
              {headline}
            </h1>

            {subheadline && (
              <p className="text-lg sm:text-xl text-slate-600 font-medium leading-snug mb-5">
                {subheadline}
              </p>
            )}

            {/* Author & Meta Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-t border-b border-slate-200 mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#0B1B36] text-white flex items-center justify-center font-editorial font-bold shrink-0 overflow-hidden">
                  {article.authorAvatar ? (
                    <SafeImage
                      src={article.authorAvatar}
                      alt={article.authorName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    article.authorName.slice(0, 1)
                  )}
                </div>
                <div>
                  <div className="text-sm font-semibold text-[#0B1B36]">{article.authorName}</div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span>
                      {formatPortalDate(
                        article.publishedAt || article.createdAt,
                        lang,
                        settings.timezone
                      )}
                    </span>
                    {article.readingTime && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {article.readingTime} {t.minRead}
                        </span>
                      </>
                    )}
                    {article.sourceAttribution && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t.source}: {article.sourceAttribution}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Action & Share Controls */}
              <div className="flex flex-wrap items-center gap-2 no-print">
                <ArticleShareBar
                  slug={article.slug}
                  articleId={article.id}
                  headline={headline}
                  summary={summary}
                  variant="inline"
                />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-sm hover:bg-slate-50 text-slate-700 flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.printArticle}</span>
                </button>
              </div>
            </div>

            {/* Featured Media (Native Video, Embed Video, or Featured Photo) */}
            {(() => {
              const vidSource = articleVidSource;
              if (vidSource.kind === 'native') {
                return (
                  <figure className="mb-7">
                    <div
                      ref={articleMediaRef}
                      className="aspect-video w-full rounded overflow-hidden bg-black"
                    >
                      <video
                        ref={articleVideoRef}
                        src={articleVideoMedia.resolvedSrc || vidSource.src}
                        poster={
                          isSafeUrl(article.featuredImage)
                            ? articlePosterMedia.resolvedSrc || article.featuredImage
                            : undefined
                        }
                        controls
                        playsInline
                        preload="metadata"
                        onPlay={() => {
                          setIsArticleVideoPlaying(true);
                          notifyArticleVideoStarted();
                        }}
                        onPause={() => setIsArticleVideoPlaying(false)}
                        onEnded={() => setIsArticleVideoPlaying(false)}
                        onError={() => {
                          void articleVideoMedia.handleMediaError();
                        }}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    {(article.imageCaption || article.imageCredit) && (
                      <figcaption className="mt-2 text-xs text-slate-500 flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-2">
                        <span>{article.imageCaption}</span>
                        {article.imageCredit && (
                          <span className="font-medium text-slate-600">{article.imageCredit}</span>
                        )}
                      </figcaption>
                    )}
                  </figure>
                );
              }
              if (vidSource.kind === 'embed') {
                const isYouTube = vidSource.src.includes('youtube.com/embed/');
                const embedSrc =
                  isYouTube && !vidSource.src.includes('enablejsapi=')
                    ? `${vidSource.src}${vidSource.src.includes('?') ? '&' : '?'}enablejsapi=1`
                    : vidSource.src;
                return (
                  <div
                    ref={articleMediaRef}
                    className="aspect-video w-full rounded overflow-hidden bg-black mb-6"
                  >
                    <iframe
                      ref={articleIframeRef}
                      src={embedSrc}
                      title={headline}
                      className="w-full h-full"
                      allow="autoplay; encrypted-media; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                );
              }
              return article.featuredImage ? (
                <figure className="mb-7">
                  <div className="aspect-[16/9] w-full overflow-hidden rounded-sm bg-slate-100">
                    <SafeImage
                      src={article.featuredImage}
                      alt={article.imageCaption || headline}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {(article.imageCaption || article.imageCredit) && (
                    <figcaption className="mt-2 text-xs text-slate-500 flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-2">
                      <span>{article.imageCaption}</span>
                      {article.imageCredit && (
                        <span className="font-medium text-slate-600">{article.imageCredit}</span>
                      )}
                    </figcaption>
                  )}
                </figure>
              ) : null;
            })()}

            {/* Editorial Summary Deck */}
            {summary && (
              <div className="mb-6 p-4 bg-slate-50 border border-slate-200 rounded-sm text-base font-medium text-[#0B1B36] leading-relaxed">
                {summary}
              </div>
            )}

            <AdSlot position="article_middle" className="my-6" />

            {/* Sanitized Article Body */}
            <div
              ref={articleBodyRef}
              className="article-prose max-w-none"
              dangerouslySetInnerHTML={{ __html: safeContent }}
            />

            {/* Photo Gallery Grid if Gallery Format */}
            {article.galleryImages && article.galleryImages.length > 0 && (
              <div className="my-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {article.galleryImages.map((imgUrl, idx) => (
                  <div key={idx} className="aspect-[4/3] overflow-hidden rounded-sm bg-slate-100">
                    <SafeImage
                      src={imgUrl}
                      alt={`${headline} — ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Correction / Update Notice */}
            {article.correctionNotice && (
              <div className="my-6 p-4 border border-amber-200 bg-amber-50 rounded-sm text-sm text-amber-950 flex gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 text-amber-700 mt-0.5" />
                <div>
                  <div className="font-bold text-xs uppercase tracking-wider mb-1">
                    {t.correctionNotice}
                  </div>
                  <p>{article.correctionNotice}</p>
                </div>
              </div>
            )}

            {/* Tags */}
            {article.tags && article.tags.length > 0 && (
              <div className="mt-8 pt-4 border-t border-slate-200 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="font-semibold text-[#0B1B36]">
                  {lang === 'bn' ? 'বিষয়:' : 'Topics:'}
                </span>
                {article.tags.map((tg, i) => (
                  <React.Fragment key={tg}>
                    {i > 0 && <span aria-hidden="true">·</span>}
                    <button
                      type="button"
                      onClick={() => onNavigate(`/search?tag=${encodeURIComponent(tg)}`)}
                      className="hover:text-[#B91C1C] font-medium"
                    >
                      #{tg}
                    </button>
                  </React.Fragment>
                ))}
              </div>
            )}

            {/* Bottom Article Social Share Bar */}
            <ArticleShareBar
              slug={article.slug}
              articleId={article.id}
              headline={headline}
              summary={summary}
              variant="full"
              className="mt-8"
            />

            <AdSlot position="article_bottom" className="my-8" />

            {/* Previous / Next Navigation */}
            {(prevNext.prev || prevNext.next) && (
              <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 no-print">
                {prevNext.prev ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/article/${prevNext.prev!.slug}`)}
                    className="p-4 border border-slate-200 rounded-sm text-left hover:border-slate-400 transition-colors"
                  >
                    <div className="flex items-center gap-1 text-xs text-slate-500 mb-1">
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>{t.previousArticle}</span>
                    </div>
                    <div className="font-editorial text-sm font-semibold text-[#0B1B36] line-clamp-2">
                      {getArticleHeadline(prevNext.prev, lang)}
                    </div>
                  </button>
                ) : (
                  <div />
                )}
                {prevNext.next && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/article/${prevNext.next!.slug}`)}
                    className="p-4 border border-slate-200 rounded-sm text-right hover:border-slate-400 transition-colors"
                  >
                    <div className="flex items-center justify-end gap-1 text-xs text-slate-500 mb-1">
                      <span>{t.nextArticle}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </div>
                    <div className="font-editorial text-sm font-semibold text-[#0B1B36] line-clamp-2">
                      {getArticleHeadline(prevNext.next, lang)}
                    </div>
                  </button>
                )}
              </div>
            )}

            {/* Reader Comments (when enabled) */}
            {article.commentsEnabled !== false && (
              <section className="mt-10 pt-8 border-t border-slate-200 no-print">
                <h2 className="font-editorial text-xl font-bold text-[#0B1B36] mb-4">
                  {t.commentsTitle} ({comments.length})
                </h2>

                {user ? (
                  <form onSubmit={handleCommentSubmit} className="mb-6 space-y-3">
                    <textarea
                      rows={3}
                      required
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder={t.commentPlaceholder}
                      className="w-full p-3 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800"
                      >
                        {t.postComment}
                      </button>
                      {commentMsg && <span className="text-xs text-emerald-700">{commentMsg}</span>}
                    </div>
                  </form>
                ) : (
                  <div className="mb-6 p-4 bg-slate-50 border border-slate-200 rounded space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm text-slate-600">{t.commentSignInPrompt}</span>
                      <button
                        type="button"
                        disabled={signingIn}
                        onClick={() => signInWithGoogle()}
                        className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded whitespace-nowrap disabled:opacity-60"
                      >
                        {signingIn ? '...' : t.signIn}
                      </button>
                    </div>
                    {authError && <p className="text-xs text-red-700 font-medium">{authError.message}</p>}
                  </div>
                )}

                <div className="space-y-4">
                  {comments.map((c) => (
                    <div key={c.id} className="p-4 border border-slate-200 rounded-sm">
                      <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                        <span className="font-semibold text-[#0B1B36]">{c.authorName}</span>
                        <span>{formatPortalDate(c.createdAt, lang, settings.timezone)}</span>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed">{c.body}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </article>

          {/* Right Sidebar */}
          <aside className="lg:col-span-4 space-y-8 no-print">
            <AdSlot position="homepage_sidebar" />

            {related.length > 0 && (
              <div>
                <div className="border-b-2 border-[#0B1B36] pb-2 mb-3">
                  <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.relatedNews}</h2>
                </div>
                <div>
                  {related.map((item) => (
                    <ArticleCard key={item.id} article={item} variant="compact" onNavigate={onNavigate} />
                  ))}
                </div>
              </div>
            )}

            {popular.length > 0 && (
              <div>
                <div className="border-b-2 border-[#B91C1C] pb-2 mb-3">
                  <h2 className="font-editorial text-lg font-bold text-[#0B1B36]">{t.mustRead}</h2>
                </div>
                <ol className="divide-y divide-slate-200">
                  {popular.map((item, i) => (
                    <li key={item.id} className="py-3 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/article/${item.slug}`)}
                        className="flex-1 min-w-0 text-left flex items-start gap-3 group"
                      >
                        <span className="font-editorial text-xl font-bold text-slate-300 group-hover:text-[#B91C1C] tabular-nums">
                          {i + 1}
                        </span>
                        <span className="text-sm font-semibold text-[#0B1B36] group-hover:text-[#B91C1C] leading-snug">
                          {getArticleHeadline(item, lang)}
                        </span>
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
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
