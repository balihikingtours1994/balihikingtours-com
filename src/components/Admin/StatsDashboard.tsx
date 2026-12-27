import React, { useMemo } from 'react';
import { 
  TrendingUp, Users, DollarSign, Calendar, ArrowUpRight, ArrowDownRight, 
  Map, MapPin, Globe, ShoppingBag, Clock, CheckCircle2, PieChart as PieIcon
} from 'lucide-react';
import { 
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip
} from 'recharts';
import { formatPrice } from '../../lib/utils';

interface StatsDashboardProps {
  bookings: any[];
  tours: any[];
  users: any[];
  inquiries?: any[];
  role?: string;
}

const StatsDashboard = ({ bookings, tours, users, inquiries = [], role }: StatsDashboardProps) => {
  const isSupplier = role === 'supplier';
  const isAgent = role === 'agent';
  const isAdmin = role === 'admin' || role === 'superadmin';
  
  const totalRevenue = bookings
    .filter(b => (b.paymentStatus === 'paid' || b.status === 'confirmed') && b.status !== 'cancelled')
    .reduce((acc, curr) => acc + (isSupplier ? (curr.supplierEarnings || 0) : (curr.totalAmount || 0)), 0);
  
  const totalAgentEarnings = isAgent ? bookings
    .filter(b => (b.paymentStatus === 'paid' || b.status === 'confirmed') && b.status !== 'cancelled')
    .reduce((acc, curr) => acc + (curr.agentDiscount || 0), 0) : 0;

  const confirmedCount = bookings.filter(b => b.status === 'confirmed').length;
  const pendingCount = bookings.filter(b => b.status === 'pending').length;
  const newInquiriesCount = inquiries.filter(i => i.status === 'new').length;
  const activeToursCount = tours.filter(t => t.status === 'active' || t.status === 'published').length;

  const stats = [
    { 
      label: isSupplier ? 'Supplier Revenue' : isAgent ? 'Partner Earnings' : 'Gross Revenue', 
      value: formatPrice(isAgent ? totalAgentEarnings : totalRevenue), 
      icon: DollarSign, 
      trend: '+12.5%', 
      isUp: true,
      description: 'Processed & confirmed reservations'
    },
    { 
      label: isAgent ? 'Total Bookings' : 'Confirmed Bookings', 
      value: isAgent ? bookings.length.toString() : confirmedCount.toString(), 
      icon: Calendar, 
      trend: '+8.2%', 
      isUp: true,
      description: 'Locked departure dates'
    },
    { 
      label: isAdmin ? 'Open Inquiries' : 'Pending Approval', 
      value: isAdmin ? newInquiriesCount.toString() : pendingCount.toString(), 
      icon: isAdmin ? MapPin : Clock, 
      trend: isAdmin ? (newInquiriesCount > 0 ? 'Active' : 'Clear') : 'Queue', 
      isUp: true,
      description: 'Awaiting operations review'
    },
    { 
      label: isSupplier ? 'Published Tours' : isAgent ? 'Booking Volume' : 'Registered Guests', 
      value: isSupplier 
        ? activeToursCount.toString() 
        : isAgent 
          ? formatPrice(totalRevenue)
          : users.length.toString(), 
      icon: isSupplier ? Map : isAgent ? TrendingUp : Users, 
      trend: '+5.1%', 
      isUp: true,
      description: isSupplier ? 'Active in catalog' : isAgent ? 'Gross booking volume' : 'Customer accounts'
    },
  ];

  const parsedBookings = useMemo(() => {
    return bookings.map(b => {
      let bookingDate = new Date();
      if (b.createdAt) {
        if (typeof b.createdAt.toDate === 'function') {
          bookingDate = b.createdAt.toDate();
        } else if (b.createdAt.seconds) {
          bookingDate = new Date(b.createdAt.seconds * 1000);
        } else if (typeof b.createdAt === 'string') {
          bookingDate = new Date(b.createdAt);
        } else if (b.createdAt instanceof Date) {
          bookingDate = b.createdAt;
        }
      } else if (b.date) {
        bookingDate = new Date(b.date);
      }
      return {
        ...b,
        parsedDate: bookingDate
      };
    });
  }, [bookings]);

  const chartData = useMemo(() => {
    const data: Record<string, { revenue: number; bookingsCount: number }> = {};
    
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      data[key] = { revenue: 0, bookingsCount: 0 };
    }

    parsedBookings.forEach(b => {
      const isConfirmedOrPaid = (b.paymentStatus === 'paid' || b.status === 'confirmed') && b.status !== 'cancelled';
      const key = b.parsedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      
      if (data[key] !== undefined) {
        if (isConfirmedOrPaid) {
          const rev = isSupplier ? (b.supplierEarnings || 0) : isAgent ? (b.agentDiscount || 0) : (b.totalAmount || 0);
          data[key].revenue += rev;
        }
        if (b.status !== 'cancelled') {
          data[key].bookingsCount += 1;
        }
      }
    });

    return Object.entries(data).map(([name, val]) => ({
      name,
      revenue: val.revenue,
      bookings: val.bookingsCount
    }));
  }, [parsedBookings, isSupplier, isAgent]);

  const leaderBoardTours = useMemo(() => {
    const tourCounts: Record<string, { title: string; count: number; revenue: number }> = {};
    
    parsedBookings.forEach(b => {
      if (b.status === 'cancelled') return;
      const id = b.tourId || 'custom_itinerary';
      const title = b.tourTitle || b.packageName || 'Private Custom Itinerary';
      
      if (!tourCounts[id]) {
        tourCounts[id] = { title, count: 0, revenue: 0 };
      }
      tourCounts[id].count += 1;
      const rev = isSupplier ? (b.supplierEarnings || 0) : isAgent ? (b.agentDiscount || 0) : (b.totalAmount || 0);
      tourCounts[id].revenue += rev;
    });

    return Object.values(tourCounts)
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }, [parsedBookings, isSupplier, isAgent]);

  const channelData = useMemo(() => {
    const channels: Record<string, number> = {};
    parsedBookings.forEach(b => {
      if (b.status === 'cancelled') return;
      const source = b.bookingSource || 'Direct Website';
      channels[source] = (channels[source] || 0) + 1;
    });

    const total = Object.values(channels).reduce((a, b) => a + b, 0) || 1;
    const colors = ['#163326', '#B86B1E', '#2B5B44', '#7D8B83'];

    return Object.entries(channels)
      .map(([name, value], index) => ({
        name,
        value,
        color: colors[index % colors.length],
        percentage: Math.round((value / total) * 100)
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 4);
  }, [parsedBookings]);

  const recentBookings = useMemo(() => {
    return [...parsedBookings]
      .sort((a, b) => b.parsedDate.getTime() - a.parsedDate.getTime())
      .slice(0, 5);
  }, [parsedBookings]);

  return (
    <div className="space-y-6 text-left">
      {/* 1. KPI Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="p-4 sm:p-5 bg-white rounded-[10px] border border-[#E6DDD0] flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326]">
                  <stat.icon className="h-4 w-4" />
                </div>
                <div className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-[6px] border tabular-nums ${
                  stat.isUp
                    ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]'
                    : 'bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]'
                }`}>
                  {stat.isUp ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                  <span>{stat.trend}</span>
                </div>
              </div>
              
              <p className="text-xs font-medium text-[#5A6760] mb-1">{stat.label}</p>
              <p className="text-xl sm:text-2xl font-bold text-[#15231C] tracking-tight leading-none tabular-nums">
                {stat.value}
              </p>
            </div>
            <p className="text-[11px] text-[#7D8B83] border-t border-[#E6DDD0] pt-2">
              {stat.description}
            </p>
          </div>
        ))}
      </div>

      {/* 2. Primary Chart & Channel Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: 7-Day Revenue & Bookings Trend */}
        <div className="lg:col-span-2 bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="font-bold text-[#15231C] text-base flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#163326]" />
                <span>7-Day Revenue & Reservation Volume</span>
              </h3>
              <p className="text-xs text-[#5A6760] mt-0.5">Daily confirmed revenue and booking count</p>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-xs text-[#5A6760] font-medium">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#163326]" />
                Revenue
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#B86B1E]" />
                Bookings
              </span>
            </div>
          </div>

          <div className="h-60 sm:h-68 w-full">
            {bookings.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[#7D8B83] gap-1.5">
                <TrendingUp className="h-7 w-7 stroke-1.5" />
                <span className="text-xs font-semibold text-[#15231C]">No bookings recorded in the last 7 days</span>
                <span className="text-xs text-[#5A6760]">Confirmed tour reservations will populate this chart.</span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#163326" stopOpacity={0.18}/>
                      <stop offset="95%" stopColor="#163326" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#B86B1E" stopOpacity={0.18}/>
                      <stop offset="95%" stopColor="#B86B1E" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis 
                    dataKey="name" 
                    tickLine={false} 
                    axisLine={false} 
                    tick={{ fontSize: 11, fontWeight: 500, fill: '#7D8B83', fontFamily: '"Google Sans", sans-serif' }} 
                  />
                  <YAxis 
                    tickLine={false} 
                    axisLine={false} 
                    allowDecimals={false}
                    tick={{ fontSize: 11, fontWeight: 500, fill: '#7D8B83', fontFamily: '"Google Sans", sans-serif' }} 
                  />
                  <Tooltip
                    formatter={(value: any, name: string) => {
                      if (name === 'Revenue') return [formatPrice(value as number), 'Revenue'];
                      return [value, 'Bookings'];
                    }}
                    contentStyle={{ 
                      backgroundColor: '#FFFFFF', 
                      borderRadius: '8px', 
                      border: '1px solid #E6DDD0', 
                      fontSize: '12px',
                      fontFamily: '"Google Sans", sans-serif',
                      textAlign: 'left'
                    }} 
                  />
                  <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#163326" strokeWidth={2} fillOpacity={1} fill="url(#colorRevenue)" />
                  <Area type="monotone" dataKey="bookings" name="Bookings" stroke="#B86B1E" strokeWidth={2} fillOpacity={1} fill="url(#colorCount)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Right: Booking Channels Distribution */}
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-[#15231C] text-base flex items-center gap-2 mb-0.5">
              <PieIcon className="h-4 w-4 text-[#163326]" />
              <span>Booking Channels</span>
            </h3>
            <p className="text-xs text-[#5A6760] mb-5">Distribution across direct & partner sources</p>

            {channelData.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-6 text-[#7D8B83] h-40">
                <Globe className="h-6 w-6 stroke-1.5 mb-2" />
                <span className="text-xs font-medium">No channel data yet</span>
              </div>
            ) : (
              <div className="space-y-4 tabular-nums">
                {channelData.map(ch => (
                  <div key={ch.name} className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 max-w-[70%]">
                      <div className="h-2.5 w-2.5 rounded-[3px] shrink-0" style={{ backgroundColor: ch.color }} />
                      <div className="min-w-0">
                        <span className="font-semibold text-xs sm:text-sm text-[#15231C] block truncate">{ch.name}</span>
                        <span className="text-[11px] text-[#7D8B83] block">{ch.value} bookings</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-bold text-[#15231C] text-sm">{ch.percentage}%</span>
                      <div className="w-16 h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden mt-1">
                        <div className="h-full rounded-[4px]" style={{ width: `${ch.percentage}%`, backgroundColor: ch.color }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#E6DDD0] flex items-center justify-between mt-6 text-xs text-[#7D8B83]">
            <span>Source Attribution</span>
            <span className="font-semibold text-[#163326]">Live Sync</span>
          </div>
        </div>
      </div>

      {/* 3. Leaderboard & Recent Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Tours Leaderboard */}
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6">
          <h3 className="font-bold text-[#15231C] text-base flex items-center gap-2 mb-0.5">
            <ShoppingBag className="h-4 w-4 text-[#163326]" />
            <span>Top Performing Experiences</span>
          </h3>
          <p className="text-xs text-[#5A6760] mb-5">Experiences ranked by reservation count and revenue</p>

          {leaderBoardTours.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-[#7D8B83]">
              <Map className="h-7 w-7 stroke-1.5 mb-2" />
              <p className="text-xs font-medium">No tour reservations logged yet</p>
            </div>
          ) : (
            <div className="space-y-4 tabular-nums">
              {leaderBoardTours.map((t, idx) => {
                const maxCount = leaderBoardTours[0]?.count || 1;
                const ratio = Math.round((t.count / maxCount) * 100);
                
                return (
                  <div key={idx} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-[6px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] font-bold flex items-center justify-center text-[11px] shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-[#15231C] font-semibold truncate text-xs sm:text-sm">{t.title}</span>
                      </div>
                      <span className="font-semibold text-[#5A6760] shrink-0">
                        {t.count} bookings ({formatPrice(t.revenue)})
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden">
                      <div className="h-full bg-[#163326] rounded-[4px]" style={{ width: `${ratio}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Bookings Stream */}
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5 sm:p-6">
          <h3 className="font-bold text-[#15231C] text-base flex items-center gap-2 mb-0.5">
            <Clock className="h-4 w-4 text-[#163326]" />
            <span>Recent Reservations</span>
          </h3>
          <p className="text-xs text-[#5A6760] mb-5">Latest incoming bookings and status updates</p>

          {recentBookings.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-[#7D8B83]">
              <CheckCircle2 className="h-7 w-7 stroke-1.5 mb-2" />
              <p className="text-xs font-medium">No recent reservations</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E6DDD0]">
              {recentBookings.map((b, idx) => {
                const isConfirmed = b.status === 'confirmed';
                const isPending = b.status === 'pending';
                const isCancelled = b.status === 'cancelled';
                
                return (
                  <div key={b.id || idx} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#15231C] truncate">
                        {b.customerData?.fullName || 'Guest Traveler'}
                      </p>
                      <p className="text-xs text-[#5A6760] truncate mt-0.5">
                        {b.tourTitle || b.packageName || 'Private Bali Tour'}
                      </p>
                      <p className="text-[11px] text-[#7D8B83] tabular-nums mt-0.5">
                        {b.parsedDate.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} • {b.bookingSource || 'Direct'}
                      </p>
                    </div>

                    <div className="text-right flex flex-col items-end gap-1 shrink-0 tabular-nums">
                      <span className="text-xs font-bold text-[#15231C]">
                        {formatPrice(isSupplier ? (b.supplierEarnings || 0) : isAgent ? (b.agentDiscount || 0) : (b.totalAmount || 0))}
                      </span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-[6px] border ${
                        isConfirmed ? 'text-[#1F5E3B] bg-[#E9F5EE] border-[#C4E2D0]' :
                        isPending ? 'text-[#B86B1E] bg-[#FBF3E8] border-[#EAD3B5]' :
                        isCancelled ? 'text-[#9E3B33] bg-[#FDF2F2] border-[#F2D5D3]' : 'text-[#5A6760] bg-[#FAF7F2] border-[#E6DDD0]'
                      }`}>
                        {b.status === 'review_required' ? 'Review Needed' : b.status || 'Received'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StatsDashboard;
