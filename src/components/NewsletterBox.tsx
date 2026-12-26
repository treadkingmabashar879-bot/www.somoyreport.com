import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { MailCheck } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { UI_COPY } from '../lib/i18n';

function generateToken(): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function NewsletterBox() {
  const { lang } = usePortal();
  const t = UI_COPY[lang];
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleaned)) {
      setStatusMessage({
        type: 'err',
        text: lang === 'bn' ? 'সঠিক ইমেইল ঠিকানা দিন।' : 'Please enter a valid email address.',
      });
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);
    const token = generateToken();
    try {
      await setDoc(doc(db, 'subscribers', token), {
        email: cleaned,
        language: lang,
        status: 'active',
        unsubscribeToken: token,
        createdAt: serverTimestamp(),
      });
      setEmail('');
      setStatusMessage({
        type: 'ok',
        text: `${t.subscribedSuccess} (${lang === 'bn' ? 'আনসাবস্ক্রাইব লিংক:' : 'Unsubscribe token:'} ${token.slice(0, 8)}…)`,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, `subscribers/${token}`);
      } catch (err) {
        setStatusMessage({
          type: 'err',
          text: err instanceof Error ? err.message : 'Subscription failed.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-slate-50 border border-slate-200 rounded-md p-6 sm:p-8">
      <div className="max-w-3xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#B91C1C] text-xs font-bold uppercase tracking-wider">
            <MailCheck className="w-4 h-4" />
            <span>{lang === 'bn' ? 'সংবাদ বুলেটিন' : 'Editorial Briefing'}</span>
          </div>
          <h2 className="font-editorial text-2xl font-bold text-[#0B1B36]">{t.newsletterTitle}</h2>
          <p className="text-sm text-slate-600">{t.newsletterDesc}</p>
        </div>

        <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto shrink-0">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t.emailPlaceholder}
            className="px-4 py-2.5 text-sm bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0B1B36] min-w-[240px]"
          />
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 text-sm font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {submitting ? (lang === 'bn' ? 'অপেক্ষা করুন...' : 'Saving...') : t.subscribe}
          </button>
        </form>
      </div>

      {statusMessage && (
        <div
          className={`max-w-3xl mx-auto mt-3 text-xs font-medium ${
            statusMessage.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
          }`}
        >
          {statusMessage.text}
        </div>
      )}
    </section>
  );
}
