import { usePortal } from '../context/PortalContext';
import {
  formatRelativeTime,
  getArticleHeadline,
  getArticleSummary,
  getCategoryName,
  UI_COPY,
} from '../lib/i18n';
import { isSafeUrl } from '../lib/sanitize';
import {
  classifyVideoSource,
  getVideoPosterThumbnail,
  withVideoPreviewFrame,
} from '../lib/videoUtils';
import type { Article } from '../types/news';
import { ArticleMediaFrame } from './ArticleMediaFrame';
import { ArticleShareBar } from './ArticleShareBar';
import { SafeImage } from './SafeImage';

interface ArticleCardProps {
  article: Article;
  variant?: 'hero' | 'medium' | 'compact' | 'opinion' | 'media';
  inlinePlayable?: boolean;
  onNavigate: (path: string) => void;
}

export function ArticleCard({
  article,
  variant = 'medium',
  inlinePlayable = true,
  onNavigate,
}: ArticleCardProps) {
  const { lang, categories } = usePortal();
  const t = UI_COPY[lang];
  const headline = getArticleHeadline(article, lang);
  const summary = getArticleSummary(article, lang);
  const cat = categories.find((c) => c.slug === article.categorySlug);
  const categoryLabel = cat ? getCategoryName(cat, lang) : article.categorySlug;
  const relTime = formatRelativeTime(article.publishedAt || article.createdAt, lang);

  const openArticle = () => onNavigate(`/article/${article.slug}`);

  if (variant === 'compact') {
    const hasImg = Boolean(article.featuredImage && isSafeUrl(article.featuredImage));
    const compactVid = classifyVideoSource(article.videoUrl);
    const compactYtThumb = !hasImg ? getVideoPosterThumbnail(article.videoUrl) : null;

    return (
      <article className="group py-3 border-b border-slate-200 last:border-b-0">
        <button type="button" onClick={openArticle} className="w-full text-left flex gap-3 items-start">
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C] mb-1">
              {categoryLabel}
            </div>
            <h3 className="font-editorial text-[15px] font-semibold leading-snug text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors line-clamp-3">
              {headline}
            </h3>
            <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              {relTime && <span>{relTime}</span>}
              {article.readingTime && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {article.readingTime} {t.minRead}
                  </span>
                </>
              )}
            </div>
          </div>
          {(hasImg || compactYtThumb) ? (
            <div className="w-24 h-16 shrink-0 overflow-hidden rounded-sm bg-slate-100">
              <SafeImage
                src={hasImg ? article.featuredImage : compactYtThumb!}
                alt={headline}
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
              />
            </div>
          ) : compactVid.kind === 'native' ? (
            <div className="w-24 h-16 shrink-0 overflow-hidden rounded-sm bg-slate-900">
              <video
                src={withVideoPreviewFrame(compactVid.src)}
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
                className="w-full h-full object-cover"
              />
            </div>
          ) : null}
        </button>
        <ArticleShareBar
          slug={article.slug}
          articleId={article.id}
          headline={headline}
          summary={summary}
          variant="card"
          className="mt-2 pt-2"
        />
      </article>
    );
  }

  if (variant === 'opinion') {
    return (
      <article className="group p-4 border border-slate-200 rounded-sm bg-slate-50/50 hover:bg-white transition-colors">
        <button type="button" onClick={openArticle} className="w-full text-left space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#0B1B36] text-white flex items-center justify-center font-editorial font-bold text-sm shrink-0 overflow-hidden">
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
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0B1B36] truncate">{article.authorName}</div>
              <div className="text-[11px] text-slate-500">{categoryLabel}</div>
            </div>
          </div>
          <h3 className="font-editorial text-base font-semibold leading-snug text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors">
            {headline}
          </h3>
          {summary && <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{summary}</p>}
        </button>
        <ArticleShareBar
          slug={article.slug}
          articleId={article.id}
          headline={headline}
          summary={summary}
          variant="card"
          className="mt-3 pt-2.5"
        />
      </article>
    );
  }

  const hasVideoSource = classifyVideoSource(article.videoUrl).kind !== 'none';

  if (inlinePlayable && hasVideoSource) {
    return (
      <article className="group flex flex-col h-full">
        <button type="button" onClick={openArticle} className="w-full text-left">
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
            <span className="font-semibold text-[#B91C1C] uppercase tracking-wide">{categoryLabel}</span>
            {relTime && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{relTime}</span>
              </>
            )}
          </div>

          <h3
            className={`font-editorial font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug ${
              variant === 'hero' ? 'text-2xl sm:text-3xl mb-3' : 'text-lg mb-2.5'
            }`}
          >
            {headline}
          </h3>
        </button>

        <ArticleMediaFrame
          article={article}
          headline={headline}
          categoryLabel={categoryLabel}
          inlinePlayable
          onFallbackClick={openArticle}
          className="mb-3"
        />

        {summary && (
          <button type="button" onClick={openArticle} className="w-full text-left mb-1">
            <p className="text-sm text-slate-600 leading-relaxed line-clamp-3 hover:text-[#0B1B36]">
              {summary}
            </p>
          </button>
        )}
        <ArticleShareBar
          slug={article.slug}
          articleId={article.id}
          headline={headline}
          summary={summary}
          variant="card"
          className="mt-auto"
        />
      </article>
    );
  }

  return (
    <article className="group flex flex-col h-full">
      <button type="button" onClick={openArticle} className="w-full text-left flex flex-col flex-1">
        <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
          <span className="font-semibold text-[#B91C1C] uppercase tracking-wide">{categoryLabel}</span>
          {relTime && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{relTime}</span>
            </>
          )}
        </div>

        <h3
          className={`font-editorial font-bold text-[#0B1B36] group-hover:text-[#B91C1C] transition-colors leading-snug ${
            variant === 'hero' ? 'text-2xl sm:text-3xl mb-3' : 'text-lg mb-2.5'
          }`}
        >
          {headline}
        </h3>

        <ArticleMediaFrame
          article={article}
          headline={headline}
          categoryLabel={categoryLabel}
          className="mb-3"
        />

        {summary && (
          <p className="text-sm text-slate-600 leading-relaxed line-clamp-3 mb-1">{summary}</p>
        )}
      </button>
      <ArticleShareBar
        slug={article.slug}
        articleId={article.id}
        headline={headline}
        summary={summary}
        variant="card"
        className="mt-auto"
      />
    </article>
  );
}
