import type { Article } from '../types/news';
import { getArticleTimestampMs } from './categories';
import { isSafeUrl } from './sanitize';
import { classifyVideoSource } from './videoUtils';

export const EDITORIAL_SLIDER_TAG = 'top-slider';
export const SLIDER_DESK_ATTRIBUTION = 'Somoy Report Desk';

/**
 * Checks if an article was explicitly marked or published by the Editorial Desk
 * for the top 4:3 slider (either via the Slider Manager tab or the Slider toggle).
 */
export function hasEditorialSliderDesignation(article: Article): boolean {
  if (Array.isArray(article.tags) && article.tags.includes(EDITORIAL_SLIDER_TAG)) {
    return true;
  }
  if (
    article.sourceAttribution === SLIDER_DESK_ATTRIBUTION &&
    article.homepagePlacement === 'hero'
  ) {
    return true;
  }
  return false;
}

/**
 * Strict filter for the homepage 4:3 slider:
 * - Must be published
 * - Must have valid image or video media
 * - Must be explicitly published for the slider option (no automatic news fill)
 */
export function isEditorialSliderArticle(article: Article): boolean {
  if (article.status !== 'published') return false;
  if (!hasEditorialSliderDesignation(article)) return false;

  const hasValidImage = Boolean(article.featuredImage && isSafeUrl(article.featuredImage));
  const hasValidVideo = classifyVideoSource(article.videoUrl).kind !== 'none';
  return hasValidImage || hasValidVideo;
}

export function selectEditorialSlides(articles: Article[], maxSlides = 8): Article[] {
  return articles
    .filter(isEditorialSliderArticle)
    .sort((a, b) => {
      const heroDiff =
        (b.homepagePlacement === 'hero' ? 1 : 0) -
        (a.homepagePlacement === 'hero' ? 1 : 0);
      if (heroDiff !== 0) return heroDiff;
      return getArticleTimestampMs(b) - getArticleTimestampMs(a);
    })
    .slice(0, maxSlides);
}
