import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Compass, Sparkles, Calendar, User, MessageCircle, Home as HomeIcon, Briefcase } from 'lucide-react';
import { cn } from '../lib/utils';
import { auth } from '../lib/convexDb';
import { onAuthStateChanged } from '../lib/convexAuth';
import { useSettings } from '../lib/SettingsContext';

export default function MobileNav() {
  const location = useLocation();
  const path = location.pathname;
  const [user, setUser] = useState<any>(null);
  const { activePreset } = useSettings();

  const layout = activePreset.layoutTemplate;
  const isDark = Boolean(activePreset.isDark);

  useEffect(() => {
    return onAuthStateChanged(auth, setUser);
  }, []);

  const navItems = [
    { label: 'Explore', path: '/', icon: Compass },
    { label: 'Inspire', path: '/blog', icon: Sparkles },
    { label: 'Plan', path: '/planner', icon: Calendar },
    { label: 'Chat', icon: MessageCircle, isAction: true },
    { label: 'Account', path: '/customer/dashboard', icon: User },
  ];

  const handleAction = (item: any) => {
    if (item.label === 'Chat') {
      window.dispatchEvent(new CustomEvent('chat:toggle'));
    }
  };

  // =========================================================================
  // 1. APPLE FLOATING FROSTED-GLASS PILL DOCK
  // =========================================================================
  if (layout === 'apple') {
    return (
      <div className="fixed bottom-3 left-3 right-3 z-[60] md:hidden pointer-events-none pb-safe">
        <nav
          aria-label="Mobile Navigation"
          className={cn(
            'pointer-events-auto mx-auto max-w-md flex items-center justify-around px-2 py-2 rounded-full border backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.16)]',
            isDark
              ? 'bg-[#181A20]/85 border-white/15'
              : 'bg-white/82 border-black/10'
          )}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !item.isAction && (path === item.path || (item.path !== '/' && path.startsWith(item.path!)));
            const targetPath = !user && item.path !== '/' && item.path !== '/blog' ? '/login' : item.path!;

            const inner = (
              <div
                className={cn(
                  'flex flex-col items-center justify-center px-3 py-1.5 rounded-full transition-all min-w-[56px]',
                  isActive
                    ? 'text-white shadow-sm'
                    : isDark
                    ? 'text-gray-400 hover:text-white'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                )}
                style={isActive ? { backgroundColor: 'var(--theme-primary)' } : undefined}
              >
                <Icon className="h-4 w-4" />
                <span className="text-[10px] font-semibold mt-0.5 tracking-tight">{item.label}</span>
              </div>
            );

            if (item.isAction) {
              return (
                <button key={item.label} type="button" onClick={() => handleAction(item)}>
                  {inner}
                </button>
              );
            }

            return (
              <Link key={item.path} to={targetPath}>
                {inner}
              </Link>
            );
          })}
        </nav>
      </div>
    );
  }

  // =========================================================================
  // 2. AIRBNB ULTRA-CLEAN MINIMAL TAB BAR
  // =========================================================================
  if (layout === 'airbnb') {
    return (
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-[60] bg-[var(--theme-card)] border-t border-[var(--theme-border)] flex items-center justify-around h-[64px] px-2 pb-safe md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = !item.isAction && (path === item.path || (item.path !== '/' && path.startsWith(item.path!)));
          const targetPath = !user && item.path !== '/' && item.path !== '/blog' ? '/login' : item.path!;

          const content = (
            <>
              <Icon
                className={cn('h-5 w-5 transition-colors', isActive ? 'stroke-[2.3]' : 'stroke-[1.7]')}
                style={isActive ? { color: 'var(--theme-primary)' } : undefined}
              />
              <span
                className={cn('text-[10px] font-semibold tracking-tight', isActive ? 'font-bold' : 'font-medium')}
                style={isActive ? { color: 'var(--theme-primary)' } : undefined}
              >
                {item.label}
              </span>
            </>
          );

          if (item.isAction) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => handleAction(item)}
                className="flex flex-col items-center justify-center gap-1 min-w-[58px] text-[var(--theme-muted)]"
              >
                {content}
              </button>
            );
          }

          return (
            <Link
              key={item.path}
              to={targetPath}
              className={cn(
                'flex flex-col items-center justify-center gap-1 min-w-[58px] transition-colors',
                isActive ? '' : 'text-[var(--theme-muted)]'
              )}
            >
              {content}
            </Link>
          );
        })}
      </nav>
    );
  }

  // =========================================================================
  // 3. KLOOK & GETYOURGUIDE APP TAB BAR (TOP ACTIVE INDICATOR)
  // =========================================================================
  if (layout === 'klook' || layout === 'getyourguide') {
    return (
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-[60] bg-[var(--theme-card)] border-t border-[var(--theme-border)] shadow-[0_-4px_16px_rgba(0,0,0,0.05)] flex items-stretch justify-around h-[64px] px-1 pb-safe md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = !item.isAction && (path === item.path || (item.path !== '/' && path.startsWith(item.path!)));
          const targetPath = !user && item.path !== '/' && item.path !== '/blog' ? '/login' : item.path!;

          const content = (
            <div className="relative flex flex-col items-center justify-center h-full w-full gap-1">
              {isActive && (
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-8 rounded-b-full"
                  style={{ backgroundColor: 'var(--theme-primary)' }}
                />
              )}
              <Icon
                className="h-5 w-5"
                style={isActive ? { color: 'var(--theme-primary)' } : undefined}
              />
              <span
                className="text-[10px] font-bold"
                style={isActive ? { color: 'var(--theme-primary)' } : undefined}
              >
                {item.label}
              </span>
            </div>
          );

          if (item.isAction) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => handleAction(item)}
                className="flex-1 text-[var(--theme-muted)]"
              >
                {content}
              </button>
            );
          }

          return (
            <Link
              key={item.path}
              to={targetPath}
              className={cn('flex-1', isActive ? '' : 'text-[var(--theme-muted)]')}
            >
              {content}
            </Link>
          );
        })}
      </nav>
    );
  }

  // =========================================================================
  // 4. EDITORIAL LUXURY HAIRLINE BAR
  // =========================================================================
  if (layout === 'editorial') {
    return (
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-[60] bg-[var(--theme-bg)]/95 backdrop-blur-md border-t border-[var(--theme-border)] flex items-center justify-around h-[66px] px-2 pb-safe md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = !item.isAction && (path === item.path || (item.path !== '/' && path.startsWith(item.path!)));
          const targetPath = !user && item.path !== '/' && item.path !== '/blog' ? '/login' : item.path!;

          const content = (
            <>
              <Icon
                className={cn('h-4 w-4 stroke-[1.6]', isActive && 'stroke-[2.1]')}
                style={isActive ? { color: 'var(--theme-primary)' } : undefined}
              />
              <span
                className="text-[9px] font-semibold uppercase tracking-[0.16em]"
                style={isActive ? { color: 'var(--theme-ink)' } : undefined}
              >
                {item.label}
              </span>
            </>
          );

          if (item.isAction) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => handleAction(item)}
                className="flex flex-col items-center gap-1.5 min-w-[58px] text-[var(--theme-muted)]"
              >
                {content}
              </button>
            );
          }

          return (
            <Link
              key={item.path}
              to={targetPath}
              className={cn(
                'flex flex-col items-center gap-1.5 min-w-[58px]',
                isActive ? 'text-[var(--theme-ink)]' : 'text-[var(--theme-muted)]'
              )}
            >
              {content}
            </Link>
          );
        })}
      </nav>
    );
  }

  // =========================================================================
  // 5. JOYFUL SUNLIT CREAM BOTTOM BAR
  // =========================================================================
  if (layout === 'joyful') {
    return (
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-[60] bg-[var(--theme-bg,#FBF9F4)]/92 backdrop-blur-xl border-t border-dashed border-[var(--theme-border,#E6DFD1)] flex items-center justify-around h-[66px] px-2 pb-safe md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            !item.isAction &&
            (path === item.path || (item.path !== '/' && path.startsWith(item.path!)));
          const targetPath =
            !user && item.path !== '/' && item.path !== '/blog' ? '/login' : item.path!;

          const inner = (
            <div
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-full transition-all min-w-[56px]',
                isActive ? 'text-white shadow-sm' : 'text-[var(--theme-muted,#8A857C)]'
              )}
              style={isActive ? { backgroundColor: 'var(--theme-ink,#181816)' } : undefined}
            >
              <Icon className="h-4 w-4" />
              <span className="text-[10px] font-bold tracking-tight">{item.label}</span>
            </div>
          );

          if (item.isAction) {
            return (
              <button key={item.label} type="button" onClick={() => handleAction(item)}>
                {inner}
              </button>
            );
          }

          return (
            <Link key={item.path} to={targetPath}>
              {inner}
            </Link>
          );
        })}
      </nav>
    );
  }

  // =========================================================================
  // 6. VOYAGER MOBILE APP TAB BAR (CRISP BOTTOM UNDERLINE INDICATOR)
  // =========================================================================
  if (layout === 'voyager') {
    const voyagerItems = [
      { label: 'Home', path: '/', icon: HomeIcon },
      { label: 'Tours', path: '/tours', icon: Compass },
      { label: 'My Trips', path: '/track-booking', icon: Briefcase },
      { label: 'Chat', icon: MessageCircle, isAction: true },
      { label: 'Profile', path: '/customer/dashboard', icon: User, requiresAuth: true },
    ];

    return (
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-[60] bg-[var(--theme-card)] border-t border-[var(--theme-border)] shadow-[0_-4px_20px_rgba(15,23,42,0.05)] flex items-stretch justify-around h-[68px] px-2 pb-safe md:hidden"
      >
        {voyagerItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            !item.isAction &&
            (item.path === '/'
              ? path === '/'
              : path === item.path || path.startsWith(`${item.path}/`));
          const targetPath =
            item.requiresAuth && !user ? '/login' : item.path!;

          const inner = (
            <div className="relative flex flex-col items-center justify-center h-full w-full gap-1 pt-1 pb-2">
              <Icon
                className={cn(
                  'h-5 w-5 transition-colors',
                  isActive ? 'stroke-[2.2]' : 'stroke-[1.7]'
                )}
                style={
                  isActive
                    ? {
                        color: 'var(--theme-primary)',
                        fill: item.label === 'Home' ? 'var(--theme-primary)' : 'none',
                      }
                    : undefined
                }
              />
              <span
                className={cn(
                  'text-[10.5px] leading-none tracking-tight',
                  isActive ? 'font-bold' : 'font-medium'
                )}
                style={isActive ? { color: 'var(--theme-primary)' } : undefined}
              >
                {item.label}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'h-[2.5px] w-9 rounded-full mt-0.5 transition-opacity',
                  isActive ? 'opacity-100' : 'opacity-0'
                )}
                style={isActive ? { backgroundColor: 'var(--theme-primary)' } : undefined}
              />
            </div>
          );

          if (item.isAction) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => handleAction(item)}
                className="flex-1 min-w-[56px] text-[var(--theme-muted)] hover:text-[var(--theme-ink)] transition-colors"
              >
                {inner}
              </button>
            );
          }

          return (
            <Link
              key={item.label}
              to={targetPath}
              className={cn(
                'flex-1 min-w-[56px] transition-colors',
                isActive ? '' : 'text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
              )}
            >
              {inner}
            </Link>
          );
        })}
      </nav>
    );
  }

  // =========================================================================
  // 0. ORIGINAL DEFAULT MOBILE NAV (100% UNCHANGED)
  // =========================================================================
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-[60] bg-white border-t border-gray-100 flex items-center justify-around h-[72px] px-2 pb-safe md:hidden">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = !item.isAction && (path === item.path || (item.path !== '/' && path.startsWith(item.path!)));
        
        if (item.isAction) {
          return (
            <button
              key={item.label}
              onClick={() => handleAction(item)}
              className={cn(
                "flex flex-col items-center gap-1 min-w-[64px] transition-colors",
                "text-gray-500 hover:text-gray-700"
              )}
            >
              <div className="p-1.5 rounded-full transition-colors bg-transparent">
                <Icon className="h-5 w-5" />
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider">
                {item.label}
              </span>
            </button>
          );
        }

        // Redirect to login if guest and clicking protected route
        const targetPath = (!user && item.path !== '/' && item.path !== '/blog') ? '/login' : item.path!;
        
        return (
          <Link
            key={item.path}
            to={targetPath}
            className={cn(
              "flex flex-col items-center gap-1 min-w-[64px] transition-colors",
              isActive ? "text-primary" : "text-gray-500 hover:text-gray-700"
            )}
          >
            <div className={cn(
              "p-1.5 rounded-full transition-colors",
              isActive ? "bg-primary/10" : "bg-transparent"
            )}>
              <Icon className={cn("h-5 w-5", isActive && "fill-current")} />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
