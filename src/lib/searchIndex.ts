import type { Article } from '../types/news';

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'have',
  'has',
  'will',
  'are',
  'was',
  'were',
  'been',
  'about',
  'after',
  'before',
  'over',
  'under',
  'news',
  'report',
  'এবং',
  'আর',
  'করে',
  'করা',
  'হয়',
  'হয়ে',
  'থেকে',
  'জন্য',
  'এই',
  'তার',
  'তারা',
  'নিয়ে',
  'নিয়েছে',
  'দিয়ে',
  'বলে',
  'হবে',
  'ছিল',
  'একটি',
  'কোনো',
]);

export function convertBengaliDigitsToAscii(text: string): string {
  return text.replace(/[০-৯]/g, (ch) => {
    const idx = BN_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

export function convertAsciiDigitsToBengali(text: string): string {
  return text.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] || d);
}

export function stripHtmlTags(html: string): string {
  return (html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSearchText(input: string): string {
  const lowered = convertBengaliDigitsToAscii(String(input || '').toLowerCase());
  return lowered
    .replace(/[^\u0980-\u09FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 0 : value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object') {
    const obj = value as { toMillis?: () => number; toDate?: () => Date; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

export function getArticleSortMs(article: Partial<Article>): number {
  return (
    toTimestampMs(article.publishedAt) ||
    toTimestampMs(article.createdAt) ||
    toTimestampMs(article.updatedAt) ||
    0
  );
}

export function computePublishedYear(article: Partial<Article>): number {
  if (
    typeof article.publishedYear === 'number' &&
    Number.isInteger(article.publishedYear) &&
    article.publishedYear >= 1970 &&
    article.publishedYear <= 2150
  ) {
    return article.publishedYear;
  }
  const ms = getArticleSortMs(article);
  const year = ms > 0 ? new Date(ms).getFullYear() : new Date().getFullYear();
  if (year < 1970) return 1970;
  if (year > 2150) return 2150;
  return year;
}

function splitWords(text: string): string[] {
  const norm = normalizeSearchText(text);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

export function extractQueryTokens(queryText: string): string[] {
  const words = splitWords(queryText);
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (t: string) => {
    const clean = t.trim().slice(0, 64);
    if (!clean || clean.length < 2 || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  for (const w of words) {
    push(w);
    if (/^[a-z0-9]+$/.test(w) && w.length >= 5) {
      push(w.slice(0, 4));
    }
    if (out.length >= 10) break;
  }
  return out.slice(0, 10);
}

export function extractSearchTokens(article: Partial<Article>): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();

  const add = (raw: string) => {
    const clean = raw.trim().slice(0, 64);
    if (!clean || clean.length < 2 || seen.has(clean)) return;
    seen.add(clean);
    tokens.push(clean);
  };

  const year = computePublishedYear(article);
  add(String(year));
  if (article.categorySlug) add(normalizeSearchText(article.categorySlug));
  if (article.subcategorySlug) add(normalizeSearchText(article.subcategorySlug));

  for (const tg of article.tags || []) {
    for (const part of splitWords(tg)) add(part);
  }

  // Priority tier 1: Headlines & author
  const prioritySources = [
    article.headlineBn,
    article.headlineEn,
    article.authorName,
    article.slug,
  ]
    .filter(Boolean)
    .join(' ');

  for (const word of splitWords(prioritySources)) {
    add(word);
    if (/^[a-z0-9]+$/.test(word) && word.length >= 5 && tokens.length < 52) {
      add(word.slice(0, 4));
    }
    if (tokens.length >= 44) break;
  }

  // Priority tier 2: Subheadlines, summaries, SEO keywords & body snippet
  const secondarySources = [
    article.subheadlineBn,
    article.subheadlineEn,
    article.summaryBn,
    article.summaryEn,
    article.seoKeywords,
    stripHtmlTags(article.contentBn || '').slice(0, 800),
    stripHtmlTags(article.contentEn || '').slice(0, 800),
  ]
    .filter(Boolean)
    .join(' ');

  for (const word of splitWords(secondarySources)) {
    add(word);
    if (tokens.length >= 60) break;
  }

  return tokens.slice(0, 60);
}

export type ArchiveDateRange = 'all' | 'today' | '7d' | '30d' | '1y' | '5y';

export interface ArticleSearchCriteria {
  keyword?: string;
  category?: string;
  authorId?: string;
  language?: 'all' | 'bn' | 'en';
  tag?: string;
  dateFilter?: ArchiveDateRange;
  yearFilter?: number | 'all';
}

export function matchesArticleSearch(article: Article, criteria: ArticleSearchCriteria): boolean {
  if (criteria.category && criteria.category !== 'all' && article.categorySlug !== criteria.category) {
    return false;
  }
  if (criteria.authorId && criteria.authorId !== 'all' && article.authorId !== criteria.authorId) {
    return false;
  }
  if (
    criteria.language &&
    criteria.language !== 'all' &&
    article.language !== 'both' &&
    article.language !== criteria.language
  ) {
    return false;
  }
  if (criteria.tag && !(article.tags || []).includes(criteria.tag)) {
    return false;
  }

  const artYear = computePublishedYear(article);
  if (criteria.yearFilter && criteria.yearFilter !== 'all' && artYear !== criteria.yearFilter) {
    return false;
  }

  if (criteria.dateFilter && criteria.dateFilter !== 'all') {
    const ts = getArticleSortMs(article);
    const days =
      criteria.dateFilter === 'today'
        ? 1
        : criteria.dateFilter === '7d'
        ? 7
        : criteria.dateFilter === '30d'
        ? 30
        : criteria.dateFilter === '1y'
        ? 365
        : 365 * 5;
    if (Date.now() - ts > days * 86400000) return false;
  }

  const rawQuery = (criteria.keyword || '').trim();
  if (!rawQuery) return true;

  const qNorm = normalizeSearchText(rawQuery);
  const haystack = normalizeSearchText(
    [
      article.headlineBn,
      article.headlineEn,
      article.subheadlineBn,
      article.subheadlineEn,
      article.summaryBn,
      article.summaryEn,
      stripHtmlTags(article.contentBn || '').slice(0, 2000),
      stripHtmlTags(article.contentEn || '').slice(0, 2000),
      article.authorName,
      article.categorySlug,
      article.subcategorySlug,
      article.seoTitle,
      article.seoKeywords,
      article.slug,
      String(artYear),
      ...(article.tags || []),
      ...(article.searchTokens || []),
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (!qNorm) return true;
  if (haystack.includes(qNorm)) return true;

  const queryWords = qNorm.split(' ').filter((w) => w.length >= 2);
  return queryWords.length > 0 && queryWords.every((w) => haystack.includes(w));
}
