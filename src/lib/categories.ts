import type { Article, Category } from '../types/news';

export interface StandardCategoryDef {
  id: string;
  slug: string;
  nameBn: string;
  nameEn: string;
  order: number;
  inMainNav: boolean;
  isVisible: boolean;
  descriptionBn: string;
  descriptionEn: string;
}

export const HEADER_NAV_ORDER = [
  'latest',
  'bangladesh',
  'politics',
  'international',
  'business',
  'opinion',
  'sports',
  'entertainment',
  'jobs',
  'lifestyle',
] as const;

export const ALL_STANDARD_CATEGORIES: StandardCategoryDef[] = [
  {
    id: 'cat-bangladesh',
    slug: 'bangladesh',
    nameBn: 'বাংলাদেশ',
    nameEn: 'Bangladesh',
    order: 1,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'জাতীয় ও আঞ্চলিক সংবাদ',
    descriptionEn: 'National and regional reporting across Bangladesh.',
  },
  {
    id: 'cat-politics',
    slug: 'politics',
    nameBn: 'রাজনীতি',
    nameEn: 'Politics',
    order: 2,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'সংসদ, নীতি ও নির্বাচন',
    descriptionEn: 'Parliamentary policy, governance, and civic affairs.',
  },
  {
    id: 'cat-international',
    slug: 'international',
    nameBn: 'বিশ্ব',
    nameEn: 'World',
    order: 3,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'বিশ্ব রাজনীতি ও কূটনীতি',
    descriptionEn: 'Global diplomacy, geopolitics, and world bureaus.',
  },
  {
    id: 'cat-business',
    slug: 'business',
    nameBn: 'বাণিজ্য',
    nameEn: 'Business',
    order: 4,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'ব্যবসা, অর্থনীতি ও বাজার',
    descriptionEn: 'Trade, industry, markets, and fiscal policy.',
  },
  {
    id: 'cat-opinion',
    slug: 'opinion',
    nameBn: 'মতামত',
    nameEn: 'Opinion',
    order: 5,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'সম্পাদকীয় ও বিশ্লেষণ',
    descriptionEn: 'Editorials, columns, and policy commentary.',
  },
  {
    id: 'cat-sports',
    slug: 'sports',
    nameBn: 'খেলা',
    nameEn: 'Sports',
    order: 6,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'ক্রিকেট, ফুটবল ও আন্তর্জাতিক ক্রীড়া',
    descriptionEn: 'Cricket, football, and international tournaments.',
  },
  {
    id: 'cat-entertainment',
    slug: 'entertainment',
    nameBn: 'বিনোদন',
    nameEn: 'Entertainment',
    order: 7,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'চলচ্চিত্র, সংগীত ও সংস্কৃতি',
    descriptionEn: 'Cinema, literature, and cultural festivals.',
  },
  {
    id: 'cat-jobs',
    slug: 'jobs',
    nameBn: 'চাকরি',
    nameEn: 'Jobs',
    order: 8,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'চাকরি, নিয়োগ বিজ্ঞপ্তি ও ক্যারিয়ার সংবাদ',
    descriptionEn: 'Recruitment notices, public service exams, and career updates.',
  },
  {
    id: 'cat-lifestyle',
    slug: 'lifestyle',
    nameBn: 'জীবনযাপন',
    nameEn: 'Lifestyle',
    order: 9,
    inMainNav: true,
    isVisible: true,
    descriptionBn: 'স্বাস্থ্যকর জীবন, ভ্রমণ ও খাদ্য',
    descriptionEn: 'Living, wellness, travel, and cuisine.',
  },
  {
    id: 'cat-economy',
    slug: 'economy',
    nameBn: 'অর্থনীতি',
    nameEn: 'Economy',
    order: 10,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'মুদ্রানীতি, ব্যাংকিং ও বাজেট',
    descriptionEn: 'Macroeconomics, banking, and fiscal policy.',
  },
  {
    id: 'cat-technology',
    slug: 'technology',
    nameBn: 'প্রযুক্তি',
    nameEn: 'Technology',
    order: 11,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'কৃত্রিম বুদ্ধিমত্তা ও উদ্ভাবন',
    descriptionEn: 'AI, cybersecurity, and digital infrastructure.',
  },
  {
    id: 'cat-education',
    slug: 'education',
    nameBn: 'শিক্ষা',
    nameEn: 'Education',
    order: 12,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'বিশ্ববিদ্যালয় ও গবেষণা',
    descriptionEn: 'Universities, public exams, and academic research.',
  },
  {
    id: 'cat-health',
    slug: 'health',
    nameBn: 'স্বাস্থ্য',
    nameEn: 'Health',
    order: 13,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'জনস্বাস্থ্য ও চিকিৎসা বিজ্ঞান',
    descriptionEn: 'Public health, hospitals, and medical research.',
  },
  {
    id: 'cat-religion',
    slug: 'religion',
    nameBn: 'ধর্ম',
    nameEn: 'Religion',
    order: 14,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'ধর্মীয় সম্প্রীতি ও সংস্কৃতি',
    descriptionEn: 'Traditions, faith, and community observance.',
  },
  {
    id: 'cat-gallery',
    slug: 'gallery',
    nameBn: 'ছবি',
    nameEn: 'Photos',
    order: 15,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'আলোকচিত্র প্রতিবেদন ও ফটো গ্যালারি',
    descriptionEn: 'Documentary photojournalism and photo stories.',
  },
  {
    id: 'cat-video',
    slug: 'video',
    nameBn: 'ভিডিও',
    nameEn: 'Video',
    order: 16,
    inMainNav: false,
    isVisible: true,
    descriptionBn: 'ভিডিও প্রতিবেদন ও সাক্ষাৎকার',
    descriptionEn: 'Field dispatches and studio video briefings.',
  },
];

export const LATEST_VIRTUAL_CATEGORY: StandardCategoryDef = {
  id: 'cat-latest',
  slug: 'latest',
  nameBn: 'সর্বশেষ',
  nameEn: 'Latest',
  order: 0,
  inMainNav: true,
  isVisible: true,
  descriptionBn: 'সকল বিভাগের সর্বশেষ প্রকাশিত সংবাদ',
  descriptionEn: 'The latest published reports across every newsroom desk.',
};

const LABEL_OVERRIDES_BN: Record<string, { nameBn: string; nameEn: string }> = {
  international: { nameBn: 'বিশ্ব', nameEn: 'World' },
  business: { nameBn: 'বাণিজ্য', nameEn: 'Business' },
  sports: { nameBn: 'খেলা', nameEn: 'Sports' },
  gallery: { nameBn: 'ছবি', nameEn: 'Photos' },
  video: { nameBn: 'ভিডিও', nameEn: 'Video' },
  jobs: { nameBn: 'চাকরি', nameEn: 'Jobs' },
};

export function mergeWithStandardCategories(firestoreCats: Category[]): Category[] {
  const bySlug = new Map<string, Category>();
  for (const cat of firestoreCats) {
    const slug = (cat.slug || '').toLowerCase().trim();
    if (!slug) continue;
    const override = LABEL_OVERRIDES_BN[slug];
    bySlug.set(slug, {
      ...cat,
      slug,
      nameBn: override ? override.nameBn : cat.nameBn,
      nameEn: override && (cat.nameEn === 'International' || cat.nameEn === 'Gallery') ? override.nameEn : cat.nameEn,
    });
  }

  for (const def of ALL_STANDARD_CATEGORIES) {
    if (!bySlug.has(def.slug)) {
      bySlug.set(def.slug, {
        id: def.id,
        slug: def.slug,
        nameBn: def.nameBn,
        nameEn: def.nameEn,
        descriptionBn: def.descriptionBn,
        descriptionEn: def.descriptionEn,
        imageUrl: '',
        seoTitle: `${def.nameEn} News`,
        seoDescription: def.descriptionEn,
        isVisible: def.isVisible,
        inMainNav: def.inMainNav,
        order: def.order,
      });
    }
  }

  return Array.from(bySlug.values()).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

export function getQuerySlugsForSection(slug: string): string[] {
  const clean = slug.toLowerCase().trim();
  if (clean === 'business') return ['business', 'economy'];
  if (clean === 'international' || clean === 'world') return ['international', 'world'];
  if (clean === 'gallery' || clean === 'photos') return ['gallery', 'photos'];
  return [clean];
}

export function articleMatchesSectionSlug(article: Article, slug: string): boolean {
  const clean = slug.toLowerCase().trim();
  const cat = (article.categorySlug || '').toLowerCase().trim();
  const sub = (article.subcategorySlug || '').toLowerCase().trim();
  const tags = (article.tags || []).map((t) => String(t).toLowerCase().trim());

  if (clean === 'latest') {
    return true;
  }

  if (clean === 'business') {
    return cat === 'business' || cat === 'economy' || sub === 'business' || sub === 'economy';
  }

  if (clean === 'international' || clean === 'world') {
    return cat === 'international' || cat === 'world' || sub === 'international' || sub === 'world';
  }

  if (clean === 'opinion') {
    return cat === 'opinion' || sub === 'opinion' || article.formatType === 'opinion';
  }

  if (clean === 'video') {
    return (
      cat === 'video' ||
      sub === 'video' ||
      article.formatType === 'video' ||
      Boolean(article.videoUrl && article.videoUrl.trim())
    );
  }

  if (clean === 'gallery' || clean === 'photos') {
    return (
      cat === 'gallery' ||
      cat === 'photos' ||
      sub === 'gallery' ||
      article.formatType === 'gallery' ||
      Boolean(article.galleryImages && article.galleryImages.length > 0) ||
      Boolean(article.featuredImage && article.featuredImage.trim())
    );
  }

  if (clean === 'jobs') {
    return (
      cat === 'jobs' ||
      sub === 'jobs' ||
      tags.some((tg) => ['jobs', 'job', 'career', 'recruitment', 'bcs'].includes(tg))
    );
  }

  return cat === clean || sub === clean;
}

export function getArticleTimestampMs(article: Article): number {
  const val = article.publishedAt || article.updatedAt || article.createdAt;
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}
