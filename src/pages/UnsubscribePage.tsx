import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { SeoHead } from '../components/SeoHead';
import { usePortal } from '../context/PortalContext';
import { db } from '../lib/firebase';

export function UnsubscribePage({ initialToken }: { initialToken?: string }) {
  const { lang } = usePortal();
  const [token, setToken] = useState(initialToken || '');
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleUnsubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setLoading(true);
    setStatus(null);
    try {
      await updateDoc(doc(db, 'subscribers', token.trim()), { status: 'unsubscribed' });
      setStatus(
        lang === 'bn'
          ? 'আপনার নিউজলেটার সাবস্ক্রিপশন বাতিল করা হয়েছে।'
          : 'You have been unsubscribed from the daily briefing.'
      );
    } catch {
      setStatus(
        lang === 'bn'
          ? 'টোকেনটি সঠিক নয় অথবা সাবস্ক্রিপশন খুঁজে পাওয়া যায়নি।'
          : 'Invalid token or subscription record not found.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-lg mx-auto px-4 py-16">
      <SeoHead title="Unsubscribe" noIndex />
      <h1 className="font-editorial text-2xl font-bold text-[#0B1B36] mb-3">
        {lang === 'bn' ? 'নিউজলেটার আনসাবস্ক্রাইব' : 'Newsletter Unsubscribe'}
      </h1>
      <form onSubmit={handleUnsubscribe} className="space-y-4">
        <input
          type="text"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={lang === 'bn' ? 'সাবস্ক্রিপশন টোকেন লিখুন' : 'Enter unsubscribe token'}
          className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2 text-sm font-semibold bg-[#0B1B36] text-white rounded"
        >
          {loading ? '...' : lang === 'bn' ? 'নিশ্চিত করুন' : 'Confirm Unsubscribe'}
        </button>
      </form>
      {status && <p className="mt-4 text-sm text-slate-700">{status}</p>}
    </main>
  );
}
