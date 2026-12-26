import type { Timestamp } from 'firebase/firestore';

export type LanguageCode = 'bn' | 'en';
export type ArticleLanguage = 'bn' | 'en' | 'both';

export type UserRole =
  | 'super_admin'
  | 'editor'
  | 'news_manager'
  | 'author'
  | 'reporter'
  | 'reader';

export type ArticleStatus =
  | 'draft'
  | 'pending_review'
  | 'scheduled'
  | 'published'
  | 'archived';

export type WorkflowStage =
  | 'reporter'
  | 'desk_editor'
  | 'chief_editor'
  | 'published';

export type HomepagePlacement = 'hero' | 'lead_side' | 'section' | 'standard';
export type ArticleFormatType = 'article' | 'video' | 'gallery' | 'opinion';

export type AdPosition =
  | 'header_banner'
  | 'homepage_top'
  | 'homepage_sidebar'
  | 'between_sections'
  | 'article_top'
  | 'article_middle'
  | 'article_bottom'
  | 'footer';

export type AdProvider =
  | 'adsense'
  | 'gam'
  | 'custom_html'
  | 'image_banner'
  | 'sponsored';

export type LegalPageKey =
  | 'about'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'disclaimer'
  | 'editorialPolicy'
  | 'correctionsPolicy'
  | 'advertisementPolicy'
  | 'copyrightPolicy';

export interface PortalUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  status: 'active' | 'suspended';
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface AdminInvite {
  id: string;
  email: string;
  role: Exclude<UserRole, 'reader'>;
  invitedBy: string;
  createdAt?: Timestamp | Date;
}

export interface Article {
  id: string;
  slug: string;
  headlineBn?: string;
  headlineEn?: string;
  subheadlineBn?: string;
  subheadlineEn?: string;
  summaryBn?: string;
  summaryEn?: string;
  contentBn?: string;
  contentEn?: string;
  featuredImage?: string;
  imageCaption?: string;
  imageCredit?: string;
  categorySlug: string;
  subcategorySlug?: string;
  tags?: string[];
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  sourceAttribution?: string;
  language: ArticleLanguage;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
  isFeatured?: boolean;
  isBreaking?: boolean;
  homepagePlacement?: HomepagePlacement;
  status: ArticleStatus;
  workflowStage?: WorkflowStage;
  readingTime?: number;
  viewsCount?: number;
  correctionNotice?: string;
  commentsEnabled?: boolean;
  formatType?: ArticleFormatType;
  videoUrl?: string;
  galleryImages?: string[];
  searchTokens?: string[];
  publishedYear?: number;
  createdBy: string;
  publishedAt?: Timestamp | Date;
  scheduledAt?: Timestamp | Date;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Category {
  id: string;
  nameBn: string;
  nameEn: string;
  slug: string;
  descriptionBn?: string;
  descriptionEn?: string;
  parentId?: string;
  imageUrl?: string;
  seoTitle?: string;
  seoDescription?: string;
  isVisible: boolean;
  inMainNav: boolean;
  order: number;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface TagItem {
  id: string;
  nameBn: string;
  nameEn: string;
  slug: string;
  isTrending: boolean;
  createdAt?: Timestamp | Date;
}

export interface Author {
  id: string;
  nameBn: string;
  nameEn: string;
  slug: string;
  roleTitle: string;
  bioBn?: string;
  bioEn?: string;
  avatarUrl?: string;
  isActive: boolean;
  createdAt?: Timestamp | Date;
}

export interface MediaItem {
  id: string;
  url: string;
  storagePath?: string;
  type: 'image' | 'video';
  fileName: string;
  mimeType?: string;
  sizeBytes?: number;
  altText?: string;
  caption?: string;
  copyrightCredit?: string;
  uploadedBy: string;
  createdAt?: Timestamp | Date;
}

export interface Advertisement {
  id: string;
  title: string;
  position: AdPosition;
  provider: AdProvider;
  codeOrUrl: string;
  targetUrl?: string;
  altText?: string;
  isActive: boolean;
  impressions?: number;
  clicks?: number;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Subscriber {
  id: string;
  email: string;
  language: LanguageCode;
  status: 'active' | 'unsubscribed';
  unsubscribeToken: string;
  createdAt?: Timestamp | Date;
}

export interface CommentItem {
  id: string;
  articleId: string;
  articleSlug: string;
  authorUid: string;
  authorName: string;
  authorPhoto?: string;
  body: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: Timestamp | Date;
}

export interface HomepageSectionConfig {
  id: string;
  key:
    | 'breaking_ticker'
    | 'hero'
    | 'latest'
    | 'bangladesh'
    | 'international'
    | 'politics'
    | 'business_economy'
    | 'sports'
    | 'technology'
    | 'entertainment'
    | 'education_health'
    | 'opinion'
    | 'video'
    | 'gallery'
    | 'most_read_trending'
    | 'newsletter';
  titleBn: string;
  titleEn: string;
  enabled: boolean;
  order: number;
}

export interface LegalPageContent {
  titleBn: string;
  titleEn: string;
  bodyBn: string;
  bodyEn: string;
}

export interface PortalSettings {
  brandNameBn: string;
  brandNameEn: string;
  taglineBn?: string;
  taglineEn?: string;
  logoUrl?: string;
  faviconUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  officeAddress?: string;
  socialLinks?: {
    facebook?: string;
    x?: string;
    youtube?: string;
    linkedin?: string;
  };
  defaultLanguage: LanguageCode;
  timezone?: string;
  dateFormat?: string;
  maintenanceMode: boolean;
  ga4MeasurementId?: string;
  seoTitleDefault?: string;
  seoDescriptionDefault?: string;
  homepageSections?: HomepageSectionConfig[];
  legalPages?: Record<LegalPageKey, LegalPageContent>;
  updatedAt?: Timestamp | Date;
}

export interface ActivityLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: string;
  createdAt?: Timestamp | Date;
}

export interface EditorialNotification {
  id: string;
  titleBn?: string;
  titleEn?: string;
  bodyBn?: string;
  bodyEn?: string;
  articleSlug?: string;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp | Date;
}
