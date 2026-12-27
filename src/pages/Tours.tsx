import { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useParams } from 'react-router-dom';
import { collection, onSnapshot, query, where, orderBy, db } from '../lib/convexDb';
import { Category, LocationMeta, Tour, TourType } from '../types';
import TourCard from '../components/TourCard';
import {
  Search,
  SlidersHorizontal,
  X,
  Compass,
  Grid,
  List as ListIcon,
  MapPin,
  Users,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { Helmet } from 'react-helmet-async';
import { useCurrency } from '../lib/CurrencyContext';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { getTourStartingPriceInfo } from '../lib/pricingUtils';
import { resolveTourReviewStat, useAllReviewStats } from '../lib/reviewStats';
import {
  buildCategoryOptions,
  buildLocationZoneOptions,
  getTourFormatLabel,
  matchesTourCategory,
  matchesTourLocationZone,
  resolveTourCategoryName,
  resolveTourFormat,
  resolveTourLocationZone,
} from '../lib/tourFilters';

export default function Tours() {
  const { settings } = useSettings();
  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const { region } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tours, setTours] = useState<Tour[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const reviewStats = useAllReviewStats();

  const parseTypeParam = (raw: string | null): 'all' | 'private' | 'group' => {
    const norm = (raw || '').trim().toLowerCase();
    if (norm === 'private') return 'private';
    if (norm === 'group' || norm === 'group tour') return 'group';
    return 'all';
  };

  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [selectedCategory, setSelectedCategory] = useState(
    searchParams.get('category') || searchParams.get('activity') || 'All'
  );
  const [selectedLocation, setSelectedLocation] = useState(
    region
      ? region.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
      : searchParams.get('zone') || searchParams.get('location') || 'All'
  );
  const [selectedFormat, setSelectedFormat] = useState<'all' | 'private' | 'group'>(() =>
    parseTypeParam(searchParams.get('type'))
  );
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 500]);
  const [sortBy, setSortBy] = useState<'featured' | 'price-low' | 'price-high' | 'rating'>('featured');
  const { formatPrice } = useCurrency();

  const [rawCategories, setRawCategories] = useState<Category[]>([]);
  const [rawLocations, setRawLocations] = useState<LocationMeta[]>([]);
  const [tourTypes, setTourTypes] = useState<TourType[]>([]);

  useEffect(() => {
    const q = query(collection(db, 'tours'), where('status', 'in', ['published', 'active']));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetchedTours = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data(),
        })) as Tour[];
        setTours(fetchedTours);
        setLoading(false);
      },
      (error) => {
        console.error('Error fetching tours:', error);
        setLoading(false);
      }
    );

    const unsubCat = onSnapshot(query(collection(db, 'categories'), orderBy('name')), (snap) => {
      setRawCategories(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as Category))
          .filter((c) => Boolean(c.name))
      );
    });

    const unsubLoc = onSnapshot(query(collection(db, 'locationMeta'), orderBy('name')), (snap) => {
      setRawLocations(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as LocationMeta))
          .filter((l) => Boolean(l.name))
      );
    });

    const unsubTypes = onSnapshot(query(collection(db, 'tourTypes'), orderBy('name')), (snap) => {
      setTourTypes(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as TourType))
          .filter((t) => Boolean(t.name))
      );
    });

    return () => {
      unsubscribe();
      unsubCat();
      unsubLoc();
      unsubTypes();
    };
  }, []);

  useEffect(() => {
    const searchParam = searchParams.get('search') || '';
    const catParam = searchParams.get('category') || searchParams.get('activity') || 'All';
    const locParam = region
      ? region.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
      : searchParams.get('zone') || searchParams.get('location') || 'All';
    const typeParam = parseTypeParam(searchParams.get('type'));

    if (searchParam !== searchQuery) setSearchQuery(searchParam);
    if (catParam !== selectedCategory) setSelectedCategory(catParam);
    if (locParam !== selectedLocation) setSelectedLocation(locParam);
    if (typeParam !== selectedFormat) setSelectedFormat(typeParam);
  }, [searchParams, region]);

  const categoryOptions = useMemo(
    () => buildCategoryOptions(rawCategories, tours),
    [rawCategories, tours]
  );

  const locationOptions = useMemo(
    () => buildLocationZoneOptions(rawLocations, tours),
    [rawLocations, tours]
  );

  const selectedCategoryLabel = useMemo(() => {
    if (selectedCategory === 'All') return 'All';
    const cleanTarget = selectedCategory.startsWith('cat:')
      ? selectedCategory.slice(4)
      : selectedCategory;
    const found = categoryOptions.find(
      (c) =>
        c.id === selectedCategory ||
        c.id === cleanTarget ||
        c.name.toLowerCase() === cleanTarget.toLowerCase()
    );
    return found?.name || cleanTarget;
  }, [selectedCategory, categoryOptions]);

  const selectedLocationLabel = useMemo(() => {
    if (selectedLocation === 'All') return 'All';
    const cleanTarget = selectedLocation.startsWith('zone:')
      ? selectedLocation.slice(5)
      : selectedLocation;
    const found = locationOptions.find(
      (l) =>
        l.id === selectedLocation ||
        l.id === cleanTarget ||
        l.name.toLowerCase() === cleanTarget.toLowerCase()
    );
    return found?.name || cleanTarget;
  }, [selectedLocation, locationOptions]);

  const filteredTours = useMemo(() => {
    return tours
      .filter((tour) => {
        const q = searchQuery.trim().toLowerCase();
        const resolvedCategoryName = resolveTourCategoryName(tour, rawCategories);
        const resolvedZoneName = resolveTourLocationZone(tour, rawLocations);
        const resolvedFormat = resolveTourFormat(tour, tourTypes);

        const matchesSearch =
          !q ||
          (tour.title || '').toLowerCase().includes(q) ||
          (tour.description || '').toLowerCase().includes(q) ||
          (tour.location || '').toLowerCase().includes(q) ||
          resolvedZoneName.toLowerCase().includes(q) ||
          resolvedCategoryName.toLowerCase().includes(q);

        const cleanCategoryTarget = selectedCategory.startsWith('cat:')
          ? selectedCategory.slice(4)
          : selectedCategory;
        const matchesCategory =
          selectedCategory === 'All' ||
          matchesTourCategory(tour, cleanCategoryTarget, rawCategories) ||
          (tour.tourTypeId || '').toLowerCase() === cleanCategoryTarget.toLowerCase();

        const cleanZoneTarget = selectedLocation.startsWith('zone:')
          ? selectedLocation.slice(5)
          : selectedLocation;
        const matchesLocation =
          selectedLocation === 'All' ||
          matchesTourLocationZone(tour, cleanZoneTarget, rawLocations);

        const matchesFormat =
          selectedFormat === 'all' || resolvedFormat === selectedFormat;

        const price = getTourStartingPriceInfo(tour).price;
        const matchesPrice = price >= priceRange[0] && price <= priceRange[1];

        return matchesSearch && matchesCategory && matchesLocation && matchesFormat && matchesPrice;
      })
      .sort((a, b) => {
        if (sortBy === 'price-low') {
          return getTourStartingPriceInfo(a).price - getTourStartingPriceInfo(b).price;
        }
        if (sortBy === 'price-high') {
          return getTourStartingPriceInfo(b).price - getTourStartingPriceInfo(a).price;
        }
        if (sortBy === 'rating') {
          const statA = resolveTourReviewStat(reviewStats, a);
          const statB = resolveTourReviewStat(reviewStats, b);
          if (statB.rating !== statA.rating) return statB.rating - statA.rating;
          return statB.count - statA.count;
        }
        const popDiff = (b.isPopular ? 1 : 0) - (a.isPopular ? 1 : 0);
        if (popDiff !== 0) return popDiff;
        const aTime = (a.createdAt as any)?.seconds || 0;
        const bTime = (b.createdAt as any)?.seconds || 0;
        return bTime - aTime;
      });
  }, [
    tours,
    searchQuery,
    selectedCategory,
    selectedLocation,
    selectedFormat,
    priceRange,
    sortBy,
    reviewStats,
    rawCategories,
    rawLocations,
    tourTypes,
  ]);

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) +
    (selectedCategory !== 'All' ? 1 : 0) +
    (selectedLocation !== 'All' ? 1 : 0) +
    (selectedFormat !== 'all' ? 1 : 0) +
    (priceRange[1] < 500 ? 1 : 0);

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
    setSelectedLocation('All');
    setSelectedFormat('all');
    setPriceRange([0, 500]);
    setSearchParams({});
  };

  const pageTitle =
    selectedLocation !== 'All'
      ? `${selectedLocationLabel} Tours & Experiences`
      : 'Curated Bali Experiences';

  const filterPanelContent = (
    <div className="space-y-6">
      {/* Search */}
      <div className="space-y-2">
        <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5A6760] block">
          Search
        </label>
        <div className="relative">
          <Search className="h-4 w-4 text-[#7B8780] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Waterfall, temple, volcano..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] pl-9 pr-8 py-2.5 text-sm text-[#15231C] placeholder:text-[#7B8780] focus:border-[#163326] focus:bg-white focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7B8780] hover:text-[#15231C]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Tour Format: Private | Group Tour */}
      <div className="space-y-2.5 pt-5 border-t border-[#EFE8DC]">
        <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5A6760] flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 text-[var(--theme-primary,#B86B1E)]" /> Tour Type
        </label>
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'private', label: 'Private' },
              { id: 'group', label: 'Group Tour' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSelectedFormat(opt.id)}
              className={cn(
                'py-2 px-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap',
                selectedFormat === opt.id
                  ? 'bg-[#163326] text-[#FAF7F2] shadow-xs'
                  : 'text-[#3C4B43] hover:text-[#163326]'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Destination / Location Zone Filter */}
      <div className="space-y-2 pt-5 border-t border-[#EFE8DC]">
        <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5A6760] flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-[var(--theme-primary,#B86B1E)]" /> Destination / Location Zone
        </label>
        <select
          value={selectedLocation}
          onChange={(e) => setSelectedLocation(e.target.value)}
          className="w-full rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2.5 text-sm font-medium text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none"
        >
          <option value="All">All Location Zones</option>
          {locationOptions.map((loc) => (
            <option key={loc.id} value={loc.name}>
              {loc.name}
            </option>
          ))}
        </select>
      </div>

      {/* Category */}
      <div className="space-y-2.5 pt-5 border-t border-[#EFE8DC]">
        <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5A6760] block">
          Category
        </label>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className={cn(
              'w-full text-left px-3 py-2 rounded-[8px] text-sm font-medium transition-colors flex items-center justify-between',
              selectedCategory === 'All'
                ? 'bg-[#163326] text-[#FAF7F2] font-semibold'
                : 'text-[#3C4B43] hover:bg-[#FAF7F2] hover:text-[#163326]'
            )}
          >
            <span className="truncate">All Categories</span>
          </button>
          {categoryOptions.map((cat) => {
            const active =
              selectedCategory === cat.id ||
              selectedCategory.toLowerCase() === cat.name.toLowerCase();
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.name)}
                className={cn(
                  'w-full text-left px-3 py-2 rounded-[8px] text-sm font-medium transition-colors flex items-center justify-between',
                  active
                    ? 'bg-[#163326] text-[#FAF7F2] font-semibold'
                    : 'text-[#3C4B43] hover:bg-[#FAF7F2] hover:text-[#163326]'
                )}
              >
                <span className="truncate">{cat.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Price Ceiling */}
      <div className="space-y-3 pt-5 border-t border-[#EFE8DC]">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5A6760]">
            Max Price
          </label>
          <span className="text-xs font-bold text-[#163326] tabular-nums">
            Up to {formatPrice(priceRange[1])}
          </span>
        </div>
        <input
          type="range"
          min="0"
          max="500"
          step="10"
          value={priceRange[1]}
          onChange={(e) => setPriceRange([0, parseInt(e.target.value, 10)])}
          className="w-full accent-[#163326] cursor-pointer"
        />
        <div className="flex justify-between text-[11px] text-[#7B8780] tabular-nums">
          <span>{formatPrice(0)}</span>
          <span>{formatPrice(500)}+</span>
        </div>
      </div>

      {activeFilterCount > 0 && (
        <button
          type="button"
          onClick={clearFilters}
          className="w-full py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#163326] hover:border-[#163326] transition-colors"
        >
          Reset Filters ({activeFilterCount})
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#15231C] pb-24">
      <Helmet>
        <title>
          {pageTitle} | {siteName}
        </title>
        <meta
          name="description"
          content={`Explore curated private & group Bali tours, sunrise treks, cultural day trips, and local experiences with ${siteName}.`}
        />
      </Helmet>

      {/* Editorial Header */}
      <section className="border-b border-[#E6DDD0] bg-[#F3EDE2]/60 pt-10 pb-10 sm:pt-14 sm:pb-12">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--theme-primary,#B86B1E)]">
              Private &amp; Group Experiences · Transparent Tier Pricing
            </p>
            <h1
              className="text-3xl sm:text-5xl font-serif font-semibold text-[#163326] tracking-tight leading-[1.1]"
              style={{ textWrap: 'balance' }}
            >
              {pageTitle}
            </h1>
            <p className="text-sm sm:text-base text-[#5A6760] leading-relaxed max-w-2xl">
              Handcrafted day trips, volcanic sunrises, and cultural routes led by experienced Balinese guides.
            </p>
          </div>
        </div>
      </section>

      {/* Main Layout */}
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-10">
        <div className="flex flex-col lg:flex-row gap-8 items-start">
          {/* Desktop Sidebar Filters */}
          <aside className="hidden lg:block w-72 shrink-0 sticky top-24">
            <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-5">
              <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#EFE8DC]">
                <h2 className="text-base font-serif font-semibold text-[#163326] flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[var(--theme-primary,#B86B1E)]" />
                  Filter Tours
                </h2>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-xs font-semibold text-[var(--theme-primary,#B86B1E)] hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              {filterPanelContent}
            </div>
          </aside>

          {/* Results Column */}
          <div className="flex-1 min-w-0 w-full space-y-5">
            {/* Quick Mobile & Desktop Filter Strip (Category, Zone, Type) */}
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
              {(
                [
                  { id: 'all', label: 'All Types' },
                  { id: 'private', label: 'Private' },
                  { id: 'group', label: 'Group Tour' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setSelectedFormat(fmt.id)}
                  className={cn(
                    'px-3.5 py-2 rounded-[8px] text-xs font-semibold border transition-colors whitespace-nowrap shrink-0',
                    selectedFormat === fmt.id
                      ? 'bg-[#163326] text-white border-[#163326]'
                      : 'bg-white text-[#3C4B43] border-[#E6DDD0] hover:border-[#163326]'
                  )}
                >
                  {fmt.label}
                </button>
              ))}

              {locationOptions.length > 0 && (
                <select
                  value={selectedLocation}
                  onChange={(e) => setSelectedLocation(e.target.value)}
                  aria-label="Destination or Location Zone"
                  className="lg:hidden px-3 py-2 rounded-[8px] text-xs font-semibold border border-[#E6DDD0] bg-white text-[#15231C] shrink-0 focus:border-[#163326] focus:outline-none"
                >
                  <option value="All">All Zones</option>
                  {locationOptions.map((loc) => (
                    <option key={loc.id} value={loc.name}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              )}

              {categoryOptions.length > 0 && (
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  aria-label="Category"
                  className="lg:hidden px-3 py-2 rounded-[8px] text-xs font-semibold border border-[#E6DDD0] bg-white text-[#15231C] shrink-0 focus:border-[#163326] focus:outline-none"
                >
                  <option value="All">All Categories</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Toolbar */}
            <div className="bg-white rounded-[10px] border border-[#E6DDD0] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsMobileFilterOpen(true)}
                  className="lg:hidden inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#163326] whitespace-nowrap"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--theme-primary,#B86B1E)]" />
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </button>
                <p className="text-sm text-[#5A6760] tabular-nums">
                  <strong className="font-semibold text-[#163326]">{filteredTours.length}</strong>{' '}
                  {filteredTours.length === 1 ? 'experience' : 'experiences'}
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="hidden sm:inline-flex items-center rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-label="Grid view"
                    className={cn(
                      'p-2 rounded-[6px] transition-colors',
                      viewMode === 'grid'
                        ? 'bg-[#163326] text-white'
                        : 'text-[#5A6760] hover:text-[#163326]'
                    )}
                  >
                    <Grid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    aria-label="List view"
                    className={cn(
                      'p-2 rounded-[6px] transition-colors',
                      viewMode === 'list'
                        ? 'bg-[#163326] text-white'
                        : 'text-[#5A6760] hover:text-[#163326]'
                    )}
                  >
                    <ListIcon className="h-3.5 w-3.5" />
                  </button>
                </div>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  aria-label="Sort tours"
                  className="rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#15231C] focus:border-[#163326] focus:bg-white focus:outline-none cursor-pointer"
                >
                  <option value="featured">Featured</option>
                  <option value="price-low">Price: Low to High</option>
                  <option value="price-high">Price: High to Low</option>
                  <option value="rating">Top Rated</option>
                </select>
              </div>
            </div>

            {/* Active Filter Chips */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {selectedFormat !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedFormat('all')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[#15231C] font-medium hover:border-[#163326]"
                  >
                    Type: {getTourFormatLabel(selectedFormat)} <X className="h-3 w-3 text-[#7B8780]" />
                  </button>
                )}
                {selectedLocation !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setSelectedLocation('All')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[#15231C] font-medium hover:border-[#163326]"
                  >
                    Zone: {selectedLocationLabel} <X className="h-3 w-3 text-[#7B8780]" />
                  </button>
                )}
                {selectedCategory !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[#15231C] font-medium hover:border-[#163326]"
                  >
                    Category: {selectedCategoryLabel} <X className="h-3 w-3 text-[#7B8780]" />
                  </button>
                )}
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[#15231C] font-medium hover:border-[#163326]"
                  >
                    &ldquo;{searchQuery.trim()}&rdquo; <X className="h-3 w-3 text-[#7B8780]" />
                  </button>
                )}
                {priceRange[1] < 500 && (
                  <button
                    type="button"
                    onClick={() => setPriceRange([0, 500])}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] border border-[#E6DDD0] bg-white text-[#15231C] font-medium hover:border-[#163326]"
                  >
                    Max {formatPrice(priceRange[1])} <X className="h-3 w-3 text-[#7B8780]" />
                  </button>
                )}
              </div>
            )}

            {/* Tour Grid / List */}
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={n}
                    className="rounded-[10px] border border-[#E6DDD0] bg-white overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-[#EFE8DC]" />
                    <div className="p-5 space-y-3">
                      <div className="h-3 w-1/3 bg-[#EFE8DC] rounded" />
                      <div className="h-5 w-4/5 bg-[#EFE8DC] rounded" />
                      <div className="h-4 w-1/2 bg-[#F3EDE2] rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredTours.length > 0 ? (
              <div
                className={cn(
                  'grid gap-6',
                  viewMode === 'grid'
                    ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                    : 'grid-cols-1'
                )}
              >
                {filteredTours.map((tour, index) => (
                  <TourCard key={tour.id} tour={tour} index={index} viewMode={viewMode} />
                ))}
              </div>
            ) : (
              <div className="bg-white rounded-[10px] border border-[#E6DDD0] p-12 text-center space-y-3">
                <Compass className="h-10 w-10 text-[#9AA39E] mx-auto" />
                <h2 className="text-xl font-serif font-semibold text-[#163326]">
                  No experiences match your current filters
                </h2>
                <p className="text-sm text-[#5A6760] max-w-md mx-auto">
                  Try switching Category, Location Zone, Tour Type, or widening your price range.
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4433] transition-colors"
                >
                  Reset All Filters
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      <AnimatePresence>
        {isMobileFilterOpen && (
          <div className="fixed inset-0 z-[150] lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileFilterOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="absolute right-0 top-0 bottom-0 w-full max-w-sm bg-white border-l border-[#E6DDD0] flex flex-col"
            >
              <div className="px-5 py-4 border-b border-[#E6DDD0] flex items-center justify-between">
                <h2 className="text-lg font-serif font-semibold text-[#163326]">Filter Tours</h2>
                <button
                  type="button"
                  onClick={() => setIsMobileFilterOpen(false)}
                  aria-label="Close filters"
                  className="p-2 rounded-[8px] text-[#5A6760] hover:bg-[#FAF7F2]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5">{filterPanelContent}</div>
              <div className="p-4 border-t border-[#E6DDD0] bg-[#FAF7F2]">
                <button
                  type="button"
                  onClick={() => setIsMobileFilterOpen(false)}
                  className="w-full py-3 rounded-[8px] bg-[#163326] text-white text-sm font-semibold"
                >
                  Show {filteredTours.length}{' '}
                  {filteredTours.length === 1 ? 'Experience' : 'Experiences'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
