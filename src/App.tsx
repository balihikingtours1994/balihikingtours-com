/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { MessageCircle } from 'lucide-react';
import ScrollToTop from './components/ScrollToTop';
import Header from './components/Header';
import Footer from './components/Footer';
import { SettingsProvider, useSettings } from './lib/SettingsContext';
import { CurrencyProvider } from './lib/CurrencyContext';
import { AuthProvider } from './lib/AuthContext';
import { DEFAULT_BRAND_NAME } from './lib/brandDefaults';
import { resolveRouteSeo } from './services/seoResolver';
import MobileNav from './components/MobileNav';
import { cn } from './lib/utils';
import Loader from './components/Loader';
import ErrorBoundary from './components/ErrorBoundary';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { initGA, trackGAPageview } from './lib/googleAnalytics';
import { logSimplePageView } from './lib/simpleAnalytics';

// Keep Home eager for zero-waterfall initial route render; lazy-load all secondary routes
import Home from './pages/Home';

// Lazy load secondary & non-critical pages with automatic retry + stale-deploy reload recovery
const Tours = lazyWithRetry(() => import('./pages/Tours'));
const TourDetail = lazyWithRetry(() => import('./pages/TourDetail'));
const Admin = lazyWithRetry(() => import('./pages/Admin'));
const Checkout = lazyWithRetry(() => import('./pages/Checkout'));
const BookingSuccess = lazyWithRetry(() => import('./pages/BookingSuccess'));
const BookingTracker = lazyWithRetry(() => import('./pages/BookingTracker'));
const Contact = lazyWithRetry(() => import('./pages/Contact'));
const About = lazyWithRetry(() => import('./pages/About'));
const Destinations = lazyWithRetry(() => import('./pages/Destinations'));
const BlogArchive = lazyWithRetry(() => import('./pages/BlogArchive'));
const BlogPostDetail = lazyWithRetry(() => import('./pages/BlogPostDetail'));
const Auth = lazyWithRetry(() => import('./pages/Auth'));
const PriceList = lazyWithRetry(() => import('./pages/PriceList'));
const DashboardLayout = lazyWithRetry(() => import('./pages/Dashboard/DashboardLayout'));
const Overview = lazyWithRetry(() => import('./pages/Dashboard/Overview'));
const Bookings = lazyWithRetry(() => import('./pages/Dashboard/Bookings'));
const Wishlist = lazyWithRetry(() => import('./pages/Dashboard/Wishlist'));
const Profile = lazyWithRetry(() => import('./pages/Dashboard/Profile'));
const MyPlans = lazyWithRetry(() => import('./pages/Dashboard/MyPlans'));
const Tickets = lazyWithRetry(() => import('./pages/Dashboard/Tickets'));
const GoogleAnalytics = lazyWithRetry(() => import('./pages/Dashboard/GoogleAnalytics'));
const AIPlanner = lazyWithRetry(() => import('./pages/AIPlanner'));
const AIHub = lazyWithRetry(() => import('./pages/AIHub'));
const Terms = lazyWithRetry(() => import('./pages/Terms'));
const Privacy = lazyWithRetry(() => import('./pages/Privacy'));

// Lazy load non-critical components
const Chatbot = lazyWithRetry(() => import('./components/Chatbot'));
const GlobalPopup = lazyWithRetry(() => import('./components/GlobalPopup'));

function DeferredGlobalPopup() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const win = window as any;
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => setReady(true), { timeout: 2200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => setReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!ready) return null;
  return (
    <ErrorBoundary silent>
      <Suspense fallback={null}>
        <GlobalPopup />
      </Suspense>
    </ErrorBoundary>
  );
}

function DeferredChatbot({ hidden }: { hidden: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [openOnMount, setOpenOnMount] = useState(false);

  useEffect(() => {
    if (hidden || mounted) return;

    const mountNow = () => setMounted(true);
    const handleToggle = () => {
      setOpenOnMount(true);
      setMounted(true);
    };

    window.addEventListener('chat:toggle', handleToggle);
    window.addEventListener('pointerdown', mountNow, { once: true, passive: true });
    window.addEventListener('keydown', mountNow, { once: true, passive: true });
    window.addEventListener('scroll', mountNow, { once: true, passive: true });

    return () => {
      window.removeEventListener('chat:toggle', handleToggle);
      window.removeEventListener('pointerdown', mountNow);
      window.removeEventListener('keydown', mountNow);
      window.removeEventListener('scroll', mountNow);
    };
  }, [hidden, mounted]);

  if (hidden) return null;

  if (!mounted) {
    return (
      <div className="fixed z-50 bottom-[88px] right-4 md:bottom-6 md:right-6">
        <button
          type="button"
          aria-label="Open travel concierge chat"
          onClick={() => {
            setOpenOnMount(true);
            setMounted(true);
          }}
          className="relative w-14 h-14 md:w-16 md:h-16 rounded-full shadow-2xl items-center justify-center transition-all duration-300 hover:scale-110 hidden md:flex bg-primary text-white cursor-pointer"
        >
          <MessageCircle className="w-6 h-6" />
          <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full border-2 border-white" />
        </button>
      </div>
    );
  }

  return (
    <ErrorBoundary silent>
      <Suspense fallback={null}>
        <Chatbot defaultOpen={openOnMount} />
      </Suspense>
    </ErrorBoundary>
  );
}

function AppContent() {
  const location = useLocation();
  const { settings, activePresetId, activePreset, resolvedTheme, hydrated } = useSettings();
  const isAdmin = location.pathname.startsWith('/admin');
  const isSupplier = location.pathname.startsWith('/supplier');
  const isAgent = location.pathname.startsWith('/agent');
  const isAuth = location.pathname === '/login';
  const isDashboard = location.pathname.startsWith('/customer');
  const isCheckout = location.pathname.startsWith('/checkout');
  const isTourDetail = location.pathname.startsWith('/tour/');

  const isStorefront = !isAdmin && !isSupplier && !isAgent;
  const { hasCustomColors, hasCustomFonts, hasCustomShape } = resolvedTheme;

  const defaultRouteSeo = useMemo(() => {
    const hasConfiguredSiteName = Boolean(
      settings?.siteName && settings.siteName.trim() && settings.siteName !== DEFAULT_BRAND_NAME
    );
    if (!hydrated && !hasConfiguredSiteName) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return resolveRouteSeo({
      origin,
      pathname: location.pathname,
      settings,
      routeKind: location.pathname === '/' ? 'home' : 'page',
    });
  }, [hydrated, location.pathname, settings]);

  // Defer Google Analytics initialization until idle so it never competes with LCP/hydration
  useEffect(() => {
    const win = window as any;
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => {
        initGA();
      }, { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => {
      initGA();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const fullPath = location.pathname + location.search;
    const timer = window.setTimeout(() => {
      trackGAPageview(fullPath);
      logSimplePageView(fullPath);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [location.pathname, location.search]);

  // Prevent mobile zooming (pinch zoom & double tap auto-zoom)
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };

    let lastTouchEnd = 0;
    const handleTouchEnd = (e: TouchEvent) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 300) {
        const target = e.target as HTMLElement;
        const isInteractive = 
          target.tagName === 'INPUT' || 
          target.tagName === 'TEXTAREA' || 
          target.tagName === 'SELECT' || 
          target.isContentEditable ||
          target.closest('button') ||
          target.closest('a') ||
          target.closest('.interactive');
        
        if (!isInteractive) {
          e.preventDefault();
        }
      }
      lastTouchEnd = now;
    };

    const handleGestureStart = (e: Event) => {
      e.preventDefault();
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: false });
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd, { passive: false });
    document.addEventListener('gesturestart', handleGestureStart, { passive: false });
    document.addEventListener('gesturechange', handleGestureStart, { passive: false });

    return () => {
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('gesturestart', handleGestureStart);
      document.removeEventListener('gesturechange', handleGestureStart);
    };
  }, []);
  
  // Hide main nav components on certain pages
  const hideMainLayout = isAdmin || isSupplier || isAgent || isAuth;
  const hideMobileNav = hideMainLayout || isTourDetail || isCheckout;
  const hideFooter = hideMainLayout || isDashboard;

  // If neither server bootstrap nor local cache had site settings yet, wait briefly
  // rather than painting the placeholder default theme and jumping afterward.
  if (isStorefront && !hydrated) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-white">
        <Loader />
      </div>
    );
  }

  return (
    <div
      data-design-preset={isStorefront ? activePresetId : undefined}
      data-theme-dark={isStorefront && activePreset.isDark ? 'true' : undefined}
      data-custom-colors={isStorefront && hasCustomColors ? 'true' : undefined}
      data-custom-fonts={isStorefront && hasCustomFonts ? 'true' : undefined}
      data-custom-shape={isStorefront && hasCustomShape ? 'true' : undefined}
      className={cn(
        'flex min-h-screen flex-col font-sans antialiased text-gray-900 bg-[var(--theme-bg,#FAF7F2)] w-full max-w-full overflow-x-clip',
        isStorefront && 'storefront-root',
        !hideMobileNav && 'pb-[72px] md:pb-0'
      )}
    >
      {defaultRouteSeo && (
        <Helmet>
          <title>{defaultRouteSeo.title}</title>
          <meta property="og:site_name" content={defaultRouteSeo.siteName} />
        </Helmet>
      )}
      {!hideMainLayout && <Header />}
      <main className="flex-1">
        <ErrorBoundary resetKey={location.pathname + location.search}>
          <Suspense fallback={<Loader />}>
            <Routes>
              <Route path="/login" element={<Auth />} />
              <Route path="/customer" element={<DashboardLayout />}>
                <Route path="dashboard" element={<Overview />} />
                <Route path="bookings" element={<Bookings />} />
                <Route path="wishlist" element={<Wishlist />} />
                <Route path="my-plans" element={<MyPlans />} />
                <Route path="profile" element={<Profile />} />
                <Route path="tickets" element={<Tickets />} />
              </Route>
              <Route path="/" element={<Home />} />
              <Route path="/tours" element={<Tours />} />
              <Route path="/blog" element={<BlogArchive />} />
              <Route path="/blog/:slug" element={<BlogPostDetail />} />
              <Route path="/about" element={<About />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/planner" element={<AIPlanner />} />
              <Route path="/trip-planner" element={<AIPlanner />} />
              <Route path="/ai-hub" element={<AIHub />} />
              <Route path="/price-list" element={<PriceList />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/destinations" element={<Destinations />} />
              <Route path="/tour/:slug" element={<TourDetail />} />
              <Route path="/tours/:slug" element={<TourDetail />} />
              <Route path="/checkout/:tourId" element={<Checkout />} />
              <Route path="/admin/*" element={<Admin />} />
              <Route path="/supplier/*" element={<Admin />} />
              <Route path="/agent/*" element={<Admin />} />
              <Route path="/track-booking" element={<BookingTracker />} />
              <Route path="/booking-success/:id" element={<BookingSuccess />} />
              <Route path="/booking-confirmation/:id" element={<BookingSuccess />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      <ScrollToTop />
      {!hideFooter && <div className="no-print"><Footer /></div>}
      {!hideMobileNav && <div className="no-print"><MobileNav /></div>}
      <DeferredChatbot hidden={isAdmin || isSupplier || isAgent} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Router>
        <SettingsProvider>
          <AuthProvider>
            <CurrencyProvider>
              <DeferredGlobalPopup />
              <ErrorBoundary>
                <AppContent />
              </ErrorBoundary>
            </CurrencyProvider>
          </AuthProvider>
        </SettingsProvider>
      </Router>
    </ErrorBoundary>
  );
}
