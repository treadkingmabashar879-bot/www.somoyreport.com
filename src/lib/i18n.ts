import type { Article, Category, LanguageCode } from '../types/news';

export function getCategoryName(cat: Category, lang: LanguageCode): string {
  return lang === 'bn' ? cat.nameBn || cat.nameEn : cat.nameEn || cat.nameBn;
}

export function getArticleHeadline(article: Article, lang: LanguageCode): string {
  if (lang === 'bn') return article.headlineBn || article.headlineEn || '';
  return article.headlineEn || article.headlineBn || '';
}

export function getArticleSubheadline(article: Article, lang: LanguageCode): string {
  if (lang === 'bn') return article.subheadlineBn || article.subheadlineEn || '';
  return article.subheadlineEn || article.subheadlineBn || '';
}

export function getArticleSummary(article: Article, lang: LanguageCode): string {
  if (lang === 'bn') return article.summaryBn || article.summaryEn || '';
  return article.summaryEn || article.summaryBn || '';
}

export function getArticleContent(article: Article, lang: LanguageCode): string {
  if (lang === 'bn') return article.contentBn || article.contentEn || '';
  return article.contentEn || article.contentBn || '';
}

export function formatPortalDate(value: unknown, lang: LanguageCode, timezone = 'Asia/Dhaka'): string {
  if (!value) return '';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'string' || typeof value === 'number') {
    date = new Date(value);
  }
  if (!date || Number.isNaN(date.getTime())) return '';

  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function formatRelativeTime(value: unknown, lang: LanguageCode): string {
  if (!value) return '';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  }
  if (!date) return '';
  const diffMins = Math.max(1, Math.floor((Date.now() - date.getTime()) / 60000));
  if (diffMins < 60) {
    return lang === 'bn' ? `${diffMins} মিনিট আগে` : `${diffMins}m ago`;
  }
  const diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24) {
    return lang === 'bn' ? `${diffHrs} ঘণ্টা আগে` : `${diffHrs}h ago`;
  }
  return formatPortalDate(date, lang);
}

export const UI_COPY = {
  bn: {
    home: 'প্রচ্ছদ',
    breaking: 'ব্রেকিং নিউজ',
    topStories: 'শীর্ষ সংবাদ',
    latestNews: 'সর্বশেষ সংবাদ',
    mustRead: 'সর্বাধিক পঠিত',
    trendingTopics: 'আলোচিত বিষয়',
    searchPlaceholder: 'সংবাদ, বিষয় বা প্রতিবেদক খুঁজুন...',
    searchButton: 'খুঁজুন',
    more: 'আরও',
    signIn: 'সাইন ইন',
    signOut: 'সাইন আউট',
    adminPanel: 'অ্যাডমিন প্যানেল',
    readMore: 'বিস্তারিত পড়ুন',
    minRead: 'মিনিট পাঠ',
    share: 'শেয়ার করুন',
    copyLink: 'লিংক কপি',
    linkCopied: 'লিংক কপি হয়েছে',
    printArticle: 'প্রিন্ট করুন',
    relatedNews: 'সংশ্লিষ্ট সংবাদ',
    previousArticle: 'পূর্ববর্তী সংবাদ',
    nextArticle: 'পরবর্তী সংবাদ',
    source: 'সূত্র',
    correctionNotice: 'সংশোধনী তথ্য',
    commentsTitle: 'পাঠকের মতামত',
    postComment: 'মন্তব্য জমা দিন',
    commentPlaceholder: 'আপনার সুচিন্তিত মতামত লিখুন...',
    commentSignInPrompt: 'মন্তব্য করতে গুগল অ্যাকাউন্ট দিয়ে সাইন ইন করুন।',
    commentSubmitted: 'আপনার মন্তব্য পর্যালোচনার জন্য জমা হয়েছে।',
    newsletterTitle: 'দৈনিক সংবাদ সংক্ষেপ',
    newsletterDesc: 'বাংলাদেশ ও বিশ্বের শীর্ষ সংবাদের নির্বাচিত সংকলন সরাসরি আপনার ইনবক্সে পান।',
    emailPlaceholder: 'আপনার ইমেইল লিখুন',
    subscribe: 'সাবস্ক্রাইব',
    subscribedSuccess: 'নিউজলেটার সাবস্ক্রিপশন সম্পন্ন হয়েছে।',
    noArticlesYet: 'এখনও কোনো প্রকাশিত সংবাদ নেই।',
    editorialNoteUntranslated: 'এই প্রতিবেদনটি মূলত ইংরেজি সংস্করণে প্রকাশিত হয়েছে।',
  },
  en: {
    home: 'Home',
    breaking: 'BREAKING',
    topStories: 'Top Stories',
    latestNews: 'Latest News',
    mustRead: 'Most Read',
    trendingTopics: 'Trending Topics',
    searchPlaceholder: 'Search headlines, topics, or journalists...',
    searchButton: 'Search',
    more: 'More',
    signIn: 'Sign In',
    signOut: 'Sign Out',
    adminPanel: 'Admin CMS',
    readMore: 'Read Full Report',
    minRead: 'min read',
    share: 'Share',
    copyLink: 'Copy Link',
    linkCopied: 'Link copied',
    printArticle: 'Print',
    relatedNews: 'Related Coverage',
    previousArticle: 'Previous',
    nextArticle: 'Next',
    source: 'Source',
    correctionNotice: 'Correction & Update',
    commentsTitle: 'Reader Discussion',
    postComment: 'Submit Comment',
    commentPlaceholder: 'Write a thoughtful comment...',
    commentSignInPrompt: 'Sign in with Google to join the reader discussion.',
    commentSubmitted: 'Comment submitted for editorial moderation.',
    newsletterTitle: 'Daily News Briefing',
    newsletterDesc: 'Receive curated reporting from Dhaka and global bureaus directly in your inbox.',
    emailPlaceholder: 'Enter your email address',
    subscribe: 'Subscribe',
    subscribedSuccess: 'Subscribed to the daily briefing.',
    noArticlesYet: 'No published reports are available yet.',
    editorialNoteUntranslated: 'This report was originally published in the Bengali edition.',
  },
} as const;
