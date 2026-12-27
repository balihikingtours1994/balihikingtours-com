import React, { useState, useEffect } from 'react';
import { useOutletContext, Link } from 'react-router-dom';
import { 
  Briefcase, 
  Calendar, 
  CheckCircle2, 
  TrendingUp, 
  ArrowRight,
  Clock,
  Compass,
  Heart,
  LifeBuoy,
  MapPin
} from 'lucide-react';
import { collection, query, where, getDocs } from '../../lib/convexDb';
import { db } from '../../lib/convexDb';
import { Booking, UserProfile } from '../../types';
import { cn, formatPrice } from '../../lib/utils';

export default function Overview() {
  const { user, profile } = useOutletContext<{ user: any; profile: UserProfile }>();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    upcoming: 0,
    completed: 0,
    totalSpent: 0
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      if (!user) return;
      
      try {
        setLoading(true);
        const qUser = query(
          collection(db, 'bookings'),
          where('userId', '==', user.uid)
        );
        
        const normalizedEmail = user.email?.toLowerCase();
        const rawEmail = user.email;

        const queries = [
          getDocs(qUser),
          getDocs(query(collection(db, 'bookings'), where('customerData.email', '==', normalizedEmail)))
        ];

        if (rawEmail && rawEmail !== normalizedEmail) {
          queries.push(getDocs(query(collection(db, 'bookings'), where('customerData.email', '==', rawEmail))));
        }

        if (normalizedEmail && normalizedEmail.includes('@')) {
          const parts = normalizedEmail.split('@');
          const capitalized = parts[0].charAt(0).toUpperCase() + parts[0].slice(1) + '@' + parts[1];
          if (capitalized !== normalizedEmail && capitalized !== rawEmail) {
            queries.push(getDocs(query(collection(db, 'bookings'), where('customerData.email', '==', capitalized))));
          }
        }

        const snapshots = await Promise.all(queries);
        
        let allBookings: Booking[] = [];
        snapshots.forEach(snap => {
          const docs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Booking));
          allBookings = [...allBookings, ...docs];
        });
        
        const combinedMap = new Map<string, Booking>();
        allBookings.forEach(b => {
          combinedMap.set(b.id, b);
        });
        const bookingData = Array.from(combinedMap.values());
        
        bookingData.sort((a, b) => {
          const dateA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
          const dateB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          return dateB - dateA;
        });

        setBookings(bookingData);

        const now = new Date();
        const statsObj = bookingData.reduce((acc, curr) => {
          acc.total++;
          if (curr.status === 'confirmed') {
            const bookingDate = new Date(curr.date);
            if (bookingDate >= now) acc.upcoming++;
            else acc.completed++;
          }
          acc.totalSpent += curr.totalAmount || 0;
          return acc;
        }, { total: 0, upcoming: 0, completed: 0, totalSpent: 0 });

        setStats(statsObj);
      } catch (err) {
        console.error("Error fetching overview data:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [user]);

  const firstName =
    profile?.displayName?.split(' ')[0] ||
    user?.displayName?.split(' ')[0] ||
    user?.email?.split('@')[0] ||
    'Traveler';

  const cards = [
    { label: 'Total Bookings', value: stats.total.toString(), sublabel: 'All reservations', icon: Briefcase },
    { label: 'Upcoming Journeys', value: stats.upcoming.toString(), sublabel: 'Confirmed departures', icon: Calendar },
    { label: 'Completed Trips', value: stats.completed.toString(), sublabel: 'Past experiences', icon: CheckCircle2 },
    { label: 'Total Invested', value: formatPrice(stats.totalSpent), sublabel: 'Confirmed value', icon: TrendingUp },
  ];

  const upcomingBookings = bookings
    .filter(b => b.status === 'confirmed' && new Date(b.date) >= new Date())
    .slice(0, 4);

  const quickLinks = [
    {
      title: 'Explore Private Bali Tours',
      description: 'Browse curated cultural, highland, and coastal itineraries.',
      to: '/tours',
      icon: MapPin
    },
    {
      title: 'Custom Itinerary Planner',
      description: 'Design a tailored day-by-day Bali schedule for your group.',
      to: '/planner',
      icon: Compass
    },
    {
      title: 'Saved Wishlist',
      description: `${profile?.wishlist?.length || 0} saved experiences ready to compare.`,
      to: '/customer/wishlist',
      icon: Heart
    },
    {
      title: 'Guest Support Desk',
      description: 'Reach our local operations team for pickup or schedule changes.',
      to: '/customer/tickets',
      icon: LifeBuoy
    }
  ];

  return (
    <div className="space-y-6 md:space-y-8 max-w-6xl">
      {/* Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E6DDD0]">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
            Traveler Overview
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
            Welcome back, {firstName}
          </h1>
          <p className="text-xs md:text-sm text-[#5A6760] mt-1">
            Review your upcoming departures, vouchers, and saved Bali itineraries.
          </p>
        </div>
        <Link
          to="/tours"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#163326] text-white rounded-[8px] text-xs font-semibold hover:bg-[#1E4433] transition-colors shrink-0 self-start sm:self-auto"
        >
          <span>Browse Experiences</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 md:gap-5">
        {cards.map((card) => (
          <div
            key={card.label}
            className="bg-white p-4 md:p-5 rounded-[10px] border border-[#E6DDD0] flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5A6760]">{card.label}</span>
              <div className="w-8 h-8 rounded-[8px] bg-[#F3EDE2] text-[#163326] flex items-center justify-center shrink-0">
                <card.icon className="h-4 w-4" />
              </div>
            </div>
            <div>
              <p className="text-xl md:text-2xl font-bold text-[#15231C] tabular-nums tracking-tight leading-none">
                {card.value}
              </p>
              <p className="text-[11px] text-[#7D8B83] mt-1.5">{card.sublabel}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Upcoming Trips Table / List */}
        <div className="lg:col-span-7 bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#E6DDD0] flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#15231C]">Upcoming Departures</h2>
              <p className="text-xs text-[#5A6760] mt-0.5">Confirmed reservations sorted by date</p>
            </div>
            <Link
              to="/customer/bookings"
              className="text-xs font-semibold text-[#163326] hover:text-[#B86B1E] flex items-center gap-1.5 transition-colors"
            >
              <span>All bookings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="p-5 flex-1">
            {loading ? (
              <div className="py-12 flex justify-center">
                <div className="animate-spin rounded-full h-7 w-7 border-2 border-[#E6DDD0] border-t-[#163326]" />
              </div>
            ) : upcomingBookings.length > 0 ? (
              <div className="divide-y divide-[#E6DDD0]">
                {upcomingBookings.map((booking) => {
                  const bookingDate = new Date(booking.date);
                  return (
                    <div
                      key={booking.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex items-center gap-4 justify-between"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="h-12 w-12 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex flex-col items-center justify-center text-[#163326] shrink-0 tabular-nums">
                          <span className="text-sm font-bold leading-none">
                            {bookingDate.getDate()}
                          </span>
                          <span className="text-[10px] font-medium text-[#5A6760] uppercase mt-0.5">
                            {bookingDate.toLocaleString('default', { month: 'short' })}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-[#15231C] truncate">
                            {booking.tourTitle}
                          </h3>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-[#5A6760] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3 text-[#7D8B83]" />
                              {booking.time || '08:00 AM'}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[#1F5E3B] font-medium">
                              <CheckCircle2 className="h-3 w-3" />
                              Confirmed
                            </span>
                          </div>
                        </div>
                      </div>

                      <Link
                        to="/customer/bookings"
                        className="px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] text-xs font-medium text-[#15231C] hover:bg-[#FAF7F2] transition-colors shrink-0"
                      >
                        Manage
                      </Link>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-12 text-center">
                <div className="w-12 h-12 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center mx-auto mb-3 text-[#7D8B83]">
                  <Calendar className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-[#15231C]">No upcoming reservations</h3>
                <p className="text-xs text-[#5A6760] mt-1 mb-5 max-w-xs mx-auto">
                  When you book a private Bali tour or day experience, your itinerary and voucher will appear here.
                </p>
                <Link
                  to="/tours"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors"
                >
                  <span>Explore Tours</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Quick Concierge & Actions */}
        <div className="lg:col-span-5 bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#E6DDD0]">
            <h2 className="text-base font-bold text-[#15231C]">Concierge & Planning</h2>
            <p className="text-xs text-[#5A6760] mt-0.5">Direct tools for your Bali itinerary</p>
          </div>

          <div className="p-4 divide-y divide-[#E6DDD0]">
            {quickLinks.map((item) => (
              <Link
                key={item.title}
                to={item.to}
                className="py-3 first:pt-1 last:pb-1 flex items-start gap-3.5 group"
              >
                <div className="w-9 h-9 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] group-hover:bg-[#163326] group-hover:text-white group-hover:border-[#163326] flex items-center justify-center shrink-0 transition-colors mt-0.5">
                  <item.icon className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#15231C] group-hover:text-[#163326] transition-colors">
                      {item.title}
                    </h3>
                    <ArrowRight className="h-3.5 w-3.5 text-[#7D8B83] group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </div>
                  <p className="text-xs text-[#5A6760] mt-0.5 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
