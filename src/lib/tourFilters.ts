import { Category, LocationMeta, Tour, TourType } from '../types';

export type TourFormat = 'private' | 'group';

const normalizeText = (value?: string | null): string =>
  String(value || '')
    .trim()
    .toLowerCase();

/**
 * Extracts a clean, human-readable Destination / Location Zone name for a tour.
 * Priority: matched LocationMeta name -> explicit tour.locationZone -> primary zone from tour.location.
 */
export function resolveTourLocationZone(
  tour: Partial<Tour>,
  locations: LocationMeta[] = []
): string {
  if (tour.locationId && locations.length > 0) {
    const matched = locations.find((loc) => loc.id === tour.locationId);
    if (matched?.name?.trim()) return matched.name.trim();
  }
  if (tour.locationZone && tour.locationZone.trim()) {
    return tour.locationZone.trim();
  }
  const rawLocation = String(tour.location || '').trim();
  if (!rawLocation) return '';
  // e.g. "Ubud, Bali" -> "Ubud", "Nusa Penida, Bali, Indonesia" -> "Nusa Penida"
  const firstSegment = rawLocation.split(',')[0]?.trim();
  return firstSegment || rawLocation;
}

/**
 * Resolves a tour's format ('private' | 'group').
 * Uses explicit tour.tourFormat first, then infers cleanly from tourType / packages / title for legacy tours.
 */
export function resolveTourFormat(
  tour: Partial<Tour>,
  tourTypes: TourType[] = []
): TourFormat {
  if (tour.tourFormat === 'private' || tour.tourFormat === 'group') {
    return tour.tourFormat;
  }

  const matchedType = tour.tourTypeId
    ? tourTypes.find((tt) => tt.id === tour.tourTypeId)?.name || ''
    : '';
  const legacyType = String((tour as any)?.tourType || '');
  const typeSignals = `${matchedType} ${legacyType}`.toLowerCase();

  if (/\b(group|shared|join[\s-]?in|small[\s-]?group|open[\s-]?trip)\b/.test(typeSignals)) {
    return 'group';
  }
  if (/\bprivate\b/.test(typeSignals)) {
    return 'private';
  }

  // Check packages transferMode if available
  const pkgs = Array.isArray(tour.packages) ? tour.packages : [];
  if (pkgs.length > 0) {
    const hasPrivate = pkgs.some((p) => p?.transferMode === 'private_transfer');
    const hasShared = pkgs.some((p) => p?.transferMode === 'shared_transfer');
    if (hasShared && !hasPrivate) return 'group';
    if (hasPrivate && !hasShared) return 'private';
  }

  // Fallback to title keywords
  const titleText = String(tour.title || '').toLowerCase();
  if (/\b(group\s+tour|shared\s+tour|join[\s-]?in|small[\s-]?group|open\s+trip)\b/.test(titleText)) {
    return 'group';
  }

  return 'private';
}

export function getTourFormatLabel(format: TourFormat): string {
  return format === 'group' ? 'Group Tour' : 'Private';
}

/**
 * Resolves a tour's Category display name.
 */
export function resolveTourCategoryName(
  tour: Partial<Tour>,
  categories: Category[] = []
): string {
  if (tour.categoryId && categories.length > 0) {
    const matched = categories.find((c) => c.id === tour.categoryId);
    if (matched?.name?.trim()) return matched.name.trim();
  }
  const legacyCategory = String((tour as any)?.category || (tour as any)?.activity || '').trim();
  return legacyCategory;
}

/**
 * Checks whether a tour belongs to a selected Category (ID or name).
 */
export function matchesTourCategory(
  tour: Partial<Tour>,
  selectedCategory: string,
  categories: Category[] = []
): boolean {
  if (!selectedCategory || selectedCategory === 'all' || selectedCategory === 'All') return true;
  if (tour.categoryId === selectedCategory) return true;

  const selectedNorm = normalizeText(selectedCategory);
  const matchedCat = categories.find(
    (c) => c.id === selectedCategory || normalizeText(c.name) === selectedNorm
  );
  if (matchedCat && tour.categoryId === matchedCat.id) return true;

  const categoryIds = Array.isArray((tour as any)?.categoryIds) ? (tour as any).categoryIds : [];
  if (categoryIds.includes(selectedCategory) || (matchedCat && categoryIds.includes(matchedCat.id))) {
    return true;
  }

  const targetName = normalizeText(matchedCat?.name || selectedCategory);
  const tourCatName = normalizeText(resolveTourCategoryName(tour, categories));
  if (tourCatName && tourCatName === targetName) return true;

  const legacyCats = Array.isArray((tour as any)?.categories) ? (tour as any).categories : [];
  if (legacyCats.some((c: unknown) => normalizeText(String(c)) === targetName)) return true;

  return false;
}

/**
 * Checks whether a tour belongs to a selected Destination / Location Zone (ID or name).
 */
export function matchesTourLocationZone(
  tour: Partial<Tour>,
  selectedZone: string,
  locations: LocationMeta[] = []
): boolean {
  if (!selectedZone || selectedZone === 'all' || selectedZone === 'All') return true;
  if (tour.locationId === selectedZone) return true;

  const selectedNorm = normalizeText(selectedZone);
  const matchedLoc = locations.find(
    (loc) => loc.id === selectedZone || normalizeText(loc.name) === selectedNorm
  );
  if (matchedLoc && tour.locationId === matchedLoc.id) return true;

  const targetZoneName = normalizeText(matchedLoc?.name || selectedZone);
  if (!targetZoneName) return false;

  const tourZone = normalizeText(resolveTourLocationZone(tour, locations));
  if (tourZone === targetZoneName) return true;

  const fullLoc = normalizeText(tour.location);
  if (fullLoc && (fullLoc === targetZoneName || fullLoc.includes(targetZoneName))) {
    return true;
  }

  return false;
}

/**
 * Builds normalized list of Location Zone filter options combining Admin LocationMeta and distinct tour zones.
 */
export function buildLocationZoneOptions(
  locations: LocationMeta[],
  tours: Tour[]
): LocationMeta[] {
  const result: LocationMeta[] = [];
  const seenNames = new Set<string>();

  for (const loc of locations) {
    const cleanName = loc.name?.trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    result.push({ id: loc.id, name: cleanName });
  }

  for (const tour of tours) {
    const zone = resolveTourLocationZone(tour, locations);
    if (!zone) continue;
    const key = zone.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    result.push({ id: `zone:${zone}`, name: zone });
  }

  return result;
}

/**
 * Builds normalized list of Category filter options combining Admin Categories and distinct tour category strings.
 */
export function buildCategoryOptions(
  categories: Category[],
  tours: Tour[]
): Category[] {
  const result: Category[] = [];
  const seenNames = new Set<string>();

  for (const cat of categories) {
    const cleanName = cat.name?.trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    result.push(cat);
  }

  for (const tour of tours) {
    const catName = resolveTourCategoryName(tour, categories);
    if (!catName) continue;
    const key = catName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    result.push({ id: `cat:${catName}`, name: catName });
  }

  return result;
}
