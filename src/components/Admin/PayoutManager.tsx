import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../../lib/convexDb';
import { collection, query, where, onSnapshot, getDocs, doc, updateDoc, writeBatch, serverTimestamp, getDoc, orderBy } from '../../lib/convexDb';
import { Booking, UserProfile, Payout, PayoutMethod } from '../../types';
import * as Icons from 'lucide-react';
import { cn, formatPrice } from '../../lib/utils';
import { format, isBefore, parseISO, addDays } from '../../lib/dateUtils';
import { motion, AnimatePresence } from 'motion/react';

interface PayoutManagerProps {
  currentUserProfile: UserProfile | null;
}

type PayoutTab = 'queue' | 'history' | 'settings';

export default function PayoutManager({ currentUserProfile }: PayoutManagerProps) {
  const [activeTab, setActiveTab] = useState<PayoutTab>('queue');
  const [pendingBookings, setPendingBookings] = useState<Booking[]>([]);
  const [payoutHistory, setPayoutHistory] = useState<Payout[]>([]);
  const [suppliers, setSuppliers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);

  const isAdmin = currentUserProfile?.role === 'admin' || currentUserProfile?.role === 'superadmin';
  const isSupplier = currentUserProfile?.role === 'supplier';

  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>(currentUserProfile?.payoutMethod || {
    type: 'bank_transfer',
    bankName: '',
    accountNumber: '',
    accountHolder: ''
  });

  useEffect(() => {
    const q = query(collection(db, 'bookings'));

    const unsubscribeBookings = onSnapshot(q, (snapshot) => {
      const allPending = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Booking[];
      
      const now = new Date();
      allPending.forEach(async (b) => {
        if (b.status === 'confirmed') {
          try {
            const tourDate = parseISO(b.date);
            const completionDate = addDays(tourDate, 1);
            if (isBefore(completionDate, now)) {
              await updateDoc(doc(db, 'bookings', b.id), {
                status: 'completed',
                updatedAt: serverTimestamp()
              });
            }
          } catch (e) {}
        }
      });

      const unpaid = allPending.filter(b => b.payoutStatus !== 'paid');

      if (isSupplier) {
        setPendingBookings(unpaid.filter(b => b.supplierId === currentUserProfile.uid));
      } else {
        setPendingBookings(unpaid);
      }
      setLoading(false);
    }, (error) => {
      console.error("Error fetching bookings for payout:", error);
      setLoading(false);
    });

    let payoutQ = query(collection(db, 'payouts'), orderBy('createdAt', 'desc'));
    if (isSupplier) {
      payoutQ = query(collection(db, 'payouts'), where('supplierId', '==', currentUserProfile.uid), orderBy('createdAt', 'desc'));
    }

    const unsubscribePayouts = onSnapshot(payoutQ, (snapshot) => {
      const history = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Payout[];
      setPayoutHistory(history);
    });

    if (isAdmin) {
      const fetchSuppliers = async () => {
        const q = query(collection(db, 'users'), where('role', '==', 'supplier'));
        const snap = await getDocs(q);
        setSuppliers(snap.docs.map(doc => ({ uid: doc.id, ...doc.data() })) as UserProfile[]);
      };
      fetchSuppliers();
    }

    return () => {
      unsubscribeBookings();
      unsubscribePayouts();
    };
  }, [currentUserProfile, isAdmin, isSupplier]);

  const groupedBookings = useMemo(() => {
    const groups: { [supplierId: string]: { supplier: UserProfile | null, bookings: Booking[], readyTotal: number, upcomingTotal: number, readyCount: number, upcomingCount: number } } = {};

    pendingBookings.forEach(b => {
      const sid = b.supplierId || 'platform';
      if (!groups[sid]) {
        const supplier = suppliers.find(s => s.uid === sid) || null;
        groups[sid] = { supplier, bookings: [], readyTotal: 0, upcomingTotal: 0, readyCount: 0, upcomingCount: 0 };
      }
      
      groups[sid].bookings.push(b);
      
      const isReadyValue = b.status === 'completed';
      const earnings = b.supplierId ? (b.supplierEarnings || 0) : (b.totalAmount || 0);

      if (isReadyValue) {
        groups[sid].readyTotal += earnings;
        groups[sid].readyCount += 1;
      } else {
        groups[sid].upcomingTotal += earnings;
        groups[sid].upcomingCount += 1;
      }
    });

    return groups;
  }, [pendingBookings, suppliers]);

  const handleUpdatePayoutMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserProfile) return;
    setProcessing(true);
    try {
      await updateDoc(doc(db, 'users', currentUserProfile.uid), {
        payoutMethod,
        updatedAt: serverTimestamp()
      });
      alert('Payout method updated successfully!');
    } catch (err) {
      console.error(err);
      alert('Failed to update payout method.');
    } finally {
      setProcessing(false);
    }
  };

  const handleProcessPayout = async (supplierId: string, groupBookings: Booking[], amount: number) => {
    if (!isAdmin) return;
    const confirm = window.confirm(`Process payout of ${formatPrice(amount)} for this supplier?`);
    if (!confirm) return;

    setProcessing(true);
    try {
      const batch = writeBatch(db);
      const supplierDoc = await getDoc(doc(db, 'users', supplierId));
      const supplierData = supplierDoc.data() as UserProfile;

      const payoutRef = doc(collection(db, 'payouts'));
      const payoutData: Omit<Payout, 'id'> = {
        supplierId,
        supplierName: supplierData?.companyName || supplierData?.displayName || supplierData?.email || supplierId,
        amount,
        currency: 'USD',
        status: 'completed',
        payoutMethod: supplierData?.payoutMethod || { type: 'other', details: 'No method specified' },
        bookingIds: groupBookings.map(b => b.id),
        processedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      batch.set(payoutRef, payoutData);

      groupBookings.forEach(b => {
        const bookingRef = doc(db, 'bookings', b.id);
        batch.update(bookingRef, {
          payoutId: payoutRef.id,
          payoutStatus: 'paid',
          updatedAt: serverTimestamp()
        });
      });

      await batch.commit();
      alert('Payout processed and records updated!');
    } catch (err) {
      console.error(err);
      alert('Error processing payout.');
    } finally {
      setProcessing(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center p-20">
      <Icons.Loader2 className="h-7 w-7 animate-spin text-[#163326]" />
    </div>
  );

  return (
    <div className="space-y-6 text-[#15231C]">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#15231C] tracking-tight">Payout Management</h2>
          <p className="text-sm text-[#64756B]">Manage supplier earnings and settlement history.</p>
        </div>

        <div className="flex bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
          <button
            onClick={() => setActiveTab('queue')}
            className={cn(
              "px-4 py-2 rounded-[6px] text-xs font-semibold transition-colors flex items-center gap-2",
              activeTab === 'queue' ? "bg-[#163326] text-white" : "text-[#64756B] hover:text-[#15231C]"
            )}
          >
            <Icons.Clock className="h-3.5 w-3.5" />
            Payout Queue
            {pendingBookings.length > 0 && (
              <span className={cn(
                "px-1.5 py-0.5 text-[10px] rounded-[4px] tabular-nums font-bold",
                activeTab === 'queue' ? "bg-white/20 text-white" : "bg-[#E6DDD0] text-[#15231C]"
              )}>
                {pendingBookings.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={cn(
              "px-4 py-2 rounded-[6px] text-xs font-semibold transition-colors flex items-center gap-2",
              activeTab === 'history' ? "bg-[#163326] text-white" : "text-[#64756B] hover:text-[#15231C]"
            )}
          >
            <Icons.History className="h-3.5 w-3.5" />
            Payout History
          </button>
          {isSupplier && (
            <button
              onClick={() => setActiveTab('settings')}
              className={cn(
                "px-4 py-2 rounded-[6px] text-xs font-semibold transition-colors flex items-center gap-2",
                activeTab === 'settings' ? "bg-[#163326] text-white" : "text-[#64756B] hover:text-[#15231C]"
              )}
            >
              <Icons.Settings className="h-3.5 w-3.5" />
              Method Setup
            </button>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'queue' && (
          <motion.div
            key="queue"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="space-y-5"
          >
            {isAdmin ? (
              Object.keys(groupedBookings).length > 0 ? (
                <div className="grid grid-cols-1 gap-5">
                  {Object.entries(groupedBookings).map(([sid, group]) => (
                    <div key={sid} className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden flex flex-col md:flex-row">
                      <div className="p-6 border-b md:border-b-0 md:border-r border-[#E6DDD0] bg-[#FAF7F2] md:w-80 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center gap-3.5 mb-5">
                            <div className="h-10 w-10 bg-white rounded-[8px] flex items-center justify-center text-[#163326] border border-[#E6DDD0]">
                              <Icons.Store className="h-5 w-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h3 className="font-bold text-sm text-[#15231C] truncate">
                                {group.supplier?.companyName || group.supplier?.displayName || sid}
                              </h3>
                              <p className="text-xs text-[#64756B]">Supplier Account</p>
                            </div>
                          </div>
                          
                          <div className="space-y-3 mb-6">
                            <div>
                              <p className="text-xs font-medium text-[#64756B] flex items-center justify-between">
                                <span>Ready for Payout</span>
                                <span className="text-[#1F5E3B] font-semibold">Completed</span>
                              </p>
                              <p className="text-2xl font-bold text-[#163326] tabular-nums mt-0.5">{formatPrice(group.readyTotal)}</p>
                              <p className="text-xs text-[#64756B] tabular-nums">{group.readyCount} completed tour(s)</p>
                            </div>
                            <div className="pt-2 border-t border-[#E6DDD0]">
                              <p className="text-xs font-medium text-[#64756B]">Total Pending Bookings</p>
                              <p className="text-lg font-bold text-[#15231C] tabular-nums">{group.bookings.length}</p>
                            </div>
                          </div>

                          {group.supplier?.payoutMethod && (
                            <div className="mb-6 p-3.5 bg-white rounded-[8px] border border-[#E6DDD0]">
                              <p className="text-xs font-semibold text-[#163326] mb-1.5 flex items-center gap-1.5">
                                <Icons.Wallet className="h-3.5 w-3.5" /> Payout Method
                              </p>
                              <div className="space-y-0.5 text-xs">
                                <p className="font-semibold text-[#15231C] capitalize">
                                  {group.supplier.payoutMethod.type.replace('_', ' ')}
                                </p>
                                {group.supplier.payoutMethod.type === 'bank_transfer' && (
                                  <div className="text-[#64756B] space-y-0.5">
                                    <p>{group.supplier.payoutMethod.bankName}</p>
                                    <p className="font-mono font-semibold text-[#15231C]">{group.supplier.payoutMethod.accountNumber}</p>
                                    <p>{group.supplier.payoutMethod.accountHolder}</p>
                                  </div>
                                )}
                                {group.supplier.payoutMethod.type === 'paypal' && (
                                  <p className="text-[#64756B] font-medium">{group.supplier.payoutMethod.paypalEmail}</p>
                                )}
                                {group.supplier.payoutMethod.type === 'other' && (
                                  <p className="text-[#64756B] line-clamp-2">{group.supplier.payoutMethod.details}</p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => {
                            const readyBookings = group.bookings.filter(b => b.status === 'completed');
                            if (readyBookings.length === 0) {
                              alert("Nothing ready for payout yet. Please mark bookings as 'Completed' first.");
                              return;
                            }
                            handleProcessPayout(sid, readyBookings, group.readyTotal);
                          }}
                          disabled={processing}
                          className="w-full bg-[#163326] hover:bg-[#1E4433] text-white py-2.5 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50"
                        >
                          {processing ? 'Processing...' : 'Process Payout'}
                        </button>
                      </div>

                      <div className="flex-1 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[#FAF7F2]/60 border-b border-[#E6DDD0]">
                            <tr>
                              <th className="px-5 py-3.5 font-semibold text-[#64756B]">Date / Reference</th>
                              <th className="px-5 py-3.5 font-semibold text-[#64756B]">Tour</th>
                              <th className="px-5 py-3.5 font-semibold text-[#64756B] text-right">Earnings</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E6DDD0]/70">
                            {group.bookings.map(b => (
                              <tr key={b.id} className="hover:bg-[#FAF7F2]/50">
                                <td className="px-5 py-3.5 tabular-nums">
                                  <p className="font-semibold text-[#15231C]">{format(parseISO(b.date), 'dd MMM yyyy')}</p>
                                  <p className="text-[11px] font-mono text-[#64756B]">#{b.id.slice(-8).toUpperCase()}</p>
                                </td>
                                <td className="px-5 py-3.5">
                                  <p className="font-semibold text-[#15231C] line-clamp-1">{b.tourTitle}</p>
                                </td>
                                <td className="px-5 py-3.5 text-right tabular-nums">
                                  <p className="font-bold text-[#163326]">{formatPrice(b.supplierEarnings)}</p>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-16 bg-white rounded-[10px] border border-[#E6DDD0]">
                  <Icons.CheckCircle2 className="h-10 w-10 text-[#1F5E3B] mx-auto mb-3" />
                  <h3 className="text-base font-bold text-[#15231C]">All Caught Up</h3>
                  <p className="text-sm text-[#64756B] mt-0.5">No pending payouts found in the queue.</p>
                </div>
              )
            ) : (
              <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
                <div className="p-6 border-b border-[#E6DDD0] bg-[#FAF7F2] flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div>
                    <h3 className="font-bold text-[#15231C] text-base">My Payout Queue</h3>
                    <p className="text-xs text-[#64756B]">Completed bookings awaiting settlement</p>
                  </div>
                  <div className="flex gap-6 tabular-nums">
                    <div className="text-right">
                      <p className="text-xl font-bold text-[#163326]">
                        {formatPrice(pendingBookings.filter(b => b.status === 'completed').reduce((acc, b) => acc + (b.supplierEarnings || 0), 0))}
                      </p>
                      <p className="text-xs text-[#64756B]">Ready for Payout</p>
                    </div>
                    <div className="text-right border-l border-[#E6DDD0] pl-6">
                      <p className="text-xl font-bold text-[#64756B]">
                        {formatPrice(pendingBookings.filter(b => b.status === 'confirmed').reduce((acc, b) => acc + (b.supplierEarnings || 0), 0))}
                      </p>
                      <p className="text-xs text-[#64756B]">Upcoming</p>
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
                      <tr>
                        <th className="px-5 py-3.5 font-semibold text-[#64756B]">Date</th>
                        <th className="px-5 py-3.5 font-semibold text-[#64756B]">Booking ID</th>
                        <th className="px-5 py-3.5 font-semibold text-[#64756B]">Status</th>
                        <th className="px-5 py-3.5 font-semibold text-[#64756B]">Tour Title</th>
                        <th className="px-5 py-3.5 font-semibold text-[#64756B] text-right">Your Earnings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6DDD0]/70">
                      {pendingBookings.length > 0 ? pendingBookings.map(b => (
                        <tr key={b.id} className="hover:bg-[#FAF7F2]/60">
                          <td className="px-5 py-3.5 font-semibold text-[#15231C] tabular-nums">{format(parseISO(b.date), 'dd MMM yyyy')}</td>
                          <td className="px-5 py-3.5 font-mono text-[#64756B] uppercase">#{b.id.slice(-8)}</td>
                          <td className="px-5 py-3.5">
                            <span className={cn(
                              "px-2.5 py-0.5 rounded-[6px] text-xs font-semibold capitalize border",
                              b.status === 'completed'
                                ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]"
                                : "bg-[#FAF7F2] text-[#64756B] border-[#E6DDD0]"
                            )}>
                              {b.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 font-semibold text-[#15231C]">{b.tourTitle}</td>
                          <td className="px-5 py-3.5 font-bold text-[#163326] text-right tabular-nums">{formatPrice(b.supplierEarnings)}</td>
                        </tr>
                      )) : (
                        <tr>
                          <td colSpan={5} className="py-16 text-center text-sm text-[#64756B]">No pending payouts</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'history' && (
          <motion.div
            key="history"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E6DDD0]">
              <h3 className="font-bold text-[#15231C] text-sm">Payout History</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold text-[#64756B]">Date</th>
                    <th className="px-5 py-3.5 font-semibold text-[#64756B]">Reference</th>
                    {isAdmin && <th className="px-5 py-3.5 font-semibold text-[#64756B]">Supplier</th>}
                    <th className="px-5 py-3.5 font-semibold text-[#64756B]">Method</th>
                    <th className="px-5 py-3.5 font-semibold text-[#64756B] text-right">Amount</th>
                    <th className="px-5 py-3.5 font-semibold text-[#64756B] text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6DDD0]/70">
                  {payoutHistory.length > 0 ? payoutHistory.map(p => (
                    <tr key={p.id} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-5 py-3.5 font-semibold text-[#15231C] tabular-nums">
                        {format(p.createdAt?.toDate ? p.createdAt.toDate() : new Date(), 'dd MMM yyyy')}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[#64756B] uppercase">#{p.id.slice(-8)}</td>
                      {isAdmin && <td className="px-5 py-3.5 font-semibold text-[#15231C]">{p.supplierName}</td>}
                      <td className="px-5 py-3.5">
                        <span className="text-xs font-medium bg-[#FAF7F2] border border-[#E6DDD0] px-2.5 py-0.5 rounded-[6px] capitalize">
                          {p.payoutMethod.type.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 font-bold text-[#163326] text-right tabular-nums">{formatPrice(p.amount)}</td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="px-2.5 py-0.5 bg-[#E9F5EE] text-[#1F5E3B] border border-[#C4E2D0] rounded-[6px] text-xs font-semibold capitalize">
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={isAdmin ? 6 : 5} className="py-16 text-center text-sm text-[#64756B]">No payout history found</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}

        {activeTab === 'settings' && isSupplier && (
          <motion.div
            key="settings"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="max-w-2xl"
          >
            <div className="bg-white p-6 rounded-[10px] border border-[#E6DDD0] space-y-6">
              <div className="flex items-center gap-3.5">
                <div className="h-10 w-10 bg-[#EEF4F0] rounded-[8px] flex items-center justify-center text-[#163326]">
                  <Icons.Wallet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#15231C]">Payout Method</h3>
                  <p className="text-xs text-[#64756B]">Configure how you want to receive your earnings.</p>
                </div>
              </div>

              <form onSubmit={handleUpdatePayoutMethod} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#64756B]">Method Type</label>
                  <select
                    value={payoutMethod.type}
                    onChange={(e) => setPayoutMethod({ ...payoutMethod, type: e.target.value as any })}
                    className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none"
                  >
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="paypal">PayPal</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                {payoutMethod.type === 'bank_transfer' && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#64756B]">Bank Name</label>
                      <input
                        type="text"
                        value={payoutMethod.bankName}
                        onChange={(e) => setPayoutMethod({ ...payoutMethod, bankName: e.target.value })}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none"
                        placeholder="e.g. BCA / Mandiri / Bank of America"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[#64756B]">Account Number</label>
                        <input
                          type="text"
                          value={payoutMethod.accountNumber}
                          onChange={(e) => setPayoutMethod({ ...payoutMethod, accountNumber: e.target.value })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none tabular-nums"
                          placeholder="0000 0000 0000"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[#64756B]">Account Holder</label>
                        <input
                          type="text"
                          value={payoutMethod.accountHolder}
                          onChange={(e) => setPayoutMethod({ ...payoutMethod, accountHolder: e.target.value })}
                          className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none"
                          placeholder="Full legal name"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {payoutMethod.type === 'paypal' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#64756B]">PayPal Email</label>
                    <input
                      type="email"
                      value={payoutMethod.paypalEmail}
                      onChange={(e) => setPayoutMethod({ ...payoutMethod, paypalEmail: e.target.value })}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none"
                      placeholder="your-paypal@email.com"
                    />
                  </div>
                )}

                {payoutMethod.type === 'other' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#64756B]">Payment Instructions</label>
                    <textarea
                      value={payoutMethod.details}
                      onChange={(e) => setPayoutMethod({ ...payoutMethod, details: e.target.value })}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none h-28 resize-none"
                      placeholder="Provide details for payout..."
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={processing}
                  className="w-full bg-[#163326] hover:bg-[#1E4433] text-white py-3 rounded-[8px] font-semibold text-xs transition-colors disabled:opacity-50"
                >
                  {processing ? 'Saving...' : 'Save Payout Settings'}
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
