import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Bell, Check, Download, Plus, Trash2, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatPortalDate } from '../../lib/i18n';
import type {
  AdPosition,
  AdProvider,
  Advertisement,
  CommentItem,
  EditorialNotification,
  Subscriber,
} from '../../types/news';

interface MonetizationEngagementPanelProps {
  mode: 'ads' | 'subscribers' | 'comments' | 'notifications';
  ads: Advertisement[];
  subscribers: Subscriber[];
  comments: CommentItem[];
  notifications: EditorialNotification[];
  onRefresh: () => Promise<void>;
}

const AD_POSITIONS: { value: AdPosition; label: string }[] = [
  { value: 'header_banner', label: 'Header Banner' },
  { value: 'homepage_top', label: 'Homepage Top Banner' },
  { value: 'homepage_sidebar', label: 'Homepage Sidebar' },
  { value: 'between_sections', label: 'Between News Sections' },
  { value: 'article_top', label: 'Article Top' },
  { value: 'article_middle', label: 'Article Middle' },
  { value: 'article_bottom', label: 'Article Bottom' },
  { value: 'footer', label: 'Footer' },
];

export function MonetizationEngagementPanel({
  mode,
  ads,
  subscribers,
  comments,
  notifications,
  onRefresh,
}: MonetizationEngagementPanelProps) {
  const { user, isAdmin, refreshPortalData } = usePortal();

  // Ads state
  const [adTitle, setAdTitle] = useState('');
  const [adPos, setAdPos] = useState<AdPosition>('homepage_sidebar');
  const [adProvider, setAdProvider] = useState<AdProvider>('image_banner');
  const [adCode, setAdCode] = useState('');
  const [adTargetUrl, setAdTargetUrl] = useState('');
  const [adActive, setAdActive] = useState(true);

  // Notification state
  const [notifTitleBn, setNotifTitleBn] = useState('');
  const [notifTitleEn, setNotifTitleEn] = useState('');
  const [notifSlug, setNotifSlug] = useState('');

  const [saving, setSaving] = useState(false);

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !adTitle.trim() || !adCode.trim()) return;
    setSaving(true);
    const id = `ad_${Date.now().toString(36)}`;
    try {
      await setDoc(doc(db, 'advertisements', id), {
        title: adTitle.trim().slice(0, 120),
        position: adPos,
        provider: adProvider,
        codeOrUrl: adCode.trim().slice(0, 10000),
        targetUrl: adTargetUrl.trim().slice(0, 1000),
        altText: adTitle.trim().slice(0, 240),
        isActive: adActive,
        impressions: 0,
        clicks: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAdTitle('');
      setAdCode('');
      setAdTargetUrl('');
      await Promise.all([onRefresh(), refreshPortalData()]);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `advertisements/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleExportSubscribers = () => {
    const csv = [
      'email,language,status',
      ...subscribers.map((s) => `${s.email},${s.language},${s.status}`),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'newsletter-subscribers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (mode === 'ads') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSaveAd} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit">
          <h2 className="text-sm font-bold text-[#0B1B36]">Configure Advertisement Placement</h2>
          <p className="text-[11px] text-slate-500">
            Placements stay hidden on the public website until activated with valid ad code or banner URL.
          </p>
          <input
            type="text"
            required
            value={adTitle}
            onChange={(e) => setAdTitle(e.target.value)}
            placeholder="Campaign / Placement Title"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={adPos}
              onChange={(e) => setAdPos(e.target.value as AdPosition)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded"
            >
              {AD_POSITIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <select
              value={adProvider}
              onChange={(e) => setAdProvider(e.target.value as AdProvider)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded"
            >
              <option value="image_banner">Image Banner</option>
              <option value="sponsored">Sponsored Content</option>
              <option value="adsense">Google AdSense</option>
              <option value="gam">Google Ad Manager</option>
              <option value="custom_html">Custom HTML</option>
            </select>
          </div>
          <textarea
            rows={4}
            required
            value={adCode}
            onChange={(e) => setAdCode(e.target.value)}
            placeholder={
              adProvider === 'image_banner' || adProvider === 'sponsored'
                ? 'Banner image URL (https://...)'
                : 'Paste AdSense / GAM / HTML snippet'
            }
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded"
          />
          <input
            type="text"
            value={adTargetUrl}
            onChange={(e) => setAdTargetUrl(e.target.value)}
            placeholder="Click-through target URL (optional)"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={adActive} onChange={(e) => setAdActive(e.target.checked)} />
            <span>Activate Placement Immediately</span>
          </label>
          <button
            type="submit"
            disabled={saving || !isAdmin}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Advertisement</span>
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-bold text-[#0B1B36] mb-3">
            Configured Advertisements ({ads.length})
          </h2>
          {ads.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">
              No advertisements configured. Public ad slots remain clean and hidden.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {ads.map((ad) => (
                <div key={ad.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-[#0B1B36]">{ad.title}</div>
                    <div className="text-slate-500">
                      {ad.position} · {ad.provider} · {ad.isActive ? 'Active' : 'Paused'}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'advertisements', ad.id), {
                            isActive: !ad.isActive,
                            updatedAt: serverTimestamp(),
                          });
                          await Promise.all([onRefresh(), refreshPortalData()]);
                        }}
                        className="px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-50"
                      >
                        {ad.isActive ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteDoc(doc(db, 'advertisements', ad.id));
                          await Promise.all([onRefresh(), refreshPortalData()]);
                        }}
                        className="p-1.5 text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'subscribers') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B1B36]">Newsletter Subscribers</h2>
            <p className="text-xs text-slate-500">{subscribers.length} total subscribers</p>
          </div>
          <button
            type="button"
            onClick={handleExportSubscribers}
            className="px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100 text-xs">
          {subscribers.length === 0 && (
            <p className="py-8 text-center text-slate-400">No subscribers yet.</p>
          )}
          {subscribers.map((s) => (
            <div key={s.id} className="py-2.5 flex items-center justify-between">
              <div>
                <div className="font-semibold text-[#0B1B36]">{s.email}</div>
                <div className="text-slate-400">
                  {s.language.toUpperCase()} · {s.status}
                </div>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    await deleteDoc(doc(db, 'subscribers', s.id));
                    await onRefresh();
                  }}
                  className="text-red-600 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'comments') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-bold text-[#0B1B36]">Comments Moderation ({comments.length})</h2>
        {comments.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">No reader comments submitted yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {comments.map((c) => (
              <div key={c.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-semibold text-[#0B1B36]">
                    {c.authorName} · <span className="text-slate-500">/{c.articleSlug}</span> ·{' '}
                    <span className="uppercase">{c.status}</span>
                  </div>
                  <p className="text-slate-700">{c.body}</p>
                  <div className="text-[11px] text-slate-400">
                    {formatPortalDate(c.createdAt, 'en')}
                  </div>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'comments', c.id), { status: 'approved' });
                        await onRefresh();
                      }}
                      className="px-2.5 py-1 bg-emerald-600 text-white rounded flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'comments', c.id), { status: 'rejected' });
                        await onRefresh();
                      }}
                      className="px-2.5 py-1 bg-amber-600 text-white rounded flex items-center gap-1"
                    >
                      <X className="w-3 h-3" /> Reject
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDoc(doc(db, 'comments', c.id));
                        await onRefresh();
                      }}
                      className="p-1.5 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Notifications
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!user || !isAdmin) return;
          setSaving(true);
          const id = `notif_${Date.now().toString(36)}`;
          await setDoc(doc(db, 'notifications', id), {
            titleBn: notifTitleBn.trim().slice(0, 200),
            titleEn: notifTitleEn.trim().slice(0, 200),
            articleSlug: notifSlug.trim().slice(0, 160),
            isActive: true,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
          });
          setNotifTitleBn('');
          setNotifTitleEn('');
          setNotifSlug('');
          setSaving(false);
          await Promise.all([onRefresh(), refreshPortalData()]);
        }}
        className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B1B36]">
          <Bell className="w-4 h-4 text-[#B91C1C]" />
          <span>Broadcast Breaking Alert</span>
        </div>
        <input
          type="text"
          value={notifTitleBn}
          onChange={(e) => setNotifTitleBn(e.target.value)}
          placeholder="ব্রেকিং বার্তা (বাংলা)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <input
          type="text"
          value={notifTitleEn}
          onChange={(e) => setNotifTitleEn(e.target.value)}
          placeholder="Breaking Alert Headline (English)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <input
          type="text"
          value={notifSlug}
          onChange={(e) => setNotifSlug(e.target.value)}
          placeholder="Linked article slug (optional)"
          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded"
        />
        <button
          type="submit"
          disabled={saving || !isAdmin}
          className="px-4 py-2 text-xs font-semibold bg-[#B91C1C] text-white rounded"
        >
          Send Breaking Ticker Alert
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-bold text-[#0B1B36] mb-3">Active Alerts ({notifications.length})</h2>
        <div className="divide-y divide-slate-100 text-xs">
          {notifications.map((n) => (
            <div key={n.id} className="py-2.5 flex items-center justify-between">
              <div>
                <div className="font-semibold text-[#0B1B36]">{n.titleEn || n.titleBn}</div>
                <div className="text-slate-400">{n.isActive ? 'Live on Ticker' : 'Paused'}</div>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    await deleteDoc(doc(db, 'notifications', n.id));
                    await Promise.all([onRefresh(), refreshPortalData()]);
                  }}
                  className="text-red-600 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
