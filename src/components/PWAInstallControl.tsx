import { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

const BANNER_DISMISS_KEY = 'somoy_pwa_banner_dismissed_v1';

interface InstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInAppBrowser: boolean;
  lang: 'bn' | 'en';
}

function InstallGuideModal({
  open,
  onClose,
  isIOS,
  isInAppBrowser,
  lang,
}: InstallGuideModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'bn' ? 'অ্যাপ ইন্সটল নির্দেশিকা' : 'Install App Guide'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-sm bg-white border border-slate-200 p-5 shadow-2xl space-y-4 text-[#0B1B36]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/pwa-192x192.png"
              alt="সময় রিপোর্ট"
              className="w-10 h-10 rounded-sm border border-slate-200 object-contain bg-white"
            />
            <div>
              <h3 className="font-editorial text-base font-bold text-[#0B1B36]">
                {lang === 'bn' ? 'সময় রিপোর্ট অ্যাপ ইন্সটল করুন' : 'Install Somoy Report App'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'bn' ? 'সরাসরি মোবাইলের হোম স্ক্রিনে যুক্ত করুন' : 'Add directly to your home screen'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="font-bold text-[#B91C1C]">১.</span>
              <span>
                {lang === 'bn' ? (
                  <>
                    নিচের Safari বারে থাকা <Share className="inline w-4 h-4 text-[#1D70B8] mx-0.5" />{' '}
                    <strong>Share</strong> বাটনে ট্যাপ করুন।
                  </>
                ) : (
                  <>
                    Tap the <Share className="inline w-4 h-4 text-[#1D70B8] mx-0.5" />{' '}
                    <strong>Share</strong> button in Safari.
                  </>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-bold text-[#B91C1C]">২.</span>
              <span>
                {lang === 'bn' ? (
                  <>
                    নিচে স্ক্রল করে <strong>Add to Home Screen</strong> সিলেক্ট করে <strong>Add</strong> চাপুন।
                  </>
                ) : (
                  <>
                    Scroll down, tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </>
                )}
              </span>
            </li>
          </ol>
        ) : isInAppBrowser ? (
          <ol className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="font-bold text-[#B91C1C]">১.</span>
              <span>
                {lang === 'bn' ? (
                  <>
                    উপরের ডানদিকের <MoreVertical className="inline w-4 h-4 text-slate-700" /> মেনু থেকে{' '}
                    <strong>Open in Browser / Chrome</strong> সিলেক্ট করুন।
                  </>
                ) : (
                  <>
                    Tap the top-right <MoreVertical className="inline w-4 h-4 text-slate-700" /> menu and choose{' '}
                    <strong>Open in Chrome / Browser</strong>.
                  </>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-bold text-[#B91C1C]">২.</span>
              <span>
                {lang === 'bn' ? (
                  <>
                    তারপর <strong>অ্যাপ ইন্সটল</strong> বা ব্রাউজার মেনু থেকে <strong>Install App</strong> চাপলেই মোবাইলে অ্যাপ ডাউনলোড হয়ে যাবে।
                  </>
                ) : (
                  <>
                    Then tap <strong>Install App</strong> to add Somoy Report to your device.
                  </>
                )}
              </span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="font-bold text-[#B91C1C]">১.</span>
              <span>
                {lang === 'bn' ? (
                  <>
                    আপনার ব্রাউজারের ডানদিকের <MoreVertical className="inline w-4 h-4 text-slate-700" />{' '}
                    মেনু বা অ্যাড্রেস বারের <strong>Install</strong> আইকনে ক্লিক করুন।
                  </>
                ) : (
                  <>
                    Open your browser <MoreVertical className="inline w-4 h-4 text-slate-700" /> menu or click the{' '}
                    <strong>Install</strong> icon in the address bar.
                  </>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-bold text-[#B91C1C]">২.</span>
              <span>
                {lang === 'bn' ? (
                  <>
                    <strong>Install app / Add to Home screen</strong> চাপলে সরাসরি অ্যাপ হিসেবে সেটআপ হবে।
                  </>
                ) : (
                  <>
                    Select <strong>Install app / Add to Home screen</strong> to confirm installation.
                  </>
                )}
              </span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 text-xs font-semibold bg-[#0B1B36] hover:bg-slate-800 text-white rounded-sm transition-colors"
        >
          {lang === 'bn' ? 'ঠিক আছে' : 'Got It'}
        </button>
      </div>
    </div>
  );
}

interface PWAInstallButtonProps {
  variant?: 'topbar' | 'drawer';
}

export function PWAInstallButton({ variant = 'topbar' }: PWAInstallButtonProps) {
  const { lang } = usePortal();
  const { isInstallable, isInstalled, isIOS, isInAppBrowser, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      const result = await install();
      if (result === 'accepted' || result === 'dismissed') return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'drawer' ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className="px-3.5 py-2 text-xs sm:text-sm font-semibold bg-[#B91C1C] hover:bg-red-800 text-white rounded-sm inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'bn' ? 'অ্যাপ ইন্সটল করুন' : 'Install App'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#B91C1C] hover:bg-red-800 text-white rounded-sm transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3 h-3 shrink-0" />
          <span>{lang === 'bn' ? 'অ্যাপ ডাউনলোড' : 'Get App'}</span>
        </button>
      )}

      <InstallGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
        lang={lang}
      />
    </>
  );
}

export function PWAInstallPromptBanner() {
  const { lang } = usePortal();
  const { isInstallable, isInstalled, isIOS, isInAppBrowser, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(BANNER_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(BANNER_DISMISS_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleInstall = async () => {
    if (isInstallable) {
      const res = await install();
      if (res === 'accepted') return;
      if (res === 'dismissed') return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      <div
        role="region"
        aria-label={lang === 'bn' ? 'মোবাইল অ্যাপ ডাউনলোড' : 'Install mobile app'}
        className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[390px] z-40 bg-white border-2 border-[#0B1B36] shadow-xl rounded-sm p-3.5 flex items-center gap-3 no-print"
      >
        <img
          src="/pwa-192x192.png"
          alt="সময় রিপোর্ট"
          className="w-11 h-11 rounded-sm border border-slate-200 bg-white object-contain shrink-0"
        />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1B36]">
            <Smartphone className="w-3.5 h-3.5 text-[#B91C1C] shrink-0" />
            <span className="truncate">
              {lang === 'bn' ? 'সময় রিপোর্ট অ্যাপ' : 'Somoy Report App'}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 leading-snug mt-0.5 line-clamp-2">
            {lang === 'bn'
              ? 'দ্রুত ও অফলাইনে খবর পড়তে অ্যাপটি মোবাইলে ইন্সটল করুন'
              : 'Install for faster reading and offline access on your device'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleInstall}
            className="px-3 py-2 text-xs font-bold bg-[#B91C1C] hover:bg-red-800 text-white rounded-sm inline-flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ইন্সটল' : 'Install'}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
            className="p-1.5 text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <InstallGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
        lang={lang}
      />
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { lang } = usePortal();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-3 right-3 z-50 flex items-center gap-2 rounded-sm bg-[#0B1B36] border border-amber-400 px-3 py-1.5 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>
        {lang === 'bn'
          ? 'অফলাইন মোড — সংরক্ষিত খবর দেখানো হচ্ছে'
          : 'Offline Mode — Showing cached content'}
      </span>
    </div>
  );
}
