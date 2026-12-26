import { usePortal } from '../context/PortalContext';
import { getCategoryName } from '../lib/i18n';
import type { LegalPageKey } from '../types/news';
import { AdSlot } from './AdSlot';
import { SocialFoldersCorner } from './SocialFoldersCorner';

interface FooterProps {
  onNavigate: (path: string) => void;
}

const LEGAL_LINKS: { key: LegalPageKey; slug: string }[] = [
  { key: 'about', slug: 'about' },
  { key: 'contact', slug: 'contact' },
  { key: 'editorialPolicy', slug: 'editorial-policy' },
  { key: 'correctionsPolicy', slug: 'corrections-policy' },
  { key: 'privacy', slug: 'privacy-policy' },
  { key: 'terms', slug: 'terms-and-conditions' },
  { key: 'disclaimer', slug: 'disclaimer' },
  { key: 'advertisementPolicy', slug: 'advertisement-policy' },
  { key: 'copyrightPolicy', slug: 'copyright-policy' },
];

export function Footer({ onNavigate }: FooterProps) {
  const { settings, categories, lang } = usePortal();
  const brandName = lang === 'bn' ? settings.brandNameBn : settings.brandNameEn;
  const tagline = lang === 'bn' ? settings.taglineBn : settings.taglineEn;

  return (
    <footer className="bg-[#0B1B36] text-slate-300 mt-14 no-print">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-8">
        <AdSlot position="footer" className="mb-8 bg-white/95" />
      </div>

      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-10 border-b border-slate-800">
        {/* Brand & Contact */}
        <div className="md:col-span-4 space-y-3">
          <div className="font-editorial text-2xl font-bold text-white">{brandName}</div>
          {tagline && <p className="text-sm text-slate-400 leading-relaxed">{tagline}</p>}
          <div className="pt-2 space-y-1 text-xs text-slate-400">
            {settings.officeAddress && <div>{settings.officeAddress}</div>}
            {settings.contactEmail && <div>{settings.contactEmail}</div>}
            {settings.contactPhone && <div className="tabular-nums">{settings.contactPhone}</div>}
          </div>
          <SocialFoldersCorner variant="dark" className="pt-2" />
        </div>

        {/* Sections */}
        <div className="md:col-span-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">
            {lang === 'bn' ? 'সংবাদ বিভাগ' : 'News Sections'}
          </h3>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {categories.slice(0, 12).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onNavigate(`/category/${cat.slug}`)}
                className="text-left text-slate-300 hover:text-white transition-colors truncate"
              >
                {getCategoryName(cat, lang)}
              </button>
            ))}
          </div>
        </div>

        {/* Editorial & Legal Pages */}
        <div className="md:col-span-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">
            {lang === 'bn' ? 'নীতিমালা ও তথ্য' : 'Policies & Governance'}
          </h3>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {LEGAL_LINKS.map((item) => {
              const page = settings.legalPages?.[item.key];
              const label = page
                ? lang === 'bn'
                  ? page.titleBn
                  : page.titleEn
                : item.slug;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(`/page/${item.slug}`)}
                  className="text-left text-slate-300 hover:text-white transition-colors truncate"
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
        <div>
          © {new Date().getFullYear()} {brandName}.{' '}
          {lang === 'bn' ? 'সর্বস্বত্ব সংরক্ষিত।' : 'All rights reserved.'}
        </div>
        <div className="flex items-center gap-4">
          <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="hover:text-white">
            XML Sitemap
          </a>
          <a href="/news-sitemap.xml" target="_blank" rel="noopener noreferrer" className="hover:text-white">
            News Sitemap
          </a>
          <button
            type="button"
            onClick={() => onNavigate('/admin')}
            className="hover:text-white"
          >
            {lang === 'bn' ? 'সংবাদ কক্ষ সিএমএস' : 'Editorial CMS'}
          </button>
        </div>
      </div>
    </footer>
  );
}
