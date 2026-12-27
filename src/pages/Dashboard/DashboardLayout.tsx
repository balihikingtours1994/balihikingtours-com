import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { 
  LayoutDashboard, 
  Briefcase, 
  Heart, 
  User, 
  LogOut,
  Compass,
  LifeBuoy
} from 'lucide-react';
import { auth, db } from '../../lib/convexDb';
import { onAuthStateChanged, signOut } from '../../lib/convexAuth';
import { doc, getDoc } from '../../lib/convexDb';
import { UserProfile } from '../../types';
import { cn } from '../../lib/utils';
import MobileNav from '../../components/MobileNav';
import Footer from '../../components/Footer';
import { useDashboardFont } from '../../hooks/useDashboardFont';
import { useSettings } from '../../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../../lib/brandDefaults';
import { formatPageTitle } from '../../lib/seoUtils';

export default function DashboardLayout() {
  useDashboardFont();
  const { settings } = useSettings();
  const location = useLocation();
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const routeTitleMap: Record<string, string> = {
    '/customer/dashboard': 'My Dashboard',
    '/customer/bookings': 'My Bookings',
    '/customer/wishlist': 'Saved Wishlist',
    '/customer/my-plans': 'My Trip Plans',
    '/customer/profile': 'Account Profile',
    '/customer/tickets': 'Support Desk',
  };
  const dashboardPageTitle = formatPageTitle(
    routeTitleMap[location.pathname] || 'My Account',
    siteName,
    settings?.pageTitleFormat
  );
  const dashboardHelmet = (
    <Helmet>
      <title>{dashboardPageTitle}</title>
      <meta property="og:site_name" content={siteName} />
    </Helmet>
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (authUser) => {
      if (authUser) {
        setUser(authUser);
        try {
          const docRef = doc(db, 'users', authUser.uid);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            setProfile(docSnap.data() as UserProfile);
          }
        } catch (err) {
          console.warn('Could not load user profile document:', err);
        }
      } else {
        navigate('/login', { state: { from: window.location } });
      }
      setLoading(false);
    });
    return unsubscribe;
  }, [navigate]);

  const handleLogout = async () => {
    await signOut(auth);
    navigate('/');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        {dashboardHelmet}
        <div className="animate-spin rounded-full h-7 w-7 border-2 border-[#E5E7EB] border-t-[#163326]" />
      </div>
    );
  }

  const menuItems = [
    { label: 'Overview', icon: LayoutDashboard, path: '/customer/dashboard' },
    { label: 'My Bookings', icon: Briefcase, path: '/customer/bookings' },
    { label: 'Saved Wishlist', icon: Heart, path: '/customer/wishlist' },
    { label: 'Trip Plans', icon: Compass, path: '/customer/my-plans' },
    { label: 'Account Profile', icon: User, path: '/customer/profile' },
    { label: 'Support Desk', icon: LifeBuoy, path: '/customer/tickets' },
  ];

  const displayName = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Guest Traveler';
  const userInitial = displayName.charAt(0).toUpperCase();

  return (
    <div className="admin-dashboard-shell min-h-screen bg-white text-[#15231C] flex">
      {dashboardHelmet}
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-[#E6DDD0] h-[calc(100vh-80px)] sticky top-[80px] shrink-0">
        <div className="h-full flex flex-col p-5">
          {/* Account Header Summary */}
          <div className="pb-5 mb-5 border-b border-[#E6DDD0] flex items-center gap-3">
            <div className="w-10 h-10 rounded-[8px] bg-[#163326] text-white flex items-center justify-center font-semibold text-sm shrink-0">
              {userInitial}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#15231C] truncate">{displayName}</p>
              <p className="text-xs text-[#5A6760] truncate">{user?.email}</p>
            </div>
          </div>

          <div className="mb-2 px-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7D8B83]">
              Guest Workspace
            </span>
          </div>

          <nav className="flex-1 space-y-1">
            {menuItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) => cn(
                  "flex items-center gap-3 px-3.5 py-2.5 rounded-[8px] text-sm font-medium transition-colors",
                  isActive 
                    ? "bg-[#163326] text-white font-semibold" 
                    : "text-[#5A6760] hover:bg-[#F3EDE2] hover:text-[#15231C]"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="pt-4 border-t border-[#E6DDD0]">
            <button
              onClick={handleLogout}
              className="flex items-center gap-3 px-3.5 py-2.5 w-full rounded-[8px] text-sm font-medium text-[#9E3B33] hover:bg-[#FDF2F2] transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Mobile Dashboard Sub-Header & Navigation */}
        <div className="lg:hidden bg-white border-b border-[#E6DDD0] flex flex-col w-full z-20">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-[8px] bg-[#163326] text-white flex items-center justify-center font-semibold text-xs shrink-0">
                {userInitial}
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-medium text-[#7D8B83] uppercase tracking-[0.06em] block">
                  Guest Account
                </span>
                <span className="text-xs font-semibold text-[#15231C] truncate block">
                  {displayName}
                </span>
              </div>
            </div>
            
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#5A6760] hover:text-[#9E3B33] hover:bg-[#FDF2F2] rounded-[8px] border border-[#E6DDD0] transition-colors"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>

          {/* Horizontal Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none px-4 py-2.5 bg-[#FAF7F2]/60 border-t border-[#E6DDD0]">
            {menuItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) => cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-medium transition-colors shrink-0 border whitespace-nowrap",
                    isActive 
                      ? "bg-[#163326] text-white border-[#163326] font-semibold" 
                      : "bg-white text-[#5A6760] border-[#E6DDD0] hover:bg-[#F3EDE2] hover:text-[#15231C]"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </div>

        {/* Content Viewport */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 pb-32 md:pb-12">
          <Outlet context={{ user, profile }} />
          <div className="mt-20">
            <Footer />
          </div>
        </main>

        {/* Mobile Bottom Bar */}
        <MobileNav />
      </div>
    </div>
  );
}
