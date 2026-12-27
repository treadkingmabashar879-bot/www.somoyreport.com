import { doc, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import {
  computePublishedYear,
  extractSearchTokens,
  getArticleSortMs,
  matchesArticleSearch,
  toTimestampMs,
  type ArticleSearchCriteria,
} from './searchIndex';
import type { Article } from '../types/news';

const DB_NAME = 'somoy_report_evergreen_v1';
const DB_VERSION = 1;
const STORE_ARTICLES = 'articles';
const STORE_PENDING = 'pending_writes';
const STORE_DELETED = 'deleted_backups';

export interface SerializedArticleRecord extends Omit<Article, 'publishedAt' | 'scheduledAt' | 'createdAt' | 'updatedAt'> {
  publishedAtMs: number;
  scheduledAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  publishedYear: number;
  searchTokens: string[];
}

export interface PendingArticleWrite {
  id: string;
  payload: Record<string, unknown>;
  headlinePreview: string;
  savedAtMs: number;
  attempts: number;
  lastError: string;
}

export interface DeletedArticleBackup {
  id: string;
  article: SerializedArticleRecord;
  deletedAtMs: number;
}

export interface LocalArchiveStats {
  totalArticles: number;
  publishedArticles: number;
  minYear: number | null;
  maxYear: number | null;
  pendingWritesCount: number;
  deletedBackupsCount: number;
  estimatedKb: number;
}

export function isQuotaOrStorageError(error: unknown): boolean {
  const msg = (
    error instanceof Error
      ? `${(error as { code?: string }).code || ''} ${error.message}`
      : String(error || '')
  ).toLowerCase();
  return (
    msg.includes('resource-exhausted') ||
    msg.includes('quota') ||
    msg.includes('storage') ||
    msg.includes('unavailable') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('network')
  );
}

function openArchiveDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_ARTICLES)) {
          const artStore = database.createObjectStore(STORE_ARTICLES, { keyPath: 'id' });
          artStore.createIndex('slug', 'slug', { unique: false });
          artStore.createIndex('publishedYear', 'publishedYear', { unique: false });
          artStore.createIndex('categorySlug', 'categorySlug', { unique: false });
          artStore.createIndex('publishedAtMs', 'publishedAtMs', { unique: false });
        }
        if (!database.objectStoreNames.contains(STORE_PENDING)) {
          database.createObjectStore(STORE_PENDING, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(STORE_DELETED)) {
          database.createObjectStore(STORE_DELETED, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function serializeArticle(art: Article): SerializedArticleRecord {
  const publishedAtMs = toTimestampMs(art.publishedAt);
  const scheduledAtMs = toTimestampMs(art.scheduledAt);
  const createdAtMs = toTimestampMs(art.createdAt);
  const updatedAtMs = toTimestampMs(art.updatedAt) || createdAtMs || Date.now();
  const publishedYear = computePublishedYear(art);
  const searchTokens =
    Array.isArray(art.searchTokens) && art.searchTokens.length > 0
      ? art.searchTokens.slice(0, 60)
      : extractSearchTokens(art);

  const {
    publishedAt: _p,
    scheduledAt: _s,
    createdAt: _c,
    updatedAt: _u,
    ...rest
  } = art;

  return {
    ...rest,
    publishedAtMs,
    scheduledAtMs,
    createdAtMs,
    updatedAtMs,
    publishedYear,
    searchTokens,
  };
}

export function hydrateArchivedArticle(rec: SerializedArticleRecord | Record<string, unknown>): Article {
  const raw = rec as Partial<SerializedArticleRecord> & Partial<Article>;
  const pubMs = raw.publishedAtMs || toTimestampMs(raw.publishedAt);
  const schedMs = raw.scheduledAtMs || toTimestampMs(raw.scheduledAt);
  const createdMs = raw.createdAtMs || toTimestampMs(raw.createdAt) || pubMs || Date.now();
  const updatedMs = raw.updatedAtMs || toTimestampMs(raw.updatedAt) || createdMs;

  return {
    ...(raw as Article),
    publishedYear: computePublishedYear({
      ...raw,
      publishedAt: pubMs ? Timestamp.fromMillis(pubMs) : undefined,
      createdAt: Timestamp.fromMillis(createdMs),
    }),
    publishedAt: pubMs ? Timestamp.fromMillis(pubMs) : undefined,
    scheduledAt: schedMs ? Timestamp.fromMillis(schedMs) : undefined,
    createdAt: Timestamp.fromMillis(createdMs),
    updatedAt: Timestamp.fromMillis(updatedMs),
  };
}

export async function cacheArticlesToArchive(
  articles: Article[],
  options?: { syncServerMirror?: boolean }
): Promise<void> {
  if (!articles.length) return;
  const serialized = articles.map(serializeArticle);

  const database = await openArchiveDb();
  if (database) {
    await new Promise<void>((resolve) => {
      try {
        const tx = database.transaction(STORE_ARTICLES, 'readwrite');
        const store = tx.objectStore(STORE_ARTICLES);
        for (const item of serialized) {
          store.put(item);
        }
        tx.oncomplete = () => {
          database.close();
          resolve();
        };
        tx.onerror = () => {
          database.close();
          resolve();
        };
      } catch {
        database.close();
        resolve();
      }
    });
  }

  if (options?.syncServerMirror) {
    const published = serialized.filter((a) => a.status === 'published');
    if (published.length > 0) {
      fetch('/api/archive/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articles: published }),
      }).catch(() => {});
    }
  }
}

export async function getAllLocalArchivedArticles(options?: {
  statusFilter?: 'published' | 'all';
}): Promise<Article[]> {
  const database = await openArchiveDb();
  if (!database) return [];

  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE_ARTICLES, 'readonly');
      const store = tx.objectStore(STORE_ARTICLES);
      const req = store.getAll();
      req.onsuccess = () => {
        database.close();
        const rows = (req.result || []) as SerializedArticleRecord[];
        const hydrated = rows
          .filter((r) => (options?.statusFilter === 'all' ? true : r.status === 'published'))
          .map(hydrateArchivedArticle)
          .sort((a, b) => getArticleSortMs(b) - getArticleSortMs(a));
        resolve(hydrated);
      };
      req.onerror = () => {
        database.close();
        resolve([]);
      };
    } catch {
      database.close();
      resolve([]);
    }
  });
}

export async function queryLocalArchiveArticles(
  criteria: ArticleSearchCriteria & { statusFilter?: 'published' | 'all'; maxResults?: number }
): Promise<Article[]> {
  const all = await getAllLocalArchivedArticles({ statusFilter: criteria.statusFilter || 'published' });
  const matched = all.filter((art) => matchesArticleSearch(art, criteria));
  return criteria.maxResults ? matched.slice(0, criteria.maxResults) : matched;
}

export async function getLocalArchivedArticleBySlug(slug: string): Promise<Article | null> {
  const cleanSlug = (slug || '').trim().toLowerCase();
  if (!cleanSlug) return null;
  const database = await openArchiveDb();
  if (database) {
    const found = await new Promise<Article | null>((resolve) => {
      try {
        const tx = database.transaction(STORE_ARTICLES, 'readonly');
        const idx = tx.objectStore(STORE_ARTICLES).index('slug');
        const req = idx.getAll(cleanSlug);
        req.onsuccess = () => {
          database.close();
          const list = (req.result || []) as SerializedArticleRecord[];
          resolve(list[0] ? hydrateArchivedArticle(list[0]) : null);
        };
        req.onerror = () => {
          database.close();
          resolve(null);
        };
      } catch {
        database.close();
        resolve(null);
      }
    });
    if (found) return found;
  }

  // Secondary fallback: Express server disk mirror
  try {
    const resp = await fetch(`/api/archive/articles?slug=${encodeURIComponent(cleanSlug)}`);
    if (resp.ok) {
      const json = (await resp.json()) as { articles?: SerializedArticleRecord[] };
      if (json.articles?.[0]) {
        return hydrateArchivedArticle(json.articles[0]);
      }
    }
  } catch {
    // ignore offline/static mode
  }
  return null;
}

export async function getLocalArchivedArticleById(articleId: string): Promise<Article | null> {
  const cleanId = (articleId || '').trim();
  if (!cleanId) return null;
  const database = await openArchiveDb();
  if (database) {
    const found = await new Promise<Article | null>((resolve) => {
      try {
        const tx = database.transaction(STORE_ARTICLES, 'readonly');
        const req = tx.objectStore(STORE_ARTICLES).get(cleanId);
        req.onsuccess = () => {
          database.close();
          const item = req.result as SerializedArticleRecord | undefined;
          resolve(item ? hydrateArchivedArticle(item) : null);
        };
        req.onerror = () => {
          database.close();
          resolve(null);
        };
      } catch {
        database.close();
        resolve(null);
      }
    });
    if (found) return found;
  }

  try {
    const resp = await fetch(`/api/archive/articles?id=${encodeURIComponent(cleanId)}`);
    if (resp.ok) {
      const json = (await resp.json()) as { articles?: SerializedArticleRecord[] };
      if (json.articles?.[0]) {
        return hydrateArchivedArticle(json.articles[0]);
      }
    }
  } catch {
    // ignore offline/static mode
  }
  return null;
}

export async function fetchServerArchiveMirror(params?: {
  keyword?: string;
  category?: string;
  year?: number | 'all';
  tag?: string;
  limit?: number;
}): Promise<Article[]> {
  try {
    const sp = new URLSearchParams();
    if (params?.keyword) sp.set('q', params.keyword);
    if (params?.category && params.category !== 'all') sp.set('category', params.category);
    if (params?.year && params.year !== 'all') sp.set('year', String(params.year));
    if (params?.tag) sp.set('tag', params.tag);
    if (params?.limit) sp.set('limit', String(params.limit));
    const resp = await fetch(`/api/archive/articles?${sp.toString()}`);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { articles?: SerializedArticleRecord[] };
    const hydrated = (data.articles || []).map(hydrateArchivedArticle);
    if (hydrated.length > 0) {
      void cacheArticlesToArchive(hydrated);
    }
    return hydrated;
  } catch {
    return [];
  }
}

export async function queuePendingArticleWrite(
  id: string,
  payload: Record<string, unknown>,
  lastError: string
): Promise<void> {
  const database = await openArchiveDb();
  if (!database) return;

  const serializablePayload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v && typeof v === 'object' && 'toMillis' in (v as Record<string, unknown>)) {
      serializablePayload[k] = {
        __tsMs: (v as { toMillis: () => number }).toMillis(),
      };
    } else if (v && typeof v === 'object' && '_methodName' in (v as Record<string, unknown>)) {
      serializablePayload[k] = { __serverTimestamp: true };
    } else {
      serializablePayload[k] = v;
    }
  }

  const record: PendingArticleWrite = {
    id,
    payload: serializablePayload,
    headlinePreview: String(payload.headlineBn || payload.headlineEn || payload.slug || id),
    savedAtMs: Date.now(),
    attempts: 0,
    lastError: lastError.slice(0, 300),
  };

  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(STORE_PENDING, 'readwrite');
      tx.objectStore(STORE_PENDING).put(record);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    } catch {
      database.close();
      resolve();
    }
  });
}

export async function getPendingArticleWrites(): Promise<PendingArticleWrite[]> {
  const database = await openArchiveDb();
  if (!database) return [];
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE_PENDING, 'readonly');
      const req = tx.objectStore(STORE_PENDING).getAll();
      req.onsuccess = () => {
        database.close();
        resolve(((req.result || []) as PendingArticleWrite[]).sort((a, b) => b.savedAtMs - a.savedAtMs));
      };
      req.onerror = () => {
        database.close();
        resolve([]);
      };
    } catch {
      database.close();
      resolve([]);
    }
  });
}

export async function removePendingArticleWrite(id: string): Promise<void> {
  const database = await openArchiveDb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(STORE_PENDING, 'readwrite');
      tx.objectStore(STORE_PENDING).delete(id);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    } catch {
      database.close();
      resolve();
    }
  });
}

export async function flushPendingArticleWrites(): Promise<{ flushed: number; failed: number }> {
  const pending = await getPendingArticleWrites();
  if (!pending.length) return { flushed: 0, failed: 0 };

  let flushed = 0;
  let failed = 0;

  for (const item of pending) {
    try {
      const restored: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item.payload)) {
        if (v && typeof v === 'object' && '__tsMs' in (v as Record<string, unknown>)) {
          restored[k] = Timestamp.fromMillis(Number((v as { __tsMs: number }).__tsMs));
        } else if (v && typeof v === 'object' && '__serverTimestamp' in (v as Record<string, unknown>)) {
          restored[k] = serverTimestamp();
        } else {
          restored[k] = v;
        }
      }
      if (!restored.updatedAt) restored.updatedAt = serverTimestamp();
      if (!restored.createdAt) restored.createdAt = serverTimestamp();

      await setDoc(doc(db, 'articles', item.id), restored);
      await removePendingArticleWrite(item.id);
      flushed += 1;
    } catch {
      failed += 1;
    }
  }
  return { flushed, failed };
}

export async function backupDeletedArticle(article: Article): Promise<void> {
  const database = await openArchiveDb();
  if (!database) return;
  const entry: DeletedArticleBackup = {
    id: article.id,
    article: serializeArticle(article),
    deletedAtMs: Date.now(),
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(STORE_DELETED, 'readwrite');
      tx.objectStore(STORE_DELETED).put(entry);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    } catch {
      database.close();
      resolve();
    }
  });
}

export async function getDeletedArticleBackups(): Promise<DeletedArticleBackup[]> {
  const database = await openArchiveDb();
  if (!database) return [];
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE_DELETED, 'readonly');
      const req = tx.objectStore(STORE_DELETED).getAll();
      req.onsuccess = () => {
        database.close();
        resolve(((req.result || []) as DeletedArticleBackup[]).sort((a, b) => b.deletedAtMs - a.deletedAtMs));
      };
      req.onerror = () => {
        database.close();
        resolve([]);
      };
    } catch {
      database.close();
      resolve([]);
    }
  });
}

export async function removeDeletedArticleBackup(id: string): Promise<void> {
  const database = await openArchiveDb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(STORE_DELETED, 'readwrite');
      tx.objectStore(STORE_DELETED).delete(id);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    } catch {
      database.close();
      resolve();
    }
  });
}

export async function getLocalArchiveStats(): Promise<LocalArchiveStats> {
  const [articles, pending, deleted] = await Promise.all([
    getAllLocalArchivedArticles({ statusFilter: 'all' }),
    getPendingArticleWrites(),
    getDeletedArticleBackups(),
  ]);

  let minYear: number | null = null;
  let maxYear: number | null = null;
  let totalBytes = 0;

  for (const art of articles) {
    const y = computePublishedYear(art);
    minYear = minYear === null ? y : Math.min(minYear, y);
    maxYear = maxYear === null ? y : Math.max(maxYear, y);
    totalBytes +=
      (art.headlineBn?.length || 0) +
      (art.headlineEn?.length || 0) +
      (art.summaryBn?.length || 0) +
      (art.summaryEn?.length || 0) +
      (art.contentBn?.length || 0) +
      (art.contentEn?.length || 0) +
      420;
  }

  return {
    totalArticles: articles.length,
    publishedArticles: articles.filter((a) => a.status === 'published').length,
    minYear,
    maxYear,
    pendingWritesCount: pending.length,
    deletedBackupsCount: deleted.length,
    estimatedKb: Math.round(totalBytes / 1024),
  };
}

export function buildArchiveExportPayload(articles: Article[]): string {
  const records = articles.map(serializeArticle);
  return JSON.stringify(
    {
      portal: 'SOMOY REPORT',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      totalArticles: records.length,
      articles: records,
    },
    null,
    2
  );
}

export function parseArchiveImportJson(rawText: string): Article[] {
  const parsed = JSON.parse(rawText) as { articles?: SerializedArticleRecord[] } | SerializedArticleRecord[];
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.articles)
    ? parsed.articles
    : [];
  return list
    .filter((item) => item && typeof item.id === 'string' && typeof item.slug === 'string')
    .map((item) => hydrateArchivedArticle(item));
}
