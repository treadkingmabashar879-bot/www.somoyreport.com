import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  ArchiveRestore,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import {
  buildArchiveExportPayload,
  cacheArticlesToArchive,
  flushPendingArticleWrites,
  getAllLocalArchivedArticles,
  getDeletedArticleBackups,
  getLocalArchiveStats,
  getPendingArticleWrites,
  parseArchiveImportJson,
  removeDeletedArticleBackup,
  type DeletedArticleBackup,
  type LocalArchiveStats,
  type PendingArticleWrite,
} from '../../lib/evergreenArchive';
import { db } from '../../lib/firebase';
import { computePublishedYear, extractSearchTokens, toTimestampMs } from '../../lib/searchIndex';
import type { ActivityLog, Article, MediaItem } from '../../types/news';

interface DatabaseArchivePanelProps {
  articles: Article[];
  mediaItems: MediaItem[];
  activityLogs: ActivityLog[];
  onRefresh: () => Promise<void>;
}

export function DatabaseArchivePanel({
  articles,
  mediaItems,
  activityLogs,
  onRefresh,
}: DatabaseArchivePanelProps) {
  const { isAdmin, isSuperAdmin } = usePortal();

  const [stats, setStats] = useState<LocalArchiveStats | null>(null);
  const [pendingWrites, setPendingWrites] = useState<PendingArticleWrite[]>([]);
  const [deletedBackups, setDeletedBackups] = useState<DeletedArticleBackup[]>([]);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadVaultState = useCallback(async () => {
    const [st, pend, del] = await Promise.all([
      getLocalArchiveStats(),
      getPendingArticleWrites(),
      getDeletedArticleBackups(),
    ]);
    setStats(st);
    setPendingWrites(pend);
    setDeletedBackups(del);
  }, []);

  useEffect(() => {
    void loadVaultState();
  }, [loadVaultState, articles.length]);

  const mediaBreakdown = useMemo(() => {
    const firestoreBlobItems = mediaItems.filter((m) =>
      m.storagePath?.startsWith('firestore:media_blobs/')
    );
    const firestoreBlobBytes = firestoreBlobItems.reduce((s, m) => s + (m.sizeBytes || 0), 0);
    const cloudOrDiskItems = mediaItems.length - firestoreBlobItems.length;
    return {
      firestoreBlobCount: firestoreBlobItems.length,
      firestoreBlobMb: (firestoreBlobBytes / (1024 * 1024)).toFixed(2),
      cloudOrDiskCount: cloudOrDiskItems,
    };
  }, [mediaItems]);

  const handleFullArchiveSyncAndIndex = async () => {
    if (!isAdmin) return;
    setBusyAction('sync');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const allRemote: Article[] = [];
      let cursor: QueryDocumentSnapshot | null = null;
      const BATCH_LIMIT = 150;

      for (let page = 0; page < 100; page++) {
        const articlesCol = collection(db, 'articles');
        const pagedQuery: Query<DocumentData> = cursor
          ? query(articlesCol, orderBy('updatedAt', 'desc'), startAfter(cursor), limit(BATCH_LIMIT))
          : query(articlesCol, orderBy('updatedAt', 'desc'), limit(BATCH_LIMIT));
        let snap: QuerySnapshot<DocumentData> | null = await getDocs(pagedQuery).catch(() => null);
        if (!snap && !cursor) {
          snap = await getDocs(query(articlesCol, limit(300))).catch(() => null);
        }
        if (!snap || snap.empty) break;
        snap.docs.forEach((docSnap) => {
          allRemote.push({ id: docSnap.id, ...(docSnap.data() as Omit<Article, 'id'>) });
        });
        if (snap.docs.length < BATCH_LIMIT) break;
        cursor = snap.docs[snap.docs.length - 1];
      }

      if (allRemote.length > 0) {
        await cacheArticlesToArchive(allRemote, { syncServerMirror: true });
      }

      // Backfill 20-year search index (searchTokens & publishedYear) on legacy articles missing them
      const missingIndex = allRemote.filter(
        (a) => !Array.isArray(a.searchTokens) || a.searchTokens.length === 0 || !a.publishedYear
      );

      let updatedCount = 0;
      for (let i = 0; i < missingIndex.length; i += 20) {
        const slice = missingIndex.slice(i, i + 20);
        const batch = writeBatch(db);
        for (const art of slice) {
          const year = computePublishedYear(art);
          const tokens = extractSearchTokens({ ...art, publishedYear: year });
          batch.update(doc(db, 'articles', art.id), {
            publishedYear: year,
            searchTokens: tokens,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        updatedCount += slice.length;
      }

      await Promise.all([loadVaultState(), onRefresh()]);
      setStatusMsg(
        `মোট ${allRemote.length} টি নিউজ ২০ বছরের লোকাল ও সার্ভার আর্কাইভে সিঙ্ক হয়েছে (${updatedCount} টি পুরোনো নিউজে ২০-বছরের সার্চ ইনডেক্স যুক্ত হয়েছে)।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'আর্কাইভ সিঙ্ক ব্যর্থ হয়েছে।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFlushRecoveryQueue = async () => {
    if (!isAdmin) return;
    setBusyAction('flush');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const result = await flushPendingArticleWrites();
      await Promise.all([loadVaultState(), onRefresh()]);
      setStatusMsg(
        `পেন্ডিং রিকভারি কিউ থেকে ${result.flushed} টি সংবাদ ডাটাবেইজে সিঙ্ক হয়েছে${
          result.failed > 0 ? ` (${result.failed} টি অপেক্ষমাণ)` : '।'
        }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'রিকভারি কিউ সিঙ্ক করতে সমস্যা হয়েছে।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreDeletedArticle = async (backup: DeletedArticleBackup) => {
    if (!isAdmin) return;
    setBusyAction(`restore_${backup.id}`);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const rec = backup.article;
      const year = computePublishedYear(rec);
      const tokens = extractSearchTokens({ ...rec, publishedYear: year });
      const createdAtTs = rec.createdAtMs ? Timestamp.fromMillis(rec.createdAtMs) : serverTimestamp();
      const publishedAtTs = rec.publishedAtMs ? Timestamp.fromMillis(rec.publishedAtMs) : undefined;

      const payload: Record<string, unknown> = {
        slug: rec.slug,
        headlineBn: rec.headlineBn || '',
        headlineEn: rec.headlineEn || '',
        subheadlineBn: rec.subheadlineBn || '',
        subheadlineEn: rec.subheadlineEn || '',
        summaryBn: rec.summaryBn || '',
        summaryEn: rec.summaryEn || '',
        contentBn: rec.contentBn || '',
        contentEn: rec.contentEn || '',
        featuredImage: rec.featuredImage || '',
        imageCaption: rec.imageCaption || '',
        imageCredit: rec.imageCredit || '',
        categorySlug: rec.categorySlug || 'bangladesh',
        subcategorySlug: rec.subcategorySlug || '',
        tags: rec.tags || [],
        authorId: rec.authorId || 'staff-author',
        authorName: rec.authorName || 'Editorial Desk',
        authorAvatar: rec.authorAvatar || '',
        sourceAttribution: rec.sourceAttribution || '',
        language: rec.language || 'both',
        seoTitle: rec.seoTitle || '',
        seoDescription: rec.seoDescription || '',
        seoKeywords: rec.seoKeywords || '',
        isFeatured: Boolean(rec.isFeatured),
        isBreaking: Boolean(rec.isBreaking),
        homepagePlacement: rec.homepagePlacement || 'standard',
        status: rec.status === 'published' ? 'published' : 'archived',
        workflowStage: rec.status === 'published' ? 'published' : 'desk_editor',
        readingTime: rec.readingTime || 2,
        viewsCount: rec.viewsCount || 0,
        correctionNotice: rec.correctionNotice || '',
        commentsEnabled: rec.commentsEnabled !== false,
        formatType: rec.formatType || 'article',
        videoUrl: rec.videoUrl || '',
        galleryImages: rec.galleryImages || [],
        publishedYear: year,
        searchTokens: tokens,
        createdBy: rec.createdBy || 'restored',
        createdAt: createdAtTs,
        updatedAt: serverTimestamp(),
      };
      if (publishedAtTs) payload.publishedAt = publishedAtTs;

      await setDoc(doc(db, 'articles', backup.id), payload);
      await removeDeletedArticleBackup(backup.id);
      await Promise.all([loadVaultState(), onRefresh()]);
      setStatusMsg('মুছে ফেলা সংবাদটি সফলভাবে পুনরুদ্ধার করা হয়েছে।');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'পুনরুদ্ধার করতে সমস্যা হয়েছে।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSafePruneOldLogs = async () => {
    if (!isSuperAdmin) return;
    setBusyAction('prune');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const cutoff = Date.now() - 90 * 86400000;
      const oldLogs = activityLogs.filter((l) => {
        const ms = toTimestampMs(l.createdAt);
        return ms > 0 && ms < cutoff;
      });
      for (const lg of oldLogs) {
        await deleteDoc(doc(db, 'activity_logs', lg.id)).catch(() => {});
      }
      await onRefresh();
      setStatusMsg(
        `৯০ দিনের পুরোনো ${oldLogs.length} টি অডিট লগ পরিষ্কার করা হয়েছে। আপনার কোনো প্রকাশিত বা সংরক্ষিত নিউজ স্পর্শ করা হয়নি।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'লগ পরিষ্কার ব্যর্থ হয়েছে।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadJsonArchive = async () => {
    setBusyAction('export');
    setStatusMsg(null);
    try {
      const localAll = await getAllLocalArchivedArticles({ statusFilter: 'all' });
      const mergedMap = new Map<string, Article>();
      localAll.forEach((a) => mergedMap.set(a.id, a));
      articles.forEach((a) => mergedMap.set(a.id, a));

      const jsonText = buildArchiveExportPayload(Array.from(mergedMap.values()));
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `somoyreport-archive-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatusMsg(`${mergedMap.size} টি সংবাদের সম্পূর্ণ JSON ব্যাকআপ ডাউনলোড হয়েছে।`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isAdmin) return;
    setBusyAction('import');
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const rawText = await file.text();
      const restoredArticles = parseArchiveImportJson(rawText);
      if (!restoredArticles.length) {
        throw new Error('ফাইলটিতে কোনো বৈধ সংবাদ রেকর্ড পাওয়া যায়নি।');
      }

      await cacheArticlesToArchive(restoredArticles, { syncServerMirror: true });

      let syncedFirestore = 0;
      for (const art of restoredArticles) {
        try {
          const year = computePublishedYear(art);
          const tokens = extractSearchTokens({ ...art, publishedYear: year });
          await setDoc(doc(db, 'articles', art.id), {
            ...art,
            publishedYear: year,
            searchTokens: tokens,
            createdAt: art.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          syncedFirestore += 1;
        } catch {
          // Still safely stored inside IndexedDB & Server mirror even if quota tight
        }
      }

      await Promise.all([loadVaultState(), onRefresh()]);
      setStatusMsg(
        `${restoredArticles.length} টি সংবাদ আর্কাইভ ভল্টে রিস্টোর হয়েছে (${syncedFirestore} টি ফায়ারস্টোর ডাটাবেইজে যুক্ত হয়েছে)।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'JSON ব্যাকআপ ফাইল পড়া যায়নি।');
    } finally {
      e.target.value = '';
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[#0B1B36] flex items-center gap-2">
            <Database className="w-5 h-5 text-[#B91C1C]" />
            <span>Evergreen 20-Year Database Capacity & Zero-Loss Vault</span>
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            কখনো যেন কোনো নিউজ না হারায় এবং ২০ বছর পরও যেন পুরোনো সংবাদ মুহূর্তেই সার্চ করে পাওয়া যায়, তার জন্য মাল্টি-লেয়ার IndexedDB, Firebase Storage ও সার্ভার আর্কাইভ সুরক্ষা সক্রিয় আছে।
          </p>
        </div>

        <button
          type="button"
          disabled={busyAction === 'sync'}
          onClick={() => void handleFullArchiveSyncAndIndex()}
          className="px-4 py-2.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
          <span>
            {busyAction === 'sync'
              ? 'সিঙ্ক ও ইনডেক্স চলছে...'
              : 'সব নিউজ সিঙ্ক ও ২০-বছরের সার্চ ইনডেক্স করুন'}
          </span>
        </button>
      </div>

      {statusMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium rounded flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-xs font-medium rounded">
          {errorMsg}
        </div>
      )}

      {/* Capacity KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            <span>20-Year Local Archive</span>
            <HardDrive className="w-4 h-4 text-[#0B1B36]" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">
            {stats?.totalArticles ?? articles.length}
          </div>
          <div className="text-[11px] text-slate-500">
            {stats?.minYear && stats?.maxYear
              ? `Span: ${stats.minYear} – ${stats.maxYear} (${stats.estimatedKb} KB)`
              : 'Instant 0-read IndexedDB vault'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            <span>DB Bloat Prevention</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums">
            {mediaBreakdown.cloudOrDiskCount} / {mediaItems.length}
          </div>
          <div className="text-[11px] text-slate-500">
            {mediaBreakdown.firestoreBlobCount} legacy DB blobs ({mediaBreakdown.firestoreBlobMb} MB)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            <span>Auto-Recovery Queue</span>
            <RefreshCw className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">
            {pendingWrites.length}
          </div>
          <div className="text-[11px] text-slate-500">
            অফলাইন বা কোটা ফুল হলে এখানে অটো-সেভ হয়
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <div className="text-xs text-slate-500 flex items-center justify-between">
            <span>Deleted Recovery Vault</span>
            <Trash2 className="w-4 h-4 text-red-600" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">
            {deletedBackups.length}
          </div>
          <div className="text-[11px] text-slate-500">
            ভুলবশত ডিলিট হওয়া নিউজের তাৎক্ষণিক ব্যাকআপ
          </div>
        </div>
      </div>

      {/* JSON Export / Restore & Safe Log Maintenance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0B1B36]">
            পূর্ণাঙ্গ আর্কাইভ ব্যাকআপ ও রিস্টোর (.JSON)
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            আপনার সমস্ত সংবাদের একটি স্থায়ী JSON ফাইল ডাউনলোড করে রাখতে পারেন এবং ভবিষ্যতে নতুন ডাটাবেইজ বা হোস্টিংয়ে ১-ক্লিকে পুরো ২০ বছরের নিউজ ফিরিয়ে আনতে পারবেন।
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busyAction === 'export'}
              onClick={() => void handleDownloadJsonArchive()}
              className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Full Archive (.json)</span>
            </button>

            <label className="cursor-pointer px-4 py-2 text-xs font-semibold border border-[#0B1B36] text-[#0B1B36] rounded hover:bg-slate-50 inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>{busyAction === 'import' ? 'Restoring...' : 'Restore from Backup (.json)'}</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreFromJsonFile}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0B1B36]">
            স্বয়ংক্রিয় ডাটাবেইজ অপ্টিমাইজেশন ও সুরক্ষা
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            ডাটাবেইজ কখনো পুল (full) না হওয়ার জন্য ছবি ও ভিডিও Firebase Storage / Server Disk-এ সংরক্ষণ হয় এবং শুধুমাত্র ৯০ দিনের পুরোনো অডিট লগ পরিষ্কার করা যায় (কোনো নিউজ মুছা হয় না)।
          </p>
          <div className="flex flex-wrap gap-3">
            {pendingWrites.length > 0 && (
              <button
                type="button"
                disabled={busyAction === 'flush'}
                onClick={() => void handleFlushRecoveryQueue()}
                className="px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded hover:bg-amber-700 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Flush Recovery Queue ({pendingWrites.length})</span>
              </button>
            )}

            {isSuperAdmin && (
              <button
                type="button"
                disabled={busyAction === 'prune'}
                onClick={() => void handleSafePruneOldLogs()}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
              >
                {busyAction === 'prune' ? 'Cleaning logs...' : 'Prune >90d Audit Logs (Safe)'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Deleted Backups Recovery List */}
      {deletedBackups.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#0B1B36]">
            সম্প্রতি মুছে ফেলা সংবাদের রিকভারি ভল্ট ({deletedBackups.length})
          </h3>
          <div className="divide-y divide-slate-100">
            {deletedBackups.map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#0B1B36] truncate">
                    {item.article.headlineBn || item.article.headlineEn || item.article.slug}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Backed up {new Date(item.deletedAtMs).toLocaleString()} · {item.article.categorySlug}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyAction === `restore_${item.id}`}
                  onClick={() => void handleRestoreDeletedArticle(item)}
                  className="px-3 py-1.5 font-semibold bg-emerald-700 text-white rounded hover:bg-emerald-800 inline-flex items-center gap-1.5 shrink-0"
                >
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  <span>Restore News</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
