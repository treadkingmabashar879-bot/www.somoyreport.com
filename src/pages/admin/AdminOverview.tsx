import { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Eye,
  FileText,
  FolderTree,
  Mail,
  Megaphone,
  Plus,
  Users,
} from 'lucide-react';
import { SafeImage } from '../../components/SafeImage';
import { usePortal } from '../../context/PortalContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { seedInitialPortalData } from '../../lib/seedData';
import type { Article, Author, Category, Subscriber } from '../../types/news';

interface AdminOverviewProps {
  articles: Article[];
  categories: Category[];
  authors: Author[];
  subscribers: Subscriber[];
  activeAdsCount: number;
  serverPendingCount?: number;
  aiBannerMsg?: string | null;
  onCreateNew: () => void;
  onOpenAiDesk: () => void;
  onEditArticle: (article: Article) => void;
  onRefresh: () => Promise<void>;
}

const CHART_COLORS = ['#0B1B36', '#B91C1C', '#2563EB', '#059669', '#D97706', '#64748B'];

export function AdminOverview({
  articles,
  categories,
  authors,
  subscribers,
  activeAdsCount,
  serverPendingCount = 0,
  aiBannerMsg = null,
  onCreateNew,
  onOpenAiDesk,
  onEditArticle,
  onRefresh,
}: AdminOverviewProps) {
  const { user, isSuperAdmin, isAdmin, refreshPortalData } = usePortal();
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);
  const [downloadingDist, setDownloadingDist] = useState(false);
  const [distDownloadError, setDistDownloadError] = useState<string | null>(null);
  const [serverVisits, setServerVisits] = useState<{ todayVisitors: number; totalViews: number } | null>(null);

  useEffect(() => {
    fetch('/api/analytics/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.todayVisitors === 'number') {
          setServerVisits(data);
        }
      })
      .catch(() => {});
  }, []);

  const stats = useMemo(() => {
    const published = articles.filter((a) => a.status === 'published');
    const drafts = articles.filter((a) => a.status === 'draft');
    const pending = articles.filter((a) => a.status === 'pending_review');
    const scheduled = articles.filter((a) => a.status === 'scheduled');
    const totalArticleViews = articles.reduce((sum, a) => sum + (a.viewsCount || 0), 0);

    return {
      publishedCount: published.length,
      draftCount: drafts.length,
      pendingCount: pending.length,
      scheduledCount: scheduled.length,
      totalViews: totalArticleViews + (serverVisits?.totalViews || 0),
      todayVisitors: serverVisits?.todayVisitors ?? 0,
    };
  }, [articles, serverVisits]);

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    articles.forEach((a) => {
      counts.set(a.categorySlug, (counts.get(a.categorySlug) || 0) + 1);
    });
    const total = Math.max(articles.length, 1);
    return Array.from(counts.entries())
      .map(([slug, count]) => ({
        slug,
        count,
        pct: Math.round((count / total) * 100),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [articles]);

  const topPerforming = useMemo(
    () =>
      [...articles]
        .filter((a) => a.status === 'published')
        .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0))
        .slice(0, 4),
    [articles]
  );

  const workflowColumns = useMemo(() => {
    return {
      pending: articles.filter((a) => a.status === 'draft' || (a.status === 'pending_review' && a.workflowStage === 'reporter')).slice(0, 5),
      inReview: articles.filter((a) => a.status === 'pending_review' && a.workflowStage !== 'reporter').slice(0, 5),
      approved: articles.filter((a) => a.status === 'published' || a.status === 'scheduled').slice(0, 5),
    };
  }, [articles]);

  const handleDownloadDistZip = async () => {
    setDownloadingDist(true);
    setDistDownloadError(null);
    try {
      const response = await fetch('/api/download-dist', { cache: 'no-store' });
      if (!response.ok) {
        const errData = await response.json().catch(() => null);
        throw new Error(errData?.error || `Download failed (${response.status})`);
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = 'somoyreport-dist.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    } catch (err) {
      setDistDownloadError(err instanceof Error ? err.message : 'Failed to download dist.zip.');
    } finally {
      setDownloadingDist(false);
    }
  };

  const handleSeedPortal = async () => {
    if (!user) return;
    setSeeding(true);
    setSeedMessage(null);
    try {
      await seedInitialPortalData(user.uid);
      await Promise.all([onRefresh(), refreshPortalData()]);
      setSeedMessage('Starter newsroom catalog, 15 categories, authors, and bilingual reports published.');
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'Seed failed.');
    } finally {
      setSeeding(false);
    }
  };

  const handleQuickApprovePublish = async (article: Article) => {
    if (!isAdmin) return;
    if (!article.featuredImage) {
      onOpenAiDesk();
      return;
    }
    const hasValidPub =
      article.publishedAt &&
      typeof (article.publishedAt as { toMillis?: unknown }).toMillis === 'function';
    try {
      await updateDoc(doc(db, 'articles', article.id), {
        status: 'published',
        workflowStage: 'published',
        publishedAt: hasValidPub ? article.publishedAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `articles/${article.id}`);
    }
    await onRefresh().catch(() => {});
  };

  return (
    <div className="space-y-6">
      {/* AI News Desk Pending Photo & Approval Alert */}
      {isAdmin && (stats.pendingCount + serverPendingCount > 0 || Boolean(aiBannerMsg)) && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Bot className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-[#0B1B36]">
                {stats.pendingCount + serverPendingCount > 0
                  ? `${stats.pendingCount + serverPendingCount} টি সংবাদ ছবি যুক্ত ও অনুমোদনের অপেক্ষায় আছে`
                  : 'AI News Desk স্ট্যাটাস'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {aiBannerMsg ||
                  'AI News Desk থেকে আসা সংবাদগুলো যাচাই করে ছবি যুক্ত করুন এবং Approve & Publish দিন।'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAiDesk}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap"
          >
            AI News Desk খুলুন
          </button>
        </div>
      )}

      {/* Bootstrap Banner when DB is empty */}
      {isSuperAdmin && articles.length === 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-blue-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-[#0B1B36]">Initialize Starter Newsroom</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Populate Firestore with 15 editorial categories, authors, portal settings, and 9 bilingual reports in one click.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedPortal}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
          >
            {seeding ? 'Initializing...' : 'Initialize Newsroom Data'}
          </button>
        </div>
      )}

      {seedMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded">
          {seedMessage}
        </div>
      )}

      {/* cPanel Production Build Download Card for Super Admin */}
      {isSuperAdmin && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Download className="w-5 h-5 text-[#0B1B36] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-[#0B1B36]">
                cPanel Production Build (dist.zip)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                ডোমেইন হোস্টিংয়ে (www.somoyreport.com) আপলোডের জন্য বিল্ড করা <span className="font-mono">dist/</span> ফোল্ডারের ZIP ডাউনলোড করুন।
              </p>
              {distDownloadError && (
                <p className="text-xs text-red-700 font-medium mt-1">{distDownloadError}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={downloadingDist}
            onClick={handleDownloadDistZip}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingDist ? 'Preparing ZIP...' : 'Download somoyreport-dist.zip'}</span>
          </button>
        </div>
      )}

      {/* KPI Cards Grid (Matching Screenshot 1 + Master Prompt KPIs) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Published Articles</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">{stats.publishedCount}</div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {stats.scheduledCount} scheduled
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Drafts & Pending</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">
            {stats.draftCount + stats.pendingCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {stats.draftCount} drafts · {stats.pendingCount} pending review
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Total Page Views</span>
            <Eye className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">
            {stats.totalViews.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Today&apos;s session visitors: {stats.todayVisitors}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
            <span>Categories & Authors</span>
            <FolderTree className="w-4 h-4 text-[#0B1B36]" />
          </div>
          <div className="text-2xl font-bold text-[#0B1B36] tabular-nums">
            {categories.length} / {authors.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {subscribers.length} subscribers · {activeAdsCount} active ads
          </div>
        </div>
      </div>

      {/* Middle Analytics & Top Performing News (Matching Screenshot 1) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Category Share Donut */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#0B1B36]">Category Coverage</h2>
            <span className="text-xs text-slate-400 tabular-nums">{articles.length} total</span>
          </div>

          {categoryBreakdown.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">No articles yet</div>
          ) : (
            <>
              <div className="flex justify-center my-4">
                <svg viewBox="0 0 120 120" className="w-40 h-40">
                  {(() => {
                    let offset = 0;
                    const radius = 44;
                    const circumference = 2 * Math.PI * radius;
                    return categoryBreakdown.map((item, idx) => {
                      const slice = (item.pct / 100) * circumference;
                      const el = (
                        <circle
                          key={item.slug}
                          cx="60"
                          cy="60"
                          r={radius}
                          fill="transparent"
                          stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                          strokeWidth="18"
                          strokeDasharray={`${slice} ${circumference}`}
                          strokeDashoffset={-offset}
                          transform="rotate(-90 60 60)"
                        />
                      );
                      offset += slice;
                      return el;
                    });
                  })()}
                  <text x="60" y="57" textAnchor="middle" className="fill-[#0B1B36] text-[14px] font-bold">
                    {articles.length}
                  </text>
                  <text x="60" y="71" textAnchor="middle" className="fill-slate-400 text-[8px]">
                    Stories
                  </text>
                </svg>
              </div>

              <div className="space-y-2.5 mt-4">
                {categoryBreakdown.map((item, idx) => (
                  <div key={item.slug} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="font-medium text-slate-700 capitalize">{item.slug}</span>
                    </div>
                    <span className="text-slate-500 font-mono-tabular">
                      {item.count} ({item.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Top Performing News */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#0B1B36]">Top Performing News</h2>
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Publish A News</span>
            </button>
          </div>

          {topPerforming.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Publish articles to track readership performance.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topPerforming.map((art) => (
                <div key={art.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-28 h-20 rounded bg-slate-100 overflow-hidden shrink-0">
                    <SafeImage
                      src={art.featuredImage}
                      alt={art.headlineEn || art.headlineBn || art.slug}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold text-[#B91C1C] uppercase">
                      {art.categorySlug}
                    </div>
                    <h3 className="text-sm font-bold text-[#0B1B36] line-clamp-2">
                      {art.headlineEn || art.headlineBn}
                    </h3>
                    <div className="text-xs text-slate-500 mt-1">
                      By {art.authorName} · {art.readingTime || 3} min read
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-bold text-emerald-700 tabular-nums">
                        {(art.viewsCount || 0).toLocaleString()}
                      </div>
                      <div className="text-[11px] text-slate-400">Reads</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditArticle(art)}
                      className="p-2 border border-slate-200 rounded hover:bg-slate-50 text-slate-600"
                      title="Edit article"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Editorial Workflow Kanban Board (Matching Screenshot 6: Pending / In Review / Approved) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-sm font-bold text-[#0B1B36]">Editorial Workflow Board</h2>
            <p className="text-xs text-slate-500">
              Reporter → Desk Editor → Chief Editor publication pipeline
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" /> {articles.length} total
            </span>
            <span className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> {authors.length} authors
            </span>
            <span className="flex items-center gap-1">
              <Mail className="w-3.5 h-3.5" /> {subscribers.length} subscribers
            </span>
            <span className="flex items-center gap-1">
              <Megaphone className="w-3.5 h-3.5" /> {activeAdsCount} ads
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Column 1: Draft / Reporter */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-[#0B1B36]">
              <span>Pending / Draft ({workflowColumns.pending.length})</span>
            </div>
            {workflowColumns.pending.length === 0 && (
              <p className="text-xs text-slate-400 py-6 text-center">Queue clear</p>
            )}
            {workflowColumns.pending.map((art) => (
              <div key={art.id} className="bg-white border border-slate-200 rounded p-3.5 space-y-2.5">
                <div className="text-[11px] font-semibold text-red-700 uppercase">{art.categorySlug}</div>
                <button
                  type="button"
                  onClick={() => onEditArticle(art)}
                  className="text-left text-sm font-bold text-[#0B1B36] hover:text-[#B91C1C] line-clamp-2"
                >
                  {art.headlineEn || art.headlineBn || art.slug}
                </button>
                <div className="text-xs text-slate-500">{art.authorName}</div>
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <div className="h-1.5 rounded bg-red-500" />
                  <div className="h-1.5 rounded bg-slate-200" />
                  <div className="h-1.5 rounded bg-slate-200" />
                </div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Reporter</span>
                  <span>Desk Editor</span>
                  <span>Chief Editor</span>
                </div>
              </div>
            ))}
          </div>

          {/* Column 2: In Review */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-[#0B1B36]">
              <span>In Review ({workflowColumns.inReview.length})</span>
            </div>
            {workflowColumns.inReview.length === 0 && (
              <p className="text-xs text-slate-400 py-6 text-center">No stories awaiting review</p>
            )}
            {workflowColumns.inReview.map((art) => (
              <div key={art.id} className="bg-white border border-slate-200 rounded p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-amber-700 uppercase">{art.categorySlug}</span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleQuickApprovePublish(art)}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline"
                    >
                      {art.featuredImage ? 'Approve & Publish' : 'Add Photo & Approve'}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onEditArticle(art)}
                  className="text-left text-sm font-bold text-[#0B1B36] hover:text-[#B91C1C] line-clamp-2"
                >
                  {art.headlineEn || art.headlineBn || art.slug}
                </button>
                <div className="text-xs text-slate-500">{art.authorName}</div>
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <div className="h-1.5 rounded bg-amber-500" />
                  <div className="h-1.5 rounded bg-amber-500" />
                  <div className="h-1.5 rounded bg-slate-200" />
                </div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Reporter</span>
                  <span>Desk Editor</span>
                  <span>Chief Editor</span>
                </div>
              </div>
            ))}
          </div>

          {/* Column 3: Approved / Published */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-[#0B1B36]">
              <span>Approved & Published ({workflowColumns.approved.length})</span>
            </div>
            {workflowColumns.approved.map((art) => (
              <div key={art.id} className="bg-white border border-slate-200 rounded p-3.5 space-y-2.5">
                <div className="text-[11px] font-semibold text-emerald-700 uppercase">{art.categorySlug}</div>
                <button
                  type="button"
                  onClick={() => onEditArticle(art)}
                  className="text-left text-sm font-bold text-[#0B1B36] hover:text-[#B91C1C] line-clamp-2"
                >
                  {art.headlineEn || art.headlineBn || art.slug}
                </button>
                <div className="text-xs text-slate-500">{art.authorName}</div>
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <div className="h-1.5 rounded bg-emerald-600" />
                  <div className="h-1.5 rounded bg-emerald-600" />
                  <div className="h-1.5 rounded bg-emerald-600" />
                </div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Reporter</span>
                  <span>Desk Editor</span>
                  <span>Published</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
