import { useState, FormEvent, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Check,
  X,
  Plus,
  Minus,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  AlertCircle,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { Tour, TourPackage } from '../../types';
import {
  resolvePackageBookingModel,
  getDefaultActiveBookingModel,
  normalizeSingleTandemPricing,
  calculateSingleTandemBreakdown,
  formatRideOptionsSummary,
  getTourStartingPriceInfo,
} from '../../lib/pricingUtils';
import { cn } from '../../lib/utils';
import FormattedPrice from '../FormattedPrice';
import SingleTandemPriceTable from './SingleTandemPriceTable';
import { motion, AnimatePresence } from 'motion/react';
import { db } from '../../lib/convexDb';
import { doc, onSnapshot } from '../../lib/convexDb';

interface BookingFormProps {
  tour: Tour;
  selectedPackage?: TourPackage | null;
  initialAdults?: number;
  initialChildren?: number;
  onSelectPackage?: (pkg: TourPackage) => void;
}

export default function BookingForm({
  tour,
  selectedPackage,
  initialAdults,
  initialChildren,
  onSelectPackage,
}: BookingFormProps) {
  const navigate = useNavigate();
  const [date, setDate] = useState('');
  const [selectedTime, setSelectedTime] = useState(tour.timeSlots?.[0] || '');
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [adults, setAdults] = useState(initialAdults ?? 2);
  const [children, setChildren] = useState(initialChildren ?? 0);
  const [singleCount, setSingleCount] = useState(1);
  const [tandemCount, setTandemCount] = useState(0);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Sync guest counts when updated from Package Detail Modal
  useEffect(() => {
    if (typeof initialAdults === 'number' && initialAdults >= 1) {
      setAdults(initialAdults);
    }
  }, [initialAdults]);

  useEffect(() => {
    if (typeof initialChildren === 'number' && initialChildren >= 0) {
      setChildren(initialChildren);
    }
  }, [initialChildren]);

  // Inventory tracking
  const [currentInventory, setCurrentInventory] = useState<{ bookedCount: number; max: number } | null>(null);

  useEffect(() => {
    if (!tour || !date) {
      setCurrentInventory(null);
      return;
    }
    const inventoryId = `${tour.id}_${date}_${selectedTime || 'daily'}`;
    const unsub = onSnapshot(
      doc(db, 'inventory', inventoryId),
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          setCurrentInventory({ bookedCount: data.bookedCount, max: data.maxCapacity });
        } else {
          setCurrentInventory({
            bookedCount: 0,
            max: tour.slotCapacity && selectedTime ? tour.slotCapacity : tour.maxCapacity || 999,
          });
        }
      },
      (err) => {
        console.warn('[BookingForm inventory listener]', err);
      }
    );
    return () => unsub();
  }, [tour, date, selectedTime]);

  const spotsLeft = currentInventory ? Math.max(0, currentInventory.max - currentInventory.bookedCount) : null;
  const isSoldOut = spotsLeft !== null && spotsLeft <= 0;
  const isLowCapacity = spotsLeft !== null && spotsLeft > 0 && spotsLeft <= 5;

  const tourStartingInfo = useMemo(() => getTourStartingPriceInfo(tour), [tour]);
  const activePackage = selectedPackage || tourStartingInfo.cheapestPackage || tour.packages?.[0] || null;
  const packageBookingModel = resolvePackageBookingModel(activePackage, tour);
  const [activeBookingModel, setActiveBookingModel] = useState<'tiered' | 'single_tandem'>(() =>
    getDefaultActiveBookingModel(activePackage, tour)
  );

  useEffect(() => {
    setActiveBookingModel(getDefaultActiveBookingModel(activePackage, tour));
  }, [activePackage?.id, activePackage?.name, activePackage?.bookingModel, tour.bookingModel]);

  const singleTandemConfig = useMemo(
    () => normalizeSingleTandemPricing(activePackage?.singleTandem),
    [activePackage]
  );

  const singleTandemCalc = useMemo(
    () => calculateSingleTandemBreakdown(singleTandemConfig, singleCount, tandemCount),
    [singleTandemConfig, singleCount, tandemCount]
  );

  // Live tiered calculation for active package
  const livePricing = useMemo(() => {
    if (activeBookingModel === 'single_tandem') {
      return {
        adultRate: singleTandemCalc.appliedSingleRate,
        childRate: singleTandemCalc.appliedTandemRate,
        total: singleTandemCalc.total,
        minRequired: 1,
      };
    }

    if (!activePackage || !activePackage.tiers || activePackage.tiers.length === 0) {
      const base = tourStartingInfo.price;
      return {
        adultRate: base,
        childRate: base,
        total: base * (adults + children),
        minRequired: 1,
      };
    }

    const totalPax = adults + children;
    const sorted = [...activePackage.tiers].sort((a, b) => a.minParticipants - b.minParticipants);
    const minRequired = sorted[0]?.minParticipants || 1;
    const matched =
      sorted.find((t) => totalPax >= t.minParticipants && totalPax <= t.maxParticipants) ||
      (totalPax < minRequired ? sorted[0] : sorted[sorted.length - 1]);

    const adultRate = matched?.adultPrice || 0;
    const childRate = matched?.childPrice || 0;
    return {
      adultRate,
      childRate,
      total: adultRate * adults + childRate * children,
      minRequired,
    };
  }, [
    activeBookingModel,
    singleTandemConfig,
    singleTandemCalc,
    activePackage,
    adults,
    children,
    tour.discountPrice,
    tour.regularPrice,
  ]);

  const totalSelectedTravelers =
    activeBookingModel === 'single_tandem' ? singleTandemCalc.totalTravelers : adults + children;
  const underMinPax = activeBookingModel === 'tiered' && adults + children < livePricing.minRequired;

  const handleAvailabilityCheck = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!date) {
      setFormError('Please select a preferred tour date first.');
      setShowDatePicker(true);
      return;
    }

    if (activeBookingModel === 'single_tandem') {
      if (singleTandemCalc.totalUnits <= 0) {
        setFormError('Please select at least 1 Single or Tandem option.');
        return;
      }
      const params = new URLSearchParams({
        date,
        bookingModel: 'single_tandem',
        singleCount: String(singleTandemCalc.singleCount),
        tandemCount: String(singleTandemCalc.tandemCount),
        adults: String(Math.max(1, singleTandemCalc.totalTravelers)),
        children: '0',
      });
      if (selectedTime) params.set('time', selectedTime);
      if (activePackage?.name) params.set('package', activePackage.name);
      navigate(`/checkout/${tour.id}?${params.toString()}`);
      return;
    }

    const params = new URLSearchParams({
      date,
      bookingModel: 'tiered',
      adults: String(adults),
      children: String(children),
    });
    if (selectedTime) params.set('time', selectedTime);
    if (activePackage?.name) params.set('package', activePackage.name);

    navigate(`/checkout/${tour.id}?${params.toString()}`);
  };

  if (!tour.packages || tour.packages.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#E6DDD0] bg-[#FAF7F2] p-8 text-center text-[#5A6760]">
        <p className="font-semibold text-[#15231C]">Booking packages are being updated.</p>
        <p className="mt-1 text-xs">Please contact our concierge for custom availability.</p>
      </div>
    );
  }

  return (
    <div
      id="package"
      className="rounded-2xl border border-[#E6DDD0] bg-white p-6 shadow-[0_18px_45px_rgba(22,51,38,0.08)] scroll-mt-[116px]"
    >
      {/* Price Header */}
      <div className="mb-5 pb-5 border-b border-[#EFE8DC] flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B86B1E]">
          {activePackage ? 'Estimated Package Total' : 'Starting From'}
        </span>
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <span className="text-3xl font-bold text-[#163326] tracking-tight font-serif tabular-nums">
            <FormattedPrice amount={livePricing.total > 0 ? livePricing.total : tourStartingInfo.price} />
          </span>
          {!selectedPackage && tourStartingInfo.hasDiscount && (
            <span className="text-sm text-[#85918A] line-through tabular-nums">
              <FormattedPrice amount={tourStartingInfo.originalPrice} />
            </span>
          )}
        </div>
        <p className="text-xs text-[#5A6760] tabular-nums">
          {activeBookingModel === 'single_tandem' ? (
            singleTandemCalc.totalUnits > 0 ? (
              <>
                {formatRideOptionsSummary(
                  singleTandemCalc.singleCount,
                  singleTandemCalc.tandemCount,
                  singleTandemConfig.singleLabel,
                  singleTandemConfig.tandemLabel
                )}{' '}
                · {singleTandemCalc.totalTravelers}{' '}
                {singleTandemCalc.totalTravelers === 1 ? 'traveler' : 'travelers'}
              </>
            ) : (
              'Select Single or Tandem units below'
            )
          ) : (
            <>
              For {adults} {adults === 1 ? 'adult' : 'adults'}
              {children > 0 ? ` · ${children} ${children === 1 ? 'child' : 'children'}` : ''}
              {livePricing.adultRate > 0 && (
                <>
                  {' '}
                  (<FormattedPrice amount={livePricing.adultRate} />/adult)
                </>
              )}
            </>
          )}
        </p>
      </div>

      {/* Selected Package Indicator (NEVER truncated) */}
      {activePackage && (
        <div className="mb-5 rounded-xl bg-[#FAF7F2] border border-[#E6DDD0] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#163326]">
              <Layers className="h-3.5 w-3.5 text-[#B86B1E]" /> Selected Package
            </span>
            {tour.packages.length > 1 && (
              <a
                href="#tour-packages"
                className="text-xs font-semibold text-[#B86B1E] hover:underline whitespace-nowrap"
              >
                Compare all ({tour.packages.length})
              </a>
            )}
          </div>
          <p className="text-sm font-bold text-[#15231C] leading-snug whitespace-normal break-words">
            {activePackage.name}
          </p>
          {tour.packages.length > 1 && onSelectPackage && (
            <div className="pt-1">
              <label htmlFor="quick-package-select" className="sr-only">
                Switch package
              </label>
              <select
                id="quick-package-select"
                value={activePackage.name}
                onChange={(e) => {
                  const found = tour.packages.find((p) => p.name === e.target.value);
                  if (found) onSelectPackage(found);
                }}
                className="w-full rounded-lg border border-[#E0D6C6] bg-white px-3 py-2 text-xs font-medium text-[#15231C] focus:border-[#163326] focus:outline-none"
              >
                {tour.packages.map((p, idx) => (
                  <option key={p.id || idx} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
        >
          <AlertCircle className="h-4 w-4 text-[#B86B1E] shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      <form id="tour-booking-form" onSubmit={handleAvailabilityCheck} className="space-y-5">
        {/* Date Picker Dropdown */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-[#3C4B43] text-left block">1. Select Date</label>
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowDatePicker(!showDatePicker)}
              aria-expanded={showDatePicker}
              className={cn(
                'w-full min-h-[48px] flex items-center justify-between px-4 py-3 rounded-xl border transition-all',
                date
                  ? 'border-[#163326]/30 bg-[#FAF7F2]'
                  : 'border-[#E6DDD0] bg-[#FAF7F2]/60 hover:border-[#B86B1E]'
              )}
            >
              <div className="flex items-center gap-3">
                <Calendar className={cn('h-4 w-4', date ? 'text-[#B86B1E]' : 'text-[#738079]')} />
                <span className={cn('text-sm font-semibold', date ? 'text-[#15231C]' : 'text-[#738079]')}>
                  {date ? new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { dateStyle: 'medium' }) : 'Choose your date'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {date && (
                  <span
                    className={cn(
                      'text-[11px] font-semibold flex items-center gap-1',
                      isSoldOut ? 'text-red-700' : isLowCapacity ? 'text-[#B86B1E]' : 'text-[#163326]'
                    )}
                  >
                    {isSoldOut ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                    {isSoldOut ? 'Sold Out' : isLowCapacity ? `${spotsLeft} left` : 'Available'}
                  </span>
                )}
                <ChevronDown className={cn('h-4 w-4 transition-transform text-[#738079]', showDatePicker && 'rotate-180')} />
              </div>
            </button>

            <AnimatePresence>
              {showDatePicker && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 4, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  className="absolute top-full left-0 right-0 z-[60] bg-white rounded-xl shadow-2xl border border-[#E6DDD0] p-4"
                >
                  <div className="flex items-center justify-between mb-3">
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(currentMonth);
                        d.setMonth(d.getMonth() - 1);
                        setCurrentMonth(d);
                      }}
                      aria-label="Previous month"
                      className="h-9 w-9 flex items-center justify-center hover:bg-[#F3EDE2] rounded-lg transition-colors text-[#3C4B43]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="font-bold text-[#15231C] text-xs">
                      {currentMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(currentMonth);
                        d.setMonth(d.getMonth() + 1);
                        setCurrentMonth(d);
                      }}
                      aria-label="Next month"
                      className="h-9 w-9 flex items-center justify-center hover:bg-[#F3EDE2] rounded-lg transition-colors text-[#3C4B43]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-1 mb-2">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                      <div key={d} className="text-center text-[10px] font-bold text-[#738079] uppercase">
                        {d}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).getDay() }).map(
                      (_, i) => (
                        <div key={`empty-${i}`} className="aspect-square" />
                      )
                    )}
                    {Array.from({
                      length: new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0).getDate(),
                    }).map((_, i) => {
                      const d = i + 1;
                      const dateObj = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), d);
                      const isPast = dateObj < new Date(new Date().setHours(0, 0, 0, 0));
                      const dateString = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(
                        2,
                        '0'
                      )}-${String(dateObj.getDate()).padStart(2, '0')}`;
                      const isSelected = date === dateString;

                      return (
                        <button
                          key={d}
                          type="button"
                          disabled={isPast}
                          onClick={() => {
                            setDate(dateString);
                            setFormError(null);
                            setShowDatePicker(false);
                          }}
                          className={cn(
                            'aspect-square rounded-lg text-xs font-semibold transition-all flex items-center justify-center tabular-nums',
                            isSelected
                              ? 'bg-[#163326] text-white'
                              : isPast
                              ? 'text-[#C6BEB2] cursor-not-allowed'
                              : 'text-[#15231C] hover:bg-[#F3EDE2] hover:text-[#163326]'
                          )}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Time Picker */}
        {tour.timeSlots && tour.timeSlots.length > 0 && (
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#3C4B43] block text-left">2. Preferred Time</label>
            <div className="grid grid-cols-3 gap-2">
              {tour.timeSlots.map((time) => (
                <button
                  key={time}
                  type="button"
                  onClick={() => setSelectedTime(time)}
                  className={cn(
                    'min-h-[40px] py-2 rounded-lg text-xs font-semibold border transition-all cursor-pointer tabular-nums',
                    selectedTime === time
                      ? 'bg-[#163326] border-[#163326] text-white'
                      : 'bg-[#FAF7F2] border-[#E6DDD0] text-[#3C4B43] hover:border-[#163326]'
                  )}
                >
                  {time}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Booking Model Switcher (when package supports both models) */}
        {packageBookingModel === 'both' && (
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#3C4B43] block text-left">
              Booking Model
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#FAF7F2] border border-[#E6DDD0]">
              <button
                type="button"
                onClick={() => setActiveBookingModel('tiered')}
                className={cn(
                  'min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap',
                  activeBookingModel === 'tiered'
                    ? 'bg-[#163326] text-white'
                    : 'text-[#3C4B43] hover:text-[#15231C]'
                )}
              >
                Group Tiered
              </button>
              <button
                type="button"
                onClick={() => setActiveBookingModel('single_tandem')}
                className={cn(
                  'min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap',
                  activeBookingModel === 'single_tandem'
                    ? 'bg-[#163326] text-white'
                    : 'text-[#3C4B43] hover:text-[#15231C]'
                )}
              >
                Single / Tandem
              </button>
            </div>
          </div>
        )}

        {/* Participant / Single-Tandem Picker */}
        <div className="space-y-2.5">
          <label className="text-xs font-semibold text-[#3C4B43] block text-left">
            {tour.timeSlots && tour.timeSlots.length > 0 ? '3' : '2'}.{' '}
            {activeBookingModel === 'single_tandem' ? 'Single / Tandem Options' : 'Travelers'}
          </label>

          {activeBookingModel === 'single_tandem' ? (
            <div className="space-y-3">
              <SingleTandemPriceTable
                config={singleTandemConfig}
                activeTierIndex={singleTandemCalc.matchedTierIndex}
                compact
              />

              {singleTandemConfig.singleEnabled && (
                <div className="flex items-center justify-between px-4 py-3 bg-[#FAF7F2] rounded-xl border border-[#E6DDD0]">
                  <div className="flex flex-col">
                    <span className="font-semibold text-[#15231C] text-sm">
                      {singleTandemConfig.singleLabel}
                    </span>
                    <span className="text-xs text-[#6B7871] tabular-nums">
                      1 person / ride · <FormattedPrice amount={singleTandemCalc.appliedSingleRate} />/person
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label={`Decrease ${singleTandemConfig.singleLabel}`}
                      onClick={() => setSingleCount(Math.max(0, singleCount - 1))}
                      className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                      disabled={singleCount <= 0}
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-6 text-center font-bold text-base text-[#15231C] tabular-nums">
                      {singleCount}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase ${singleTandemConfig.singleLabel}`}
                      disabled={
                        singleCount >= (singleTandemConfig.singleMaxQty || 30) ||
                        (spotsLeft !== null && totalSelectedTravelers + 1 > spotsLeft)
                      }
                      onClick={() => setSingleCount(singleCount + 1)}
                      className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {singleTandemConfig.tandemEnabled && (
                <div className="flex items-center justify-between px-4 py-3 bg-[#FAF7F2] rounded-xl border border-[#E6DDD0]">
                  <div className="flex flex-col">
                    <span className="font-semibold text-[#15231C] text-sm">
                      {singleTandemConfig.tandemLabel}
                    </span>
                    <span className="text-xs text-[#6B7871] tabular-nums">
                      2 persons / ride · <FormattedPrice amount={singleTandemCalc.appliedTandemRate} />/person
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label={`Decrease ${singleTandemConfig.tandemLabel}`}
                      onClick={() => setTandemCount(Math.max(0, tandemCount - 1))}
                      className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                      disabled={tandemCount <= 0}
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-6 text-center font-bold text-base text-[#15231C] tabular-nums">
                      {tandemCount}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase ${singleTandemConfig.tandemLabel}`}
                      disabled={
                        tandemCount >= (singleTandemConfig.tandemMaxQty || 30) ||
                        (spotsLeft !== null && totalSelectedTravelers + 2 > spotsLeft)
                      }
                      onClick={() => setTandemCount(tandemCount + 1)}
                      className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-4 py-3 bg-[#FAF7F2] rounded-xl border border-[#E6DDD0]">
                <div className="flex flex-col">
                  <span className="font-semibold text-[#15231C] text-sm">Adults</span>
                  <span className="text-xs text-[#6B7871]">Age 12+</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Decrease adults"
                    onClick={() => setAdults(Math.max(1, adults - 1))}
                    className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                    disabled={adults <= 1}
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-6 text-center font-bold text-base text-[#15231C] tabular-nums">{adults}</span>
                  <button
                    type="button"
                    aria-label="Increase adults"
                    disabled={spotsLeft !== null && adults + children + 1 > spotsLeft}
                    onClick={() => setAdults(adults + 1)}
                    className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between px-4 py-3 bg-[#FAF7F2] rounded-xl border border-[#E6DDD0]">
                <div className="flex flex-col">
                  <span className="font-semibold text-[#15231C] text-sm">Children</span>
                  <span className="text-xs text-[#6B7871]">Age 3–11</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Decrease children"
                    onClick={() => setChildren(Math.max(0, children - 1))}
                    className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                    disabled={children <= 0}
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-6 text-center font-bold text-base text-[#15231C] tabular-nums">{children}</span>
                  <button
                    type="button"
                    aria-label="Increase children"
                    disabled={spotsLeft !== null && adults + children + 1 > spotsLeft}
                    onClick={() => setChildren(children + 1)}
                    className="h-10 w-10 rounded-full border border-[#D8CEC0] bg-white flex items-center justify-center text-[#163326] hover:border-[#163326] disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}

          {underMinPax && (
            <p className="text-xs text-[#B86B1E] font-medium">
              Note: This package requires at least {livePricing.minRequired} travelers.
            </p>
          )}
          {spotsLeft !== null && totalSelectedTravelers > spotsLeft && (
            <p className="text-xs text-red-700 font-semibold text-center">
              Only {spotsLeft} spots remaining for this date.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={
            isSoldOut ||
            (spotsLeft !== null && totalSelectedTravelers > spotsLeft) ||
            (activeBookingModel === 'single_tandem' && singleTandemCalc.totalUnits <= 0)
          }
          className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#B86B1E] px-6 py-3.5 font-semibold text-white hover:bg-[#9E5A16] transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span>
            {isSoldOut
              ? 'Sold Out'
              : spotsLeft !== null && totalSelectedTravelers > spotsLeft
              ? 'Not Enough Spots'
              : 'Continue to Booking'}
          </span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
