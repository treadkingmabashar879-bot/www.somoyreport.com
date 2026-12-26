import { collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { clampText, toSlug } from './sanitize';
import { extractSearchTokens } from './searchIndex';
import type { Article, Author } from '../types/news';

export interface AiDeskConfig {
  enabled: boolean;
  intervalHours: number;
  articlesPerRun: number;
  focusCategories: string[];
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunStatus: 'idle' | 'running' | 'success' | 'error';
  lastRunMessage: string | null;
}

export interface AiDraftedArticle {
  draftKey: string;
  slug: string;
  headlineBn: string;
  headlineEn: string;
  subheadlineBn: string;
  subheadlineEn: string;
  summaryBn: string;
  summaryEn: string;
  contentBn: string;
  contentEn: string;
  categorySlug: string;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  isFeatured: boolean;
  isBreaking: boolean;
  photoSuggestionBn: string;
  photoSuggestionEn: string;
  generatedAt: string;
}

const PHOTO_HINTS_KEY = 'cdp_ai_photo_hints';

export function saveAiPhotoHint(slug: string, hintBn: string, hintEn: string) {
  try {
    const raw = window.localStorage.getItem(PHOTO_HINTS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, { bn: string; en: string }>) : {};
    map[slug] = { bn: hintBn, en: hintEn };
    const keys = Object.keys(map);
    if (keys.length > 60) {
      for (const k of keys.slice(0, keys.length - 60)) {
        delete map[k];
      }
    }
    window.localStorage.setItem(PHOTO_HINTS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota
  }
}

export function getAiPhotoHint(slug: string): { bn: string; en: string } | null {
  try {
    const raw = window.localStorage.getItem(PHOTO_HINTS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, { bn: string; en: string }>;
    return map[slug] || null;
  } catch {
    return null;
  }
}

export function removeAiPhotoHint(slug: string) {
  try {
    const raw = window.localStorage.getItem(PHOTO_HINTS_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, { bn: string; en: string }>;
    if (slug in map) {
      delete map[slug];
      window.localStorage.setItem(PHOTO_HINTS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage errors
  }
}

function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object') {
    const v = value as { toMillis?: () => number; seconds?: number };
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
  }
  return 0;
}

export function isAiPendingArticle(article: Article): boolean {
  if (article.status !== 'pending_review') return false;
  if (article.authorId === 'ai-news-desk') return true;
  if (getAiPhotoHint(article.slug) !== null) return true;
  return article.workflowStage === 'desk_editor' && !article.sourceAttribution;
}

export async function cleanupPendingAiArticles(options: {
  existingArticles: Article[];
  maxAgeHours?: number;
  deleteAllAiPending?: boolean;
}): Promise<number> {
  const { existingArticles, maxAgeHours = 24, deleteAllAiPending = false } = options;
  const maxAgeMs = Math.max(maxAgeHours, 1) * 3600 * 1000;
  const nowMs = Date.now();

  const targets = existingArticles.filter((art) => {
    // Hard guard: NEVER auto-remove published, scheduled, draft, or archived stories
    if (art.status !== 'pending_review') return false;
    if (!isAiPendingArticle(art)) return false;
    if (deleteAllAiPending) return true;
    const createdMs = getTimestampMs(art.createdAt) || getTimestampMs(art.updatedAt);
    return createdMs > 0 && nowMs - createdMs >= maxAgeMs;
  });

  if (targets.length === 0) return 0;

  let removedCount = 0;
  for (const art of targets) {
    try {
      await deleteDoc(doc(db, 'articles', art.id));
      removeAiPhotoHint(art.slug);
      removedCount += 1;
    } catch {
      // non-fatal cleanup failure
    }
  }
  return removedCount;
}

export async function saveAiDraftsToFirestore(options: {
  drafts: AiDraftedArticle[];
  userUid: string;
  userEmail: string;
  userRole: string;
  authors: Author[];
  existingArticles: Article[];
}): Promise<{ savedCount: number; ackKeys: string[]; clearedCount: number }> {
  const { drafts, userUid, userEmail, userRole, authors, existingArticles } = options;
  if (!drafts.length) return { savedCount: 0, ackKeys: [], clearedCount: 0 };

  // Remove any previous unpublished AI pending articles before inserting the new batch
  const clearedCount = await cleanupPendingAiArticles({
    existingArticles,
    deleteAllAiPending: true,
  });

  const pendingTitleSet = new Set(
    existingArticles
      .filter((a) => a.status === 'pending_review' && !isAiPendingArticle(a))
      .flatMap((a) => [a.headlineBn, a.headlineEn])
      .filter(Boolean)
      .map((t) => String(t).trim().toLowerCase())
  );

  const defaultAuthor = authors[0];
  const authorId = 'ai-news-desk';
  const authorName = defaultAuthor?.nameEn || defaultAuthor?.nameBn || 'Editorial Desk';
  const authorAvatar = defaultAuthor?.avatarUrl || '';

  let savedCount = 0;
  const ackKeys: string[] = [];

  for (const draft of drafts) {
    const bnNorm = draft.headlineBn.trim().toLowerCase();
    const enNorm = draft.headlineEn.trim().toLowerCase();
    if ((bnNorm && pendingTitleSet.has(bnNorm)) || (enNorm && pendingTitleSet.has(enNorm))) {
      ackKeys.push(draft.draftKey);
      continue;
    }

    let safeSlug = toSlug(draft.slug || draft.headlineEn || `news-${Date.now()}`);
    if (safeSlug.length < 2) {
      safeSlug = `news-${Date.now().toString(36)}`;
    }
    try {
      const dupCheck = await getDocs(query(collection(db, 'articles'), where('slug', '==', safeSlug), limit(1)));
      if (!dupCheck.empty) {
        safeSlug = toSlug(`${safeSlug}-${Date.now().toString(36).slice(-4)}`);
      }
    } catch {
      safeSlug = toSlug(`${safeSlug}-${Date.now().toString(36).slice(-4)}`);
    }

    const plainWords = `${draft.contentBn} ${draft.contentEn}`
      .replace(/<[^>]+>/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    const readingTime = Math.max(2, Math.min(120, Math.ceil(plainWords / 180)));

    const articleId = `art_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const articleYear = new Date().getFullYear();
    const articleDraftDoc = {
      slug: safeSlug,
      headlineBn: clampText(draft.headlineBn, 300),
      headlineEn: clampText(draft.headlineEn, 300),
      subheadlineBn: clampText(draft.subheadlineBn, 400),
      subheadlineEn: clampText(draft.subheadlineEn, 400),
      summaryBn: clampText(draft.summaryBn, 1000),
      summaryEn: clampText(draft.summaryEn, 1000),
      contentBn: draft.contentBn.slice(0, 120000),
      contentEn: draft.contentEn.slice(0, 120000),
      featuredImage: '',
      imageCaption: '',
      imageCredit: '',
      categorySlug: toSlug(draft.categorySlug || 'bangladesh') || 'bangladesh',
      subcategorySlug: '',
      tags: (draft.tags || []).slice(0, 12),
      authorId,
      authorName: clampText(authorName, 120),
      authorAvatar: clampText(authorAvatar, 500),
      sourceAttribution: '',
      language: 'both' as const,
      seoTitle: clampText(draft.seoTitle || draft.headlineEn || draft.headlineBn, 180),
      seoDescription: clampText(draft.seoDescription || draft.summaryEn || draft.summaryBn, 400),
      seoKeywords: clampText(draft.seoKeywords, 400),
      isFeatured: Boolean(draft.isFeatured),
      isBreaking: Boolean(draft.isBreaking),
      commentsEnabled: true,
      homepagePlacement: (draft.isFeatured ? 'section' : 'standard') as 'section' | 'standard',
      status: 'pending_review' as const,
      workflowStage: 'desk_editor' as const,
      readingTime,
      viewsCount: 0,
      correctionNotice: '',
      formatType: 'article' as const,
      videoUrl: '',
      galleryImages: [] as string[],
      publishedYear: articleYear,
      createdBy: userUid,
    };

    // Enforce zero external source reference & leave featuredImage blank for Admin photo upload
    await setDoc(doc(db, 'articles', articleId), {
      ...articleDraftDoc,
      searchTokens: extractSearchTokens(articleDraftDoc),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    saveAiPhotoHint(safeSlug, draft.photoSuggestionBn, draft.photoSuggestionEn);
    if (bnNorm) pendingTitleSet.add(bnNorm);
    if (enNorm) pendingTitleSet.add(enNorm);
    savedCount += 1;
    ackKeys.push(draft.draftKey);
  }

  if (savedCount > 0) {
    try {
      await setDoc(doc(db, 'activity_logs', `log_ai_${Date.now()}`), {
        actorUid: userUid,
        actorEmail: userEmail || '',
        actorRole: userRole || 'admin',
        action: 'AI_CURATE_NEWS',
        targetType: 'article_batch',
        targetId: `batch_${savedCount}`,
        details: `AI News Desk drafted ${savedCount} reports (cleared ${clearedCount} old unpublished AI drafts).`,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-fatal audit log error
    }
  }

  return { savedCount, ackKeys, clearedCount };
}
