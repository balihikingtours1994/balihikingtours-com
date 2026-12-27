import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../../lib/convexDb';
import { collection, query, where, onSnapshot, getDocs } from '../../lib/convexDb';
import { Booking, UserProfile } from '../../types';
import * as Icons from 'lucide-react';
import { cn, formatPrice } from '../../lib/utils';
import { 
  format, 
  startOfDay, 
  endOfDay, 
  startOfWeek, 
  endOfWeek, 
  startOfMonth, 
  endOfMonth, 
  startOfYear, 
  endOfYear,
  subDays,
  subWeeks,
  subMonths,
  subYears,
  addDays,
  addWeeks,
  addMonths,
  addYears,
  isWithinInterval
} from '../../lib/dateUtils';

interface BookingReportsProps {
  currentUserProfile: UserProfile | null;
}

type Period = 'daily' | 'weekly' | 'monthly' | 'annually';

export default function BookingReports({ currentUserProfile }: BookingReportsProps) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [suppliers, setSuppliers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<Period>('monthly');
  const [referenceDate, setReferenceDate] = useState<Date>(new Date());
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('all');

  const isAdmin = currentUserProfile?.role === 'admin' || currentUserProfile?.role === 'superadmin';
  const isSupplier = currentUserProfile?.role === 'supplier';

  useEffect(() => {
    let q = query(collection(db, 'bookings'), where('status', '==', 'confirmed'));
    
    if (isSupplier) {
      q = query(collection(db, 'bookings'), 
        where('status', '==', 'confirmed'),
        where('supplierId', '==', currentUserProfile.uid)
      );
    }

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const bookingsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Booking[];
      setBookings(bookingsData);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [currentUserProfile, isSupplier]);

  useEffect(() => {
    if (isAdmin) {
      const fetchSuppliers = async () => {
        const q = query(collection(db, 'users'), where('role', '==', 'supplier'));
        const snapshot = await getDocs(q);
        const suppliersData = snapshot.docs.map(doc => ({
          uid: doc.id,
          ...doc.data()
        })) as UserProfile[];
        setSuppliers(suppliersData);
      };
      fetchSuppliers();
    }
  }, [isAdmin]);

  const navigatePeriod = (direction: 'prev' | 'next') => {
    switch (period) {
      case 'daily':
        setReferenceDate(prev => direction === 'prev' ? subDays(prev, 1) : addDays(prev, 1));
        break;
      case 'weekly':
        setReferenceDate(prev => direction === 'prev' ? subWeeks(prev, 1) : addWeeks(prev, 1));
        break;
      case 'monthly':
        setReferenceDate(prev => direction === 'prev' ? subMonths(prev, 1) : addMonths(prev, 1));
        break;
      case 'annually':
        setReferenceDate(prev => direction === 'prev' ? subYears(prev, 1) : addYears(prev, 1));
        break;
    }
  };

  const filteredBookings = useMemo(() => {
    let filtered = bookings;

    if (isAdmin && selectedSupplierId !== 'all') {
      filtered = filtered.filter(b => b.supplierId === selectedSupplierId);
    }

    let start: Date;
    let end: Date;

    switch (period) {
      case 'daily':
        start = startOfDay(referenceDate);
        end = endOfDay(referenceDate);
        break;
      case 'weekly':
        start = startOfWeek(referenceDate);
        end = endOfWeek(referenceDate);
        break;
      case 'monthly':
        start = startOfMonth(referenceDate);
        end = endOfMonth(referenceDate);
        break;
      case 'annually':
        start = startOfYear(referenceDate);
        end = endOfYear(referenceDate);
        break;
      default:
        start = startOfMonth(referenceDate);
        end = endOfMonth(referenceDate);
    }

    return filtered.filter(b => {
      const bookingDate = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt);
      return isWithinInterval(bookingDate, { start, end });
    });
  }, [bookings, period, selectedSupplierId, isAdmin, referenceDate]);

  const periodLabel = useMemo(() => {
    switch (period) {
      case 'daily':
        return format(referenceDate, 'EEEE, dd MMM yyyy');
      case 'weekly':
        return `${format(startOfWeek(referenceDate), 'dd MMM')} – ${format(endOfWeek(referenceDate), 'dd MMM yyyy')}`;
      case 'monthly':
        return format(referenceDate, 'MMMM yyyy');
      case 'annually':
        return format(referenceDate, 'yyyy');
    }
  }, [period, referenceDate]);

  const stats = useMemo(() => {
    return filteredBookings.reduce((acc, b) => {
      acc.totalBookingValue += b.totalAmount || 0;
      acc.totalCommission += b.merchantFee || 0;
      acc.totalNetEarnings += b.supplierEarnings || 0;
      acc.totalBookings += 1;
      return acc;
    }, {
      totalBookingValue: 0,
      totalCommission: 0,
      totalNetEarnings: 0,
      totalBookings: 0
    });
  }, [filteredBookings]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-20">
        <Icons.Loader2 className="h-7 w-7 animate-spin text-[#163326]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 text-[#15231C]">
      {/* Header & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#15231C] tracking-tight">Booking Reports</h2>
          <p className="text-sm text-[#64756B]">Analyze confirmed booking volume, commissions, and net supplier earnings.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Period Navigation */}
          <div className="flex items-center bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
            <button
              onClick={() => navigatePeriod('prev')}
              className="p-1.5 hover:bg-white rounded-[6px] transition-colors text-[#64756B] hover:text-[#15231C]"
            >
              <Icons.ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-3 text-xs font-semibold text-[#15231C] min-w-[145px] text-center tabular-nums">
              {periodLabel}
            </span>
            <button
              onClick={() => navigatePeriod('next')}
              className="p-1.5 hover:bg-white rounded-[6px] transition-colors text-[#64756B] hover:text-[#15231C]"
            >
              <Icons.ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            onClick={() => setReferenceDate(new Date())}
            className="px-3.5 py-2 bg-white border border-[#E6DDD0] rounded-[8px] text-xs font-semibold text-[#15231C] hover:bg-[#FAF7F2] transition-colors"
          >
            Today
          </button>

          {/* Period Filter */}
          <div className="flex bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
            {(['daily', 'weekly', 'monthly', 'annually'] as Period[]).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={cn(
                  "px-3 py-1.5 rounded-[6px] text-xs font-semibold capitalize transition-colors",
                  period === p ? "bg-[#163326] text-white" : "text-[#64756B] hover:text-[#15231C]"
                )}
              >
                {p}
              </button>
            ))}
          </div>

          {/* Supplier Filter (Admin Only) */}
          {isAdmin && (
            <select
              value={selectedSupplierId}
              onChange={(e) => setSelectedSupplierId(e.target.value)}
              className="bg-white border border-[#E6DDD0] rounded-[8px] px-3.5 py-2 text-xs font-medium text-[#15231C] focus:border-[#163326] outline-none"
            >
              <option value="all">All Suppliers</option>
              {suppliers.map(s => (
                <option key={s.uid} value={s.uid}>{s.companyName || s.displayName || s.email}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64756B]">Total Bookings</span>
            <Icons.ShoppingBag className="h-4 w-4 text-[#64756B]" />
          </div>
          <p className="text-2xl font-bold text-[#15231C] tabular-nums">{stats.totalBookings}</p>
        </div>

        <div className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64756B]">Gross Booking Value</span>
            <Icons.DollarSign className="h-4 w-4 text-[#163326]" />
          </div>
          <p className="text-2xl font-bold text-[#15231C] tabular-nums">{formatPrice(stats.totalBookingValue)}</p>
        </div>

        <div className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64756B]">Platform Commission</span>
            <Icons.Percent className="h-4 w-4 text-[#B86B1E]" />
          </div>
          <p className="text-2xl font-bold text-[#B86B1E] tabular-nums">{formatPrice(stats.totalCommission)}</p>
        </div>

        <div className="bg-white p-5 rounded-[10px] border border-[#E6DDD0] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64756B]">Net Supplier Earnings</span>
            <Icons.Wallet className="h-4 w-4 text-[#1F5E3B]" />
          </div>
          <p className="text-2xl font-bold text-[#163326] tabular-nums">{formatPrice(stats.totalNetEarnings)}</p>
        </div>
      </div>

      {/* Bookings Table */}
      <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6DDD0] flex items-center justify-between">
          <h3 className="font-bold text-[#15231C] text-sm">Confirmed Bookings in Period</h3>
          <span className="px-2.5 py-1 bg-[#FAF7F2] border border-[#E6DDD0] text-[#64756B] rounded-[6px] text-xs font-medium tabular-nums">
            {filteredBookings.length} {filteredBookings.length === 1 ? 'Record' : 'Records'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
                <th className="px-5 py-3.5 font-semibold text-[#64756B]">Date / Reference</th>
                <th className="px-5 py-3.5 font-semibold text-[#64756B]">Tour & Customer</th>
                {isAdmin && <th className="px-5 py-3.5 font-semibold text-[#64756B]">Supplier</th>}
                <th className="px-5 py-3.5 font-semibold text-[#64756B] text-right">Gross Value</th>
                <th className="px-5 py-3.5 font-semibold text-[#64756B] text-right">Commission</th>
                <th className="px-5 py-3.5 font-semibold text-[#64756B] text-right">Net Earnings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/70">
              {filteredBookings.length > 0 ? filteredBookings.map((b) => (
                <tr key={b.id} className="hover:bg-[#FAF7F2]/70 transition-colors">
                  <td className="px-5 py-3.5 tabular-nums">
                    <p className="text-xs font-semibold text-[#15231C]">{format(b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt), 'dd MMM yyyy')}</p>
                    <p className="text-[11px] font-mono text-[#64756B]">#{b.id.slice(-8).toUpperCase()}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="text-xs font-semibold text-[#15231C] line-clamp-1">{b.tourTitle}</p>
                    <p className="text-xs text-[#64756B]">{b.customerData?.fullName}</p>
                  </td>
                  {isAdmin && (
                    <td className="px-5 py-3.5">
                      <span className="px-2.5 py-1 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] rounded-[6px] text-xs font-medium">
                        {(() => {
                          if (!b.supplierId || b.supplierId === 'admin') return 'Platform';
                          const supplier = suppliers.find(s => s.uid === b.supplierId);
                          if (supplier) return supplier.companyName || supplier.displayName || 'Supplier';
                          return b.supplierId?.slice(0, 8) || 'Platform';
                        })()}
                      </span>
                    </td>
                  )}
                  <td className="px-5 py-3.5 text-right tabular-nums">
                    <p className="text-xs font-semibold text-[#15231C]">{formatPrice(b.totalAmount)}</p>
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums">
                    <p className="text-xs font-semibold text-[#B86B1E]">{formatPrice(b.merchantFee || 0)}</p>
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums">
                    <p className="text-xs font-bold text-[#163326]">{formatPrice(b.supplierEarnings || 0)}</p>
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="px-5 py-16 text-center text-[#64756B] text-sm">
                    No confirmed bookings found for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
