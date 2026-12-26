import { useMemo } from 'react';
import { SeoHead } from '../components/SeoHead';
import { usePortal } from '../context/PortalContext';
import { sanitizeHtml } from '../lib/sanitize';
import type { LegalPageKey } from '../types/news';

const SLUG_TO_KEY: Record<string, LegalPageKey> = {
  about: 'about',
  contact: 'contact',
  'privacy-policy': 'privacy',
  'terms-and-conditions': 'terms',
  disclaimer: 'disclaimer',
  'editorial-policy': 'editorialPolicy',
  'corrections-policy': 'correctionsPolicy',
  'advertisement-policy': 'advertisementPolicy',
  'copyright-policy': 'copyrightPolicy',
};

export function LegalPage({ slug }: { slug: string }) {
  const { settings, lang } = usePortal();
  const key = SLUG_TO_KEY[slug] || 'about';
  const page = settings.legalPages?.[key];

  const title = page ? (lang === 'bn' ? page.titleBn : page.titleEn) : slug;
  const rawBody = page ? (lang === 'bn' ? page.bodyBn : page.bodyEn) : '';
  const cleanBody = useMemo(() => sanitizeHtml(rawBody), [rawBody]);

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
      <SeoHead title={title} canonicalPath={`/page/${slug}`} />
      <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-[#0B1B36] border-b-2 border-[#0B1B36] pb-4 mb-8">
        {title}
      </h1>
      <div className="article-prose" dangerouslySetInnerHTML={{ __html: cleanBody }} />
      {key === 'contact' && (
        <div className="mt-8 p-6 bg-slate-50 border border-slate-200 rounded space-y-2 text-sm text-slate-700">
          {settings.contactEmail && (
            <div>
              <strong>{lang === 'bn' ? 'ইমেইল:' : 'Email:'}</strong> {settings.contactEmail}
            </div>
          )}
          {settings.contactPhone && (
            <div>
              <strong>{lang === 'bn' ? 'ফোন:' : 'Phone:'}</strong> {settings.contactPhone}
            </div>
          )}
          {settings.officeAddress && (
            <div>
              <strong>{lang === 'bn' ? 'কার্যালয়:' : 'Office:'}</strong> {settings.officeAddress}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
