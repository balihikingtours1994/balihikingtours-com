import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Heart,
  LayoutGrid,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Calendar,
  User,
} from 'lucide-react';
import { getCategoryIcon } from '../../lib/categoryIcons';
import TourCard from '../TourCard';
import SmartImage from '../SmartImage';
import FormattedPrice from '../FormattedPrice';
import { Tour, Category, CompanyProfile, HeroSlide, UserProfile } from '../../types';
import { DesignPreset, HeroStyleId, SearchBarStyleId } from '../../lib/designPresets';
import { CustomHeroSection, ThemedSearchBar } from './HeroSearchVariants';
import {
  InlineHeroEditorTrigger,
  InlineSectionHeadingEditor,
} from './InlineHeroEditorModal';
import {
  useSettings,
  defaultHomePageHeadings,
  interpolateSiteName,
} from '../../lib/SettingsContext';
import { cn } from '../../lib/utils';
import { getTourStartingPriceInfo } from '../../lib/pricingUtils';
import { useAuth } from '../../lib/AuthContext';
import { useAllReviewStats, resolveTourReviewStat } from '../../lib/reviewStats';
import { db, doc, updateDoc, arrayUnion, arrayRemove } from '../../lib/convexDb';

const CategoryIcon = ({ iconName, className }: { iconName?: string; className: string }) => {
  if (!iconName) return <Compass className={className} />;
  if (iconName.startsWith('http') || iconName.startsWith('supabase://') || iconName.startsWith('firestore://')) {
    return (
      <SmartImage
        src={iconName}
        alt=""
        aspectRatio="square"
        containerClassName={cn('bg-transparent', className)}
        className="object-contain"
      />
    );
  }
  const IconComponent = getCategoryIcon(iconName);
  return <IconComponent className={className} />;
};

export interface ThemedHomeLayoutProps {
  preset: DesignPreset;
  siteName: string;
  cp: CompanyProfile;
  tours: Tour[];
  filteredTours: Tour[];
  categories: Category[];
  heroSlides: HeroSlide[];
  currentSlide: number;
  setCurrentSlide: React.Dispatch<React.SetStateAction<number>>;
  selectedCategory: string;
  setSelectedCategory: (catId: string) => void;
  loadingTours: boolean;
  profile: UserProfile | null;
  lowerSections: React.ReactNode;
  heroStyle?: HeroStyleId;
  searchBarStyle?: SearchBarStyleId;
  filterMode?: 'category' | 'locationZone';
}

const KLOOK_TILE_TINTS = [
  'bg-orange-50 text-orange-600 border-orange-100',
  'bg-emerald-50 text-emerald-600 border-emerald-100',
  'bg-sky-50 text-sky-600 border-sky-100',
  'bg-amber-50 text-amber-600 border-amber-100',
  'bg-rose-50 text-rose-600 border-rose-100',
  'bg-violet-50 text-violet-600 border-violet-100',
];

export default function ThemedHomeLayouts({
  preset,
  siteName,
  cp,
  tours,
  filteredTours,
  categories,
  heroSlides,
  currentSlide,
  setCurrentSlide,
  selectedCategory,
  setSelectedCategory,
  loadingTours,
  profile,
  lowerSections,
  heroStyle = 'preset',
  searchBarStyle = 'preset',
  filterMode = 'category',
}: ThemedHomeLayoutProps) {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const layout = preset.layoutTemplate;
  const isDark = Boolean(preset.isDark);
  const hasCustomHero = Boolean(heroStyle && heroStyle !== 'preset');
  const hasCustomSearch = Boolean(searchBarStyle && searchBarStyle !== 'preset');
  const isLocationFilter = filterMode === 'locationZone';

  const { settings, labels } = useSettings();
  const { user, wishlist } = useAuth();
  const reviewStats = useAllReviewStats();
  const headings = settings?.homePageHeadings || defaultHomePageHeadings;
  const featuredCopy = headings.featuredTours || defaultHomePageHeadings.featuredTours;
  const valuesCopy = headings.values || defaultHomePageHeadings.values;

  const popularDestinations = useMemo(() => {
    const map = new Map<string, { name: string; count: number; image: string }>();
    for (const tour of tours) {
      const rawLoc = (tour.location || '').trim();
      if (!rawLoc) continue;
      // Extract primary destination (e.g. "Ubud, Bali" -> "Ubud")
      const primaryName = rawLoc.split(/[,/·|–-]/)[0].trim();
      if (!primaryName || primaryName.length < 2) continue;
      const key = primaryName.toLowerCase();
      const image = tour.featuredImage || tour.gallery?.[0] || '';
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.image && image) existing.image = image;
      } else {
        map.set(key, { name: primaryName, count: 1, image });
      }
    }
    return Array.from(map.values())
      .filter((d) => Boolean(d.image))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [tours]);

  const toggleVoyagerWishlist = async (e: React.MouseEvent, tourId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    const isSaved = wishlist.includes(tourId);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        wishlist: isSaved ? arrayRemove(tourId) : arrayUnion(tourId),
      });
    } catch (err) {
      console.error('Error updating wishlist:', err);
    }
  };
  const spotlightCopy =
    headings.spotlight ||
    defaultHomePageHeadings.spotlight || {
      eyebrow: 'Spotlight',
      heading: 'Designed for effortless days.',
      subheading: '',
    };

  const activeSlide = heroSlides[currentSlide];
  const fallbackHeroImage = activeSlide?.image || tours[0]?.featuredImage || tours[0]?.gallery?.[0];
  const heroTitleText = activeSlide?.title?.trim() || cp.heroHeadline;
  const heroSubtitleText =
    activeSlide?.description?.trim() || activeSlide?.subtitle?.trim() || cp.heroSubheadline;
  const isAdmin = profile?.role === 'admin' || profile?.role === 'superadmin';

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) {
      navigate('/tours');
      return;
    }
    navigate(`/tours?search=${encodeURIComponent(q)}`);
  };

  const renderCustomHeroOverride = (
    defaultSearch: Exclude<SearchBarStyleId, 'preset'>
  ) => {
    if (!hasCustomHero) return null;
    return (
      <CustomHeroSection
        heroStyle={heroStyle as Exclude<HeroStyleId, 'preset'>}
        searchBarStyle={searchBarStyle}
        defaultSearchVariant={defaultSearch}
        siteName={siteName}
        cp={cp}
        tours={tours}
        heroSlides={heroSlides}
        currentSlide={currentSlide}
        setCurrentSlide={setCurrentSlide}
        isDark={isDark}
        profile={profile}
      />
    );
  };

  const renderEmptyState = () => (
    <div
      className="border border-dashed border-[var(--theme-border)] bg-[var(--theme-card)] px-6 py-16 text-center max-w-2xl mx-auto"
      style={{ borderRadius: 'var(--theme-card-radius, 16px)' }}
    >
      <MapPin className="h-9 w-9 text-[var(--theme-primary)] mx-auto" />
      <h3 className="mt-4 text-xl font-bold text-[var(--theme-ink)]">
        {selectedCategory === 'all'
          ? 'Curated Experiences Coming Soon'
          : 'No Experiences in This Category Yet'}
      </h3>
      <p className="mt-2 text-sm text-[var(--theme-muted)] max-w-md mx-auto">
        {selectedCategory === 'all'
          ? `Tours published in the ${siteName} Admin Dashboard will appear here automatically.`
          : 'Try selecting another category or explore all available Bali journeys.'}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {selectedCategory !== 'all' && (
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className="inline-flex min-h-[44px] items-center px-6 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--theme-primary)',
              borderRadius: 'var(--theme-btn-radius, 9999px)',
            }}
          >
            {isLocationFilter ? 'Show All Destinations' : 'Show All Categories'}
          </button>
        )}
        {(profile?.role === 'admin' || profile?.role === 'superadmin') && (
          <Link
            to="/admin"
            className="inline-flex min-h-[44px] items-center px-6 py-2.5 text-sm font-semibold border border-[var(--theme-border)] text-[var(--theme-ink)] hover:bg-[var(--theme-surface)]"
            style={{ borderRadius: 'var(--theme-btn-radius, 9999px)' }}
          >
            Add Tours in Admin
          </Link>
        )}
      </div>
    </div>
  );

  // ===========================================================================
  // 1. AIRBNB EXPERIENCES LAYOUT TEMPLATE
  // ===========================================================================
  if (layout === 'airbnb') {
    return (
      <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-20 md:pb-0">
        {hasCustomHero ? (
          renderCustomHeroOverride('airbnb-multi')
        ) : (
          /* Top Floating Pill Search Bar (Mobile + Desktop) */
          <section className="border-b border-[var(--theme-border)] bg-[var(--theme-bg)] pt-4 pb-5 px-4 sm:px-6 lg:px-8">
            <div className="container mx-auto max-w-4xl flex justify-center">
              <ThemedSearchBar
                variant={
                  hasCustomSearch
                    ? (searchBarStyle as Exclude<SearchBarStyleId, 'preset'>)
                    : 'airbnb-multi'
                }
                searchTerm={searchTerm}
                setSearchTerm={setSearchTerm}
                onSubmit={handleSearchSubmit}
                isDark={isDark}
              />
            </div>
          </section>
        )}

        {/* Airbnb Horizontal Icon-Tab Category Scroller */}
        <section className="border-b border-[var(--theme-border)] bg-[var(--theme-bg)] px-4 sm:px-6 lg:px-8 pt-4">
          <div className="container mx-auto">
            <div className="flex items-center gap-7 sm:gap-10 overflow-x-auto scrollbar-hide pt-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={cn(
                  'group flex flex-col items-center gap-2 pb-3 border-b-2 shrink-0 transition-colors cursor-pointer',
                  selectedCategory === 'all'
                    ? 'border-[var(--theme-ink)] text-[var(--theme-ink)]'
                    : 'border-transparent text-[var(--theme-muted)] hover:text-[var(--theme-ink)] hover:border-[var(--theme-border)]'
                )}
              >
                {isLocationFilter ? <MapPin className="h-5 w-5" /> : <LayoutGrid className="h-5 w-5" />}
                <span className="text-xs font-semibold whitespace-nowrap">
                  {isLocationFilter ? 'All Destinations' : 'All Categories'}
                </span>
              </button>

              {categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      'group flex flex-col items-center gap-2 pb-3 border-b-2 shrink-0 transition-colors cursor-pointer',
                      active
                        ? 'border-[var(--theme-ink)] text-[var(--theme-ink)]'
                        : 'border-transparent text-[var(--theme-muted)] hover:text-[var(--theme-ink)] hover:border-[var(--theme-border)]'
                    )}
                  >
                    <CategoryIcon iconName={cat.icon} className="h-5 w-5" />
                    <span className="text-xs font-semibold whitespace-nowrap">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Photo-First Unboxed Discovery Grid */}
        <section className="container mx-auto px-4 sm:px-6 lg:px-8 pt-7 pb-14">
          {/* Sleek Optional Featured Spotlight Strip (Only when using preset default hero) */}
          {!hasCustomHero && fallbackHeroImage && (
            <div
              data-dark-surface="true"
              className="relative overflow-hidden mb-9 min-h-[210px] sm:min-h-[260px] flex items-end p-6 sm:p-9 bg-[#1A1A1A]"
              style={{ borderRadius: 'var(--theme-card-radius, 20px)' }}
            >
              <SmartImage
                src={fallbackHeroImage}
                alt={activeSlide?.title || cp.heroHeadline}
                aspectRatio="auto"
                containerClassName="absolute inset-0 h-full w-full"
                className="h-full w-full object-cover"
                priority
              />
              <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-black/15" />
              <div className="relative z-10 max-w-xl space-y-2.5 text-white">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-block rounded-full bg-white/20 backdrop-blur-md px-3 py-1 text-[11px] font-semibold text-white">
                    {activeSlide?.badge?.trim() || cp.tagline || `Hosted in Bali · ${siteName}`}
                  </span>
                  {isAdmin && (
                    <InlineHeroEditorTrigger
                      currentSlideIndex={currentSlide}
                      activeSlide={activeSlide}
                      cp={cp}
                      variant="dark-overlay"
                    />
                  )}
                </div>
                <h1 className="text-2xl sm:text-4xl font-bold leading-tight tracking-tight text-white drop-shadow-sm">
                  {heroTitleText}
                </h1>
                <p className="text-xs sm:text-sm text-white/85 line-clamp-2">
                  {heroSubtitleText}
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-3">
                  <Link
                    to={activeSlide?.ctaLink || '/tours'}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition-opacity hover:opacity-95"
                    style={{
                      backgroundColor: 'var(--theme-primary)',
                      borderRadius: 'var(--theme-btn-radius, 12px)',
                    }}
                  >
                    <span>{activeSlide?.ctaText || 'Explore experiences'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    to="/planner"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-white/15 backdrop-blur-md hover:bg-white/25 transition-colors"
                    style={{ borderRadius: 'var(--theme-btn-radius, 12px)' }}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Plan my trip
                  </Link>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-end justify-between gap-4 mb-6">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-1">
                {featuredCopy.eyebrow && (
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    {interpolateSiteName(featuredCopy.eyebrow, siteName)}
                  </p>
                )}
                <InlineSectionHeadingEditor
                  sectionKey="featuredTours"
                  sectionLabel="Featured Tours Section"
                  currentEyebrow={featuredCopy.eyebrow || ''}
                  currentHeading={
                    featuredCopy.heading || `Popular experiences in ${siteName}`
                  }
                  currentSubheading={
                    featuredCopy.subheading ??
                    'Handpicked private tours hosted by trusted local experts'
                  }
                  currentCtaLabel={featuredCopy.ctaLabel || 'Show all'}
                  showCtaField
                />
              </div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--theme-ink)]">
                {interpolateSiteName(
                  featuredCopy.heading || 'Popular experiences',
                  siteName
                )}
              </h2>
              {(featuredCopy.subheading ??
                'Handpicked private tours hosted by trusted local experts') && (
                <p className="text-sm text-[var(--theme-muted)] mt-0.5">
                  {interpolateSiteName(
                    featuredCopy.subheading ??
                      'Handpicked private tours hosted by trusted local experts',
                    siteName
                  )}
                </p>
              )}
            </div>
            <Link
              to="/tours"
              className="text-sm font-semibold text-[var(--theme-ink)] underline underline-offset-4 hover:text-[var(--theme-primary)] shrink-0"
            >
              {interpolateSiteName(featuredCopy.ctaLabel || 'Show all', siteName)}
            </Link>
          </div>

          {loadingTours ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-2.5 animate-pulse">
                  <div className="aspect-square rounded-2xl bg-[var(--theme-surface)]" />
                  <div className="h-4 w-3/4 rounded bg-[var(--theme-surface)]" />
                  <div className="h-3 w-1/2 rounded bg-[var(--theme-surface)]" />
                </div>
              ))}
            </div>
          ) : filteredTours.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-9">
              {filteredTours.slice(0, 8).map((tour, index) => (
                <TourCard key={tour.id} tour={tour} index={index} />
              ))}
            </div>
          )}
        </section>

        {/* Clean Airbnb Host Assurance Strip */}
        {cp.values && cp.values.length > 0 && (
          <section className="border-t border-[var(--theme-border)] bg-[var(--theme-surface)] py-14">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-wrap items-center gap-3 mb-8">
                <h2 className="text-2xl font-bold tracking-tight text-[var(--theme-ink)]">
                  {interpolateSiteName(
                    valuesCopy.heading?.trim() || `Why travelers book with ${siteName}`,
                    siteName
                  )}
                </h2>
                <InlineSectionHeadingEditor
                  sectionKey="values"
                  sectionLabel="Why Travel With Us Section"
                  currentEyebrow={valuesCopy.eyebrow || `Why Travel With ${siteName}`}
                  currentHeading={
                    valuesCopy.heading?.trim() || `Why travelers book with ${siteName}`
                  }
                  currentSubheading={valuesCopy.subheading || ''}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
                {cp.values.map((val, idx) => (
                  <div key={idx} className="space-y-2">
                    <ShieldCheck className="h-6 w-6 text-[var(--theme-primary)]" />
                    <h3 className="text-base font-bold text-[var(--theme-ink)]">{val.title}</h3>
                    <p className="text-sm text-[var(--theme-muted)] leading-relaxed">{val.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {lowerSections}
      </div>
    );
  }

  // ===========================================================================
  // 2. GETYOURGUIDE EXPLORER LAYOUT TEMPLATE
  // ===========================================================================
  if (layout === 'getyourguide') {
    return (
      <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-20 md:pb-0">
        {hasCustomHero ? (
          renderCustomHeroOverride('classic-pill')
        ) : (
          /* Bold Excursion Search Hero */
          <section data-dark-surface="true" className="relative bg-[#1A2B49] text-white overflow-hidden">
            {fallbackHeroImage && (
              <>
                <SmartImage
                  src={fallbackHeroImage}
                  alt={activeSlide?.title || cp.heroHeadline}
                  aspectRatio="auto"
                  containerClassName="absolute inset-0 h-full w-full"
                  className="h-full w-full object-cover"
                  priority
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#0B1526]/92 via-[#10203A]/78 to-[#10203A]/45" />
              </>
            )}

            <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24 relative z-10">
              <div className="max-w-2xl space-y-5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-white/15 backdrop-blur-sm px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                    <Star className="h-3.5 w-3.5 fill-[var(--theme-primary,#B86B1E)] text-[var(--theme-primary,#B86B1E)]" />
                    {activeSlide?.badge?.trim() || cp.tagline || 'Unforgettable Bali Excursions'}
                  </span>
                  {isAdmin && (
                    <InlineHeroEditorTrigger
                      currentSlideIndex={currentSlide}
                      activeSlide={activeSlide}
                      cp={cp}
                      variant="dark-overlay"
                    />
                  )}
                </div>

                <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-extrabold leading-[1.08] tracking-tight text-white drop-shadow-sm">
                  {heroTitleText}
                </h1>

                <p className="text-sm sm:text-base text-white/90 leading-relaxed max-w-xl">
                  {heroSubtitleText}
                </p>

                {/* Integrated Bold Marketplace Search Box */}
                <div className="pt-2">
                  <ThemedSearchBar
                    variant={
                      hasCustomSearch
                        ? (searchBarStyle as Exclude<SearchBarStyleId, 'preset'>)
                        : 'classic-pill'
                    }
                    searchTerm={searchTerm}
                    setSearchTerm={setSearchTerm}
                    onSubmit={handleSearchSubmit}
                    isDark={isDark}
                    onDarkBanner
                  />
                </div>
              </div>
            </div>

            {/* Maritime Trust Assurance Bar */}
            <div className="relative z-10 border-t border-white/15 bg-[#0F1B30]/75 backdrop-blur-md">
              <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 text-xs sm:text-sm font-medium text-white/95">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>Free cancellation up to 24 hours in advance</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>Verified local Balinese private guides</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Instant booking confirmation &amp; mobile voucher</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Structured Category Explorer + Grid */}
        <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-1">
                {featuredCopy.eyebrow && (
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    {interpolateSiteName(featuredCopy.eyebrow, siteName)}
                  </p>
                )}
                <InlineSectionHeadingEditor
                  sectionKey="featuredTours"
                  sectionLabel="Featured Tours Section"
                  currentEyebrow={featuredCopy.eyebrow || ''}
                  currentHeading={
                    featuredCopy.heading || 'Top cultural & adventure experiences'
                  }
                  currentSubheading={
                    featuredCopy.subheading ??
                    'Book with confidence — clear inclusions, instant vouchers, transparent per-person rates.'
                  }
                  currentCtaLabel={featuredCopy.ctaLabel || 'See all experiences'}
                  showCtaField
                />
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[var(--theme-secondary)] tracking-tight">
                {interpolateSiteName(
                  featuredCopy.heading || 'Top cultural & adventure experiences',
                  siteName
                )}
              </h2>
              {(featuredCopy.subheading ??
                'Book with confidence — clear inclusions, instant vouchers, transparent per-person rates.') && (
                <p className="text-sm text-[var(--theme-muted)] mt-1">
                  {interpolateSiteName(
                    featuredCopy.subheading ??
                      'Book with confidence — clear inclusions, instant vouchers, transparent per-person rates.',
                    siteName
                  )}
                </p>
              )}
            </div>
            <Link
              to="/tours"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline shrink-0"
            >
              {interpolateSiteName(featuredCopy.ctaLabel || 'See all experiences', siteName)}{' '}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* Structured Marketplace Filter Tabs */}
          {categories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-4 mb-6 border-b border-[var(--theme-border)]">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={cn(
                  'inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold shrink-0 border transition-colors',
                  selectedCategory === 'all'
                    ? 'bg-[var(--theme-secondary)] text-white border-[var(--theme-secondary)]'
                    : 'bg-[var(--theme-surface)] text-[var(--theme-secondary)] border-[var(--theme-border)] hover:border-[var(--theme-secondary)]'
                )}
                style={{ borderRadius: 'var(--theme-btn-radius, 10px)' }}
              >
                {isLocationFilter ? <MapPin className="h-4 w-4" /> : <Compass className="h-4 w-4" />}{' '}
                {isLocationFilter ? 'All Destinations' : 'All Activities'}
              </button>
              {categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      'inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold shrink-0 border transition-colors',
                      active
                        ? 'bg-[var(--theme-secondary)] text-white border-[var(--theme-secondary)]'
                        : 'bg-[var(--theme-surface)] text-[var(--theme-secondary)] border-[var(--theme-border)] hover:border-[var(--theme-secondary)]'
                    )}
                    style={{ borderRadius: 'var(--theme-btn-radius, 10px)' }}
                  >
                    <CategoryIcon iconName={cat.icon} className="h-4 w-4" />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {loadingTours ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-80 rounded-xl bg-[var(--theme-surface)] animate-pulse" />
              ))}
            </div>
          ) : filteredTours.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {filteredTours.slice(0, 8).map((tour, index) => (
                <TourCard key={tour.id} tour={tour} index={index} />
              ))}
            </div>
          )}
        </section>

        {/* Maritime Value Pillars */}
        {cp.values && cp.values.length > 0 && (
          <section className="bg-[var(--theme-surface)] border-y border-[var(--theme-border)] py-14">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {cp.values.map((val, idx) => (
                  <div
                    key={idx}
                    className="bg-[var(--theme-card)] border border-[var(--theme-border)] p-5 space-y-2.5"
                    style={{ borderRadius: 'var(--theme-card-radius, 12px)' }}
                  >
                    <div
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-white"
                      style={{ backgroundColor: 'var(--theme-secondary)' }}
                    >
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold text-[var(--theme-secondary)]">{val.title}</h3>
                    <p className="text-xs sm:text-sm text-[var(--theme-muted)] leading-relaxed">{val.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {lowerSections}
      </div>
    );
  }

  // ===========================================================================
  // 3. KLOOK MOBILE-FIRST APP LAYOUT TEMPLATE
  // ===========================================================================
  if (layout === 'klook') {
    return (
      <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-20 md:pb-0">
        {hasCustomHero ? (
          renderCustomHeroOverride('klook-floating')
        ) : (
          /* Compact App-Style Banner + Overlapping Search Card */
          <section className="container mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-5">
            <div
              data-dark-surface="true"
              className="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-[#1F1F1F] min-h-[210px] sm:min-h-[300px] flex items-center"
            >
              {fallbackHeroImage && (
                <>
                  <SmartImage
                    src={fallbackHeroImage}
                    alt={activeSlide?.title || cp.heroHeadline}
                    aspectRatio="auto"
                    containerClassName="absolute inset-0 h-full w-full"
                    className="h-full w-full object-cover"
                    priority
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-black/20" />
                </>
              )}

              <div className="relative z-10 p-5 sm:p-10 max-w-xl space-y-2.5 text-white">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className="inline-block rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ backgroundColor: 'var(--theme-primary)' }}
                  >
                    {activeSlide?.badge?.trim() || cp.tagline || 'Explore Bali · Instant Deals'}
                  </span>
                  {isAdmin && (
                    <InlineHeroEditorTrigger
                      currentSlideIndex={currentSlide}
                      activeSlide={activeSlide}
                      cp={cp}
                      variant="dark-overlay"
                    />
                  )}
                </div>
                <h1 className="text-2xl sm:text-4xl lg:text-[42px] font-extrabold leading-tight tracking-tight text-white drop-shadow-sm">
                  {heroTitleText}
                </h1>
                <p className="text-xs sm:text-sm text-white/85 line-clamp-2">
                  {heroSubtitleText}
                </p>
              </div>
            </div>

            {/* Overlapping App Search Card */}
            <div className="relative z-20 -mt-6 sm:-mt-7 max-w-2xl mx-auto px-2 sm:px-0 flex justify-center">
              <ThemedSearchBar
                variant={
                  hasCustomSearch
                    ? (searchBarStyle as Exclude<SearchBarStyleId, 'preset'>)
                    : 'klook-floating'
                }
                searchTerm={searchTerm}
                setSearchTerm={setSearchTerm}
                onSubmit={handleSearchSubmit}
                isDark={isDark}
              />
            </div>
          </section>
        )}

        {/* Klook Quick-Launch Colorful Squircle Category Tiles */}
        <section className="container mx-auto px-3 sm:px-6 lg:px-8 pt-6 pb-2">
          <div className="flex items-start gap-3 sm:gap-5 overflow-x-auto scrollbar-hide pb-2">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className="flex flex-col items-center gap-1.5 w-[72px] sm:w-20 shrink-0 group"
            >
              <div
                className={cn(
                  'h-12 w-12 sm:h-14 sm:w-14 rounded-2xl flex items-center justify-center border transition-all',
                  selectedCategory === 'all'
                    ? 'text-white shadow-md scale-105 border-transparent'
                    : 'bg-orange-50 text-orange-600 border-orange-100 group-hover:scale-105'
                )}
                style={selectedCategory === 'all' ? { backgroundColor: 'var(--theme-primary)' } : undefined}
              >
                {isLocationFilter ? (
                  <MapPin className="h-5 w-5 sm:h-6 sm:w-6" />
                ) : (
                  <Compass className="h-5 w-5 sm:h-6 sm:w-6" />
                )}
              </div>
              <span
                className={cn(
                  'text-[11px] sm:text-xs font-semibold text-center leading-tight line-clamp-2',
                  selectedCategory === 'all' ? 'text-[var(--theme-primary-text,var(--theme-primary))] font-bold' : 'text-[var(--theme-ink)]'
                )}
              >
                {isLocationFilter ? 'All Zones' : 'All Deals'}
              </span>
            </button>

            {categories.map((cat, idx) => {
              const active = selectedCategory === cat.id;
              const tint = KLOOK_TILE_TINTS[idx % KLOOK_TILE_TINTS.length];
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className="flex flex-col items-center gap-1.5 w-[72px] sm:w-20 shrink-0 group"
                >
                  <div
                    className={cn(
                      'h-12 w-12 sm:h-14 sm:w-14 rounded-2xl flex items-center justify-center border transition-all',
                      active ? 'text-white shadow-md scale-105 border-transparent' : `${tint} group-hover:scale-105`
                    )}
                    style={active ? { backgroundColor: 'var(--theme-primary)' } : undefined}
                  >
                    <CategoryIcon iconName={cat.icon} className="h-5 w-5 sm:h-6 sm:w-6" />
                  </div>
                  <span
                    className={cn(
                      'text-[11px] sm:text-xs font-semibold text-center leading-tight line-clamp-2',
                      active ? 'text-[var(--theme-primary-text,var(--theme-primary))] font-bold' : 'text-[var(--theme-ink)]'
                    )}
                  >
                    {cat.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Dense 2-Column Mobile / 4-Column Desktop App Discovery Grid */}
        <section className="container mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10">
          <div className="flex items-center justify-between gap-3 mb-4 sm:mb-6">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-1">
                {featuredCopy.eyebrow && (
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    {interpolateSiteName(featuredCopy.eyebrow, siteName)}
                  </p>
                )}
                <InlineSectionHeadingEditor
                  sectionKey="featuredTours"
                  sectionLabel="Featured Tours Section"
                  currentEyebrow={featuredCopy.eyebrow || ''}
                  currentHeading={featuredCopy.heading || 'Top picks'}
                  currentSubheading={
                    featuredCopy.subheading ??
                    'Most booked private day trips & island packages'
                  }
                  currentCtaLabel={featuredCopy.ctaLabel || 'See all'}
                  showCtaField
                />
              </div>
              <h2 className="text-lg sm:text-2xl font-extrabold text-[var(--theme-ink)]">
                {interpolateSiteName(featuredCopy.heading || 'Top picks', siteName)}
              </h2>
              {(featuredCopy.subheading ??
                'Most booked private day trips & island packages') && (
                <p className="text-xs sm:text-sm text-[var(--theme-muted)]">
                  {interpolateSiteName(
                    featuredCopy.subheading ??
                      'Most booked private day trips & island packages',
                    siteName
                  )}
                </p>
              )}
            </div>
            <Link
              to="/tours"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--theme-card)] border border-[var(--theme-border)] px-3.5 py-1.5 text-xs font-bold text-[var(--theme-ink)] hover:border-[var(--theme-primary)] hover:text-[var(--theme-primary)] shrink-0"
            >
              {interpolateSiteName(featuredCopy.ctaLabel || 'See all', siteName)}{' '}
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {loadingTours ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-64 rounded-2xl bg-[var(--theme-card)] animate-pulse" />
              ))}
            </div>
          ) : filteredTours.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
              {filteredTours.slice(0, 8).map((tour, index) => (
                <TourCard key={tour.id} tour={tour} index={index} />
              ))}
            </div>
          )}
        </section>

        {/* Warm Peach App Perks Strip */}
        {cp.values && cp.values.length > 0 && (
          <section className="container mx-auto px-3 sm:px-6 lg:px-8 pb-12">
            <div
              className="bg-[var(--theme-surface)] border border-[var(--theme-border)] p-5 sm:p-7"
              style={{ borderRadius: 'var(--theme-card-radius, 16px)' }}
            >
              <h3 className="text-base sm:text-lg font-extrabold text-[var(--theme-ink)] mb-4">
                The {siteName} Promise
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {cp.values.map((val, idx) => (
                  <div key={idx} className="bg-[var(--theme-card)] rounded-xl p-4 border border-[var(--theme-border)] space-y-1.5">
                    <div className="flex items-center gap-2 text-[var(--theme-primary)]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <h4 className="text-sm font-bold text-[var(--theme-ink)]">{val.title}</h4>
                    </div>
                    <p className="text-xs text-[var(--theme-muted)] leading-relaxed">{val.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {lowerSections}
      </div>
    );
  }

  // ===========================================================================
  // 3B. VOYAGER MOBILE APP LAYOUT TEMPLATE (Greeting, Pill Search, Banner, Category Tiles, Split Cards, Destinations)
  // ===========================================================================
  if (layout === 'voyager') {
    const agentDiscount = profile?.role === 'agent' ? profile.discountRate || 0 : 0;
    const activeCategoryObj = categories.find((c) => c.id === selectedCategory);
    const recommendedTours = filteredTours.slice(0, selectedCategory === 'all' ? 4 : 6);

    return (
      <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-24 md:pb-0">
        <div className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 space-y-6 sm:space-y-8">
          {/* 1. Mobile Logo & AI Trip Planner Top Bar (Desktop already shows Header) */}
          <div className="flex md:hidden items-center justify-between gap-3">
            <Link to="/" className="flex items-center gap-2.5 min-w-0 shrink-0" aria-label={siteName}>
              {settings?.logoURL ? (
                <div className="h-9 max-w-[175px] flex items-center">
                  <SmartImage
                    src={settings.logoURL}
                    alt={siteName}
                    aspectRatio="auto"
                    containerClassName={cn(
                      'h-full w-auto bg-transparent',
                      !isDark && 'mix-blend-multiply'
                    )}
                    className="h-full w-auto object-contain object-left"
                    eager
                    imgWidth={175}
                    imgHeight={48}
                  />
                </div>
              ) : (
                <span className="text-xl font-extrabold tracking-tight text-[var(--theme-ink)] truncate">
                  {siteName}
                </span>
              )}
            </Link>

            <Link
              to="/planner"
              aria-label="AI Trip Planner"
              title="AI Trip Planner"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--theme-surface)] border border-[var(--theme-border)] px-3.5 text-xs font-bold text-[var(--theme-ink)] hover:border-[var(--theme-primary)]/50 hover:bg-[var(--theme-card)] transition-colors shrink-0"
            >
              <Sparkles
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--theme-primary)' }}
              />
              <span>AI Planner</span>
            </Link>
          </div>

          {/* 2. Soft Rounded Search Bar with Integrated Filter Action */}
          <form
            onSubmit={handleSearchSubmit}
            data-search-bar="true"
            className="flex items-center gap-2 rounded-full bg-[var(--theme-surface)] border border-[var(--theme-border)] pl-4 pr-1.5 py-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] focus-within:border-[var(--theme-primary)]/45 focus-within:bg-[var(--theme-card)] transition-all"
          >
            <Search className="h-5 w-5 text-[var(--theme-ink)]/70 shrink-0" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Where in Bali are you exploring?"
              aria-label="Search Bali tours and destinations"
              className="flex-1 min-w-0 bg-transparent py-2 text-sm text-[var(--theme-ink)] placeholder:text-[var(--theme-muted)] focus:outline-none"
            />
            <span className="h-5 w-px bg-[var(--theme-border)] shrink-0" aria-hidden="true" />
            <button
              type="submit"
              aria-label="Filter Bali tours"
              title="Browse & filter all tours"
              className="h-10 w-10 rounded-full flex items-center justify-center text-[var(--theme-ink)] hover:bg-[var(--theme-card)] transition-colors shrink-0"
            >
              <SlidersHorizontal className="h-4 w-4 stroke-[2]" />
            </button>
          </form>

          {/* 3. Rounded Hero Promo Banner Card */}
          {hasCustomHero ? (
            renderCustomHeroOverride('compact-inline')
          ) : (
            <section
              className="relative rounded-[20px] sm:rounded-[24px] overflow-hidden min-h-[190px] sm:min-h-[260px] lg:min-h-[300px] flex items-center border border-[var(--theme-border)] shadow-[0_10px_30px_rgba(15,23,42,0.06)] bg-[var(--theme-surface)]"
              style={{ borderRadius: 'var(--theme-card-radius, 20px)' }}
            >
              {fallbackHeroImage && (
                <>
                  <SmartImage
                    src={fallbackHeroImage}
                    alt={heroTitleText || siteName}
                    aspectRatio="auto"
                    containerClassName="absolute inset-0 h-full w-full"
                    className="h-full w-full object-cover object-center"
                    priority
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background: isDark
                        ? 'linear-gradient(92deg, rgba(15,23,42,0.95) 0%, rgba(15,23,42,0.82) 48%, rgba(15,23,42,0.22) 78%, rgba(15,23,42,0.05) 100%)'
                        : 'linear-gradient(92deg, rgba(246,249,255,0.97) 0%, rgba(241,246,255,0.92) 44%, rgba(241,246,255,0.45) 68%, rgba(255,255,255,0.04) 100%)',
                    }}
                  />
                </>
              )}

              <div className="relative z-10 p-5 sm:p-8 lg:p-10 max-w-[68%] sm:max-w-[56%] space-y-2 sm:space-y-3">
                {isAdmin && (
                  <div className="mb-1">
                    <InlineHeroEditorTrigger
                      currentSlideIndex={currentSlide}
                      activeSlide={activeSlide}
                      cp={cp}
                      variant={isDark ? 'dark-overlay' : 'light-surface'}
                    />
                  </div>
                )}

                <h1
                  className={cn(
                    'text-[21px] sm:text-3xl lg:text-[38px] font-extrabold leading-[1.14] tracking-tight',
                    isDark ? 'text-white' : 'text-[#0F172A]'
                  )}
                >
                  {heroTitleText || 'Discover Amazing Bali Tours'}
                </h1>

                <p
                  className={cn(
                    'text-[12.5px] sm:text-sm leading-snug line-clamp-2 max-w-md',
                    isDark ? 'text-white/85' : 'text-[#475569]'
                  )}
                >
                  {heroSubtitleText || 'Book your next private Bali journey with ease'}
                </p>

                <div className="pt-1.5">
                  <Link
                    to="/tours"
                    className="inline-flex min-h-[40px] sm:min-h-[44px] items-center gap-2 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:opacity-95 transition-opacity"
                    style={{
                      backgroundColor: 'var(--theme-primary)',
                      borderRadius: 'var(--theme-btn-radius, 9999px)',
                    }}
                  >
                    <span>Explore</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </section>
          )}

          {/* 4. Explore by Category or Location Zone — Crisp Square Icon Tiles */}
          {categories.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[17px] sm:text-xl font-bold text-[var(--theme-ink)] tracking-tight">
                  {isLocationFilter ? 'Explore by Location Zone' : 'Explore by Category'}
                </h2>
                <Link
                  to="/tours"
                  className="inline-flex items-center gap-0.5 text-xs sm:text-sm font-semibold text-[var(--theme-ink)]/80 hover:text-[var(--theme-primary)] transition-colors shrink-0"
                >
                  <span>See all</span>
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="flex items-stretch gap-2.5 sm:gap-3.5 overflow-x-auto scrollbar-hide pb-1 -mx-1 px-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1.5 min-w-[68px] w-[72px] sm:w-[96px] sm:min-w-[96px] py-3 px-1.5 rounded-[16px] border transition-all shrink-0',
                    selectedCategory === 'all'
                      ? 'text-white border-transparent shadow-sm'
                      : 'bg-[var(--theme-surface)] border-[var(--theme-border)]/80 text-[var(--theme-ink)] hover:border-[var(--theme-primary)]/40'
                  )}
                  style={
                    selectedCategory === 'all'
                      ? { backgroundColor: 'var(--theme-primary)' }
                      : undefined
                  }
                >
                  {isLocationFilter ? (
                    <MapPin className="h-5 w-5 sm:h-6 sm:w-6 stroke-[1.75]" />
                  ) : (
                    <Compass className="h-5 w-5 sm:h-6 sm:w-6 stroke-[1.75]" />
                  )}
                  <span className="text-[11px] sm:text-xs font-semibold truncate w-full text-center">
                    All
                  </span>
                </button>

                {categories.map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={cn(
                        'flex flex-col items-center justify-center gap-1.5 min-w-[68px] w-[72px] sm:w-[96px] sm:min-w-[96px] py-3 px-1.5 rounded-[16px] border transition-all shrink-0',
                        active
                          ? 'text-white border-transparent shadow-sm'
                          : 'bg-[var(--theme-surface)] border-[var(--theme-border)]/80 text-[var(--theme-ink)] hover:border-[var(--theme-primary)]/40'
                      )}
                      style={
                        active
                          ? { backgroundColor: 'var(--theme-primary)' }
                          : undefined
                      }
                    >
                      <CategoryIcon iconName={cat.icon} className="h-5 w-5 sm:h-6 sm:w-6" />
                      <span className="text-[11px] sm:text-xs font-semibold truncate w-full text-center">
                        {cat.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 5. Recommended for You — Signature Horizontal Split Tour Cards */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h2 className="text-[17px] sm:text-xl font-bold text-[var(--theme-ink)] tracking-tight leading-snug">
                  {activeCategoryObj
                    ? activeCategoryObj.name
                    : interpolateSiteName(
                        featuredCopy.heading || 'Recommended for You',
                        siteName
                      )}
                </h2>
                <InlineSectionHeadingEditor
                  sectionKey="featuredTours"
                  sectionLabel="Recommended Tours Section"
                  currentEyebrow={featuredCopy.eyebrow || ''}
                  currentHeading={featuredCopy.heading || 'Recommended for You'}
                  currentSubheading={featuredCopy.subheading || ''}
                  currentCtaLabel={featuredCopy.ctaLabel || 'See all'}
                  showCtaField
                />
              </div>

              <Link
                to="/tours"
                className="inline-flex items-center gap-0.5 text-xs sm:text-sm font-semibold text-[var(--theme-ink)]/80 hover:text-[var(--theme-primary)] transition-colors shrink-0"
              >
                <span>{interpolateSiteName(featuredCopy.ctaLabel || 'See all', siteName)}</span>
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>

            {loadingTours ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-5">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-[144px] rounded-[18px] bg-[var(--theme-surface)] animate-pulse"
                  />
                ))}
              </div>
            ) : recommendedTours.length === 0 ? (
              renderEmptyState()
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-5">
                {recommendedTours.map((tour, index) => {
                  const priceInfo = getTourStartingPriceInfo(tour);
                  const displayPrice =
                    agentDiscount > 0
                      ? priceInfo.price * (1 - agentDiscount / 100)
                      : priceInfo.price;
                  const stat = resolveTourReviewStat(reviewStats, tour);
                  const isSaved = wishlist.includes(tour.id);
                  const imageLabel = labels.find((l) => l.id === tour.imageLabelId);
                  const belowTitleLabel = labels.find((l) => l.id === tour.belowTitleLabelId);
                  const priceLabel = labels.find((l) => l.id === tour.priceLabelId);

                  return (
                    <Link
                      key={tour.id}
                      to={`/tour/${tour.slug || tour.id}`}
                      className="group flex items-start gap-3 sm:gap-4 rounded-[18px] bg-[var(--theme-card)] border border-[var(--theme-border)] p-2.5 sm:p-3 shadow-[0_6px_22px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_28px_rgba(15,23,42,0.1)] transition-all h-full"
                      style={{ borderRadius: 'var(--theme-card-radius, 18px)' }}
                    >
                      {/* Left Rounded Photo with Consistent Fixed Height */}
                      <div className="relative w-[132px] h-[132px] sm:w-[168px] sm:h-[148px] rounded-[14px] overflow-hidden bg-[var(--theme-surface)] shrink-0">
                        <SmartImage
                          src={tour.featuredImage || tour.gallery?.[0]}
                          alt={tour.title}
                          aspectRatio="auto"
                          containerClassName="absolute inset-0 h-full w-full"
                          className="h-full w-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                          priority={index < 2}
                        />
                        {imageLabel && (
                          <div className="absolute top-2 left-2 right-11 z-10 pointer-events-none flex">
                            <span
                              className="inline-block max-w-full truncate rounded-[6px] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                              style={{ backgroundColor: imageLabel.color || 'var(--theme-primary)' }}
                            >
                              {imageLabel.name}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={(e) => toggleVoyagerWishlist(e, tour.id)}
                          aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
                          className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/50 transition-colors z-10"
                        >
                          <Heart
                            className={cn(
                              'h-4 w-4 transition-colors',
                              isSaved ? 'fill-rose-500 text-rose-500' : 'text-white'
                            )}
                          />
                        </button>
                      </div>

                      {/* Right Structured Info Stack (Full Untruncated Title) */}
                      <div className="flex-1 min-w-0 min-h-[132px] sm:min-h-[148px] py-0.5 pr-0.5 flex flex-col justify-between gap-2.5">
                        <div>
                          <h3 className="text-[14px] sm:text-[15.5px] font-bold text-[var(--theme-ink)] leading-snug break-words group-hover:text-[var(--theme-primary)] transition-colors">
                            {tour.title}
                          </h3>

                          {belowTitleLabel && (
                            <div className="mt-1 flex">
                              <span
                                className="inline-block max-w-full truncate rounded-[5px] px-2 py-0.5 text-[10px] font-bold text-white"
                                style={{ backgroundColor: belowTitleLabel.color || 'var(--theme-primary)' }}
                              >
                                {belowTitleLabel.name}
                              </span>
                            </div>
                          )}

                          <div className="mt-1.5 flex items-start gap-1 text-xs text-[var(--theme-muted)]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span className="leading-tight break-words">{tour.location || 'Bali, Indonesia'}</span>
                          </div>

                          <div className="mt-1.5 flex items-center gap-1 text-xs">
                            <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B] shrink-0" />
                            {stat.hasReviews ? (
                              <span className="tabular-nums">
                                <span className="font-bold text-[var(--theme-ink)]">
                                  {stat.rating.toFixed(1)}
                                </span>{' '}
                                <span className="text-[var(--theme-muted)]">
                                  ({stat.count} {stat.count === 1 ? 'review' : 'reviews'})
                                </span>
                              </span>
                            ) : (
                              <span className="font-bold text-[var(--theme-ink)]">
                                New
                              </span>
                            )}
                          </div>

                          {tour.duration && (
                            <div className="mt-1 flex items-center gap-1 text-xs text-[var(--theme-muted)]">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              <span className="leading-tight break-words">{tour.duration}</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-end justify-between gap-2">
                          <div className="min-w-0">
                            {priceLabel && (
                              <div className="mb-0.5 flex">
                                <span
                                  className="inline-block max-w-full truncate rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold text-white"
                                  style={{ backgroundColor: priceLabel.color || 'var(--theme-primary)' }}
                                >
                                  {priceLabel.name}
                                </span>
                              </div>
                            )}
                            <span className="text-[16px] sm:text-[18px] font-extrabold text-[var(--theme-ink)] tabular-nums">
                              <FormattedPrice amount={displayPrice} />
                            </span>
                            <span className="text-[11px] font-medium text-[var(--theme-muted)] ml-1">
                              / person
                            </span>
                          </div>

                          <span
                            aria-hidden="true"
                            className="h-9 w-9 sm:h-10 sm:w-10 rounded-full flex items-center justify-center text-white shrink-0 transition-transform group-hover:translate-x-0.5"
                            style={{ backgroundColor: 'var(--theme-primary)' }}
                          >
                            <ArrowRight className="h-4 w-4" />
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* 6. Popular Destinations — 3-Up Mobile / 6-Up Desktop Destination Photo Grid */}
          {popularDestinations.length > 0 && (
            <section className="space-y-3.5 pb-4 sm:pb-8">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[17px] sm:text-xl font-bold text-[var(--theme-ink)] tracking-tight">
                  Popular Destinations
                </h2>
                <Link
                  to="/tours"
                  className="inline-flex items-center gap-0.5 text-xs sm:text-sm font-semibold text-[var(--theme-ink)]/80 hover:text-[var(--theme-primary)] transition-colors shrink-0"
                >
                  <span>See all</span>
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4">
                {popularDestinations.map((dest) => (
                  <Link
                    key={dest.name}
                    to={`/tours?search=${encodeURIComponent(dest.name)}`}
                    className="group relative aspect-[4/4.3] rounded-[16px] overflow-hidden bg-[var(--theme-surface)] shadow-[0_4px_16px_rgba(15,23,42,0.06)] block"
                  >
                    <SmartImage
                      src={dest.image}
                      alt={dest.name}
                      aspectRatio="auto"
                      containerClassName="absolute inset-0 h-full w-full"
                      className="h-full w-full object-cover group-hover:scale-[1.06] transition-transform duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-2 sm:p-3 text-white">
                      <div className="flex items-center gap-1 text-[11.5px] sm:text-sm font-bold leading-tight">
                        <MapPin className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                        <span className="truncate">{dest.name}</span>
                      </div>
                      <p className="text-[10px] sm:text-xs text-white/85 mt-0.5 tabular-nums">
                        {dest.count} {dest.count === 1 ? 'tour' : 'tours'}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {lowerSections}
      </div>
    );
  }

  // ===========================================================================
  // 4. APPLE KEYNOTE & BENTO SHOWCASE TEMPLATE (Cupertino / Glass / Titanium / Minimal)
  // ===========================================================================
  if (layout === 'apple') {
    const spotlightPrimary = filteredTours[0] || tours[0];
    const spotlightSecondary = filteredTours.slice(1, 3);

    return (
      <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-24 md:pb-0">
        {hasCustomHero ? (
          renderCustomHeroOverride('apple-glass')
        ) : (
          /* Centered Apple Product-Keynote Hero */
          <section className="pt-10 pb-8 sm:pt-16 sm:pb-12 px-4 sm:px-6 lg:px-8">
            <div className="container mx-auto max-w-4xl text-center space-y-5">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--theme-primary-text,var(--theme-primary))]">
                  {activeSlide?.badge?.trim() || cp.tagline || siteName}
                </p>
                {isAdmin && (
                  <InlineHeroEditorTrigger
                    currentSlideIndex={currentSlide}
                    activeSlide={activeSlide}
                    cp={cp}
                    variant={isDark ? 'dark-overlay' : 'light-surface'}
                  />
                )}
              </div>
              <h1 className="text-4xl sm:text-6xl lg:text-[68px] font-bold tracking-[-0.035em] leading-[1.03] text-[var(--theme-ink)]">
                {heroTitleText}
              </h1>
              <p className="text-base sm:text-xl text-[var(--theme-muted)] max-w-2xl mx-auto leading-relaxed">
                {heroSubtitleText}
              </p>

              {/* Twin Apple Pill CTAs */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link
                  to={activeSlide?.ctaLink || '/tours'}
                  className="inline-flex min-h-[46px] items-center gap-2 px-7 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-[1.02]"
                  style={{
                    backgroundColor: 'var(--theme-primary)',
                    borderRadius: 'var(--theme-btn-radius, 9999px)',
                  }}
                >
                  <span>{activeSlide?.ctaText || 'Explore Experiences'}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/planner"
                  className="inline-flex min-h-[46px] items-center gap-2 px-6 py-2.5 text-sm font-semibold border border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-ink)] hover:border-[var(--theme-primary)] transition-colors"
                  style={{ borderRadius: 'var(--theme-btn-radius, 9999px)' }}
                >
                  <Sparkles className="h-4 w-4 text-[var(--theme-primary)]" />
                  <span>Plan Itinerary</span>
                </Link>
              </div>

              {/* Frosted Centered Search Pill */}
              <div className="pt-3 flex justify-center">
                <ThemedSearchBar
                  variant={
                    hasCustomSearch
                      ? (searchBarStyle as Exclude<SearchBarStyleId, 'preset'>)
                      : 'apple-glass'
                  }
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  onSubmit={handleSearchSubmit}
                  isDark={isDark}
                />
              </div>
            </div>

            {/* Framed Cinematic Widescreen Hero Showcase */}
            {fallbackHeroImage && (
              <div className="container mx-auto max-w-6xl mt-10 sm:mt-12">
                <div
                  className="relative overflow-hidden aspect-[16/10] sm:aspect-[21/9] border border-[var(--theme-border)] shadow-[0_24px_60px_rgba(0,0,0,0.12)]"
                  style={{ borderRadius: 'calc(var(--theme-card-radius, 20px) + 6px)' }}
                >
                  <SmartImage
                    src={fallbackHeroImage}
                    alt={activeSlide?.title || siteName}
                    aspectRatio="auto"
                    containerClassName="h-full w-full"
                    className="h-full w-full object-cover"
                    priority
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />

                  {/* Subtle Glass Slide Switcher */}
                  {heroSlides.length > 1 && (
                    <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Previous slide"
                        onClick={() => setCurrentSlide((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)}
                        className="h-9 w-9 rounded-full bg-black/40 backdrop-blur-xl border border-white/25 text-white flex items-center justify-center hover:bg-black/60"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Next slide"
                        onClick={() => setCurrentSlide((prev) => (prev + 1) % heroSlides.length)}
                        className="h-9 w-9 rounded-full bg-black/40 backdrop-blur-xl border border-white/25 text-white flex items-center justify-center hover:bg-black/60"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Apple Bento Spotlight Section */}
        {!loadingTours && spotlightPrimary && (
          <section className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
            <div className="flex items-end justify-between gap-4 mb-6">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    {interpolateSiteName(spotlightCopy.eyebrow || 'Spotlight', siteName)}
                  </p>
                  <InlineSectionHeadingEditor
                    sectionKey="spotlight"
                    sectionLabel="Spotlight Section"
                    currentEyebrow={spotlightCopy.eyebrow || 'Spotlight'}
                    currentHeading={
                      spotlightCopy.heading || 'Designed for effortless days.'
                    }
                    currentSubheading={spotlightCopy.subheading || ''}
                  />
                </div>
                <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-[var(--theme-ink)] mt-1">
                  {interpolateSiteName(
                    spotlightCopy.heading || 'Designed for effortless days.',
                    siteName
                  )}
                </h2>
                {spotlightCopy.subheading?.trim() && (
                  <p className="text-sm sm:text-base text-[var(--theme-muted)] mt-1.5 max-w-xl">
                    {interpolateSiteName(spotlightCopy.subheading, siteName)}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Large Bento Hero Card (7 cols) */}
              <Link
                to={`/tour/${spotlightPrimary.slug || spotlightPrimary.id}`}
                data-dark-surface="true"
                className="lg:col-span-7 relative overflow-hidden min-h-[340px] sm:min-h-[420px] flex flex-col justify-end p-6 sm:p-8 group border border-[var(--theme-border)]"
                style={{ borderRadius: 'var(--theme-card-radius, 24px)' }}
              >
                <SmartImage
                  src={spotlightPrimary.featuredImage || spotlightPrimary.gallery?.[0]}
                  alt={spotlightPrimary.title}
                  aspectRatio="auto"
                  containerClassName="absolute inset-0 h-full w-full"
                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                <div className="relative z-10 text-white space-y-2 max-w-lg">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/20 backdrop-blur-md px-3 py-1 text-[11px] font-semibold text-white">
                    <Star className="h-3 w-3 fill-current" /> Signature Pick · {spotlightPrimary.location || 'Bali'}
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-white">
                    {spotlightPrimary.title}
                  </h3>
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-base font-bold tabular-nums text-white">
                      From <FormattedPrice amount={getTourStartingPriceInfo(spotlightPrimary).price} />
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-xs font-semibold px-3.5 py-1.5 rounded-full',
                        isDark ? 'bg-[#2997FF] text-white' : 'bg-white text-[#1D1D1F]'
                      )}
                    >
                      View Details <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </Link>

              {/* Right Bento Column (5 cols, 2 stacked cards) */}
              <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-5">
                {spotlightSecondary.map((t) => (
                  <Link
                    key={t.id}
                    to={`/tour/${t.slug || t.id}`}
                    data-dark-surface="true"
                    className={cn(
                      'relative overflow-hidden min-h-[195px] flex flex-col justify-end p-5 group border',
                      isDark ? 'border-[#2B2F3A]' : 'border-[var(--theme-border)]'
                    )}
                    style={{ borderRadius: 'var(--theme-card-radius, 24px)' }}
                  >
                    <SmartImage
                      src={t.featuredImage || t.gallery?.[0]}
                      alt={t.title}
                      aspectRatio="auto"
                      containerClassName="absolute inset-0 h-full w-full"
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-700"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                    <div className="relative z-10 text-white space-y-1">
                      <p className="text-[11px] font-semibold text-white/85 uppercase tracking-wider">
                        {t.location || 'Bali'}
                      </p>
                      <h3 className="text-lg font-bold leading-snug text-white">{t.title}</h3>
                      <p className="text-xs font-semibold text-white/95 tabular-nums">
                        From <FormattedPrice amount={getTourStartingPriceInfo(t).price} />
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Apple Segmented Category Switcher + Studio Gallery Grid */}
        <section className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-1">
                {featuredCopy.eyebrow && (
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    {interpolateSiteName(featuredCopy.eyebrow, siteName)}
                  </p>
                )}
                <InlineSectionHeadingEditor
                  sectionKey="featuredTours"
                  sectionLabel="Featured Tours Section"
                  currentEyebrow={featuredCopy.eyebrow || ''}
                  currentHeading={featuredCopy.heading || 'Explore the collection.'}
                  currentSubheading={featuredCopy.subheading || ''}
                  currentCtaLabel={featuredCopy.ctaLabel || 'View all'}
                  showCtaField
                />
              </div>
              <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-[var(--theme-ink)]">
                {interpolateSiteName(
                  featuredCopy.heading || 'Explore the collection.',
                  siteName
                )}
              </h2>
              {featuredCopy.subheading?.trim() && (
                <p className="text-sm sm:text-base text-[var(--theme-muted)] mt-1.5 max-w-xl">
                  {interpolateSiteName(featuredCopy.subheading, siteName)}
                </p>
              )}
            </div>
            <Link
              to="/tours"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--theme-primary-text,var(--theme-primary))] hover:underline"
            >
              {interpolateSiteName(featuredCopy.ctaLabel || 'View all', siteName)}{' '}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {categories.length > 0 && (
            <div className="mb-9 overflow-x-auto scrollbar-hide pb-2">
              <div
                className={cn(
                  'inline-flex items-center gap-1 p-1.5 rounded-full border',
                  isDark
                    ? 'bg-[#16181D] border-[#2B2F3A]'
                    : 'bg-[var(--theme-surface)] border-[var(--theme-border)]'
                )}
              >
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={cn(
                    'px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap',
                    selectedCategory === 'all'
                      ? 'text-white shadow-sm'
                      : 'text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
                  )}
                  style={selectedCategory === 'all' ? { backgroundColor: 'var(--theme-primary)' } : undefined}
                >
                  All
                </button>
                {categories.map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={cn(
                        'px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap',
                        active
                          ? 'text-white shadow-sm'
                          : 'text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
                      )}
                      style={active ? { backgroundColor: 'var(--theme-primary)' } : undefined}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {loadingTours ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-96 rounded-3xl bg-[var(--theme-surface)] animate-pulse" />
              ))}
            </div>
          ) : filteredTours.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {filteredTours.slice(0, 6).map((tour, index) => (
                <TourCard key={tour.id} tour={tour} index={index} />
              ))}
            </div>
          )}
        </section>

        {/* Apple Studio Bento Values */}
        {cp.values && cp.values.length > 0 && (
          <section className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pb-16">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {cp.values.map((val, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'p-6 border space-y-3',
                    isDark ? 'bg-[#16181D] border-[#2B2F3A]' : 'bg-[var(--theme-card)] border-[var(--theme-border)]'
                  )}
                  style={{ borderRadius: 'var(--theme-card-radius, 22px)' }}
                >
                  <div
                    className="h-10 w-10 rounded-full flex items-center justify-center text-white"
                    style={{ backgroundColor: 'var(--theme-primary)' }}
                  >
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold tracking-tight text-[var(--theme-ink)]">{val.title}</h3>
                  <p className="text-xs sm:text-sm text-[var(--theme-muted)] leading-relaxed">{val.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {lowerSections}
      </div>
    );
  }

  // ===========================================================================
  // 5. JOYFUL BORDERLESS EDITORIAL TEMPLATE (Day-to-Day Sunrise / Sparkle / Tropic)
  // ===========================================================================
  if (layout === 'joyful') {
    const words = heroTitleText.trim().split(/\s+/);
    const splitAt = Math.max(1, Math.ceil(words.length / 2));
    const heroLead = words.slice(0, splitAt).join(' ');
    const heroEmphasis = words.slice(splitAt).join(' ');

    const joyfulMarks = [
      (
        <svg viewBox="0 0 36 36" className="h-8 w-8" fill="none" aria-hidden="true">
          <path
            d="M18 4L21.5 14.5L32 18L21.5 21.5L18 32L14.5 21.5L4 18L14.5 14.5L18 4Z"
            fill="#3B82F6"
            stroke="#181816"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="29" cy="29" r="3.5" fill="#FFD57A" stroke="#181816" strokeWidth="2" />
        </svg>
      ),
      (
        <svg viewBox="0 0 36 36" className="h-8 w-8" fill="none" aria-hidden="true">
          <path
            d="M25.5 23.5C20.5 23.5 16.5 19.5 16.5 14.5C16.5 11.4 18.1 8.6 20.5 7C14.7 7.3 10 12.1 10 18C10 24.1 14.9 29 21 29C25.3 29 29 26.5 30.8 22.8C29.2 23.3 27.4 23.5 25.5 23.5Z"
            fill="#FFD57A"
            stroke="#181816"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </svg>
      ),
      (
        <svg viewBox="0 0 36 36" className="h-8 w-8" fill="none" aria-hidden="true">
          <path
            d="M24.5 6.5L29.5 11.5L13.5 27.5L7 29L8.5 22.5L24.5 6.5Z"
            fill="#F05D23"
            stroke="#181816"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M21 10L26 15" stroke="#181816" strokeWidth="2.2" />
        </svg>
      ),
      (
        <svg viewBox="0 0 36 36" className="h-8 w-8" fill="none" aria-hidden="true">
          <circle cx="18" cy="18" r="10" fill="#BFEBE6" stroke="#181816" strokeWidth="2.2" />
          <path d="M18 11V18L23 21" stroke="#181816" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      ),
    ];

    return (
      <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-20 md:pb-0">
        {hasCustomHero ? (
          renderCustomHeroOverride('joyful-soft')
        ) : (
          <section className="container mx-auto max-w-4xl px-5 sm:px-8 pt-10 pb-12 sm:pt-16 sm:pb-16">
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[var(--theme-muted)]">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-full"
                    style={{
                      background:
                        'linear-gradient(180deg, var(--theme-primary) 0%, #FFD57A 65%, #CBD6F6 100%)',
                    }}
                  />
                  <span>
                    {activeSlide?.badge?.trim() || cp.tagline || `Crafted locally · ${siteName}`}
                  </span>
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
                <span className="text-[var(--theme-muted)] font-semibold">{heroLead} </span>
                <span className="text-[var(--theme-ink)]">{heroEmphasis}</span>
              </h1>

              <p className="text-base sm:text-xl text-[var(--theme-muted)] leading-relaxed max-w-2xl">
                {heroSubtitleText}
              </p>

              <div className="pt-1">
                <ThemedSearchBar
                  variant={
                    hasCustomSearch
                      ? (searchBarStyle as Exclude<SearchBarStyleId, 'preset'>)
                      : 'joyful-soft'
                  }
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
                  style={{ backgroundColor: 'var(--theme-ink)' }}
                >
                  <span>{activeSlide?.ctaText || 'Explore Bali'}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/planner"
                  className="inline-flex min-h-[46px] items-center gap-2 px-6 py-2.5 rounded-full text-sm font-bold text-[var(--theme-ink)] hover:opacity-75 transition-opacity"
                >
                  <Sparkles className="h-4 w-4 text-[var(--theme-primary)]" />
                  <span>Write your trip plan →</span>
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* Borderless Curated Collection Separated by Subtle Dashed Hairline */}
        <section className="container mx-auto max-w-6xl px-5 sm:px-8 py-12 sm:py-16 border-t border-dashed border-[var(--theme-border)]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-1">
                {featuredCopy.eyebrow && (
                  <p className="text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary))]">
                    {interpolateSiteName(featuredCopy.eyebrow, siteName)}
                  </p>
                )}
                <InlineSectionHeadingEditor
                  sectionKey="featuredTours"
                  sectionLabel="Featured Tours Section"
                  currentEyebrow={featuredCopy.eyebrow || ''}
                  currentHeading={featuredCopy.heading || 'Journeys made for good days.'}
                  currentSubheading={featuredCopy.subheading || ''}
                  currentCtaLabel={featuredCopy.ctaLabel || 'View all'}
                  showCtaField
                />
              </div>
              <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--theme-ink)]">
                {interpolateSiteName(
                  featuredCopy.heading || 'Journeys made for good days.',
                  siteName
                )}
              </h2>
              {featuredCopy.subheading?.trim() && (
                <p className="text-sm sm:text-base text-[var(--theme-muted)] mt-1.5 max-w-xl">
                  {interpolateSiteName(featuredCopy.subheading, siteName)}
                </p>
              )}
            </div>

            <Link
              to="/tours"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--theme-ink)] hover:text-[var(--theme-primary)] transition-colors"
            >
              {interpolateSiteName(featuredCopy.ctaLabel || 'See all experiences', siteName)}{' '}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {categories.length > 0 && (
            <div className="mb-8 flex items-center gap-5 overflow-x-auto scrollbar-hide pb-2">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={cn(
                  'px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors whitespace-nowrap',
                  selectedCategory === 'all'
                    ? 'text-white'
                    : 'text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
                )}
                style={selectedCategory === 'all' ? { backgroundColor: 'var(--theme-ink)' } : undefined}
              >
                {isLocationFilter ? 'All Destinations' : 'All Categories'}
              </button>
              {categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      'px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors whitespace-nowrap',
                      active
                        ? 'text-white'
                        : 'text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
                    )}
                    style={active ? { backgroundColor: 'var(--theme-ink)' } : undefined}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          )}

          {loadingTours ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-3 animate-pulse">
                  <div className="aspect-[4/3] rounded-[14px] bg-[var(--theme-surface)]" />
                  <div className="h-4 w-2/3 bg-[var(--theme-surface)]" />
                </div>
              ))}
            </div>
          ) : filteredTours.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
              {filteredTours.slice(0, 6).map((tour, index) => (
                <TourCard key={tour.id} tour={tour} index={index} />
              ))}
            </div>
          )}
        </section>

        {/* Day-to-Day Inspired Borderless Story Pillars with Hand-Drawn Marks */}
        {cp.values && cp.values.length > 0 && (
          <section className="container mx-auto max-w-4xl px-5 sm:px-8 py-12 sm:py-16 border-t border-dashed border-[var(--theme-border)]">
            <div className="mb-10">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-xs font-bold text-[var(--theme-primary-text,var(--theme-primary))]">
                  {interpolateSiteName(valuesCopy.eyebrow || 'On purpose', siteName)}
                </p>
                <InlineSectionHeadingEditor
                  sectionKey="values"
                  sectionLabel="Why Travel With Us Section"
                  currentEyebrow={valuesCopy.eyebrow || 'On purpose'}
                  currentHeading={valuesCopy.heading?.trim() || cp.aboutStoryTitle || ''}
                  currentSubheading={valuesCopy.subheading || ''}
                  syncAboutStoryTitle
                />
              </div>
              <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--theme-ink)] mt-1.5">
                {interpolateSiteName(
                  valuesCopy.heading?.trim() || cp.aboutStoryTitle || 'Simple, thoughtful, joyful travel.',
                  siteName
                )}
              </h2>
            </div>

            <div className="divide-y divide-dashed divide-[var(--theme-border)]">
              {cp.values.map((val, idx) => {
                const titleWords = val.title.trim().split(/\s+/);
                const splitPoint = Math.max(1, Math.floor(titleWords.length / 2));
                const softTitle = titleWords.slice(0, splitPoint).join(' ');
                const boldTitle = titleWords.slice(splitPoint).join(' ');
                return (
                  <div key={idx} className="py-7 first:pt-2 space-y-2.5">
                    <div>{joyfulMarks[idx % joyfulMarks.length]}</div>
                    <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                      <span className="text-[var(--theme-muted)] font-semibold">{softTitle} </span>
                      <span className="text-[var(--theme-ink)]">{boldTitle}</span>
                    </h3>
                    <p className="text-sm sm:text-base text-[var(--theme-muted)] leading-relaxed max-w-2xl">
                      {val.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {lowerSections}
      </div>
    );
  }

  // ===========================================================================
  // 6. EDITORIAL LUXURY ASYMMETRIC SPLIT TEMPLATE (Aman / Nordic / Golden Hour)
  // ===========================================================================
  return (
    <div className="min-h-screen bg-[var(--theme-bg)] text-[var(--theme-ink)] pb-20 md:pb-0">
      {hasCustomHero ? (
        renderCustomHeroOverride('editorial-line')
      ) : (
        /* Asymmetric 50/50 Luxury Magazine Hero */
        <section className="border-b border-[var(--theme-border)]">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center py-8 sm:py-12 lg:py-16">
              {/* Left Typographic Sanctuary */}
              <div className="lg:col-span-5 space-y-6 order-2 lg:order-1">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    {activeSlide?.badge?.trim() || cp.tagline || `Private Island Journeys · ${siteName}`}
                  </p>
                  {isAdmin && (
                    <InlineHeroEditorTrigger
                      currentSlideIndex={currentSlide}
                      activeSlide={activeSlide}
                      cp={cp}
                      variant={isDark ? 'dark-overlay' : 'light-surface'}
                    />
                  )}
                </div>

                <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-serif font-medium leading-[1.06] tracking-tight text-[var(--theme-ink)]">
                  {heroTitleText}
                </h1>

                <p className="text-sm sm:text-base text-[var(--theme-muted)] leading-relaxed max-w-md">
                  {heroSubtitleText}
                </p>

                {/* Minimal Underlined Editorial Search */}
                <ThemedSearchBar
                  variant={
                    hasCustomSearch
                      ? (searchBarStyle as Exclude<SearchBarStyleId, 'preset'>)
                      : 'editorial-line'
                  }
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  onSubmit={handleSearchSubmit}
                  isDark={isDark}
                />

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <Link
                    to={activeSlide?.ctaLink || '/tours'}
                    className="inline-flex min-h-[46px] items-center gap-2.5 px-7 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-white transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--theme-secondary)',
                      borderRadius: 'var(--theme-btn-radius, 6px)',
                    }}
                  >
                    <span>{activeSlide?.ctaText || 'Discover Journeys'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    to="/planner"
                    className="inline-flex min-h-[46px] items-center gap-2 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--theme-ink)] border border-[var(--theme-border)] hover:border-[var(--theme-ink)] transition-colors"
                    style={{ borderRadius: 'var(--theme-btn-radius, 6px)' }}
                  >
                    <Calendar className="h-3.5 w-3.5 text-[var(--theme-primary)]" />
                    <span>Bespoke Planner</span>
                  </Link>
                </div>
              </div>

              {/* Right Architectural Photography Panel */}
              <div className="lg:col-span-7 order-1 lg:order-2">
                <div
                  className="relative overflow-hidden aspect-[4/3] lg:aspect-[5/4] bg-[var(--theme-surface)]"
                  style={{ borderRadius: 'var(--theme-card-radius, 8px)' }}
                >
                  {fallbackHeroImage && (
                    <SmartImage
                      src={fallbackHeroImage}
                      alt={activeSlide?.title || siteName}
                      aspectRatio="auto"
                      containerClassName="h-full w-full"
                      className="h-full w-full object-cover"
                      priority
                    />
                  )}

                  {heroSlides.length > 1 && (
                    <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2 bg-black/45 backdrop-blur-md px-3 py-1.5 text-white">
                      <button
                        type="button"
                        aria-label="Previous slide"
                        onClick={() => setCurrentSlide((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)}
                        className="p-1 hover:text-white/70"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="text-[11px] font-medium tracking-[0.2em] tabular-nums">
                        0{currentSlide + 1} / 0{heroSlides.length}
                      </span>
                      <button
                        type="button"
                        aria-label="Next slide"
                        onClick={() => setCurrentSlide((prev) => (prev + 1) % heroSlides.length)}
                        className="p-1 hover:text-white/70"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Hairline Editorial Category Index & Spacious 3-Col Portrait Gallery */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[var(--theme-border)]">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[var(--theme-primary-text,var(--theme-primary))]">
                {interpolateSiteName(featuredCopy.eyebrow || 'The Collection', siteName)}
              </p>
              <InlineSectionHeadingEditor
                sectionKey="featuredTours"
                sectionLabel="Featured Tours Section"
                currentEyebrow={featuredCopy.eyebrow || 'The Collection'}
                currentHeading={featuredCopy.heading || 'Curated Island Journeys'}
                currentSubheading={featuredCopy.subheading || ''}
              />
            </div>
            <h2 className="text-3xl sm:text-4xl font-serif font-medium text-[var(--theme-ink)] mt-1.5">
              {interpolateSiteName(
                featuredCopy.heading || 'Curated Island Journeys',
                siteName
              )}
            </h2>
            {featuredCopy.subheading?.trim() && (
              <p className="text-sm sm:text-base text-[var(--theme-muted)] mt-1.5 max-w-xl">
                {interpolateSiteName(featuredCopy.subheading, siteName)}
              </p>
            )}
          </div>

          {categories.length > 0 && (
            <div className="flex items-center gap-6 overflow-x-auto scrollbar-hide">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={cn(
                  'pb-1.5 text-xs font-semibold uppercase tracking-[0.16em] border-b transition-colors whitespace-nowrap',
                  selectedCategory === 'all'
                    ? 'border-[var(--theme-ink)] text-[var(--theme-ink)]'
                    : 'border-transparent text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
                )}
              >
                All
              </button>
              {categories.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      'pb-1.5 text-xs font-semibold uppercase tracking-[0.16em] border-b transition-colors whitespace-nowrap',
                      active
                        ? 'border-[var(--theme-ink)] text-[var(--theme-ink)]'
                        : 'border-transparent text-[var(--theme-muted)] hover:text-[var(--theme-ink)]'
                    )}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="pt-10">
          {loadingTours ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-3 animate-pulse">
                  <div className="aspect-[4/5] bg-[var(--theme-surface)]" />
                  <div className="h-4 w-2/3 bg-[var(--theme-surface)]" />
                </div>
              ))}
            </div>
          ) : filteredTours.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
              {filteredTours.slice(0, 6).map((tour, index) => (
                <TourCard key={tour.id} tour={tour} index={index} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Numbered Editorial Pillars */}
      {cp.values && cp.values.length > 0 && (
        <section className="border-y border-[var(--theme-border)] bg-[var(--theme-surface)] py-16 sm:py-24">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[var(--theme-primary-text,var(--theme-primary))]">
                  {interpolateSiteName(valuesCopy.eyebrow || 'Our Philosophy', siteName)}
                </p>
                <InlineSectionHeadingEditor
                  sectionKey="values"
                  sectionLabel="Why Travel With Us Section"
                  currentEyebrow={valuesCopy.eyebrow || 'Our Philosophy'}
                  currentHeading={valuesCopy.heading?.trim() || cp.aboutStoryTitle || ''}
                  currentSubheading={valuesCopy.subheading || ''}
                  syncAboutStoryTitle
                />
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-medium text-[var(--theme-ink)] mt-2">
                {interpolateSiteName(
                  valuesCopy.heading?.trim() || cp.aboutStoryTitle,
                  siteName
                )}
              </h2>
              {valuesCopy.subheading?.trim() && (
                <p className="text-sm sm:text-base text-[var(--theme-muted)] mt-2 max-w-xl">
                  {interpolateSiteName(valuesCopy.subheading, siteName)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {cp.values.map((val, idx) => (
                <div key={idx} className="border-t border-[var(--theme-border)] pt-5 space-y-2.5">
                  <span className="text-xs font-serif tracking-[0.2em] text-[var(--theme-primary-text,var(--theme-primary))]">
                    0{idx + 1}
                  </span>
                  <h3 className="text-lg font-serif font-semibold text-[var(--theme-ink)]">{val.title}</h3>
                  <p className="text-sm text-[var(--theme-muted)] leading-relaxed">{val.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {lowerSections}
    </div>
  );
}
