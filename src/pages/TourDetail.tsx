import { useState, useEffect, useLayoutEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { scrollPageToTop } from '../components/ScrollToTop';
import { db } from '../lib/convexDb';
import { doc, getDoc, collection, query, limit, getDocs, where, onSnapshot } from '../lib/convexDb';
import { Category, ImportantInfoSection, LocationMeta, Tour, TourPackage, TourType, UrgencyPoint, WhatToExpectItem } from '../types';
import {
  Share2,
  MapPin,
  Clock,
  Star,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  ArrowLeft,
  Check,
  X,
  Tag,
  Users,
  Globe,
  Info,
  HelpCircle,
} from 'lucide-react';
import * as Icons from 'lucide-react';
import TourGallery from '../components/TourDetails/TourGallery';
import BookingForm from '../components/TourDetails/BookingForm';
import ReviewSection from '../components/TourDetails/ReviewSection';
import PackageSliderSection, {
  DEFAULT_TOUR_TIME_SLOTS,
  RequestAvailabilityModalOptions,
} from '../components/TourDetails/PackageSliderSection';
import {
  AvailabilityPickerModal,
  ModernDatePicker,
  ModernParticipantPicker,
  calculateTieredPackageQuote,
  formatParticipantSummary,
  formatReadableDate,
} from '../components/TourDetails/BookingControls';
import {
  getPackageStartingPriceInfo,
  resolvePackageBookingModel,
  getTourStartingPriceInfo,
} from '../lib/pricingUtils';
import { getPackageLogisticsInfo } from '../lib/packageLogistics';
import SmartImage from '../components/SmartImage';
import Loader from '../components/Loader';
import FormattedPrice from '../components/FormattedPrice';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { Helmet } from 'react-helmet-async';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { useTourReviewStats } from '../lib/reviewStats';
import { generateTourSchema } from '../lib/seoUtils';
import { resolveAbsoluteAssetUrl } from '../services/seoResolver';
import {
  getTourFormatLabel,
  resolveTourCategoryName,
  resolveTourFormat,
  resolveTourLocationZone,
} from '../lib/tourFilters';

export default function TourDetail() {
  const { slug } = useParams();
  const { settings, labels } = useSettings();
  const getInitialPreloadedTour = (currentSlug?: string): Tour | null => {
    if (!currentSlug || typeof window === 'undefined') return null;
    if ((window as any).__PRELOADED_DATA__) {
      const preloaded = (window as any).__PRELOADED_DATA__;
      if (preloaded.slug === currentSlug || preloaded.id === currentSlug) {
        return preloaded;
      }
    }
    try {
      const cached = sessionStorage.getItem(`balitrava_tour_${currentSlug}`);
      if (cached) {
        const parsed = JSON.parse(cached) as Tour;
        if (parsed && (parsed.slug === currentSlug || parsed.id === currentSlug)) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  };

  const getCheapestTourPackage = (t: Tour | null): TourPackage | null => {
    if (!t || !t.packages || t.packages.length === 0) return null;
    const info = getTourStartingPriceInfo(t);
    return info.cheapestPackage || t.packages[0] || null;
  };

  const initialPreloadedTour = getInitialPreloadedTour(slug);
  const [tour, setTour] = useState<Tour | null>(() => initialPreloadedTour);
  const [loading, setLoading] = useState(() => !initialPreloadedTour);
  const { rating: realRating, count: realReviewCount, hasReviews } = useTourReviewStats(tour);

  const [similarTours, setSimilarTours] = useState<Tour[]>([]);
  const [urgencyPoints, setUrgencyPoints] = useState<UrgencyPoint[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<LocationMeta[]>([]);
  const [tourTypes, setTourTypes] = useState<TourType[]>([]);
  const [showAllPhotos, setShowAllPhotos] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showAllHighlights, setShowAllHighlights] = useState(false);

  const getInitialTimeSlot = (t: Tour | null): string => {
    const slots = Array.isArray(t?.timeSlots)
      ? t!.timeSlots.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    return slots[0] || DEFAULT_TOUR_TIME_SLOTS[1] || '08:00';
  };

  // Synced package & booking selection between Desktop Sidebar, Mobile Sheet, PackageSliderSection, and BookingForm
  const [selectedPackage, setSelectedPackage] = useState<TourPackage | null>(() =>
    getCheapestTourPackage(initialPreloadedTour)
  );
  // Intentionally empty initially so guests explicitly choose their tour date (never silently book tomorrow)
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>(() =>
    getInitialTimeSlot(initialPreloadedTour)
  );
  const [selectedAdults, setSelectedAdults] = useState<number>(2);
  const [selectedChildren, setSelectedChildren] = useState<number>(0);
  const [sidebarDateOpen, setSidebarDateOpen] = useState<boolean>(false);
  const [sidebarParticipantsOpen, setSidebarParticipantsOpen] = useState<boolean>(false);
  const [datePromptHighlight, setDatePromptHighlight] = useState<boolean>(false);
  const [availabilityCheckTick, setAvailabilityCheckTick] = useState<number>(0);
  const [availabilityModal, setAvailabilityModal] = useState<{
    open: boolean;
    initialStep: 'date' | 'participants';
    confirmLabel: string;
    helperText?: string;
    onComplete?: () => void;
  }>({
    open: false,
    initialStep: 'date',
    confirmLabel: 'Check availability',
  });
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);

  const navigate = useNavigate();

  // Guarantee the tour detail page opens at the very top once loaded
  useLayoutEffect(() => {
    if (!loading && tour && typeof window !== 'undefined' && !window.location.hash) {
      scrollPageToTop();
    }
  }, [loading, tour?.id]);

  useEffect(() => {
    let cancelled = false;
    let unsubTourDoc: (() => void) | null = null;

    const fetchTour = async () => {
      if (!slug) return;
      const preloaded = getInitialPreloadedTour(slug);
      if (preloaded) {
        setTour(preloaded);
        setSelectedPackage(getCheapestTourPackage(preloaded));
        setLoading(false);
      } else {
        setLoading(true);
        setSelectedPackage(null);
      }
      setShowAllHighlights(false);

      try {
        const qSnap = await getDocs(query(collection(db, 'tours'), where('slug', '==', slug), limit(1)));
        let docSnap: any = !qSnap.empty ? qSnap.docs[0] : null;

        if (!docSnap) {
          const idRef = doc(db, 'tours', slug);
          const idSnap = await getDoc(idRef);
          if (idSnap.exists()) {
            docSnap = idSnap;
          }
        }

        if (cancelled) return;

        if (docSnap) {
          const fetchedTour = { id: docSnap.id, ...docSnap.data() } as Tour;
          const allowedStatuses = ['published', 'active'];
          if (fetchedTour.status && !allowedStatuses.includes(fetchedTour.status)) {
            navigate('/tours');
            return;
          }

          // Unblock page render immediately as soon as the tour document arrives
          setTour(fetchedTour);
          setSelectedPackage(getCheapestTourPackage(fetchedTour));
          setSelectedTime((prev) => {
            const slots = Array.isArray(fetchedTour.timeSlots)
              ? fetchedTour.timeSlots.map((s) => String(s || '').trim()).filter(Boolean)
              : [];
            if (slots.length > 0) {
              return slots.includes(prev) ? prev : slots[0];
            }
            return prev || DEFAULT_TOUR_TIME_SLOTS[1] || '08:00';
          });
          setOpenFaqIdx(null);
          setLoading(false);

          // Subscribe to live edits on this tour document so admin updates appear immediately
          unsubTourDoc = onSnapshot(doc(db, 'tours', docSnap.id), (liveSnap) => {
            if (cancelled) return;
            if (!liveSnap.exists()) {
              setTour(null);
              return;
            }
            const liveTour = { id: liveSnap.id, ...liveSnap.data() } as Tour;
            if (liveTour.status && !allowedStatuses.includes(liveTour.status)) {
              navigate('/tours');
              return;
            }
            setTour(liveTour);
            setSelectedPackage((prev) => {
              if (!liveTour.packages || liveTour.packages.length === 0) return null;
              if (!prev) return null;
              const matched = liveTour.packages.find(
                (p) => (prev.id && p.id === prev.id) || p.name === prev.name
              );
              return matched || getCheapestTourPackage(liveTour);
            });
          });

          // Fetch similar tours & urgency points asynchronously in parallel (non-blocking)
          const categoryId = docSnap.data().categoryId;
          Promise.allSettled([
            (async () => {
              let finalSimilar: Tour[] = [];
              if (categoryId) {
                const qCat = query(
                  collection(db, 'tours'),
                  where('categoryId', '==', categoryId),
                  limit(5)
                );
                const qSnapCat = await getDocs(qCat);
                finalSimilar = qSnapCat.docs
                  .map((d) => ({ id: d.id, ...d.data() } as Tour))
                  .filter((t) => t.id !== docSnap.id && (!t.status || allowedStatuses.includes(t.status)));
              }

              if (finalSimilar.length < 4) {
                const qAll = query(collection(db, 'tours'), limit(12));
                const qSnapAll = await getDocs(qAll);
                const otherTours = qSnapAll.docs
                  .map((d) => ({ id: d.id, ...d.data() } as Tour))
                  .filter(
                    (t) =>
                      t.id !== docSnap.id &&
                      !finalSimilar.some((st) => st.id === t.id) &&
                      (!t.status || allowedStatuses.includes(t.status))
                  );
                finalSimilar = [...finalSimilar, ...otherTours];
              }

              if (!cancelled) {
                setSimilarTours(finalSimilar.slice(0, 4));
              }
            })(),
            (async () => {
              const [urgencySnap, catsSnap, locsSnap, typesSnap] = await Promise.all([
                getDocs(collection(db, 'urgencyPoints')),
                getDocs(collection(db, 'categories')),
                getDocs(collection(db, 'locationMeta')),
                getDocs(collection(db, 'tourTypes')),
              ]);
              if (!cancelled) {
                setUrgencyPoints(
                  urgencySnap.docs.map((d) => ({ id: d.id, ...d.data() } as UrgencyPoint))
                );
                setCategories(
                  catsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Category))
                );
                setLocations(
                  locsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as LocationMeta))
                );
                setTourTypes(
                  typesSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TourType))
                );
              }
            })(),
          ]);
        } else {
          setTour(null);
          setLoading(false);
        }
      } catch (error) {
        console.error('Error fetching tour', error);
        if (!cancelled) setLoading(false);
      }
    };

    fetchTour();
    return () => {
      cancelled = true;
      if (unsubTourDoc) unsubTourDoc();
    };
  }, [slug, navigate]);

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: tour?.title,
          text: tour?.description,
          url: window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(window.location.href);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      }
    } catch {
      // User dismissed share sheet
    }
  };

  const siteUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const tourPriceSummary = tour ? getTourStartingPriceInfo(tour) : null;
  const tourPrice = tourPriceSummary?.price || 0;

  const tourTitle = tour
    ? (tour.seo?.title?.trim() ||
        (settings?.tourTitleFormat || '{{title}} | {{siteName}}')
          .replace(/\{\{\s*title\s*\}\}/gi, tour.title)
          .replace(/\{\{\s*siteName\s*\}\}/gi, siteName))
    : siteName;

  const seoDescription = tour
    ? (tour.seo?.description?.trim() ||
        `Book ${tour.title} from $${tourPrice}. Explore ${tour.location} with ${siteName}. ${tour.duration} curated experience.`)
    : (settings?.siteDescription || `Discover curated Bali tours and private island experiences with ${siteName}.`);

  const ogImageCandidate =
    resolveAbsoluteAssetUrl(siteUrl, tour?.seo?.ogImage) ||
    resolveAbsoluteAssetUrl(siteUrl, tour?.featuredImage) ||
    resolveAbsoluteAssetUrl(siteUrl, tour?.gallery?.[0]) ||
    resolveAbsoluteAssetUrl(siteUrl, settings?.ogImage) ||
    resolveAbsoluteAssetUrl(siteUrl, settings?.heroSlides?.[0]?.image);

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: siteUrl },
      { '@type': 'ListItem', position: 2, name: 'Tours', item: `${siteUrl}/tours` },
      { '@type': 'ListItem', position: 3, name: tour?.title, item: typeof window !== 'undefined' ? window.location.href : '' },
    ],
  };

  const jsonLd = tour ? generateTourSchema(tour, siteUrl, settings) : null;

  if (loading) return <Loader />;

  if (!tour) {
    return (
      <div className="min-h-[60vh] bg-white flex flex-col items-center justify-center px-6 py-20 text-center">
        <h1 className="text-3xl font-bold text-[var(--theme-ink)] font-serif">Experience Not Found</h1>
        <p className="mt-2 text-sm text-neutral-500 max-w-md">
          The tour you are looking for may have been updated or moved.
        </p>
        <Link
          to="/tours"
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--theme-primary)] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[var(--theme-primary-hover)]"
        >
          Browse All Tours
        </Link>
      </div>
    );
  }

  const galleryImages = (() => {
    const baseGallery = tour.gallery || [];
    if (tour.featuredImage) {
      const cleaned = baseGallery.filter((img) => img !== tour.featuredImage);
      return [tour.featuredImage, ...cleaned];
    }
    return baseGallery;
  })();

  const activeUrgencyPoints = urgencyPoints.filter((point) => tour?.urgencyPointIds?.includes(point.id));

  const cleanHighlights = (tour.highlights || []).map((h) => h.trim()).filter(Boolean);
  const visibleHighlights = showAllHighlights ? cleanHighlights : cleanHighlights.slice(0, 4);

  const cleanInclusions = (tour.inclusions || []).map((inc) => inc.trim()).filter(Boolean);
  const cleanExclusions = (tour.exclusions || []).map((exc) => exc.trim()).filter(Boolean);
  const hasInclusionsOrExclusions = cleanInclusions.length > 0 || cleanExclusions.length > 0;

  // Build "What to Expect" photo & description list (from dedicated whatToExpect or fallback to itinerary items with photo/description)
  const whatToExpectItems: WhatToExpectItem[] = (() => {
    const explicit = (tour.whatToExpect || []).filter(
      (item) => (item.image && item.image.trim() !== '') || (item.description && item.description.trim() !== '')
    );
    if (explicit.length > 0) return explicit;

    return (tour.itinerary || [])
      .map((item, idx) => ({
        id: `itin-${idx}`,
        image: item.image || (typeof item.pickup === 'object' ? item.pickup?.image || '' : ''),
        title: item.title || '',
        description: item.description || '',
      }))
      .filter((item) => item.image.trim() !== '' || item.description.trim() !== '');
  })();

  // Resolve Important Info, Languages, Time Slots, and FAQs for the main tour details view
  const activeInfoPackage = selectedPackage || tour.packages?.[0] || null;
  const activeLogistics = getPackageLogisticsInfo(activeInfoPackage, tour);

  const resolvedInfoSections: ImportantInfoSection[] = (() => {
    const pkgSections = (activeInfoPackage?.importantInfoSections || []).filter(
      (sec) => sec?.title?.trim() && Array.isArray(sec.content) && sec.content.some((it) => it?.trim())
    );
    if (pkgSections.length > 0) return pkgSections;
    return (tour.infoSections || []).filter(
      (sec) => sec?.title?.trim() && Array.isArray(sec.content) && sec.content.some((it) => it?.trim())
    );
  })();

  const resolvedImportantNotes =
    activeInfoPackage?.importantInfo?.trim() || tour.importantInfo?.trim() || '';

  const cleanLanguages = (tour.languages || []).map((l) => l.trim()).filter(Boolean);
  const configuredTimeSlots = Array.isArray(tour.timeSlots)
    ? tour.timeSlots.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  const cancellationPolicyText =
    'Free cancellation up to 24 hours before the activity starts for a full refund.';

  const hasImportantInfoSection =
    resolvedInfoSections.length > 0 ||
    Boolean(resolvedImportantNotes) ||
    cleanLanguages.length > 0 ||
    Boolean(tour.meetingPoint?.trim()) ||
    Boolean(activeLogistics.meetingPointTitle);

  const cleanFaqs = (tour.faqs || []).filter(
    (faq) => Boolean(faq?.question?.trim()) && Boolean(faq?.answer?.trim())
  );

  // Helper to compute live sidebar estimate for selected package + adults & children
  const getSidebarEstimate = (pkg: TourPackage | null, adults: number, children: number) => {
    const fallbackRate = tourPrice;
    const totalGuests = Math.max(1, adults) + Math.max(0, children);
    if (!pkg) {
      return {
        unitRate: fallbackRate,
        originalRate: tourPriceSummary?.originalPrice || 0,
        total: fallbackRate * totalGuests,
        unitLabel: tourPriceSummary?.unitLabel || '/ person',
      };
    }
    const baseInfo = getPackageStartingPriceInfo(pkg, fallbackRate, tour);
    const model = resolvePackageBookingModel(pkg, tour);
    if (model === 'tiered' && Array.isArray(pkg.tiers) && pkg.tiers.length > 0) {
      const quote = calculateTieredPackageQuote(pkg, adults, children, fallbackRate);
      return {
        unitRate: quote.adultRate,
        originalRate: baseInfo.originalPrice > quote.adultRate ? baseInfo.originalPrice : 0,
        total: quote.total,
        unitLabel: '/ person',
      };
    }
    return {
      unitRate: baseInfo.price,
      originalRate: baseInfo.originalPrice,
      total: baseInfo.price * totalGuests,
      unitLabel: baseInfo.unitLabel,
    };
  };

  const scrollToPackagesList = () => {
    setAvailabilityCheckTick((n) => n + 1);
    const packagesSection = document.getElementById('tour-packages');
    if (packagesSection) {
      packagesSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const openGuidedAvailabilityModal = (options?: RequestAvailabilityModalOptions) => {
    setSidebarDateOpen(false);
    setSidebarParticipantsOpen(false);
    setAvailabilityModal({
      open: true,
      initialStep: options?.initialStep || 'date',
      confirmLabel: options?.confirmLabel || 'Show available packages',
      helperText: options?.helperText,
      onComplete: options?.onComplete || scrollToPackagesList,
    });
  };

  const handleCheckAvailability = () => {
    setSidebarDateOpen(false);
    setSidebarParticipantsOpen(false);
    if (!selectedDate) {
      setDatePromptHighlight(true);
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 1024;
      if (isMobileViewport) {
        openGuidedAvailabilityModal({
          initialStep: 'date',
          confirmLabel: 'Show available packages',
          helperText: 'Pick your tour date & group size first',
          onComplete: scrollToPackagesList,
        });
      } else {
        setSidebarDateOpen(true);
      }
      return;
    }
    setDatePromptHighlight(false);
    scrollToPackagesList();
  };

  const handleMobileStickyBarAction = () => {
    if (!selectedDate) {
      openGuidedAvailabilityModal({
        initialStep: 'date',
        confirmLabel: 'Show available packages',
        helperText: 'Pick your tour date & group size first',
        onComplete: scrollToPackagesList,
      });
      return;
    }
    scrollToPackagesList();
  };

  return (
    <div className="min-h-screen bg-white text-[var(--theme-ink)] w-full pb-24 md:pb-16">
      <Helmet>
        <title>{tourTitle}</title>
        <meta name="description" content={seoDescription} />
        <link rel="canonical" href={window.location.href} />
        <meta property="og:title" content={tourTitle} />
        <meta property="og:description" content={seoDescription} />
        {ogImageCandidate && <meta property="og:image" content={ogImageCandidate} />}
        <meta property="og:url" content={window.location.href} />
        <meta property="og:type" content="product" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={tourTitle} />
        <meta name="twitter:description" content={seoDescription} />
        {ogImageCandidate && <meta name="twitter:image" content={ogImageCandidate} />}
        {jsonLd && <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>}
        <script type="application/ld+json">{JSON.stringify(breadcrumbSchema)}</script>
      </Helmet>

      {/* Breadcrumb Bar (Desktop) */}
      <div className="hidden md:block border-b border-neutral-200 bg-white py-3.5">
        <div className="container mx-auto px-4 lg:px-8">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-medium text-neutral-500">
            <Link to="/" className="hover:text-[var(--theme-ink)] transition-colors">
              Home
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
            <Link to="/tours" className="hover:text-[var(--theme-ink)] transition-colors">
              Tours
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
            <span className="text-[var(--theme-ink)] font-semibold">{tour.title}</span>
          </nav>
        </div>
      </div>

      {/* Mobile Top Controls */}
      <div className="md:hidden relative w-full">
        <TourGallery images={galleryImages} />
        <div className="absolute top-3.5 left-3.5 right-3.5 z-20 flex items-center justify-between pointer-events-none">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="pointer-events-auto h-10 w-10 flex items-center justify-center bg-black/45 backdrop-blur-md border border-white/15 rounded-full text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={handleShare}
            aria-label="Share tour"
            className="pointer-events-auto h-10 px-3.5 flex items-center gap-1.5 bg-black/45 backdrop-blur-md border border-white/15 rounded-full text-white text-xs font-semibold"
          >
            <Share2 className="h-4 w-4" />
            <span>{copiedLink ? 'Copied' : 'Share'}</span>
          </button>
        </div>
      </div>

      <main className="container mx-auto px-4 sm:px-6 lg:px-8 pt-5 md:pt-10">
        {/* Title & Editorial Metadata Line */}
        <header className="pb-4 mb-5 md:pb-0 md:mb-8 border-b border-neutral-200 md:border-b-0 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="space-y-2.5 md:space-y-3 max-w-4xl">
            <h1 className="text-[22px] sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[var(--theme-ink)] font-serif leading-[1.2] md:leading-[1.15]">
              {tour.title}
            </h1>
            {(() => {
              const belowTitleLabel = labels.find((l) => l.id === tour.belowTitleLabelId);
              if (!belowTitleLabel) return null;
              return (
                <div className="flex">
                  <span
                    className="inline-block rounded-[6px] px-2.5 py-0.5 text-xs font-bold text-white"
                    style={{ backgroundColor: belowTitleLabel.color || 'var(--theme-primary)' }}
                  >
                    {belowTitleLabel.name}
                  </span>
                </div>
              );
            })()}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[13px] sm:text-sm text-neutral-600">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--theme-ink)] tabular-nums whitespace-nowrap">
                <Star className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-current text-[var(--theme-primary)] shrink-0" />
                {hasReviews ? realRating.toFixed(1) : 'New'}
                {hasReviews ? (
                  <span className="font-normal text-neutral-500">
                    ({realReviewCount} {realReviewCount === 1 ? 'review' : 'reviews'})
                  </span>
                ) : null}
              </span>
              {(() => {
                const categoryName = resolveTourCategoryName(tour, categories);
                if (!categoryName) return null;
                return (
                  <>
                    <span className="hidden sm:inline text-neutral-300" aria-hidden="true">
                      ·
                    </span>
                    <Link
                      to={`/tours?category=${encodeURIComponent(categoryName)}`}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[var(--theme-ink)] hover:underline underline-offset-4"
                    >
                      <Tag className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-neutral-400 shrink-0" />
                      {categoryName}
                    </Link>
                  </>
                );
              })()}
              {(() => {
                const zoneName = resolveTourLocationZone(tour, locations);
                const displayLoc = tour.location || zoneName;
                if (!displayLoc) return null;
                return (
                  <>
                    <span className="hidden sm:inline text-neutral-300" aria-hidden="true">
                      ·
                    </span>
                    <Link
                      to={`/tours?zone=${encodeURIComponent(zoneName || displayLoc)}`}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[var(--theme-ink)] hover:underline underline-offset-4"
                    >
                      <MapPin className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-neutral-400 shrink-0" />
                      {displayLoc}
                    </Link>
                  </>
                );
              })()}
              {(() => {
                const format = resolveTourFormat(tour, tourTypes);
                return (
                  <>
                    <span className="hidden sm:inline text-neutral-300" aria-hidden="true">
                      ·
                    </span>
                    <Link
                      to={`/tours?type=${format}`}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[var(--theme-ink)] hover:underline underline-offset-4"
                    >
                      <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-neutral-400 shrink-0" />
                      {getTourFormatLabel(format)}
                    </Link>
                  </>
                );
              })()}
              {tour.duration && (
                <>
                  <span className="hidden sm:inline text-neutral-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-neutral-400 shrink-0" />
                    {tour.duration}
                  </span>
                </>
              )}
              {tour.packages && tour.packages.length > 0 && (
                <>
                  <span className="hidden sm:inline text-neutral-300" aria-hidden="true">
                    ·
                  </span>
                  <a
                    href="#tour-packages"
                    className="inline-flex items-center gap-0.5 font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline underline-offset-4 whitespace-nowrap"
                  >
                    <span>
                      {tour.packages.length} {tour.packages.length === 1 ? 'package' : 'packages'} available
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleShare}
            className="hidden md:inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-neutral-200 bg-white px-5 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-neutral-400 hover:bg-neutral-50 cursor-pointer"
          >
            <Share2 className="h-4 w-4 text-neutral-500" /> {copiedLink ? 'Link Copied' : 'Share'}
          </button>
        </header>

        {/* Desktop Gallery */}
        <div className="hidden md:block">
          <TourGallery images={galleryImages} />
        </div>

        {/* Urgency / Assurance Highlights */}
        {activeUrgencyPoints.length > 0 && (
          <div className="mt-5 md:mt-8 grid gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {activeUrgencyPoints.map((point) => {
              const IconComponent = (Icons as any)[point.icon] || ShieldCheck;
              return (
                <div
                  key={point.id}
                  className="flex items-center gap-3.5 p-3.5 sm:p-4 rounded-xl bg-white border border-neutral-200"
                >
                  <div className="h-10 w-10 shrink-0 rounded-lg bg-neutral-100 flex items-center justify-center text-[var(--theme-ink)]">
                    <IconComponent className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[var(--theme-ink)]">{point.title}</h2>
                    <p className="text-xs text-neutral-500 leading-relaxed mt-0.5">{point.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Main 2-Column Editorial Layout */}
        <div className="mt-5 md:mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-start">
          <div className="lg:col-span-8 space-y-6 md:space-y-10 min-w-0">
            {/* 1. HIGHLIGHTS */}
            {cleanHighlights.length > 0 && (
              <section id="highlights" className="scroll-mt-[116px]">
                <div className="rounded-2xl bg-white border border-neutral-200 p-4 sm:p-6 space-y-3.5">
                  <h2 className="text-base sm:text-lg font-bold text-[var(--theme-ink)]">Highlights</h2>
                  <ul className="space-y-2.5">
                    {visibleHighlights.map((h, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-neutral-400 shrink-0" />
                        <span className="text-sm text-neutral-700 leading-relaxed">{h}</span>
                      </li>
                    ))}
                  </ul>
                  {cleanHighlights.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllHighlights((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-ink)] underline underline-offset-4 hover:text-[var(--theme-primary)] pt-1 cursor-pointer"
                    >
                      <span>{showAllHighlights ? 'Show less' : 'See more'}</span>
                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 transition-transform',
                          showAllHighlights && 'rotate-180'
                        )}
                      />
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* 2. PACKAGES */}
            {tour.packages && tour.packages.length > 0 ? (
              <div id="tour-packages" className="scroll-mt-[116px]">
                <PackageSliderSection
                  tour={tour}
                  selectedPackageName={selectedPackage ? selectedPackage.name : null}
                  onSelectPackage={(pkg) => setSelectedPackage(pkg)}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  selectedTime={selectedTime}
                  onSelectTime={setSelectedTime}
                  selectedParticipants={selectedAdults}
                  onSelectParticipants={setSelectedAdults}
                  selectedChildren={selectedChildren}
                  onSelectChildren={setSelectedChildren}
                  availabilityCheckTick={availabilityCheckTick}
                  onRequestDateAndParticipants={openGuidedAvailabilityModal}
                />
              </div>
            ) : (
              <section id="tour-packages" className="lg:hidden pt-2 space-y-4">
                <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">Packages</h2>
                <BookingForm
                  tour={tour}
                  selectedPackage={selectedPackage}
                  initialAdults={selectedAdults}
                  initialChildren={selectedChildren}
                  onSelectPackage={(pkg) => setSelectedPackage(pkg)}
                />
              </section>
            )}

            {/* 3. INCLUSION / EXCLUSION */}
            {hasInclusionsOrExclusions && (
              <section id="inclusions" className="scroll-mt-[116px] space-y-4">
                <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">Inclusion &amp; Exclusion</h2>

                <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-5">
                  {cleanInclusions.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                        What&apos;s Included
                      </h3>
                      <ul className="space-y-2">
                        {cleanInclusions.map((inc, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-sm text-[var(--theme-ink)]">
                            <Check className="h-4 w-4 text-[var(--theme-ink)] shrink-0 mt-0.5" />
                            <span className="leading-snug">{inc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {cleanInclusions.length > 0 && cleanExclusions.length > 0 && (
                    <div className="border-t border-neutral-100" />
                  )}

                  {cleanExclusions.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                        Not Included
                      </h3>
                      <ul className="space-y-2">
                        {cleanExclusions.map((exc, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-sm text-neutral-600">
                            <X className="h-4 w-4 text-neutral-400 shrink-0 mt-0.5" />
                            <span className="leading-snug">{exc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 4. WHAT TO EXPECT (Overview Paragraph + Photo & 1-2 Sentence Description List) */}
            {(tour.description || whatToExpectItems.length > 0) && (
              <section id="what-to-expect" className="scroll-mt-[116px] space-y-5">
                <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">What to expect</h2>

                {tour.description && (
                  <p className="text-sm sm:text-[15px] leading-relaxed text-neutral-700 whitespace-pre-wrap">
                    {tour.description}
                  </p>
                )}

                {whatToExpectItems.length > 0 && (
                  <div className="space-y-6 pt-1">
                    {whatToExpectItems.map((item, idx) => (
                      <div key={item.id || idx} className="space-y-2.5">
                        {item.image && (
                          <div className="rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-100 aspect-[16/10]">
                            <SmartImage
                              src={item.image}
                              alt={item.title || `${tour.title} highlight ${idx + 1}`}
                              aspectRatio="auto"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        {(item.title || item.description) && (
                          <div className="flex items-start gap-2 px-0.5">
                            {item.image && (
                              <span
                                className="text-[11px] leading-5 text-neutral-500 select-none shrink-0"
                                aria-hidden="true"
                              >
                                ▲
                              </span>
                            )}
                            <p className="text-sm text-neutral-700 leading-relaxed">
                              {item.title && (
                                <span className="font-bold text-[var(--theme-ink)]">
                                  {item.title}
                                  {item.description ? ' — ' : ''}
                                </span>
                              )}
                              {item.description}
                            </p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* 5. IMPORTANT INFORMATION & GOOD TO KNOW */}
            {hasImportantInfoSection && (
              <section id="important-info" className="scroll-mt-[116px] space-y-4">
                <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">
                  Important information
                </h2>

                <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-6">
                  {/* Practical Essentials Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 pb-5 border-b border-neutral-100">
                    <div className="flex items-start gap-3">
                      <MapPin className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                          {activeLogistics.requiresPickupAddress ? 'Hotel Pickup' : 'Meeting Point'}
                        </p>
                        <p className="text-sm text-[var(--theme-ink)] font-medium mt-0.5 leading-snug">
                          {activeLogistics.requiresPickupAddress
                            ? activeLogistics.pickupCoverage || 'Complimentary private hotel/villa pickup in main Bali areas.'
                            : activeLogistics.meetingPointTitle || tour.meetingPoint || 'Meet directly at the activity basecamp.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3">
                      <Clock className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                          Start Times
                        </p>
                        <p className="text-sm text-[var(--theme-ink)] font-medium mt-0.5 leading-snug tabular-nums">
                          {configuredTimeSlots.length > 0
                            ? configuredTimeSlots.join(' · ')
                            : 'Flexible daily departures (' + DEFAULT_TOUR_TIME_SLOTS.slice(0, 4).join(', ') + ')'}
                        </p>
                      </div>
                    </div>

                    {cleanLanguages.length > 0 && (
                      <div className="flex items-start gap-3">
                        <Globe className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                            Languages
                          </p>
                          <p className="text-sm text-[var(--theme-ink)] font-medium mt-0.5 leading-snug">
                            {cleanLanguages.join(', ')}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex items-start gap-3">
                      <ShieldCheck className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                          Cancellation Policy
                        </p>
                        <p className="text-sm text-[var(--theme-ink)] font-medium mt-0.5 leading-snug">
                          {cancellationPolicyText}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Structured Important Info Lists */}
                  {resolvedInfoSections.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
                      {resolvedInfoSections.map((sec, sIdx) => {
                        const cleanItems = (sec.content || []).map((it) => it.trim()).filter(Boolean);
                        if (cleanItems.length === 0) return null;
                        return (
                          <div key={sIdx} className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--theme-ink)]">
                              {sec.title}
                            </h3>
                            <ul className="space-y-1.5">
                              {cleanItems.map((item, iIdx) => (
                                <li
                                  key={iIdx}
                                  className="flex items-start gap-2 text-sm text-neutral-600 leading-relaxed"
                                >
                                  <span className="mt-2 h-1.5 w-1.5 rounded-full bg-neutral-400 shrink-0" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Free-text Important Notes */}
                  {resolvedImportantNotes && (
                    <div
                      className={cn(
                        'flex items-start gap-3 text-sm text-neutral-600 leading-relaxed',
                        resolvedInfoSections.length > 0 && 'pt-5 border-t border-neutral-100'
                      )}
                    >
                      <Info className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
                      <p className="whitespace-pre-line">{resolvedImportantNotes}</p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 6. FREQUENTLY ASKED QUESTIONS */}
            {cleanFaqs.length > 0 && (
              <section id="faqs" className="scroll-mt-[116px] space-y-4">
                <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">
                  Frequently asked questions
                </h2>

                <div className="rounded-2xl border border-neutral-200 bg-white divide-y divide-neutral-100 overflow-hidden">
                  {cleanFaqs.map((faq, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={idx}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          aria-expanded={isOpen}
                          className="w-full min-h-[52px] px-4 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-neutral-50 transition-colors cursor-pointer"
                        >
                          <span className="flex items-start gap-2.5 text-sm sm:text-[15px] font-semibold text-[var(--theme-ink)] leading-snug">
                            <HelpCircle className="h-4 w-4 text-neutral-400 shrink-0 mt-0.5" />
                            <span>{faq.question}</span>
                          </span>
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 text-neutral-400 shrink-0 transition-transform duration-200',
                              isOpen && 'rotate-180 text-[var(--theme-primary)]'
                            )}
                          />
                        </button>
                        {isOpen && (
                          <div className="px-4 sm:px-6 pb-5 pt-0.5 pl-11 sm:pl-[52px] text-sm text-neutral-600 leading-relaxed whitespace-pre-line">
                            {faq.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 7. REVIEWS */}
            <section id="reviews" className="pt-4 border-t border-neutral-200 scroll-mt-[116px]">
              <ReviewSection tourId={tour.id} />
            </section>

            {/* 8. RELATED TOURS */}
            {similarTours.length > 0 && (
              <section id="related-tours" className="pt-6 border-t border-neutral-200 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg sm:text-xl font-bold text-[var(--theme-ink)]">You might like</h2>
                  <Link
                    to="/tours"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 hover:text-[var(--theme-primary)] transition-colors"
                  >
                    See all <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  {similarTours.slice(0, 4).map((st) => {
                    const cardImg = st.featuredImage || st.gallery?.[0] || '';
                    const cardPrice = getTourStartingPriceInfo(st).price;

                    return (
                      <Link
                        key={st.id}
                        to={`/tour/${st.slug || st.id}`}
                        onClick={() => {
                          try {
                            if (st.slug) {
                              sessionStorage.setItem(`balitrava_tour_${st.slug}`, JSON.stringify(st));
                            }
                            sessionStorage.setItem(`balitrava_tour_${st.id}`, JSON.stringify(st));
                          } catch {
                            // Ignore storage errors
                          }
                        }}
                        className="group rounded-xl border border-neutral-200 bg-white overflow-hidden hover:border-neutral-300 hover:shadow-md transition-all flex flex-col"
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden bg-neutral-100 shrink-0">
                          <SmartImage
                            src={cardImg}
                            alt={st.title}
                            aspectRatio="auto"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        </div>
                        <div className="p-2.5 sm:p-3.5 flex flex-col flex-1 justify-between gap-2 min-w-0">
                          <div className="space-y-1">
                            {st.location && (
                              <p className="text-[10px] sm:text-[11px] font-medium text-neutral-500 truncate">
                                {st.location}
                              </p>
                            )}
                            <h3 className="text-xs sm:text-sm font-bold text-[var(--theme-ink)] leading-snug group-hover:text-[var(--theme-primary)] transition-colors">
                              {st.title}
                            </h3>
                          </div>
                          <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-neutral-100">
                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-semibold text-neutral-600 tabular-nums">
                              <Star className="h-3 w-3 fill-[var(--theme-primary)] text-[var(--theme-primary)]" />
                              {st.rating ? st.rating.toFixed(1) : 'New'}
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-[var(--theme-ink)] tabular-nums">
                              <FormattedPrice amount={cardPrice} />
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          {/* Sticky Desktop Sidebar / Mobile Top Booking Card */}
          <aside className="order-first lg:order-none lg:col-span-4 lg:sticky lg:top-[104px] h-fit self-start z-20">
            {tour.packages && tour.packages.length > 0 ? (
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)] space-y-4">
                {/* Price Summary Header */}
                {(() => {
                  const activePkgForSidebar = selectedPackage || tour.packages[0] || null;
                  const est = getSidebarEstimate(
                    activePkgForSidebar,
                    selectedAdults,
                    selectedChildren
                  );
                  return (
                    <div className="flex items-end justify-between gap-3 pb-3.5 border-b border-neutral-100">
                      <div className="space-y-0.5 min-w-0">
                        <span className="text-[11px] font-medium text-neutral-500">
                          From
                        </span>
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="text-2xl font-bold text-[var(--theme-ink)] tabular-nums">
                            <FormattedPrice amount={est.unitRate} />
                          </span>
                          {est.originalRate > est.unitRate && (
                            <span className="text-xs text-neutral-400 line-through tabular-nums">
                              <FormattedPrice amount={est.originalRate} />
                            </span>
                          )}
                          <span className="text-xs text-neutral-500 whitespace-nowrap">
                            {est.unitLabel}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <span className="block text-[11px] text-neutral-500">
                          {formatParticipantSummary(selectedAdults, selectedChildren)}
                        </span>
                        <span className="text-sm font-bold text-[var(--theme-ink)]">
                          <FormattedPrice amount={est.total} />
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Guided Step 1 & Step 2: Modern Date Picker -> Auto-jump to Adult | Children */}
                <div className="space-y-2.5">
                  <ModernDatePicker
                    value={selectedDate}
                    onChange={(ymd) => {
                      setSelectedDate(ymd);
                      setDatePromptHighlight(false);
                    }}
                    isOpen={sidebarDateOpen}
                    onOpenChange={(open) => {
                      setSidebarDateOpen(open);
                      if (open) setSidebarParticipantsOpen(false);
                    }}
                    onAfterSelect={() => {
                      setSidebarParticipantsOpen(true);
                    }}
                    highlightPrompt={datePromptHighlight && !selectedDate}
                    label="Select date"
                    align="right"
                  />

                  <ModernParticipantPicker
                    adults={selectedAdults}
                    childrenCount={selectedChildren}
                    onChangeAdults={setSelectedAdults}
                    onChangeChildren={setSelectedChildren}
                    isOpen={sidebarParticipantsOpen}
                    onOpenChange={(open) => {
                      setSidebarParticipantsOpen(open);
                      if (open) setSidebarDateOpen(false);
                    }}
                    label="Participants"
                    align="right"
                  />
                </div>

                {datePromptHighlight && !selectedDate && (
                  <p className="text-xs font-medium text-[var(--theme-primary-text,var(--theme-primary))] px-0.5">
                    Please pick a tour date first to check availability.
                  </p>
                )}

                {/* Primary CTA — 10% Color Preset Accent */}
                <button
                  type="button"
                  onClick={handleCheckAvailability}
                  className="w-full min-h-[48px] rounded-full bg-[var(--theme-primary)] hover:bg-[var(--theme-primary-hover)] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  Check availability
                </button>

                <p className="flex items-center justify-center gap-2 text-[11px] text-neutral-500 text-center">
                  <Check className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                  <span>Free cancellation (24h) · Instant confirmation</span>
                </p>
              </div>
            ) : (
              <BookingForm
                tour={tour}
                selectedPackage={selectedPackage}
                initialAdults={selectedAdults}
                initialChildren={selectedChildren}
                onSelectPackage={(pkg) => setSelectedPackage(pkg)}
              />
            )}
          </aside>
        </div>
      </main>

      {/* Mobile Sticky Bottom CTA Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-[50] bg-white/95 backdrop-blur-md border-t border-neutral-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3 lg:hidden">
        <button
          type="button"
          onClick={() =>
            openGuidedAvailabilityModal({
              initialStep: 'date',
              confirmLabel: 'Show available packages',
              onComplete: scrollToPackagesList,
            })
          }
          className="flex flex-col min-w-0 text-left cursor-pointer"
        >
          <span className="text-[11px] font-medium text-neutral-500 truncate">
            {selectedDate
              ? `${formatReadableDate(selectedDate)} · ${formatParticipantSummary(
                  selectedAdults,
                  selectedChildren
                )}`
              : 'Tap to choose date & guests'}
          </span>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl font-bold text-[var(--theme-ink)] tabular-nums">
              <FormattedPrice
                amount={
                  selectedPackage
                    ? getPackageStartingPriceInfo(selectedPackage, tourPrice, tour).price
                    : tourPrice
                }
              />
            </span>
            <span className="text-[11px] text-neutral-500">/ person</span>
            {!selectedPackage && tourPriceSummary && tourPriceSummary.originalPrice > tourPriceSummary.price && (
              <span className="text-xs text-neutral-400 line-through tabular-nums">
                <FormattedPrice amount={tourPriceSummary.originalPrice} />
              </span>
            )}
          </div>
        </button>
        {tour.packages && tour.packages.length > 0 ? (
          <button
            type="button"
            onClick={handleMobileStickyBarAction}
            className="min-h-[46px] inline-flex items-center justify-center rounded-full bg-[var(--theme-primary)] px-6 py-2.5 text-sm font-bold text-white hover:bg-[var(--theme-primary-hover)] transition-colors shrink-0 whitespace-nowrap cursor-pointer"
          >
            {selectedDate ? 'View packages' : 'Check availability'}
          </button>
        ) : (
          <a
            href="#tour-packages"
            className="min-h-[46px] inline-flex items-center justify-center rounded-full bg-[var(--theme-primary)] px-6 py-2.5 text-sm font-bold text-white hover:bg-[var(--theme-primary-hover)] transition-colors shrink-0 whitespace-nowrap"
          >
            Check availability
          </a>
        )}
      </div>

      {/* Guided Date -> Adult | Children Modal / Mobile Bottom Sheet */}
      <AvailabilityPickerModal
        isOpen={availabilityModal.open}
        onClose={() => setAvailabilityModal((prev) => ({ ...prev, open: false }))}
        date={selectedDate}
        onChangeDate={(ymd) => {
          setSelectedDate(ymd);
          setDatePromptHighlight(false);
        }}
        adults={selectedAdults}
        childrenCount={selectedChildren}
        onChangeAdults={setSelectedAdults}
        onChangeChildren={setSelectedChildren}
        initialStep={availabilityModal.initialStep}
        confirmLabel={availabilityModal.confirmLabel}
        helperText={availabilityModal.helperText}
        onComplete={() => {
          availabilityModal.onComplete?.();
        }}
      />

      {/* Full-screen Gallery Overlay */}
      <AnimatePresence>
        {showAllPhotos && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-[#15231C] flex flex-col"
          >
            <div className="flex items-center justify-between p-5 border-b border-white/10">
              <button
                type="button"
                onClick={() => setShowAllPhotos(false)}
                aria-label="Close gallery"
                className="h-11 w-11 flex items-center justify-center bg-white/10 rounded-full text-white"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div className="text-center">
                <h3 className="text-white font-semibold text-sm">Photo Gallery</h3>
                <p className="text-white/60 text-xs">{galleryImages.length} Photos</p>
              </div>
              <div className="w-11" />
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-6">
              <div className="grid grid-cols-2 gap-4 max-w-4xl mx-auto">
                {galleryImages.map((img, i) => (
                  <div
                    key={i}
                    className={cn(
                      'rounded-xl overflow-hidden bg-white/5',
                      i % 3 === 0 ? 'col-span-2 aspect-video' : 'aspect-square'
                    )}
                  >
                    <SmartImage src={img} alt={`${tour.title} ${i + 1}`} aspectRatio="auto" />
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
