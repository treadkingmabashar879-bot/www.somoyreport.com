import { Facebook, Linkedin, Youtube } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { isSafeUrl } from '../lib/sanitize';

interface SocialFoldersCornerProps {
  variant?: 'light' | 'dark';
  className?: string;
}

export function SocialFoldersCorner({
  variant = 'light',
  className = '',
}: SocialFoldersCornerProps) {
  const { settings } = usePortal();

  const items = [
    {
      key: 'youtube',
      label: 'YouTube',
      title: 'YouTube Channel',
      url: settings.socialLinks?.youtube,
      Icon: Youtube,
      tabClass: 'bg-red-600 border-red-700',
      iconClass: variant === 'dark' ? 'text-red-400' : 'text-red-600',
    },
    {
      key: 'facebook',
      label: 'Facebook',
      title: 'Facebook Page',
      url: settings.socialLinks?.facebook,
      Icon: Facebook,
      tabClass: 'bg-blue-600 border-blue-700',
      iconClass: variant === 'dark' ? 'text-blue-400' : 'text-blue-600',
    },
    {
      key: 'linkedin',
      label: 'LinkedIn',
      title: 'LinkedIn Account',
      url: settings.socialLinks?.linkedin,
      Icon: Linkedin,
      tabClass: 'bg-sky-700 border-sky-800',
      iconClass: variant === 'dark' ? 'text-sky-400' : 'text-sky-700',
    },
  ].filter((item) => isSafeUrl(item.url));

  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Social Channels"
      className={`flex items-center gap-1.5 sm:gap-2 flex-wrap ${className}`}
    >
      {items.map((item) => (
        <a
          key={item.key}
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          title={item.title}
          aria-label={item.title}
          className="group inline-flex flex-col items-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1B36] rounded-sm shrink-0"
        >
          <span
            className={`ml-0.5 h-1.5 w-4 sm:w-5 rounded-t-[2px] border border-b-0 ${item.tabClass} transition-transform duration-150 group-hover:-translate-y-0.5`}
          />
          <span
            className={`flex items-center gap-1 px-2 py-1 border rounded-b-sm rounded-tr-sm text-[11px] font-semibold transition-colors whitespace-nowrap ${
              variant === 'dark'
                ? 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 hover:border-slate-500 text-slate-100'
                : 'bg-[#F8FAFC] hover:bg-white border-slate-300 hover:border-slate-400 text-[#0B1B36]'
            }`}
          >
            <item.Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconClass}`} />
            <span>{item.label}</span>
          </span>
        </a>
      ))}
    </nav>
  );
}
