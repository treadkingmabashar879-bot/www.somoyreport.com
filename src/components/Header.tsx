import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Facebook,
  Globe,
  Home,
  Linkedin,
  LogIn,
  LogOut,
  Menu,
  PlayCircle,
  Search,
  ShieldCheck,
  X,
  Youtube,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { HEADER_NAV_ORDER, LATEST_VIRTUAL_CATEGORY } from '../lib/categories';
import { getCategoryName, UI_COPY } from '../lib/i18n';
import { isSafeUrl } from '../lib/sanitize';
import type { Category } from '../types/news';
import { AdSlot } from './AdSlot';
import { AnimatedMastheadLogo } from './AnimatedMastheadLogo';
import { PWAInstallButton } from './PWAInstallControl';
import { SocialFoldersCorner } from './SocialFoldersCorner';

interface HeaderProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

const DEFAULT_BRAND_LOGO = '/assets/aistudio/6a3f0c59-c29a-4275-bc3a-3e3343a50608_8fc8e80b.png';
const LEGACY_BRAND_LOGOS = new Set([
  '/src/assets/images/somoy_report_logo_1797888228551.jpg',
  '/src/assets/images/somoy_report_logo_trimmed.jpg',
  '/src/assets/images/somoy_report_logo_final.jpg',
  '/src/assets/images/somoy_report_logo_alpha.png',
]);

export function Header({ currentPath, onNavigate }: HeaderProps) {
  const {
    user,
    portalUser,
    signingIn,
    authError,
    clearAuthError,
    isStaff,
    lang,
    setLang,
    settings,
    categories,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signOutUser,
  } = usePortal();

  const t = UI_COPY[lang];
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [logoAnimKey, setLogoAnimKey] = useState(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const brandName = lang === 'bn' ? settings.brandNameBn : settings.brandNameEn;
  const tagline = lang === 'bn' ? settings.taglineBn : settings.taglineEn;

  const formattedDate = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: settings.timezone || 'Asia/Dhaka',
      }).format(now);
    } catch {
      return now.toDateString();
    }
  }, [now, lang, settings.timezone]);

  const formattedTime = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: settings.timezone || 'Asia/Dhaka',
      }).format(now);
    } catch {
      return '';
    }
  }, [now, lang, settings.timezone]);

  // Build ordered primary horizontal navigation tabs matching the masthead strip
  const primaryBarItems = useMemo<Category[]>(() => {
    const bySlug = new Map<string, Category>();
    for (const c of categories) {
      if (c.isVisible) {
        bySlug.set(c.slug.toLowerCase(), c);
      }
    }

    const ordered: Category[] = [
      {
        ...LATEST_VIRTUAL_CATEGORY,
      },
    ];

    const usedSlugs = new Set<string>(['latest']);
    for (const slug of HEADER_NAV_ORDER) {
      if (slug === 'latest') continue;
      const found = bySlug.get(slug);
      if (found) {
        ordered.push(found);
        usedSlugs.add(slug);
      }
    }

    // Append any custom main-nav categories created in Admin CMS (excluding media sub-bar items)
    for (const c of categories) {
      const slug = c.slug.toLowerCase();
      if (
        c.isVisible &&
        c.inMainNav &&
        !usedSlugs.has(slug) &&
        slug !== 'gallery' &&
        slug !== 'video' &&
        slug !== 'economy' &&
        slug !== 'technology' &&
        slug !== 'education' &&
        slug !== 'health' &&
        slug !== 'religion'
      ) {
        ordered.push(c);
        usedSlugs.add(slug);
      }
    }

    return ordered;
  }, [categories]);

  const drawerCategories = useMemo(
    () => categories.filter((c) => c.isVisible).sort((a, b) => (a.order ?? 99) - (b.order ?? 99)),
    [categories]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;
    setSearchOpen(false);
    setDrawerOpen(false);
    onNavigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleNavClick = (path: string) => {
    setDrawerOpen(false);
    onNavigate(path);
  };

  const hasCustomLogo =
    isSafeUrl(settings.logoUrl) &&
    settings.logoUrl !== DEFAULT_BRAND_LOGO &&
    !LEGACY_BRAND_LOGOS.has(settings.logoUrl || '');
  const effectiveLogoUrl = hasCustomLogo ? settings.logoUrl! : DEFAULT_BRAND_LOGO;

  return (
    <header className="bg-white border-b border-slate-200 no-print">
      {/* Top Information Bar */}
      <div className="bg-[#0B1B36] text-slate-200 text-xs">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 truncate tabular-nums">
            <span className="truncate">{formattedDate}</span>
            {formattedTime && (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="font-mono-tabular whitespace-nowrap shrink-0">
                  {formattedTime} {lang === 'bn' ? 'ঢাকা' : 'BST'}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Social Media Links */}
            <div className="hidden md:flex items-center gap-2.5 pr-3 border-r border-slate-700">
              {isSafeUrl(settings.socialLinks?.facebook) && (
                <a
                  href={settings.socialLinks?.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="text-slate-300 hover:text-white transition-colors"
                >
                  <Facebook className="w-3.5 h-3.5" />
                </a>
              )}
              {isSafeUrl(settings.socialLinks?.youtube) && (
                <a
                  href={settings.socialLinks?.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="YouTube"
                  className="text-slate-300 hover:text-white transition-colors"
                >
                  <Youtube className="w-3.5 h-3.5" />
                </a>
              )}
              {isSafeUrl(settings.socialLinks?.linkedin) && (
                <a
                  href={settings.socialLinks?.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="LinkedIn"
                  className="text-slate-300 hover:text-white transition-colors"
                >
                  <Linkedin className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            <PWAInstallButton variant="topbar" />

            <button
              type="button"
              onClick={() => handleNavClick('/search')}
              aria-label={t.searchButton}
              className="md:hidden text-slate-200 hover:text-white p-1"
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            {/* Auth / Admin Action */}
            {user ? (
              <div className="flex items-center gap-2.5">
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => handleNavClick('/admin')}
                    className="flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t.adminPanel}</span>
                  </button>
                )}
                <span className="hidden sm:inline text-slate-300 truncate max-w-[120px]">
                  {portalUser?.displayName || user.displayName}
                </span>
                <button
                  type="button"
                  onClick={() => signOutUser()}
                  title={t.signOut}
                  className="text-slate-300 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => signInWithGoogle()}
                className="flex items-center gap-1 text-slate-200 hover:text-white font-medium whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{signingIn ? '...' : t.signIn}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {authError && (
        <div className="bg-red-50 border-b border-red-200 text-red-900 text-xs">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{authError.message}</span>
              {authError.isUnauthorizedDomain ? (
                <a
                  href="https://console.firebase.google.com/project/gen-lang-client-0628912980/authentication/settings"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline"
                >
                  Firebase Authorized Domains
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => signInWithGoogleRedirect()}
                  className="font-semibold underline"
                >
                  Redirect দিয়ে চেষ্টা করুন
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Close alert"
              className="p-0.5 hover:bg-red-100 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Header Banner Ad */}
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6">
        <AdSlot position="header_banner" className="my-2.5" />
      </div>

      {/* Main Brand Masthead (Centered Animated Logo) */}
      <div className="max-w-[1320px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3.5 bg-white overflow-x-clip">
        <div className="relative flex items-center justify-center min-h-[82px] sm:min-h-[106px] md:min-h-[124px]">
          {/* Social Channel Folders (Desktop Left Corner) */}
          <div className="hidden md:flex items-center shrink-0 absolute left-0 top-1/2 -translate-y-1/2 z-10">
            <SocialFoldersCorner variant="light" />
          </div>

          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setLogoAnimKey((prev) => prev + 1);
              handleNavClick('/');
            }}
            aria-label={brandName}
            className="flex items-center justify-center mx-auto group shrink-0"
          >
            <AnimatedMastheadLogo
              key={logoAnimKey}
              logoUrl={effectiveLogoUrl}
              brandName={brandName}
              isDefaultBrandLogo={!hasCustomLogo}
            />
            <span className="sr-only">{brandName}</span>
          </a>

          {/* Quick Search & Admin CMS Actions (Desktop Right) */}
          <div className="hidden md:flex items-center gap-2 shrink-0 absolute right-0 top-1/2 -translate-y-1/2">
          {searchOpen ? (
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t.searchPlaceholder}
                autoFocus
                className="w-40 sm:w-64 px-3 py-1.5 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 whitespace-nowrap"
              >
                {t.searchButton}
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={t.searchButton}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-sm text-slate-700 border border-slate-200 rounded hover:border-slate-400 hover:text-[#0B1B36] transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-4 h-4" />
              <span className="hidden sm:inline">{t.searchButton}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleNavClick('/admin')}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{t.adminPanel}</span>
          </button>
          </div>
        </div>

        {/* Social Channel Folders (Mobile Corner Row) */}
        <div className="flex md:hidden justify-end pt-1.5">
          <SocialFoldersCorner variant="light" />
        </div>
      </div>

      {/* Primary Scrollable Category Strip + Eng Toggle + Menu (Directly Below Brand Name) */}
      <nav aria-label="Primary news sections" className="border-y border-slate-200 bg-white">
        <div className="max-w-[1320px] mx-auto flex items-stretch h-11">
          <div className="flex-1 overflow-x-auto no-scrollbar flex items-center px-2 sm:px-4">
            {primaryBarItems.map((cat) => {
              const targetPath = `/category/${cat.slug}`;
              const active =
                currentPath === targetPath ||
                (cat.slug === 'international' && currentPath === '/category/world') ||
                (cat.slug === 'business' && currentPath === '/category/economy');
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleNavClick(targetPath)}
                  className={`px-3 sm:px-4 h-full flex items-center text-[15px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#1D70B8] text-[#1D70B8] font-semibold'
                      : 'border-transparent text-slate-900 font-medium hover:text-[#1D70B8]'
                  }`}
                >
                  {getCategoryName(cat, lang)}
                </button>
              );
            })}
          </div>

          {/* Right Sticky Language Switcher & Menu Drawer Button */}
          <div className="flex items-stretch shrink-0 border-l border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
              aria-label={lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'}
              className="bg-[#FDF0F0] hover:bg-[#FADADA] text-slate-900 px-3 sm:px-4 h-full flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              <Globe className="w-4 h-4 text-slate-700 shrink-0" />
              <span>{lang === 'bn' ? 'Eng' : 'বাংলা'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label="Toggle all sections menu"
              className="px-3.5 sm:px-4 h-full border-l border-slate-200 bg-white hover:bg-slate-50 text-slate-900 flex items-center justify-center shrink-0 transition-colors"
            >
              {drawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </nav>

      {/* Sub-Navigation Media Bar: Photos · Video · Home */}
      <div className="bg-[#F7F8FA] border-b border-slate-200">
        <div className="max-w-[1320px] mx-auto h-10 flex items-center divide-x divide-slate-300">
          <button
            type="button"
            onClick={() => handleNavClick('/category/gallery')}
            className={`flex-1 sm:flex-none sm:px-7 h-full flex items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
              currentPath === '/category/gallery' || currentPath === '/category/photos'
                ? 'text-[#B91C1C] font-semibold bg-white'
                : 'text-slate-800 hover:text-[#B91C1C]'
            }`}
          >
            <Camera className="w-4 h-4 text-[#B91C1C] shrink-0" />
            <span>{lang === 'bn' ? 'ছবি' : 'Photos'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('/category/video')}
            className={`flex-1 sm:flex-none sm:px-7 h-full flex items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
              currentPath === '/category/video'
                ? 'text-[#B91C1C] font-semibold bg-white'
                : 'text-slate-800 hover:text-[#B91C1C]'
            }`}
          >
            <PlayCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />
            <span>{lang === 'bn' ? 'ভিডিও' : 'Video'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('/')}
            className={`flex-1 sm:flex-none sm:px-7 h-full flex items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
              currentPath === '/'
                ? 'text-[#B91C1C] font-semibold bg-white'
                : 'text-slate-800 hover:text-[#B91C1C]'
            }`}
          >
            <Home className="w-4 h-4 text-[#B91C1C] shrink-0" />
            <span>{t.home}</span>
          </button>
        </div>
      </div>

      {/* Expandable Sections & Utility Drawer (Mobile + Desktop) */}
      {drawerOpen && (
        <div className="border-t border-slate-200 bg-white shadow-lg">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-5 space-y-5">
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 max-w-lg">
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36]"
              />
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800"
              >
                {t.searchButton}
              </button>
            </form>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
                {lang === 'bn' ? 'সকল সংবাদ বিভাগ' : 'All News Sections'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                <button
                  type="button"
                  onClick={() => handleNavClick('/')}
                  className={`text-left px-3 py-2 text-sm rounded border transition-colors ${
                    currentPath === '/'
                      ? 'bg-[#0B1B36] text-white border-[#0B1B36] font-semibold'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {t.home}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('/category/latest')}
                  className={`text-left px-3 py-2 text-sm rounded border transition-colors ${
                    currentPath === '/category/latest'
                      ? 'bg-[#1D70B8] text-white border-[#1D70B8] font-semibold'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {lang === 'bn' ? 'সর্বশেষ' : 'Latest'}
                </button>
                {drawerCategories.map((cat) => {
                  const active = currentPath === `/category/${cat.slug}`;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleNavClick(`/category/${cat.slug}`)}
                      className={`text-left px-3 py-2 text-sm rounded border transition-colors ${
                        active
                          ? 'bg-[#1D70B8] text-white border-[#1D70B8] font-semibold'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {getCategoryName(cat, lang)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLang('bn')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded border ${
                    lang === 'bn'
                      ? 'bg-[#0B1B36] text-white border-[#0B1B36]'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  বাংলা সংস্করণ
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded border ${
                    lang === 'en'
                      ? 'bg-[#0B1B36] text-white border-[#0B1B36]'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  English Edition
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <PWAInstallButton variant="drawer" />
                <button
                  type="button"
                  onClick={() => handleNavClick('/admin')}
                  className="px-4 py-2 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800"
                >
                  {t.adminPanel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
