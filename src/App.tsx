import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { OfflineIndicator, PWAInstallPromptBanner } from './components/PWAInstallControl';
import { PortalProvider } from './context/PortalContext';
import { ArticlePage } from './pages/ArticlePage';
import { CategoryPage } from './pages/CategoryPage';
import { HomePage } from './pages/HomePage';
import { LegalPage } from './pages/LegalPage';
import { SearchPage } from './pages/SearchPage';
import { UnsubscribePage } from './pages/UnsubscribePage';
import { AdminDashboard } from './pages/admin/AdminDashboard';

function PortalRouter() {
  const [locationUrl, setLocationUrl] = useState(
    () => window.location.pathname + window.location.search
  );

  useEffect(() => {
    const onPopState = () => {
      setLocationUrl(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', nextPath);
      setLocationUrl(nextPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const [pathname, searchStr = ''] = locationUrl.split('?');
  const searchParams = new URLSearchParams(searchStr);

  if (pathname.startsWith('/admin')) {
    return <AdminDashboard onNavigatePublic={navigate} />;
  }

  let pageView = <HomePage onNavigate={navigate} />;

  const queryArticleId = (searchParams.get('n') || searchParams.get('p') || '').trim();

  if (pathname.startsWith('/n/')) {
    const articleId = decodeURIComponent(pathname.replace('/n/', '').replace(/\/$/, ''));
    pageView = <ArticlePage articleId={articleId} onNavigate={navigate} />;
  } else if (pathname === '/' && queryArticleId) {
    pageView = <ArticlePage articleId={queryArticleId} onNavigate={navigate} />;
  } else if (pathname.startsWith('/article/')) {
    const slug = decodeURIComponent(pathname.replace('/article/', '').replace(/\/$/, ''));
    pageView = <ArticlePage slug={slug} onNavigate={navigate} />;
  } else if (pathname.startsWith('/category/')) {
    const slug = decodeURIComponent(pathname.replace('/category/', '').replace(/\/$/, ''));
    pageView = <CategoryPage slug={slug} onNavigate={navigate} />;
  } else if (pathname.startsWith('/search')) {
    pageView = (
      <SearchPage
        initialQuery={searchParams.get('q') || ''}
        initialTag={searchParams.get('tag') || ''}
        onNavigate={navigate}
      />
    );
  } else if (pathname.startsWith('/page/')) {
    const slug = decodeURIComponent(pathname.replace('/page/', '').replace(/\/$/, ''));
    pageView = <LegalPage slug={slug} />;
  } else if (pathname.startsWith('/unsubscribe')) {
    pageView = <UnsubscribePage initialToken={searchParams.get('token') || ''} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <OfflineIndicator />
      <Header currentPath={pathname} onNavigate={navigate} />
      <div className="flex-1">{pageView}</div>
      <Footer onNavigate={navigate} />
      <PWAInstallPromptBanner />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalProvider>
        <PortalRouter />
      </PortalProvider>
    </ErrorBoundary>
  );
}
