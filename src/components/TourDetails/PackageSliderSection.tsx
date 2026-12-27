import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Map,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  X,
  AlertCircle,
  ExternalLink,
  Car,
  Ticket,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Tour,
  TourPackage,
  PricingTier as PackageTier,
  PackageItineraryStep,
  ImportantInfoSection,
} from '../../types';
import {
  resolvePackageBookingModel,
  getDefaultActiveBookingModel,
  normalizeSingleTandemPricing,
  calculateSingleTandemBreakdown,
  getSingleTandemStartingRates,
  getPackageStartingPriceInfo,
  getTourStartingPriceInfo,
  formatRideOptionsSummary,
} from '../../lib/pricingUtils';
import { getPackageLogisticsInfo } from '../../lib/packageLogistics';
import FormattedPrice from '../FormattedPrice';
import SmartImage from '../SmartImage';
import SingleTandemPriceTable from './SingleTandemPriceTable';
import {
  ModernTimePicker,
  calculateTieredPackageQuote,
  formatParticipantSummary,
  formatReadableDate,
} from './BookingControls';
import { cn } from '../../lib/utils';

export const DEFAULT_TOUR_TIME_SLOTS = ['07:00', '08:00', '09:00', '10:00', '13:00'];

export interface RequestAvailabilityModalOptions {
  initialStep?: 'date' | 'participants';
  confirmLabel?: string;
  helperText?: string;
  onComplete?: () => void;
}

interface PackageSliderSectionProps {
  tour: Tour;
  selectedPackageName?: string | null;
  onSelectPackage?: (pkg: TourPackage | null) => void;
  selectedDate?: string;
  onSelectDate?: (date: string) => void;
  selectedTime?: string;
  onSelectTime?: (time: string) => void;
  selectedParticipants?: number;
  onSelectParticipants?: (count: number) => void;
  selectedChildren?: number;
  onSelectChildren?: (count: number) => void;
  availabilityCheckTick?: number;
  externalOpenBookingTrigger?: number;
  onRequestDateAndParticipants?: (options?: RequestAvailabilityModalOptions) => void;
}

type DetailModalTab = 'itinerary' | 'inclusions' | 'info' | 'description';

function toLocalYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatShortDate(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dateObj = new Date(y, (m || 1) - 1, d || 1);
  return dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getLowestTierPrice(
  pkg: TourPackage,
  fallbackPrice: number,
  tour?: Pick<Tour, 'bookingModel'> | null
): number {
  return getPackageStartingPriceInfo(pkg, fallbackPrice, tour).price;
}

export function getTierDisplayLabel(tier: PackageTier): string {
  const min = Number(tier.minParticipants) || 1;
  const max = Number(tier.maxParticipants) || min;
  if (min === 1 && max === 1) {
    return 'Solo Traveler';
  }
  if (min === max) {
    return `Group of ${min} (Price Per Person)`;
  }
  if (max >= 20) {
    return `Group of ${min}+ (Price Per Person)`;
  }
  return `Group of ${min}–${max} (Price Per Person)`;
}

export default function PackageSliderSection({
  tour,
  selectedPackageName,
  onSelectPackage,
  selectedDate: externalDate,
  onSelectDate: onExternalSelectDate,
  selectedTime: externalTime,
  onSelectTime: onExternalSelectTime,
  selectedParticipants: externalParticipants,
  onSelectParticipants: onExternalSelectParticipants,
  selectedChildren: externalChildren,
  onSelectChildren: onExternalSelectChildren,
  availabilityCheckTick,
  externalOpenBookingTrigger,
  onRequestDateAndParticipants,
}: PackageSliderSectionProps) {
  const navigate = useNavigate();

  const packages = tour.packages || [];
  const tourPriceInfo = useMemo(() => getTourStartingPriceInfo(tour), [tour]);
  const fallbackTourPrice = tourPriceInfo.price;
  const cheapestIdx = useMemo(() => {
    if (packages.length === 0) return -1;
    return tourPriceInfo.cheapestPackageIndex >= 0 ? tourPriceInfo.cheapestPackageIndex : 0;
  }, [packages.length, tourPriceInfo.cheapestPackageIndex]);

  const initialIdx = useMemo(() => {
    if (packages.length === 0) return null;
    if (selectedPackageName) {
      const idx = packages.findIndex((p) => p.name === selectedPackageName);
      if (idx >= 0) return idx;
    }
    return null;
  }, []);

  // Quick upcoming dates (Tomorrow + next 3 days)
  const quickDates = useMemo(() => {
    const list: { ymd: string; label: string; shortLabel: string }[] = [];
    const now = new Date();
    for (let i = 1; i <= 4; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const ymd = toLocalYMD(d);
      const shortLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      list.push({
        ymd,
        label: i === 1 ? 'Tomorrow' : shortLabel,
        shortLabel,
      });
    }
    return list;
  }, []);

  // Selected package index + expanded accordion index (all packages start collapsed so every option is visible)
  const [selectedIdx, setSelectedIdx] = useState<number | null>(initialIdx);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  // Optional smart quick filter when a tour has mixed ticket or transfer packages
  const [ticketFilter, setTicketFilter] = useState<'all' | 'included' | 'excluded'>('all');
  const [transferFilter, setTransferFilter] = useState<'all' | 'private_transfer' | 'shared_transfer' | 'meet_on_location'>('all');
  // Which package is currently being inspected in the "Package details" modal
  const [detailsIdx, setDetailsIdx] = useState<number>(initialIdx ?? (cheapestIdx >= 0 ? cheapestIdx : 0));

  // Precompute logistics metadata for every package for clean comparison & smart filtering
  const packageMetaList = useMemo(
    () =>
      packages.map((pkg, idx) => ({
        pkg,
        idx,
        logistics: getPackageLogisticsInfo(pkg, tour),
        priceInfo: getPackageStartingPriceInfo(pkg, fallbackTourPrice, tour),
      })),
    [packages, tour, fallbackTourPrice]
  );

  const hasMixedTickets = useMemo(() => {
    const hasIncluded = packageMetaList.some((m) => m.logistics.ticketsIncluded === true);
    const hasExcluded = packageMetaList.some((m) => m.logistics.ticketsIncluded === false);
    return packages.length >= 2 && hasIncluded && hasExcluded;
  }, [packageMetaList, packages.length]);

  const distinctTransferModes = useMemo(() => {
    const modes = new Set(packageMetaList.map((m) => m.logistics.transferMode));
    return Array.from(modes);
  }, [packageMetaList]);

  const hasMixedTransfers = packages.length >= 2 && distinctTransferModes.length > 1;

  const filteredPackageMeta = useMemo(() => {
    return packageMetaList.filter((item) => {
      if (ticketFilter === 'included' && item.logistics.ticketsIncluded !== true) return false;
      if (ticketFilter === 'excluded' && item.logistics.ticketsIncluded !== false) return false;
      if (transferFilter !== 'all' && item.logistics.transferMode !== transferFilter) return false;
      return true;
    });
  }, [packageMetaList, ticketFilter, transferFilter]);

  // Sync external selectedPackageName if changed (never auto-expand)
  useEffect(() => {
    if (selectedPackageName === null || selectedPackageName === undefined) {
      if (selectedPackageName === null) {
        setSelectedIdx(null);
        setExpandedIdx(null);
      }
      return;
    }
    const idx = packages.findIndex((p) => p.name === selectedPackageName);
    if (idx >= 0 && idx !== selectedIdx) {
      setSelectedIdx(idx);
      setDetailsIdx(idx);
    }
  }, [selectedPackageName, packages, tour.id]);

  const activePackage: TourPackage | null =
    selectedIdx !== null && packages[selectedIdx] ? packages[selectedIdx] : null;
  const inspectedPackage: TourPackage | null =
    packages[detailsIdx] || activePackage || packages[0] || null;

  // Resolved time slots (uses tour.timeSlots if configured, else standard Bali start times)
  const tourTimeSlots = useMemo(
    () =>
      Array.isArray(tour.timeSlots)
        ? tour.timeSlots.map((s) => String(s || '').trim()).filter(Boolean)
        : [],
    [tour.timeSlots]
  );
  const effectiveTimeSlots =
    tourTimeSlots.length > 0 ? tourTimeSlots : DEFAULT_TOUR_TIME_SLOTS;

  // Participation Date, Start Time, and Adults / Children state (synced with external sidebar props when provided)
  const [internalDate, setInternalDate] = useState<string>(externalDate || '');
  const selectedDate = externalDate !== undefined ? externalDate : internalDate;
  const setSelectedDate = (nextDate: string) => {
    setInternalDate(nextDate);
    if (onExternalSelectDate) onExternalSelectDate(nextDate);
  };

  const [internalAdults, setInternalAdults] = useState<number>(externalParticipants ?? 2);
  const selectedAdults =
    externalParticipants !== undefined ? externalParticipants : internalAdults;
  const setSelectedAdults = (next: number) => {
    const safe = Math.max(1, Math.min(30, next));
    setInternalAdults(safe);
    if (onExternalSelectParticipants) onExternalSelectParticipants(safe);
  };

  const [internalChildren, setInternalChildren] = useState<number>(externalChildren ?? 0);
  const selectedChildren =
    externalChildren !== undefined ? externalChildren : internalChildren;
  const setSelectedChildren = (next: number) => {
    const safe = Math.max(0, Math.min(20, next));
    setInternalChildren(safe);
    if (onExternalSelectChildren) onExternalSelectChildren(safe);
  };

  const [internalTime, setInternalTime] = useState<string>(
    externalTime || effectiveTimeSlots[0] || ''
  );
  const selectedTime =
    externalTime !== undefined ? externalTime : internalTime;
  const setSelectedTime = (nextTime: string) => {
    setInternalTime(nextTime);
    if (onExternalSelectTime) onExternalSelectTime(nextTime);
  };

  useEffect(() => {
    if (effectiveTimeSlots.length === 0) return;
    if (!selectedTime || (tourTimeSlots.length > 0 && !tourTimeSlots.includes(selectedTime))) {
      setSelectedTime(effectiveTimeSlots[0]);
    }
  }, [tour.id, tourTimeSlots.join('|')]);

  const [availabilityPulse, setAvailabilityPulse] = useState(false);
  const [timePickerPkgIdx, setTimePickerPkgIdx] = useState<number | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());

  // Modals state
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [detailsTab, setDetailsTab] = useState<DetailModalTab>('itinerary');
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);

  // Tier & Single/Tandem selection state inside "Booking options" modal & inline Single/Tandem
  const [activeBookingModel, setActiveBookingModel] = useState<'tiered' | 'single_tandem'>('tiered');
  const [activeTierIdx, setActiveTierIdx] = useState<number | null>(null);
  const [activeTierCount, setActiveTierCount] = useState<number>(0);
  const [singleCount, setSingleCount] = useState<number>(0);
  const [tandemCount, setTandemCount] = useState<number>(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Highlight left-side package list when user clicks "Check availability" (keep packages collapsed so all options stay visible)
  useEffect(() => {
    if (!availabilityCheckTick || availabilityCheckTick <= 0) return;
    setAvailabilityPulse(true);
    const timer = window.setTimeout(() => setAvailabilityPulse(false), 1600);
    return () => window.clearTimeout(timer);
  }, [availabilityCheckTick]);

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  };

  const prefillParticipantsForPackage = (pkg: TourPackage | null, rawCount?: number) => {
    const targetCount = Math.max(1, Number(rawCount) || 1);
    if (!pkg) {
      setActiveTierIdx(null);
      setActiveTierCount(0);
      setSingleCount(0);
      setTandemCount(0);
      return;
    }
    const defaultModel = getDefaultActiveBookingModel(pkg, tour);
    setActiveBookingModel(defaultModel);

    if (defaultModel === 'single_tandem') {
      const cfg = normalizeSingleTandemPricing(pkg.singleTandem);
      setActiveTierIdx(null);
      setActiveTierCount(0);
      if (cfg.singleEnabled) {
        setSingleCount(Math.min(targetCount, cfg.singleMaxQty || 20));
        setTandemCount(0);
      } else if (cfg.tandemEnabled) {
        setSingleCount(0);
        setTandemCount(Math.min(Math.max(1, Math.ceil(targetCount / 2)), cfg.tandemMaxQty || 30));
      } else {
        setSingleCount(0);
        setTandemCount(0);
      }
      return;
    }

    setSingleCount(0);
    setTandemCount(0);
    const tiers: PackageTier[] =
      pkg.tiers && pkg.tiers.length > 0
        ? [...pkg.tiers].sort((a, b) => b.minParticipants - a.minParticipants)
        : [
            {
              minParticipants: 1,
              maxParticipants: 99,
              adultPrice: fallbackTourPrice,
              childPrice: fallbackTourPrice,
            },
          ];

    let matchedIdx = tiers.findIndex((t) => {
      const min = Math.max(1, Number(t.minParticipants) || 1);
      const max = Math.max(min, Number(t.maxParticipants) || min);
      return targetCount >= min && targetCount <= max;
    });

    if (matchedIdx < 0) {
      // Pick closest tier (smallest minParticipants if under minimum, else largest tier)
      const smallestMinIdx = tiers.length - 1;
      const smallestMin = Math.max(1, Number(tiers[smallestMinIdx]?.minParticipants) || 1);
      matchedIdx = targetCount < smallestMin ? smallestMinIdx : 0;
    }

    const matchedTier = tiers[matchedIdx];
    const min = Math.max(1, Number(matchedTier?.minParticipants) || 1);
    const max = Math.max(min, Number(matchedTier?.maxParticipants) || min);
    const clampedCount = Math.min(max, Math.max(min, targetCount));

    setActiveTierIdx(matchedIdx);
    setActiveTierCount(clampedCount);
  };

  // Allow external trigger (e.g. sticky mobile/desktop "Book now" button) to open the Booking options sheet pre-filled
  useEffect(() => {
    if (externalOpenBookingTrigger && externalOpenBookingTrigger > 0 && packages.length > 0) {
      let targetIdx = selectedIdx;
      if (targetIdx === null || !packages[targetIdx]) {
        const fallbackIdx = cheapestIdx >= 0 ? cheapestIdx : 0;
        targetIdx = fallbackIdx;
        setSelectedIdx(fallbackIdx);
        setExpandedIdx(fallbackIdx);
        setDetailsIdx(fallbackIdx);
        if (onSelectPackage && packages[fallbackIdx]) {
          onSelectPackage(packages[fallbackIdx]);
        }
      }
      if (!selectedDate && quickDates.length > 0) {
        setSelectedDate(quickDates[0].ymd);
      }
      if (!selectedTime && effectiveTimeSlots.length > 0) {
        setSelectedTime(effectiveTimeSlots[0]);
      }
      if (externalParticipants && externalParticipants > 0) {
        prefillParticipantsForPackage(packages[targetIdx] || null, externalParticipants);
      }
      setShowBookingModal(true);
    }
  }, [externalOpenBookingTrigger, packages.length]);

  // Sync default booking model and pre-fill participants when switching packages
  useEffect(() => {
    if (externalParticipants && externalParticipants > 0 && activePackage) {
      prefillParticipantsForPackage(activePackage, externalParticipants);
    } else {
      setActiveTierIdx(null);
      setActiveTierCount(0);
      setSingleCount(0);
      setTandemCount(0);
      setActiveBookingModel(getDefaultActiveBookingModel(activePackage, tour));
    }
  }, [selectedIdx, activePackage, tour.bookingModel]);

  // Lock body scroll when any modal is open
  useEffect(() => {
    const anyModalOpen =
      showBookingModal || showDetailsModal || showCalendarModal || Boolean(lightboxImage);
    if (!anyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxImage) setLightboxImage(null);
        else if (showCalendarModal) setShowCalendarModal(false);
        else if (showDetailsModal) setShowDetailsModal(false);
        else if (showBookingModal) setShowBookingModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showBookingModal, showDetailsModal, showCalendarModal, lightboxImage]);

  // Sorted tiers for the active package (largest group at top down to Solo Traveler)
  const displayTiers: PackageTier[] = useMemo(() => {
    if (!activePackage) return [];
    if (!activePackage.tiers || activePackage.tiers.length === 0) {
      return [
        {
          minParticipants: 1,
          maxParticipants: 99,
          adultPrice: fallbackTourPrice,
          childPrice: fallbackTourPrice,
        },
      ];
    }
    return [...activePackage.tiers].sort((a, b) => b.minParticipants - a.minParticipants);
  }, [activePackage, fallbackTourPrice]);

  // Helper to resolve inclusions & exclusions for any package
  const getPackageInclusions = (pkg: TourPackage | null) => {
    if (!pkg) return [];
    const list = (pkg.inclusions || []).filter((i) => i.trim() !== '');
    return list.length > 0 ? list : (tour.inclusions || []).filter((i) => i.trim() !== '');
  };

  const getPackageExclusions = (pkg: TourPackage | null) => {
    if (!pkg) return [];
    const list = (pkg.exclusions || []).filter((i) => i.trim() !== '');
    return list.length > 0 ? list : (tour.exclusions || []).filter((i) => i.trim() !== '');
  };

  // Resolved data for the inspected package inside "Package details" modal
  const inspectedItinerary: PackageItineraryStep[] = useMemo(() => {
    if (!inspectedPackage) return [];
    if (inspectedPackage.itinerary && inspectedPackage.itinerary.length > 0) {
      return inspectedPackage.itinerary;
    }
    return (tour.itinerary || []).map((item, idx) => ({
      stepNumber: item.day || idx + 1,
      title: item.title,
      description: item.description,
      locationNote:
        typeof item.pickup === 'object'
          ? item.pickup?.description
          : (item.pickup as string | undefined),
      image: item.image || (typeof item.pickup === 'object' ? item.pickup?.image : undefined),
    }));
  }, [inspectedPackage, tour.itinerary]);

  const inspectedInclusions = useMemo(
    () => getPackageInclusions(inspectedPackage),
    [inspectedPackage, tour.inclusions]
  );

  const inspectedExclusions = useMemo(() => {
    if (!inspectedPackage) return [];
    const list = (inspectedPackage.exclusions || []).filter((i) => i.trim() !== '');
    return list.length > 0 ? list : (tour.exclusions || []).filter((i) => i.trim() !== '');
  }, [inspectedPackage, tour.exclusions]);

  const inspectedInfoSections: ImportantInfoSection[] = useMemo(() => {
    if (!inspectedPackage) return [];
    if (
      inspectedPackage.importantInfoSections &&
      inspectedPackage.importantInfoSections.length > 0
    ) {
      return inspectedPackage.importantInfoSections;
    }
    return tour.infoSections || [];
  }, [inspectedPackage, tour.infoSections]);

  const inspectedImportantNotes = useMemo(() => {
    if (!inspectedPackage) return '';
    return inspectedPackage.importantInfo || tour.importantInfo || '';
  }, [inspectedPackage, tour.importantInfo]);

  const activeStartingInfo = useMemo(() => {
    if (!activePackage) return { price: fallbackTourPrice, unitLabel: '/ person' };
    return getPackageStartingPriceInfo(activePackage, fallbackTourPrice, tour);
  }, [activePackage, fallbackTourPrice, tour]);

  const inspectedStartingInfo = useMemo(() => {
    if (!inspectedPackage) return { price: fallbackTourPrice, unitLabel: '/ person' };
    return getPackageStartingPriceInfo(inspectedPackage, fallbackTourPrice, tour);
  }, [inspectedPackage, fallbackTourPrice, tour]);

  const activePackageBookingModel = useMemo(
    () => resolvePackageBookingModel(activePackage, tour),
    [activePackage, tour]
  );

  const activeSingleTandemConfig = useMemo(
    () => normalizeSingleTandemPricing(activePackage?.singleTandem),
    [activePackage]
  );

  const singleTandemCalc = useMemo(
    () => calculateSingleTandemBreakdown(activeSingleTandemConfig, singleCount, tandemCount),
    [activeSingleTandemConfig, singleCount, tandemCount]
  );

  const handleSelectPackageIdx = (idx: number, _source?: 'page' | 'modal', allowToggleCollapse = false) => {
    if (allowToggleCollapse && selectedIdx === idx && expandedIdx === idx) {
      setExpandedIdx(null);
      return;
    }
    setSelectedIdx(idx);
    setExpandedIdx(idx);
    setDetailsIdx(idx);
    if (onSelectPackage && packages[idx]) {
      onSelectPackage(packages[idx]);
    }
  };

  const openDetailsForPackage = (idx: number, tab: DetailModalTab = 'itinerary') => {
    setDetailsIdx(idx);
    setDetailsTab(tab);
    setShowDetailsModal(true);
  };

  // Handle + / - stepper on a tier row inside "Booking options" modal
  const handleTierIncrement = (tIdx: number, tier: PackageTier) => {
    const min = Math.max(1, Number(tier.minParticipants) || 1);
    const max = Math.max(min, Number(tier.maxParticipants) || min);
    const label = getTierDisplayLabel(tier);

    if (!selectedDate && quickDates.length > 0) {
      setSelectedDate(quickDates[0].ymd);
    }

    if (activeTierIdx !== tIdx || activeTierCount === 0) {
      setActiveTierIdx(tIdx);
      setActiveTierCount(min);
      if (onExternalSelectParticipants) onExternalSelectParticipants(min);
      return;
    }

    if (activeTierCount >= max) {
      triggerToast(`${label} You can only select up to ${max}`);
      return;
    }

    const nextCount = activeTierCount + 1;
    setActiveTierCount(nextCount);
    if (onExternalSelectParticipants) onExternalSelectParticipants(nextCount);
  };

  const handleTierDecrement = (tIdx: number, tier: PackageTier) => {
    if (activeTierIdx !== tIdx || activeTierCount === 0) return;
    const min = Math.max(1, Number(tier.minParticipants) || 1);
    if (activeTierCount <= min) {
      setActiveTierIdx(null);
      setActiveTierCount(0);
    } else {
      const nextCount = activeTierCount - 1;
      setActiveTierCount(nextCount);
      if (onExternalSelectParticipants) onExternalSelectParticipants(nextCount);
    }
  };

  const handleSingleAdjust = (delta: number) => {
    if (!activeSingleTandemConfig.singleEnabled) return;
    const maxQty = activeSingleTandemConfig.singleMaxQty || 20;
    const next = singleCount + delta;
    if (next > maxQty) {
      triggerToast(`${activeSingleTandemConfig.singleLabel} maximum is ${maxQty} units per booking`);
      return;
    }
    if (next > 0 && !selectedDate && quickDates.length > 0) {
      setSelectedDate(quickDates[0].ymd);
    }
    setSingleCount(Math.max(0, next));
  };

  const handleTandemAdjust = (delta: number) => {
    if (!activeSingleTandemConfig.tandemEnabled) return;
    const maxQty = activeSingleTandemConfig.tandemMaxQty || 30;
    const next = tandemCount + delta;
    if (next > maxQty) {
      triggerToast(`${activeSingleTandemConfig.tandemLabel} maximum is ${maxQty} units per booking`);
      return;
    }
    if (next > 0 && !selectedDate && quickDates.length > 0) {
      setSelectedDate(quickDates[0].ymd);
    }
    setTandemCount(Math.max(0, next));
  };

  const selectedTierObj = activeTierIdx !== null ? displayTiers[activeTierIdx] : null;
  const bookingModalTotal =
    activeBookingModel === 'single_tandem'
      ? singleTandemCalc.total
      : selectedTierObj
      ? (Number(selectedTierObj.adultPrice) || 0) * activeTierCount
      : 0;

  const handleProceedToCheckout = () => {
    if (!activePackage) {
      triggerToast('Please select a package option first');
      return;
    }
    if (!selectedDate) {
      triggerToast('Please select a participation date first');
      return;
    }
    const chosenTime = selectedTime || effectiveTimeSlots[0] || '';
    if (effectiveTimeSlots.length > 0 && !chosenTime) {
      triggerToast('Please select a start time first');
      return;
    }

    if (activeBookingModel === 'single_tandem') {
      if (singleTandemCalc.totalUnits <= 0) {
        triggerToast('Please select at least 1 Single or Tandem option');
        return;
      }

      const params = new URLSearchParams({
        date: selectedDate,
        bookingModel: 'single_tandem',
        singleCount: String(singleTandemCalc.singleCount),
        tandemCount: String(singleTandemCalc.tandemCount),
        adults: String(Math.max(1, singleTandemCalc.totalTravelers)),
        children: '0',
        package: activePackage.name,
        step: 'addons',
      });
      if (chosenTime) {
        params.set('time', chosenTime);
      }
      setShowBookingModal(false);
      navigate(`/checkout/${tour.id}?${params.toString()}`);
      return;
    }

    if (!selectedTierObj || activeTierCount <= 0) {
      triggerToast('Please select your group size option');
      return;
    }

    const params = new URLSearchParams({
      date: selectedDate,
      bookingModel: 'tiered',
      adults: String(activeTierCount),
      children: String(selectedChildren),
      package: activePackage.name,
      step: 'addons',
    });
    if (chosenTime) {
      params.set('time', chosenTime);
    }
    setShowBookingModal(false);
    navigate(`/checkout/${tour.id}?${params.toString()}`);
  };

  const openInlineTimeStep = (pkg: TourPackage, idx: number) => {
    setInlineError(null);
    handleSelectPackageIdx(idx, 'page', false);
    setTimePickerPkgIdx(idx);
    if (!selectedTime && effectiveTimeSlots.length > 0) {
      setSelectedTime(effectiveTimeSlots[0]);
    }
    prefillParticipantsForPackage(pkg, Math.max(1, selectedAdults + selectedChildren));
  };

  const handleSelectPackageForTime = (pkg: TourPackage, idx: number) => {
    setInlineError(null);
    handleSelectPackageIdx(idx, 'page', false);

    // Prevent guests (especially on mobile) from skipping the date picker
    if (!selectedDate && onRequestDateAndParticipants) {
      onRequestDateAndParticipants({
        initialStep: 'date',
        confirmLabel: 'Continue to start time',
        helperText: 'Choose your date & group size before picking a start time',
        onComplete: () => openInlineTimeStep(pkg, idx),
      });
      return;
    }

    openInlineTimeStep(pkg, idx);
  };

  const handleInlineProceedToCheckout = (pkg: TourPackage) => {
    setInlineError(null);
    if (!selectedDate) {
      if (onRequestDateAndParticipants) {
        onRequestDateAndParticipants({
          initialStep: 'date',
          confirmLabel: 'Confirm date & guests',
          helperText: 'Please choose your tour date before booking',
        });
      } else {
        setInlineError('Please choose a tour date before continuing.');
      }
      return;
    }
    const chosenDate = selectedDate;
    const chosenTime = selectedTime || effectiveTimeSlots[0] || '';
    if (effectiveTimeSlots.length > 0 && !chosenTime) {
      setInlineError('Please choose a start time before continuing.');
      return;
    }

    const pkgModel = resolvePackageBookingModel(pkg, tour);
    const resolvedModel: 'tiered' | 'single_tandem' =
      pkgModel === 'single_tandem'
        ? 'single_tandem'
        : pkgModel === 'both'
        ? activeBookingModel
        : 'tiered';

    if (resolvedModel === 'single_tandem') {
      const cfg = normalizeSingleTandemPricing(pkg.singleTandem);
      const calc = calculateSingleTandemBreakdown(cfg, singleCount, tandemCount);
      if (calc.totalUnits <= 0) {
        setInlineError('Please select at least 1 Single or Tandem option.');
        return;
      }
      const params = new URLSearchParams({
        date: chosenDate,
        bookingModel: 'single_tandem',
        singleCount: String(calc.singleCount),
        tandemCount: String(calc.tandemCount),
        adults: String(Math.max(1, calc.totalTravelers)),
        children: '0',
        package: pkg.name,
        step: 'addons',
      });
      if (chosenTime) {
        params.set('time', chosenTime);
      }
      navigate(`/checkout/${tour.id}?${params.toString()}`);
      return;
    }

    const quote = calculateTieredPackageQuote(
      pkg,
      selectedAdults,
      selectedChildren,
      fallbackTourPrice
    );
    if (!quote.meetsMinimum) {
      setInlineError(
        `This package requires at least ${quote.lowestMinParticipants} ${
          quote.lowestMinParticipants === 1 ? 'traveler' : 'travelers'
        }.`
      );
      return;
    }

    const params = new URLSearchParams({
      date: chosenDate,
      bookingModel: 'tiered',
      adults: String(Math.max(1, selectedAdults)),
      children: String(Math.max(0, selectedChildren)),
      package: pkg.name,
      step: 'addons',
    });
    if (chosenTime) {
      params.set('time', chosenTime);
    }
    navigate(`/checkout/${tour.id}?${params.toString()}`);
  };

  if (packages.length === 0) {
    return (
      <section
        id="packages"
        className="scroll-mt-[120px] rounded-2xl border border-neutral-200 bg-white p-6 text-center"
      >
        <h2 className="text-xl font-bold text-[var(--theme-ink)] font-serif">Package options</h2>
        <p className="text-sm text-neutral-500 mt-1">
          Packages for this experience are currently being updated.
        </p>
      </section>
    );
  }

  const visibleQuickDates = quickDates.slice(0, 3);
  const isCustomDateSelected =
    Boolean(selectedDate) && !visibleQuickDates.some((qd) => qd.ymd === selectedDate);
  const hasAnyFilterActive =
    ticketFilter !== 'all' || transferFilter !== 'all' || Boolean(selectedDate);

  const hasExtendedStops =
    Array.isArray(tour.extendedItinerary) && tour.extendedItinerary.length > 0;
  const hasExtras =
    (Array.isArray(tour.customAddOns) && tour.customAddOns.length > 0) ||
    (Array.isArray(tour.addOnIds) && tour.addOnIds.length > 0) ||
    (Array.isArray(tour.addOns) && tour.addOns.length > 0);

  return (
    <section
      id="packages"
      className={cn(
        'scroll-mt-[120px] rounded-2xl border bg-white overflow-visible transition-all duration-300',
        availabilityPulse
          ? 'border-[var(--theme-primary)] ring-2 ring-[var(--theme-primary)]/20'
          : 'border-neutral-200'
      )}
    >
      <div className="p-4 sm:p-6 space-y-5">
        {/* Clean Section Heading + Universal Trust Line */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-2xl font-bold text-[var(--theme-ink)] tracking-tight">
              Package options
            </h2>
            <p className="text-xs sm:text-sm text-neutral-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{packages.length} {packages.length === 1 ? 'option' : 'options'}</span>
              <span aria-hidden="true">·</span>
              <span>Free cancellation (24h)</span>
              <span aria-hidden="true">·</span>
              <span>Instant confirmation</span>
            </p>
          </div>
          {(ticketFilter !== 'all' || transferFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setTicketFilter('all');
                setTransferFilter('all');
              }}
              className="text-xs font-semibold text-neutral-500 hover:text-[var(--theme-ink)] px-2 py-1 shrink-0 whitespace-nowrap cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Optional Smart Quick Filters */}
        {(hasMixedTickets || hasMixedTransfers) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {hasMixedTickets && (
              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-neutral-100"
                role="group"
                aria-label="Filter packages by entrance tickets"
              >
                {(
                  [
                    { id: 'all', label: `All (${packages.length})` },
                    { id: 'included', label: 'Tickets included' },
                    { id: 'excluded', label: 'Without tickets' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTicketFilter(opt.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
                      ticketFilter === opt.id
                        ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                        : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {hasMixedTransfers && (
              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-neutral-100"
                role="group"
                aria-label="Filter packages by transfer type"
              >
                <button
                  type="button"
                  onClick={() => setTransferFilter('all')}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
                    transferFilter === 'all'
                      ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                      : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                  )}
                >
                  All transfers
                </button>
                {distinctTransferModes.includes('private_transfer') && (
                  <button
                    type="button"
                    onClick={() => setTransferFilter('private_transfer')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
                      transferFilter === 'private_transfer'
                        ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                        : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                    )}
                  >
                    Private pickup
                  </button>
                )}
                {distinctTransferModes.includes('shared_transfer') && (
                  <button
                    type="button"
                    onClick={() => setTransferFilter('shared_transfer')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
                      transferFilter === 'shared_transfer'
                        ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                        : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                    )}
                  >
                    Shared transfer
                  </button>
                )}
                {distinctTransferModes.includes('meet_on_location') && (
                  <button
                    type="button"
                    onClick={() => setTransferFilter('meet_on_location')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer',
                      transferFilter === 'meet_on_location'
                        ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                        : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                    )}
                  >
                    Meet on site
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Step 2: Vertical Stack of Expandable Package Option Cards */}
        <div className="space-y-3">
          {filteredPackageMeta.length === 0 ? (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-5 text-center space-y-2">
              <p className="text-sm font-medium text-neutral-600">
                No packages match the selected filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setTicketFilter('all');
                  setTransferFilter('all');
                }}
                className="text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline cursor-pointer"
              >
                Show all {packages.length} packages
              </button>
            </div>
          ) : (
            filteredPackageMeta.map(({ pkg, idx, logistics, priceInfo }) => {
              const pkgModel = resolvePackageBookingModel(pkg, tour);
              const pkgST =
                pkgModel !== 'tiered' ? normalizeSingleTandemPricing(pkg.singleTandem) : null;
              const isSelected = idx === selectedIdx;
              const isExpanded = idx === expandedIdx;
              const sortedTiers = [...(pkg.tiers || [])]
                .filter((t) => Number(t.adultPrice) > 0)
                .sort((a, b) => (Number(a.minParticipants) || 1) - (Number(b.minParticipants) || 1));

              const hasVehicleUpgrades =
                logistics.allowTransportUpgrade &&
                ((tour.customTransports && tour.customTransports.length > 0) ||
                  (tour.transportIds && tour.transportIds.length > 0));
              const customizationHints: string[] = [];
              if (hasVehicleUpgrades) customizationHints.push('vehicle upgrades');
              if (logistics.allowExtendedItinerary && hasExtendedStops) {
                customizationHints.push('extra itinerary stops');
              }
              if (logistics.allowAddOns && hasExtras) {
                customizationHints.push('tour extras');
              }

              const transferSummaryText = logistics.requiresPickupAddress
                ? 'Private hotel pickup'
                : logistics.transferMode === 'shared_transfer'
                ? `Shared transfer · ${logistics.meetingPointTitle}`
                : `Meet on location · ${logistics.meetingPointTitle}`;

              return (
                <div
                  key={pkg.id || `${pkg.name}-${idx}`}
                  className={cn(
                    'rounded-2xl transition-colors overflow-hidden bg-white',
                    isSelected
                      ? 'border-2 border-[var(--theme-primary)]'
                      : 'border border-neutral-200 hover:border-neutral-300'
                  )}
                >
                  {/* Always-Visible Scannable Header Row */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => handleSelectPackageIdx(idx, 'page', true)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectPackageIdx(idx, 'page', true);
                      }
                    }}
                    className="w-full text-left p-4 sm:p-5 flex items-start justify-between gap-3 sm:gap-4 transition-colors cursor-pointer bg-white hover:bg-neutral-50/70"
                  >
                    {/* Left: Radio + Full Title + Key-Difference Specs + Details button */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span
                        className={cn(
                          'mt-0.5 h-5 w-5 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                          isSelected
                            ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white'
                            : 'border-neutral-300 bg-white'
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-[15px] sm:text-base font-bold text-[var(--theme-ink)] leading-snug break-words">
                          {pkg.name}
                        </h3>

                        {/* Unboxed Scannable Differences */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 leading-snug">
                          <span className="font-medium text-neutral-700">{transferSummaryText}</span>
                          {logistics.ticketLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={cn(
                                  logistics.ticketsIncluded === true
                                    ? 'font-semibold text-[var(--theme-ink)]'
                                    : 'text-neutral-500'
                                )}
                              >
                                {logistics.ticketLabel}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Compact Single/Tandem Starting Rates */}
                        {pkgST && (pkgST.singleEnabled || pkgST.tandemEnabled) && (() => {
                          const rates = getSingleTandemStartingRates(pkg);
                          return (
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pt-1 text-xs text-neutral-600 tabular-nums">
                              {pkgST.singleEnabled && rates.lowestSingle !== null && (
                                <span>
                                  <span className="text-neutral-500">{pkgST.singleLabel}: </span>
                                  <strong className="font-bold text-[var(--theme-ink)]">
                                    <FormattedPrice amount={rates.lowestSingle} />
                                  </strong>
                                  <span className="text-neutral-500">/pax</span>
                                </span>
                              )}
                              {pkgST.singleEnabled && pkgST.tandemEnabled && (
                                <span className="text-neutral-300" aria-hidden="true">·</span>
                              )}
                              {pkgST.tandemEnabled && rates.lowestTandem !== null && (
                                <span>
                                  <span className="text-neutral-500">{pkgST.tandemLabel}: </span>
                                  <strong className="font-bold text-[var(--theme-ink)]">
                                    <FormattedPrice amount={rates.lowestTandem} />
                                  </strong>
                                  <span className="text-neutral-500">/pax</span>
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Direct Details Button (Visible even while collapsed) */}
                        <div className="pt-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetailsForPackage(idx, 'itinerary');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white hover:border-neutral-400 hover:bg-neutral-50 px-2.5 py-1 text-xs font-semibold text-[var(--theme-ink)] transition-colors cursor-pointer"
                          >
                            <span>Details</span>
                            <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Right: Live Price for Selected Guests + Expand Chevron */}
                    {(() => {
                      const tieredQuote =
                        pkgModel === 'tiered' || pkgModel === 'both'
                          ? calculateTieredPackageQuote(
                              pkg,
                              selectedAdults,
                              selectedChildren,
                              fallbackTourPrice
                            )
                          : null;
                      return (
                        <div className="flex items-start gap-2 sm:gap-3 shrink-0">
                          <div className="text-right tabular-nums">
                            {tieredQuote ? (
                              <>
                                <div className="flex items-baseline justify-end gap-1 whitespace-nowrap">
                                  <span className="text-base sm:text-lg font-bold text-[var(--theme-ink)]">
                                    <FormattedPrice amount={tieredQuote.total} />
                                  </span>
                                </div>
                                <span className="block text-[11px] text-neutral-500 whitespace-nowrap">
                                  <FormattedPrice amount={tieredQuote.adultRate} /> / adult
                                </span>
                              </>
                            ) : (
                              <>
                                <div className="flex items-baseline justify-end gap-1 whitespace-nowrap">
                                  <span className="text-[11px] font-medium text-neutral-500">From</span>
                                  <span className="text-base sm:text-lg font-bold text-[var(--theme-ink)]">
                                    <FormattedPrice amount={priceInfo.price} />
                                  </span>
                                </div>
                                <span className="block text-[11px] text-neutral-500 whitespace-nowrap">
                                  {priceInfo.unitLabel}
                                </span>
                              </>
                            )}
                          </div>

                          <ChevronDown
                            className={cn(
                              'h-4 w-4 text-neutral-400 mt-1 shrink-0 transition-transform duration-200',
                              isExpanded && 'rotate-180 text-[var(--theme-primary)]'
                            )}
                          />
                        </div>
                      );
                    })()}
                  </div>

                  {/* Inline Expanded Details (Pure Crisp White 60% Surface) */}
                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.16 }}
                        className="border-t border-neutral-100 bg-white px-4 py-4 sm:px-5 sm:py-5 space-y-4"
                      >
                        {/* 1. Key Logistics Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs sm:text-sm">
                          <div className="flex items-start gap-2.5">
                            {logistics.requiresPickupAddress ? (
                              <Car className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                            ) : (
                              <MapPin className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                            )}
                            <div className="space-y-0.5 leading-snug min-w-0">
                              <p className="font-semibold text-[var(--theme-ink)]">
                                {logistics.requiresPickupAddress
                                  ? `Private Pickup · ${logistics.baseVehicleLabel}`
                                  : logistics.transferMode === 'shared_transfer'
                                  ? `Meeting Point · ${logistics.meetingPointTitle}`
                                  : `Meet on Location · ${logistics.meetingPointTitle}`}
                              </p>
                              {logistics.requiresPickupAddress ? (
                                <p className="text-xs text-neutral-500">{logistics.pickupCoverage}</p>
                              ) : (
                                <a
                                  href={logistics.meetingPointMapUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline"
                                >
                                  <span>Open in Google Maps</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="space-y-2">
                            {logistics.ticketLabel && (
                              <div className="flex items-start gap-2.5">
                                <Ticket className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                                <span className="font-semibold text-[var(--theme-ink)] leading-snug">
                                  {logistics.ticketLabel}
                                </span>
                              </div>
                            )}
                            {(tour.duration || tourTimeSlots.length > 0) && (
                              <div className="flex items-start gap-2.5">
                                <Clock className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                                <div className="leading-snug text-neutral-700">
                                  {tour.duration && <span className="font-medium">{tour.duration}</span>}
                                  {tour.duration && tourTimeSlots.length > 0 && (
                                    <span className="text-neutral-400" aria-hidden="true"> · </span>
                                  )}
                                  {tourTimeSlots.length > 0 && (
                                    <span className="text-xs text-neutral-500">
                                      Starts {tourTimeSlots.slice(0, 4).join(', ')}
                                      {tourTimeSlots.length > 4 ? ` +${tourTimeSlots.length - 4}` : ''}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 2. Concise Package Summary */}
                        {(pkg.description || pkg.details) && (
                          <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed line-clamp-2 pt-3 border-t border-neutral-100">
                            {pkg.description || pkg.details}
                          </p>
                        )}

                        {/* 4. Tiered Group Pricing Table (Adult & Children Rates) */}
                        {(pkgModel === 'tiered' || pkgModel === 'both') &&
                          sortedTiers.length >= 1 && (() => {
                            const quote = calculateTieredPackageQuote(
                              pkg,
                              selectedAdults,
                              selectedChildren,
                              fallbackTourPrice
                            );
                            return (
                              <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                                <div className="px-3.5 py-2 bg-neutral-50 border-b border-neutral-200 grid grid-cols-12 items-center gap-2 text-[11px] font-bold text-neutral-500 uppercase tracking-wide">
                                  <span className="col-span-6 text-[var(--theme-ink)] normal-case tracking-normal text-xs">
                                    Group size pricing
                                  </span>
                                  <span className="col-span-3 text-right">Adult</span>
                                  <span className="col-span-3 text-right">Children</span>
                                </div>
                                <div className="divide-y divide-neutral-100 tabular-nums">
                                  {sortedTiers.map((tier, tIdx) => {
                                    const min = Math.max(1, Number(tier.minParticipants) || 1);
                                    const max = Math.max(min, Number(tier.maxParticipants) || min);
                                    const rangeText =
                                      min === 1 && max === 1
                                        ? 'Solo (1 traveler)'
                                        : max >= 20
                                        ? `${min}+ travelers`
                                        : min === max
                                        ? `${min} travelers`
                                        : `${min}–${max} travelers`;
                                    const isActiveAdultTier = quote.adultTierIndex === tIdx;
                                    const hasExplicitChild =
                                      tier.childPrice !== undefined && tier.childPrice !== null;
                                    const childVal = hasExplicitChild
                                      ? Number(tier.childPrice)
                                      : Number(tier.adultPrice);

                                    return (
                                      <div
                                        key={tIdx}
                                        className={cn(
                                          'px-3.5 py-2.5 grid grid-cols-12 items-center gap-2 text-xs sm:text-sm transition-colors',
                                          isActiveAdultTier && 'bg-neutral-50/90'
                                        )}
                                      >
                                        <span
                                          className={cn(
                                            'col-span-6 flex items-center gap-1.5',
                                            isActiveAdultTier
                                              ? 'font-bold text-[var(--theme-ink)]'
                                              : 'font-medium text-neutral-600'
                                          )}
                                        >
                                          {isActiveAdultTier && (
                                            <span
                                              className="h-1.5 w-1.5 rounded-full bg-[var(--theme-primary)] shrink-0"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span>{rangeText}</span>
                                        </span>
                                        <span
                                          className={cn(
                                            'col-span-3 text-right font-bold',
                                            isActiveAdultTier
                                              ? 'text-[var(--theme-primary-text,var(--theme-primary))]'
                                              : 'text-[var(--theme-ink)]'
                                          )}
                                        >
                                          <FormattedPrice amount={tier.adultPrice} />
                                        </span>
                                        <span className="col-span-3 text-right font-semibold text-neutral-600">
                                          {childVal > 0 ? (
                                            <FormattedPrice amount={childVal} />
                                          ) : (
                                            <span className="text-[var(--theme-ink)] font-semibold">Free</span>
                                          )}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>

                                {/* Live Calculated Breakdown for Current Adult | Children */}
                                <div className="px-3.5 py-2.5 bg-neutral-50 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                                  {quote.meetsMinimum ? (
                                    <>
                                      <span className="text-neutral-600">
                                        {selectedAdults}{' '}
                                        {selectedAdults === 1 ? 'Adult' : 'Adults'} ×{' '}
                                        <FormattedPrice amount={quote.adultRate} />
                                        {selectedChildren > 0 && (
                                          <>
                                            {' '}
                                            + {selectedChildren}{' '}
                                            {selectedChildren === 1 ? 'Child' : 'Children'} ×{' '}
                                            {quote.childRate > 0 ? (
                                              <FormattedPrice amount={quote.childRate} />
                                            ) : (
                                              'Free'
                                            )}
                                          </>
                                        )}
                                      </span>
                                      <span className="font-bold text-[var(--theme-ink)]">
                                        Total <FormattedPrice amount={quote.total} />
                                      </span>
                                    </>
                                  ) : (
                                    <div className="w-full flex items-center justify-between gap-2">
                                      <span className="text-neutral-700 font-medium">
                                        Minimum {quote.lowestMinParticipants} travelers required for this option.
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSelectedAdults(
                                            Math.max(
                                              1,
                                              quote.lowestMinParticipants - selectedChildren
                                            )
                                          )
                                        }
                                        className="text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline whitespace-nowrap cursor-pointer"
                                      >
                                        Set to {quote.lowestMinParticipants}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                        {/* Single & Tandem Tiered Price Table */}
                        {pkgModel !== 'tiered' &&
                          pkgST &&
                          (pkgST.singleEnabled || pkgST.tandemEnabled) && (
                            <div className="pt-2 border-t border-neutral-100 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[var(--theme-ink)]">
                                  Price per person
                                </span>
                                <span className="text-[11px] text-neutral-500">
                                  Tiered by group size
                                </span>
                              </div>
                              <SingleTandemPriceTable config={pkgST} />
                            </div>
                          )}

                        {/* Subtle Customization Note */}
                        {customizationHints.length > 0 && (
                          <p className="text-xs text-neutral-500">
                            Optional {customizationHints.join(', ')} available in the next step.
                          </p>
                        )}

                        {/* 5. Select Package Action OR Revealed Modern Time Picker */}
                        {timePickerPkgIdx === idx ? (
                          <motion.div
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.18 }}
                            className="pt-4 border-t border-neutral-200 space-y-4"
                          >
                            {/* Optional Model Switcher when package supports both */}
                            {pkgModel === 'both' && (
                              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-100">
                                <button
                                  type="button"
                                  onClick={() => setActiveBookingModel('tiered')}
                                  className={cn(
                                    'min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer',
                                    activeBookingModel === 'tiered'
                                      ? 'bg-white text-[var(--theme-ink)] shadow-xs'
                                      : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                                  )}
                                >
                                  Group Tiered
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveBookingModel('single_tandem')}
                                  className={cn(
                                    'min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer',
                                    activeBookingModel === 'single_tandem'
                                      ? 'bg-white text-[var(--theme-primary-text,var(--theme-primary))] shadow-xs'
                                      : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                                  )}
                                >
                                  Single / Tandem
                                </button>
                              </div>
                            )}

                            {/* Inline Single / Tandem Ride Steppers when applicable */}
                            {(pkgModel === 'single_tandem' ||
                              (pkgModel === 'both' && activeBookingModel === 'single_tandem')) &&
                              pkgST && (
                                <div className="rounded-xl border border-neutral-200 bg-white p-3.5 divide-y divide-neutral-100">
                                  {pkgST.singleEnabled && (
                                    <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                                      <div className="min-w-0">
                                        <p className="text-xs sm:text-sm font-bold text-[var(--theme-ink)]">
                                          {pkgST.singleLabel}
                                        </p>
                                        <p className="text-[11px] text-neutral-500">
                                          1 person per ride ·{' '}
                                          <FormattedPrice amount={singleTandemCalc.appliedSingleRate} /> / pax
                                        </p>
                                      </div>
                                      <div className="inline-flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleSingleAdjust(-1)}
                                          disabled={singleCount === 0}
                                          aria-label={`Decrease ${pkgST.singleLabel}`}
                                          className="h-8 w-8 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 disabled:opacity-35 cursor-pointer"
                                        >
                                          <Minus className="h-3.5 w-3.5" />
                                        </button>
                                        <span className="w-6 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                                          {singleCount}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleSingleAdjust(1)}
                                          aria-label={`Increase ${pkgST.singleLabel}`}
                                          className="h-8 w-8 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 cursor-pointer"
                                        >
                                          <Plus className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                  {pkgST.tandemEnabled && (
                                    <div className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                                      <div className="min-w-0">
                                        <p className="text-xs sm:text-sm font-bold text-[var(--theme-ink)]">
                                          {pkgST.tandemLabel}
                                        </p>
                                        <p className="text-[11px] text-neutral-500">
                                          2 persons per ride ·{' '}
                                          <FormattedPrice amount={singleTandemCalc.appliedTandemRate} /> / pax
                                        </p>
                                      </div>
                                      <div className="inline-flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleTandemAdjust(-1)}
                                          disabled={tandemCount === 0}
                                          aria-label={`Decrease ${pkgST.tandemLabel}`}
                                          className="h-8 w-8 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 disabled:opacity-35 cursor-pointer"
                                        >
                                          <Minus className="h-3.5 w-3.5" />
                                        </button>
                                        <span className="w-6 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                                          {tandemCount}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleTandemAdjust(1)}
                                          aria-label={`Increase ${pkgST.tandemLabel}`}
                                          className="h-8 w-8 rounded-lg border border-neutral-200 bg-white text-[var(--theme-ink)] flex items-center justify-center hover:border-neutral-400 cursor-pointer"
                                        >
                                          <Plus className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                            {/* Modern Start Time Picker */}
                            <div className="rounded-2xl border border-neutral-200 bg-neutral-50/60 p-3.5 sm:p-4">
                              <ModernTimePicker
                                slots={effectiveTimeSlots}
                                value={selectedTime || effectiveTimeSlots[0] || ''}
                                onChange={(slot) => {
                                  setInlineError(null);
                                  setSelectedTime(slot);
                                }}
                                title="Select start time"
                                subtitle={selectedDate ? formatReadableDate(selectedDate) : undefined}
                              />
                            </div>

                            {inlineError && (
                              <div className="rounded-xl bg-neutral-50 border border-neutral-300 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--theme-ink)]">
                                <AlertCircle className="h-4 w-4 shrink-0 text-[var(--theme-primary)]" />
                                <span>{inlineError}</span>
                              </div>
                            )}

                            {/* Final Confirmation Row */}
                            {(() => {
                              const isSingleTandemActive =
                                pkgModel === 'single_tandem' ||
                                (pkgModel === 'both' && activeBookingModel === 'single_tandem');
                              const finalTotal = isSingleTandemActive
                                ? singleTandemCalc.total
                                : calculateTieredPackageQuote(
                                    pkg,
                                    selectedAdults,
                                    selectedChildren,
                                    fallbackTourPrice
                                  ).total;
                              return (
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                                  <div className="space-y-0.5 tabular-nums">
                                    <div className="flex items-baseline gap-2">
                                      <span className="text-xs font-medium text-neutral-500">Total</span>
                                      <span className="text-lg font-bold text-[var(--theme-ink)]">
                                        <FormattedPrice amount={finalTotal} />
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-neutral-500">
                                      <span>
                                        {selectedDate ? formatReadableDate(selectedDate) : 'No date chosen'}
                                      </span>
                                      {selectedTime && <span>· {selectedTime}</span>}
                                      <span>·</span>
                                      <span>
                                        {isSingleTandemActive
                                          ? `${singleTandemCalc.totalTravelers} ${
                                              singleTandemCalc.totalTravelers === 1
                                                ? 'traveler'
                                                : 'travelers'
                                            }`
                                          : formatParticipantSummary(selectedAdults, selectedChildren)}
                                      </span>
                                      {onRequestDateAndParticipants && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onRequestDateAndParticipants({
                                              initialStep: 'date',
                                              confirmLabel: 'Update selection',
                                            })
                                          }
                                          className="ml-1 font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline cursor-pointer"
                                        >
                                          Edit
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleInlineProceedToCheckout(pkg)}
                                    className="w-full sm:w-auto min-h-[46px] px-7 py-2.5 rounded-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-sm font-bold whitespace-nowrap transition-colors cursor-pointer"
                                  >
                                    Book now
                                  </button>
                                </div>
                              );
                            })()}
                          </motion.div>
                        ) : (
                          <div className="pt-3 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                            <p className="text-xs text-neutral-500">
                              View inclusions, exclusions &amp; itinerary via{' '}
                              <button
                                type="button"
                                onClick={() => openDetailsForPackage(idx, 'inclusions')}
                                className="font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline cursor-pointer"
                              >
                                Details
                              </button>
                            </p>
                            <button
                              type="button"
                              onClick={() => handleSelectPackageForTime(pkg, idx)}
                              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-sm font-bold whitespace-nowrap transition-colors cursor-pointer"
                            >
                              Select this package
                            </button>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* =====================================================================
          MODAL 1: "Booking options" Sheet — Horizontal Package Card Slider with Navigation
         ===================================================================== */}
      <AnimatePresence>
        {showBookingModal && (
          <div
            className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Booking options"
          >
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowBookingModal(false)}
              className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            />

            {/* Sheet Container */}
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 40 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-lg max-h-[92vh] bg-[#F7F7F7] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Top Toast Alert Banner */}
              <AnimatePresence>
                {toastMessage && (
                  <motion.div
                    initial={{ opacity: 0, y: -16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -16 }}
                    className="absolute top-3 left-3 right-3 z-30 rounded-xl bg-white border border-neutral-200 px-4 py-3 shadow-lg flex items-start gap-2.5"
                  >
                    <AlertCircle className="h-4 w-4 text-[var(--theme-primary)] shrink-0 mt-0.5" />
                    <span className="text-xs font-semibold text-[var(--theme-ink)] leading-snug">
                      {toastMessage}
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Modal Top Bar */}
              <div className="bg-white px-5 py-3.5 border-b border-black/5 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setShowBookingModal(false)}
                  aria-label="Close booking options"
                  className="h-9 w-9 rounded-full flex items-center justify-center text-[#15231C] hover:bg-black/5 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
                <h2 className="text-base font-bold text-[#15231C]">Booking options</h2>
                <div className="w-9" />
              </div>

              {/* Scrollable Sheet Body */}
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3.5">
                {/* Card 1: Clean Vertical Package Selector List (No Horizontal Swiping) */}
                <div className="rounded-2xl bg-white p-3.5 sm:p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#5A6760]">
                      Select package ({packages.length} {packages.length === 1 ? 'option' : 'options'})
                    </p>
                  </div>

                  <div className="space-y-2">
                    {packageMetaList.map(({ pkg, idx, logistics, priceInfo }) => {
                      const isSelected = idx === selectedIdx;
                      const summaryBits = [
                        logistics.requiresPickupAddress
                          ? 'Private pickup'
                          : logistics.transferMode === 'shared_transfer'
                          ? `Shared · ${logistics.meetingPointTitle}`
                          : `Meet on site · ${logistics.meetingPointTitle}`,
                        logistics.ticketLabel,
                      ].filter(Boolean);

                      return (
                        <div
                          key={pkg.id || `${pkg.name}-${idx}`}
                          onClick={() => handleSelectPackageIdx(idx, 'modal', false)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectPackageIdx(idx, 'modal', false);
                            }
                          }}
                          className={cn(
                            'rounded-xl p-3 border text-left transition-colors cursor-pointer flex items-start justify-between gap-3',
                            isSelected
                              ? 'border-2 border-[var(--theme-primary)] bg-white'
                              : 'border-neutral-200 bg-white hover:border-neutral-300'
                          )}
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span
                              className={cn(
                                'mt-0.5 h-4 w-4 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                                isSelected
                                  ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white'
                                  : 'border-neutral-300 bg-white'
                              )}
                            >
                              {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                            </span>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <span className="block text-sm font-bold text-[var(--theme-ink)] leading-snug break-words">
                                {pkg.name}
                              </span>
                              <span className="block text-[11px] text-neutral-500 leading-snug">
                                {summaryBits.join(' · ')}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0 tabular-nums">
                            <span className="text-sm font-bold text-[var(--theme-ink)] whitespace-nowrap">
                              <FormattedPrice amount={priceInfo.price} />
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDetailsForPackage(idx, 'itinerary');
                              }}
                              className="text-[11px] font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline whitespace-nowrap"
                            >
                              Details
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {/* Selected Package Quick Details Snapshot */}
                  {activePackage && selectedIdx !== null && (() => {
                    const activeLog = getPackageLogisticsInfo(activePackage, tour);
                    const activeIncs = getPackageInclusions(activePackage).slice(0, 3);
                    return (
                      <div className="pt-2.5 border-t border-neutral-100 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                            Selected package details
                          </span>
                          <button
                            type="button"
                            onClick={() => openDetailsForPackage(selectedIdx, 'itinerary')}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline whitespace-nowrap cursor-pointer"
                          >
                            <span>Full itinerary &amp; info</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {activePackage.description?.trim() && (
                          <p className="text-xs text-neutral-600 leading-relaxed line-clamp-2">
                            {activePackage.description.trim()}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-neutral-500">
                          <span className="inline-flex items-center gap-1">
                            <Car className="h-3.5 w-3.5 text-neutral-400" />
                            {activeLog.requiresPickupAddress
                              ? 'Private hotel pickup'
                              : activeLog.transferMode === 'shared_transfer'
                              ? 'Shared transfer'
                              : 'Meet on location'}
                          </span>
                          {activeLog.ticketLabel && (
                            <span className="inline-flex items-center gap-1">
                              <Ticket className="h-3.5 w-3.5 text-neutral-400" />
                              {activeLog.ticketLabel}
                            </span>
                          )}
                          {tour.duration && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-neutral-400" />
                              {tour.duration}
                            </span>
                          )}
                        </div>

                        {activeIncs.length > 0 && (
                          <ul className="space-y-1 pt-0.5">
                            {activeIncs.map((inc, i) => (
                              <li key={i} className="flex items-start gap-1.5 text-xs text-neutral-700">
                                <Check className="h-3.5 w-3.5 text-[var(--theme-ink)] shrink-0 mt-0.5" />
                                <span className="leading-snug">{inc}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Card 2: Participation Date & Start Time Picker */}
                <div className="rounded-2xl bg-white p-3.5 sm:p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#15231C]">Select date</span>
                      <button
                        type="button"
                        onClick={() => setShowCalendarModal(true)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#6B7871] hover:text-[#15231C] cursor-pointer"
                      >
                        <span>
                          {selectedDate ? formatShortDate(selectedDate) : 'Select from calendar'}
                        </span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Quick Date Buttons Inside Modal: 3 Dates + More Date */}
                    <div className="grid grid-cols-4 gap-2">
                      {visibleQuickDates.map((d) => {
                        const active = selectedDate === d.ymd;
                        return (
                          <button
                            key={d.ymd}
                            type="button"
                            onClick={() => setSelectedDate(d.ymd)}
                              className={cn(
                                'min-h-[40px] px-1.5 rounded-xl text-xs font-semibold border transition-all tabular-nums whitespace-nowrap cursor-pointer',
                                active
                                  ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white font-bold'
                                  : 'border-neutral-200 bg-white text-[var(--theme-ink)] hover:border-neutral-400'
                              )}
                            >
                              {d.shortLabel}
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setShowCalendarModal(true)}
                          className={cn(
                            'min-h-[40px] px-1.5 rounded-xl text-xs font-semibold border transition-all inline-flex items-center justify-center gap-1 tabular-nums whitespace-nowrap cursor-pointer',
                            isCustomDateSelected
                              ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white font-bold'
                              : 'border-neutral-200 bg-white text-[var(--theme-ink)] hover:border-neutral-400'
                          )}
                        >
                          <Calendar className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
                          <span>
                            {isCustomDateSelected ? formatShortDate(selectedDate) : 'More Date'}
                          </span>
                        </button>
                    </div>
                  </div>

                  {/* Start / Pickup Time Picker */}
                  {effectiveTimeSlots.length > 0 && (
                    <div className="pt-3.5 border-t border-[#F0ECE6]">
                      <ModernTimePicker
                        slots={effectiveTimeSlots}
                        value={selectedTime || effectiveTimeSlots[0] || ''}
                        onChange={setSelectedTime}
                        title="Start time"
                      />
                    </div>
                  )}
                </div>

                {/* Card 3: Booking Model Switcher + Pricing Stepper Rows (Shown once a package is selected) */}
                {activePackage ? (
                  <div className="rounded-2xl bg-white p-3.5 sm:p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-3.5">
                    {/* Frontend Booking Model Switcher (when package enables both models) */}
                    {activePackageBookingModel === 'both' && (
                      <div className="space-y-2 pb-3 border-b border-[#F0F0F0]">
                        <p className="text-xs font-semibold text-[#6B7871]">Booking model</p>
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F5F5]">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveBookingModel('tiered');
                              setSingleCount(0);
                              setTandemCount(0);
                            }}
                            className={cn(
                              'min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap',
                              activeBookingModel === 'tiered'
                                ? 'bg-white text-[#15231C] shadow-sm'
                                : 'text-[#5A6760] hover:text-[#15231C]'
                            )}
                          >
                            Group Tiered
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveBookingModel('single_tandem');
                              setActiveTierIdx(null);
                              setActiveTierCount(0);
                            }}
                            className={cn(
                              'min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap',
                              activeBookingModel === 'single_tandem'
                                ? 'bg-white text-[var(--theme-primary-text,var(--theme-primary))] shadow-sm'
                                : 'text-neutral-500 hover:text-[var(--theme-ink)]'
                            )}
                          >
                            Single / Tandem
                          </button>
                        </div>
                      </div>
                    )}

                    {activeBookingModel === 'single_tandem' ? (
                      <div className="space-y-3.5">
                        {/* Live-Highlighting Tiered Price Table */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-neutral-500">
                              Tiered price per person
                            </span>
                            {singleTandemCalc.matchedTierLabel && (
                              <span className="text-[11px] font-bold text-[var(--theme-primary-text,var(--theme-primary))] tabular-nums">
                                Active tier: {singleTandemCalc.matchedTierLabel}{' '}
                                {singleTandemCalc.matchedTierLabel === '1' ? 'person' : 'persons'}
                              </span>
                            )}
                          </div>
                          <SingleTandemPriceTable
                            config={activeSingleTandemConfig}
                            activeTierIndex={singleTandemCalc.matchedTierIndex}
                            compact
                          />
                        </div>

                        {/* Clean Single & Tandem Quantity Steppers */}
                        <div className="divide-y divide-neutral-100 pt-1">
                          {activeSingleTandemConfig.singleEnabled && (
                            <div className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs sm:text-sm font-bold text-[var(--theme-ink)] leading-snug">
                                  {activeSingleTandemConfig.singleLabel}
                                </p>
                                <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                                  1 person per ride
                                  {singleCount > 0 && (
                                    <span className="text-[var(--theme-primary-text,var(--theme-primary))] font-semibold">
                                      {' '}
                                      · {singleCount} {singleCount === 1 ? 'person' : 'persons'} (
                                      <FormattedPrice amount={singleTandemCalc.singleSubtotal} />)
                                    </span>
                                  )}
                                </p>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <div className="text-right tabular-nums">
                                  <span className="block text-sm font-bold text-[var(--theme-ink)]">
                                    <FormattedPrice amount={singleTandemCalc.appliedSingleRate} />
                                  </span>
                                  <span className="block text-[10px] text-neutral-500">/ person</span>
                                </div>

                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSingleAdjust(-1)}
                                    disabled={singleCount === 0}
                                    aria-label={`Decrease ${activeSingleTandemConfig.singleLabel}`}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-neutral-100 text-[var(--theme-ink)] flex items-center justify-center hover:bg-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                                  >
                                    <Minus className="h-4 w-4" />
                                  </button>
                                  <span className="w-6 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                                    {singleCount}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleSingleAdjust(1)}
                                    aria-label={`Increase ${activeSingleTandemConfig.singleLabel}`}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-neutral-100 text-[var(--theme-ink)] flex items-center justify-center hover:bg-neutral-200 transition-colors"
                                  >
                                    <Plus className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          {activeSingleTandemConfig.tandemEnabled && (
                            <div className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs sm:text-sm font-bold text-[var(--theme-ink)] leading-snug">
                                  {activeSingleTandemConfig.tandemLabel}
                                </p>
                                <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                                  2 persons per ride
                                  {tandemCount > 0 && (
                                    <span className="text-[var(--theme-primary-text,var(--theme-primary))] font-semibold">
                                      {' '}
                                      · {tandemCount * 2} persons (
                                      <FormattedPrice amount={singleTandemCalc.tandemSubtotal} />)
                                    </span>
                                  )}
                                </p>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <div className="text-right tabular-nums">
                                  <span className="block text-sm font-bold text-[var(--theme-ink)]">
                                    <FormattedPrice amount={singleTandemCalc.appliedTandemRate} />
                                  </span>
                                  <span className="block text-[10px] text-neutral-500">/ person</span>
                                </div>

                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleTandemAdjust(-1)}
                                    disabled={tandemCount === 0}
                                    aria-label={`Decrease ${activeSingleTandemConfig.tandemLabel}`}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-neutral-100 text-[var(--theme-ink)] flex items-center justify-center hover:bg-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                                  >
                                    <Minus className="h-4 w-4" />
                                  </button>
                                  <span className="w-6 text-center text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                                    {tandemCount}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleTandemAdjust(1)}
                                    aria-label={`Increase ${activeSingleTandemConfig.tandemLabel}`}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-neutral-100 text-[var(--theme-ink)] flex items-center justify-center hover:bg-neutral-200 transition-colors"
                                  >
                                    <Plus className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="divide-y divide-neutral-100">
                        {displayTiers.map((tier, tIdx) => {
                          const label = getTierDisplayLabel(tier);
                          const min = Math.max(1, Number(tier.minParticipants) || 1);
                          const isRowActive = activeTierIdx === tIdx && activeTierCount > 0;
                          const count = isRowActive ? activeTierCount : 0;

                          return (
                            <div
                              key={tIdx}
                              className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs sm:text-sm font-bold text-[var(--theme-ink)] leading-snug">
                                  {label}
                                </p>
                                {min > 1 && isRowActive && (
                                  <p className="text-[11px] font-medium text-[var(--theme-primary-text,var(--theme-primary))] mt-0.5">
                                    Minimum {min} participants
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <span className="text-sm font-bold text-[#15231C] tabular-nums">
                                  <FormattedPrice amount={tier.adultPrice} />
                                </span>

                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleTierDecrement(tIdx, tier)}
                                    disabled={count === 0}
                                    aria-label={`Decrease ${label}`}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-[#F5F5F5] text-[#15231C] flex items-center justify-center hover:bg-[#EBEBEB] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                                  >
                                    <Minus className="h-4 w-4" />
                                  </button>
                                  <span className="w-6 text-center text-sm font-bold text-[#15231C] tabular-nums">
                                    {count}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleTierIncrement(tIdx, tier)}
                                    aria-label={`Increase ${label}`}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-[#F5F5F5] text-[#15231C] flex items-center justify-center hover:bg-[#EBEBEB] transition-colors"
                                  >
                                    <Plus className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] text-center">
                    <p className="text-xs sm:text-sm font-medium text-[#6B7871]">
                      Select a package above to view pricing and choose guests.
                    </p>
                  </div>
                )}
              </div>

              {/* Sticky Bottom Total + "Book now" Button */}
              <div className="bg-white border-t border-black/10 px-5 py-3.5 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg sm:text-xl font-bold text-[#15231C] tabular-nums">
                    {bookingModalTotal > 0 ? (
                      <FormattedPrice amount={bookingModalTotal} />
                    ) : !activePackage ? (
                      'Select package, date & option'
                    ) : activeBookingModel === 'single_tandem' ? (
                      'Select Single or Tandem'
                    ) : (
                      'Select date & guests'
                    )}
                  </span>
                  {activeBookingModel === 'single_tandem'
                    ? singleTandemCalc.totalUnits > 0 && (
                        <span className="text-xs font-medium text-[#6B7871] tabular-nums text-right">
                          {formatRideOptionsSummary(
                            singleTandemCalc.singleCount,
                            singleTandemCalc.tandemCount,
                            activeSingleTandemConfig.singleLabel,
                            activeSingleTandemConfig.tandemLabel
                          )}{' '}
                          · {singleTandemCalc.totalTravelers}{' '}
                          {singleTandemCalc.totalTravelers === 1 ? 'traveler' : 'travelers'}
                          {singleTandemCalc.matchedTierLabel ? ` · Tier ${singleTandemCalc.matchedTierLabel}` : ''}
                        </span>
                      )
                    : activeTierCount > 0 && (
                        <span className="text-xs font-medium text-[#6B7871] tabular-nums">
                          {activeTierCount} {activeTierCount === 1 ? 'traveler' : 'travelers'}
                        </span>
                      )}
                </div>

                <button
                  type="button"
                  onClick={handleProceedToCheckout}
                  className="w-full min-h-[46px] rounded-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-sm sm:text-base font-bold transition-colors cursor-pointer"
                >
                  Book now
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          MODAL 2: "View full itinerary" & Package Details Modal
         ===================================================================== */}
      <AnimatePresence>
        {showDetailsModal && inspectedPackage && (
          <div
            className="fixed inset-0 z-[135] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Package details and full itinerary"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowDetailsModal(false)}
              className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ opacity: 0, y: 32 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 32 }}
              transition={{ duration: 0.2 }}
              className="relative z-10 w-full max-w-2xl max-h-[90vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-[#ECE6DC] flex items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowDetailsModal(false)}
                  aria-label="Close package details"
                  className="h-9 w-9 rounded-full flex items-center justify-center text-[#15231C] hover:bg-black/5"
                >
                  <X className="h-5 w-5" />
                </button>
                <h2 className="text-base font-bold text-[#15231C] truncate">Package details</h2>
                <div className="w-9" />
              </div>

              {/* Simple Section Tabs */}
              <div className="px-5 border-b border-neutral-200 flex items-center gap-6 overflow-x-auto scrollbar-hide shrink-0">
                {(
                  [
                    { id: 'itinerary', label: 'Itinerary' },
                    { id: 'inclusions', label: "What's included" },
                    { id: 'info', label: 'Important info' },
                    { id: 'description', label: 'Description' },
                  ] as { id: DetailModalTab; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailsTab(t.id)}
                    className={cn(
                      'py-3.5 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors',
                      detailsTab === t.id
                        ? 'border-[var(--theme-primary)] text-[var(--theme-primary-text,var(--theme-primary))]'
                        : 'border-transparent text-neutral-500 hover:text-[var(--theme-ink)]'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
                <div className="pb-4 border-b border-neutral-100">
                  <h3 className="text-lg font-bold text-[var(--theme-ink)] leading-snug whitespace-normal break-words">
                    {inspectedPackage.name}
                  </h3>
                  {inspectedPackage.meetingPoint && (
                    <p className="text-xs text-neutral-500 mt-1 flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                      <span>
                        {inspectedPackage.meetingPointType || 'Pick up'}:{' '}
                        {inspectedPackage.meetingPoint}
                      </span>
                    </p>
                  )}
                  {(() => {
                    const inspModel = resolvePackageBookingModel(inspectedPackage, tour);
                    if (inspModel === 'tiered') return null;
                    return (
                      <div className="mt-3">
                        <SingleTandemPriceTable
                          config={inspectedPackage.singleTandem}
                          compact
                        />
                      </div>
                    );
                  })()}
                </div>

                {/* TAB 1: ITINERARY WITH COMPRESSED FIREBASE IMAGES */}
                {detailsTab === 'itinerary' && (
                  <div className="space-y-6">
                    {inspectedItinerary.length === 0 ? (
                      <p className="text-sm text-neutral-500">
                        Detailed itinerary stops have not been added for this package yet.
                      </p>
                    ) : (
                      <ol className="space-y-6">
                        {inspectedItinerary.map((step, idx) => (
                          <li key={step.id || idx} className="relative flex gap-4">
                            {idx !== inspectedItinerary.length - 1 && (
                              <div
                                aria-hidden="true"
                                className="absolute left-[13px] top-8 bottom-[-24px] w-0.5 bg-neutral-200"
                              />
                            )}
                            <div className="relative z-10 h-7 w-7 rounded-full bg-[var(--theme-primary)] text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                              {idx + 1}
                            </div>

                            <div className="flex-1 space-y-2.5 pb-2">
                              <div>
                                {step.time && (
                                  <span className="block text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary))]">
                                    {step.time}
                                  </span>
                                )}
                                <h4 className="text-base font-bold text-[var(--theme-ink)] leading-snug">
                                  {step.title}
                                </h4>
                                {step.locationNote && (
                                  <p className="text-xs text-neutral-500 mt-0.5">
                                    {step.locationNote}
                                  </p>
                                )}
                              </div>

                              {step.description && (
                                <p className="text-sm text-neutral-600 leading-relaxed whitespace-pre-wrap">
                                  {step.description}
                                </p>
                              )}

                              {step.image && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightboxImage({ src: step.image!, title: step.title })
                                  }
                                  className="relative block w-full max-w-md overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50 group text-left"
                                >
                                  <SmartImage
                                    src={step.image}
                                    alt={step.title}
                                    aspectRatio="video"
                                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                                  />
                                  <span className="absolute bottom-2.5 right-2.5 h-8 w-8 rounded-full bg-black/65 text-white flex items-center justify-center">
                                    <Maximize2 className="h-3.5 w-3.5" />
                                  </span>
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}

                {/* TAB 2: INCLUSIONS & EXCLUSIONS */}
                {detailsTab === 'inclusions' && (
                  <div className="space-y-6">
                    <div className="space-y-3">
                      <h4 className="text-base font-bold text-[var(--theme-ink)]">Included</h4>
                      {inspectedInclusions.length > 0 ? (
                        <ul className="space-y-2.5">
                          {inspectedInclusions.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2.5 text-sm text-neutral-700"
                            >
                              <Check className="h-4 w-4 text-[var(--theme-ink)] shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-neutral-500">No inclusions specified.</p>
                      )}
                    </div>

                    {inspectedExclusions.length > 0 && (
                      <div className="pt-4 border-t border-neutral-100 space-y-3">
                        <h4 className="text-base font-bold text-[var(--theme-ink)]">Not included</h4>
                        <ul className="space-y-2.5">
                          {inspectedExclusions.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2.5 text-sm text-neutral-500"
                            >
                              <X className="h-4 w-4 text-neutral-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: IMPORTANT INFORMATION */}
                {detailsTab === 'info' && (
                  <div className="space-y-5">
                    {inspectedInfoSections.map((sec, idx) => (
                      <div key={idx} className="space-y-2">
                        <h4 className="text-base font-bold text-[var(--theme-ink)]">{sec.title}</h4>
                        <ul className="space-y-1.5">
                          {(sec.content || [])
                            .filter((p) => p.trim() !== '')
                            .map((point, pIdx) => (
                              <li
                                key={pIdx}
                                className="flex items-start gap-2.5 text-sm text-neutral-600"
                              >
                                <Info className="h-4 w-4 text-neutral-400 shrink-0 mt-0.5" />
                                <span>{point}</span>
                              </li>
                            ))}
                        </ul>
                      </div>
                    ))}

                    {inspectedImportantNotes ? (
                      <div className="space-y-2">
                        <h4 className="text-base font-bold text-[var(--theme-ink)]">Good to know</h4>
                        <p className="text-sm text-neutral-600 leading-relaxed whitespace-pre-wrap">
                          {inspectedImportantNotes}
                        </p>
                      </div>
                    ) : (
                      inspectedInfoSections.length === 0 && (
                        <p className="text-sm text-neutral-600">
                          Free cancellation up to 24 hours before departure. Instant booking
                          confirmation.
                        </p>
                      )
                    )}
                  </div>
                )}

                {/* TAB 4: DESCRIPTION */}
                {detailsTab === 'description' && (
                  <div className="space-y-3">
                    <p className="text-sm text-neutral-600 leading-relaxed whitespace-pre-wrap">
                      {inspectedPackage.description ||
                        inspectedPackage.details ||
                        tour.description}
                    </p>
                  </div>
                )}
              </div>

              {/* Sticky Footer */}
              <div className="bg-white border-t border-neutral-200 px-5 py-4 flex items-center justify-between gap-4 shrink-0">
                <div>
                  <span className="block text-xs text-neutral-500">From</span>
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-bold text-[var(--theme-ink)] tabular-nums">
                      <FormattedPrice amount={inspectedStartingInfo.price} />
                    </span>
                    <span className="text-xs text-neutral-500">{inspectedStartingInfo.unitLabel}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleSelectPackageIdx(detailsIdx, 'modal');
                    setShowDetailsModal(false);
                    setShowBookingModal(true);
                  }}
                  className="min-h-[46px] px-7 py-2.5 rounded-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  Select this package
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          MODAL 3: "All dates" Clean Calendar Modal
         ===================================================================== */}
      <AnimatePresence>
        {showCalendarModal && (
          <div
            className="fixed inset-0 z-[140] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Select participation date"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCalendarModal(false)}
              className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative z-10 w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between pb-2 border-b border-black/5">
                <h3 className="text-base font-bold text-[#15231C]">Select participation date</h3>
                <button
                  type="button"
                  onClick={() => setShowCalendarModal(false)}
                  aria-label="Close calendar"
                  className="h-8 w-8 rounded-full flex items-center justify-center text-[#15231C] hover:bg-black/5"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(calendarMonth);
                    d.setMonth(d.getMonth() - 1);
                    setCalendarMonth(d);
                  }}
                  aria-label="Previous month"
                  className="h-9 w-9 rounded-lg flex items-center justify-center hover:bg-black/5 text-[#15231C]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold text-[#15231C]">
                  {calendarMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(calendarMonth);
                    d.setMonth(d.getMonth() + 1);
                    setCalendarMonth(d);
                  }}
                  aria-label="Next month"
                  className="h-9 w-9 rounded-lg flex items-center justify-center hover:bg-black/5 text-[#15231C]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[#6B7871]">
                {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                  <div key={day} className="py-1">
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {Array.from({
                  length: new Date(
                    calendarMonth.getFullYear(),
                    calendarMonth.getMonth(),
                    1
                  ).getDay(),
                }).map((_, i) => (
                  <div key={`empty-${i}`} className="aspect-square" />
                ))}
                {Array.from({
                  length: new Date(
                    calendarMonth.getFullYear(),
                    calendarMonth.getMonth() + 1,
                    0
                  ).getDate(),
                }).map((_, i) => {
                  const dayNum = i + 1;
                  const dateObj = new Date(
                    calendarMonth.getFullYear(),
                    calendarMonth.getMonth(),
                    dayNum
                  );
                  const isPast = dateObj < new Date(new Date().setHours(0, 0, 0, 0));
                  const ymd = toLocalYMD(dateObj);
                  const isSelected = selectedDate === ymd;

                  return (
                    <button
                      key={dayNum}
                      type="button"
                      disabled={isPast}
                      onClick={() => {
                        setSelectedDate(ymd);
                        setShowCalendarModal(false);
                      }}
                      className={cn(
                        'aspect-square rounded-xl text-xs font-semibold flex items-center justify-center transition-colors tabular-nums',
                        isSelected
                          ? 'bg-[var(--theme-primary)] text-white font-bold'
                          : isPast
                          ? 'text-black/20 cursor-not-allowed'
                          : 'text-[var(--theme-ink)] hover:bg-neutral-100'
                      )}
                    >
                      {dayNum}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          MODAL 4: Itinerary Image Lightbox
         ===================================================================== */}
      <AnimatePresence>
        {lightboxImage && (
          <div
            className="fixed inset-0 z-[150] bg-black/90 flex items-center justify-center p-4"
            onClick={() => setLightboxImage(null)}
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.title}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close full image preview"
              className="absolute top-5 right-5 h-10 w-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="max-w-3xl w-full space-y-2" onClick={(e) => e.stopPropagation()}>
              <SmartImage
                src={lightboxImage.src}
                alt={lightboxImage.title}
                aspectRatio="video"
                className="w-full h-full object-contain rounded-xl bg-black/40"
              />
              <p className="text-center text-sm font-medium text-white/90">{lightboxImage.title}</p>
            </div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
}
