import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  CalendarClock,
  Camera,
  Database,
  FileEdit,
  FileText,
  Film,
  FolderTree,
  Globe,
  HardDrive,
  Image,
  LayoutDashboard,
  LayoutTemplate,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Tag,
  UserCheck,
  Users,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { SeoHead } from '../../components/SeoHead';
import { usePortal } from '../../context/PortalContext';
import {
  cleanupPendingAiArticles,
  saveAiDraftsToFirestore,
  type AiDeskConfig,
  type AiDraftedArticle,
} from '../../lib/aiDesk';
import { mergeWithStandardCategories } from '../../lib/categories';
import { cacheArticlesToArchive, flushPendingArticleWrites } from '../../lib/evergreenArchive';
import { db } from '../../lib/firebase';
import type {
  ActivityLog,
  Advertisement,
  Article,
  Author,
  Category,
  CommentItem,
  EditorialNotification,
  MediaItem,
  PortalUser,
  Subscriber,
  TagItem,
} from '../../types/news';
import { AdminOverview } from './AdminOverview';
import { AiNewsDeskPanel } from './AiNewsDeskPanel';
import { ArticleEditor } from './ArticleEditor';
import { ArticleListPanel } from './ArticleListPanel';
import { DatabaseArchivePanel } from './DatabaseArchivePanel';
import { MediaLibraryPanel } from './MediaLibraryPanel';
import { MonetizationEngagementPanel } from './MonetizationEngagementPanel';
import { SettingsSecurityPanel } from './SettingsSecurityPanel';
import { SliderManagerPanel } from './SliderManagerPanel';
import { TaxonomyAuthorsPanel } from './TaxonomyAuthorsPanel';

type AdminTab =
  | 'overview'
  | 'slider'
  | 'ai_desk'
  | 'create'
  | 'all_news'
  | 'drafts'
  | 'scheduled'
  | 'breaking'
  | 'featured'
  | 'categories'
  | 'tags'
  | 'authors'
  | 'media'
  | 'videos'
  | 'gallery'
  | 'ads'
  | 'seo'
  | 'customization'
  | 'language'
  | 'subscribers'
  | 'comments'
  | 'notifications'
  | 'analytics'
  | 'archive'
  | 'users'
  | 'security'
  | 'general';

const NAV_ITEMS: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'slider', label: 'Top Slider (4:3)', icon: Film },
  { id: 'ai_desk', label: 'AI News Desk (24h)', icon: Bot },
  { id: 'create', label: 'Create News', icon: Plus },
  { id: 'all_news', label: 'All News', icon: FileText },
  { id: 'drafts', label: 'Draft News', icon: FileEdit },
  { id: 'scheduled', label: 'Scheduled News', icon: CalendarClock },
  { id: 'breaking', label: 'Breaking News', icon: Zap },
  { id: 'featured', label: 'Featured News', icon: Star },
  { id: 'categories', label: 'Categories', icon: FolderTree },
  { id: 'tags', label: 'Tags', icon: Tag },
  { id: 'authors', label: 'Authors', icon: UserCheck },
  { id: 'media', label: 'Media Library', icon: Image },
  { id: 'videos', label: 'Video Management', icon: Video },
  { id: 'gallery', label: 'Photo Gallery', icon: Camera },
  { id: 'ads', label: 'Advertisement Management', icon: Megaphone },
  { id: 'seo', label: 'SEO & Legal Pages', icon: Globe },
  { id: 'customization', label: 'Website Customization', icon: LayoutTemplate },
  { id: 'language', label: 'Language Settings', icon: Globe },
  { id: 'subscribers', label: 'Newsletter Subscribers', icon: Mail },
  { id: 'comments', label: 'Comments Management', icon: MessageSquare },
  { id: 'notifications', label: 'Breaking Alerts', icon: Bell },
  { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { id: 'archive', label: '20Y Archive & DB Vault', icon: Database },
  { id: 'users', label: 'Admin Users', icon: Users },
  { id: 'security', label: 'Security & Logs', icon: ShieldCheck },
  { id: 'general', label: 'General Settings', icon: Settings },
];

export function AdminDashboard({ onNavigatePublic }: { onNavigatePublic: (path: string) => void }) {
  const {
    user,
    portalUser,
    authReady,
    signingIn,
    authError,
    isStaff,
    isAdmin,
    settings,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signOutUser,
  } = usePortal();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [editingArticle, setEditingArticle] = useState<Article | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [articles, setArticles] = useState<Article[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [ads, setAds] = useState<Advertisement[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [usersList, setUsersList] = useState<PortalUser[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [notifications, setNotifications] = useState<EditorialNotification[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [aiConfig, setAiConfig] = useState<AiDeskConfig | null>(null);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiBannerMsg, setAiBannerMsg] = useState<string | null>(null);
  const [serverPendingDrafts, setServerPendingDrafts] = useState<AiDraftedArticle[]>([]);
  const [loadingOlderArticles, setLoadingOlderArticles] = useState(false);
  const [hasMoreArticles, setHasMoreArticles] = useState(true);
  const lastArticleCursorRef = useRef<QueryDocumentSnapshot | null>(null);

  const loadAdminData = useCallback(async () => {
    if (!authReady || !user || !isStaff) return;
    setLoadingData(true);
    try {
      // Silently auto-flush any offline/quota-queued article writes when admin reconnects
      void flushPendingArticleWrites();

      const [artSnap, pendingArtSnap, catSnap, tagSnap, authSnap, medSnap, commSnap, notifSnap] = await Promise.all([
        getDocs(query(collection(db, 'articles'), orderBy('updatedAt', 'desc'), limit(120))).catch(() =>
          getDocs(query(collection(db, 'articles'), limit(120)))
        ),
        getDocs(query(collection(db, 'articles'), where('status', '==', 'pending_review'), limit(60))).catch(
          () => null
        ),
        getDocs(query(collection(db, 'categories'), limit(60))).catch(() => null),
        getDocs(query(collection(db, 'tags'), limit(60))).catch(() => null),
        getDocs(query(collection(db, 'authors'), limit(50))).catch(() => null),
        getDocs(query(collection(db, 'media'), limit(80))).catch(() => null),
        getDocs(query(collection(db, 'comments'), limit(80))).catch(() => null),
        getDocs(query(collection(db, 'notifications'), limit(20))).catch(() => null),
      ]);

      const mergedMap = new Map<string, Article>();
      if (pendingArtSnap) {
        pendingArtSnap.docs.forEach((d) => {
          mergedMap.set(d.id, { id: d.id, ...(d.data() as Omit<Article, 'id'>) });
        });
      }
      artSnap.docs.forEach((d) => {
        if (!mergedMap.has(d.id)) {
          mergedMap.set(d.id, { id: d.id, ...(d.data() as Omit<Article, 'id'>) });
        }
      });
      lastArticleCursorRef.current =
        artSnap.docs.length > 0 ? artSnap.docs[artSnap.docs.length - 1] : null;
      setHasMoreArticles(artSnap.docs.length >= 120);

      const loadedArticles = Array.from(mergedMap.values());
      setArticles(loadedArticles);
      void cacheArticlesToArchive(loadedArticles, { syncServerMirror: true });
      if (catSnap) {
        const loaded = catSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }));
        setCategories(mergeWithStandardCategories(loaded));
      } else {
        setCategories(mergeWithStandardCategories([]));
      }
      if (tagSnap) setTags(tagSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TagItem, 'id'>) })));
      if (authSnap) setAuthors(authSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Author, 'id'>) })));
      if (medSnap) setMediaItems(medSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MediaItem, 'id'>) })));
      if (commSnap) setComments(commSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      if (notifSnap) {
        setNotifications(
          notifSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EditorialNotification, 'id'>) }))
        );
      }

      if (isAdmin) {
        const [adSnap, subSnap, usrSnap, logSnap] = await Promise.all([
          getDocs(query(collection(db, 'advertisements'), limit(40))).catch(() => null),
          getDocs(query(collection(db, 'subscribers'), limit(200))).catch(() => null),
          getDocs(query(collection(db, 'users'), limit(100))).catch(() => null),
          getDocs(query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(50))).catch(() => null),
        ]);
        if (adSnap) setAds(adSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Advertisement, 'id'>) })));
        if (subSnap) setSubscribers(subSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subscriber, 'id'>) })));
        if (usrSnap) setUsersList(usrSnap.docs.map((d) => d.data() as PortalUser));
        if (logSnap) setActivityLogs(logSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) })));
      }
    } finally {
      setLoadingData(false);
    }
  }, [authReady, user, isStaff, isAdmin]);

  const handleLoadOlderAdminArticles = useCallback(async () => {
    if (!lastArticleCursorRef.current || loadingOlderArticles) return;
    setLoadingOlderArticles(true);
    try {
      const nextSnap = await getDocs(
        query(
          collection(db, 'articles'),
          orderBy('updatedAt', 'desc'),
          startAfter(lastArticleCursorRef.current),
          limit(150)
        )
      );
      lastArticleCursorRef.current =
        nextSnap.docs.length > 0 ? nextSnap.docs[nextSnap.docs.length - 1] : null;
      setHasMoreArticles(nextSnap.docs.length >= 150);

      const older = nextSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Article, 'id'>) }));
      if (older.length > 0) {
        void cacheArticlesToArchive(older, { syncServerMirror: true });
        setArticles((prev) => {
          const map = new Map<string, Article>(prev.map((a) => [a.id, a]));
          older.forEach((a) => map.set(a.id, a));
          return Array.from(map.values());
        });
      }
    } catch {
      setHasMoreArticles(false);
    } finally {
      setLoadingOlderArticles(false);
    }
  }, [loadingOlderArticles]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const articlesRef = useRef<Article[]>(articles);
  const authorsRef = useRef<Author[]>(authors);
  const aiRunningRef = useRef<boolean>(aiRunning);
  const syncingRef = useRef<boolean>(false);

  useEffect(() => {
    articlesRef.current = articles;
  }, [articles]);

  useEffect(() => {
    authorsRef.current = authors;
  }, [authors]);

  useEffect(() => {
    aiRunningRef.current = aiRunning;
  }, [aiRunning]);

  const handleRunAiDesk = useCallback(
    async (overrideCategories?: string[], overrideCount?: number) => {
      if (!user || !isAdmin || aiRunningRef.current) return;
      setAiRunning(true);
      aiRunningRef.current = true;
      setAiBannerMsg(null);
      try {
        const currentArticles = articlesRef.current;
        const existingHeadlines = currentArticles
          .slice(0, 25)
          .map((a) => a.headlineEn || a.headlineBn || '')
          .filter(Boolean);

        const resp = await fetch('/api/ai-desk/curate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            categories: overrideCategories,
            count: overrideCount,
            existingHeadlines,
            async: true,
          }),
        });

        const rawBody = await resp.text();
        let data: {
          started?: boolean;
          articles?: AiDraftedArticle[];
          config?: AiDeskConfig;
          error?: string;
        } = {};
        try {
          data = JSON.parse(rawBody);
        } catch {
          throw new Error(
            resp.ok
              ? 'সার্ভার থেকে অপ্রত্যাশিত তথ্য এসেছে।'
              : `সার্ভার সময়সীমা বা ত্রুটি (${resp.status})। অনুগ্রহ করে আবার চেষ্টা করুন।`
          );
        }

        if (data.config) setAiConfig(data.config);
        if (!resp.ok) {
          throw new Error(data.error || 'AI news curation failed.');
        }

        let drafted: AiDraftedArticle[] = data.articles || [];

        if (data.started) {
          // Poll server status until background job completes (prevents mobile/proxy 30s timeouts)
          let finalStatus: AiDeskConfig | null = null;
          for (let attempt = 0; attempt < 80; attempt++) {
            await new Promise((r) => setTimeout(r, 2000));
            const stRes = await fetch('/api/ai-desk/status');
            if (!stRes.ok) continue;
            const stJson = (await stRes.json()) as { config: AiDeskConfig; pendingCount: number };
            setAiConfig(stJson.config);
            if (stJson.config.lastRunStatus !== 'running') {
              finalStatus = stJson.config;
              break;
            }
          }

          if (finalStatus?.lastRunStatus === 'error') {
            throw new Error(finalStatus.lastRunMessage || 'AI নিউজ সংগ্রহ ব্যর্থ হয়েছে।');
          }

          const pendRes = await fetch('/api/ai-desk/pending');
          if (pendRes.ok) {
            const pendJson = (await pendRes.json()) as {
              articles: AiDraftedArticle[];
              config: AiDeskConfig;
            };
            drafted = pendJson.articles || [];
            setAiConfig(pendJson.config);
          }
        }

        if (drafted.length > 0) {
          setServerPendingDrafts(drafted);
        }

        let savedCount = 0;
        let ackKeys: string[] = [];
        let firestoreSyncErr: string | null = null;
        try {
          const result = await saveAiDraftsToFirestore({
            drafts: drafted,
            userUid: user.uid,
            userEmail: user.email || '',
            userRole: portalUser?.role || 'admin',
            authors: authorsRef.current,
            existingArticles: articlesRef.current,
          });
          savedCount = result.savedCount;
          ackKeys = result.ackKeys;
          await loadAdminData();
          if (ackKeys.length > 0) {
            await fetch('/api/ai-desk/ack-pending', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ draftKeys: ackKeys }),
            });
            const ackSet = new Set(ackKeys);
            setServerPendingDrafts((prev) => prev.filter((d) => !ackSet.has(d.draftKey)));
          }
        } catch (fsErr) {
          firestoreSyncErr = fsErr instanceof Error ? fsErr.message : 'Firestore sync skipped';
        }

        if (firestoreSyncErr && drafted.length > 0) {
          setAiBannerMsg(
            `${drafted.length} টি নতুন জাতীয় সংবাদ প্রস্তুত আছে। ছবি যুক্ত করে Approve & Publish চাপুন।`
          );
        } else {
          setAiBannerMsg(
            savedCount > 0
              ? `${savedCount} টি নতুন জাতীয় সংবাদ (রেফারেন্স ছাড়া) ছবি ও অনুমোদনের জন্য পাঠানো হয়েছে।`
              : drafted.length > 0
              ? 'সব সাম্প্রতিক সংবাদ অনুমোদনের তালিকায় প্রস্তুত আছে।'
              : 'নতুন কোনো সংবাদ পাওয়া যায়নি।'
          );
        }
      } catch (err) {
        setAiBannerMsg(err instanceof Error ? err.message : 'AI নিউজ সংগ্রহ ব্যর্থ হয়েছে।');
      } finally {
        setAiRunning(false);
        aiRunningRef.current = false;
      }
    },
    [user, isAdmin, portalUser?.role, loadAdminData]
  );

  const handleUpdateAiConfig = useCallback(async (patch: Partial<AiDeskConfig>) => {
    const resp = await fetch('/api/ai-desk/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { config?: AiDeskConfig };
      if (data.config) setAiConfig(data.config);
    }
  }, []);

  // Sync server AI Desk status, prune >24h unpublished AI drafts, claim 24-hour batch, and auto-trigger when >=24h elapsed
  const syncPendingFromServer = useCallback(async () => {
    if (!user || !isAdmin || syncingRef.current || aiRunningRef.current) return;
    syncingRef.current = true;
    try {
      const res = await fetch('/api/ai-desk/status');
      if (!res.ok) return;
      const statusData = (await res.json()) as { config: AiDeskConfig; pendingCount: number };
      setAiConfig(statusData.config);

      const maxAgeHours = statusData.config.intervalHours || 24;
      const expiredCleared = await cleanupPendingAiArticles({
        existingArticles: articlesRef.current,
        maxAgeHours,
      });
      if (expiredCleared > 0) {
        await loadAdminData();
      }

      if (statusData.pendingCount > 0) {
        const pendRes = await fetch('/api/ai-desk/pending');
        if (pendRes.ok) {
          const pendData = (await pendRes.json()) as {
            articles: AiDraftedArticle[];
            config: AiDeskConfig;
          };
          setAiConfig(pendData.config);
          if (pendData.articles?.length) {
            setServerPendingDrafts(pendData.articles);
            try {
              const { savedCount, ackKeys } = await saveAiDraftsToFirestore({
                drafts: pendData.articles,
                userUid: user.uid,
                userEmail: user.email || '',
                userRole: portalUser?.role || 'admin',
                authors: authorsRef.current,
                existingArticles: articlesRef.current,
              });
              await loadAdminData();
              if (ackKeys.length > 0) {
                await fetch('/api/ai-desk/ack-pending', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ draftKeys: ackKeys }),
                });
                const ackSet = new Set(ackKeys);
                setServerPendingDrafts((prev) => prev.filter((d) => !ackSet.has(d.draftKey)));
              }
              if (savedCount > 0) {
                setAiBannerMsg(
                  `স্বয়ংক্রিয় ২৪-ঘণ্টার শিডিউল থেকে ${savedCount} টি নতুন সংবাদ জমা হয়েছে (পুরোনো অপ্রকাশিত ড্রাফট সরানো হয়েছে)।`
                );
              }
            } catch {
              // Keep serverPendingDrafts visible on screen if Firestore sync fails
            }
          }
        }
      } else if (statusData.config.enabled && statusData.config.lastRunAt) {
        const elapsed = Date.now() - Date.parse(statusData.config.lastRunAt);
        const intervalMs = maxAgeHours * 3600 * 1000;
        if (elapsed >= intervalMs && !aiRunningRef.current) {
          await handleRunAiDesk();
        }
      }
    } catch (err) {
      setAiBannerMsg(err instanceof Error ? err.message : 'AI নিউজ সিঙ্ক করতে সমস্যা হয়েছে।');
    } finally {
      syncingRef.current = false;
    }
  }, [user, isAdmin, portalUser?.role, handleRunAiDesk, loadAdminData]);

  useEffect(() => {
    if (!authReady || !user || !isAdmin) return;
    syncPendingFromServer();
    const timer = setInterval(syncPendingFromServer, 60 * 1000);
    return () => {
      clearInterval(timer);
    };
  }, [authReady, user, isAdmin, syncPendingFromServer]);

  // Security Gate: Not signed in
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-600">
        Verifying editorial session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <SeoHead title="Editorial CMS Sign In" noIndex />
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#0B1B36] text-white rounded flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-editorial text-xl font-bold text-[#0B1B36]">
                {settings.brandNameEn} CMS
              </h1>
              <p className="text-xs text-slate-500">Protected Newsroom & Editorial Console</p>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Access is restricted to authorized editorial personnel (Super Admin, Editors, News Managers, Authors, and Reporters). Public admin registration is disabled.
          </p>

          {authError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800 space-y-2">
              <p className="font-semibold leading-relaxed">{authError.message}</p>
              {authError.isUnauthorizedDomain && (
                <a
                  href="https://console.firebase.google.com/project/gen-lang-client-0628912980/authentication/settings"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold underline text-red-900"
                >
                  Open Firebase Console → Authorized Domains
                </a>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => signInWithGoogle()}
            className="w-full py-2.5 px-4 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <LogIn className="w-4 h-4" />
            <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          <button
            type="button"
            disabled={signingIn}
            onClick={() => signInWithGoogleRedirect()}
            className="w-full py-2 px-4 text-xs font-medium border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-60"
          >
            পপআপ কাজ না করলে Redirect দিয়ে লগইন করুন
          </button>

          <button
            type="button"
            onClick={() => onNavigatePublic('/')}
            className="w-full py-2 text-xs text-slate-500 hover:text-[#0B1B36]"
          >
            ← Return to Public News Portal
          </button>
        </div>
      </div>
    );
  }

  // Signed in, but not editorial staff
  if (!isStaff) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <SeoHead title="Access Restricted" noIndex />
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-8 space-y-4">
          <h1 className="font-editorial text-xl font-bold text-[#0B1B36]">Access Restricted</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            You are signed in as <strong>{user.email}</strong> (Role: <strong>{portalUser?.role || 'reader'}</strong>). Editorial dashboard privileges must be granted by the Super Admin.
          </p>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigatePublic('/')}
              className="flex-1 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded"
            >
              Return to Portal
            </button>
            <button
              type="button"
              onClick={() => signOutUser()}
              className="px-4 py-2 text-xs border border-slate-300 rounded"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const openCreate = () => {
    setEditingArticle(null);
    setActiveTab('create');
    setMobileNavOpen(false);
  };

  const openEdit = (article: Article) => {
    setEditingArticle(article);
    setActiveTab('create');
    setMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <SeoHead title="Editorial CMS Dashboard" noIndex />

      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#0B1B36] text-white rounded flex items-center justify-center font-editorial font-bold text-sm">
              {settings.brandNameEn.slice(0, 1)}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#0B1B36] truncate">{settings.brandNameEn}</div>
              <div className="text-[11px] text-slate-400 uppercase">{portalUser?.role || 'staff'}</div>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const pendingApprovalCount =
              item.id === 'ai_desk'
                ? articles.filter((a) => a.status === 'pending_review').length + serverPendingDrafts.length
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'create') setEditingArticle(null);
                  setActiveTab(item.id);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded transition-colors ${
                  active
                    ? 'bg-blue-50 text-[#0B1B36] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-[#0B1B36]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {pendingApprovalCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500 text-white rounded-full">
                    {pendingApprovalCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <button
            type="button"
            onClick={openCreate}
            className="w-full py-2.5 px-3 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold rounded flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Publish A News</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigatePublic('/')}
            className="w-full py-2 px-3 border border-slate-200 text-slate-600 hover:text-[#0B1B36] text-xs font-medium rounded flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>View Live Portal</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Admin Bar */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="lg:hidden p-1.5 text-slate-700 hover:bg-slate-100 rounded"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div>
              <div className="text-sm font-bold text-[#0B1B36]">
                {portalUser?.displayName || user.displayName}
              </div>
              <div className="text-[11px] text-slate-400">{user.email}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {loadingData && <span className="text-xs text-slate-400">Syncing...</span>}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('ai_desk')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded border transition-colors ${
                  activeTab === 'ai_desk'
                    ? 'bg-[#0B1B36] text-white border-[#0B1B36]'
                    : 'bg-amber-50 text-[#0B1B36] border-amber-300 hover:bg-amber-100'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>AI News</span>
                {(articles.filter((a) => a.status === 'pending_review').length + serverPendingDrafts.length) > 0 && (
                  <span className="px-1.5 py-0.2 text-[10px] font-bold bg-amber-600 text-white rounded-full">
                    {articles.filter((a) => a.status === 'pending_review').length + serverPendingDrafts.length}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('all_news')}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 border border-slate-200 rounded hover:border-slate-300"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Find Stories...</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              title="Breaking Push Alerts"
              className="p-2 text-slate-500 hover:text-[#0B1B36] border border-slate-200 rounded"
            >
              <Bell className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => signOutUser()}
              title="Sign Out"
              className="p-2 text-slate-500 hover:text-red-600 border border-slate-200 rounded"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Nav Drawer */}
        {mobileNavOpen && (
          <div className="lg:hidden bg-white border-b border-slate-200 p-3 grid grid-cols-2 gap-1.5">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'create') setEditingArticle(null);
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`text-left px-3 py-2 text-xs rounded ${
                  activeTab === item.id ? 'bg-blue-50 font-bold text-[#0B1B36]' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto">
          {activeTab === 'overview' && (
            <AdminOverview
              articles={articles}
              categories={categories}
              authors={authors}
              subscribers={subscribers}
              activeAdsCount={ads.filter((a) => a.isActive).length}
              serverPendingCount={serverPendingDrafts.length}
              aiBannerMsg={aiBannerMsg}
              onCreateNew={openCreate}
              onOpenAiDesk={() => setActiveTab('ai_desk')}
              onEditArticle={openEdit}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'slider' && (
            <SliderManagerPanel
              articles={articles}
              categories={categories}
              authors={authors}
              mediaItems={mediaItems}
              onRefresh={loadAdminData}
              onEditArticle={openEdit}
              onNavigatePublic={onNavigatePublic}
            />
          )}

          {activeTab === 'ai_desk' && (
            <AiNewsDeskPanel
              articles={articles}
              categories={categories}
              mediaItems={mediaItems}
              aiConfig={aiConfig}
              aiRunning={aiRunning}
              aiBannerMsg={aiBannerMsg}
              serverPendingDrafts={serverPendingDrafts}
              onSyncServerPending={syncPendingFromServer}
              onRunNow={handleRunAiDesk}
              onUpdateConfig={handleUpdateAiConfig}
              onEditArticle={openEdit}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'create' && (
            <ArticleEditor
              existingArticle={editingArticle}
              categories={categories}
              authors={authors}
              tags={tags}
              mediaItems={mediaItems}
              onSaved={async () => {
                await loadAdminData();
                setActiveTab('all_news');
              }}
              onCancel={() => setActiveTab('all_news')}
            />
          )}

          {(activeTab === 'all_news' ||
            activeTab === 'drafts' ||
            activeTab === 'scheduled' ||
            activeTab === 'breaking' ||
            activeTab === 'featured' ||
            activeTab === 'videos' ||
            activeTab === 'gallery') && (
            <div className="space-y-4">
              <ArticleListPanel
                title={NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'News Management'}
                articles={articles}
                filterMode={
                  activeTab === 'all_news'
                    ? 'all'
                    : activeTab === 'drafts'
                    ? 'draft'
                    : activeTab === 'videos'
                    ? 'video'
                    : activeTab
                }
                onCreateNew={openCreate}
                onEditArticle={openEdit}
                onRefresh={loadAdminData}
                onNavigatePublic={onNavigatePublic}
              />
              {hasMoreArticles && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlderArticles}
                    onClick={() => void handleLoadOlderAdminArticles()}
                    className="px-4 py-2 text-xs font-semibold bg-white border border-slate-300 text-[#0B1B36] rounded hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>
                      {loadingOlderArticles ? 'Loading Older Archive...' : 'Load Older Archive (+150)'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {(activeTab === 'categories' || activeTab === 'tags' || activeTab === 'authors') && (
            <TaxonomyAuthorsPanel
              mode={activeTab}
              categories={categories}
              tags={tags}
              authors={authors}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'media' && (
            <MediaLibraryPanel mediaItems={mediaItems} onRefresh={loadAdminData} />
          )}

          {(activeTab === 'ads' ||
            activeTab === 'subscribers' ||
            activeTab === 'comments' ||
            activeTab === 'notifications') && (
            <MonetizationEngagementPanel
              mode={activeTab}
              ads={ads}
              subscribers={subscribers}
              comments={comments}
              notifications={notifications}
              onRefresh={loadAdminData}
            />
          )}

          {(activeTab === 'seo' ||
            activeTab === 'customization' ||
            activeTab === 'language' ||
            activeTab === 'analytics' ||
            activeTab === 'users' ||
            activeTab === 'security' ||
            activeTab === 'general') && (
            <SettingsSecurityPanel
              mode={activeTab}
              articles={articles}
              usersList={usersList}
              activityLogs={activityLogs}
              onRefresh={loadAdminData}
            />
          )}
          {activeTab === 'archive' && (
            <DatabaseArchivePanel
              articles={articles}
              mediaItems={mediaItems}
              activityLogs={activityLogs}
              onRefresh={loadAdminData}
            />
          )}
        </main>
      </div>
    </div>
  );
}
