import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  Download,
  Facebook,
  Linkedin,
  Save,
  Shield,
  Youtube,
} from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatPortalDate } from '../../lib/i18n';
import { DEFAULT_HOMEPAGE_SECTIONS, DEFAULT_LEGAL_PAGES } from '../../lib/seedData';
import type {
  ActivityLog,
  Article,
  HomepageSectionConfig,
  LegalPageContent,
  LegalPageKey,
  PortalSettings,
  PortalUser,
  UserRole,
} from '../../types/news';

interface SettingsSecurityPanelProps {
  mode: 'seo' | 'customization' | 'language' | 'analytics' | 'users' | 'security' | 'general';
  articles: Article[];
  usersList: PortalUser[];
  activityLogs: ActivityLog[];
  onRefresh: () => Promise<void>;
}

const LEGAL_KEYS: { key: LegalPageKey; label: string }[] = [
  { key: 'about', label: 'About Us' },
  { key: 'contact', label: 'Contact Us' },
  { key: 'privacy', label: 'Privacy Policy' },
  { key: 'terms', label: 'Terms & Conditions' },
  { key: 'disclaimer', label: 'Disclaimer' },
  { key: 'editorialPolicy', label: 'Editorial Policy' },
  { key: 'correctionsPolicy', label: 'Corrections Policy' },
  { key: 'advertisementPolicy', label: 'Advertisement Policy' },
  { key: 'copyrightPolicy', label: 'Copyright Policy' },
];

export function SettingsSecurityPanel({
  mode,
  articles,
  usersList,
  activityLogs,
  onRefresh,
}: SettingsSecurityPanelProps) {
  const { settings, isSuperAdmin, refreshPortalData } = usePortal();

  const [form, setForm] = useState<PortalSettings>(settings);
  const [selectedLegalKey, setSelectedLegalKey] = useState<LegalPageKey>('about');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [downloadingDist, setDownloadingDist] = useState(false);
  const [distError, setDistError] = useState<string | null>(null);
  const [serverStats, setServerStats] = useState<{ todayVisitors: number; totalViews: number } | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    if (mode === 'analytics') {
      fetch('/api/analytics/summary')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setServerStats(d))
        .catch(() => {});
    }
  }, [mode]);

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isSuperAdmin) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const normalizeSocialUrl = (raw?: string): string => {
        const trimmed = (raw || '').trim().slice(0, 300);
        if (!trimmed) return '';
        if (/^https?:\/\//i.test(trimmed)) return trimmed;
        return `https://${trimmed}`;
      };

      await setDoc(doc(db, 'settings', 'portal_config'), {
        brandNameBn: form.brandNameBn.trim() || 'সময় রিপোর্ট',
        brandNameEn: form.brandNameEn.trim() || 'SOMOY REPORT',
        taglineBn: form.taglineBn || '',
        taglineEn: form.taglineEn || '',
        logoUrl: form.logoUrl || '',
        faviconUrl: form.faviconUrl || '',
        contactEmail: form.contactEmail || '',
        contactPhone: form.contactPhone || '',
        officeAddress: form.officeAddress || '',
        socialLinks: {
          youtube: normalizeSocialUrl(form.socialLinks?.youtube),
          facebook: normalizeSocialUrl(form.socialLinks?.facebook),
          linkedin: normalizeSocialUrl(form.socialLinks?.linkedin),
          x: normalizeSocialUrl(form.socialLinks?.x),
        },
        defaultLanguage: form.defaultLanguage || 'bn',
        timezone: form.timezone || 'Asia/Dhaka',
        dateFormat: form.dateFormat || 'DD MMM YYYY',
        maintenanceMode: false,
        ga4MeasurementId: form.ga4MeasurementId || '',
        seoTitleDefault: form.seoTitleDefault || '',
        seoDescriptionDefault: form.seoDescriptionDefault || '',
        homepageSections: form.homepageSections || DEFAULT_HOMEPAGE_SECTIONS,
        legalPages: form.legalPages || DEFAULT_LEGAL_PAGES,
        updatedAt: serverTimestamp(),
      });
      await refreshPortalData();
      setSavedNotice('Settings saved and synchronized.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/portal_config');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadDistZip = async () => {
    setDownloadingDist(true);
    setDistError(null);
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
      setDistError(err instanceof Error ? err.message : 'Failed to download dist.zip.');
    } finally {
      setDownloadingDist(false);
    }
  };

  if (mode === 'analytics') {
    const published = articles.filter((a) => a.status === 'published');
    const totalArticleReads = articles.reduce((sum, a) => sum + (a.viewsCount || 0), 0);
    const topArticles = [...published].sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0)).slice(0, 8);
    const ga4Configured = Boolean(settings.ga4MeasurementId?.trim());

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">Tracked Article Page Views (Firestore)</div>
            <div className="text-2xl font-bold text-[#0B1B36] mt-1 tabular-nums">
              {totalArticleReads.toLocaleString()}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">Today&apos;s Session Visitors (Server Telemetry)</div>
            <div className="text-2xl font-bold text-[#0B1B36] mt-1 tabular-nums">
              {serverStats?.todayVisitors ?? 0}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">Google Analytics 4 Integration</div>
            <div className="text-sm font-bold text-[#0B1B36] mt-2">
              {ga4Configured ? `Configured (${settings.ga4MeasurementId})` : 'Not Configured'}
            </div>
            {!ga4Configured && (
              <p className="text-[11px] text-slate-400 mt-1">
                Device, geographic, and traffic source breakdowns require a GA4 Measurement ID in SEO Settings.
              </p>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="w-4 h-4 text-[#0B1B36]" />
            <h2 className="text-sm font-bold text-[#0B1B36]">Most-Read Published Articles (Real Counts)</h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {topArticles.map((art, i) => (
              <div key={art.id} className="py-2.5 flex items-center justify-between gap-4">
                <div className="truncate">
                  <span className="font-mono-tabular text-slate-400 mr-2">{i + 1}.</span>
                  <span className="font-semibold text-[#0B1B36]">{art.headlineEn || art.headlineBn}</span>
                  <span className="ml-2 text-slate-400 capitalize">· {art.categorySlug}</span>
                </div>
                <span className="font-mono-tabular font-bold text-[#0B1B36] shrink-0">
                  {(art.viewsCount || 0).toLocaleString()} views
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'users') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B1B36]">Admin & Editorial Users ({usersList.length})</h2>
            <p className="text-xs text-slate-500">
              No public admin registration. Only Super Admins can assign editorial roles to verified Google accounts.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <th className="py-2 pr-4">User</th>
                <th className="py-2 px-3">Email</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 pl-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usersList.map((u) => (
                <tr key={u.uid}>
                  <td className="py-2.5 pr-4 font-semibold text-[#0B1B36]">{u.displayName}</td>
                  <td className="py-2.5 px-3 text-slate-600">{u.email}</td>
                  <td className="py-2.5 px-3">
                    {isSuperAdmin ? (
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          await updateDoc(doc(db, 'users', u.uid), {
                            role: e.target.value as UserRole,
                            updatedAt: serverTimestamp(),
                          });
                          await onRefresh();
                        }}
                        className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="editor">Editor</option>
                        <option value="news_manager">News Manager</option>
                        <option value="author">Author</option>
                        <option value="reporter">Reporter</option>
                        <option value="reader">Reader</option>
                      </select>
                    ) : (
                      <span className="capitalize">{u.role}</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-3">
                    {isSuperAdmin ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'users', u.uid), {
                            status: u.status === 'active' ? 'suspended' : 'active',
                            updatedAt: serverTimestamp(),
                          });
                          await onRefresh();
                        }}
                        className="px-2 py-1 border border-slate-200 rounded text-[11px]"
                      >
                        {u.status}
                      </button>
                    ) : (
                      <span>{u.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'security') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0B1B36]" />
          <h2 className="text-base font-bold text-[#0B1B36]">Security & Editorial Activity Logs</h2>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {activityLogs.length === 0 && (
            <p className="py-8 text-center text-slate-400">No logged actions yet.</p>
          )}
          {activityLogs.map((log) => (
            <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="font-mono font-semibold text-[#0B1B36]">{log.action}</span>
                <span className="text-slate-500 ml-2">by {log.actorEmail}</span>
                {log.details && <span className="text-slate-400 ml-2">· {log.details}</span>}
              </div>
              <span className="text-slate-400 tabular-nums">{formatPortalDate(log.createdAt, 'en')}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Homepage Customization / Section Ordering
  if (mode === 'customization') {
    const sectionsList: HomepageSectionConfig[] = [
      ...(form.homepageSections || DEFAULT_HOMEPAGE_SECTIONS),
    ].sort((a, b) => a.order - b.order);

    const moveSection = (idx: number, dir: -1 | 1) => {
      const target = idx + dir;
      if (target < 0 || target >= sectionsList.length) return;
      const copy = [...sectionsList];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      const reindexed = copy.map((s, i) => ({ ...s, order: i + 1 }));
      setForm({ ...form, homepageSections: reindexed });
    };

    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B1B36]">Homepage Section Layout</h2>
            <p className="text-xs text-slate-500">Enable, disable, and reorder dynamic homepage sections.</p>
          </div>
          <button
            type="button"
            disabled={saving || !isSuperAdmin}
            onClick={() => handleSaveSettings()}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Layout</span>
          </button>
        </div>

        {savedNotice && <div className="text-xs text-emerald-700 font-medium">{savedNotice}</div>}

        <div className="divide-y divide-slate-100 text-xs">
          {sectionsList.map((sec, idx) => (
            <div key={sec.id} className="py-2.5 flex items-center justify-between gap-4">
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={sec.enabled}
                  onChange={() => {
                    const updated = sectionsList.map((s) =>
                      s.id === sec.id ? { ...s, enabled: !s.enabled } : s
                    );
                    setForm({ ...form, homepageSections: updated });
                  }}
                />
                <span className="font-semibold text-[#0B1B36]">{sec.titleEn}</span>
                <span className="text-slate-500">({sec.titleBn})</span>
              </label>

              <div className="flex items-center gap-1">
                <button type="button" onClick={() => moveSection(idx, -1)} className="p-1.5 hover:bg-slate-100 rounded">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => moveSection(idx, 1)} className="p-1.5 hover:bg-slate-100 rounded">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // SEO + Legal Pages
  if (mode === 'seo') {
    const legalPages = form.legalPages || DEFAULT_LEGAL_PAGES;
    const activeLegal: LegalPageContent = legalPages[selectedLegalKey];

    return (
      <form onSubmit={handleSaveSettings} className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0B1B36]">SEO Defaults & GA4 Analytics</h2>
            <button
              type="submit"
              disabled={saving || !isSuperAdmin}
              className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save SEO & Legal</span>
            </button>
          </div>
          {savedNotice && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
              <CheckCircle2 className="w-4 h-4" /> {savedNotice}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Default SEO Title</label>
              <input
                type="text"
                value={form.seoTitleDefault || ''}
                onChange={(e) => setForm({ ...form, seoTitleDefault: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">GA4 Measurement ID (G-XXXX)</label>
              <input
                type="text"
                value={form.ga4MeasurementId || ''}
                onChange={(e) => setForm({ ...form, ga4MeasurementId: e.target.value })}
                placeholder="G-XXXXXXXXXX"
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
              />
            </div>
          </div>
          <div className="text-xs">
            <label className="block font-semibold text-slate-700 mb-1">Default Meta Description</label>
            <textarea
              rows={2}
              value={form.seoDescriptionDefault || ''}
              onChange={(e) => setForm({ ...form, seoDescriptionDefault: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
        </div>

        {/* Editable Legal Pages */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0B1B36]">Editable Legal & Policy Pages</h3>
          <div className="flex flex-wrap gap-1.5">
            {LEGAL_KEYS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSelectedLegalKey(item.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded ${
                  selectedLegalKey === item.key
                    ? 'bg-[#0B1B36] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Title (Bengali)</label>
              <input
                type="text"
                value={activeLegal.titleBn}
                onChange={(e) =>
                  setForm({
                    ...form,
                    legalPages: {
                      ...legalPages,
                      [selectedLegalKey]: { ...activeLegal, titleBn: e.target.value },
                    },
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Title (English)</label>
              <input
                type="text"
                value={activeLegal.titleEn}
                onChange={(e) =>
                  setForm({
                    ...form,
                    legalPages: {
                      ...legalPages,
                      [selectedLegalKey]: { ...activeLegal, titleEn: e.target.value },
                    },
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Content (Bengali HTML)</label>
              <textarea
                rows={5}
                value={activeLegal.bodyBn}
                onChange={(e) =>
                  setForm({
                    ...form,
                    legalPages: {
                      ...legalPages,
                      [selectedLegalKey]: { ...activeLegal, bodyBn: e.target.value },
                    },
                  })
                }
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Content (English HTML)</label>
              <textarea
                rows={5}
                value={activeLegal.bodyEn}
                onChange={(e) =>
                  setForm({
                    ...form,
                    legalPages: {
                      ...legalPages,
                      [selectedLegalKey]: { ...activeLegal, bodyEn: e.target.value },
                    },
                  })
                }
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
              />
            </div>
          </div>
        </div>
      </form>
    );
  }

  // General & Language Settings
  return (
    <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-[#0B1B36]">
            {mode === 'language' ? 'Language & Regional Settings' : 'General Website Settings'}
          </h2>
          <p className="text-xs text-slate-500">
            Configure brand identity, contact details, default language, and maintenance mode.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving || !isSuperAdmin}
          className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving...' : 'Save Settings'}</span>
        </button>
      </div>

      {savedNotice && <div className="text-xs text-emerald-700 font-medium">{savedNotice}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Brand Name (Bengali)</label>
          <input
            type="text"
            value={form.brandNameBn}
            onChange={(e) => setForm({ ...form, brandNameBn: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Brand Name (English / Configurable)</label>
          <input
            type="text"
            value={form.brandNameEn}
            onChange={(e) => setForm({ ...form, brandNameEn: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Tagline (Bengali)</label>
          <input
            type="text"
            value={form.taglineBn || ''}
            onChange={(e) => setForm({ ...form, taglineBn: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Tagline (English)</label>
          <input
            type="text"
            value={form.taglineEn || ''}
            onChange={(e) => setForm({ ...form, taglineEn: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Logo URL</label>
          <input
            type="text"
            value={form.logoUrl || ''}
            onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Contact Email</label>
          <input
            type="email"
            value={form.contactEmail || ''}
            onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Contact Phone</label>
          <input
            type="text"
            value={form.contactPhone || ''}
            onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Office Address</label>
          <input
            type="text"
            value={form.officeAddress || ''}
            onChange={(e) => setForm({ ...form, officeAddress: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Default Portal Language</label>
          <select
            value={form.defaultLanguage}
            onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value as 'bn' | 'en' })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          >
            <option value="bn">Bengali (বাংলা)</option>
            <option value="en">English</option>
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Timezone</label>
          <input
            type="text"
            value={form.timezone || 'Asia/Dhaka'}
            onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded"
          />
        </div>
      </div>

      {/* Social Media Links for Public Corner Folders */}
      <div className="pt-4 border-t border-slate-200 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-[#0B1B36]">
            Social Channels (YouTube, Facebook &amp; LinkedIn)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            এখানে দেওয়া লিংকগুলো পাবলিক পেইজের কোনায় ছোট ফোল্ডার আকারে দেখাবে। কোনোটি বন্ধ রাখতে চাইলে ঘরটি খালি রেখে Save দিন।
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="flex items-center gap-1.5 font-semibold text-slate-700 mb-1">
              <Youtube className="w-3.5 h-3.5 text-red-600" />
              <span>YouTube Channel Link</span>
            </label>
            <input
              type="url"
              value={form.socialLinks?.youtube || ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  socialLinks: { ...(form.socialLinks || {}), youtube: e.target.value },
                })
              }
              placeholder="https://www.youtube.com/@somoyreport"
              className="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="flex items-center gap-1.5 font-semibold text-slate-700 mb-1">
              <Facebook className="w-3.5 h-3.5 text-blue-600" />
              <span>Facebook Page Link</span>
            </label>
            <input
              type="url"
              value={form.socialLinks?.facebook || ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  socialLinks: { ...(form.socialLinks || {}), facebook: e.target.value },
                })
              }
              placeholder="https://www.facebook.com/somoyreport"
              className="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="flex items-center gap-1.5 font-semibold text-slate-700 mb-1">
              <Linkedin className="w-3.5 h-3.5 text-sky-700" />
              <span>LinkedIn Account Link</span>
            </label>
            <input
              type="url"
              value={form.socialLinks?.linkedin || ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  socialLinks: { ...(form.socialLinks || {}), linkedin: e.target.value },
                })
              }
              placeholder="https://www.linkedin.com/company/somoyreport"
              className="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
        </div>
      </div>

      {isSuperAdmin && mode === 'general' && (
        <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-[#0B1B36]">Export Built Production Folder (dist.zip)</div>
            <p className="text-[11px] text-slate-500">
              Download the compiled <span className="font-mono">dist/</span> archive for direct extraction on cPanel.
            </p>
            {distError && <p className="text-[11px] text-red-600 mt-1">{distError}</p>}
          </div>
          <button
            type="button"
            disabled={downloadingDist}
            onClick={handleDownloadDistZip}
            className="px-3.5 py-2 text-xs font-semibold border border-slate-300 text-[#0B1B36] bg-slate-50 hover:bg-slate-100 rounded inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingDist ? 'Preparing ZIP...' : 'Download dist.zip'}</span>
          </button>
        </div>
      )}
    </form>
  );
}
