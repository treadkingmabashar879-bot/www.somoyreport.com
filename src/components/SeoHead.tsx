import { useEffect } from 'react';
import { usePortal } from '../context/PortalContext';
import { resolvePublicImageUrl, resolvePublicOrigin } from '../lib/publicUrl';

interface SeoHeadProps {
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  canonicalPath?: string;
  type?: 'website' | 'article';
  noIndex?: boolean;
  publishedTime?: string;
  modifiedTime?: string;
  authorName?: string;
  categoryName?: string;
  jsonLd?: Record<string, unknown>[];
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (!content) return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function SeoHead({
  title,
  description,
  keywords,
  image,
  canonicalPath,
  type = 'website',
  noIndex = false,
  publishedTime,
  modifiedTime,
  authorName,
  categoryName,
  jsonLd = [],
}: SeoHeadProps) {
  const { settings, lang } = usePortal();
  const brand = lang === 'bn' ? settings.brandNameBn : settings.brandNameEn;
  const finalTitle = title ? `${title} | ${brand}` : settings.seoTitleDefault || brand;
  const finalDesc = description || settings.seoDescriptionDefault || '';
  const origin = resolvePublicOrigin();
  const canonicalUrl = canonicalPath
    ? `${origin}${canonicalPath}`
    : typeof window !== 'undefined'
    ? `${origin}${window.location.pathname}`
    : origin;
  const resolvedImageUrl = resolvePublicImageUrl(image || settings.logoUrl, true);

  useEffect(() => {
    document.title = finalTitle;
    upsertMeta('name', 'description', finalDesc);
    if (keywords) upsertMeta('name', 'keywords', keywords);
    upsertMeta('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow');

    upsertMeta('property', 'og:title', finalTitle);
    upsertMeta('property', 'og:description', finalDesc);
    upsertMeta('property', 'og:type', type);
    upsertMeta('property', 'og:site_name', brand);
    if (canonicalUrl) upsertMeta('property', 'og:url', canonicalUrl);
    if (resolvedImageUrl) {
      upsertMeta('property', 'og:image', resolvedImageUrl);
      upsertMeta('property', 'og:image:secure_url', resolvedImageUrl);
      upsertMeta('name', 'twitter:image', resolvedImageUrl);
    }

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', finalTitle);
    upsertMeta('name', 'twitter:description', finalDesc);

    if (publishedTime) upsertMeta('property', 'article:published_time', publishedTime);
    if (modifiedTime) upsertMeta('property', 'article:modified_time', modifiedTime);
    if (authorName) upsertMeta('property', 'article:author', authorName);
    if (categoryName) upsertMeta('property', 'article:section', categoryName);

    // Canonical link
    let canonicalEl = document.head.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    if (canonicalUrl) canonicalEl.setAttribute('href', canonicalUrl);

    // Structured data JSON-LD
    document.head.querySelectorAll('script[data-cdp-jsonld="true"]').forEach((n) => n.remove());
    const orgSchema = {
      '@context': 'https://schema.org',
      '@type': 'NewsMediaOrganization',
      name: brand,
      url: origin,
      email: settings.contactEmail || undefined,
    };
    const schemas = [orgSchema, ...jsonLd];
    schemas.forEach((schemaObj) => {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-cdp-jsonld', 'true');
      script.textContent = JSON.stringify(schemaObj);
      document.head.appendChild(script);
    });
  }, [
    finalTitle,
    finalDesc,
    keywords,
    noIndex,
    type,
    brand,
    canonicalUrl,
    resolvedImageUrl,
    origin,
    publishedTime,
    modifiedTime,
    authorName,
    categoryName,
    jsonLd,
    settings.contactEmail,
  ]);

  // GA4 Dynamic injection only when valid Measurement ID is configured
  useEffect(() => {
    const gaId = settings.ga4MeasurementId?.trim();
    if (!gaId || !/^G-[A-Z0-9]+$/i.test(gaId)) return;
    if (document.getElementById('cdp-ga4-script')) return;
    const script = document.createElement('script');
    script.id = 'cdp-ga4-script';
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    document.head.appendChild(script);
  }, [settings.ga4MeasurementId]);

  return null;
}
