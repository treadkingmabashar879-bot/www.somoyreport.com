import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

dotenv.config();

const CURRENT_DIR =
  typeof __dirname !== 'undefined' && __dirname
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = (() => {
  const candidates = [
    path.basename(CURRENT_DIR) === 'dist' ? path.resolve(CURRENT_DIR, '..') : CURRENT_DIR,
    process.cwd(),
    path.resolve(CURRENT_DIR, '..'),
    CURRENT_DIR,
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, 'dist', 'index.html')) ||
      fs.existsSync(path.join(dir, 'index.html'))
    ) {
      return dir;
    }
  }
  return candidates[0];
})();

const app = express();
app.set('trust proxy', true);
const RAW_PORT = (process.env.PORT || '3000').trim();
const PORT: number | string = /^\d+$/.test(RAW_PORT) ? Number(RAW_PORT) : RAW_PORT;
const CANONICAL_DEFAULT_ORIGIN = 'https://www.somoyreport.com';

// ---------------------------------------------------------------------------
// Media Upload & Serving (registered BEFORE 256kb global JSON limit!)
// ---------------------------------------------------------------------------
const PUBLIC_UPLOADS_DIR = path.resolve(APP_ROOT, 'public', 'uploads');
const DIST_UPLOADS_DIR = path.resolve(APP_ROOT, 'dist', 'uploads');
const TMP_UPLOADS_DIR = '/tmp/cdp-uploads';

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  ogg: 'video/ogg',
  '3gp': 'video/3gpp',
};

const MAX_MEDIA_UPLOAD_BYTES = 50 * 1024 * 1024;

function ensureDir(dirPath: string) {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  } catch {
    // ignore read-only directory errors
  }
}

function isValidCanonicalMediaFileName(name: string): boolean {
  return /^med_[a-z0-9]+_[a-z0-9]+\.(jpg|jpeg|png|webp|gif|avif|mp4|m4v|webm|mov|ogv|3gp)$/i.test(
    name
  );
}

function saveUploadedBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  preferredName?: string
) {
  if (!buffer.length || buffer.length > MAX_MEDIA_UPLOAD_BYTES) {
    throw new Error('ফাইলের সাইজ ১ বাইট থেকে ৫০ এমবি-র মধ্যে হতে হবে।');
  }

  const safeOriginal = String(fileName || 'media.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
  const rawExt = (safeOriginal.split('.').pop() || '').toLowerCase();
  const mimeLower = String(mimeType || '').toLowerCase();
  let ext = rawExt && MIME_BY_EXT[rawExt] ? rawExt : '';
  if (!ext) {
    if (mimeLower.includes('png')) ext = 'png';
    else if (mimeLower.includes('webp')) ext = 'webp';
    else if (mimeLower.includes('gif')) ext = 'gif';
    else if (mimeLower.includes('avif')) ext = 'avif';
    else if (mimeLower.includes('quicktime') || mimeLower.includes('mov')) ext = 'mov';
    else if (mimeLower.includes('webm')) ext = 'webm';
    else if (mimeLower.includes('ogg')) ext = 'ogv';
    else if (mimeLower.includes('3gpp')) ext = '3gp';
    else if (mimeLower.includes('mp4') || mimeLower.startsWith('video/')) ext = 'mp4';
    else ext = 'jpg';
  }

  const finalMime =
    MIME_BY_EXT[ext] ||
    (mimeLower.startsWith('image/') || mimeLower.startsWith('video/') ? mimeLower : 'image/jpeg');
  const cleanPreferred = preferredName ? String(preferredName).trim() : '';
  const finalName = isValidCanonicalMediaFileName(cleanPreferred)
    ? cleanPreferred
    : `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.${ext}`;

  ensureDir(TMP_UPLOADS_DIR);
  fs.writeFileSync(path.join(TMP_UPLOADS_DIR, finalName), buffer);

  try {
    ensureDir(PUBLIC_UPLOADS_DIR);
    fs.writeFileSync(path.join(PUBLIC_UPLOADS_DIR, finalName), buffer);
  } catch {
    // ignore if public is read-only in production
  }

  try {
    if (fs.existsSync(path.resolve(APP_ROOT, 'dist'))) {
      ensureDir(DIST_UPLOADS_DIR);
      fs.writeFileSync(path.join(DIST_UPLOADS_DIR, finalName), buffer);
    }
  } catch {
    // ignore if dist is not writable
  }

  return {
    url: `/uploads/${finalName}`,
    fileName: finalName,
    storagePath: `uploads/${finalName}`,
    sizeBytes: buffer.length,
    mimeType: finalMime,
  };
}

const hydrationInFlight = new Map<string, Promise<string | null>>();

async function hydrateMediaFromFirestore(fileName: string): Promise<string | null> {
  const existingPromise = hydrationInFlight.get(fileName);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<string | null> => {
    try {
      const blobId = fileName.replace(/\./g, '_');
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(blobId)) return null;

      const baseDocUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/media_blobs/${encodeURIComponent(blobId)}`;
      const keyParam = `key=${encodeURIComponent(firebaseConfig.apiKey)}`;
      const metaRes = await fetch(`${baseDocUrl}?${keyParam}`);
      if (!metaRes.ok) return null;

      const metaJson = (await metaRes.json()) as {
        fields?: {
          status?: { stringValue?: string };
          chunkCount?: { integerValue?: string; doubleValue?: number };
        };
      };
      const status = metaJson.fields?.status?.stringValue;
      const rawCount =
        metaJson.fields?.chunkCount?.integerValue ?? metaJson.fields?.chunkCount?.doubleValue;
      const chunkCount = Number(rawCount || 0);
      if (status !== 'ready' || !Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > 80) {
        return null;
      }

      const buffers: Buffer[] = new Array(chunkCount);
      const BATCH_SIZE = 6;
      for (let start = 0; start < chunkCount; start += BATCH_SIZE) {
        const end = Math.min(chunkCount, start + BATCH_SIZE);
        const batchIndices: number[] = [];
        for (let i = start; i < end; i++) batchIndices.push(i);

        await Promise.all(
          batchIndices.map(async (idx) => {
            const chunkRes = await fetch(`${baseDocUrl}/chunks/${idx}?${keyParam}`);
            if (!chunkRes.ok) {
              throw new Error(`Missing media chunk ${idx}`);
            }
            const chunkJson = (await chunkRes.json()) as {
              fields?: {
                dataBase64?: { stringValue?: string };
              };
            };
            const b64 = chunkJson.fields?.dataBase64?.stringValue;
            if (!b64) {
              throw new Error(`Empty media chunk ${idx}`);
            }
            buffers[idx] = Buffer.from(b64, 'base64');
          })
        );
      }

      const fullBuffer = Buffer.concat(buffers);
      if (!fullBuffer.length) return null;

      ensureDir(TMP_UPLOADS_DIR);
      const tmpTarget = path.join(TMP_UPLOADS_DIR, fileName);
      const atomicStaging = `${tmpTarget}.${Date.now()}.tmp`;
      fs.writeFileSync(atomicStaging, fullBuffer);
      fs.renameSync(atomicStaging, tmpTarget);

      try {
        ensureDir(PUBLIC_UPLOADS_DIR);
        fs.writeFileSync(path.join(PUBLIC_UPLOADS_DIR, fileName), fullBuffer);
      } catch {
        // ignore read-only public dir
      }
      try {
        if (fs.existsSync(path.resolve(APP_ROOT, 'dist'))) {
          ensureDir(DIST_UPLOADS_DIR);
          fs.writeFileSync(path.join(DIST_UPLOADS_DIR, fileName), fullBuffer);
        }
      } catch {
        // ignore
      }

      return tmpTarget;
    } catch {
      return null;
    } finally {
      hydrationInFlight.delete(fileName);
    }
  })();

  hydrationInFlight.set(fileName, task);
  return task;
}

app.post(
  '/api/media/upload',
  express.raw({ type: ['application/octet-stream', 'image/*', 'video/*'], limit: '55mb' }),
  express.json({ limit: '30mb' }),
  (req, res) => {
    try {
      if (Buffer.isBuffer(req.body)) {
        const headerName = String(req.header('x-file-name') || 'media.bin');
        let rawName = headerName;
        try {
          rawName = decodeURIComponent(headerName);
        } catch {
          rawName = headerName;
        }
        const preferredName = String(req.header('x-media-id') || '').trim();
        const rawMime = String(req.header('x-mime-type') || req.header('content-type') || 'application/octet-stream');
        res.json(saveUploadedBuffer(req.body, rawName, rawMime, preferredName));
        return;
      }

      const { fileName, mimeType, dataBase64, mediaId } = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        dataBase64?: string;
        mediaId?: string;
      };

      if (!dataBase64 || typeof dataBase64 !== 'string') {
        res.status(400).json({ error: 'কোনো মিডিয়া ডেটা পাওয়া যায়নি।' });
        return;
      }

      const base64Clean = dataBase64.includes(',') ? dataBase64.split(',').pop() || '' : dataBase64;
      const buffer = Buffer.from(base64Clean, 'base64');
      res.json(
        saveUploadedBuffer(buffer, fileName || 'media.bin', mimeType || 'application/octet-stream', mediaId)
      );
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'মিডিয়া আপলোড করতে সমস্যা হয়েছে।',
      });
    }
  }
);

app.get('/uploads/:fileName', async (req, res) => {
  const fileName = String(req.params.fileName || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) {
    res.status(400).end();
    return;
  }

  const candidates = [
    path.join(PUBLIC_UPLOADS_DIR, fileName),
    path.join(DIST_UPLOADS_DIR, fileName),
    path.join(TMP_UPLOADS_DIR, fileName),
  ];

  let found = candidates.find((p) => fs.existsSync(p)) || null;
  if (!found) {
    found = await hydrateMediaFromFirestore(fileName);
  }
  if (!found) {
    res.status(404).end();
    return;
  }

  const ext = (fileName.split('.').pop() || 'jpg').toLowerCase();
  res.type(MIME_BY_EXT[ext] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(found);
});

// ---------------------------------------------------------------------------
// Evergreen News Archive Mirror (Zero-Loss Local Disk Backup & Fast Fallback)
// ---------------------------------------------------------------------------
const ARCHIVE_MIRROR_FILES = [
  '/tmp/cdp-news-archive.json',
  path.resolve(APP_ROOT, 'public', 'evergreen-archive.json'),
];

interface ArchivedNewsEntry {
  id: string;
  slug: string;
  status?: string;
  categorySlug?: string;
  publishedYear?: number;
  publishedAtMs?: number;
  updatedAtMs?: number;
  headlineBn?: string;
  headlineEn?: string;
  summaryBn?: string;
  summaryEn?: string;
  seoTitle?: string;
  seoDescription?: string;
  featuredImage?: string;
  galleryImages?: string[];
  videoUrl?: string;
  authorName?: string;
  tags?: string[];
  searchTokens?: string[];
  [key: string]: unknown;
}

let archiveMirrorCache: Map<string, ArchivedNewsEntry> | null = null;

function loadArchiveMirrorMap(): Map<string, ArchivedNewsEntry> {
  if (archiveMirrorCache) return archiveMirrorCache;
  const map = new Map<string, ArchivedNewsEntry>();
  for (const filePath of ARCHIVE_MIRROR_FILES) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
        articles?: ArchivedNewsEntry[];
      };
      if (Array.isArray(raw.articles)) {
        for (const art of raw.articles) {
          if (art && typeof art.id === 'string' && typeof art.slug === 'string') {
            map.set(art.id, art);
          }
        }
      }
      if (map.size > 0) break;
    } catch {
      // try next mirror file
    }
  }
  archiveMirrorCache = map;
  return map;
}

function persistArchiveMirrorMap(map: Map<string, ArchivedNewsEntry>) {
  const ordered = Array.from(map.values()).sort(
    (a, b) => Number(b.publishedAtMs || b.updatedAtMs || 0) - Number(a.publishedAtMs || a.updatedAtMs || 0)
  );
  const payload = JSON.stringify({
    portal: 'SOMOY REPORT',
    updatedAt: new Date().toISOString(),
    total: ordered.length,
    articles: ordered,
  });
  for (const filePath of ARCHIVE_MIRROR_FILES) {
    try {
      ensureDir(path.dirname(filePath));
      fs.writeFileSync(filePath, payload, 'utf-8');
    } catch {
      // ignore read-only paths in containerized deployments
    }
  }
}

app.post('/api/archive/sync', express.json({ limit: '15mb' }), (req, res) => {
  try {
    const incoming = Array.isArray(req.body?.articles) ? (req.body.articles as ArchivedNewsEntry[]) : [];
    const map = loadArchiveMirrorMap();
    let upserted = 0;
    for (const art of incoming) {
      if (!art || typeof art.id !== 'string' || typeof art.slug !== 'string') continue;
      if (art.status && art.status !== 'published') continue;
      map.set(art.id, art);
      upserted += 1;
    }
    if (upserted > 0) {
      persistArchiveMirrorMap(map);
    }
    res.json({ ok: true, upserted, total: map.size });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Archive sync failed' });
  }
});

app.get('/api/archive/articles', (req, res) => {
  const map = loadArchiveMirrorMap();
  const q = String(req.query.q || '').trim().toLowerCase();
  const category = String(req.query.category || '').trim().toLowerCase();
  const tag = String(req.query.tag || '').trim().toLowerCase();
  const slug = String(req.query.slug || '').trim().toLowerCase();
  const id = String(req.query.id || '').trim();
  const year = Number(req.query.year || 0);
  const maxLimit = Math.min(Math.max(Number(req.query.limit || 100), 1), 1000);

  const items = Array.from(map.values())
    .filter((art) => {
      if (art.status && art.status !== 'published') return false;
      if (id && String(art.id || '') !== id) return false;
      if (slug && String(art.slug || '').toLowerCase() !== slug) return false;
      if (category && category !== 'all' && String(art.categorySlug || '').toLowerCase() !== category) {
        return false;
      }
      if (tag && !(Array.isArray(art.tags) && art.tags.some((t) => String(t).toLowerCase() === tag))) {
        return false;
      }
      if (year >= 1970 && Number(art.publishedYear || 0) !== year) return false;
      if (!q) return true;
      const hay = [
        art.headlineBn,
        art.headlineEn,
        art.summaryBn,
        art.summaryEn,
        art.authorName,
        art.categorySlug,
        art.slug,
        String(art.publishedYear || ''),
        ...(Array.isArray(art.tags) ? art.tags : []),
        ...(Array.isArray(art.searchTokens) ? art.searchTokens : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => Number(b.publishedAtMs || b.updatedAtMs || 0) - Number(a.publishedAtMs || a.updatedAtMs || 0))
    .slice(0, maxLimit);

  res.json({ articles: items, totalArchived: map.size });
});

app.use(express.json({ limit: '256kb' }));

// Lightweight session visitor counter for real server-side visit metrics
let todayKey = new Date().toISOString().slice(0, 10);
let todayVisitors = 0;
let totalViews = 0;

function resetIfNewDay() {
  const currentDay = new Date().toISOString().slice(0, 10);
  if (currentDay !== todayKey) {
    todayKey = currentDay;
    todayVisitors = 0;
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'somoy-report', domain: 'www.somoyreport.com' });
});

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBufferFromDir(rootDir: string, archivePrefix: string): Buffer {
  const files: { absPath: string; relPath: string }[] = [];

  const walk = (dir: string, relBase: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '.DS_Store' || entry.name.endsWith('.tmp')) continue;
      const abs = path.join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile()) {
        files.push({ absPath: abs, relPath: `${archivePrefix}/${rel}` });
      }
    }
  };

  walk(rootDir, '');

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const file of files) {
    const raw = fs.readFileSync(file.absPath);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const nameBuf = Buffer.from(file.relPath, 'utf8');
    const fileCrc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // Deflate
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(fileCrc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(fileCrc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

app.get('/api/download-dist', (_req, res) => {
  try {
    const distPath = path.resolve(APP_ROOT, 'dist');
    if (!fs.existsSync(distPath) || !fs.existsSync(path.join(distPath, 'index.html'))) {
      res.status(404).json({ error: 'dist folder not built yet. Run npm run build first.' });
      return;
    }

    const zipBuffer = createZipBufferFromDir(distPath, 'dist');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="somoyreport-dist.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(zipBuffer);
  } catch (err) {
    console.error('Failed to zip dist folder:', err);
    res.status(500).json({ error: 'Failed to create dist zip archive.' });
  }
});

app.post('/api/analytics/view', (_req, res) => {
  resetIfNewDay();
  todayVisitors += 1;
  totalViews += 1;
  res.status(204).end();
});

app.get('/api/analytics/summary', (_req, res) => {
  resetIfNewDay();
  res.json({ todayKey, todayVisitors, totalViews });
});

// ---------------------------------------------------------------------------
// AI News Desk (12-Hour National News Curation without Source References)
// ---------------------------------------------------------------------------
const VALID_CATEGORY_SLUGS = [
  'bangladesh',
  'international',
  'politics',
  'business',
  'economy',
  'sports',
  'technology',
  'entertainment',
  'jobs',
  'education',
  'health',
  'religion',
  'lifestyle',
  'opinion',
];

interface AiDeskConfig {
  enabled: boolean;
  intervalHours: number;
  articlesPerRun: number;
  focusCategories: string[];
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunStatus: 'idle' | 'running' | 'success' | 'error';
  lastRunMessage: string | null;
  scheduleVersion?: number;
}

interface AiDraftedArticle {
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

interface AiDeskState {
  config: AiDeskConfig;
  pendingDrafts: AiDraftedArticle[];
}

const AI_STATE_FILE = '/tmp/cdp-ai-desk-state.json';

function computeNextRunIso(lastRunIso: string | null, intervalHours: number, enabled: boolean): string | null {
  if (!enabled) return null;
  const baseMs = lastRunIso ? Date.parse(lastRunIso) : Date.now();
  return new Date(baseMs + intervalHours * 3600 * 1000).toISOString();
}

function filterNonExpiredDrafts(drafts: AiDraftedArticle[], maxAgeHours = 24): AiDraftedArticle[] {
  const maxAgeMs = Math.max(maxAgeHours, 1) * 3600 * 1000;
  const nowMs = Date.now();
  return drafts.filter((d) => {
    const genMs = d.generatedAt ? Date.parse(d.generatedAt) : 0;
    return Number.isFinite(genMs) && genMs > 0 && nowMs - genMs < maxAgeMs;
  });
}

function loadAiState(): AiDeskState {
  const defaultState: AiDeskState = {
    config: {
      enabled: true,
      intervalHours: 24,
      articlesPerRun: 5,
      focusCategories: ['bangladesh', 'politics', 'economy', 'international', 'technology', 'sports'],
      lastRunAt: null,
      nextRunAt: null,
      lastRunStatus: 'idle',
      lastRunMessage: null,
      scheduleVersion: 2,
    },
    pendingDrafts: [],
  };
  try {
    if (fs.existsSync(AI_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AI_STATE_FILE, 'utf-8')) as Partial<AiDeskState>;
      const isLegacySchedule = (parsed.config?.scheduleVersion || 1) < 2;
      const intervalHours = isLegacySchedule ? 24 : parsed.config?.intervalHours || 24;
      const enabled = parsed.config?.enabled ?? defaultState.config.enabled;
      const lastRunAt = parsed.config?.lastRunAt ?? null;
      return {
        config: {
          ...defaultState.config,
          ...(parsed.config || {}),
          intervalHours,
          scheduleVersion: 2,
          nextRunAt: isLegacySchedule
            ? computeNextRunIso(lastRunAt, intervalHours, enabled)
            : parsed.config?.nextRunAt ?? computeNextRunIso(lastRunAt, intervalHours, enabled),
          lastRunStatus:
            parsed.config?.lastRunStatus === 'running' ? 'idle' : parsed.config?.lastRunStatus || 'idle',
        },
        pendingDrafts: filterNonExpiredDrafts(
          Array.isArray(parsed.pendingDrafts) ? parsed.pendingDrafts : [],
          intervalHours
        ),
      };
    }
  } catch {
    // ignore corrupt temp state
  }
  return defaultState;
}

let aiState: AiDeskState = loadAiState();
let curationInFlight: Promise<AiDraftedArticle[]> | null = null;
let lastBackgroundAttemptMs = 0;

function saveAiState() {
  try {
    fs.writeFileSync(AI_STATE_FILE, JSON.stringify(aiState, null, 2), 'utf-8');
  } catch {
    // ignore filesystem errors in ephemeral containers
  }
}

function pruneExpiredPendingDrafts(): boolean {
  const before = aiState.pendingDrafts.length;
  const maxAgeHours = aiState.config.intervalHours || 24;
  aiState.pendingDrafts = filterNonExpiredDrafts(aiState.pendingDrafts, maxAgeHours);
  if (aiState.pendingDrafts.length !== before) {
    saveAiState();
    return true;
  }
  return false;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function sanitizeNoReferencesText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\((?:সূত্র|Source|Via|According to)[^)]*\)/gi, '')
    .replace(/(?:^|\n)\s*(?:সূত্র|তথ্যসূত্র|Source|Reference)\s*[:：].*$/gim, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeNoReferencesHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<a\b[^>]*>(.*?)<\/a>/gi, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[\d+\]/g, '')
    .replace(/<p[^>]*>\s*(?:সূত্র|তথ্যসূত্র|Source|Reference)\s*[:：].*?<\/p>/gi, '')
    .replace(/(?:সূত্র|তথ্যসূত্র)\s*[:：][^\n<]*/gi, '')
    .trim();
}

function makeSlug(text: string, fallbackIndex: number): string {
  const cleaned = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 110);
  const stamp = Date.now().toString(36).slice(-5);
  return cleaned.length >= 4 ? `${cleaned}-${stamp}` : `national-report-${stamp}-${fallbackIndex}`;
}

interface LiveNewsBrief {
  title: string;
  summary: string;
  pubDate: string;
}

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(re);
  return match ? decodeXmlEntities(match[1]) : '';
}

async function fetchSingleFeed(url: string): Promise<LiveNewsBrief[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SomoyReportBot/1.0)' },
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    const itemMatches = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
    const items: LiveNewsBrief[] = [];

    for (const rawItem of itemMatches.slice(0, 10)) {
      let title = extractXmlTag(rawItem, 'title')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+-\s+[^-]+$/, '') // strip trailing " - Media Outlet"
        .replace(/\s+/g, ' ')
        .trim();
      title = sanitizeNoReferencesText(title);

      const rawDesc = extractXmlTag(rawItem, 'description')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const summary = sanitizeNoReferencesText(rawDesc).slice(0, 220);
      const pubDate = extractXmlTag(rawItem, 'pubDate').trim();

      if (title.length >= 12) {
        items.push({ title, summary, pubDate });
      }
    }
    return items;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLiveBangladeshNewsBriefs(): Promise<LiveNewsBrief[]> {
  const feeds = [
    'https://news.google.com/rss?hl=bn&gl=BD&ceid=BD:bn',
    'https://news.google.com/rss?hl=en-BD&gl=BD&ceid=BD:en',
    'https://feeds.bbci.co.uk/bengali/rss.xml',
    'https://www.thedailystar.net/rss.xml',
  ];

  const results = await Promise.allSettled(feeds.map((u) => fetchSingleFeed(u)));
  const combined: LiveNewsBrief[] = [];
  const seen = new Set<string>();

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      const key = item.title.toLowerCase().slice(0, 60);
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(item);
      }
    }
  }
  return combined.slice(0, 18);
}

async function runAiNewsCuration(options?: {
  count?: number;
  categories?: string[];
  existingHeadlines?: string[];
  persistToPending?: boolean;
}): Promise<AiDraftedArticle[]> {
  if (curationInFlight) {
    return curationInFlight;
  }

  const runPromise = (async () => {
    const ai = getGeminiClient();
    const count = Math.min(Math.max(Number(options?.count || aiState.config.articlesPerRun || 5), 1), 8);
    const categories = (options?.categories?.length ? options.categories : aiState.config.focusCategories).filter(
      (c) => VALID_CATEGORY_SLUGS.includes(c)
    );
    const activeCategories = categories.length > 0 ? categories : ['bangladesh', 'politics', 'economy'];
    const excludeList = (options?.existingHeadlines || []).slice(0, 25);

    aiState.config.lastRunStatus = 'running';
    aiState.config.lastRunMessage = null;
    saveAiState();

    const liveBriefs = await fetchLiveBangladeshNewsBriefs();
    const nowDateStr = new Date().toISOString();

    const systemInstruction = [
      'You are the Chief News Editor of an independent bilingual (Bengali and English) national news portal focused on Bangladesh and key world developments.',
      'You will receive a set of live national and international wire briefs from today.',
      'Select the most significant, diverse, high-impact stories and compose completely original, polished journalistic news reports in BOTH fluent Bengali (বাংলা) and crisp international-standard English.',
      'CRITICAL STRICT RULE: Never include ANY external source names, newspaper names, TV channel names, agency names, journalist names from other outlets, website URLs, domain names, bracketed citations like [1], or phrases such as "সূত্র:", "জানা গেছে ... থেকে", "according to", "reported by", or "source:" anywhere in headlines, summaries, or article content.',
      'Write every article as clean direct reporting ready for editorial photo attachment and admin approval.',
      'Ensure each article body (contentBn and contentEn) is well-structured HTML using <p>, <h2>, and optional <blockquote> tags with 3 to 4 crisp, informative paragraphs.',
    ].join(' ');

    const briefsText =
      liveBriefs.length > 0
        ? liveBriefs
            .map(
              (b, i) =>
                `${i + 1}. [${b.pubDate || 'Today'}] ${b.title}${b.summary && b.summary !== b.title ? ` — ${b.summary}` : ''}`
            )
            .join('\n')
        : 'Focus on the top current national priorities in Bangladesh: governance, banking/economy, infrastructure, technology, education, and cricket/sports.';

    const prompt = [
      `Current timestamp: ${nowDateStr}.`,
      `Today's live wire briefs:\n${briefsText}`,
      `Select and write ${count} distinct, high-priority news reports covering Bangladesh and major developments matching these categories where applicable: ${activeCategories.join(', ')}.`,
      excludeList.length > 0
        ? `Do NOT repeat or rewrite these existing headlines already in our newsroom:\n- ${excludeList.join('\n- ')}`
        : '',
      'For each article provide:',
      '- headlineBn & headlineEn: compelling original newspaper headlines',
      '- subheadlineBn & subheadlineEn: informative 1-line deck',
      '- summaryBn & summaryEn: 2-sentence executive summary',
      '- contentBn & contentEn: crisp 3-4 paragraph HTML news report (NO links, NO source citations, NO external media outlet names)',
      `- categorySlug: must be one of [${VALID_CATEGORY_SLUGS.join(', ')}]`,
      '- tags: 2 to 4 short lowercase topic slugs (letters, numbers, hyphens only)',
      '- seoTitle, seoDescription, seoKeywords',
      '- isFeatured: true for the top 1-2 biggest national stories, false otherwise',
      '- isBreaking: true only if urgent breaking development, false otherwise',
      '- photoSuggestionBn & photoSuggestionEn: a short note describing what kind of photo the admin should attach before publishing (e.g., "ঢাকা মেট্রোরেল স্টেশনের দৃশ্য" / "Dhaka metro rail station exterior").',
    ]
      .filter(Boolean)
      .join('\n\n');

    const responseSchema = {
      type: 'object',
      properties: {
        articles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              headlineBn: { type: 'string' },
              headlineEn: { type: 'string' },
              subheadlineBn: { type: 'string' },
              subheadlineEn: { type: 'string' },
              summaryBn: { type: 'string' },
              summaryEn: { type: 'string' },
              contentBn: { type: 'string' },
              contentEn: { type: 'string' },
              categorySlug: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
              seoTitle: { type: 'string' },
              seoDescription: { type: 'string' },
              seoKeywords: { type: 'string' },
              isFeatured: { type: 'boolean' },
              isBreaking: { type: 'boolean' },
              photoSuggestionBn: { type: 'string' },
              photoSuggestionEn: { type: 'string' },
            },
            required: [
              'headlineBn',
              'headlineEn',
              'summaryBn',
              'summaryEn',
              'contentBn',
              'contentEn',
              'categorySlug',
              'photoSuggestionBn',
              'photoSuggestionEn',
            ],
          },
        },
      },
      required: ['articles'],
    };

    let interaction;
    const candidateModels: Array<{
      model: string;
      thinkingLevel: 'minimal' | 'low';
      timeoutMs: number;
    }> = [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 55000 },
      { model: 'gemini-helium', thinkingLevel: 'minimal', timeoutMs: 55000 },
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 55000 },
    ];
    let lastErr: unknown = null;

    for (const candidate of candidateModels) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        interaction = await Promise.race([
          ai.interactions.create({
            model: candidate.model,
            input: prompt,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: candidate.thinkingLevel },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: responseSchema,
            },
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`${candidate.model} timed out`)),
              candidate.timeoutMs
            );
          }),
        ]);
        break;
      } catch (err) {
        lastErr = err;
        console.warn(
          `[AI Desk] Model ${candidate.model} failed:`,
          err instanceof Error ? err.message : err
        );
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    if (!interaction) {
      throw lastErr instanceof Error ? lastErr : new Error('AI news generation failed.');
    }

    const rawText = (interaction.output_text || '').trim();
    const jsonCleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    let parsed: { articles?: Array<Record<string, unknown>> } = {};
    try {
      parsed = JSON.parse(jsonCleaned);
    } catch {
      const start = jsonCleaned.indexOf('{');
      const end = jsonCleaned.lastIndexOf('}');
      if (start >= 0 && end > start) {
        parsed = JSON.parse(jsonCleaned.slice(start, end + 1));
      } else {
        throw new Error('AI returned an unexpected format. Please retry.');
      }
    }

    const items = Array.isArray(parsed.articles) ? parsed.articles : [];
    const nowIso = new Date().toISOString();

    const drafted: AiDraftedArticle[] = items.slice(0, count).map((item, idx) => {
      const rawCat = String(item.categorySlug || 'bangladesh').toLowerCase().trim();
      const categorySlug = VALID_CATEGORY_SLUGS.includes(rawCat) ? rawCat : 'bangladesh';
      const headlineBn = sanitizeNoReferencesText(String(item.headlineBn || '')).slice(0, 280);
      const headlineEn = sanitizeNoReferencesText(String(item.headlineEn || '')).slice(0, 280);
      const rawTags = Array.isArray(item.tags) ? item.tags : [];
      const cleanTags = rawTags
        .map((t) =>
          String(t)
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-|-$/g, '')
        )
        .filter(Boolean)
        .slice(0, 6);

      return {
        draftKey: `ai_${Date.now().toString(36)}_${idx}`,
        slug: makeSlug(headlineEn || `bangladesh-news-${idx + 1}`, idx),
        headlineBn,
        headlineEn,
        subheadlineBn: sanitizeNoReferencesText(String(item.subheadlineBn || '')).slice(0, 380),
        subheadlineEn: sanitizeNoReferencesText(String(item.subheadlineEn || '')).slice(0, 380),
        summaryBn: sanitizeNoReferencesText(String(item.summaryBn || '')).slice(0, 950),
        summaryEn: sanitizeNoReferencesText(String(item.summaryEn || '')).slice(0, 950),
        contentBn: sanitizeNoReferencesHtml(String(item.contentBn || '')).slice(0, 100000),
        contentEn: sanitizeNoReferencesHtml(String(item.contentEn || '')).slice(0, 100000),
        categorySlug,
        tags: cleanTags,
        seoTitle: sanitizeNoReferencesText(String(item.seoTitle || headlineEn || headlineBn)).slice(0, 175),
        seoDescription: sanitizeNoReferencesText(
          String(item.seoDescription || item.summaryEn || item.summaryBn || '')
        ).slice(0, 380),
        seoKeywords: sanitizeNoReferencesText(String(item.seoKeywords || cleanTags.join(', '))).slice(0, 380),
        isFeatured: Boolean(item.isFeatured),
        isBreaking: Boolean(item.isBreaking),
        photoSuggestionBn: sanitizeNoReferencesText(
          String(item.photoSuggestionBn || 'সংবাদের বিষয় অনুযায়ী একটি প্রাসঙ্গিক ছবি যুক্ত করুন')
        ).slice(0, 260),
        photoSuggestionEn: sanitizeNoReferencesText(
          String(item.photoSuggestionEn || 'Attach a relevant editorial photo matching this report')
        ).slice(0, 260),
        generatedAt: nowIso,
      };
    });

    aiState.config.lastRunAt = nowIso;
    aiState.config.nextRunAt = computeNextRunIso(nowIso, aiState.config.intervalHours, aiState.config.enabled);
    aiState.config.lastRunStatus = 'success';
    aiState.config.lastRunMessage = `${drafted.length} টি নতুন সংবাদ সংগ্রহ করা হয়েছে (পুরোনো অপ্রকাশিত ড্রাফট স্বয়ংক্রিয়ভাবে সরানো হয়েছে)।`;
    if (options?.persistToPending !== false && drafted.length > 0) {
      // Replace any previous unpublished drafts so stale news never piles up in waiting
      aiState.pendingDrafts = drafted.slice(0, 15);
    }
    saveAiState();

    return drafted;
  })();

  curationInFlight = runPromise;
  try {
    return await runPromise;
  } catch (err) {
    aiState.config.lastRunStatus = 'error';
    aiState.config.lastRunMessage = err instanceof Error ? err.message : 'AI curation failed.';
    saveAiState();
    throw err;
  } finally {
    curationInFlight = null;
  }
}

app.get('/api/ai-desk/status', (_req, res) => {
  pruneExpiredPendingDrafts();
  res.json({
    config: aiState.config,
    pendingCount: aiState.pendingDrafts.length,
  });
});

app.post('/api/ai-desk/config', (req, res) => {
  const { enabled, intervalHours, articlesPerRun, focusCategories } = req.body || {};
  if (typeof enabled === 'boolean') aiState.config.enabled = enabled;
  if (typeof intervalHours === 'number' && intervalHours >= 1 && intervalHours <= 72) {
    aiState.config.intervalHours = Math.round(intervalHours);
  }
  if (typeof articlesPerRun === 'number' && articlesPerRun >= 1 && articlesPerRun <= 8) {
    aiState.config.articlesPerRun = Math.round(articlesPerRun);
  }
  if (Array.isArray(focusCategories)) {
    const valid = focusCategories.filter((c) => typeof c === 'string' && VALID_CATEGORY_SLUGS.includes(c));
    if (valid.length > 0) aiState.config.focusCategories = valid;
  }
  aiState.config.nextRunAt = computeNextRunIso(
    aiState.config.lastRunAt,
    aiState.config.intervalHours,
    aiState.config.enabled
  );
  saveAiState();
  res.json({ config: aiState.config });
});

app.post('/api/ai-desk/curate', async (req, res) => {
  try {
    const { count, categories, existingHeadlines, async: runAsync } = req.body || {};
    const curateOptions = {
      count: typeof count === 'number' ? count : undefined,
      categories: Array.isArray(categories) ? categories : undefined,
      existingHeadlines: Array.isArray(existingHeadlines) ? existingHeadlines : undefined,
      persistToPending: true,
    };

    if (runAsync) {
      if (!curationInFlight) {
        aiState.config.lastRunStatus = 'running';
        aiState.config.lastRunMessage = null;
        saveAiState();
        runAiNewsCuration(curateOptions).catch((err) => {
          console.warn('[AI Desk] Background curate notice:', err instanceof Error ? err.message : err);
        });
      }
      res.status(202).json({
        started: true,
        config: aiState.config,
        pendingCount: aiState.pendingDrafts.length,
      });
      return;
    }

    const drafted = await runAiNewsCuration(curateOptions);
    console.log(`[AI Desk] Curated ${drafted.length} articles (pending=${aiState.pendingDrafts.length})`);
    res.json({
      articles: drafted,
      config: aiState.config,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI news curation failed.';
    console.error('[AI Desk] Curate error:', msg);
    res.status(500).json({ error: msg, config: aiState.config });
  }
});

app.get('/api/ai-desk/pending', (_req, res) => {
  pruneExpiredPendingDrafts();
  console.log(`[AI Desk] Pending fetched: ${aiState.pendingDrafts.length}`);
  res.json({
    articles: aiState.pendingDrafts,
    config: aiState.config,
  });
});

app.post('/api/ai-desk/ack-pending', (req, res) => {
  const { draftKeys } = (req.body || {}) as { draftKeys?: string[] };
  if (Array.isArray(draftKeys) && draftKeys.length > 0) {
    const ackSet = new Set(draftKeys);
    aiState.pendingDrafts = aiState.pendingDrafts.filter((d) => !ackSet.has(d.draftKey));
  } else {
    aiState.pendingDrafts = [];
  }
  saveAiState();
  res.json({
    pendingCount: aiState.pendingDrafts.length,
    config: aiState.config,
  });
});

app.post('/api/ai-desk/claim-pending', (_req, res) => {
  const claimed = [...aiState.pendingDrafts];
  aiState.pendingDrafts = [];
  saveAiState();
  res.json({
    articles: claimed,
    config: aiState.config,
  });
});

async function runScheduledAiBatchIfDue() {
  pruneExpiredPendingDrafts();
  if (!aiState.config.enabled || curationInFlight) return;

  const nowMs = Date.now();
  const lastMs = aiState.config.lastRunAt ? Date.parse(aiState.config.lastRunAt) : 0;
  const intervalMs = (aiState.config.intervalHours || 24) * 3600 * 1000;

  // If last run succeeded recently, wait full 24h interval
  if (lastMs > 0 && nowMs - lastMs < intervalMs) return;
  // Back off 30 minutes after a failed background attempt
  if (lastBackgroundAttemptMs > 0 && nowMs - lastBackgroundAttemptMs < 30 * 60 * 1000) return;

  lastBackgroundAttemptMs = nowMs;
  try {
    await runAiNewsCuration({ persistToPending: true });
  } catch (err) {
    console.warn(
      'Scheduled AI News Desk run skipped:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

// Run initial AI batch 5s after boot if never completed yet, then check every 5 minutes for 24h schedule
if (!process.env.VERCEL) {
  setTimeout(() => {
    if (!aiState.config.lastRunAt && aiState.pendingDrafts.length === 0) {
      runScheduledAiBatchIfDue().catch(() => {});
    }
  }, 5000);

  setInterval(() => {
    runScheduledAiBatchIfDue().catch(() => {});
  }, 5 * 60 * 1000);
}


// Helper to fetch published articles from Firestore REST API (no Admin IAM needed for public published docs)
async function fetchPublishedArticleSlugs(): Promise<
  Array<{ slug: string; headline: string; updatedAt: string; publishedAt: string }>
> {
  try {
    const projectId = firebaseConfig.projectId;
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

    const body = {
      structuredQuery: {
        from: [{ collectionId: 'articles' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 200,
      },
    };

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{
      document?: {
        fields?: Record<string, { stringValue?: string; timestampValue?: string }>;
        updateTime?: string;
      };
    }>;

    return rows
      .filter((r) => r.document?.fields?.slug?.stringValue)
      .map((r) => {
        const f = r.document!.fields!;
        return {
          slug: f.slug.stringValue!,
          headline: f.headlineEn?.stringValue || f.headlineBn?.stringValue || f.slug.stringValue!,
          publishedAt: f.publishedAt?.timestampValue || new Date().toISOString(),
          updatedAt: r.document?.updateTime || new Date().toISOString(),
        };
      });
  } catch {
    return [];
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isInternalPreviewOriginHost(hostOrUrl: string): boolean {
  const cleaned = (hostOrUrl || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .toLowerCase();
  if (!cleaned) return true;
  return (
    cleaned === 'localhost' ||
    cleaned === '127.0.0.1' ||
    cleaned === '[::1]' ||
    cleaned.endsWith('.run.app') ||
    cleaned.endsWith('.googleusercontent.com') ||
    cleaned.endsWith('.aistudio.google.com')
  );
}

function resolveBaseUrl(req: express.Request): string {
  const forwardedHost = (req.get('x-forwarded-host') || req.get('host') || '').trim();
  if (forwardedHost && !isInternalPreviewOriginHost(forwardedHost)) {
    const proto =
      (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim() || 'https';
    return `${proto}://${forwardedHost}`;
  }
  const explicitSite = (process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (explicitSite && /^https?:\/\//i.test(explicitSite)) {
    return explicitSite;
  }
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && configured !== 'MY_APP_URL' && !isInternalPreviewOriginHost(configured)) {
    return configured;
  }
  return CANONICAL_DEFAULT_ORIGIN;
}

const DEFAULT_OG_IMAGE_PATH = '/assets/aistudio/6a3f0c59-c29a-4275-bc3a-3e3343a50608_8fc8e80b.png';

function extractYouTubeThumbServer(videoUrl?: string): string | null {
  const raw = (videoUrl || '').trim();
  if (!raw) return null;
  const match = raw.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
  );
  return match ? `https://img.youtube.com/vi/${match[1]}/hqdefault.jpg` : null;
}

function resolvePublicAssetUrl(rawImage: string | undefined, baseUrl: string): string {
  const trimmed = (rawImage || '').trim();
  if (trimmed && !trimmed.startsWith('data:') && !trimmed.startsWith('blob:')) {
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    return `${baseUrl}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
  }
  return `${baseUrl}${DEFAULT_OG_IMAGE_PATH}`;
}

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface SocialMetaPayload {
  title: string;
  description: string;
  image: string;
  url: string;
  type: 'website' | 'article';
  siteName: string;
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<
    string,
    {
      stringValue?: string;
      arrayValue?: { values?: Array<{ stringValue?: string }> };
    }
  >;
}

function mapFirestoreDocToSocialArticle(docObj: FirestoreRestDoc): ArchivedNewsEntry | null {
  const f = docObj.fields;
  if (!f) return null;
  const status = f.status?.stringValue || '';
  if (status && status !== 'published') return null;
  const docId = docObj.name ? docObj.name.split('/').pop() || '' : '';
  const gallery = (f.galleryImages?.arrayValue?.values || [])
    .map((v) => v.stringValue || '')
    .filter(Boolean);
  return {
    id: docId,
    slug: f.slug?.stringValue || '',
    status,
    headlineBn: f.headlineBn?.stringValue || '',
    headlineEn: f.headlineEn?.stringValue || '',
    summaryBn: f.summaryBn?.stringValue || '',
    summaryEn: f.summaryEn?.stringValue || '',
    seoTitle: f.seoTitle?.stringValue || '',
    seoDescription: f.seoDescription?.stringValue || '',
    featuredImage: f.featuredImage?.stringValue || '',
    galleryImages: gallery,
    videoUrl: f.videoUrl?.stringValue || '',
  };
}

async function findPublishedArticleForMeta(params: {
  articleId?: string;
  slug?: string;
}): Promise<ArchivedNewsEntry | null> {
  const cleanId = (params.articleId || '').trim();
  const cleanSlug = (params.slug || '').trim().toLowerCase();
  if (!cleanId && !cleanSlug) return null;

  const mirror = loadArchiveMirrorMap();
  if (cleanId && mirror.has(cleanId)) {
    const entry = mirror.get(cleanId)!;
    if (!entry.status || entry.status === 'published') return entry;
  }
  if (cleanSlug) {
    for (const art of mirror.values()) {
      if ((art.slug || '').toLowerCase() === cleanSlug && (!art.status || art.status === 'published')) {
        return art;
      }
    }
  }

  const projectId = firebaseConfig.projectId;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const keyParam = `key=${encodeURIComponent(firebaseConfig.apiKey)}`;

  const fetchDocById = async (docId: string): Promise<ArchivedNewsEntry | null> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/articles/${encodeURIComponent(docId)}?${keyParam}`;
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as FirestoreRestDoc;
      return mapFirestoreDocToSocialArticle(docJson);
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  };

  const fetchDocBySlug = async (slugValue: string): Promise<ArchivedNewsEntry | null> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(dbId)}/documents:runQuery?${keyParam}`;
      const resp = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'articles' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'status' },
                      op: 'EQUAL',
                      value: { stringValue: 'published' },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'slug' },
                      op: 'EQUAL',
                      value: { stringValue: slugValue },
                    },
                  },
                ],
              },
            },
            limit: 1,
          },
        }),
      });
      if (!resp.ok) return null;
      const rows = (await resp.json()) as Array<{ document?: FirestoreRestDoc }>;
      const firstDoc = rows.find((r) => r.document)?.document;
      return firstDoc ? mapFirestoreDocToSocialArticle(firstDoc) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  };

  if (cleanId) {
    const byId = await fetchDocById(cleanId);
    if (byId) return byId;
  }
  if (cleanSlug || cleanId) {
    return await fetchDocBySlug(cleanSlug || cleanId);
  }
  return null;
}

async function resolveRequestSocialMeta(req: express.Request): Promise<SocialMetaPayload> {
  const baseUrl = resolveBaseUrl(req);
  const reqPath = (req.path || '/').trim();
  const qId = typeof req.query.n === 'string' ? req.query.n : typeof req.query.p === 'string' ? req.query.p : '';

  let lookupId = '';
  let lookupSlug = '';
  if (reqPath.startsWith('/n/')) {
    lookupId = decodeURIComponent(reqPath.slice(3).replace(/\/+$/, ''));
  } else if (reqPath === '/' && qId.trim()) {
    lookupId = qId.trim();
  } else if (reqPath.startsWith('/article/')) {
    lookupSlug = decodeURIComponent(reqPath.slice(9).replace(/\/+$/, ''));
  }

  const defaultMeta: SocialMetaPayload = {
    siteName: 'SOMOY REPORT – সময় রিপোর্ট',
    title: 'SOMOY REPORT – সময় রিপোর্ট | International Bilingual News Portal',
    description:
      'Independent international news portal delivering verified reporting from Bangladesh and around the world in Bengali and English.',
    image: `${baseUrl}${DEFAULT_OG_IMAGE_PATH}`,
    url: `${baseUrl}${reqPath === '/' ? '/' : reqPath}`,
    type: 'website',
  };

  if (!lookupId && !lookupSlug) {
    return defaultMeta;
  }

  const art = await findPublishedArticleForMeta({ articleId: lookupId, slug: lookupSlug });
  if (!art) {
    return defaultMeta;
  }

  const headline = String(art.headlineBn || art.headlineEn || art.seoTitle || defaultMeta.title).trim();
  const summary = String(art.summaryBn || art.summaryEn || art.seoDescription || defaultMeta.description)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
  const rawImg =
    art.featuredImage ||
    (Array.isArray(art.galleryImages) ? art.galleryImages[0] : '') ||
    extractYouTubeThumbServer(art.videoUrl) ||
    '';
  const resolvedImage = resolvePublicAssetUrl(rawImg, baseUrl);
  const sharePath = art.id
    ? `/n/${encodeURIComponent(art.id)}`
    : art.slug
    ? `/article/${encodeURIComponent(art.slug)}`
    : reqPath;

  return {
    siteName: defaultMeta.siteName,
    title: `${headline} | SOMOY REPORT`,
    description: summary || defaultMeta.description,
    image: resolvedImage,
    url: `${baseUrl}${sharePath}`,
    type: 'article',
  };
}

function inferOgImageMime(imageUrl: string): string {
  const lower = imageUrl.toLowerCase().split('?')[0];
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function injectSocialMetaIntoHtml(html: string, meta: SocialMetaPayload): string {
  const escTitle = escapeHtmlAttr(meta.title);
  const escDesc = escapeHtmlAttr(meta.description);
  const escImg = escapeHtmlAttr(meta.image);
  const escUrl = escapeHtmlAttr(meta.url);
  const escSite = escapeHtmlAttr(meta.siteName);
  const escType = escapeHtmlAttr(meta.type);

  const upsertTag = (
    source: string,
    pattern: RegExp,
    replacement: string
  ): string => {
    if (pattern.test(source)) {
      return source.replace(pattern, replacement);
    }
    return source.replace('</head>', `    ${replacement}\n  </head>`);
  };

  let out = html;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escTitle}</title>`);
  out = upsertTag(
    out,
    /<meta\b[^>]*\bname=["']description["'][^>]*>/i,
    `<meta name="description" content="${escDesc}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:site_name["'][^>]*>/i,
    `<meta property="og:site_name" content="${escSite}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:type["'][^>]*>/i,
    `<meta property="og:type" content="${escType}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:title["'][^>]*>/i,
    `<meta property="og:title" content="${escTitle}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:description["'][^>]*>/i,
    `<meta property="og:description" content="${escDesc}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i,
    `<meta property="og:url" content="${escUrl}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i,
    `<meta property="og:image" content="${escImg}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:image:secure_url["'][^>]*>/i,
    `<meta property="og:image:secure_url" content="${escImg}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:image:type["'][^>]*>/i,
    `<meta property="og:image:type" content="${inferOgImageMime(meta.image)}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:image:width["'][^>]*>/i,
    `<meta property="og:image:width" content="1200" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:image:height["'][^>]*>/i,
    `<meta property="og:image:height" content="630" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bproperty=["']og:image:alt["'][^>]*>/i,
    `<meta property="og:image:alt" content="${escTitle}" />`
  );
  out = upsertTag(
    out,
    /<link\b[^>]*\brel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escUrl}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bname=["']twitter:title["'][^>]*>/i,
    `<meta name="twitter:title" content="${escTitle}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bname=["']twitter:description["'][^>]*>/i,
    `<meta name="twitter:description" content="${escDesc}" />`
  );
  out = upsertTag(
    out,
    /<meta\b[^>]*\bname=["']twitter:image["'][^>]*>/i,
    `<meta name="twitter:image" content="${escImg}" />`
  );

  return out;
}

app.get('/robots.txt', (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  res.type('text/plain').send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /unsubscribe',
      `Sitemap: ${baseUrl}/sitemap.xml`,
      `Sitemap: ${baseUrl}/news-sitemap.xml`,
    ].join('\n')
  );
});

app.get('/sitemap.xml', async (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  const articles = await fetchPublishedArticleSlugs();
  const staticUrls = ['/', '/search', '/page/about', '/page/contact', '/page/editorial-policy'];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticUrls
  .map(
    (u) => `  <url>
    <loc>${escapeXml(baseUrl + u)}</loc>
    <changefreq>daily</changefreq>
  </url>`
  )
  .join('\n')}
${articles
  .map(
    (a) => `  <url>
    <loc>${escapeXml(`${baseUrl}/article/${a.slug}`)}</loc>
    <lastmod>${escapeXml(a.updatedAt)}</lastmod>
    <changefreq>hourly</changefreq>
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.type('application/xml').send(xml);
});

app.get('/news-sitemap.xml', async (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  const articles = await fetchPublishedArticleSlugs();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${articles
  .map(
    (a) => `  <url>
    <loc>${escapeXml(`${baseUrl}/article/${a.slug}`)}</loc>
    <news:news>
      <news:publication>
        <news:name>SOMOY REPORT</news:name>
        <news:language>bn</news:language>
      </news:publication>
      <news:publication_date>${escapeXml(a.publishedAt)}</news:publication_date>
      <news:title>${escapeXml(a.headline)}</news:title>
    </news:news>
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.type('application/xml').send(xml);
});

function isHtmlPageRequest(req: express.Request): boolean {
  if (req.method !== 'GET') return false;
  const p = req.path || '/';
  if (
    p.startsWith('/api/') ||
    p.startsWith('/uploads/') ||
    p.startsWith('/src/') ||
    p.startsWith('/@') ||
    p.startsWith('/node_modules/') ||
    p.startsWith('/assets/')
  ) {
    return false;
  }
  if (/\.[a-z0-9]{2,6}$/i.test(p)) return false;
  const accept = String(req.get('accept') || '');
  const ua = String(req.get('user-agent') || '');
  return (
    accept.includes('text/html') ||
    /facebookexternalhit|Facebot|WhatsApp|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot/i.test(ua)
  );
}

let cachedProdIndexHtml: string | null = null;

async function loadProdIndexHtml(distPath: string): Promise<string> {
  if (cachedProdIndexHtml) return cachedProdIndexHtml;

  const candidates = [
    path.join(distPath, 'index.html'),
    path.resolve(process.cwd(), 'dist', 'index.html'),
    path.resolve(CURRENT_DIR, '..', 'dist', 'index.html'),
    path.resolve(CURRENT_DIR, 'dist', 'index.html'),
  ];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        cachedProdIndexHtml = fs.readFileSync(filePath, 'utf-8');
        return cachedProdIndexHtml;
      }
    } catch {
      // continue to next candidate
    }
  }

  try {
    const resp = await fetch(`${CANONICAL_DEFAULT_ORIGIN}/index.html`, {
      headers: { Accept: 'text/html' },
    });
    if (resp.ok) {
      const html = await resp.text();
      if (html && html.includes('<div id="root">')) {
        cachedProdIndexHtml = html;
        return html;
      }
    }
  } catch {
    // ignore network fallback failure
  }

  return `<!doctype html>
<html lang="bn">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SOMOY REPORT – সময় রিপোর্ট</title>
    <meta name="description" content="Independent international news portal delivering verified reporting from Bangladesh and around the world in Bengali and English." />
    <meta property="og:site_name" content="SOMOY REPORT – সময় রিপোর্ট" />
    <meta property="og:title" content="SOMOY REPORT – সময় রিপোর্ট" />
    <meta property="og:description" content="Independent international news portal delivering verified reporting from Bangladesh and around the world in Bengali and English." />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${CANONICAL_DEFAULT_ORIGIN}/" />
    <meta property="og:image" content="${CANONICAL_DEFAULT_ORIGIN}/assets/aistudio/6a3f0c59-c29a-4275-bc3a-3e3343a50608_8fc8e80b.png" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <link rel="canonical" href="${CANONICAL_DEFAULT_ORIGIN}/" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="SOMOY REPORT – সময় রিপোর্ট" />
    <meta name="twitter:description" content="Independent international news portal delivering verified reporting from Bangladesh and around the world in Bengali and English." />
    <meta name="twitter:image" content="${CANONICAL_DEFAULT_ORIGIN}/assets/aistudio/6a3f0c59-c29a-4275-bc3a-3e3343a50608_8fc8e80b.png" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;
}

function registerProductionSpaHandler(targetApp: express.Express) {
  const distPath = path.resolve(APP_ROOT, 'dist');
  if (fs.existsSync(distPath)) {
    targetApp.use(
      express.static(distPath, {
        index: false,
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
  }

  targetApp.get('*', async (req, res) => {
    try {
      const [rawHtml, socialMeta] = await Promise.all([
        loadProdIndexHtml(distPath),
        resolveRequestSocialMeta(req),
      ]);
      const finalHtml = injectSocialMetaIntoHtml(rawHtml, socialMeta);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      res.send(finalHtml);
    } catch {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    }
  });
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      if (!isHtmlPageRequest(req)) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(APP_ROOT, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const [transformed, socialMeta] = await Promise.all([
          vite.transformIndexHtml(req.originalUrl, template),
          resolveRequestSocialMeta(req),
        ]);
        const finalHtml = injectSocialMetaIntoHtml(transformed, socialMeta);
        res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
          })
          .end(finalHtml);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    registerProductionSpaHandler(app);
  }

  if (typeof PORT === 'number') {
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`SOMOY REPORT server listening on http://0.0.0.0:${PORT}`);
    });
  } else {
    httpServer.listen(PORT, () => {
      console.log(`SOMOY REPORT server listening on socket ${PORT}`);
    });
  }
}

if (process.env.VERCEL) {
  registerProductionSpaHandler(app);
} else {
  startServer();
}

export default app;
