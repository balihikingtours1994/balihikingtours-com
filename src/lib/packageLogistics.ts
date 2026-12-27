import type {
  AddOn,
  AddOnCategory,
  ExtendedItineraryStop,
  PricingTier,
  Tour,
  TourPackage,
  TransferMode,
  TransportOption,
} from '../types';
import { safeHttpUrl } from './htmlSanitizer';

export const DEFAULT_PICKUP_COVERAGE =
  'Hotel, Villa, Guesthouse & Airport — Ubud, Canggu, Seminyak, Kuta, Legian, Sanur & Nusa Dua';

export const DEFAULT_BASE_VEHICLE_PRIVATE = 'Standard AC MPV (Avanza / Xenia)';
export const DEFAULT_BASE_VEHICLE_SHARED = 'Shared AC Shuttle Minibus';

export const DEFAULT_MULTI_TIERS: PricingTier[] = [
  { minParticipants: 1, maxParticipants: 1, adultPrice: 65, childPrice: 65 },
  { minParticipants: 2, maxParticipants: 3, adultPrice: 48, childPrice: 48 },
  { minParticipants: 4, maxParticipants: 5, adultPrice: 40, childPrice: 40 },
  { minParticipants: 6, maxParticipants: 99, adultPrice: 35, childPrice: 35 },
];

export const ADDON_CATEGORY_LABELS: Record<AddOnCategory, string> = {
  food: 'Food & Lunch',
  photo: 'Photo & Video',
  equipment: 'Equipment',
  experience: 'Experience',
  other: 'Extra',
};

export interface ParsedMeetingPoint {
  title: string;
  mapUrl: string;
}

export function parseMeetingPointField(
  raw?: string | null,
  explicitMapUrl?: string | null
): ParsedMeetingPoint {
  const safeRaw = (raw || '').trim();
  const safeExplicit = (explicitMapUrl || '').trim();
  const urlRegex = /(https?:\/\/[^\s]+)/i;
  const match = safeRaw.match(urlRegex);
  const extractedUrl = match ? match[0].trim() : '';
  const cleanedTitle = safeRaw
    .replace(urlRegex, '')
    .replace(/^[\s\-,.:;|]+|[\s\-,.:;|]+$/g, '')
    .trim();

  return {
    title: cleanedTitle,
    mapUrl: safeHttpUrl(safeExplicit || extractedUrl),
  };
}

export function resolvePackageTransferMode(
  pkg?: Partial<TourPackage> | null
): TransferMode {
  if (!pkg) return 'private_transfer';
  if (
    pkg.transferMode === 'meet_on_location' ||
    pkg.transferMode === 'shared_transfer' ||
    pkg.transferMode === 'private_transfer'
  ) {
    return pkg.transferMode;
  }

  const nameLower = (pkg.name || '').toLowerCase();
  if (pkg.meetingPointType === 'Pick up Location') {
    return 'private_transfer';
  }
  if (pkg.meetingPointType === 'Meeting Point') {
    if (
      nameLower.includes('shared') ||
      nameLower.includes('group') ||
      nameLower.includes('shuttle') ||
      nameLower.includes('join')
    ) {
      return 'shared_transfer';
    }
    return 'meet_on_location';
  }

  // Fallback inference from package name for legacy tours
  if (
    nameLower.includes('meet on') ||
    nameLower.includes('own transport') ||
    nameLower.includes('self arrival') ||
    nameLower.includes('ticket only') ||
    nameLower.includes('without transfer') ||
    nameLower.includes('no transfer')
  ) {
    return 'meet_on_location';
  }
  if (
    nameLower.includes('shared') ||
    nameLower.includes('group tour') ||
    nameLower.includes('shuttle') ||
    nameLower.includes('join')
  ) {
    return 'shared_transfer';
  }
  return 'private_transfer';
}

export interface PackageLogisticsInfo {
  transferMode: TransferMode;
  transferShortLabel: string;
  transferDetailLabel: string;
  ticketsIncluded?: boolean;
  ticketLabel: string | null;
  summaryParts: string[];
  requiresPickupAddress: boolean;
  meetingPointTitle: string;
  meetingPointMapUrl: string;
  pickupCoverage: string;
  baseVehicleLabel: string;
  allowTransportUpgrade: boolean;
  allowExtendedItinerary: boolean;
  allowAddOns: boolean;
}

export function getPackageLogisticsInfo(
  pkg?: Partial<TourPackage> | null,
  tour?: Partial<Pick<Tour, 'meetingPoint' | 'location' | 'locationMapUrl'>> | null
): PackageLogisticsInfo {
  const transferMode = resolvePackageTransferMode(pkg);
  const pkgMp = parseMeetingPointField(pkg?.meetingPoint, pkg?.meetingPointMapUrl);
  const tourMp = parseMeetingPointField(tour?.meetingPoint, tour?.locationMapUrl);

  const meetingPointTitle =
    pkgMp.title ||
    tourMp.title ||
    (tour?.location ? `${tour.location} Meeting Point` : 'Tour Basecamp Meeting Point');
  const meetingPointMapUrl =
    pkgMp.mapUrl ||
    tourMp.mapUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meetingPointTitle)}`;

  const pickupCoverage = (pkg?.pickupCoverage || '').trim() || DEFAULT_PICKUP_COVERAGE;
  const baseVehicleLabel =
    (pkg?.baseVehicleLabel || '').trim() ||
    (transferMode === 'shared_transfer'
      ? DEFAULT_BASE_VEHICLE_SHARED
      : DEFAULT_BASE_VEHICLE_PRIVATE);

  let transferShortLabel = 'Private Hotel & Villa Pickup';
  let transferDetailLabel = 'Door-to-door pickup from your hotel, villa, guesthouse, or airport';

  if (transferMode === 'meet_on_location') {
    transferShortLabel = 'Meet on Location (Own Transport)';
    transferDetailLabel = `Arrive directly at ${meetingPointTitle}`;
  } else if (transferMode === 'shared_transfer') {
    transferShortLabel = 'Shared Transfer · Meeting Point';
    transferDetailLabel = `Shared transfer departing from ${meetingPointTitle}`;
  }

  let ticketLabel: string | null = null;
  if (pkg?.ticketsIncluded === true) {
    ticketLabel = 'Entrance Tickets Included';
  } else if (pkg?.ticketsIncluded === false) {
    ticketLabel = 'Tickets Not Included (Pay on Site)';
  }

  const summaryParts: string[] = [transferShortLabel];
  if (ticketLabel) {
    summaryParts.push(ticketLabel);
  }

  const allowTransportUpgrade =
    typeof pkg?.allowTransportUpgrade === 'boolean'
      ? pkg.allowTransportUpgrade
      : transferMode !== 'meet_on_location';
  const allowExtendedItinerary =
    typeof pkg?.allowExtendedItinerary === 'boolean'
      ? pkg.allowExtendedItinerary
      : true;
  const allowAddOns =
    typeof pkg?.allowAddOns === 'boolean'
      ? pkg.allowAddOns
      : true;

  return {
    transferMode,
    transferShortLabel,
    transferDetailLabel,
    ticketsIncluded: pkg?.ticketsIncluded,
    ticketLabel,
    summaryParts,
    requiresPickupAddress: transferMode === 'private_transfer',
    meetingPointTitle,
    meetingPointMapUrl,
    pickupCoverage,
    baseVehicleLabel,
    allowTransportUpgrade,
    allowExtendedItinerary,
    allowAddOns,
  };
}

export function findMatchingPriceTier(
  tiers?: PricingTier[] | null,
  totalTravelers = 1
): { tier: PricingTier | null; index: number; label: string } {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return { tier: null, index: -1, label: '' };
  }
  const count = Math.max(1, Math.floor(totalTravelers || 1));
  const indexed = tiers
    .map((t, i) => ({ tier: t, originalIndex: i }))
    .sort((a, b) => (Number(a.tier.minParticipants) || 1) - (Number(b.tier.minParticipants) || 1));

  const formatLabel = (t: PricingTier) => {
    const min = Math.max(1, Number(t.minParticipants) || 1);
    const max = Math.max(min, Number(t.maxParticipants) || min);
    if (min === 1 && max === 1) return 'Solo (1 pax)';
    if (max >= 20) return `${min}+ pax`;
    if (min === max) return `${min} pax`;
    return `${min}–${max} pax`;
  };

  const exact = indexed.find(
    ({ tier }) =>
      count >= (Number(tier.minParticipants) || 1) &&
      count <= (Number(tier.maxParticipants) || Number(tier.minParticipants) || 1)
  );
  if (exact) {
    return { tier: exact.tier, index: exact.originalIndex, label: formatLabel(exact.tier) };
  }
  if (count < (Number(indexed[0].tier.minParticipants) || 1)) {
    return {
      tier: indexed[0].tier,
      index: indexed[0].originalIndex,
      label: formatLabel(indexed[0].tier),
    };
  }
  const last = indexed[indexed.length - 1];
  return { tier: last.tier, index: last.originalIndex, label: formatLabel(last.tier) };
}

export function resolveTourVehicleUpgrades(
  tour?: Partial<Tour> | null,
  globalTransports: TransportOption[] = []
): TransportOption[] {
  if (!tour) return [];
  const results: TransportOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (opt: TransportOption) => {
    if (!opt || !opt.id) return;
    // Skip legacy 'meet' free entries — Meet on Location is now handled directly by the package
    if (opt.type === 'meet') return;
    if (seen.has(opt.id)) return;
    seen.add(opt.id);
    results.push(opt);
  };

  // Tour-specific inline upgrades first
  if (Array.isArray(tour.customTransports)) {
    tour.customTransports.forEach(pushUnique);
  }

  // Attached global transport fleet upgrades
  if (Array.isArray(tour.transportIds) && tour.transportIds.length > 0) {
    globalTransports
      .filter((t) => tour.transportIds?.includes(t.id))
      .forEach(pushUnique);
  }

  return results;
}

export function calculateVehicleUpgradeTotal(
  vehicle: TransportOption | null | undefined,
  totalTravelers: number
): number {
  if (!vehicle) return 0;
  const price = Math.max(0, Number(vehicle.price) || 0);
  const pax = Math.max(1, Math.floor(totalTravelers || 1));
  if (vehicle.priceType === 'per_person') {
    return price * pax;
  }
  return price;
}

export function resolveTourExtendedStops(
  tour?: Partial<Tour> | null
): ExtendedItineraryStop[] {
  if (!tour) return [];
  if (Array.isArray(tour.extendedItinerary) && tour.extendedItinerary.length > 0) {
    return tour.extendedItinerary.filter((s) => s && (s.title || '').trim() !== '');
  }
  return [];
}

export function calculateExtendedStopTotal(
  stop: ExtendedItineraryStop,
  totalTravelers: number
): number {
  const price = Math.max(0, Number(stop.price) || 0);
  const pax = Math.max(1, Math.floor(totalTravelers || 1));
  return stop.unit === 'per_person' ? price * pax : price;
}

export function resolveTourExtras(
  tour?: Partial<Tour> | null,
  globalAddOns: AddOn[] = []
): { tourExtras: AddOn[]; globalExtras: AddOn[]; allExtras: AddOn[] } {
  const tourExtras: AddOn[] = [];
  const globalExtras: AddOn[] = [];
  const seen = new Set<string>();

  if (Array.isArray(tour?.customAddOns)) {
    tour.customAddOns.forEach((a) => {
      if (!a || !a.id || seen.has(a.id)) return;
      seen.add(a.id);
      tourExtras.push({ ...a, scope: 'tour' });
    });
  }

  if (Array.isArray(tour?.addOnIds) && tour.addOnIds.length > 0) {
    globalAddOns.forEach((a) => {
      if (!a || !a.id || seen.has(a.id)) return;
      if (!tour.addOnIds?.includes(a.id)) return;
      seen.add(a.id);
      globalExtras.push({ ...a, scope: 'global' });
    });
  }

  // Fallback for tours that only have a legacy addOns snapshot without customAddOns/addOnIds
  if (tourExtras.length === 0 && globalExtras.length === 0 && Array.isArray(tour?.addOns)) {
    tour.addOns.forEach((a) => {
      if (!a || !a.id || seen.has(a.id)) return;
      seen.add(a.id);
      if (a.scope === 'tour') {
        tourExtras.push(a);
      } else {
        globalExtras.push(a);
      }
    });
  }

  return {
    tourExtras,
    globalExtras,
    allExtras: [...tourExtras, ...globalExtras],
  };
}

export function buildSingleDestinationPresetPackages(
  defaultMeetingPoint = '',
  defaultMapUrl = ''
): TourPackage[] {
  const mp = parseMeetingPointField(defaultMeetingPoint, defaultMapUrl);
  const ts = Date.now();
  const makeTiers = (base: number): PricingTier[] => [
    { minParticipants: 1, maxParticipants: 1, adultPrice: Math.round(base * 1.25), childPrice: Math.round(base * 1.25) },
    { minParticipants: 2, maxParticipants: 3, adultPrice: base, childPrice: base },
    { minParticipants: 4, maxParticipants: 5, adultPrice: Math.max(10, Math.round(base * 0.9)), childPrice: Math.max(10, Math.round(base * 0.9)) },
    { minParticipants: 6, maxParticipants: 99, adultPrice: Math.max(10, Math.round(base * 0.82)), childPrice: Math.max(10, Math.round(base * 0.82)) },
  ];

  return [
    {
      id: `pkg_sd_meet_${ts}_1`,
      name: 'Meet on Location (Own Transport)',
      description:
        'Arrive directly at our activity basecamp using your own transport. Ideal if you already have a driver or scooter nearby.',
      bookingModel: 'tiered',
      transferMode: 'meet_on_location',
      meetingPointType: 'Meeting Point',
      meetingPoint: mp.title || 'Activity Basecamp Meeting Point',
      meetingPointMapUrl: mp.mapUrl || '',
      ticketsIncluded: true,
      allowTransportUpgrade: false,
      allowExtendedItinerary: false,
      allowAddOns: true,
      inclusions: [
        'Full activity session & safety briefing',
        'Certified local instructor / guide',
        'Standard safety gear & locker facilities',
        'Insurance coverage',
      ],
      exclusions: ['Hotel pickup & drop-off transport', 'Personal expenses & gratuities'],
      itinerary: [],
      tiers: makeTiers(35),
    },
    {
      id: `pkg_sd_shared_${ts}_2`,
      name: 'Shared Transfer (Meeting Point)',
      description:
        'Budget-friendly shared shuttle transfer departing from a designated central meeting point with other travelers.',
      bookingModel: 'tiered',
      transferMode: 'shared_transfer',
      meetingPointType: 'Meeting Point',
      meetingPoint: mp.title || 'Central Bali Shuttle Meeting Point',
      meetingPointMapUrl: mp.mapUrl || '',
      baseVehicleLabel: DEFAULT_BASE_VEHICLE_SHARED,
      ticketsIncluded: true,
      allowTransportUpgrade: true,
      allowExtendedItinerary: true,
      allowAddOns: true,
      inclusions: [
        'Round-trip shared AC shuttle from meeting point',
        'Full activity session & safety briefing',
        'Certified local instructor / guide',
        'Standard safety gear & insurance',
      ],
      exclusions: ['Direct door-to-door hotel pickup (available via upgrade)', 'Personal expenses'],
      itinerary: [],
      tiers: makeTiers(45),
    },
    {
      id: `pkg_sd_private_${ts}_3`,
      name: 'Private Transfer (Hotel / Villa Pickup)',
      description:
        'Convenient door-to-door private air-conditioned vehicle pickup and return from your hotel, villa, guesthouse, or airport.',
      bookingModel: 'tiered',
      transferMode: 'private_transfer',
      meetingPointType: 'Pick up Location',
      pickupCoverage: DEFAULT_PICKUP_COVERAGE,
      baseVehicleLabel: DEFAULT_BASE_VEHICLE_PRIVATE,
      ticketsIncluded: true,
      allowTransportUpgrade: true,
      allowExtendedItinerary: true,
      allowAddOns: true,
      inclusions: [
        'Private AC vehicle with English-speaking driver',
        'Door-to-door hotel, villa, or airport pickup & drop-off',
        'Full activity session & certified local instructor',
        'Standard safety gear, fuel & parking fees',
      ],
      exclusions: ['Personal expenses & gratuities', 'Optional extras (lunch, photographer)'],
      itinerary: [],
      tiers: makeTiers(58),
    },
  ];
}

export function buildMultiDestinationPresetPackages(
  defaultMeetingPoint = '',
  defaultMapUrl = ''
): TourPackage[] {
  const mp = parseMeetingPointField(defaultMeetingPoint, defaultMapUrl);
  const ts = Date.now();
  const makeTiers = (base: number): PricingTier[] => [
    { minParticipants: 1, maxParticipants: 1, adultPrice: Math.round(base * 1.4), childPrice: Math.round(base * 1.4) },
    { minParticipants: 2, maxParticipants: 3, adultPrice: base, childPrice: base },
    { minParticipants: 4, maxParticipants: 5, adultPrice: Math.max(15, Math.round(base * 0.88)), childPrice: Math.max(15, Math.round(base * 0.88)) },
    { minParticipants: 6, maxParticipants: 99, adultPrice: Math.max(15, Math.round(base * 0.78)), childPrice: Math.max(15, Math.round(base * 0.78)) },
  ];

  return [
    {
      id: `pkg_md_group_notix_${ts}_1`,
      name: 'Group Tour — Shared Transport (Without Entrance Tickets)',
      description:
        'Join a small-group shared itinerary departing from our designated meeting point. Pay only for the attraction tickets you choose on site.',
      bookingModel: 'tiered',
      transferMode: 'shared_transfer',
      meetingPointType: 'Meeting Point',
      meetingPoint: mp.title || 'Central Bali Group Meeting Point',
      meetingPointMapUrl: mp.mapUrl || '',
      baseVehicleLabel: DEFAULT_BASE_VEHICLE_SHARED,
      ticketsIncluded: false,
      allowTransportUpgrade: true,
      allowExtendedItinerary: false,
      allowAddOns: true,
      inclusions: [
        'Shared AC minibus transport across all itinerary stops',
        'English-speaking driver / tour coordinator',
        'Fuel, tolls & parking fees',
      ],
      exclusions: [
        'Attraction & temple entrance tickets (pay on site)',
        'Meals & personal expenses',
      ],
      itinerary: [],
      tiers: makeTiers(35),
    },
    {
      id: `pkg_md_group_tix_${ts}_2`,
      name: 'Group Tour — Shared Transport (With Entrance Tickets)',
      description:
        'All-in small-group shared tour departing from our meeting point with all listed destination entrance tickets pre-arranged.',
      bookingModel: 'tiered',
      transferMode: 'shared_transfer',
      meetingPointType: 'Meeting Point',
      meetingPoint: mp.title || 'Central Bali Group Meeting Point',
      meetingPointMapUrl: mp.mapUrl || '',
      baseVehicleLabel: DEFAULT_BASE_VEHICLE_SHARED,
      ticketsIncluded: true,
      allowTransportUpgrade: true,
      allowExtendedItinerary: false,
      allowAddOns: true,
      inclusions: [
        'Shared AC minibus transport across all itinerary stops',
        'All listed destination & temple entrance tickets',
        'English-speaking driver / tour coordinator',
        'Fuel, tolls & parking fees',
      ],
      exclusions: ['Direct hotel pickup (available via vehicle upgrade)', 'Meals & personal expenses'],
      itinerary: [],
      tiers: makeTiers(52),
    },
    {
      id: `pkg_md_private_notix_${ts}_3`,
      name: 'Private Tour — Hotel Pickup (Without Entrance Tickets)',
      description:
        'Dedicated private vehicle and driver picking you up directly at your hotel, villa, or airport. Flexible pacing—pay attraction tickets directly on arrival.',
      bookingModel: 'tiered',
      transferMode: 'private_transfer',
      meetingPointType: 'Pick up Location',
      pickupCoverage: DEFAULT_PICKUP_COVERAGE,
      baseVehicleLabel: DEFAULT_BASE_VEHICLE_PRIVATE,
      ticketsIncluded: false,
      allowTransportUpgrade: true,
      allowExtendedItinerary: true,
      allowAddOns: true,
      inclusions: [
        'Private AC vehicle with dedicated English-speaking driver',
        'Door-to-door pickup & drop-off at your hotel, villa, or airport',
        'Fuel, tolls, parking & bottled mineral water',
      ],
      exclusions: [
        'Attraction & temple entrance tickets (pay on site)',
        'Meals & optional extras',
      ],
      itinerary: [],
      tiers: makeTiers(50),
    },
    {
      id: `pkg_md_private_tix_${ts}_4`,
      name: 'Private Tour — All-Inclusive (With Entrance Tickets)',
      description:
        'Hassle-free private day tour with door-to-door hotel/villa pickup and every listed destination entrance ticket included upfront.',
      bookingModel: 'tiered',
      transferMode: 'private_transfer',
      meetingPointType: 'Pick up Location',
      pickupCoverage: DEFAULT_PICKUP_COVERAGE,
      baseVehicleLabel: DEFAULT_BASE_VEHICLE_PRIVATE,
      ticketsIncluded: true,
      allowTransportUpgrade: true,
      allowExtendedItinerary: true,
      allowAddOns: true,
      inclusions: [
        'Private AC vehicle with dedicated English-speaking driver',
        'Door-to-door pickup & drop-off at your hotel, villa, or airport',
        'All listed destination & temple entrance tickets',
        'Fuel, tolls, parking & bottled mineral water',
      ],
      exclusions: ['Personal expenses & gratuities', 'Optional extras (lunch, photographer)'],
      itinerary: [],
      tiers: makeTiers(68),
    },
  ];
}
