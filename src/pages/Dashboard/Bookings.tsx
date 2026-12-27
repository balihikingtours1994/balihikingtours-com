import React, { useState, useEffect, useMemo } from 'react';
import { useOutletContext, Link, useNavigate } from 'react-router-dom';
import { 
  Search, 
  Calendar, 
  Users, 
  MapPin, 
  DollarSign, 
  ExternalLink,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
  RefreshCw,
  Ban,
  Briefcase,
  Star,
  X,
  Send,
  Loader2,
  QrCode,
  Car
} from 'lucide-react';
import { collection, query, where, getDocs, orderBy, doc, addDoc, updateDoc, serverTimestamp, documentId } from '../../lib/convexDb';
import { db } from '../../lib/convexDb';
import { Booking, UserProfile, Tour, Review, AddOn } from '../../types';
import { motion, AnimatePresence } from 'motion/react';
import { cn, formatPrice } from '../../lib/utils';
import { sendBookingEmail } from '../../lib/emailService';
import SmartImage from '../../components/SmartImage';
import { useSettings } from '../../lib/SettingsContext';
import { generateTourVoucherPdf } from '../../lib/pdfGenerator';
import { refreshReviewStats } from '../../lib/reviewStats';
import {
  isSingleTandemBooking,
  calculateSingleTandemBreakdown,
  normalizeSingleTandemPricing,
  formatBookingGuestsSummary,
} from '../../lib/pricingUtils';
import SingleTandemPriceTable from '../../components/TourDetails/SingleTandemPriceTable';

type FilterType = 'All' | 'Upcoming' | 'Completed' | 'Cancelled';

export default function Bookings() {
  const { user, profile } = useOutletContext<{ user: any; profile: UserProfile }>();
  const { settings } = useSettings();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tours, setTours] = useState<Record<string, Tour>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterType>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [reviewingBooking, setReviewingBooking] = useState<Booking | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const navigate = useNavigate();

  // Edit Booking State
  const [editDate, setEditDate] = useState('');
  const [editAdults, setEditAdults] = useState(1);
  const [editChildren, setEditChildren] = useState(0);
  const [editSingleCount, setEditSingleCount] = useState(0);
  const [editTandemCount, setEditTandemCount] = useState(0);
  const [editSpecialReq, setEditSpecialReq] = useState('');
  const [editSelectedAddOns, setEditSelectedAddOns] = useState<{ id: string; name: string; price: number; quantity: number }[]>([]);
  const [editLoading, setEditLoading] = useState(false);
  const [allTourAddOns, setAllTourAddOns] = useState<AddOn[]>([]);

  // Review Form State
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  useEffect(() => {
    async function fetchBookings() {
      if (!user) return;
      
      try {
        setLoading(true);
        const normalizedEmail = user.email?.toLowerCase();
        const rawEmail = user.email;

        const queries = [
          getDocs(query(collection(db, 'bookings'), where('userId', '==', user.uid))),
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
        const combined = Array.from(combinedMap.values());
        
        combined.sort((a, b) => {
          const dateA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
          const dateB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          return dateB - dateA;
        });

        setBookings(combined);

        if (combined.length > 0) {
          const tourIds = Array.from(new Set(combined.map(b => b.tourId).filter(Boolean)));
          const tourMap: Record<string, Tour> = {};
          
          for (let i = 0; i < tourIds.length; i += 10) {
            const chunk = tourIds.slice(i, i + 10);
            if (chunk.length === 0) continue;
            const tourQ = query(collection(db, 'tours'), where(documentId(), 'in', chunk));
            const tourSnap = await getDocs(tourQ);
            tourSnap.docs.forEach(docSnap => {
              const data = docSnap.data() as Tour;
              tourMap[docSnap.id] = { id: docSnap.id, ...data };
            });
          }
          setTours(tourMap);
        }
      } catch (err) {
        console.error("Error fetching bookings:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchBookings();
  }, [user]);

  const filteredBookings = bookings.filter(booking => {
    const matchesSearch =
      booking.tourTitle.toLowerCase().includes(searchTerm.toLowerCase()) ||
      booking.id.toLowerCase().includes(searchTerm.toLowerCase());
    
    if (filter === 'All') return matchesSearch;
    
    const bookingDate = new Date(booking.date);
    const now = new Date();
    
    if (filter === 'Upcoming') return matchesSearch && booking.status === 'confirmed' && bookingDate >= now;
    if (filter === 'Completed') return matchesSearch && booking.status === 'confirmed' && bookingDate < now;
    if (filter === 'Cancelled') return matchesSearch && booking.status === 'cancelled';
    
    return matchesSearch;
  });

  const getStatusStyles = (status: string, date: string) => {
    const bookingDate = new Date(date);
    const now = new Date();

    if (status === 'cancelled') {
      return { label: 'Cancelled', icon: XCircle, className: 'bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]' };
    }
    if (status === 'review_required') {
      return { label: 'Review Required', icon: AlertCircle, className: 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]' };
    }
    if (status === 'pending') {
      return { label: 'Pending Approval', icon: Clock, className: 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]' };
    }
    if (bookingDate < now) {
      return { label: 'Completed', icon: CheckCircle2, className: 'bg-[#EEF4F0] text-[#163326] border-[#CFE0D5]' };
    }
    return { label: 'Confirmed', icon: CheckCircle2, className: 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]' };
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingBooking || !user) return;
    setReviewSubmitting(true);

    try {
      const reviewData: Omit<Review, 'id'> = {
        tourId: reviewingBooking.tourId,
        tourTitle: reviewingBooking.tourTitle,
        userId: user.uid,
        userName: profile?.displayName || user.displayName || 'Guest',
        userPhoto: profile?.photoURL || user.photoURL || '',
        rating: reviewRating,
        title: reviewTitle,
        comment: reviewComment,
        status: 'approved',
        createdAt: serverTimestamp(),
      };

      await addDoc(collection(db, 'reviews'), reviewData);
      await refreshReviewStats();
      setReviewingBooking(null);
      setReviewRating(5);
      setReviewTitle('');
      setReviewComment('');
      setStatusNotice('Thank you! Your review has been published.');
      setTimeout(() => setStatusNotice(null), 4000);
    } catch (err) {
      console.error("Error submitting review:", err);
    } finally {
      setReviewSubmitting(false);
    }
  };

  const startEditing = async (booking: Booking) => {
    setEditingBooking(booking);
    setEditDate(booking.date);
    setEditAdults(booking.participants.adults);
    setEditChildren(booking.participants.children);
    setEditSingleCount(booking.rideOptions?.singleCount ?? 0);
    setEditTandemCount(booking.rideOptions?.tandemCount ?? 0);
    setEditSpecialReq(booking.customerData.specialRequirements || '');
    setEditSelectedAddOns(booking.selectedAddOns || []);

    try {
      const tourDoc = await getDocs(query(collection(db, 'tours'), where(documentId(), '==', booking.tourId)));
      if (!tourDoc.empty) {
        const tourData = tourDoc.docs[0].data() as Tour;
        const mergedAddOns: AddOn[] = [];
        const seenIds = new Set<string>();
        const pushUnique = (list?: AddOn[]) => {
          for (const item of list || []) {
            if (!item || !item.id || seenIds.has(item.id)) continue;
            seenIds.add(item.id);
            mergedAddOns.push(item);
          }
        };
        pushUnique(tourData.customAddOns);
        pushUnique(tourData.addOns);
        if (tourData.addOnIds && tourData.addOnIds.length > 0) {
          const addonsQ = query(collection(db, 'globalAddOns'), where(documentId(), 'in', tourData.addOnIds));
          const addonsSnap = await getDocs(addonsQ);
          pushUnique(addonsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as AddOn)));
        }
        setAllTourAddOns(mergedAddOns);
      }
    } catch (err) {
      console.error("Error fetching add-ons for edit:", err);
    }
  };

  const editingSingleTandemConfig = useMemo(() => {
    if (!editingBooking || !isSingleTandemBooking(editingBooking)) return null;
    const tour = tours[editingBooking.tourId];
    const pkg = tour?.packages?.find(p => p.name === editingBooking.packageName);
    if (pkg?.singleTandem) {
      return normalizeSingleTandemPricing(pkg.singleTandem);
    }
    return normalizeSingleTandemPricing({
      singleEnabled: true,
      singlePrice: editingBooking.rideOptions?.singlePrice ?? editingBooking.pricingBreakdown?.singleRate ?? 0,
      singleLabel: editingBooking.rideOptions?.singleLabel || 'Single',
      tandemEnabled: true,
      tandemPrice: editingBooking.rideOptions?.tandemPrice ?? editingBooking.pricingBreakdown?.tandemRate ?? 0,
      tandemLabel: editingBooking.rideOptions?.tandemLabel || 'Tandem',
    });
  }, [editingBooking, tours]);

  const recalculatedSummary = useMemo(() => {
    if (!editingBooking) return null;
    const tour = tours[editingBooking.tourId];
    const addonsTotal = editSelectedAddOns.reduce((sum, a) => sum + (a.price * a.quantity), 0);
    const discount = editingBooking.couponCode ? (editingBooking.discountAmount || 0) : 0;

    if (isSingleTandemBooking(editingBooking) && editingSingleTandemConfig) {
      const st = calculateSingleTandemBreakdown(editingSingleTandemConfig, editSingleCount, editTandemCount);
      return {
        isSingleTandem: true as const,
        adultRate: st.appliedSingleRate,
        childRate: st.appliedTandemRate,
        singleRate: st.appliedSingleRate,
        tandemRate: st.appliedTandemRate,
        matchedTierLabel: st.matchedTierLabel,
        matchedTierIndex: st.matchedTierIndex,
        totalTravelers: st.totalTravelers,
        packageTotal: st.total,
        addonsTotal,
        total: Math.max(0, st.total + addonsTotal - discount),
      };
    }

    if (!tour) return { isSingleTandem: false as const, total: editingBooking.totalAmount, adultRate: 0, childRate: 0, packageTotal: 0, addonsTotal };

    const pkg = tour.packages?.find(p => p.name === editingBooking.packageName);
    if (!pkg?.tiers) return { isSingleTandem: false as const, total: editingBooking.totalAmount, adultRate: 0, childRate: 0, packageTotal: 0, addonsTotal };

    const adultTier = pkg.tiers.find(t => editAdults >= t.minParticipants && editAdults <= t.maxParticipants) || 
                 (editAdults < pkg.tiers[0].minParticipants ? pkg.tiers[0] : pkg.tiers[pkg.tiers.length - 1]);
    
    const childTier = editChildren > 0 
      ? (pkg.tiers.find(t => editChildren >= t.minParticipants && editChildren <= t.maxParticipants) || 
         (editChildren < pkg.tiers[0].minParticipants ? pkg.tiers[0] : pkg.tiers[pkg.tiers.length - 1]))
      : adultTier;

    const adultRate = adultTier.adultPrice;
    const childRate = childTier.childPrice;
    const packageTotal = (adultRate * editAdults) + (childRate * editChildren);

    return {
      isSingleTandem: false as const,
      adultRate,
      childRate,
      packageTotal,
      addonsTotal,
      total: Math.max(0, packageTotal + addonsTotal - discount)
    };
  }, [editingBooking, editingSingleTandemConfig, editAdults, editChildren, editSingleCount, editTandemCount, editSelectedAddOns, tours]);

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBooking || !recalculatedSummary) return;
    if (recalculatedSummary.isSingleTandem && editSingleCount + editTandemCount <= 0) return;
    setEditLoading(true);

    try {
      const oldPrice = editingBooking.totalAmount;
      const newPrice = recalculatedSummary.total;
      
      const updateData: Partial<Booking> = recalculatedSummary.isSingleTandem
        ? {
            date: editDate,
            bookingModel: 'single_tandem',
            participants: {
              adults: Math.max(1, editSingleCount + editTandemCount * 2),
              children: 0,
            },
            rideOptions: {
              singleCount: editSingleCount,
              tandemCount: editTandemCount,
              singlePrice: recalculatedSummary.singleRate,
              tandemPrice: recalculatedSummary.tandemRate,
              singleLabel: editingSingleTandemConfig?.singleLabel || editingBooking.rideOptions?.singleLabel || 'Single',
              tandemLabel: editingSingleTandemConfig?.tandemLabel || editingBooking.rideOptions?.tandemLabel || 'Tandem',
              ...(recalculatedSummary.matchedTierLabel ? { tierLabel: recalculatedSummary.matchedTierLabel } : {}),
            },
            selectedAddOns: editSelectedAddOns,
            customerData: {
              ...editingBooking.customerData,
              specialRequirements: editSpecialReq,
            },
            totalAmount: newPrice,
            pricingBreakdown: {
              adultRate: recalculatedSummary.singleRate,
              childRate: recalculatedSummary.tandemRate,
              singleRate: recalculatedSummary.singleRate,
              tandemRate: recalculatedSummary.tandemRate,
              packageTotal: recalculatedSummary.packageTotal,
            },
            updatedAt: serverTimestamp(),
          }
        : {
            date: editDate,
            participants: {
              adults: editAdults,
              children: editChildren
            },
            selectedAddOns: editSelectedAddOns,
            customerData: {
              ...editingBooking.customerData,
              specialRequirements: editSpecialReq
            },
            totalAmount: newPrice,
            pricingBreakdown: {
              adultRate: recalculatedSummary.adultRate,
              childRate: recalculatedSummary.childRate,
              packageTotal: recalculatedSummary.packageTotal
            },
            updatedAt: serverTimestamp()
          };

      const finalUpdateData = {
        ...updateData,
        status: 'review_required' as const,
        proposedUpdate: {
          oldDate: editingBooking.date,
          oldTotal: editingBooking.totalAmount,
          oldParticipants: editingBooking.participants,
          changeDate: serverTimestamp()
        }
      };

      if (newPrice > oldPrice) {
        await updateDoc(doc(db, 'bookings', editingBooking.id), {
          ...finalUpdateData,
          paymentStatus: 'pending'
        });
        
        const proposedBooking = { ...editingBooking, ...finalUpdateData } as Booking;
        const extraData = {
          priceChanged: true,
          difference: newPrice - oldPrice,
          direction: 'increase',
          needsReview: true
        };
        
        await Promise.all([
          sendBookingEmail('booking_change_request', proposedBooking, extraData),
          sendBookingEmail('admin_booking_change_request', proposedBooking, extraData),
          sendBookingEmail('supplier_booking_change_request', proposedBooking, extraData)
        ]).catch(err => console.error("Error sending booking change emails:", err));

        navigate(`/checkout/${editingBooking.tourId}?bookingId=${editingBooking.id}&upgrade=true`);
        return;
      }

      await updateDoc(doc(db, 'bookings', editingBooking.id), finalUpdateData);
      
      const proposedBooking = { ...editingBooking, ...finalUpdateData } as Booking;
      const extraData = {
        priceChanged: newPrice !== oldPrice,
        difference: Math.abs(oldPrice - newPrice),
        direction: newPrice < oldPrice ? 'decrease' : 'none',
        needsReview: true
      };
      
      await Promise.all([
        sendBookingEmail('booking_change_request', proposedBooking, extraData),
        sendBookingEmail('admin_booking_change_request', proposedBooking, extraData),
        sendBookingEmail('supplier_booking_change_request', proposedBooking, extraData)
      ]).catch(err => console.error("Error sending booking change emails:", err));

      setBookings(prev => prev.map(b => b.id === editingBooking.id ? { ...b, ...finalUpdateData } as Booking : b));
      setEditingBooking(null);
      setStatusNotice(
        newPrice < oldPrice
          ? `Trip update submitted for review. Refund difference: $${(oldPrice - newPrice).toFixed(2)}.`
          : 'Trip update submitted for administrative review.'
      );
      setTimeout(() => setStatusNotice(null), 5000);
    } catch (err: any) {
      console.error("Error updating booking:", err);
      setStatusNotice('Failed to update booking: ' + (err.message || 'Unknown error'));
    } finally {
      setEditLoading(false);
    }
  };

  const handleCancelBooking = async (booking: Booking) => {
    try {
      const updateData = {
        status: 'review_required' as const,
        cancellationRequested: true
      };
      await updateDoc(doc(db, 'bookings', booking.id), updateData);
      
      const updatedBooking = { ...booking, ...updateData } as Booking;

      await Promise.all([
        sendBookingEmail('booking_cancellation_request', updatedBooking),
        sendBookingEmail('admin_booking_cancellation_request', updatedBooking),
        sendBookingEmail('supplier_booking_cancellation_request', updatedBooking)
      ]).catch(err => console.error("Error sending cancellation request emails:", err));

      setBookings(prev => prev.map(b => b.id === booking.id ? { ...b, status: 'review_required', cancellationRequested: true } : b));
      setStatusNotice('Cancellation request sent to our support desk for review.');
      setTimeout(() => setStatusNotice(null), 5000);
    } catch (err) {
      console.error("Error requesting cancellation:", err);
    }
  };

  const handlePrintVoucher = async (booking: Booking) => {
    const pdfDoc = await generateTourVoucherPdf(booking, settings);
    pdfDoc.save(`Voucher-${booking.id.toUpperCase()}.pdf`);
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="pb-5 border-b border-[#E6DDD0]">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
          Reservations & Vouchers
        </span>
        <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
          My Bookings
        </h1>
        <p className="text-xs md:text-sm text-[#5A6760] mt-1">
          View confirmed itineraries, download tour vouchers, or request schedule modifications.
        </p>
      </div>

      {statusNotice && (
        <div className="px-4 py-3 rounded-[8px] bg-[#E9F5EE] border border-[#C4E2D0] text-xs font-medium text-[#1F5E3B] flex items-center justify-between">
          <span>{statusNotice}</span>
          <button onClick={() => setStatusNotice(null)} className="text-[#1F5E3B] hover:opacity-75">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="bg-white p-3.5 rounded-[10px] border border-[#E6DDD0] flex flex-col md:flex-row gap-3 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
          <input 
            type="text" 
            placeholder="Search by tour title or booking reference..."
            className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-4 py-2.5 text-sm text-[#15231C] placeholder:text-[#7D8B83] focus:outline-none focus:border-[#163326] transition-colors"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-1.5 w-full md:w-auto overflow-x-auto">
          {(['All', 'Upcoming', 'Completed', 'Cancelled'] as FilterType[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "px-4 py-2 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap border cursor-pointer",
                filter === f 
                  ? "bg-[#163326] text-white border-[#163326]" 
                  : "bg-[#FAF7F2] text-[#5A6760] border-[#E6DDD0] hover:bg-[#F3EDE2] hover:text-[#15231C]"
              )}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Bookings List */}
      <div className="space-y-4">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-44 bg-white rounded-[10px] border border-[#E6DDD0] animate-pulse" />
          ))
        ) : filteredBookings.length > 0 ? (
          filteredBookings.map((booking) => {
            const status = getStatusStyles(booking.status, booking.date);
            const tour = tours[booking.tourId];
            const isCompleted = new Date(booking.date) < new Date() && booking.status === 'confirmed';

            return (
              <div
                key={booking.id}
                className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden transition-colors hover:border-[#D4C7B4]"
              >
                <div className="flex flex-col md:flex-row">
                  <div className="w-full md:w-60 h-44 md:h-auto bg-[#F3EDE2] relative overflow-hidden shrink-0">
                    <SmartImage
                      src={tour?.featuredImage || tour?.gallery?.[0] || ''}
                      alt={booking.tourTitle}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-3 left-3">
                      <div className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[11px] font-semibold border", status.className)}>
                        <status.icon className="h-3 w-3" />
                        <span>{status.label}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap justify-between items-start gap-2 mb-3">
                        <div>
                          <span className="text-[11px] font-medium text-[#7D8B83] tabular-nums block mb-0.5">
                            Ref #{booking.id.slice(0, 8).toUpperCase()}
                          </span>
                          {tour ? (
                            <Link to={`/tour/${tour.slug || tour.id}`} className="group/title inline-flex items-center gap-1.5">
                              <h3 className="text-lg font-bold text-[#15231C] group-hover/title:text-[#163326] transition-colors">
                                {booking.tourTitle}
                              </h3>
                              <ExternalLink className="h-3.5 w-3.5 text-[#7D8B83] opacity-0 group-hover/title:opacity-100 transition-opacity" />
                            </Link>
                          ) : (
                            <h3 className="text-lg font-bold text-[#15231C]">{booking.tourTitle}</h3>
                          )}
                        </div>
                        <span className={cn(
                          "px-2.5 py-1 rounded-[6px] text-[11px] font-semibold border",
                          booking.paymentStatus === 'paid'
                            ? "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]"
                            : "bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]"
                        )}>
                          {booking.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-[#E6DDD0] text-xs">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-[#7D8B83] shrink-0" />
                          <div>
                            <p className="text-[11px] text-[#7D8B83]">Date</p>
                            <p className="font-semibold text-[#15231C] tabular-nums">
                              {new Date(booking.date).toLocaleDateString('default', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Users className="h-4 w-4 text-[#7D8B83] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[11px] text-[#7D8B83]">
                              {isSingleTandemBooking(booking) ? 'Rides & Guests' : 'Guests'}
                            </p>
                            <p className="font-semibold text-[#15231C] tabular-nums truncate">
                              {isSingleTandemBooking(booking)
                                ? formatBookingGuestsSummary(booking)
                                : `${booking.participants.adults + booking.participants.children} Guests`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 text-[#7D8B83] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[11px] text-[#7D8B83]">Region</p>
                            <p className="font-semibold text-[#15231C] truncate">{tour?.location || 'Bali, Indonesia'}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <DollarSign className="h-4 w-4 text-[#7D8B83] shrink-0" />
                          <div>
                            <p className="text-[11px] text-[#7D8B83]">Total</p>
                            <p className="font-semibold text-[#15231C] tabular-nums">{formatPrice(booking.totalAmount)}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                      <button 
                        onClick={() => setSelectedBooking(booking)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#163326] text-white rounded-[8px] text-xs font-semibold hover:bg-[#1E4433] transition-colors cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View Details</span>
                      </button>

                      {booking.status === 'confirmed' && (
                        <button 
                          onClick={() => handlePrintVoucher(booking)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FAF7F2] border border-[#E6DDD0] text-[#15231C] rounded-[8px] text-xs font-semibold hover:bg-[#F3EDE2] transition-colors cursor-pointer"
                        >
                          <QrCode className="h-3.5 w-3.5 text-[#163326]" />
                          <span>Download Voucher</span>
                        </button>
                      )}

                      {isCompleted && (
                        <button 
                          onClick={() => setReviewingBooking(booking)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B86B1E] text-white rounded-[8px] text-xs font-semibold hover:bg-[#9F5B18] transition-colors cursor-pointer"
                        >
                          <Star className="h-3.5 w-3.5" />
                          <span>Write Review</span>
                        </button>
                      )}
                      
                      {booking.status !== 'cancelled' && !isCompleted && (
                        <div className="flex gap-2 sm:ml-auto w-full sm:w-auto pt-2 sm:pt-0">
                          <button 
                            onClick={() => startEditing(booking)}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-[#E6DDD0] text-[#15231C] rounded-[8px] text-xs font-medium hover:bg-[#FAF7F2] transition-colors cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5 text-[#5A6760]" />
                            <span>Modify</span>
                          </button>
                          <button 
                            onClick={() => handleCancelBooking(booking)}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-[#F2D5D3] text-[#9E3B33] rounded-[8px] text-xs font-medium hover:bg-[#FDF2F2] transition-colors cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-16 text-center bg-white rounded-[10px] border border-[#E6DDD0]">
            <div className="w-12 h-12 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] flex items-center justify-center mx-auto mb-3 text-[#7D8B83]">
              <Briefcase className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-[#15231C] mb-1">No matching bookings</h3>
            <p className="text-xs text-[#5A6760]">We couldn't find any reservations matching your current filter.</p>
          </div>
        )}
      </div>

      {/* Details Modal */}
      <AnimatePresence>
        {selectedBooking && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedBooking(null)}
              className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="relative w-full max-w-2xl bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl overflow-hidden"
            >
              <div className="px-6 py-5 border-b border-[#E6DDD0] flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#15231C]">{selectedBooking.tourTitle}</h2>
                  <p className="text-xs text-[#5A6760] tabular-nums">Booking Reference: {selectedBooking.id}</p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedBooking.status === 'confirmed' && (
                    <button 
                      onClick={() => handlePrintVoucher(selectedBooking)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] rounded-[8px] text-xs font-semibold hover:bg-[#F3EDE2] transition-colors cursor-pointer"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>Voucher PDF</span>
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedBooking(null)}
                    className="p-2 hover:bg-[#FAF7F2] rounded-[8px] transition-colors text-[#5A6760]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>
              
              <div className="p-6 overflow-y-auto max-h-[70vh]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-[11px] font-semibold text-[#7D8B83] uppercase tracking-[0.06em] mb-2">Lead Traveler</h4>
                      <div className="space-y-1 text-sm">
                        <p className="font-semibold text-[#15231C]">{selectedBooking.customerData.fullName}</p>
                        <p className="text-[#5A6760]">{selectedBooking.customerData.email}</p>
                        <p className="text-[#5A6760] tabular-nums">{selectedBooking.customerData.phone}</p>
                      </div>
                    </div>
                    <div>
                      <h4 className="text-[11px] font-semibold text-[#7D8B83] uppercase tracking-[0.06em] mb-2">Package & Party</h4>
                      <p className="text-sm font-semibold text-[#15231C]">{selectedBooking.packageName}</p>
                      <p className="text-xs text-[#5A6760] mt-0.5 tabular-nums">
                        {isSingleTandemBooking(selectedBooking)
                          ? formatBookingGuestsSummary(selectedBooking)
                          : `${selectedBooking.participants.adults} Adults, ${selectedBooking.participants.children} Children`}
                      </p>
                      {isSingleTandemBooking(selectedBooking) && selectedBooking.rideOptions?.tierLabel && (
                        <p className="text-[11px] text-[#7D8B83] mt-0.5 tabular-nums">
                          Applied tier: {selectedBooking.rideOptions.tierLabel}{' '}
                          {selectedBooking.rideOptions.tierLabel === '1' ? 'person' : 'persons'}
                        </p>
                      )}
                      {selectedBooking.selectedTransport && (
                        <div className="mt-3 p-3 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] space-y-1">
                          <span className="text-[11px] font-semibold text-[#B86B1E] block">Selected Transport</span>
                          <p className="text-xs font-semibold text-[#15231C] flex items-center gap-1.5">
                            <Car className="h-3.5 w-3.5 text-[#163326]" />
                            {selectedBooking.selectedTransport.name}
                          </p>
                          <p className="text-xs text-[#5A6760]">
                            {selectedBooking.selectedTransport.type === 'meet'
                              ? 'Meet on location'
                              : selectedBooking.selectedTransport.carType || selectedBooking.selectedTransport.type}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-[11px] font-semibold text-[#7D8B83] uppercase tracking-[0.06em] mb-2">Extras & Add-ons</h4>
                      {selectedBooking.selectedAddOns && selectedBooking.selectedAddOns.length > 0 ? (
                        <div className="space-y-2">
                          {selectedBooking.selectedAddOns.map(addon => (
                            <div key={addon.id} className="flex justify-between text-xs tabular-nums">
                              <span className="text-[#5A6760]">{addon.name} (x{addon.quantity})</span>
                              <span className="font-semibold text-[#15231C]">{formatPrice(addon.price * addon.quantity)}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-[#7D8B83]">No optional add-ons selected</p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-6 pt-5 border-t border-[#E6DDD0] space-y-2 text-sm tabular-nums">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#5A6760]">Subtotal</span>
                    <span className="font-semibold text-[#15231C]">
                      {formatPrice(selectedBooking.totalAmount + (selectedBooking.discountAmount || 0))}
                    </span>
                  </div>
                  {selectedBooking.discountAmount ? (
                    <div className="flex items-center justify-between text-xs text-[#9E3B33]">
                      <span>Discount ({selectedBooking.couponCode})</span>
                      <span>-{formatPrice(selectedBooking.discountAmount)}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between pt-3 border-t border-[#E6DDD0]">
                    <span className="text-sm font-bold text-[#15231C]">Total Charged</span>
                    <span className="text-xl font-bold text-[#163326]">{formatPrice(selectedBooking.totalAmount)}</span>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Modal */}
      <AnimatePresence>
        {editingBooking && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingBooking(null)}
              className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="relative w-full max-w-2xl bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl overflow-hidden"
            >
              <form onSubmit={handleEditSubmit}>
                <div className="px-6 py-5 border-b border-[#E6DDD0] flex items-center justify-between bg-white">
                  <div>
                    <h2 className="text-lg font-bold text-[#15231C]">Modify Reservation</h2>
                    <p className="text-xs text-[#5A6760]">{editingBooking.tourTitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingBooking(null)}
                    className="p-2 hover:bg-[#FAF7F2] rounded-[8px] transition-colors text-[#5A6760]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                
                <div className="p-6 overflow-y-auto max-h-[60vh] space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-[#5A6760] block">Preferred Date</label>
                      <input 
                        type="date"
                        required
                        min={new Date().toISOString().split('T')[0]}
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm font-medium text-[#15231C] focus:outline-none focus:border-[#163326]"
                      />
                    </div>

                    {isSingleTandemBooking(editingBooking) && editingSingleTandemConfig ? (
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-[#5A6760] block">Single / Tandem Rides</label>
                        <div className="grid grid-cols-2 gap-3">
                          {editingSingleTandemConfig.singleEnabled && (
                            <div>
                              <p className="text-[11px] text-[#7D8B83] mb-1">
                                {editingSingleTandemConfig.singleLabel} (1 pax)
                              </p>
                              <div className="flex items-center gap-2 bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editSingleCount > 0 && (editSingleCount - 1 + editTandemCount) > 0) {
                                      setEditSingleCount(editSingleCount - 1);
                                    }
                                  }}
                                  className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm cursor-pointer"
                                >-</button>
                                <span className="flex-1 text-center font-bold text-sm tabular-nums">{editSingleCount}</span>
                                <button
                                  type="button"
                                  onClick={() => setEditSingleCount(editSingleCount + 1)}
                                  className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm cursor-pointer"
                                >+</button>
                              </div>
                            </div>
                          )}
                          {editingSingleTandemConfig.tandemEnabled && (
                            <div>
                              <p className="text-[11px] text-[#7D8B83] mb-1">
                                {editingSingleTandemConfig.tandemLabel} (2 pax)
                              </p>
                              <div className="flex items-center gap-2 bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editTandemCount > 0 && (editSingleCount + editTandemCount - 1) > 0) {
                                      setEditTandemCount(editTandemCount - 1);
                                    }
                                  }}
                                  className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm cursor-pointer"
                                >-</button>
                                <span className="flex-1 text-center font-bold text-sm tabular-nums">{editTandemCount}</span>
                                <button
                                  type="button"
                                  onClick={() => setEditTandemCount(editTandemCount + 1)}
                                  className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm cursor-pointer"
                                >+</button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-[#5A6760] block">Participants</label>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <p className="text-[11px] text-[#7D8B83] mb-1">Adults</p>
                            <div className="flex items-center gap-2 bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
                              <button
                                type="button"
                                onClick={() => setEditAdults(Math.max(1, editAdults - 1))}
                                className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm"
                              >-</button>
                              <span className="flex-1 text-center font-bold text-sm tabular-nums">{editAdults}</span>
                              <button
                                type="button"
                                onClick={() => setEditAdults(editAdults + 1)}
                                className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm"
                              >+</button>
                            </div>
                          </div>
                          <div>
                            <p className="text-[11px] text-[#7D8B83] mb-1">Children</p>
                            <div className="flex items-center gap-2 bg-[#FAF7F2] border border-[#E6DDD0] p-1 rounded-[8px]">
                              <button
                                type="button"
                                onClick={() => setEditChildren(Math.max(0, editChildren - 1))}
                                className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm"
                              >-</button>
                              <span className="flex-1 text-center font-bold text-sm tabular-nums">{editChildren}</span>
                              <button
                                type="button"
                                onClick={() => setEditChildren(editChildren + 1)}
                                className="h-8 w-8 bg-white border border-[#E6DDD0] rounded-[6px] flex items-center justify-center font-semibold text-sm"
                              >+</button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {isSingleTandemBooking(editingBooking) && editingSingleTandemConfig && (
                    <SingleTandemPriceTable
                      config={editingSingleTandemConfig}
                      activeTierIndex={recalculatedSummary?.isSingleTandem ? recalculatedSummary.matchedTierIndex : -1}
                      compact
                    />
                  )}

                  {allTourAddOns.length > 0 && (
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-[#5A6760] block">Optional Add-ons</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {allTourAddOns.map(addon => {
                          const selected = editSelectedAddOns.find(a => a.id === addon.id);
                          return (
                            <div 
                              key={addon.id}
                              className={cn(
                                "p-3.5 rounded-[8px] border transition-colors cursor-pointer",
                                selected ? "border-[#163326] bg-[#FAF7F2]" : "border-[#E6DDD0] bg-white"
                              )}
                              onClick={() => {
                                if (selected) {
                                  setEditSelectedAddOns(prev => prev.filter(p => p.id !== addon.id));
                                } else {
                                  setEditSelectedAddOns(prev => [...prev, { id: addon.id, name: addon.name, price: addon.price, quantity: 1 }]);
                                }
                              }}
                            >
                              <div className="flex justify-between items-start mb-1">
                                <p className="text-xs font-semibold text-[#15231C]">{addon.name}</p>
                                <p className="text-xs font-bold text-[#163326] tabular-nums">${addon.price}</p>
                              </div>
                              <p className="text-[11px] text-[#7D8B83]">{addon.unit}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#5A6760] block">Special Requirements</label>
                    <textarea 
                      value={editSpecialReq}
                      onChange={(e) => setEditSpecialReq(e.target.value)}
                      placeholder="Hotel pickup location, dietary needs, or flight number..."
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-3.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] min-h-[90px]"
                    />
                  </div>

                  {recalculatedSummary && (
                    <div className="p-4 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0] flex items-center justify-between gap-3 tabular-nums">
                      <div>
                        <p className="text-xs text-[#5A6760]">Updated Total</p>
                        <span className="text-xl font-bold text-[#163326]">{formatPrice(recalculatedSummary.total)}</span>
                      </div>
                      <div className="text-right text-xs text-[#5A6760]">
                        {recalculatedSummary.isSingleTandem ? (
                          <>
                            <p>
                              {recalculatedSummary.totalTravelers}{' '}
                              {recalculatedSummary.totalTravelers === 1 ? 'person' : 'persons'}
                              {recalculatedSummary.matchedTierLabel ? ` · Tier ${recalculatedSummary.matchedTierLabel}` : ''}
                            </p>
                            <p className="text-[11px] text-[#7D8B83]">
                              {editSingleCount > 0 ? `Single $${recalculatedSummary.singleRate}/pax` : ''}
                              {editSingleCount > 0 && editTandemCount > 0 ? ' • ' : ''}
                              {editTandemCount > 0 ? `Tandem $${recalculatedSummary.tandemRate}/pax` : ''}
                            </p>
                          </>
                        ) : (
                          <p>${recalculatedSummary.adultRate}/adult • ${recalculatedSummary.childRate}/child</p>
                        )}
                        <p className="font-medium text-[#15231C] mt-0.5">+${recalculatedSummary.addonsTotal} Add-ons</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD0] flex gap-3">
                  <button 
                    type="button" 
                    onClick={() => setEditingBooking(null)}
                    className="flex-1 py-2.5 bg-white border border-[#E6DDD0] rounded-[8px] font-semibold text-xs text-[#5A6760] hover:text-[#15231C] transition-colors cursor-pointer"
                  >
                    Discard
                  </button>
                  <button 
                    type="submit"
                    disabled={editLoading}
                    className="flex-[2] py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {editLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    <span>Submit Modification</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Review Modal */}
      <AnimatePresence>
        {reviewingBooking && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setReviewingBooking(null)}
              className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="relative w-full max-w-lg bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl overflow-hidden"
            >
              <form onSubmit={handleReviewSubmit}>
                <div className="px-6 py-5 border-b border-[#E6DDD0] flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-[#15231C]">Review Your Experience</h2>
                    <p className="text-xs text-[#5A6760]">{reviewingBooking.tourTitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReviewingBooking(null)}
                    className="p-2 hover:bg-[#FAF7F2] rounded-[8px] transition-colors text-[#5A6760]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                
                <div className="p-6 space-y-5">
                  <div>
                    <p className="text-xs font-semibold text-[#5A6760] mb-2">Overall Rating</p>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          className="p-1 transition-transform active:scale-105 cursor-pointer"
                        >
                          <Star 
                            className={cn(
                              "h-7 w-7 transition-colors",
                              star <= reviewRating
                                ? "fill-[var(--theme-primary,#B86B1E)] text-[var(--theme-primary,#B86B1E)]"
                                : "text-[#E6DDD0]"
                            )} 
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">Review Title</label>
                    <input 
                      type="text"
                      required
                      value={reviewTitle}
                      onChange={(e) => setReviewTitle(e.target.value)}
                      placeholder="Summarize your journey..."
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">Your Review</label>
                    <textarea 
                      required
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share details about your guide, itinerary pacing, and highlights..."
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-3.5 text-sm text-[#15231C] focus:outline-none focus:border-[#163326] min-h-[110px]"
                    />
                  </div>
                </div>

                <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD0] flex gap-3">
                  <button 
                    type="button" 
                    onClick={() => setReviewingBooking(null)}
                    className="flex-1 py-2.5 bg-white border border-[#E6DDD0] rounded-[8px] font-semibold text-xs text-[#5A6760] hover:text-[#15231C] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    disabled={reviewSubmitting || !reviewComment}
                    className="flex-[2] py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {reviewSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>Publish Review</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
