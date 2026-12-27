import { useState, useEffect, useRef } from 'react';
import { db, isQuotaExceededError, isFirestoreQuotaExhausted } from '../../lib/convexDb';
import { collection, getDocs } from '../../lib/convexDb';
import { Review } from '../../types';
import { BadgeCheck, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import {
  useSettings,
  defaultHomePageHeadings,
  interpolateSiteName,
} from '../../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../../lib/brandDefaults';
import { InlineSectionHeadingEditor } from './InlineHeroEditorModal';
import SmartImage from '../SmartImage';
import { cn } from '../../lib/utils';

const REVIEWS_CACHE_KEY = 'balitrava_home_reviews_cache_v3';

interface CachedReviewsPayload {
  fiveStarReviews: Review[];
  totalCount: number;
  averageRating: number;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatReviewDate(raw: any): string {
  if (!raw) return '';
  const ms = raw?.seconds
    ? raw.seconds * 1000
    : typeof raw === 'number'
    ? raw
    : Date.parse(raw);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(
      new Date(ms)
    );
  } catch {
    return '';
  }
}

/**
 * Limits guest review text to at most 2 concise sentences (<= 130 chars)
 * so every review card stays compact and uniform in height.
 */
function compactReviewComment(raw?: string, maxChars = 130): string {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const sentences = cleaned.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) || [cleaned];
  const twoSentences = sentences.slice(0, 2).join(' ').trim();

  if (twoSentences.length <= maxChars) {
    return twoSentences;
  }

  const firstSentence = (sentences[0] || '').trim();
  if (firstSentence.length >= 45 && firstSentence.length <= maxChars) {
    return firstSentence;
  }

  const slice = twoSentences.slice(0, maxChars).replace(/\s+\S*$/, '').replace(/[,;:\-–]+$/, '');
  return `${slice}…`;
}

function readCachedPayload(): CachedReviewsPayload | null {
  try {
    const cached = localStorage.getItem(REVIEWS_CACHE_KEY);
    if (!cached) return null;
    const parsed = JSON.parse(cached) as CachedReviewsPayload;
    if (Array.isArray(parsed?.fiveStarReviews)) {
      return {
        fiveStarReviews: shuffleArray(parsed.fiveStarReviews),
        totalCount: Number(parsed.totalCount) || parsed.fiveStarReviews.length,
        averageRating: Number(parsed.averageRating) || 5.0,
      };
    }
  } catch {
    // Ignore cache errors
  }
  return null;
}

export default function ReviewSlider() {
  const { settings, activePreset } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const copy = settings?.homePageHeadings?.reviews || defaultHomePageHeadings.reviews;
  const isDarkTheme = Boolean(activePreset.isDark);
  const sliderRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const [initialCache] = useState<CachedReviewsPayload | null>(() => readCachedPayload());
  const [reviews, setReviews] = useState<Review[]>(() => initialCache?.fiveStarReviews || []);
  const [totalCount, setTotalCount] = useState<number>(() => initialCache?.totalCount || 0);
  const [averageRating, setAverageRating] = useState<number>(() => initialCache?.averageRating || 5.0);

  useEffect(() => {
    if (isFirestoreQuotaExhausted()) return;
    let cancelled = false;

    (async () => {
      try {
        const snapshot = await getDocs(collection(db, 'reviews'));
        if (cancelled) return;

        // Include all published reviews (skip only explicitly rejected or pending ones)
        const published = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as Review))
          .filter((r) => r.status !== 'rejected' && r.status !== 'pending');

        const computedTotal = published.length;
        const computedAvg =
          computedTotal > 0
            ? Number(
                (
                  published.reduce(
                    (acc, r) => acc + Math.min(5, Math.max(1, Number(r.rating) || 5)),
                    0
                  ) / computedTotal
                ).toFixed(1)
              )
            : 5.0;

        // Display random 5-star reviews only
        const fiveStarOnly = published.filter((r) => Math.round(Number(r.rating)) === 5);
        const shuffledFiveStar = shuffleArray(fiveStarOnly);

        setReviews(shuffledFiveStar);
        setTotalCount(computedTotal);
        setAverageRating(computedAvg);
        setActiveIndex(0);

        try {
          const payload: CachedReviewsPayload = {
            fiveStarReviews: fiveStarOnly,
            totalCount: computedTotal,
            averageRating: computedAvg,
          };
          localStorage.setItem(REVIEWS_CACHE_KEY, JSON.stringify(payload));
        } catch {
          // Ignore storage errors
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          console.warn('[ReviewSlider] Firestore daily read quota exceeded; using cached reviews.');
        } else {
          console.error('[ReviewSlider Fetch Error]:', error);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleScroll = () => {
    const el = sliderRef.current;
    if (!el) return;
    const firstCard = el.firstElementChild as HTMLElement | null;
    if (!firstCard) return;
    const cardStep = firstCard.offsetWidth + 12;
    const idx = Math.round(el.scrollLeft / cardStep);
    setActiveIndex(Math.max(0, Math.min(reviews.length - 1, idx)));
  };

  const scrollByDirection = (direction: 'prev' | 'next') => {
    const el = sliderRef.current;
    if (!el) return;
    const firstCard = el.firstElementChild as HTMLElement | null;
    const step = firstCard ? firstCard.offsetWidth + 12 : el.clientWidth * 0.8;
    el.scrollBy({
      left: direction === 'next' ? step : -step,
      behavior: 'smooth',
    });
  };

  const scrollToIndex = (index: number) => {
    const el = sliderRef.current;
    if (!el) return;
    const card = el.children[index] as HTMLElement | undefined;
    if (!card) return;
    el.scrollTo({ left: card.offsetLeft, behavior: 'smooth' });
    setActiveIndex(index);
  };

  if (reviews.length === 0) return null;

  const showCompactCounter = reviews.length > 8;

  return (
    <section
      className={cn(
        'py-8 sm:py-12 md:py-14 border-y border-[var(--theme-border,#E6DDD0)]',
        isDarkTheme ? 'bg-[var(--theme-surface,#1A1D24)]' : 'bg-[var(--theme-surface,#F4F6FA)]'
      )}
    >
      <div className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Compact Header Row + Live Rating Summary + Carousel Arrows */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-5 mb-4 sm:mb-6">
          <div className="space-y-1 max-w-xl">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[var(--theme-primary-text,var(--theme-primary,#0F1B33))]">
                {interpolateSiteName(
                  copy.eyebrow || defaultHomePageHeadings.reviews.eyebrow,
                  siteName
                )}
              </p>
              <InlineSectionHeadingEditor
                sectionKey="reviews"
                sectionLabel="Guest Reviews Section"
                currentEyebrow={copy.eyebrow || defaultHomePageHeadings.reviews.eyebrow}
                currentHeading={copy.heading || defaultHomePageHeadings.reviews.heading}
                currentSubheading={copy.subheading || ''}
                variant={isDarkTheme ? 'dark-overlay' : 'light-surface'}
              />
            </div>

            <h2 className="text-[18px] sm:text-2xl md:text-3xl font-extrabold text-[var(--theme-ink,#0F172A)] tracking-tight leading-tight">
              {interpolateSiteName(
                copy.heading || defaultHomePageHeadings.reviews.heading,
                siteName
              )}
            </h2>

            {copy.subheading?.trim() && (
              <p className="text-xs sm:text-sm text-[var(--theme-muted,#64748B)] max-w-lg leading-snug line-clamp-2">
                {interpolateSiteName(copy.subheading, siteName)}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            {/* Compact Rating Summary Across All Published Reviews */}
            <div
              className="flex items-center gap-2.5 px-3 py-1.5 bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E7ECF4)] shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
              style={{ borderRadius: 'var(--theme-card-radius, 12px)' }}
            >
              <span className="text-base sm:text-lg font-extrabold text-[var(--theme-ink,#0F172A)] tabular-nums leading-none">
                {averageRating.toFixed(1)}
              </span>
              <div className="space-y-0.5">
                <div className="flex items-center gap-0.5">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className={cn(
                        'h-3 w-3',
                        i < Math.round(averageRating)
                          ? 'fill-[#F59E0B] text-[#F59E0B]'
                          : 'text-[var(--theme-border,#CBD5E1)]'
                      )}
                    />
                  ))}
                </div>
                <p className="text-[10px] font-medium text-[var(--theme-muted,#64748B)] tabular-nums leading-none">
                  {totalCount || reviews.length}{' '}
                  {(totalCount || reviews.length) === 1 ? 'review' : 'reviews'}
                </p>
              </div>
            </div>

            {/* Carousel Controls */}
            {reviews.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scrollByDirection('prev')}
                  aria-label="Previous guest review"
                  className="h-8 w-8 rounded-full bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E7ECF4)] text-[var(--theme-ink,#0F172A)] flex items-center justify-center hover:border-[var(--theme-primary,#0F1B33)]/40 active:scale-95 transition-all"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollByDirection('next')}
                  aria-label="Next guest review"
                  className="h-8 w-8 rounded-full bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E7ECF4)] text-[var(--theme-ink,#0F172A)] flex items-center justify-center hover:border-[var(--theme-primary,#0F1B33)]/40 active:scale-95 transition-all"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Aligned Horizontal Snap Slider (Respects Parent px-4 Left Margin on Mobile) */}
        <div
          ref={sliderRef}
          onScroll={handleScroll}
          className="flex overflow-x-auto snap-x snap-mandatory scrollbar-hide gap-3 sm:gap-4 pb-1"
        >
          {reviews.map((review) => {
            const dateLabel = formatReviewDate((review as any).createdAt);
            const shortComment = compactReviewComment(review.comment, 130);

            return (
              <article
                key={review.id}
                className="w-[78vw] max-w-[288px] sm:w-[300px] lg:w-[calc((100%-32px)/3)] shrink-0 snap-start bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E7ECF4)] shadow-[0_4px_16px_rgba(15,23,42,0.04)] p-4 flex flex-col justify-between gap-3"
                style={{ borderRadius: 'var(--theme-card-radius, 16px)' }}
              >
                <div className="space-y-2">
                  {/* 5 Stars + Verified Label */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5" aria-label="5 out of 5 stars">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]"
                        />
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <BadgeCheck className="h-3 w-3 shrink-0" />
                      <span>Verified</span>
                    </span>
                  </div>

                  {/* Reviewed Tour Name (Single Compact Line) */}
                  {review.tourTitle && (
                    <p className="text-[11.5px] font-bold text-[var(--theme-ink,#0F172A)] leading-tight truncate">
                      {review.tourTitle}
                    </p>
                  )}

                  {/* Consistent 3-Line Compact Quote Height */}
                  <p className="text-[12.5px] sm:text-[13px] text-[var(--theme-muted,#475569)] leading-[1.48] line-clamp-3 h-[56px] sm:h-[58px] overflow-hidden">
                    &ldquo;{shortComment}&rdquo;
                  </p>
                </div>

                {/* Compact Reviewer Footer */}
                <div className="flex items-center justify-between gap-2.5 pt-3 border-t border-[var(--theme-border,#E7ECF4)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="h-8 w-8 rounded-full text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0"
                      style={{ backgroundColor: 'var(--theme-primary,#0F1B33)' }}
                    >
                      {review.userPhoto ? (
                        <SmartImage
                          src={review.userPhoto}
                          alt={review.userName}
                          aspectRatio="auto"
                          containerClassName="h-full w-full"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span>{(review.userName?.[0] || 'G').toUpperCase()}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--theme-ink,#0F172A)] truncate leading-tight">
                        {review.userName}
                      </p>
                      <p className="text-[11px] text-[var(--theme-muted,#64748B)] truncate leading-tight mt-0.5">
                        {review.nationality || 'Verified Traveler'}
                      </p>
                    </div>
                  </div>
                  {dateLabel && (
                    <span className="text-[10.5px] font-medium text-[var(--theme-muted,#64748B)] shrink-0 tabular-nums">
                      {dateLabel}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {/* Clean Scroll Indicator (Dots for <= 8 cards, crisp counter for large collections) */}
        {reviews.length > 1 && (
          <div className="mt-3.5 flex items-center justify-center gap-1.5">
            {showCompactCounter ? (
              <span className="text-[11px] font-semibold text-[var(--theme-muted,#64748B)] tabular-nums">
                {activeIndex + 1} / {reviews.length} five-star reviews
              </span>
            ) : (
              <div className="flex items-center gap-1.5" role="tablist" aria-label="Review slides">
                {reviews.map((review, idx) => (
                  <button
                    key={review.id}
                    type="button"
                    role="tab"
                    aria-selected={activeIndex === idx}
                    aria-label={`View review ${idx + 1}`}
                    onClick={() => scrollToIndex(idx)}
                    className={cn(
                      'h-1.5 rounded-full transition-all',
                      activeIndex === idx ? 'w-5' : 'w-1.5 opacity-30'
                    )}
                    style={{
                      backgroundColor:
                        activeIndex === idx
                          ? 'var(--theme-primary,#0F1B33)'
                          : 'var(--theme-muted,#64748B)',
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
