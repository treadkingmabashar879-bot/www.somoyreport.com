import { getVideoPosterThumbnail } from './videoUtils';
import type { Article } from '../types/news';

export const CANONICAL_PUBLIC_ORIGIN = 'https://www.somoyreport.com';
export const DEFAULT_SOCIAL_SHARE_IMAGE_PATH =
  '/assets/aistudio/6a3f0c59-c29a-4275-bc3a-3e3343a50608_8fc8e80b.png';

export function isInternalPreviewHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true;
  if (
    host.endsWith('.run.app') ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.aistudio.google.com')
  ) {
    return true;
  }
  return false;
}

export function resolvePublicOrigin(): string {
  const envUrl = (import.meta.env?.VITE_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = (window.location.hostname || '').toLowerCase();
    if (host === 'somoyreport.com' || host === 'www.somoyreport.com') {
      return CANONICAL_PUBLIC_ORIGIN;
    }
    if (!isInternalPreviewHost(window.location.hostname)) {
      return window.location.origin.replace(/\/+$/, '');
    }
  }
  return CANONICAL_PUBLIC_ORIGIN;
}

export function buildArticleSharePath(slug: string, articleId?: string): string {
  const cleanId = (articleId || '').trim();
  if (cleanId && /^[a-zA-Z0-9_-]{3,80}$/.test(cleanId)) {
    return `/n/${encodeURIComponent(cleanId)}`;
  }
  const cleanSlug = (slug || '').replace(/^\/+/, '');
  return `/article/${cleanSlug}`;
}

export function buildArticleShareUrl(slug: string, articleId?: string): string {
  const origin = resolvePublicOrigin();
  return `${origin}${buildArticleSharePath(slug, articleId)}`;
}

export function resolvePublicImageUrl(rawImage?: string | null, fallbackToDefault = false): string {
  const origin = resolvePublicOrigin();
  const trimmed = (rawImage || '').trim();

  if (trimmed && !trimmed.startsWith('data:') && !trimmed.startsWith('blob:')) {
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    if (trimmed.startsWith('//')) {
      return `https:${trimmed}`;
    }
    const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `${origin}${normalizedPath}`;
  }

  return fallbackToDefault ? `${origin}${DEFAULT_SOCIAL_SHARE_IMAGE_PATH}` : '';
}

export function pickArticleSocialImage(
  article?: Pick<Article, 'featuredImage' | 'galleryImages' | 'videoUrl'> | null
): string {
  if (!article) {
    return resolvePublicImageUrl(null, true);
  }
  const featured = resolvePublicImageUrl(article.featuredImage, false);
  if (featured) return featured;

  const firstGallery = Array.isArray(article.galleryImages)
    ? article.galleryImages.find((img) => Boolean(resolvePublicImageUrl(img, false)))
    : undefined;
  if (firstGallery) {
    return resolvePublicImageUrl(firstGallery, false);
  }

  const videoPoster = getVideoPosterThumbnail(article.videoUrl);
  if (videoPoster) {
    return resolvePublicImageUrl(videoPoster, false);
  }

  return resolvePublicImageUrl(null, true);
}
