import { useState, useEffect, useMemo, useRef } from 'react';
import { db, isQuotaExceededError, isFirestoreQuotaExhausted } from '../../lib/convexDb';
import { collection, query, where, onSnapshot } from '../../lib/convexDb';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Tour } from '../../types';
import { useAllReviewStats, resolveTourReviewStat } from '../../lib/reviewStats';
import {
  useSettings,
  defaultHomePageHeadings,
  interpolateSiteName,
} from '../../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../../lib/brandDefaults';
import { InlineSectionHeadingEditor } from './InlineHeroEditorModal';
import TourCard from '../TourCard';

interface TopRatedToursProps {
  sourceTours?: Tour[];
}

export default function TopRatedTours({ sourceTours }: TopRatedToursProps) {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const copy =
    settings?.homePageHeadings?.guestFavorites || defaultHomePageHeadings.guestFavorites;
  const sliderRef = useRef<HTMLDivElement>(null);
  const reviewStats = useAllReviewStats();
  const [fetchedTours, setFetchedTours] = useState<Tour[]>([]);

  useEffect(() => {
    // Skip Firestore read completely when Home already supplies tours
    if (sourceTours !== undefined) return;
    if (isFirestoreQuotaExhausted()) return;

    const q = query(collection(db, 'tours'), where('status', 'in', ['published', 'active']));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const allTours = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Tour));
        setFetchedTours(allTours);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          console.warn('[TopRatedTours] Firestore daily read quota exceeded.');
        } else {
          console.error('[TopRatedTours Fetch Error]:', error);
        }
      }
    );

    return () => unsubscribe();
  }, [sourceTours]);

  const tours = useMemo(() => {
    const list = sourceTours !== undefined ? sourceTours : fetchedTours;
    const withRealStats = list.map((t, index) => ({
      tour: t,
      stat: resolveTourReviewStat(reviewStats, t),
      index,
    }));

    const topReviewed = withRealStats
      .filter((item) => item.stat.count > 0 && item.stat.rating >= 4.0)
      .sort((a, b) => {
        if (b.stat.rating !== a.stat.rating) return b.stat.rating - a.stat.rating;
        if (b.stat.count !== a.stat.count) return b.stat.count - a.stat.count;
        return a.index - b.index;
      });

    const selectedIds = new Set(topReviewed.map((item) => item.tour.id));

    // Backfill remaining slots up to 4 so Guest Favorites never shows an almost-empty row
    // when only 1-3 tours have collected reviews so far.
    const fallbackTours = withRealStats
      .filter((item) => !selectedIds.has(item.tour.id))
      .sort((a, b) => {
        if (b.stat.count !== a.stat.count) return b.stat.count - a.stat.count;
        if (b.stat.rating !== a.stat.rating) return b.stat.rating - a.stat.rating;
        const aBookings = Number((a.tour as any).bookingsCount || 0);
        const bBookings = Number((b.tour as any).bookingsCount || 0);
        if (bBookings !== aBookings) return bBookings - aBookings;
        return a.index - b.index;
      });

    return [...topReviewed, ...fallbackTours].slice(0, 4).map((item) => item.tour);
  }, [sourceTours, fetchedTours, reviewStats]);

  const scrollMobileSlider = (direction: 'prev' | 'next') => {
    if (!sliderRef.current) return;
    const cardWidth = sliderRef.current.clientWidth * 0.82;
    sliderRef.current.scrollBy({
      left: direction === 'next' ? cardWidth : -cardWidth,
      behavior: 'smooth',
    });
  };

  if (tours.length === 0) return null;

  return (
    <section className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 md:py-16">
      <div className="mb-6 sm:mb-8 flex items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E]">
              {interpolateSiteName(
                copy.eyebrow || defaultHomePageHeadings.guestFavorites.eyebrow,
                siteName
              )}
            </p>
            <InlineSectionHeadingEditor
              sectionKey="guestFavorites"
              sectionLabel="Guest Favorites Section"
              currentEyebrow={copy.eyebrow || defaultHomePageHeadings.guestFavorites.eyebrow}
              currentHeading={copy.heading || defaultHomePageHeadings.guestFavorites.heading}
              currentSubheading={
                copy.subheading ?? defaultHomePageHeadings.guestFavorites.subheading
              }
            />
          </div>
          <h2 className="text-2xl sm:text-4xl font-bold text-[#163326] font-serif mt-1.5">
            {interpolateSiteName(
              copy.heading || defaultHomePageHeadings.guestFavorites.heading,
              siteName
            )}
          </h2>
          {(copy.subheading ?? defaultHomePageHeadings.guestFavorites.subheading) && (
            <p className="mt-1.5 text-sm sm:text-base text-[#5A6760]">
              {interpolateSiteName(
                copy.subheading ?? defaultHomePageHeadings.guestFavorites.subheading,
                siteName
              )}
            </p>
          )}
        </div>

        {/* Mobile Slider Controls */}
        {tours.length > 1 && (
          <div className="flex sm:hidden items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => scrollMobileSlider('prev')}
              aria-label="Previous favorite tour"
              className="h-9 w-9 rounded-[8px] border border-[var(--theme-border,#E6DDD0)] bg-[var(--theme-card,#FFFFFF)] text-[var(--theme-ink,#163326)] flex items-center justify-center active:scale-95 transition-transform"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollMobileSlider('next')}
              aria-label="Next favorite tour"
              className="h-9 w-9 rounded-[8px] border border-[var(--theme-border,#E6DDD0)] bg-[var(--theme-card,#FFFFFF)] text-[var(--theme-ink,#163326)] flex items-center justify-center active:scale-95 transition-transform"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Mobile Horizontal Snap Slider | Tablet/Desktop Grid */}
      <div
        ref={sliderRef}
        className="flex sm:grid overflow-x-auto sm:overflow-visible snap-x snap-mandatory scrollbar-hide gap-3.5 sm:gap-6 sm:grid-cols-2 lg:grid-cols-4 pb-2 sm:pb-0"
      >
        {tours.map((tour, index) => (
          <div
            key={tour.id}
            className="w-[78vw] max-w-[300px] sm:w-auto sm:max-w-none shrink-0 snap-start"
          >
            <TourCard tour={tour} index={index} />
          </div>
        ))}
      </div>
    </section>
  );
}
