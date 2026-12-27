import { useState, useEffect, useMemo, Suspense } from 'react';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { db, isQuotaExceededError } from '../lib/convexDb';
import { collection, query, orderBy, onSnapshot, where } from '../lib/convexDb';
import { Tour, Category, TourType, LocationMeta } from '../types';
import { buildLocationZoneOptions, matchesTourLocationZone } from '../lib/tourFilters';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  LayoutGrid,
  Sparkles,
  ShieldCheck,
  MapPin,
  Search,
} from 'lucide-react';
import { getCategoryIcon } from '../lib/categoryIcons';
import { motion, AnimatePresence } from 'motion/react';
import TourCard from '../components/TourCard';
import {
  useSettings,
  defaultCompanyProfile,
  defaultHomePageHeadings,
  interpolateSiteName,
} from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { useAuth } from '../lib/AuthContext';
import SearchForm from '../components/Home/SearchForm';
import { Helmet } from 'react-helmet-async';
import { cn } from '../lib/utils';
import SmartImage from '../components/SmartImage';
import LazySection from '../components/LazySection';
import { generateOrganizationSchema } from '../lib/seoUtils';
import { resolveAbsoluteAssetUrl, resolveHomeTitle } from '../services/seoResolver';
import ThemedHomeLayouts from '../components/Home/ThemedHomeLayouts';
import { CustomHeroSection, ThemedSearchBar } from '../components/Home/HeroSearchVariants';
import {
  InlineHeroEditorTrigger,
  InlineSectionHeadingEditor,
} from '../components/Home/InlineHeroEditorModal';

const TopRatedTours = lazyWithRetry(() => import('../components/Home/TopRatedTours'));
const ReviewSlider = lazyWithRetry(() => import('../components/Home/ReviewSlider'));
const BlogSection = lazyWithRetry(() => import('../components/Home/BlogSection'));

interface SmartCategoryDef {
  id: string;
  name: string;
  icon: string;
  keywords: RegExp;
}

const SMART_CATEGORY_DEFS: SmartCategoryDef[] = [
  {
    id: 'smart:culture-temples',
    name: 'Culture & Temples',
    icon: 'Landmark',
    keywords: /\b(temple|besakih|lempuyang|uluwatu|tanah lot|tirta empul|gate of heaven|kecak|heritage|cultural|culture|palace|village|purification|melukat|royal)\b/i,
  },
  {
    id: 'smart:waterfalls-nature',
    name: 'Waterfalls & Nature',
    icon: 'Trees',
    keywords: /\b(waterfall|rice terrace|tegalalang|jatiluwih|monkey forest|jungle|nature|canyon|botanical|lake|garden|scenic|swing|hidden canyon)\b/i,
  },
  {
    id: 'smart:adventure',
    name: 'Adventure & ATV',
    icon: 'Mountain',
    keywords: /\b(atv|quad|rafting|cycling|bike|jeep|volcano|batur|trekking|hike|hiking|sunrise|climb|buggy|zipline|adventure|tubing|canyoning)\b/i,
  },
  {
    id: 'smart:islands-water',
    name: 'Islands & Snorkeling',
    icon: 'Waves',
    keywords: /\b(nusa penida|lembongan|ceningan|gili|snorkel|snorkeling|diving|boat|beach|dolphin|surf|surfing|ocean|island|cruise|manta|water sport)\b/i,
  },
  {
    id: 'smart:food-wellness',
    name: 'Food & Wellness',
    icon: 'Sparkles',
    keywords: /\b(cooking|food|culinary|spa|massage|yoga|wellness|healer|coffee|luwak|tasting|dining|dinner|lunch|sunset dinner)\b/i,
  },
  {
    id: 'smart:day-tours',
    name: 'Private Day Tours',
    icon: 'Car',
    keywords: /\b(full day|day tour|private|highlights|best of|instagram|custom|charter|transfer|sightseeing|guided tour)\b/i,
  },
];

function inferCategoryIcon(name: string): string {
  const n = (name || '').toLowerCase();
  if (/temple|cultur|heritage|art|palace|village/.test(n)) return 'Landmark';
  if (/waterfall|nature|forest|jungle|rice|terrace|park/.test(n)) return 'Trees';
  if (/atv|quad|adventure|volcano|trek|hike|rafting|jeep|mountain|sunrise/.test(n)) return 'Mountain';
  if (/island|penida|beach|snorkel|dive|surf|water|ocean|boat|cruise/.test(n)) return 'Waves';
  if (/food|cook|culinary|coffee|dining|spa|wellness|yoga/.test(n)) return 'Sparkles';
  if (/private|day|car|transfer|sightseeing|city|highlight|instagram/.test(n)) return 'Car';
  if (/family|kid/.test(n)) return 'Users';
  if (/photo|sunset/.test(n)) return 'Camera';
  return 'Compass';
}

function tourMatchesSmartCategory(tour: Tour, def: SmartCategoryDef): boolean {
  const haystack = [
    tour.title || '',
    tour.description || '',
    ...(Array.isArray(tour.highlights) ? tour.highlights : []),
  ].join(' ');
  return def.keywords.test(haystack);
}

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

export default function Home() {
  const { settings, activePreset, resolvedTheme } = useSettings();
  const { profile } = useAuth();
  const navigate = useNavigate();

  const cp = settings?.companyProfile || defaultCompanyProfile;
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const headings = settings?.homePageHeadings || defaultHomePageHeadings;
  const featuredCopy = headings.featuredTours || defaultHomePageHeadings.featuredTours;
  const valuesCopy = headings.values || defaultHomePageHeadings.values;

  // Only Firebase-uploaded slides (never hardcoded external URLs)
  const heroSlides = useMemo(() => {
    const structured = (settings?.heroSlides || []).filter((s) => Boolean(s.image));
    if (structured.length > 0) return structured;

    const legacyImages = (settings?.heroImages || []).filter(
      (img) => Boolean(img) && !img.includes('ibb.co') && !img.includes('unsplash.com') && !img.includes('picsum.photos')
    );
    if (legacyImages.length > 0) {
      return legacyImages.map((img, idx) => ({
        id: `hero-${idx}`,
        image: img,
        badge: cp.tagline,
        title: cp.heroHeadline,
        subtitle: '',
        description: cp.heroSubheadline,
        ctaText: 'Explore Experiences',
        ctaLink: '/tours',
      }));
    }
    return [];
  }, [settings?.heroSlides, settings?.heroImages, cp]);

  const [currentSlide, setCurrentSlide] = useState(0);
  const [tours, setTours] = useState<Tour[]>(() => {
    if (typeof window !== 'undefined') {
      const preloaded = (window as any).__PRELOADED_DATA__;
      if (preloaded && Array.isArray(preloaded.featuredTours) && preloaded.featuredTours.length > 0) {
        return preloaded.featuredTours as Tour[];
      }
      try {
        const cached = localStorage.getItem('balitrava_home_tours_cache_v2');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed as Tour[];
        }
      } catch {
        // Ignore cache errors
      }
    }
    return [];
  });
  const [loadingTours, setLoadingTours] = useState(() => tours.length === 0);
  const [categories, setCategories] = useState<Category[]>(() => {
    if (typeof window !== 'undefined') {
      const preloaded = (window as any).__PRELOADED_DATA__;
      if (preloaded && Array.isArray(preloaded.categories) && preloaded.categories.length > 0) {
        return preloaded.categories as Category[];
      }
      try {
        const cached = localStorage.getItem('balitrava_home_categories_cache_v1');
        if (cached) return JSON.parse(cached) as Category[];
      } catch {
        // Ignore cache errors
      }
    }
    return [];
  });
  const [tourTypes, setTourTypes] = useState<TourType[]>([]);
  const [locations, setLocations] = useState<LocationMeta[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [mobileSearchTerm, setMobileSearchTerm] = useState('');
  const homeFilterMode: 'category' | 'locationZone' =
    settings?.homeFilterMode === 'locationZone' ? 'locationZone' : 'category';

  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroSlides.length);
    }, 6500);
    return () => clearInterval(interval);
  }, [heroSlides.length]);

  useEffect(() => {
    if (currentSlide >= heroSlides.length) {
      setCurrentSlide(0);
    }
  }, [heroSlides.length, currentSlide]);

  useEffect(() => {
    try {
      localStorage.removeItem('balitrava_home_tours_cache_v1');
    } catch {
      // Ignore storage errors
    }
    const q = query(collection(db, 'tours'), where('status', 'in', ['published', 'active']));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const tourData = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Tour));
        tourData.sort((a, b) => {
          const toMs = (val: any): number => {
            if (!val) return 0;
            if (typeof val.toMillis === 'function') return val.toMillis();
            if (typeof val.seconds === 'number') return val.seconds * 1000;
            if (val instanceof Date) return val.getTime();
            return new Date(val).getTime() || 0;
          };
          return toMs(b.createdAt) - toMs(a.createdAt);
        });
        const sliced = tourData.slice(0, 24);
        setTours(sliced);
        setLoadingTours(false);
        try {
          const compact = sliced.map((t) => ({
            id: t.id,
            slug: t.slug,
            title: t.title,
            description: typeof t.description === 'string' ? t.description.slice(0, 280) : '',
            duration: t.duration,
            regularPrice: t.regularPrice,
            discountPrice: t.discountPrice,
            startingPrice: (t as any).startingPrice,
            bookingModel: (t as any).bookingModel,
            packages: Array.isArray((t as any).packages) ? (t as any).packages.slice(0, 3) : undefined,
            featuredImage: t.featuredImage,
            gallery: Array.isArray(t.gallery) ? t.gallery.slice(0, 2) : [],
            labelIds: t.labelIds,
            imageLabelId: t.imageLabelId,
            belowTitleLabelId: t.belowTitleLabelId,
            priceLabelId: t.priceLabelId,
            categoryId: t.categoryId,
            category: (t as any).category,
            categories: (t as any).categories,
            categoryIds: (t as any).categoryIds,
            tourTypeId: t.tourTypeId,
            tourFormat: t.tourFormat,
            tourType: (t as any).tourType,
            tourTypeIds: (t as any).tourTypeIds,
            locationId: t.locationId,
            locationZone: t.locationZone,
            location: t.location,
            highlights: Array.isArray(t.highlights) ? t.highlights.slice(0, 4) : undefined,
            rating: t.rating,
            reviewsCount: t.reviewsCount,
            status: t.status,
            createdAt: t.createdAt,
          }));
          localStorage.setItem('balitrava_home_tours_cache_v2', JSON.stringify(compact));
        } catch {
          // Ignore storage quota errors
        }
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          console.warn('[Home] Firestore daily read quota exceeded.');
        } else {
          console.error('[Home Tours Snapshot Error]:', error);
        }
        setLoadingTours(false);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const catQuery = query(collection(db, 'categories'), orderBy('name', 'asc'));
    const unsubCats = onSnapshot(
      catQuery,
      (snapshot) => {
        const cats = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Category));
        setCategories(cats);
        try {
          localStorage.setItem('balitrava_home_categories_cache_v1', JSON.stringify(cats));
        } catch {
          // Ignore storage errors
        }
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          console.warn('[Home] Firestore daily read quota exceeded; using cached categories.');
        } else {
          console.error('[Home Categories Snapshot Error]:', error);
        }
      }
    );

    const unsubTypes = onSnapshot(
      query(collection(db, 'tourTypes'), orderBy('name', 'asc')),
      (snapshot) => {
        setTourTypes(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as TourType)));
      },
      () => {
        // Optional fallback source
      }
    );

    const unsubLocations = onSnapshot(
      query(collection(db, 'locationMeta'), orderBy('name', 'asc')),
      (snapshot) => {
        setLocations(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LocationMeta)));
      },
      () => {
        // Optional fallback source
      }
    );

    return () => {
      unsubCats();
      unsubTypes();
      unsubLocations();
    };
  }, []);

  useEffect(() => {
    setSelectedCategory('all');
  }, [homeFilterMode]);

  const effectiveCategories = useMemo<Category[]>(() => {
    if (homeFilterMode === 'locationZone') {
      const zoneOptions = buildLocationZoneOptions(locations, tours);
      return zoneOptions.map((loc) => ({
        id: loc.id.startsWith('zone:') ? loc.id : `loc:${loc.id}`,
        name: loc.name,
        icon: 'MapPin',
      }));
    }

    // 1. Primary: Admin-managed Categories collection
    if (categories.length > 0) {
      return categories.map((cat) => ({
        ...cat,
        icon: cat.icon || inferCategoryIcon(cat.name),
      }));
    }

    // 2. Secondary: Admin-managed Tour Types collection
    if (tourTypes.length > 0) {
      return tourTypes.map((tt) => ({
        id: `type:${tt.id}`,
        name: tt.name,
        icon: inferCategoryIcon(tt.name),
      }));
    }

    // 3. Tertiary: Derive category tabs from explicit string fields or tour themes
    const explicitNames = new Set<string>();
    tours.forEach((t) => {
      const raw = String((t as any).category || (t as any).activity || '').trim();
      if (raw) explicitNames.add(raw);
    });
    if (explicitNames.size > 0) {
      return Array.from(explicitNames)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({
          id: `field:${name.toLowerCase()}`,
          name,
          icon: inferCategoryIcon(name),
        }));
    }

    if (tours.length === 0) return [];
    return SMART_CATEGORY_DEFS.filter((def) =>
      tours.some((t) => tourMatchesSmartCategory(t, def))
    ).map((def) => ({
      id: def.id,
      name: def.name,
      icon: def.icon,
    }));
  }, [homeFilterMode, locations, categories, tourTypes, tours]);

  useEffect(() => {
    if (
      selectedCategory !== 'all' &&
      effectiveCategories.length > 0 &&
      !effectiveCategories.some((c) => c.id === selectedCategory)
    ) {
      setSelectedCategory('all');
    }
  }, [effectiveCategories, selectedCategory]);

  const filteredTours = useMemo(() => {
    if (selectedCategory === 'all') return tours;

    if (selectedCategory.startsWith('loc:')) {
      const locId = selectedCategory.slice(4);
      return tours.filter((t) => matchesTourLocationZone(t, locId, locations));
    }

    if (selectedCategory.startsWith('zone:')) {
      const zoneName = selectedCategory.slice(5);
      return tours.filter((t) => matchesTourLocationZone(t, zoneName, locations));
    }

    if (selectedCategory.startsWith('type:')) {
      const typeId = selectedCategory.slice(5);
      return tours.filter((t) => t.tourTypeId === typeId);
    }

    if (selectedCategory.startsWith('field:')) {
      const fieldName = selectedCategory.slice(6);
      return tours.filter((t) => {
        const raw = String((t as any).category || (t as any).activity || '')
          .trim()
          .toLowerCase();
        return raw === fieldName;
      });
    }

    if (selectedCategory.startsWith('smart:')) {
      const def = SMART_CATEGORY_DEFS.find((d) => d.id === selectedCategory);
      return def ? tours.filter((t) => tourMatchesSmartCategory(t, def)) : tours;
    }

    const matchedCat = categories.find((c) => c.id === selectedCategory);
    return tours.filter((t) => {
      if (t.categoryId === selectedCategory) return true;
      if (matchedCat) {
        const raw = String((t as any).category || (t as any).activity || '')
          .trim()
          .toLowerCase();
        if (raw && raw === matchedCat.name.toLowerCase()) return true;
      }
      return false;
    });
  }, [tours, selectedCategory, categories, locations]);

  const handleMobileSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mobileSearchTerm.trim()) return;
    navigate(`/tours?search=${encodeURIComponent(mobileSearchTerm.trim())}`);
  };

  const siteUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const organizationSchema = generateOrganizationSchema(siteUrl, settings);
  const homeTitle = resolveHomeTitle(settings, siteName);
  const homeDescription = settings?.siteDescription || cp.shortBio;
  const homeOgImage =
    resolveAbsoluteAssetUrl(siteUrl, settings?.ogImage) ||
    resolveAbsoluteAssetUrl(siteUrl, heroSlides[0]?.image) ||
    resolveAbsoluteAssetUrl(siteUrl, settings?.logoURL);
  const canonicalHomeUrl = siteUrl ? `${siteUrl}/` : '/';

  const homeSeoHelmet = (
    <Helmet>
      <title>{homeTitle}</title>
      <meta name="description" content={homeDescription} />
      {settings?.siteKeywords && <meta name="keywords" content={settings.siteKeywords} />}
      <link rel="canonical" href={canonicalHomeUrl} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={siteName} />
      <meta property="og:url" content={canonicalHomeUrl} />
      <meta property="og:title" content={homeTitle} />
      <meta property="og:description" content={homeDescription} />
      {homeOgImage && <meta property="og:image" content={homeOgImage} />}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={homeTitle} />
      <meta name="twitter:description" content={homeDescription} />
      {homeOgImage && <meta name="twitter:image" content={homeOgImage} />}
      <script type="application/ld+json">{JSON.stringify(organizationSchema)}</script>
    </Helmet>
  );

  const activeSlide = heroSlides[currentSlide];

  const lowerSections = (
    <>
      {/* TOP RATED TOURS */}
      <LazySection>
        <Suspense fallback={null}>
          <TopRatedTours sourceTours={tours} />
        </Suspense>
      </LazySection>

      {/* VERIFIED GUEST REVIEWS */}
      <LazySection>
        <Suspense fallback={null}>
          <ReviewSlider />
        </Suspense>
      </LazySection>

      {/* TRAVEL JOURNAL */}
      <LazySection>
        <Suspense fallback={null}>
          <BlogSection />
        </Suspense>
      </LazySection>
    </>
  );

  if (activePreset.layoutTemplate !== 'original') {
    return (
      <>
        {homeSeoHelmet}
        <ThemedHomeLayouts
          preset={activePreset}
          siteName={siteName}
          cp={cp}
          tours={tours}
          filteredTours={filteredTours}
          categories={effectiveCategories}
          heroSlides={heroSlides}
          currentSlide={currentSlide}
          setCurrentSlide={setCurrentSlide}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          loadingTours={loadingTours}
          profile={profile}
          lowerSections={lowerSections}
          heroStyle={resolvedTheme.heroStyle}
          searchBarStyle={resolvedTheme.searchBarStyle}
          filterMode={homeFilterMode}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C]">
      {homeSeoHelmet}

      {/* HERO SECTION (Custom Hero override OR 100% Original Hero) */}
      {resolvedTheme.heroStyle !== 'preset' ? (
        <CustomHeroSection
          heroStyle={resolvedTheme.heroStyle}
          searchBarStyle={resolvedTheme.searchBarStyle}
          siteName={siteName}
          cp={cp}
          tours={tours}
          heroSlides={heroSlides}
          currentSlide={currentSlide}
          setCurrentSlide={setCurrentSlide}
          isDark={Boolean(activePreset.isDark)}
          profile={profile}
        />
      ) : heroSlides.length > 0 && activeSlide ? (
        <section className="relative min-h-[78vh] md:min-h-[82vh] w-full overflow-hidden bg-[#163326] flex items-end pt-14 pb-14 md:pt-20 md:pb-20">
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={activeSlide.id || currentSlide}
              initial={{ opacity: 0.25, scale: 1.03 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.2 }}
              transition={{ duration: 0.85, ease: 'easeOut' }}
              className="absolute inset-0"
            >
              <SmartImage
                src={activeSlide.image}
                alt={activeSlide.title || siteName}
                aspectRatio="auto"
                containerClassName="h-full w-full"
                className="h-full w-full object-cover"
                priority
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E2118]/90 via-[#163326]/45 to-[#163326]/30" />
            </motion.div>
          </AnimatePresence>

          <div className="relative z-10 container mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="max-w-3xl space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                {(activeSlide.badge?.trim() || cp.tagline) && (
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E6B87A]">
                    {activeSlide.badge?.trim() || cp.tagline}
                  </p>
                )}
                {(profile?.role === 'admin' || profile?.role === 'superadmin') && (
                  <InlineHeroEditorTrigger
                    currentSlideIndex={currentSlide}
                    activeSlide={activeSlide}
                    cp={cp}
                    variant="dark-overlay"
                  />
                )}
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-[#FAF7F2] font-serif leading-[1.08] tracking-tight">
                {activeSlide.title?.trim() || cp.heroHeadline}
              </h1>
              {(activeSlide.description?.trim() || cp.heroSubheadline) && (
                <p className="text-base sm:text-lg text-[#E9E4DA] max-w-2xl leading-relaxed">
                  {activeSlide.description?.trim() || cp.heroSubheadline}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  to={activeSlide.ctaLink || '/tours'}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#B86B1E] px-7 py-3 text-sm font-semibold text-white hover:bg-[#9E5A16] transition-colors"
                >
                  <span>{activeSlide.ctaText || 'Explore Experiences'}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/planner"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-white/30 bg-white/10 backdrop-blur-sm px-6 py-3 text-sm font-semibold text-white hover:bg-white/20 transition-colors"
                >
                  <Sparkles className="h-4 w-4 text-[#E6B87A]" />
                  <span>Plan Custom Trip</span>
                </Link>
              </div>
            </div>

            <div className="max-w-4xl">
              {resolvedTheme.searchBarStyle !== 'preset' ? (
                <ThemedSearchBar
                  variant={resolvedTheme.searchBarStyle}
                  searchTerm={mobileSearchTerm}
                  setSearchTerm={setMobileSearchTerm}
                  onSubmit={handleMobileSearch}
                  isDark={Boolean(activePreset.isDark)}
                  onDarkBanner
                />
              ) : (
                <SearchForm />
              )}
            </div>

            {heroSlides.length > 1 && (
              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-2">
                  {heroSlides.map((s, idx) => (
                    <button
                      key={s.id || idx}
                      type="button"
                      aria-label={`View slide ${idx + 1}`}
                      onClick={() => setCurrentSlide(idx)}
                      className={cn(
                        'h-2 rounded-full transition-all',
                        idx === currentSlide ? 'w-8 bg-[#E6B87A]' : 'w-2 bg-white/40 hover:bg-white/70'
                      )}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous slide"
                    onClick={() => setCurrentSlide((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)}
                    className="h-11 w-11 flex items-center justify-center rounded-full border border-white/25 bg-black/25 text-white hover:bg-white/20 transition-colors"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next slide"
                    onClick={() => setCurrentSlide((prev) => (prev + 1) % heroSlides.length)}
                    className="h-11 w-11 flex items-center justify-center rounded-full border border-white/25 bg-black/25 text-white hover:bg-white/20 transition-colors"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      ) : (
        /* CLEAN TYPOGRAPHIC EDITORIAL HERO (before admin uploads hero slides) */
        <section className="relative bg-[#163326] text-[#FAF7F2] pt-14 pb-16 md:pt-20 md:pb-24 overflow-hidden">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
            <div className="max-w-4xl space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E6B87A]">
                  {cp.tagline || siteName}
                </p>
                {(profile?.role === 'admin' || profile?.role === 'superadmin') && (
                  <InlineHeroEditorTrigger
                    currentSlideIndex={0}
                    activeSlide={activeSlide}
                    cp={cp}
                    variant="dark-overlay"
                  />
                )}
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold font-serif leading-[1.08] tracking-tight text-[#FAF7F2]">
                {cp.heroHeadline}
              </h1>
              <p className="text-base sm:text-lg text-[#DCE3DD] max-w-2xl leading-relaxed">
                {cp.heroSubheadline}
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link
                  to="/tours"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#B86B1E] px-7 py-3 text-sm font-semibold text-white hover:bg-[#9E5A16] transition-colors"
                >
                  <span>Browse Experiences</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/planner"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-white/25 px-6 py-3 text-sm font-semibold text-[#FAF7F2] hover:bg-white/10 transition-colors"
                >
                  <Sparkles className="h-4 w-4 text-[#E6B87A]" />
                  <span>Design Your Itinerary</span>
                </Link>
                {(profile?.role === 'admin' || profile?.role === 'superadmin') && (
                  <Link
                    to="/admin"
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#E6B87A] underline underline-offset-4 hover:text-white ml-1"
                  >
                    Upload Hero Slides in Admin Settings
                  </Link>
                )}
              </div>
            </div>

            {/* Search Bar */}
            <div className="mt-10 max-w-4xl">
              {resolvedTheme.searchBarStyle !== 'preset' ? (
                <ThemedSearchBar
                  variant={resolvedTheme.searchBarStyle}
                  searchTerm={mobileSearchTerm}
                  setSearchTerm={setMobileSearchTerm}
                  onSubmit={handleMobileSearch}
                  isDark={Boolean(activePreset.isDark)}
                  onDarkBanner
                />
              ) : (
                <SearchForm />
              )}
            </div>

            {/* Editorial Trust Metrics */}
            {cp.stats && cp.stats.length > 0 && (
              <div className="mt-12 pt-8 border-t border-white/15 grid grid-cols-2 md:grid-cols-4 gap-6 max-w-4xl">
                {cp.stats.map((stat, idx) => (
                  <div key={idx}>
                    <p className="text-2xl sm:text-3xl font-bold font-serif text-[#FAF7F2] tabular-nums">
                      {stat.value}
                    </p>
                    <p className="text-xs text-[#C7D3CA] mt-0.5">{stat.label}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Mobile Quick Search (shown only when using default preset hero & search) */}
      {resolvedTheme.heroStyle === 'preset' && resolvedTheme.searchBarStyle === 'preset' && (
        <div className="md:hidden px-4 pt-6">
          <form
            onSubmit={handleMobileSearch}
            data-search-bar="true"
            className="flex items-center gap-2 rounded-full border border-[#E0D6C6] bg-white p-1.5 pl-4 shadow-sm focus-within:border-[#163326]"
            style={{ borderRadius: '9999px' }}
          >
            <input
              type="text"
              value={mobileSearchTerm}
              onChange={(e) => setMobileSearchTerm(e.target.value)}
              placeholder="Search Ubud, Nusa Penida, waterfalls..."
              className="flex-1 min-w-0 bg-transparent py-1.5 text-sm text-[#15231C] placeholder:text-[#7B8780] focus:outline-none"
            />
            <button
              type="submit"
              data-search-btn="true"
              aria-label="Search"
              className="h-9 w-9 rounded-full bg-[#163326] text-white flex items-center justify-center shrink-0 active:scale-95 transition-transform"
              style={{ borderRadius: '9999px' }}
            >
              <Search className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      {/* CURATED EXPERIENCES SECTION */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E]">
                {interpolateSiteName(
                  featuredCopy.eyebrow || defaultHomePageHeadings.featuredTours.eyebrow,
                  siteName
                )}
              </p>
              <InlineSectionHeadingEditor
                sectionKey="featuredTours"
                sectionLabel="Featured Tours Section"
                currentEyebrow={
                  featuredCopy.eyebrow || defaultHomePageHeadings.featuredTours.eyebrow
                }
                currentHeading={
                  featuredCopy.heading || defaultHomePageHeadings.featuredTours.heading
                }
                currentSubheading={
                  featuredCopy.subheading ?? defaultHomePageHeadings.featuredTours.subheading
                }
                currentCtaLabel={
                  featuredCopy.ctaLabel || defaultHomePageHeadings.featuredTours.ctaLabel
                }
                showCtaField
              />
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold text-[#163326] font-serif mt-1.5">
              {interpolateSiteName(
                featuredCopy.heading || defaultHomePageHeadings.featuredTours.heading,
                siteName
              )}
            </h2>
            {(featuredCopy.subheading ?? defaultHomePageHeadings.featuredTours.subheading) && (
              <p className="mt-2 text-sm sm:text-base text-[#5A6760] max-w-xl">
                {interpolateSiteName(
                  featuredCopy.subheading ?? defaultHomePageHeadings.featuredTours.subheading,
                  siteName
                )}
              </p>
            )}
          </div>
          <Link
            to="/tours"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#D8CEC0] bg-white px-6 py-2.5 text-sm font-semibold text-[#163326] hover:border-[#163326] hover:bg-[#F3EDE2] transition-colors w-fit"
          >
            {interpolateSiteName(
              featuredCopy.ctaLabel || defaultHomePageHeadings.featuredTours.ctaLabel,
              siteName
            )}{' '}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Dynamic Category / Location Zone Filter Bar */}
        {effectiveCategories.length > 0 && (
          <div className="flex items-center gap-2.5 overflow-x-auto pb-4 mb-8 no-scrollbar">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={cn(
                'inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-colors whitespace-nowrap',
                selectedCategory === 'all'
                  ? 'bg-[#163326] text-white'
                  : 'bg-white border border-[#E6DDD0] text-[#3C4B43] hover:border-[#163326]'
              )}
            >
              {homeFilterMode === 'locationZone' ? (
                <MapPin className="h-4 w-4" />
              ) : (
                <LayoutGrid className="h-4 w-4" />
              )}
              <span>{homeFilterMode === 'locationZone' ? 'All Destinations' : 'All Categories'}</span>
            </button>
            {effectiveCategories.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={cn(
                    'inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-colors whitespace-nowrap',
                    active
                      ? 'bg-[#163326] text-white'
                      : 'bg-white border border-[#E6DDD0] text-[#3C4B43] hover:border-[#163326]'
                  )}
                >
                  <CategoryIcon iconName={cat.icon} className="h-4 w-4" />
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Tour Grid or Branded Empty State */}
        {loadingTours ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-3 animate-pulse">
                <div className="aspect-[4/3] rounded-2xl bg-[#EFE8DC]" />
                <div className="h-4 w-3/4 rounded bg-[#EFE8DC]" />
                <div className="h-3 w-1/2 rounded bg-[#EFE8DC]" />
              </div>
            ))}
          </div>
        ) : filteredTours.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D8CEC0] bg-white px-6 py-16 text-center max-w-2xl mx-auto">
            <MapPin className="h-10 w-10 text-[#B86B1E] mx-auto" />
            <h3 className="mt-4 text-xl font-bold text-[#163326] font-serif">
              {selectedCategory === 'all'
                ? 'Curated Experiences Coming Soon'
                : homeFilterMode === 'locationZone'
                ? 'No Experiences in This Zone Yet'
                : 'No Experiences in This Category Yet'}
            </h3>
            <p className="mt-2 text-sm text-[#5A6760] max-w-md mx-auto">
              {selectedCategory === 'all'
                ? `Tours published in the ${siteName} Admin Dashboard will appear here automatically.`
                : homeFilterMode === 'locationZone'
                ? 'Try selecting another destination zone or explore all available Bali journeys.'
                : 'Try selecting another category or explore all available Bali journeys.'}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="inline-flex min-h-[44px] items-center rounded-full bg-[#163326] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1E4433]"
                >
                  {homeFilterMode === 'locationZone' ? 'Show All Destinations' : 'Show All Categories'}
                </button>
              )}
              {(profile?.role === 'admin' || profile?.role === 'superadmin') && (
                <Link
                  to="/admin"
                  className="inline-flex min-h-[44px] items-center rounded-full bg-[#B86B1E] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#9E5A16]"
                >
                  Add Tours in Admin
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {filteredTours.slice(0, 8).map((tour, index) => (
              <TourCard key={tour.id} tour={tour} index={index} />
            ))}
          </div>
        )}
      </section>

      {/* WHY TRAVEL WITH US (DYNAMIC COMPANY VALUES) */}
      {cp.values && cp.values.length > 0 && (
        <section className="bg-[#F3EDE2] border-y border-[#E6DDD0] py-16 md:py-24">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B86B1E]">
                  {interpolateSiteName(
                    valuesCopy.eyebrow || `Why Travel With ${siteName}`,
                    siteName
                  )}
                </p>
                <InlineSectionHeadingEditor
                  sectionKey="values"
                  sectionLabel="Why Travel With Us Section"
                  currentEyebrow={valuesCopy.eyebrow || `Why Travel With ${siteName}`}
                  currentHeading={valuesCopy.heading?.trim() || cp.aboutStoryTitle || ''}
                  currentSubheading={valuesCopy.subheading || ''}
                  syncAboutStoryTitle
                />
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold text-[#163326] font-serif mt-1.5">
                {interpolateSiteName(
                  valuesCopy.heading?.trim() || cp.aboutStoryTitle,
                  siteName
                )}
              </h2>
              {valuesCopy.subheading?.trim() && (
                <p className="mt-2 text-sm sm:text-base text-[#5A6760] max-w-xl">
                  {interpolateSiteName(valuesCopy.subheading, siteName)}
                </p>
              )}
            </div>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {cp.values.map((val, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-[#FAF7F2] border border-[#E6DDD0] p-6 space-y-3"
                >
                  <div className="h-10 w-10 rounded-xl bg-[#163326] text-[#E6B87A] flex items-center justify-center">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-bold text-[#163326] font-serif">{val.title}</h3>
                  <p className="text-sm text-[#4A5851] leading-relaxed">{val.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TOP RATED TOURS */}
      <LazySection>
        <Suspense fallback={null}>
          <TopRatedTours sourceTours={tours} />
        </Suspense>
      </LazySection>

      {/* VERIFIED GUEST REVIEWS */}
      <LazySection>
        <Suspense fallback={null}>
          <ReviewSlider />
        </Suspense>
      </LazySection>

      {/* TRAVEL JOURNAL */}
      <LazySection>
        <Suspense fallback={null}>
          <BlogSection />
        </Suspense>
      </LazySection>
    </div>
  );
}
