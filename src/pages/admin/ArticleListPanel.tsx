import { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Archive, Edit3, ExternalLink, Plus, Search, Trash2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { backupDeletedArticle } from '../../lib/evergreenArchive';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatPortalDate } from '../../lib/i18n';
import type { Article, ArticleStatus } from '../../types/news';

interface ArticleListPanelProps {
  title: string;
  articles: Article[];
  filterMode: 'all' | 'draft' | 'scheduled' | 'breaking' | 'featured' | 'video' | 'gallery';
  onCreateNew: () => void;
  onEditArticle: (article: Article) => void;
  onRefresh: () => Promise<void>;
  onNavigatePublic: (path: string) => void;
}

export function ArticleListPanel({
  title,
  articles,
  filterMode,
  onCreateNew,
  onEditArticle,
  onRefresh,
  onNavigatePublic,
}: ArticleListPanelProps) {
  const { isAdmin } = usePortal();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ArticleStatus>('all');
  const [pendingDeleteArticle, setPendingDeleteArticle] = useState<Article | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return articles.filter((a) => {
      if (filterMode === 'draft' && a.status !== 'draft' && a.status !== 'pending_review') return false;
      if (filterMode === 'scheduled' && a.status !== 'scheduled') return false;
      if (filterMode === 'breaking' && !a.isBreaking) return false;
      if (filterMode === 'featured' && !a.isFeatured) return false;
      if (filterMode === 'video' && a.formatType !== 'video' && a.categorySlug !== 'video') return false;
      if (filterMode === 'gallery' && a.formatType !== 'gallery' && a.categorySlug !== 'gallery') return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return `${a.headlineBn || ''} ${a.headlineEn || ''} ${a.authorName} ${a.categorySlug}`.toLowerCase().includes(q);
    });
  }, [articles, filterMode, statusFilter, searchTerm]);

  const handleStatusChange = async (art: Article, nextStatus: ArticleStatus) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'articles', art.id), {
        status: nextStatus,
        workflowStage: nextStatus === 'published' ? 'published' : art.workflowStage || 'desk_editor',
        publishedAt: nextStatus === 'published' ? art.publishedAt || serverTimestamp() : art.publishedAt,
        updatedAt: serverTimestamp(),
      });
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `articles/${art.id}`);
    }
  };

  const handleConfirmDelete = async (art: Article) => {
    if (!isAdmin) return;
    setBusyActionId(art.id);
    try {
      await backupDeletedArticle(art);
      await deleteDoc(doc(db, 'articles', art.id));
      setPendingDeleteArticle(null);
      await onRefresh();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `articles/${art.id}`);
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#0B1B36]">{title}</h2>
          <p className="text-xs text-slate-500 tabular-nums">{filtered.length} records</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter headlines..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded"
            />
          </div>
          {filterMode === 'all' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ArticleStatus)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            >
              <option value="all">All Statuses</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="pending_review">Pending Review</option>
              <option value="scheduled">Scheduled</option>
              <option value="archived">Archived</option>
            </select>
          )}
          <button
            type="button"
            onClick={onCreateNew}
            className="px-3.5 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create News</span>
          </button>
        </div>
      </div>

      {pendingDeleteArticle && isAdmin && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="text-amber-950">
            <span className="font-bold">সুরক্ষা নিশ্চিতকরণ: </span>
            “{pendingDeleteArticle.headlineBn || pendingDeleteArticle.headlineEn || pendingDeleteArticle.slug}” মুছবেন নাকি চিরস্থায়ী <strong>Archive</strong>-এ রাখবেন?
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyActionId === pendingDeleteArticle.id}
              onClick={async () => {
                await handleStatusChange(pendingDeleteArticle, 'archived');
                setPendingDeleteArticle(null);
              }}
              className="px-3 py-1.5 font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 inline-flex items-center gap-1"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Archive Safely</span>
            </button>
            <button
              type="button"
              disabled={busyActionId === pendingDeleteArticle.id}
              onClick={() => void handleConfirmDelete(pendingDeleteArticle)}
              className="px-3 py-1.5 font-semibold bg-red-600 text-white rounded hover:bg-red-700"
            >
              Delete (Auto-Backup)
            </button>
            <button
              type="button"
              onClick={() => setPendingDeleteArticle(null)}
              className="px-2.5 py-1.5 border border-slate-300 bg-white rounded"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500">
          No news articles match this view.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-4">Headline</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Author</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Reads</th>
                <th className="py-2.5 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((art) => (
                <tr key={art.id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-4 max-w-md">
                    <div className="font-semibold text-[#0B1B36] line-clamp-1">
                      {art.headlineEn || art.headlineBn || art.slug}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatPortalDate(art.publishedAt || art.createdAt, 'en')}
                      {art.isBreaking ? ' · BREAKING' : ''}
                      {art.isFeatured ? ' · FEATURED' : ''}
                    </div>
                  </td>
                  <td className="py-3 px-3 capitalize text-slate-700">{art.categorySlug}</td>
                  <td className="py-3 px-3 text-slate-600">{art.authorName}</td>
                  <td className="py-3 px-3">
                    {isAdmin ? (
                      <select
                        value={art.status}
                        onChange={(e) => handleStatusChange(art, e.target.value as ArticleStatus)}
                        className="px-2 py-1 text-[11px] font-semibold border border-slate-200 rounded bg-white"
                      >
                        <option value="draft">Draft</option>
                        <option value="pending_review">Pending Review</option>
                        <option value="scheduled">Scheduled</option>
                        <option value="published">Published</option>
                        <option value="archived">Archived</option>
                      </select>
                    ) : (
                      <span className="font-semibold capitalize text-slate-700">{art.status}</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular">
                    {(art.viewsCount || 0).toLocaleString()}
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onNavigatePublic(`/article/${art.slug}`)}
                        title="View article"
                        className="p-1.5 text-slate-500 hover:text-[#0B1B36]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditArticle(art)}
                        title="Edit article"
                        className="p-1.5 text-slate-500 hover:text-[#0B1B36]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteArticle(art)}
                          title="Archive or delete article"
                          className="p-1.5 text-red-500 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
