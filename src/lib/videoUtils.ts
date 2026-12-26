import { isSafeUrl } from './sanitize';

export type ClassifiedVideoSource =
  | { kind: 'native'; src: string }
  | { kind: 'embed'; src: string }
  | { kind: 'none' };

const NATIVE_VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|ogg|3gp)(?:$|[?#])/i;

export function extractYouTubeId(rawUrl?: string | null): string | null {
  if (!rawUrl || !isSafeUrl(rawUrl)) return null;
  try {
    const parsed = new URL(
      rawUrl.trim(),
      typeof window !== 'undefined' ? window.location.origin : 'https://localhost'
    );
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('youtube.com') && host !== 'youtu.be' && !host.endsWith('.youtu.be')) {
      return null;
    }

    let videoId = '';
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.replace('/embed/', '').split('/')[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.replace('/shorts/', '').split('/')[0] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }

    return videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

export function getVideoPosterThumbnail(rawUrl?: string | null): string | null {
  const ytId = extractYouTubeId(rawUrl);
  if (ytId) {
    return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
  }
  return null;
}

export function withVideoPreviewFrame(src: string): string {
  if (!src || src.startsWith('data:') || src.startsWith('blob:') || src.includes('#')) return src;
  return `${src}#t=0.1`;
}

export function classifyVideoSource(rawUrl?: string | null): ClassifiedVideoSource {
  if (!rawUrl || !isSafeUrl(rawUrl)) return { kind: 'none' };
  const trimmed = rawUrl.trim();

  // Direct uploaded files or direct MP4/WebM/MOV/M4V/OGG links
  if (NATIVE_VIDEO_EXT_RE.test(trimmed)) {
    return { kind: 'native', src: trimmed };
  }

  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return {
      kind: 'embed',
      src: `https://www.youtube.com/embed/${ytId}?rel=0`,
    };
  }

  // Convert common Vimeo share URLs into safe embed URLs
  try {
    const parsed = new URL(
      trimmed,
      typeof window !== 'undefined' ? window.location.origin : 'https://localhost'
    );
    const host = parsed.hostname.toLowerCase();

    if (host.includes('vimeo.com') && !host.includes('player.vimeo.com')) {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
      if (/^\d+$/.test(id)) {
        return {
          kind: 'embed',
          src: `https://player.vimeo.com/video/${id}`,
        };
      }
    }
  } catch {
    // fall through
  }

  return { kind: 'embed', src: trimmed };
}
