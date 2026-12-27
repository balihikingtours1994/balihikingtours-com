import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
} from 'lucide-react';
import SmartImage from '../SmartImage';
import FormattedPrice from '../FormattedPrice';
import { CompanyProfile, HeroSlide, Tour, UserProfile } from '../../types';
import { HeroStyleId, SearchBarStyleId } from '../../lib/designPresets';
import { useAllReviewStats, resolveTourReviewStat } from '../../lib/reviewStats';
import { defaultCompanyProfile } from '../../lib/SettingsContext';
import { InlineHeroEditorTrigger } from './InlineHeroEditorModal';
import { cn } from '../../lib/utils';
import { getTourStartingPriceInfo } from '../../lib/pricingUtils';

export interface ThemedSearchBarProps {
  variant: Exclude<SearchBarStyleId, 'preset'>;
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  isDark?: boolean;
  onDarkBanner?: boolean;
  className?: string;
}

const POPULAR_DESTINATIONS = ['Ubud', 'Nusa Penida', 'Mount Batur', 'Uluwatu', 'Waterfalls'];

export function ThemedSearchBar({
  variant,
  searchTerm,
  setSearchTerm,
  onSubmit,
  isDark = false,
  onDarkBanner = false,
  className,
}: ThemedSearchBarProps) {
  const navigate = useNavigate();

  const handleQuickTag = (tag: string) => {
    setSearchTerm(tag);
    navigate(`/tours?search=${encodeURIComponent(tag)}`);
  };

  // 1. AIRBNB MULTI-SEGMENT BAR
  if (variant === 'airbnb-multi') {
    return (
      <form
        onSubmit={onSubmit}
        data-search-bar="true"
        className={cn(
          'flex items-center justify-between gap-2 rounded-[10px] border border-[var(--theme-border,#E6DDD0)] bg-[var(--theme-card,#FFFFFF)] p-1.5 pl-4 sm:pl-5 shadow-[0_6px_20px_rgba(0,0,0,0.1)] hover:shadow-[0_10px_26px_rgba(0,0,0,0.14)] transition-shadow w-full max-w-3xl',
          className
        )}
        style={{ borderRadius: '10px' }}
      >
        <div className="flex-1 min-w-0 flex items-center gap-3">
          <div className="flex-1 min-w-0 text-left">
            <span className="hidden sm:block text-[11px] font-bold text-[var(--theme-ink,#15231C)]">
              Where in Bali?
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Ubud, Nusa Penida, waterfalls, cultural tours..."
              className="w-full bg-transparent text-sm text-[var(--theme-ink,#15231C)] placeholder:text-[var(--theme-muted,#5A6760)] focus:outline-none truncate"
            />
          </div>
        </div>

        <div className="hidden md:flex items-center gap-4 px-5 border-l border-[var(--theme-border,#E6DDD0)] text-xs shrink-0 text-left">
          <div>
            <span className="block font-bold text-[var(--theme-ink,#15231C)]">When</span>
            <span className="text-[var(--theme-muted,#5A6760)]">Flexible dates</span>
          </div>
        </div>

        <button
          type="submit"
          data-search-btn="true"
          aria-label="Search experiences"
          className="h-10 w-10 sm:h-11 sm:w-11 rounded-[8px] text-white flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer"
          style={{
            backgroundColor: 'var(--theme-primary, #B86B1E)',
            borderRadius: '8px',
          }}
        >
          <Search className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>
      </form>
    );
  }

  // 2. KLOOK FLOATING APP CARD
  if (variant === 'klook-floating') {
    return (
      <form
        onSubmit={onSubmit}
        data-search-bar="true"
        className={cn(
          'flex items-center gap-2 rounded-[10px] bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E6DDD0)] p-1.5 pl-4 shadow-[0_8px_24px_rgba(0,0,0,0.09)] w-full max-w-2xl',
          className
        )}
        style={{ borderRadius: '10px' }}
      >
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search tours, Ubud, Nusa Penida, activities..."
          className="flex-1 min-w-0 bg-transparent text-sm text-[var(--theme-ink,#15231C)] placeholder:text-[var(--theme-muted,#5A6760)] focus:outline-none py-2"
        />
        <button
          type="submit"
          data-search-btn="true"
          aria-label="Search"
          className="h-10 w-10 sm:h-11 sm:w-11 rounded-[8px] text-white flex items-center justify-center shrink-0 transition-all hover:opacity-95 active:scale-95 cursor-pointer"
          style={{
            backgroundColor: 'var(--theme-primary, #B86B1E)',
            borderRadius: '8px',
          }}
        >
          <Search className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>
      </form>
    );
  }

  // 3. APPLE LIQUID GLASS BAR
  if (variant === 'apple-glass') {
    return (
      <form onSubmit={onSubmit} className={cn('w-full max-w-xl', className)}>
        <div
          data-search-bar="true"
          className={cn(
            'flex items-center gap-2 rounded-[10px] border p-1.5 pl-4 backdrop-blur-xl transition-all',
            onDarkBanner
              ? 'bg-white/15 border-white/25 text-white'
              : isDark
              ? 'bg-[#181A20]/90 border-[#2B2F3A] text-white'
              : 'bg-white/85 border-[var(--theme-border,#E6DDD0)] shadow-[0_6px_24px_rgba(0,0,0,0.06)] text-[var(--theme-ink,#15231C)]'
          )}
          style={{ borderRadius: '10px' }}
        >
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search Bali destinations, temples, islands..."
            className={cn(
              'flex-1 min-w-0 bg-transparent text-sm focus:outline-none py-1.5',
              onDarkBanner
                ? 'text-white placeholder:text-white/70'
                : 'text-[var(--theme-ink,#15231C)] placeholder:text-[var(--theme-muted,#5A6760)]'
            )}
          />
          <button
            type="submit"
            data-search-btn="true"
            aria-label="Search"
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-[8px] text-white flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer"
            style={{
              backgroundColor: 'var(--theme-primary, #B86B1E)',
              borderRadius: '8px',
            }}
          >
            <Search className="h-4 w-4" />
          </button>
        </div>
      </form>
    );
  }

  // 4. EDITORIAL MINIMAL UNDERLINED PROMPT
  if (variant === 'editorial-line') {
    return (
      <form
        onSubmit={onSubmit}
        data-search-bar="true"
        className={cn(
          'flex items-center gap-3 border-b pb-2 w-full max-w-lg pt-1 transition-colors',
          onDarkBanner
            ? 'border-white/40 focus-within:border-white'
            : 'border-[var(--theme-ink,#15231C)]/35 focus-within:border-[var(--theme-primary,#B86B1E)]',
          className
        )}
      >
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search sanctuaries, temples, Ubud, coast..."
          className={cn(
            'flex-1 bg-transparent text-sm focus:outline-none',
            onDarkBanner
              ? 'text-white placeholder:text-white/70'
              : 'text-[var(--theme-ink,#15231C)] placeholder:text-[var(--theme-muted,#5A6760)]'
          )}
        />
        <button
          type="submit"
          data-search-btn="true"
          aria-label="Search"
          className={cn(
            'h-8 w-8 rounded-[8px] flex items-center justify-center transition-colors shrink-0 cursor-pointer',
            onDarkBanner
              ? 'text-white hover:text-white/80'
              : 'text-[var(--theme-ink,#15231C)] hover:text-[var(--theme-primary,#B86B1E)]'
          )}
        >
          <Search className="h-4 w-4" />
        </button>
      </form>
    );
  }

  // 5. SEARCH + QUICK DESTINATION CHIPS
  if (variant === 'destination-chips') {
    return (
      <div className={cn('w-full max-w-2xl space-y-2.5', className)}>
        <form
          onSubmit={onSubmit}
          data-search-bar="true"
          className="flex items-center gap-2 rounded-[10px] bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E6DDD0)] p-1.5 pl-4 shadow-lg"
          style={{ borderRadius: '10px' }}
        >
          <MapPin className="h-4 w-4 text-[var(--theme-primary,#B86B1E)] shrink-0" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Where in Bali would you like to explore?"
            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--theme-ink,#15231C)] placeholder:text-[var(--theme-muted,#5A6760)] focus:outline-none py-2"
          />
          <button
            type="submit"
            data-search-btn="true"
            aria-label="Search"
            className="h-10 w-10 sm:h-11 sm:w-11 rounded-[8px] text-white flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer"
            style={{
              backgroundColor: 'var(--theme-primary, #B86B1E)',
              borderRadius: '8px',
            }}
          >
            <Search className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
        </form>
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-0.5">
          <span
            className={cn(
              'text-[11px] font-semibold shrink-0 mr-1',
              onDarkBanner ? 'text-white/80' : 'text-[var(--theme-muted,#5A6760)]'
            )}
          >
            Popular:
          </span>
          {POPULAR_DESTINATIONS.map((dest) => (
            <button
              key={dest}
              type="button"
              onClick={() => handleQuickTag(dest)}
              className={cn(
                'px-3 py-1 rounded-[6px] text-xs font-semibold shrink-0 transition-colors cursor-pointer',
                onDarkBanner
                  ? 'bg-white/15 text-white hover:bg-white/25 backdrop-blur-md'
                  : 'bg-[var(--theme-surface,#F3EDE2)] text-[var(--theme-ink,#15231C)] hover:bg-[var(--theme-primary,#B86B1E)] hover:text-white'
              )}
            >
              {dest}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 6. COMPACT APP ACTION BAR
  if (variant === 'compact-inline') {
    return (
      <form
        onSubmit={onSubmit}
        data-search-bar="true"
        className={cn(
          'flex items-center gap-2 w-full max-w-xl rounded-[10px] bg-[var(--theme-card,#FFFFFF)] border border-[var(--theme-border,#E6DDD0)] p-1.5 pl-3.5 shadow-sm',
          className
        )}
        style={{ borderRadius: '10px' }}
      >
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search Bali tours, drivers & packages..."
          className="flex-1 min-w-0 bg-transparent text-sm text-[var(--theme-ink,#15231C)] placeholder:text-[var(--theme-muted,#5A6760)] focus:outline-none py-1.5"
        />
        <button
          type="submit"
          data-search-btn="true"
          aria-label="Search"
          className="h-9 w-9 sm:h-10 sm:w-10 rounded-[8px] text-white flex items-center justify-center shrink-0 shadow-sm transition-transform active:scale-95 cursor-pointer"
          style={{
            backgroundColor: 'var(--theme-primary, #B86B1E)',
            borderRadius: '8px',
          }}
        >
          <Search className="h-4 w-4" />
        </button>
      </form>
    );
  }

  // 7. SUNLIT BORDERLESS SEARCH ('joyful-soft')
  if (variant === 'joyful-soft') {
    return (
      <form
        onSubmit={onSubmit}
        className={cn(
          'flex items-center gap-3 w-full max-w-2xl border-b-2 border-dashed pb-2.5 transition-colors',
          onDarkBanner
            ? 'border-white/40 focus-within:border-white'
            : 'border-[var(--theme-border,#E6DFD1)] focus-within:border-[var(--theme-ink,#181816)]',
          className
        )}
      >
        <span
          aria-hidden="true"
          className="h-3 w-3 rounded-full shrink-0"
          style={{ backgroundColor: 'var(--theme-primary, #F05D23)' }}
        />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Where do you feel like wandering in Bali?"
          className={cn(
            'flex-1 min-w-0 bg-transparent text-base sm:text-lg font-bold focus:outline-none',
            onDarkBanner
              ? 'text-white placeholder:text-white/75'
              : 'text-[var(--theme-ink,#181816)] placeholder:text-[var(--theme-muted,#8A857C)]'
          )}
        />
        <button
          type="submit"
          aria-label="Explore Bali"
          className="px-5 py-2 rounded-full text-xs sm:text-sm font-bold text-white shrink-0 transition-transform hover:scale-[1.02] active:scale-95 cursor-pointer"
          style={{ backgroundColor: 'var(--theme-ink, #181816)' }}
        >
          Go
        </button>
      </form>
    );
  }

  // 0. DEFAULT: CLASSIC ELEVATED BAR ('classic-pill')
  return (
    <form onSubmit={onSubmit} className={cn('w-full max-w-2xl', className)}>
      <div
        data-search-bar="true"
        className="bg-white rounded-[10px] p-1.5 pl-4 sm:pl-5 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.14)] border border-[#E6DDD0] flex items-center gap-2 sm:gap-3"
        style={{ borderRadius: '10px' }}
      >
        <input
          type="text"
          placeholder="What do you want to experience in Bali?"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="flex-1 min-w-0 bg-transparent border-none py-2 text-sm sm:text-base font-medium text-[#15231C] placeholder:text-[#7B8780] focus:outline-none"
        />
        <button
          type="submit"
          data-search-btn="true"
          aria-label="Search"
          className="h-10 w-10 sm:h-11 sm:w-11 text-white rounded-[8px] shadow-sm active:scale-95 transition-all flex items-center justify-center shrink-0 cursor-pointer"
          style={{
            backgroundColor: 'var(--theme-primary, #B86B1E)',
            borderRadius: '8px',
          }}
        >
          <Search className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>
      </div>
    </form>
  );
}

// ============================================================================
// CUSTOM HERO SECTIONS (For any HeroStyleId != 'preset')
// ============================================================================

export interface CustomHeroSectionProps {
  heroStyle: Exclude<HeroStyleId, 'preset'>;
  searchBarStyle: SearchBarStyleId;
  defaultSearchVariant?: Exclude<SearchBarStyleId, 'preset'>;
  siteName: string;
  cp: CompanyProfile;
  tours: Tour[];
  heroSlides: HeroSlide[];
  currentSlide: number;
  setCurrentSlide: React.Dispatch<React.SetStateAction<number>>;
  isDark?: boolean;
  profile: UserProfile | null;
}

export function CustomHeroSection({
  heroStyle,
  searchBarStyle,
  defaultSearchVariant = 'classic-pill',
  siteName,
  cp,
  tours,
  heroSlides,
  currentSlide,
  setCurrentSlide,
  isDark = false,
  profile,
}: CustomHeroSectionProps) {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const reviewStats = useAllReviewStats();
  const isAdmin = profile?.role === 'admin' || profile?.role === 'superadmin';

  const activeSlide = heroSlides[currentSlide];
  const fallbackHeroImage =
    activeSlide?.image || tours[0]?.featuredImage || tours[0]?.gallery?.[0];
  const heroTitle =
    activeSlide?.title?.trim() || cp.heroHeadline || defaultCompanyProfile.heroHeadline;
  const heroSubtitle =
    activeSlide?.description?.trim() ||
    activeSlide?.subtitle?.trim() ||
    cp.heroSubheadline ||
    defaultCompanyProfile.heroSubheadline;
  const heroBadge =
    activeSlide?.badge?.trim() || cp.tagline || `Curated Private Journeys · ${siteName}`;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) {
      navigate('/tours');
      return;
    }
    navigate(`/tours?search=${encodeURIComponent(q)}`);
  };

  const resolveSearchVariant = (
    preferredForHero: Exclude<SearchBarStyleId, 'preset'>
  ): Exclude<SearchBarStyleId, 'preset'> => {
    if (searchBarStyle && searchBarStyle !== 'preset') return searchBarStyle;
    return preferredForHero || defaultSearchVariant;
  };

  // -------------------------------------------------------------------------
  // 1. ORIGINAL FULL-WIDTH CINEMATIC SLIDER ('original-slider')
  // -------------------------------------------------------------------------
  if (heroStyle === 'original-slider') {
    const sbVariant = resolveSearchVariant('classic-pill');
    return (
      <section
        data-dark-surface="true"
        className="relative min-h-[68vh] md:min-h-[76vh] w-full overflow-hidden bg-[#163326] flex items-end pt-14 pb-12 md:pt-20 md:pb-16"
      >
        {fallbackHeroImage && (
          <div className="absolute inset-0">
            <SmartImage
              src={fallbackHeroImage}
              alt={heroTitle}
              aspectRatio="auto"
              containerClassName="h-full w-full"
              className="h-full w-full object-cover"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/25" />
          </div>
        )}

        <div className="relative z-10 container mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="max-w-3xl space-y-3.5">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E6B87A]">
                {heroBadge}
              </p>
              {isAdmin && (
                <InlineHeroEditorTrigger
                  currentSlideIndex={currentSlide}
                  activeSlide={activeSlide}
                  cp={cp}
                  variant="dark-overlay"
                />
              )}
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-bold text-white font-serif leading-[1.08] tracking-tight">
              {heroTitle}
            </h1>
            <p className="text-sm sm:text-lg text-white/90 max-w-2xl leading-relaxed">
              {heroSubtitle}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to={activeSlide?.ctaLink || '/tours'}
                className="inline-flex min-h-[46px] items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-95"
                style={{
                  backgroundColor: 'var(--theme-primary, #B86B1E)',
                  borderRadius: 'var(--theme-btn-radius, 9999px)',
                }}
              >
                <span>{activeSlide?.ctaText || 'Explore Experiences'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/planner"
                className="inline-flex min-h-[46px] items-center gap-2 border border-white/30 bg-white/10 backdrop-blur-sm px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/20 transition-colors"
                style={{ borderRadius: 'var(--theme-btn-radius, 9999px)' }}
              >
                <Sparkles className="h-4 w-4 text-[#E6B87A]" />
                <span>Plan Custom Trip</span>
              </Link>
            </div>
          </div>

          <ThemedSearchBar
            variant={sbVariant}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onSubmit={handleSearchSubmit}
            isDark={isDark}
            onDarkBanner
          />
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 2. KLOOK APP CARD + OVERLAPPING SEARCH ('klook-overlap')
  // -------------------------------------------------------------------------
  if (heroStyle === 'klook-overlap') {
    const sbVariant = resolveSearchVariant('klook-floating');
    return (
      <section className="container mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-5 pb-2">
        <div
          data-dark-surface="true"
          className="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-[#1F1F1F] min-h-[210px] sm:min-h-[300px] flex items-center"
        >
          {fallbackHeroImage && (
            <>
              <SmartImage
                src={fallbackHeroImage}
                alt={heroTitle}
                aspectRatio="auto"
                containerClassName="absolute inset-0 h-full w-full"
                className="h-full w-full object-cover"
                priority
              />
              <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-black/20" />
            </>
          )}

          <div className="relative z-10 p-5 sm:p-10 max-w-xl space-y-2.5 text-white">
            <span
              className="inline-block rounded-full px-3 py-1 text-[11px] font-bold text-white"
              style={{ backgroundColor: 'var(--theme-primary, #B86B1E)' }}
            >
              Explore Bali · Instant Deals
            </span>
            <h1 className="text-2xl sm:text-4xl lg:text-[42px] font-extrabold leading-tight tracking-tight text-white drop-shadow-sm">
              {heroTitle}
            </h1>
            <p className="text-xs sm:text-sm text-white/85 line-clamp-2">{heroSubtitle}</p>
          </div>
        </div>

        <div className="relative z-20 -mt-6 sm:-mt-7 max-w-2xl mx-auto px-2 sm:px-0 flex justify-center">
          <ThemedSearchBar
            variant={sbVariant}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onSubmit={handleSearchSubmit}
            isDark={isDark}
          />
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 3. AIRBNB SEARCH-FIRST + PHOTO SPOTLIGHT ('airbnb-spotlight')
  // -------------------------------------------------------------------------
  if (heroStyle === 'airbnb-spotlight') {
    const sbVariant = resolveSearchVariant('airbnb-multi');
    return (
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-4 space-y-5">
        <div className="flex justify-center">
          <ThemedSearchBar
            variant={sbVariant}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onSubmit={handleSearchSubmit}
            isDark={isDark}
          />
        </div>

        {fallbackHeroImage && (
          <div
            data-dark-surface="true"
            className="relative overflow-hidden min-h-[210px] sm:min-h-[270px] flex items-end p-6 sm:p-9 bg-[#1A1A1A]"
            style={{ borderRadius: 'var(--theme-card-radius, 20px)' }}
          >
            <SmartImage
              src={fallbackHeroImage}
              alt={heroTitle}
              aspectRatio="auto"
              containerClassName="absolute inset-0 h-full w-full"
              className="h-full w-full object-cover"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-black/15" />
            <div className="relative z-10 max-w-xl space-y-2.5 text-white">
              <span className="inline-block rounded-full bg-white/20 backdrop-blur-md px-3 py-1 text-[11px] font-semibold text-white">
                {heroBadge}
              </span>
              <h1 className="text-2xl sm:text-4xl font-bold leading-tight tracking-tight text-white">
                {heroTitle}
              </h1>
              <p className="text-xs sm:text-sm text-white/85 line-clamp-2">{heroSubtitle}</p>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                <Link
                  to={activeSlide?.ctaLink || '/tours'}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white"
                  style={{
                    backgroundColor: 'var(--theme-primary, #B86B1E)',
                    borderRadius: 'var(--theme-btn-radius, 12px)',
                  }}
                >
                  <span>{activeSlide?.ctaText || 'Explore experiences'}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 4. GETYOURGUIDE EXCURSION SEARCH + TRUST BAR ('gyg-maritime')
  // -------------------------------------------------------------------------
  if (heroStyle === 'gyg-maritime') {
    const sbVariant = resolveSearchVariant('classic-pill');
    return (
      <section data-dark-surface="true" className="relative bg-[#1A2B49] text-white overflow-hidden">
        {fallbackHeroImage && (
          <>
            <SmartImage
              src={fallbackHeroImage}
              alt={heroTitle}
              aspectRatio="auto"
              containerClassName="absolute inset-0 h-full w-full"
              className="h-full w-full object-cover"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B1526]/92 via-[#10203A]/78 to-[#10203A]/45" />
          </>
        )}

        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 relative z-10">
          <div className="max-w-2xl space-y-4">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/15 backdrop-blur-sm px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
              <Star className="h-3.5 w-3.5 fill-[var(--theme-primary,#B86B1E)] text-[var(--theme-primary,#B86B1E)]" />
              Unforgettable Bali Excursions
            </span>

            <h1 className="text-3xl sm:text-5xl font-extrabold leading-[1.08] tracking-tight text-white">
              {heroTitle}
            </h1>

            <p className="text-sm sm:text-base text-white/90 leading-relaxed max-w-xl">
              {heroSubtitle}
            </p>

            <div className="pt-2">
              <ThemedSearchBar
                variant={sbVariant}
                searchTerm={searchTerm}
                setSearchTerm={setSearchTerm}
                onSubmit={handleSearchSubmit}
                isDark={isDark}
                onDarkBanner
              />
            </div>
          </div>
        </div>

        <div className="relative z-10 border-t border-white/15 bg-[#0F1B30]/80 backdrop-blur-md">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-6 text-xs sm:text-sm font-medium text-white/95">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>Free cancellation up to 24h in advance</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                <span>Verified local Balinese private guides</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-sky-400 shrink-0" />
                <span>Instant booking &amp; mobile voucher</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 5. APPLE CENTERED KEYNOTE + FRAMED CINEMA ('apple-keynote')
  // -------------------------------------------------------------------------
  if (heroStyle === 'apple-keynote') {
    const sbVariant = resolveSearchVariant('apple-glass');
    return (
      <section className="pt-8 pb-8 sm:pt-14 sm:pb-12 px-4 sm:px-6 lg:px-8">
        <div className="container mx-auto max-w-4xl text-center space-y-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--theme-primary-text,var(--theme-primary,#945213))]">
            {heroBadge}
          </p>
          <h1 className="text-3xl sm:text-6xl font-bold tracking-[-0.03em] leading-[1.05] text-[var(--theme-ink,#15231C)]">
            {heroTitle}
          </h1>
          <p className="text-sm sm:text-lg text-[var(--theme-muted,#5A6760)] max-w-2xl mx-auto leading-relaxed">
            {heroSubtitle}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              to={activeSlide?.ctaLink || '/tours'}
              className="inline-flex min-h-[44px] items-center gap-2 px-6 py-2.5 text-xs sm:text-sm font-semibold text-white"
              style={{
                backgroundColor: 'var(--theme-primary, #B86B1E)',
                borderRadius: 'var(--theme-btn-radius, 9999px)',
              }}
            >
              <span>{activeSlide?.ctaText || 'Explore Experiences'}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/planner"
              className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold border border-[var(--theme-border,#E6DDD0)] bg-[var(--theme-card,#FFFFFF)] text-[var(--theme-ink,#15231C)]"
              style={{ borderRadius: 'var(--theme-btn-radius, 9999px)' }}
            >
              <Sparkles className="h-4 w-4 text-[var(--theme-primary,#B86B1E)]" />
              <span>Plan Itinerary</span>
            </Link>
          </div>

          <div className="pt-2 flex justify-center">
            <ThemedSearchBar
              variant={sbVariant}
              searchTerm={searchTerm}
              setSearchTerm={setSearchTerm}
              onSubmit={handleSearchSubmit}
              isDark={isDark}
            />
          </div>
        </div>

        {fallbackHeroImage && (
          <div className="container mx-auto max-w-6xl mt-8 sm:mt-10">
            <div
              className="relative overflow-hidden aspect-[16/10] sm:aspect-[21/9] border border-[var(--theme-border,#E6DDD0)] shadow-[0_20px_50px_rgba(0,0,0,0.12)]"
              style={{ borderRadius: 'calc(var(--theme-card-radius, 20px) + 4px)' }}
            >
              <SmartImage
                src={fallbackHeroImage}
                alt={heroTitle}
                aspectRatio="auto"
                containerClassName="h-full w-full"
                className="h-full w-full object-cover"
                priority
              />
            </div>
          </div>
        )}
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 6. 50/50 LUXURY MAGAZINE SPLIT ('editorial-split')
  // -------------------------------------------------------------------------
  if (heroStyle === 'editorial-split') {
    const sbVariant = resolveSearchVariant('editorial-line');
    return (
      <section className="border-b border-[var(--theme-border,#E6DDD0)]">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-center py-7 sm:py-12 lg:py-16">
            <div className="lg:col-span-5 space-y-5 order-2 lg:order-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[var(--theme-primary-text,var(--theme-primary,#945213))]">
                {heroBadge}
              </p>
              <h1 className="text-3xl sm:text-5xl font-serif font-medium leading-[1.07] tracking-tight text-[var(--theme-ink,#15231C)]">
                {heroTitle}
              </h1>
              <p className="text-sm sm:text-base text-[var(--theme-muted,#5A6760)] leading-relaxed">
                {heroSubtitle}
              </p>

              <ThemedSearchBar
                variant={sbVariant}
                searchTerm={searchTerm}
                setSearchTerm={setSearchTerm}
                onSubmit={handleSearchSubmit}
                isDark={isDark}
              />

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to={activeSlide?.ctaLink || '/tours'}
                  className="inline-flex min-h-[44px] items-center gap-2 px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-white"
                  style={{
                    backgroundColor: 'var(--theme-secondary, #163326)',
                    borderRadius: 'var(--theme-btn-radius, 8px)',
                  }}
                >
                  <span>{activeSlide?.ctaText || 'Discover Journeys'}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/planner"
                  className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--theme-ink,#15231C)] border border-[var(--theme-border,#E6DDD0)]"
                  style={{ borderRadius: 'var(--theme-btn-radius, 8px)' }}
                >
                  <Calendar className="h-3.5 w-3.5 text-[var(--theme-primary,#B86B1E)]" />
                  <span>Bespoke Planner</span>
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7 order-1 lg:order-2">
              <div
                className="relative overflow-hidden aspect-[16/10] sm:aspect-[4/3] bg-[var(--theme-surface,#F3EDE2)]"
                style={{ borderRadius: 'var(--theme-card-radius, 12px)' }}
              >
                {fallbackHeroImage && (
                  <SmartImage
                    src={fallbackHeroImage}
                    alt={heroTitle}
                    aspectRatio="auto"
                    containerClassName="h-full w-full"
                    className="h-full w-full object-cover"
                    priority
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 7. ISLAND BENTO MOSAIC ('bento-mosaic')
  // -------------------------------------------------------------------------
  if (heroStyle === 'bento-mosaic') {
    const sbVariant = resolveSearchVariant('destination-chips');
    const sideTours = tours.slice(0, 2);

    return (
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-8 pb-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
          {/* Primary Bento Banner (7 cols) */}
          <div
            data-dark-surface="true"
            className="lg:col-span-7 relative overflow-hidden min-h-[280px] sm:min-h-[380px] flex flex-col justify-between p-5 sm:p-8 bg-[#163326] text-white"
            style={{ borderRadius: 'var(--theme-card-radius, 20px)' }}
          >
            {fallbackHeroImage && (
              <>
                <SmartImage
                  src={fallbackHeroImage}
                  alt={heroTitle}
                  aspectRatio="auto"
                  containerClassName="absolute inset-0 h-full w-full"
                  className="h-full w-full object-cover"
                  priority
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/50 to-black/25" />
              </>
            )}

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                style={{ backgroundColor: 'var(--theme-primary, #B86B1E)' }}
              >
                <Compass className="h-3.5 w-3.5" /> {heroBadge}
              </span>
            </div>

            <div className="relative z-10 space-y-4 mt-8">
              <div className="space-y-2 max-w-xl">
                <h1 className="text-2xl sm:text-4xl lg:text-[44px] font-extrabold leading-tight tracking-tight text-white">
                  {heroTitle}
                </h1>
                <p className="text-xs sm:text-sm text-white/85 line-clamp-2">{heroSubtitle}</p>
              </div>

              <ThemedSearchBar
                variant={sbVariant}
                searchTerm={searchTerm}
                setSearchTerm={setSearchTerm}
                onSubmit={handleSearchSubmit}
                isDark={isDark}
                onDarkBanner
              />
            </div>
          </div>

          {/* Right Bento Cards (5 cols: 2 horizontal/stacked live tour spotlights) */}
          <div className="lg:col-span-5 grid grid-cols-2 lg:grid-cols-1 gap-3 sm:gap-5">
            {sideTours.map((t) => {
              const stat = resolveTourReviewStat(reviewStats, t);
              return (
                <Link
                  key={t.id}
                  to={`/tour/${t.slug || t.id}`}
                  data-dark-surface="true"
                  className="relative overflow-hidden min-h-[155px] sm:min-h-[180px] flex flex-col justify-end p-3.5 sm:p-5 group border border-[var(--theme-border,#E6DDD0)] bg-[#1A2420]"
                  style={{ borderRadius: 'var(--theme-card-radius, 10px)' }}
                >
                  <SmartImage
                    src={t.featuredImage || t.gallery?.[0]}
                    alt={t.title}
                    aspectRatio="auto"
                    containerClassName="absolute inset-0 h-full w-full"
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-700"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                  <div className="relative z-10 text-white space-y-1">
                    <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-semibold text-white/85">
                      <span className="truncate">{t.location || 'Bali'}</span>
                      <span className="inline-flex items-center gap-0.5 text-[var(--theme-primary,#B86B1E)] shrink-0 tabular-nums">
                        <Star className="h-3 w-3 fill-current" />{' '}
                        <span className="text-white">
                          {stat.hasReviews ? `${stat.rating.toFixed(1)} (${stat.count})` : 'New'}
                        </span>
                      </span>
                    </div>
                    <h3 className="text-xs sm:text-base font-bold leading-snug text-white">
                      {t.title}
                    </h3>
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[11px] sm:text-xs font-bold text-white tabular-nums">
                        From <FormattedPrice amount={getTourStartingPriceInfo(t).price} />
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-white/80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 8. JOYFUL BORDERLESS EDITORIAL ('joyful-canvas')
  // -------------------------------------------------------------------------
  if (heroStyle === 'joyful-canvas') {
    const sbVariant = resolveSearchVariant('joyful-soft');
    const words = heroTitle.trim().split(/\s+/);
    const splitAt = Math.max(1, Math.ceil(words.length / 2));
    const leadPart = words.slice(0, splitAt).join(' ');
    const boldPart = words.slice(splitAt).join(' ');

    return (
      <section className="container mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 pt-10 pb-12 sm:pt-16 sm:pb-14">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[var(--theme-muted,#8A857C)]">
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 rounded-full"
                style={{
                  background: 'linear-gradient(135deg, var(--theme-primary,#F05D23), #FFD57A)',
                }}
              />
              <span>{heroBadge}</span>
            </span>
            {isAdmin && (
              <InlineHeroEditorTrigger
                currentSlideIndex={currentSlide}
                activeSlide={activeSlide}
                cp={cp}
                variant={isDark ? 'dark-overlay' : 'light-surface'}
              />
            )}
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-[58px] font-extrabold tracking-tight leading-[1.08]">
            <span className="text-[var(--theme-muted,#8A857C)] font-semibold">{leadPart} </span>
            <span className="text-[var(--theme-ink,#181816)]">{boldPart}</span>
          </h1>

          <p className="text-base sm:text-xl text-[var(--theme-muted,#6A665E)] leading-relaxed max-w-2xl">
            {heroSubtitle}
          </p>

          <div className="pt-2">
            <ThemedSearchBar
              variant={sbVariant}
              searchTerm={searchTerm}
              setSearchTerm={setSearchTerm}
              onSubmit={handleSearchSubmit}
              isDark={isDark}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Link
              to={activeSlide?.ctaLink || '/tours'}
              className="inline-flex min-h-[46px] items-center gap-2 px-7 py-2.5 rounded-full text-sm font-bold text-white shadow-[0_12px_28px_rgba(24,24,22,0.14)] hover:-translate-y-0.5 transition-all"
              style={{ backgroundColor: 'var(--theme-ink, #181816)' }}
            >
              <span>{activeSlide?.ctaText || 'Explore Bali'}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/planner"
              className="inline-flex min-h-[46px] items-center gap-2 px-6 py-2.5 rounded-full text-sm font-bold text-[var(--theme-ink,#181816)] hover:opacity-75 transition-opacity"
            >
              <Sparkles className="h-4 w-4" style={{ color: 'var(--theme-primary, #F05D23)' }} />
              <span>Write your dream trip →</span>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  // -------------------------------------------------------------------------
  // 9. INTERACTIVE DESTINATION STORY CARDS ('story-cards')
  // -------------------------------------------------------------------------
  const sbVariant = resolveSearchVariant('destination-chips');
  const storyTours = tours.slice(0, 5);

  return (
    <section className="container mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-6 space-y-6">
      <div className="max-w-3xl space-y-3">
        <span
          className="inline-block rounded-[6px] px-3 py-1 text-[11px] font-bold text-white"
          style={{ backgroundColor: 'var(--theme-primary, #B86B1E)' }}
        >
          {heroBadge}
        </span>
        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[var(--theme-ink,#15231C)]">
          {heroTitle}
        </h1>
        <p className="text-sm sm:text-base text-[var(--theme-muted,#5A6760)] max-w-2xl">
          {heroSubtitle}
        </p>

        <div className="pt-2">
          <ThemedSearchBar
            variant={sbVariant}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onSubmit={handleSearchSubmit}
            isDark={isDark}
          />
        </div>
      </div>

      {/* Horizontal Swipeable Story Cards (Mobile + Desktop) */}
      {storyTours.length > 0 && (
        <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex items-stretch gap-3.5 sm:gap-5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-2">
          {storyTours.map((t) => {
            const stat = resolveTourReviewStat(reviewStats, t);
            return (
              <Link
                key={t.id}
                to={`/tour/${t.slug || t.id}`}
                data-dark-surface="true"
                className="w-[64vw] max-w-[240px] sm:w-[240px] shrink-0 snap-start relative overflow-hidden aspect-[3/4] flex flex-col justify-between p-4 group bg-[#163326]"
                style={{ borderRadius: 'var(--theme-card-radius, 10px)' }}
              >
                <SmartImage
                  src={t.featuredImage || t.gallery?.[0]}
                  alt={t.title}
                  aspectRatio="auto"
                  containerClassName="absolute inset-0 h-full w-full"
                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/20" />

                <div className="relative z-10 flex items-center justify-between">
                  <span className="rounded-[6px] bg-black/45 backdrop-blur-md px-2.5 py-1 text-[10px] font-bold text-white">
                    {t.location || 'Bali'}
                  </span>
                  <span className="rounded-[6px] bg-white/95 px-2 py-0.5 text-[10px] font-bold text-[#15231C] inline-flex items-center gap-0.5 tabular-nums">
                    <Star className="h-2.5 w-2.5 fill-[var(--theme-primary,#B86B1E)] text-[var(--theme-primary,#B86B1E)]" />
                    {stat.hasReviews ? `${stat.rating.toFixed(1)} (${stat.count})` : 'New'}
                  </span>
                </div>

                <div className="relative z-10 text-white space-y-1">
                  <h3 className="text-sm sm:text-base font-bold leading-snug text-white">
                    {t.title}
                  </h3>
                  <p className="text-xs font-extrabold text-white/95 tabular-nums">
                    From <FormattedPrice amount={getTourStartingPriceInfo(t).price} />
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
