import {
  Booking,
  BookingModelType,
  SingleTandemPricing,
  SingleTandemTier,
  Tour,
  TourPackage,
} from '../types';

export const DEFAULT_SINGLE_TANDEM_TIERS: SingleTandemTier[] = [
  { minParticipants: 1, maxParticipants: 1, singlePrice: 50, tandemPrice: null },
  { minParticipants: 2, maxParticipants: 4, singlePrice: 45, tandemPrice: 35 },
  { minParticipants: 5, maxParticipants: 10, singlePrice: 40, tandemPrice: 30 },
  { minParticipants: 11, maxParticipants: 99, singlePrice: 35, tandemPrice: 25 },
];

export const DEFAULT_SINGLE_TANDEM_PRICING: SingleTandemPricing = {
  singleEnabled: true,
  singleLabel: 'Single',
  singleDescription: '1 person per ride',
  singlePrice: 35,
  singleMaxQty: 30,
  tandemEnabled: true,
  tandemLabel: 'Tandem',
  tandemDescription: '2 persons per ride',
  tandemPrice: 25,
  tandemMaxQty: 30,
  tiers: DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t })),
};

export function formatPersonRangeLabel(min: number, max: number): string {
  const safeMin = Math.max(1, Math.floor(Number(min) || 1));
  const safeMax = Math.max(safeMin, Math.floor(Number(max) || safeMin));
  if (safeMax >= 99) return `${safeMin}+`;
  if (safeMin === safeMax) return `${safeMin}`;
  return `${safeMin}–${safeMax}`;
}

function sanitizeNullablePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

export function normalizeSingleTandemPricing(
  config?: Partial<SingleTandemPricing> | null
): SingleTandemPricing {
  const singleEnabled = config?.singleEnabled !== false;
  const tandemEnabled = config?.tandemEnabled !== false;

  let tiers: SingleTandemTier[];

  if (Array.isArray(config?.tiers) && config.tiers.length > 0) {
    tiers = config.tiers
      .map((t) => {
        const minParticipants = Math.max(1, Math.floor(Number(t.minParticipants) || 1));
        const maxParticipants = Math.max(
          minParticipants,
          Math.floor(Number(t.maxParticipants) || minParticipants)
        );
        return {
          minParticipants,
          maxParticipants,
          singlePrice: sanitizeNullablePrice(t.singlePrice),
          tandemPrice: sanitizeNullablePrice(t.tandemPrice),
        };
      })
      .sort((a, b) => a.minParticipants - b.minParticipants);
  } else if (
    config &&
    (typeof config.singlePrice === 'number' || typeof config.tandemPrice === 'number')
  ) {
    // Legacy flat config fallback -> synthesize clean 2-tier table
    const legacySingle = sanitizeNullablePrice(config.singlePrice);
    const legacyTandem = sanitizeNullablePrice(config.tandemPrice);
    tiers = [
      {
        minParticipants: 1,
        maxParticipants: 1,
        singlePrice: legacySingle ?? 50,
        tandemPrice: null,
      },
      {
        minParticipants: 2,
        maxParticipants: 99,
        singlePrice: legacySingle ?? 45,
        tandemPrice: legacyTandem ?? 35,
      },
    ];
  } else {
    tiers = DEFAULT_SINGLE_TANDEM_TIERS.map((t) => ({ ...t }));
  }

  const singlePrices = tiers
    .map((t) => t.singlePrice)
    .filter((p): p is number => typeof p === 'number' && p > 0);
  const tandemPrices = tiers
    .map((t) => t.tandemPrice)
    .filter((p): p is number => typeof p === 'number' && p > 0);

  const lowestSingle =
    singlePrices.length > 0
      ? Math.min(...singlePrices)
      : Math.max(0, Number(config?.singlePrice ?? 0) || 0);
  const lowestTandem =
    tandemPrices.length > 0
      ? Math.min(...tandemPrices)
      : Math.max(0, Number(config?.tandemPrice ?? 0) || 0);

  return {
    singleEnabled,
    singleLabel: (config?.singleLabel || '').trim() || 'Single',
    singleDescription: (config?.singleDescription || '').trim() || '1 person per ride',
    singlePrice: lowestSingle,
    singleMaxQty: Math.max(1, Number(config?.singleMaxQty ?? 30) || 30),
    tandemEnabled,
    tandemLabel: (config?.tandemLabel || '').trim() || 'Tandem',
    tandemDescription: (config?.tandemDescription || '').trim() || '2 persons per ride',
    tandemPrice: lowestTandem,
    tandemMaxQty: Math.max(1, Number(config?.tandemMaxQty ?? 30) || 30),
    tiers,
  };
}

export function resolvePackageBookingModel(
  pkg?: TourPackage | null,
  tour?: Pick<Tour, 'bookingModel'> | null
): BookingModelType {
  const model = pkg?.bookingModel || tour?.bookingModel || 'tiered';
  if (model === 'single_tandem' || model === 'both' || model === 'tiered') {
    return model;
  }
  return 'tiered';
}

export function getDefaultActiveBookingModel(
  pkg?: TourPackage | null,
  tour?: Pick<Tour, 'bookingModel'> | null
): 'tiered' | 'single_tandem' {
  const model = resolvePackageBookingModel(pkg, tour);
  return model === 'single_tandem' ? 'single_tandem' : 'tiered';
}

export function findMatchingSingleTandemTier(
  tiers: SingleTandemTier[],
  totalPersons: number
): { tier: SingleTandemTier | null; index: number } {
  if (!tiers || tiers.length === 0) return { tier: null, index: -1 };
  const sorted = [...tiers].sort((a, b) => a.minParticipants - b.minParticipants);
  const count = Math.max(1, Math.floor(totalPersons || 1));

  const exactIdx = sorted.findIndex(
    (t) => count >= t.minParticipants && count <= t.maxParticipants
  );
  if (exactIdx >= 0) {
    return { tier: sorted[exactIdx], index: exactIdx };
  }

  if (count < sorted[0].minParticipants) {
    return { tier: sorted[0], index: 0 };
  }

  return { tier: sorted[sorted.length - 1], index: sorted.length - 1 };
}

export function calculateSingleTandemBreakdown(
  config: SingleTandemPricing | undefined | null,
  singleCount: number,
  tandemCount: number
) {
  const normalized = normalizeSingleTandemPricing(config);
  const tiers = normalized.tiers || DEFAULT_SINGLE_TANDEM_TIERS;

  const safeSingle = normalized.singleEnabled ? Math.max(0, Math.floor(singleCount || 0)) : 0;
  const safeTandem = normalized.tandemEnabled ? Math.max(0, Math.floor(tandemCount || 0)) : 0;

  const singlePersons = safeSingle;
  const tandemPersons = safeTandem * 2;
  const totalTravelers = singlePersons + tandemPersons;
  const totalUnits = safeSingle + safeTandem;

  // Determine the active tier from total persons (or preview tier 0 when 0 selected)
  const { tier: matchedTier, index: matchedTierIndex } =
    totalTravelers > 0
      ? findMatchingSingleTandemTier(tiers, totalTravelers)
      : { tier: null, index: -1 };

  // Fallback helper for finding nearest valid rate if matched tier has null for that column
  const findNearestValidRate = (field: 'singlePrice' | 'tandemPrice', targetPax: number): number => {
    const validTiers = tiers.filter((t) => typeof t[field] === 'number' && (t[field] as number) > 0);
    if (validTiers.length === 0) {
      return field === 'singlePrice' ? normalized.singlePrice : normalized.tandemPrice;
    }
    const exact = validTiers.find(
      (t) => targetPax >= t.minParticipants && targetPax <= t.maxParticipants
    );
    if (exact && exact[field] !== null) return exact[field] as number;
    if (targetPax < validTiers[0].minParticipants) return validTiers[0][field] as number;
    return validTiers[validTiers.length - 1][field] as number;
  };

  const appliedSingleRate =
    matchedTier && matchedTier.singlePrice !== null
      ? matchedTier.singlePrice
      : findNearestValidRate('singlePrice', Math.max(1, totalTravelers));

  // For tandem, if user has 0 tandems and 1 total traveler, display the first valid tandem tier (e.g. 2-4) as preview
  const appliedTandemRate =
    matchedTier && matchedTier.tandemPrice !== null
      ? matchedTier.tandemPrice
      : findNearestValidRate('tandemPrice', Math.max(2, totalTravelers));

  const singleSubtotal = singlePersons * appliedSingleRate;
  const tandemSubtotal = tandemPersons * appliedTandemRate;
  const total = singleSubtotal + tandemSubtotal;

  const matchedTierLabel = matchedTier
    ? formatPersonRangeLabel(matchedTier.minParticipants, matchedTier.maxParticipants)
    : null;

  return {
    config: normalized,
    tiers,
    singleCount: safeSingle,
    tandemCount: safeTandem,
    singlePersons,
    tandemPersons,
    appliedSingleRate,
    appliedTandemRate,
    matchedTier,
    matchedTierIndex,
    matchedTierLabel,
    singleSubtotal,
    tandemSubtotal,
    total,
    totalTravelers,
    totalUnits,
  };
}

export function getSingleTandemStartingRates(pkg?: TourPackage | null): {
  lowestSingle: number | null;
  lowestTandem: number | null;
  tiers: SingleTandemTier[];
  config: SingleTandemPricing;
} {
  const cfg = normalizeSingleTandemPricing(pkg?.singleTandem);
  const tiers = cfg.tiers || [];

  const singlePrices = cfg.singleEnabled
    ? tiers.map((t) => t.singlePrice).filter((p): p is number => typeof p === 'number' && p > 0)
    : [];
  const tandemPrices = cfg.tandemEnabled
    ? tiers.map((t) => t.tandemPrice).filter((p): p is number => typeof p === 'number' && p > 0)
    : [];

  return {
    lowestSingle: singlePrices.length > 0 ? Math.min(...singlePrices) : null,
    lowestTandem: tandemPrices.length > 0 ? Math.min(...tandemPrices) : null,
    tiers,
    config: cfg,
  };
}

export function getLowestSingleTandemPrice(
  pkg?: TourPackage | null,
  fallbackPrice = 0
): { price: number; unitLabel: string } {
  const { lowestSingle, lowestTandem } = getSingleTandemStartingRates(pkg);
  const candidates: number[] = [];

  if (lowestSingle !== null && lowestSingle > 0) candidates.push(lowestSingle);
  if (lowestTandem !== null && lowestTandem > 0) candidates.push(lowestTandem);

  if (candidates.length === 0) {
    return { price: fallbackPrice, unitLabel: '/ person' };
  }

  return {
    price: Math.min(...candidates),
    unitLabel: '/ person',
  };
}

export function getPackageValidPrices(
  pkg?: TourPackage | null,
  tour?: Pick<Tour, 'bookingModel'> | null
): number[] {
  if (!pkg) return [];
  const model = resolvePackageBookingModel(pkg, tour);

  const tierPrices = (pkg.tiers || [])
    .map((t) => Number(t.adultPrice) || 0)
    .filter((n) => Number.isFinite(n) && n > 0);

  const stRates = getSingleTandemStartingRates(pkg);
  const stPrices: number[] = [];
  if (stRates.config.singleEnabled) {
    for (const t of stRates.tiers) {
      if (typeof t.singlePrice === 'number' && Number.isFinite(t.singlePrice) && t.singlePrice > 0) {
        stPrices.push(t.singlePrice);
      }
    }
    if (stPrices.length === 0 && stRates.lowestSingle && stRates.lowestSingle > 0) {
      stPrices.push(stRates.lowestSingle);
    }
  }
  if (stRates.config.tandemEnabled) {
    for (const t of stRates.tiers) {
      if (typeof t.tandemPrice === 'number' && Number.isFinite(t.tandemPrice) && t.tandemPrice > 0) {
        stPrices.push(t.tandemPrice);
      }
    }
    if (stPrices.length === 0 && stRates.lowestTandem && stRates.lowestTandem > 0) {
      stPrices.push(stRates.lowestTandem);
    }
  }

  if (model === 'single_tandem') {
    return stPrices.length > 0 ? stPrices : tierPrices;
  }
  if (model === 'both') {
    return [...tierPrices, ...stPrices];
  }
  return tierPrices.length > 0 ? tierPrices : stPrices;
}

export function getPackageStartingPriceInfo(
  pkg: TourPackage,
  fallbackPrice: number,
  tour?: Pick<Tour, 'bookingModel'> | null
): { price: number; originalPrice: number; unitLabel: string } {
  const validPrices = getPackageValidPrices(pkg, tour);
  if (validPrices.length === 0) {
    return {
      price: fallbackPrice,
      originalPrice: 0,
      unitLabel: '/ person',
    };
  }
  const lowest = Math.min(...validPrices);
  const highest = Math.max(...validPrices);
  return {
    price: lowest,
    originalPrice: highest > lowest ? highest : 0,
    unitLabel: '/ person',
  };
}

export interface CheapestPackagePricingResult {
  cheapestPackage: TourPackage | null;
  cheapestPackageIndex: number;
  cheapestPrice: number;
  highestPriceInCheapestPackage: number;
  displayPrice: number;
  discountInfoPrice: number;
}

export function getCheapestPackagePricing(
  packages?: TourPackage[] | null,
  tourBookingModel?: BookingModelType | null
): CheapestPackagePricingResult {
  const list = Array.isArray(packages) ? packages : [];
  let bestPkg: TourPackage | null = null;
  let bestIdx = -1;
  let bestLowest = Infinity;
  let bestHighest = 0;

  list.forEach((pkg, idx) => {
    const prices = getPackageValidPrices(pkg, {
      bookingModel: tourBookingModel || 'tiered',
    });
    if (prices.length === 0) return;
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    if (low > 0 && (low < bestLowest || (low === bestLowest && high < bestHighest))) {
      bestLowest = low;
      bestHighest = high;
      bestPkg = pkg;
      bestIdx = idx;
    }
  });

  if (!bestPkg || !Number.isFinite(bestLowest) || bestLowest <= 0) {
    return {
      cheapestPackage: null,
      cheapestPackageIndex: -1,
      cheapestPrice: 0,
      highestPriceInCheapestPackage: 0,
      displayPrice: 0,
      discountInfoPrice: 0,
    };
  }

  return {
    cheapestPackage: bestPkg,
    cheapestPackageIndex: bestIdx,
    cheapestPrice: bestLowest,
    highestPriceInCheapestPackage: bestHighest,
    displayPrice: bestLowest,
    discountInfoPrice: bestHighest > bestLowest ? bestHighest : 0,
  };
}

export interface TourStartingPriceSummary {
  price: number;
  originalPrice: number;
  hasDiscount: boolean;
  discountPercent: number;
  unitLabel: string;
  cheapestPackage: TourPackage | null;
  cheapestPackageIndex: number;
}

export function getTourStartingPriceInfo(
  tour?: Partial<Pick<Tour, 'packages' | 'bookingModel' | 'regularPrice' | 'discountPrice'>> | null
): TourStartingPriceSummary {
  const pkgResult = getCheapestPackagePricing(tour?.packages, tour?.bookingModel);
  const rawRegular = Math.max(0, Number(tour?.regularPrice) || 0);
  const rawDiscount = Math.max(0, Number(tour?.discountPrice) || 0);

  let price = 0;
  let originalPrice = 0;

  if (pkgResult.cheapestPrice > 0) {
    // Always display the cheapest price from the cheapest package
    price = pkgResult.cheapestPrice;
    if (rawDiscount > 0) {
      if (rawDiscount > price) {
        originalPrice = rawDiscount;
      } else if (rawRegular > price) {
        originalPrice = rawRegular;
      }
    }
  } else {
    const positiveFallbacks = [rawRegular, rawDiscount].filter((n) => n > 0);
    if (positiveFallbacks.length > 0) {
      price = Math.min(...positiveFallbacks);
      const maxFallback = Math.max(...positiveFallbacks);
      if (positiveFallbacks.length > 1 && maxFallback > price) {
        originalPrice = maxFallback;
      }
    }
  }

  const hasDiscount = originalPrice > price && price > 0;
  const discountPercent = hasDiscount
    ? Math.round(((originalPrice - price) / originalPrice) * 100)
    : 0;

  return {
    price,
    originalPrice,
    hasDiscount,
    discountPercent,
    unitLabel: '/ person',
    cheapestPackage: pkgResult.cheapestPackage,
    cheapestPackageIndex: pkgResult.cheapestPackageIndex,
  };
}

export function formatRideOptionsSummary(
  singleCount: number,
  tandemCount: number,
  singleLabel = 'Single',
  tandemLabel = 'Tandem'
): string {
  const parts: string[] = [];
  if (singleCount > 0) {
    parts.push(`${singleCount} ${singleLabel}`);
  }
  if (tandemCount > 0) {
    parts.push(`${tandemCount} ${tandemLabel}`);
  }
  return parts.join(' + ');
}

export function isSingleTandemBooking(booking?: Partial<Booking> | null): boolean {
  if (!booking) return false;
  if (booking.bookingModel === 'single_tandem') return true;
  const ro = booking.rideOptions;
  return Boolean(ro && ((ro.singleCount || 0) > 0 || (ro.tandemCount || 0) > 0));
}

export function formatBookingGuestsSummary(booking?: Partial<Booking> | null): string {
  if (!booking) return '0 Guests';
  if (isSingleTandemBooking(booking) && booking.rideOptions) {
    const sc = booking.rideOptions.singleCount || 0;
    const tc = booking.rideOptions.tandemCount || 0;
    const totalPax =
      sc + tc * 2 || (booking.participants?.adults || 0) + (booking.participants?.children || 0);
    const units = formatRideOptionsSummary(
      sc,
      tc,
      booking.rideOptions.singleLabel || 'Single',
      booking.rideOptions.tandemLabel || 'Tandem'
    );
    return units
      ? `${units} (${totalPax} ${totalPax === 1 ? 'Guest' : 'Guests'})`
      : `${totalPax} Guests`;
  }
  const adults = booking.participants?.adults || 0;
  const children = booking.participants?.children || 0;
  if (children > 0) {
    return `${adults} ${adults === 1 ? 'Adult' : 'Adults'}, ${children} ${
      children === 1 ? 'Child' : 'Children'
    }`;
  }
  return `${adults} ${adults === 1 ? 'Adult' : 'Adults'}`;
}
