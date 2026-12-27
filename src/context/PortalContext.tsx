import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isBootstrappedSuperAdminEmail,
  OperationType,
} from '../lib/firebase';
import { mergeWithStandardCategories } from '../lib/categories';
import { DEFAULT_PORTAL_SETTINGS } from '../lib/seedData';
import type {
  Advertisement,
  Author,
  Category,
  EditorialNotification,
  LanguageCode,
  PortalSettings,
  PortalUser,
  TagItem,
  UserRole,
} from '../types/news';

export interface AuthErrorState {
  code: string;
  message: string;
  isUnauthorizedDomain: boolean;
  hostname: string;
}

interface PortalContextValue {
  user: User | null;
  portalUser: PortalUser | null;
  authReady: boolean;
  signingIn: boolean;
  authError: AuthErrorState | null;
  clearAuthError: () => void;
  isStaff: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  lang: LanguageCode;
  setLang: (l: LanguageCode) => void;
  settings: PortalSettings;
  categories: Category[];
  tags: TagItem[];
  authors: Author[];
  activeAds: Advertisement[];
  notifications: EditorialNotification[];
  dataLoading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshPortalData: () => Promise<void>;
}

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [portalUser, setPortalUser] = useState<PortalUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<AuthErrorState | null>(null);
  const signingInRef = useRef(false);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const [lang, setLangState] = useState<LanguageCode>(() => {
    if (typeof window !== 'undefined') {
      const urlLang = new URLSearchParams(window.location.search).get('lang');
      if (urlLang === 'en' || urlLang === 'bn') return urlLang;
      const saved = window.localStorage.getItem('cdp_lang');
      if (saved === 'en' || saved === 'bn') return saved;
    }
    return 'bn';
  });

  const [settings, setSettings] = useState<PortalSettings>(DEFAULT_PORTAL_SETTINGS);
  const [categories, setCategories] = useState<Category[]>(() => mergeWithStandardCategories([]));
  const [tags, setTags] = useState<TagItem[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [activeAds, setActiveAds] = useState<Advertisement[]>([]);
  const [notifications, setNotifications] = useState<EditorialNotification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const setLang = useCallback((nextLang: LanguageCode) => {
    setLangState(nextLang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('cdp_lang', nextLang);
      document.documentElement.lang = nextLang;
    }
  }, []);

  const resolveFirebaseUserEmail = useCallback((firebaseUser: User | null | undefined): string => {
    if (!firebaseUser) return '';
    if (firebaseUser.email) return firebaseUser.email;
    const fromProvider = firebaseUser.providerData?.find((p) => Boolean(p?.email))?.email;
    return fromProvider || '';
  }, []);

  const syncUserProfile = useCallback(async (firebaseUser: User) => {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const email = resolveFirebaseUserEmail(firebaseUser);
    const isBootstrapAdmin =
      isBootstrappedSuperAdminEmail(email) &&
      firebaseUser.emailVerified;

    if (isBootstrapAdmin) {
      setPortalUser((prev) => ({
        uid: firebaseUser.uid,
        email,
        displayName: firebaseUser.displayName || prev?.displayName || 'Super Admin',
        photoURL: firebaseUser.photoURL || prev?.photoURL || '',
        role: 'super_admin',
        status: 'active',
      }));
    }

    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const existingData = snap.data() as PortalUser;
        if (isBootstrapAdmin && existingData.role !== 'super_admin') {
          await setDoc(
            userRef,
            {
              uid: firebaseUser.uid,
              email,
              displayName: firebaseUser.displayName || existingData.displayName || 'Super Admin',
              photoURL: firebaseUser.photoURL || existingData.photoURL || '',
              role: 'super_admin',
              status: 'active',
              createdAt: existingData.createdAt || serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: false }
          );
          setPortalUser({ ...existingData, role: 'super_admin', status: 'active' });
        } else {
          setPortalUser(existingData);
        }

        // Record login activity for staff (non-blocking)
        if (isBootstrapAdmin || existingData.role !== 'reader') {
          const logId = `login_${firebaseUser.uid}_${Date.now()}`;
          await setDoc(doc(db, 'activity_logs', logId), {
            actorUid: firebaseUser.uid,
            actorEmail: email,
            actorRole: isBootstrapAdmin ? 'super_admin' : existingData.role,
            action: 'ADMIN_LOGIN',
            targetType: 'session',
            targetId: firebaseUser.uid,
            details: 'Signed in via Google Authentication',
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
        return;
      }

      // Check if email was invited as staff (only readable when matching verified email)
      const assignedRole: UserRole = isBootstrapAdmin ? 'super_admin' : 'reader';
      const newUserDoc: Record<string, unknown> = {
        uid: firebaseUser.uid,
        email,
        displayName: (firebaseUser.displayName || email.split('@')[0] || 'Reader').slice(0, 120),
        photoURL: (firebaseUser.photoURL || '').slice(0, 500),
        role: assignedRole,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(userRef, newUserDoc);
      setPortalUser({
        uid: firebaseUser.uid,
        email,
        displayName: String(newUserDoc.displayName),
        photoURL: String(newUserDoc.photoURL),
        role: assignedRole,
        status: 'active',
      });
    } catch (error) {
      if (isBootstrapAdmin) {
        console.warn('Bootstrapped Super Admin profile sync deferred:', error);
        return;
      }
      handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
  }, [resolveFirebaseUserEmail]);

  const formatAuthError = useCallback((error: unknown): AuthErrorState => {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || 'auth/unknown')
        : 'auth/unknown';
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    const isUnauthorizedDomain = code === 'auth/unauthorized-domain';

    let message = 'Google লগইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।';
    if (isUnauthorizedDomain) {
      message = `এই ডোমেইনটি (${hostname}) Firebase Authentication-এ অনুমোদিত নয়। Firebase Console → Authentication → Settings → Authorized domains-এ "${hostname}" যোগ করুন।`;
    } else if (code === 'auth/popup-blocked') {
      message = 'ব্রাউজার পপআপ ব্লক করেছে। Redirect লগইন ব্যবহার করুন অথবা পপআপ অনুমতি দিন।';
    } else if (code === 'auth/network-request-failed') {
      message = 'ইন্টারনেট বা Firebase সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না।';
    } else if (error instanceof Error && error.message) {
      message = error.message;
    }

    return { code, message, isUnauthorizedDomain, hostname };
  }, []);

  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code && code !== 'auth/popup-closed-by-user') {
        setAuthError(formatAuthError(err));
      }
    });

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setAuthError(null);
        try {
          await syncUserProfile(firebaseUser);
        } catch (err) {
          console.error('Failed syncing user profile:', err);
        }
      } else {
        setPortalUser(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [syncUserProfile, formatAuthError]);

  const refreshPortalData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [settingsSnap, catSnap, tagSnap, authorSnap, adSnap, notifSnap] = await Promise.all([
        getDoc(doc(db, 'settings', 'portal_config')).catch(() => null),
        getDocs(query(collection(db, 'categories'), where('isVisible', '==', true), limit(50))).catch(() => null),
        getDocs(query(collection(db, 'tags'), limit(40))).catch(() => null),
        getDocs(query(collection(db, 'authors'), where('isActive', '==', true), limit(30))).catch(() => null),
        getDocs(query(collection(db, 'advertisements'), where('isActive', '==', true), limit(30))).catch(() => null),
        getDocs(query(collection(db, 'notifications'), where('isActive', '==', true), orderBy('createdAt', 'desc'), limit(5))).catch(() => null),
      ]);

      if (settingsSnap && settingsSnap.exists()) {
        const merged = { ...DEFAULT_PORTAL_SETTINGS, ...(settingsSnap.data() as PortalSettings) };
        setSettings(merged);
      }
      if (catSnap) {
        const list = catSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }));
        setCategories(mergeWithStandardCategories(list));
      } else {
        setCategories(mergeWithStandardCategories([]));
      }
      if (tagSnap) {
        setTags(tagSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TagItem, 'id'>) })));
      }
      if (authorSnap) {
        setAuthors(authorSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Author, 'id'>) })));
      }
      if (adSnap) {
        setActiveAds(adSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Advertisement, 'id'>) })));
      }
      if (notifSnap) {
        setNotifications(notifSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EditorialNotification, 'id'>) })));
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshPortalData();
  }, [refreshPortalData]);

  const signInWithGoogleRedirect = useCallback(async () => {
    if (signingInRef.current) return;
    signingInRef.current = true;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (error) {
      setAuthError(formatAuthError(error));
      setSigningIn(false);
      signingInRef.current = false;
    }
  }, [formatAuthError]);

  const signInWithGoogle = useCallback(async () => {
    if (signingInRef.current) return;
    signingInRef.current = true;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(formatAuthError(redirectErr));
        }
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError(formatAuthError(error));
      }
    } finally {
      setSigningIn(false);
      signingInRef.current = false;
    }
  }, [formatAuthError]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    setPortalUser(null);
    setAuthError(null);
  }, []);

  const role = portalUser?.role;
  const resolvedEmail = resolveFirebaseUserEmail(user);
  const isSuperAdmin =
    Boolean(user?.emailVerified && isBootstrappedSuperAdminEmail(resolvedEmail)) ||
    role === 'super_admin';
  const isAdmin = isSuperAdmin || role === 'editor' || role === 'news_manager';
  const isStaff = isAdmin || role === 'author' || role === 'reporter';

  return (
    <PortalContext.Provider
      value={{
        user,
        portalUser,
        authReady,
        signingIn,
        authError,
        clearAuthError,
        isStaff,
        isAdmin,
        isSuperAdmin,
        lang,
        setLang,
        settings,
        categories,
        tags,
        authors,
        activeAds,
        notifications,
        dataLoading,
        signInWithGoogle,
        signInWithGoogleRedirect,
        signOutUser,
        refreshPortalData,
      }}
    >
      {children}
    </PortalContext.Provider>
  );
}

export function usePortal() {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalProvider');
  return ctx;
}
