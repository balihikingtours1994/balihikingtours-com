import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { auth, db, isQuotaExceededError } from '../lib/convexDb';
import { signOut } from '../lib/convexAuth';
import {
  query,
  collection,
  where,
  orderBy,
  limit,
  onSnapshot,
} from '../lib/convexDb';
import {
  User,
  Shield,
  Search,
  Phone,
  Mail,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Calendar,
  UserCircle,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import {
  DEFAULT_HEADER_LINKS,
  isExternalMenuUrl,
  sanitizeMenuUrl,
} from '../lib/menuDefaults';
import { useAuth } from '../lib/AuthContext';
import CurrencySwitcher from './CurrencySwitcher';
import SmartImage from './SmartImage';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';

export default function Header() {
  const { settings, activePreset, resolvedTheme } = useSettings();
  const { user, profile } = useAuth();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const layout = activePreset.layoutTemplate;
  const hideTopUtilityBar =
    layout === 'airbnb' ||
    layout === 'apple' ||
    layout === 'editorial' ||
    layout === 'joyful' ||
    layout === 'voyager';
  const navLinks =
    settings?.menuConfig?.useCustomHeader && settings.menuConfig.headerLinks?.length > 0
      ? settings.menuConfig.headerLinks
      : DEFAULT_HEADER_LINKS;
  const navBgColor = resolvedTheme.navBgColor;
  const navTextColor = resolvedTheme.navTextColor;
  const isNavDark = resolvedTheme.isNavDark;
  const [showSearch, setShowSearch] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  const headerRef = useRef<HTMLElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowSearch(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchKeyword.trim()) return;
    navigate(`/tours?search=${encodeURIComponent(searchKeyword.trim())}`);
    setShowSearch(false);
    setSearchKeyword('');
  };

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }

    const q = query(
      collection(db, 'bookings'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(5)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const bookingNotifications = snapshot.docs.map((d) => {
          const data = d.data();
          const st = data.status || 'pending';
          return {
            id: d.id,
            type: 'booking',
            title: `Booking ${st.charAt(0).toUpperCase() + st.slice(1)}`,
            message: `Your booking for ${data.tourTitle} is currently ${st}.`,
            time: data.createdAt,
          };
        });
        setNotifications(bookingNotifications);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          console.warn('[Header] Skipped booking notifications (Firestore daily read quota exceeded).');
        } else {
          console.error('[Header Bookings Notification Error]:', error);
        }
      }
    );

    return unsubscribe;
  }, [user]);

  const handleLogout = async () => {
    await signOut(auth);
    navigate('/');
  };

  const isTourDetail = location.pathname.startsWith('/tour/');
  const isCheckout = location.pathname.startsWith('/checkout');

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof document === 'undefined') return;
    const syncHeight = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--site-header-height', `${h}px`);
    };
    syncHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncHeight);
      observer.observe(el);
    }
    window.addEventListener('resize', syncHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [layout, hideTopUtilityBar, isCheckout, isTourDetail]);

  return (
    <header
      ref={headerRef}
      className={cn(
        'sticky top-0 z-50 w-full transition-all border-b backdrop-blur-md no-print',
        !resolvedTheme.hasCustomNavColor && 'bg-[var(--theme-bg,#FAF7F2)]/95',
        isNavDark
          ? 'border-white/15'
          : layout === 'joyful'
          ? 'border-dashed border-[#E6DFD1]'
          : 'border-[#E6DDD0]/80',
        isCheckout && 'hidden md:block',
        layout === 'voyager' && location.pathname === '/' && 'hidden md:block'
      )}
      style={{
        backgroundColor: resolvedTheme.hasCustomNavColor ? navBgColor : undefined,
        color: navTextColor,
      }}
    >
      {/* Subtle Desktop Utility Bar (Hidden on single-row Airbnb, Apple, Editorial & Joyful themes) */}
      {!hideTopUtilityBar && (
        <div className="bg-[#163326] text-[#DCE3DD] py-2 hidden md:block">
          <div className="container mx-auto px-4 lg:px-8 flex items-center justify-between text-xs">
            <div className="flex items-center gap-5">
              {settings?.supportPhone && (
                <a
                  href={`tel:${settings.supportPhone}`}
                  className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
                >
                  <Phone className="h-3.5 w-3.5 text-[#E6B87A]" />
                  <span>{settings.supportPhone}</span>
                </a>
              )}
              {settings?.supportEmail && (
                <a
                  href={`mailto:${settings.supportEmail}`}
                  className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
                >
                  <Mail className="h-3.5 w-3.5 text-[#E6B87A]" />
                  <span>{settings.supportEmail}</span>
                </a>
              )}
            </div>
            <div className="flex items-center gap-5">
              <CurrencySwitcher variant="minimal" />
              <Link to="/track-booking" className="hover:text-white transition-colors">
                Track Booking
              </Link>
              <Link to="/contact" className="hover:text-white transition-colors">
                Concierge
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Main Navigation (3-Zone Editorial Layout) */}
      <div
        className={cn(
          'container mx-auto items-center justify-between px-4 lg:px-8 bg-transparent',
          layout === 'apple' ? 'h-14 md:h-[60px]' : 'h-16 md:h-[72px]',
          isTourDetail || isCheckout ? 'hidden md:flex' : 'flex'
        )}
      >
        {/* Zone 1: Brand */}
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          {settings?.logoURL ? (
            <div className="h-10 md:h-11 w-36 flex items-center">
              <SmartImage
                src={settings.logoURL}
                alt={siteName}
                aspectRatio="auto"
                containerClassName={cn(
                  'h-full w-auto bg-transparent',
                  !isNavDark && 'mix-blend-multiply'
                )}
                className="h-full w-auto object-contain"
                eager
                imgWidth={190}
                imgHeight={68}
              />
            </div>
          ) : (
            <span className="inline-flex items-center gap-2.5">
              {layout === 'joyful' && (
                <span
                  aria-hidden="true"
                  className="h-6 w-6 rounded-full shrink-0 shadow-[0_3px_10px_rgba(240,93,35,0.22)]"
                  style={{
                    background: `linear-gradient(180deg, ${resolvedTheme.primaryColor} 0%, #FFD57A 58%, #CBD6F6 100%)`,
                  }}
                />
              )}
              <span
                className={cn(
                  'text-xl md:text-2xl tracking-tight',
                  layout === 'joyful' ? 'font-extrabold font-sans' : 'font-bold font-serif'
                )}
                style={{
                  color: resolvedTheme.hasCustomNavColor
                    ? navTextColor
                    : layout === 'joyful'
                    ? resolvedTheme.inkColor
                    : '#163326',
                }}
              >
                {siteName}
              </span>
            </span>
          )}
        </Link>

        {/* Zone 2: Primary Navigation */}
        <nav
          aria-label="Primary"
          className={cn(
            'hidden md:flex items-center',
            layout === 'editorial'
              ? 'gap-8 uppercase tracking-[0.14em]'
              : layout === 'apple'
              ? 'gap-8'
              : 'gap-7'
          )}
        >
          {navLinks.map((item) => {
            const safeUrl = sanitizeMenuUrl(item.url);
            const external = isExternalMenuUrl(safeUrl) || Boolean(item.openInNewTab);
            const linkClasses = cn(
              'font-semibold transition-colors inline-flex items-center gap-1.5',
              layout === 'editorial'
                ? 'text-[11px]'
                : layout === 'apple'
                ? 'text-[13px] font-medium'
                : 'text-sm',
              item.highlight
                ? 'text-[var(--theme-primary,#B86B1E)] hover:opacity-80'
                : isNavDark
                ? 'hover:opacity-80'
                : 'hover:text-[var(--theme-primary,#B86B1E)]'
            );
            const linkStyle = item.highlight ? undefined : { color: navTextColor };

            if (external) {
              return (
                <a
                  key={item.id}
                  href={safeUrl}
                  target={item.openInNewTab ? '_blank' : undefined}
                  rel={item.openInNewTab ? 'noopener noreferrer' : undefined}
                  className={linkClasses}
                  style={linkStyle}
                >
                  {item.highlight && <Sparkles className="h-3.5 w-3.5" />}
                  <span>{item.label}</span>
                </a>
              );
            }

            return (
              <Link key={item.id} to={safeUrl} className={linkClasses} style={linkStyle}>
                {item.highlight && <Sparkles className="h-3.5 w-3.5" />}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Actions (Icon-Only, Bold Strokes) */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          {hideTopUtilityBar && (
            <div className="hidden lg:flex items-center">
              <CurrencySwitcher variant="icon" isDark={isNavDark} iconColor={navTextColor} />
            </div>
          )}
          {/* Search Toggle */}
          <div className="relative" ref={searchRef}>
            <button
              type="button"
              onClick={() => setShowSearch(!showSearch)}
              aria-label="Search experiences"
              title="Search"
              className={cn(
                'h-10 w-10 flex items-center justify-center rounded-full transition-colors cursor-pointer',
                showSearch
                  ? 'bg-[#163326] text-white'
                  : isNavDark
                  ? 'hover:bg-white/10'
                  : 'hover:bg-[#EFE8DC]'
              )}
              style={!showSearch ? { color: navTextColor } : undefined}
            >
              <Search className="h-[19px] w-[19px]" strokeWidth={2.4} />
            </button>

            <AnimatePresence>
              {showSearch && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.97 }}
                  className="absolute right-0 mt-2.5 w-[290px] sm:w-[380px] bg-white rounded-2xl shadow-xl border border-[#E6DDD0] p-3 z-[110]"
                >
                  <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <input
                      autoFocus
                      type="text"
                      placeholder="Search tours, regions, activities..."
                      value={searchKeyword}
                      onChange={(e) => setSearchKeyword(e.target.value)}
                      className="flex-1 bg-[#FAF7F2] border border-[#E6DDD0] px-3.5 py-2.5 rounded-xl text-sm text-[#15231C] placeholder:text-[#7B8780] focus:border-[#163326] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="min-h-[42px] bg-[#163326] text-white px-4 py-2 rounded-xl font-semibold text-xs hover:bg-[#1E4433]"
                    >
                      Search
                    </button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {user && (
            <div className="relative" ref={notificationRef}>
              <button
                type="button"
                onClick={() => setShowNotifications(!showNotifications)}
                aria-label="Notifications"
                title="Notifications"
                className={cn(
                  'relative h-10 w-10 flex items-center justify-center rounded-full transition-colors cursor-pointer',
                  showNotifications
                    ? 'bg-[#163326] text-white'
                    : isNavDark
                    ? 'hover:bg-white/10'
                    : 'hover:bg-[#EFE8DC]'
                )}
                style={!showNotifications ? { color: navTextColor } : undefined}
              >
                <Bell className="h-[19px] w-[19px]" strokeWidth={2.4} />
                {notifications.length > 0 && (
                  <span className="absolute top-2 right-2 w-2 h-2 bg-[var(--theme-primary,#B86B1E)] rounded-full" />
                )}
              </button>

              <AnimatePresence>
                {showNotifications && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    className="absolute right-0 mt-2.5 w-80 bg-white rounded-2xl shadow-xl border border-[#E6DDD0] overflow-hidden z-[100]"
                  >
                    <div className="p-4 border-b border-[#EFE8DC] flex items-center justify-between">
                      <h4 className="text-xs font-bold text-[#163326] uppercase tracking-wider">Recent Bookings</h4>
                    </div>
                    <div className="max-h-[300px] overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="p-8 text-center text-xs text-[#6B7871]">No recent booking updates</div>
                      ) : (
                        notifications.map((notif) => (
                          <button
                            key={notif.id}
                            type="button"
                            onClick={() => {
                              navigate('/customer/bookings');
                              setShowNotifications(false);
                            }}
                            className="w-full text-left p-4 hover:bg-[#FAF7F2] transition-colors border-b border-[#EFE8DC] last:border-0 flex gap-3"
                          >
                            <div className="h-8 w-8 rounded-full bg-[#F3EDE2] text-[#163326] flex items-center justify-center shrink-0">
                              {notif.type === 'booking' ? (
                                <Calendar className="h-4 w-4" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#15231C]">{notif.title}</p>
                              <p className="text-xs text-[#5A6760] mt-0.5 line-clamp-2">{notif.message}</p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {(profile?.role === 'superadmin' || profile?.role === 'admin' || profile?.role === 'supplier') && (
            <Link
              to="/admin"
              aria-label="Admin panel"
              title="Admin panel"
              className={cn(
                'h-10 w-10 inline-flex items-center justify-center rounded-full transition-colors cursor-pointer',
                isNavDark ? 'hover:bg-white/10' : 'hover:bg-[#EFE8DC]'
              )}
              style={{ color: navTextColor }}
            >
              <Shield className="h-[19px] w-[19px]" strokeWidth={2.4} />
            </Link>
          )}

          {user ? (
            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setShowUserMenu(!showUserMenu)}
                aria-label="Account menu"
                title={profile?.displayName || user?.displayName || 'Account'}
                className={cn(
                  'h-10 w-10 flex items-center justify-center rounded-full transition-colors cursor-pointer',
                  showUserMenu
                    ? 'bg-[#163326] text-white'
                    : isNavDark
                    ? 'hover:bg-white/10'
                    : 'hover:bg-[#EFE8DC]'
                )}
                style={!showUserMenu ? { color: navTextColor } : undefined}
              >
                {profile?.photoURL || user?.photoURL ? (
                  <img
                    src={profile?.photoURL || user?.photoURL}
                    alt={profile?.displayName || 'Account'}
                    className="h-7 w-7 rounded-full object-cover ring-2 ring-current/25"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <User className="h-[19px] w-[19px]" strokeWidth={2.4} />
                )}
              </button>

              <AnimatePresence>
                {showUserMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    className="absolute right-0 mt-2.5 w-56 bg-white rounded-2xl shadow-xl border border-[#E6DDD0] overflow-hidden z-[120]"
                  >
                    <div className="p-4 border-b border-[#EFE8DC] bg-[#FAF7F2]">
                      <p className="text-xs font-bold text-[#15231C] truncate">
                        {profile?.displayName || user?.displayName || 'Traveler'}
                      </p>
                      <p className="text-xs text-[#6B7871] truncate mt-0.5">{user?.email}</p>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <Link
                        to="/customer/dashboard"
                        onClick={() => setShowUserMenu(false)}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#3C4B43] hover:bg-[#FAF7F2] hover:text-[#163326]"
                      >
                        <Shield className="h-4 w-4" /> Dashboard
                      </Link>
                      <Link
                        to="/customer/profile"
                        state={{ tab: 'personal' }}
                        onClick={() => setShowUserMenu(false)}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#3C4B43] hover:bg-[#FAF7F2] hover:text-[#163326]"
                      >
                        <UserCircle className="h-4 w-4" /> Profile
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setShowUserMenu(false);
                          handleLogout();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50 text-left"
                      >
                        <LogOut className="h-4 w-4" /> Sign Out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <Link
              to="/login"
              aria-label="Sign in"
              title="Sign in"
              className={cn(
                'h-10 w-10 inline-flex items-center justify-center rounded-full transition-colors cursor-pointer',
                isNavDark ? 'hover:bg-white/10' : 'hover:bg-[#EFE8DC]'
              )}
              style={{ color: navTextColor }}
            >
              <User className="h-[19px] w-[19px]" strokeWidth={2.4} />
            </Link>
          )}
        </div>
      </div>

      {/* Mobile Compact Header on Tour Detail */}
      {isTourDetail && !isCheckout && (
        <div
          className="md:hidden flex items-center justify-between px-4 h-14 bg-transparent"
          style={{
            color: navTextColor,
          }}
        >
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="h-10 w-10 flex items-center justify-center rounded-full"
            style={{ color: navTextColor }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span
            className="text-sm font-bold font-serif"
            style={{ color: resolvedTheme.hasCustomNavColor ? navTextColor : '#163326' }}
          >
            {siteName}
          </span>
          <div className="w-10" />
        </div>
      )}
    </header>
  );
}
