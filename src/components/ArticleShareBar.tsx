import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Mail, Share2 } from 'lucide-react';
import { usePortal } from '../context/PortalContext';

export interface ArticleShareBarProps {
  slug: string;
  headline: string;
  summary?: string;
  variant?: 'card' | 'minimal' | 'full' | 'inline';
  dark?: boolean;
  className?: string;
}

const CANONICAL_FALLBACK_ORIGIN = 'https://www.somoyreport.com';

export function buildArticleShareUrl(slug: string): string {
  const cleanSlug = slug.replace(/^\/+/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/article/${cleanSlug}`;
  }
  return `${CANONICAL_FALLBACK_ORIGIN}/article/${cleanSlug}`;
}

function FacebookGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M13.5 22v-8.2h2.75l.41-3.2H13.5V8.56c0-.93.26-1.56 1.59-1.56h1.7V4.14c-.3-.04-1.31-.13-2.49-.13-2.46 0-4.15 1.5-4.15 4.26v2.33H7.37v3.2h2.78V22h3.35z" />
    </svg>
  );
}

function WhatsAppGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12.04 2C6.51 2 2.02 6.49 2.02 12.02c0 1.77.46 3.5 1.34 5.02L2 22l5.1-1.33a9.97 9.97 0 0 0 4.94 1.3h.01c5.52 0 10.01-4.49 10.01-10.02C22.06 6.49 17.57 2 12.04 2zm5.82 14.18c-.25.7-1.43 1.34-1.99 1.42-.52.08-1.18.11-1.9-.12-.44-.14-1-.33-1.72-.64-3.02-1.3-4.99-4.35-5.14-4.55-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52.28-.3.61-.38.81-.38.2 0 .4 0 .58.01.19.01.44-.07.69.53.25.6.86 2.1.94 2.25.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.3.31-.13.61.18.3.78 1.29 1.67 2.09 1.15 1.02 2.12 1.34 2.42 1.49.3.15.48.13.66-.08.18-.2.76-.89.96-1.19.2-.3.4-.25.68-.15.28.1 1.76.83 2.06.98.3.15.5.23.58.35.08.13.08.73-.17 1.43z" />
    </svg>
  );
}

function XGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function LinkedInGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}

function TelegramGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
  );
}

async function copyUrlToClipboard(url: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export function ArticleShareBar({
  slug,
  headline,
  summary,
  variant = 'card',
  dark = false,
  className = '',
}: ArticleShareBarProps) {
  const { lang } = usePortal();
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const rawUrl = buildArticleShareUrl(slug);
  const encodedUrl = encodeURIComponent(rawUrl);
  const encodedHeadline = encodeURIComponent(headline);
  const whatsappText = encodeURIComponent(`${headline}\n${rawUrl}`);
  const emailBody = encodeURIComponent(`${headline}${summary ? `\n\n${summary}` : ''}\n\n${rawUrl}`);
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await copyUrlToClipboard(rawUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleNativeShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!canNativeShare) {
      setMenuOpen((prev) => !prev);
      return;
    }
    try {
      await navigator.share({
        title: headline,
        text: summary || headline,
        url: rawUrl,
      });
    } catch {
      // user cancelled or unsupported context; leave quiet
    }
  };

  const networks = [
    {
      id: 'facebook',
      name: 'Facebook',
      labelBn: 'ফেসবুক',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      icon: <FacebookGlyph className="w-3.5 h-3.5" />,
      hoverClass: dark
        ? 'hover:text-sky-300 hover:bg-white/10'
        : 'hover:text-[#1877F2] hover:bg-blue-50',
      badgeHover: 'hover:border-[#1877F2] hover:text-[#1877F2] hover:bg-blue-50/70',
    },
    {
      id: 'whatsapp',
      name: 'WhatsApp',
      labelBn: 'হোয়াটসঅ্যাপ',
      href: `https://api.whatsapp.com/send?text=${whatsappText}`,
      icon: <WhatsAppGlyph className="w-3.5 h-3.5" />,
      hoverClass: dark
        ? 'hover:text-emerald-300 hover:bg-white/10'
        : 'hover:text-[#16A34A] hover:bg-emerald-50',
      badgeHover: 'hover:border-[#16A34A] hover:text-[#15803D] hover:bg-emerald-50/70',
    },
    {
      id: 'x',
      name: 'X',
      labelBn: 'X',
      href: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedHeadline}`,
      icon: <XGlyph className="w-3.5 h-3.5" />,
      hoverClass: dark
        ? 'hover:text-white hover:bg-white/10'
        : 'hover:text-[#0B1B36] hover:bg-slate-100',
      badgeHover: 'hover:border-[#0B1B36] hover:text-[#0B1B36] hover:bg-slate-100',
    },
    {
      id: 'linkedin',
      name: 'LinkedIn',
      labelBn: 'লিংকডইন',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      icon: <LinkedInGlyph className="w-3.5 h-3.5" />,
      hoverClass: dark
        ? 'hover:text-sky-300 hover:bg-white/10'
        : 'hover:text-[#0A66C2] hover:bg-sky-50',
      badgeHover: 'hover:border-[#0A66C2] hover:text-[#0A66C2] hover:bg-sky-50/70',
    },
    {
      id: 'telegram',
      name: 'Telegram',
      labelBn: 'টেলিগ্রাম',
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedHeadline}`,
      icon: <TelegramGlyph className="w-3.5 h-3.5" />,
      hoverClass: dark
        ? 'hover:text-cyan-300 hover:bg-white/10'
        : 'hover:text-[#0284C7] hover:bg-cyan-50',
      badgeHover: 'hover:border-[#0284C7] hover:text-[#0284C7] hover:bg-cyan-50/70',
    },
  ];

  // Compact single trigger with dropdown popover (for tight rows & slider controls)
  if (variant === 'minimal') {
    return (
      <div
        ref={menuRef}
        onClick={stop}
        className={`relative inline-flex items-center no-print ${className}`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setMenuOpen((prev) => !prev);
          }}
          aria-expanded={menuOpen}
          aria-label={lang === 'bn' ? `শেয়ার করুন: ${headline}` : `Share: ${headline}`}
          title={lang === 'bn' ? 'সোশ্যাল মিডিয়ায় শেয়ার করুন' : 'Share on social media'}
          className={`inline-flex items-center justify-center gap-1 rounded-sm transition-colors whitespace-nowrap shrink-0 ${
            dark
              ? 'w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/85 text-white'
              : 'p-1.5 text-slate-400 hover:text-[#B91C1C] hover:bg-slate-100'
          }`}
        >
          <Share2 className="w-3.5 h-3.5" />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full mt-1.5 z-40 w-44 bg-white text-[#0B1B36] border border-slate-200 rounded-sm shadow-lg py-1 text-xs"
          >
            <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">
              {lang === 'bn' ? 'শেয়ার করুন' : 'Share story'}
            </div>
            {networks.map((net) => (
              <a
                key={net.id}
                href={net.href}
                target="_blank"
                rel="noopener noreferrer"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 text-slate-700 hover:bg-slate-50 hover:text-[#B91C1C] transition-colors"
              >
                <span className="shrink-0">{net.icon}</span>
                <span>{lang === 'bn' ? net.labelBn : net.name}</span>
              </a>
            ))}
            <button
              type="button"
              role="menuitem"
              onClick={handleCopy}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 hover:text-[#B91C1C] transition-colors border-t border-slate-100"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {copied
                  ? lang === 'bn'
                    ? 'লিংক কপি হয়েছে'
                    : 'Link copied'
                  : lang === 'bn'
                  ? 'লিংক কপি করুন'
                  : 'Copy link'}
              </span>
            </button>
            {canNativeShare && (
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  setMenuOpen(false);
                  void handleNativeShare(e);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 hover:text-[#B91C1C] transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'bn' ? 'অন্যান্য অ্যাপ...' : 'More apps...'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Inline compact button cluster (ArticlePage header strip beside Print)
  if (variant === 'inline') {
    return (
      <div
        onClick={stop}
        className={`flex flex-wrap items-center gap-1.5 no-print ${className}`}
        aria-label={lang === 'bn' ? 'শেয়ার অপশন' : 'Share options'}
      >
        {networks.map((net) => (
          <a
            key={net.id}
            href={net.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${lang === 'bn' ? 'শেয়ার:' : 'Share on'} ${net.name}`}
            title={lang === 'bn' ? `${net.labelBn}-এ শেয়ার করুন` : `Share on ${net.name}`}
            className={`px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-sm text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${net.badgeHover}`}
          >
            {net.icon}
            <span className="hidden sm:inline">{net.name}</span>
          </a>
        ))}
        <button
          type="button"
          onClick={handleCopy}
          aria-label={lang === 'bn' ? 'সংবাদের লিংক কপি করুন' : 'Copy article link'}
          className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-sm hover:bg-slate-50 text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          <span>
            {copied
              ? lang === 'bn'
                ? 'কপি হয়েছে'
                : 'Copied'
              : lang === 'bn'
              ? 'লিংক কপি'
              : 'Copy Link'}
          </span>
        </button>
        {canNativeShare && (
          <button
            type="button"
            onClick={handleNativeShare}
            aria-label={lang === 'bn' ? 'অন্যান্য মাধ্যমে শেয়ার করুন' : 'Share via device'}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-sm hover:border-[#B91C1C] hover:text-[#B91C1C] text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'শেয়ার' : 'Share'}</span>
          </button>
        )}
      </div>
    );
  }

  // Full bottom-of-article broadsheet share bar
  if (variant === 'full') {
    return (
      <div
        onClick={stop}
        className={`no-print py-4 px-4 sm:px-5 bg-[#F8FAFC] border border-slate-200 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[#0B1B36]">
          <Share2 className="w-4 h-4 text-[#B91C1C] shrink-0" />
          <span>{lang === 'bn' ? 'এই সংবাদটি শেয়ার করুন' : 'Share this story'}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {networks.map((net) => (
            <a
              key={net.id}
              href={net.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${lang === 'bn' ? 'শেয়ার:' : 'Share on'} ${net.name}`}
              className={`px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-sm text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${net.badgeHover}`}
            >
              {net.icon}
              <span>{lang === 'bn' ? net.labelBn : net.name}</span>
            </a>
          ))}
          <a
            href={`mailto:?subject=${encodedHeadline}&body=${emailBody}`}
            aria-label={lang === 'bn' ? 'ইমেইলে শেয়ার করুন' : 'Share via Email'}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-sm text-slate-700 hover:border-slate-400 hover:text-[#0B1B36] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ইমেইল' : 'Email'}</span>
          </a>
          <button
            type="button"
            onClick={handleCopy}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-sm text-slate-700 hover:border-[#0B1B36] hover:text-[#0B1B36] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>
              {copied
                ? lang === 'bn'
                  ? 'লিংক কপি হয়েছে'
                  : 'Link copied'
                : lang === 'bn'
                ? 'লিংক কপি'
                : 'Copy Link'}
            </span>
          </button>
          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="px-3 py-1.5 text-xs font-semibold bg-[#0B1B36] text-white rounded-sm hover:bg-[#B91C1C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'অন্যান্য' : 'More'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Default 'card' footer row: clean single-line social share strip under every news card
  return (
    <div
      onClick={stop}
      className={`no-print pt-2.5 mt-3 border-t flex items-center justify-between gap-2 ${
        dark ? 'border-slate-700/70 text-slate-300' : 'border-slate-100 text-slate-500'
      } ${className}`}
    >
      <button
        type="button"
        onClick={canNativeShare ? handleNativeShare : handleCopy}
        aria-label={lang === 'bn' ? `শেয়ার করুন: ${headline}` : `Share: ${headline}`}
        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
          dark ? 'text-slate-300 hover:text-amber-300' : 'text-slate-500 hover:text-[#B91C1C]'
        }`}
      >
        <Share2 className="w-3.5 h-3.5 shrink-0" />
        <span>
          {copied
            ? lang === 'bn'
              ? 'কপি হয়েছে'
              : 'Copied'
            : lang === 'bn'
            ? 'শেয়ার'
            : 'Share'}
        </span>
      </button>

      <div className="flex items-center gap-0.5 shrink-0">
        {networks.map((net) => (
          <a
            key={net.id}
            href={net.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stop}
            aria-label={`${lang === 'bn' ? 'শেয়ার:' : 'Share on'} ${net.name}`}
            title={lang === 'bn' ? `${net.labelBn}-এ শেয়ার করুন` : `Share on ${net.name}`}
            className={`w-7 h-7 rounded-sm inline-flex items-center justify-center transition-colors ${net.hoverClass}`}
          >
            {net.icon}
          </a>
        ))}
        <button
          type="button"
          onClick={handleCopy}
          aria-label={lang === 'bn' ? 'সংবাদের লিংক কপি করুন' : 'Copy article link'}
          title={lang === 'bn' ? 'লিংক কপি করুন' : 'Copy link'}
          className={`w-7 h-7 rounded-sm inline-flex items-center justify-center transition-colors ${
            dark
              ? 'hover:text-amber-300 hover:bg-white/10'
              : 'hover:text-[#B91C1C] hover:bg-slate-100'
          }`}
        >
          {copied ? (
            <Check className={`w-3.5 h-3.5 ${dark ? 'text-emerald-400' : 'text-emerald-600'}`} />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
