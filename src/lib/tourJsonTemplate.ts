export interface TourJsonPackageTier {
  adultPrice: number;
  childPrice: number;
  maxParticipants: number;
  minParticipants: number;
}

export interface TourJsonPackageItineraryStep {
  id: string;
  day: number;
  time: string;
  image: string;
  title: string;
  stepNumber: number;
  description: string;
  locationNote: string;
}

export interface TourJsonImportantInfoSection {
  title: string;
  content: string[];
}

export interface TourJsonPackage {
  id: string;
  name: string;
  tiers: TourJsonPackageTier[];
  details: string;
  itinerary: TourJsonPackageItineraryStep[];
  exclusions: string[];
  inclusions: string[];
  description: string;
  bookingModel: 'tiered' | 'single_tandem' | 'both';
  meetingPoint: string;
  importantInfo: string;
  meetingPointType: 'Pick up Location' | 'Meeting Point';
  transferMode?: 'meet_on_location' | 'shared_transfer' | 'private_transfer';
  ticketsIncluded?: boolean;
  meetingPointMapUrl?: string;
  pickupCoverage?: string;
  baseVehicleLabel?: string;
  allowTransportUpgrade?: boolean;
  allowExtendedItinerary?: boolean;
  allowAddOns?: boolean;
  importantInfoSections: TourJsonImportantInfoSection[];
}

export interface TourJsonWhatToExpectItem {
  id: string;
  image: string;
  title: string;
  description: string;
}

export interface TourJsonFaqItem {
  question: string;
  answer: string;
}

export interface TourJsonCustomAddOn {
  id: string;
  name: string;
  unit: 'per person' | 'per booking' | 'per car' | 'per item';
  category?: 'food' | 'photo' | 'equipment' | 'experience' | 'other';
  image: string;
  price: number;
  scope: 'tour';
  description: string;
}

export interface TourJsonExtendedStop {
  id: string;
  title: string;
  description?: string;
  extraDuration?: string;
  price: number;
  unit: 'per_person' | 'per_booking';
  image?: string;
}

export interface TourJsonPackageInput {
  id: string;
  name: string;
  price: string; // Single starting price (e.g. "65") or tier list ("4-99: 65, 3: 75, 2: 85, 1: 120")
  details?: string;
}

export interface TourJsonGeneratorInput {
  title: string;
  itineraryText: string;
  packages: TourJsonPackageInput[];
  autoGroupTiers?: boolean;
  supplierName?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'published' | 'draft';
}

export interface TourJsonOutput {
  faqs: TourJsonFaqItem[];
  slug: string;
  title: string;
  addOns: any[];
  status: 'published' | 'draft';
  gallery: string[];
  addOnIds: string[];
  duration: string;
  labelIds: string[];
  location: string;
  packages: TourJsonPackage[];
  itinerary: any[];
  languages: string[];
  timeSlots: string[];
  categoryId: string;
  exclusions: string[];
  highlights: string[];
  inclusions: string[];
  locationId: string;
  locationZone?: string;
  supplierId: string;
  tourTypeId: string;
  tourFormat?: 'private' | 'group';
  transports: any[];
  description: string;
  maxCapacity: number;
  bookingModel: 'tiered' | 'single_tandem' | 'both';
  customAddOns: TourJsonCustomAddOn[];
  extendedItinerary?: TourJsonExtendedStop[];
  maxExtendedStops?: number;
  imageLabelId: string;
  infoSections: TourJsonImportantInfoSection[];
  meetingPoint: string;
  priceLabelId: string;
  regularPrice: number;
  slotCapacity: number;
  supplierName: string;
  transportIds: string[];
  whatToExpect: TourJsonWhatToExpectItem[];
  discountPrice: number;
  featuredImage: string;
  importantInfo: string;
  locationMapUrl: string;
  urgencyPointIds: string[];
  belowTitleLabelId: string;
}

// 4-tier private group pricing ladder matching the latest tour export format:
// e.g. starting price $65 -> 4-99 pax: $65, 3 pax: $75, 2 pax: $85, 1 pax: $120
const DEFAULT_GROUP_TIER_BANDS: Array<{ min: number; max: number; ratio: number }> = [
  { min: 4, max: 99, ratio: 1.0 },
  { min: 3, max: 3, ratio: 75 / 65 },
  { min: 2, max: 2, ratio: 85 / 65 },
  { min: 1, max: 1, ratio: 120 / 65 },
];

export function slugifyTourTitle(title: string): string {
  return (
    (title || 'new-bali-tour')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 90) || 'new-bali-tour'
  );
}

function roundPrice(val: number): number {
  return Math.round(val * 100) / 100;
}

function roundFriendlyTierPrice(val: number, preserveDecimals: boolean): number {
  if (preserveDecimals) return roundPrice(Math.max(1, val));
  return Math.max(1, Math.round(val));
}

export function makeFactoryId(prefix: 'pkg' | 'step' | 'wte', seedIndex = 0): string {
  const ts = Date.now() + seedIndex;
  const suffix = Math.random().toString(36).slice(2, 6);
  if (prefix === 'wte') return `wte-${ts}${seedIndex}`;
  return `${prefix}_${ts}_${suffix}`;
}

export function normalizeStepTime(rawTime?: string): string {
  const clean = String(rawTime || '').trim();
  if (!clean) return '';
  const match = clean.match(/(\d{1,2})[:.](\d{2})\s*(AM|PM)?/i);
  if (!match) return clean.slice(0, 12);
  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const ampm = (match[3] || '').toUpperCase();
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23) return '';
  return `${String(hour).padStart(2, '0')}.${minute}`;
}

function stepTimeToSlot(stepTime: string): string {
  const match = String(stepTime || '').match(/^(\d{1,2})[:.](\d{2})$/);
  if (!match) return '';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

/**
 * Parses either a single starting numeric price (e.g. "65" or "$65") or multi-tier specs:
 *   "4-99: 65, 3: 75, 2: 85, 1: 120"
 *   "4+: 65\n3: 75\n2: 85\n1: 120"
 *   "1: 120, 2-4: 85"
 */
export function parsePackagePriceTiers(
  rawPrice: string,
  autoGroupTiers = true
): TourJsonPackageTier[] {
  const cleaned = String(rawPrice || '').trim();
  if (!cleaned) {
    return DEFAULT_GROUP_TIER_BANDS.map((band) => {
      const price = roundFriendlyTierPrice(65 * band.ratio, false);
      return {
        adultPrice: price,
        childPrice: price,
        maxParticipants: band.max,
        minParticipants: band.min,
      };
    });
  }

  const lines = cleaned
    .split(/[\n,;]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsedCustomTiers: TourJsonPackageTier[] = [];
  for (const line of lines) {
    // Matches: "4+: 65", "4-99: 65", "1: 120", "2-4 pax = $85 / $70"
    const plusMatch = line.match(
      /^(\d+)\s*\+\s*(?:pax|people|guests|persons)?\s*[:=\-]\s*\$?\s*(\d+(?:\.\d+)?)(?:\s*\/\s*\$?\s*(\d+(?:\.\d+)?))?/i
    );
    if (plusMatch) {
      const min = Math.max(1, parseInt(plusMatch[1], 10));
      const adult = roundPrice(parseFloat(plusMatch[2]));
      const child = plusMatch[3] ? roundPrice(parseFloat(plusMatch[3])) : adult;
      if (!Number.isNaN(adult) && adult >= 0) {
        parsedCustomTiers.push({
          adultPrice: adult,
          childPrice: child,
          maxParticipants: 99,
          minParticipants: min,
        });
      }
      continue;
    }

    const rangeMatch = line.match(
      /^(\d+)\s*(?:[-–]|to)?\s*(\d+)?\s*(?:pax|people|guests|persons)?\s*[:=\-]\s*\$?\s*(\d+(?:\.\d+)?)(?:\s*\/\s*\$?\s*(\d+(?:\.\d+)?))?/i
    );
    if (rangeMatch) {
      const min = Math.max(1, parseInt(rangeMatch[1], 10));
      const max = rangeMatch[2] ? Math.max(min, parseInt(rangeMatch[2], 10)) : min;
      const adult = roundPrice(parseFloat(rangeMatch[3]));
      const child = rangeMatch[4] ? roundPrice(parseFloat(rangeMatch[4])) : adult;
      if (!Number.isNaN(adult) && adult >= 0) {
        parsedCustomTiers.push({
          adultPrice: adult,
          childPrice: child,
          maxParticipants: max,
          minParticipants: min,
        });
      }
    }
  }

  if (parsedCustomTiers.length > 0) {
    // Order descending by minParticipants (4-99, 3, 2, 1) to match latest format
    return parsedCustomTiers.sort((a, b) => b.minParticipants - a.minParticipants);
  }

  const singleNumMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  const basePrice = singleNumMatch ? roundPrice(parseFloat(singleNumMatch[1])) : 65;
  const hasDecimals = basePrice % 1 !== 0;

  if (!autoGroupTiers) {
    return [
      {
        adultPrice: basePrice,
        childPrice: basePrice,
        maxParticipants: 99,
        minParticipants: 1,
      },
    ];
  }

  return DEFAULT_GROUP_TIER_BANDS.map((band) => {
    const tierPrice = roundFriendlyTierPrice(basePrice * band.ratio, hasDecimals);
    return {
      adultPrice: tierPrice,
      childPrice: tierPrice,
      maxParticipants: band.max,
      minParticipants: band.min,
    };
  });
}

export function getCheapestPackagePriceRange(packages: TourJsonPackage[]): {
  lowestPrice: number;
  highestPriceInCheapestPackage: number;
} {
  let bestLowest = Infinity;
  let bestHighest = 0;

  for (const pkg of packages || []) {
    const prices = (pkg.tiers || [])
      .map((t) => Number(t.adultPrice))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (prices.length === 0) continue;
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    if (low < bestLowest || (low === bestLowest && high < bestHighest)) {
      bestLowest = low;
      bestHighest = high;
    }
  }

  if (!Number.isFinite(bestLowest) || bestLowest <= 0) {
    return { lowestPrice: 65, highestPriceInCheapestPackage: 0 };
  }

  return {
    lowestPrice: roundPrice(bestLowest),
    highestPriceInCheapestPackage: bestHighest > bestLowest ? roundPrice(bestHighest) : 0,
  };
}

export function getLowestTourPrice(packages: TourJsonPackage[]): number {
  return getCheapestPackagePriceRange(packages).lowestPrice;
}

export function parseItineraryToPackageSteps(
  rawText: string,
  tourTitle: string,
  idSeedOffset = 0
): {
  steps: TourJsonPackageItineraryStep[];
  detectedTimeSlots: string[];
  isMultiDay: boolean;
} {
  const lines = String(rawText || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let currentDay = 1;
  let explicitMultiDay = false;
  const detectedTimeSlots: string[] = [];
  const rawSteps: Array<{
    day: number;
    time: string;
    title: string;
    description: string;
    locationNote: string;
  }> = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/^(?:[-•*]+|\d+[.)])\s*/, '').trim();
    if (!line) continue;

    const dayHeaderMatch = line.match(/^day\s*(\d+)\s*[:\-–]?\s*(.*)$/i);
    if (dayHeaderMatch) {
      currentDay = Math.max(1, parseInt(dayHeaderMatch[1], 10));
      if (currentDay > 1) explicitMultiDay = true;
      const remainder = dayHeaderMatch[2]?.trim();
      if (!remainder) continue;
      rawSteps.push({
        day: currentDay,
        time: '',
        title: remainder,
        description: '',
        locationNote: '',
      });
      continue;
    }

    let stepTime = '';
    let working = line;
    const timeMatch = working.match(
      /^(\d{1,2}[:.]\d{2}(?:\s*(?:AM|PM))?)\s*(?:[-–]\s*\d{1,2}[:.]\d{2}(?:\s*(?:AM|PM))?)?\s*[-–:]?\s*(.+)$/i
    );
    if (timeMatch) {
      stepTime = normalizeStepTime(timeMatch[1]);
      working = timeMatch[2].trim();
      const slot = stepTimeToSlot(stepTime);
      if (slot && detectedTimeSlots.length < 3 && !detectedTimeSlots.includes(slot)) {
        detectedTimeSlots.push(slot);
      }
    }

    let stepTitle = working;
    let stepDesc = '';
    const sepMatch = working.match(/^([^:–-]{3,85})\s*(?::|–|\s-\s)\s*(.+)$/);
    if (sepMatch) {
      stepTitle = sepMatch[1].trim();
      stepDesc = sepMatch[2].trim();
    } else if (working.length > 90) {
      stepTitle = `${working.slice(0, 86).trim()}...`;
      stepDesc = working;
    }

    rawSteps.push({
      day: currentDay,
      time: stepTime,
      title: stepTitle,
      description: stepDesc,
      locationNote: '',
    });
  }

  if (rawSteps.length === 0) {
    const isSunrise = /sunrise|batur|agung/i.test(tourTitle);
    rawSteps.push(
      {
        day: 1,
        time: isSunrise ? '01.30' : '08.00',
        title: 'Pick up from your accommodation',
        description: 'Hotel pickup in a private air-conditioned vehicle with your English-speaking driver.',
        locationNote: '',
      },
      {
        day: 1,
        time: isSunrise ? '03.30' : '09.30',
        title: 'Meeting point, briefing, and start the experience',
        description: `Meet your local guide for a safety briefing and begin ${tourTitle || 'your guided Bali experience'}.`,
        locationNote: '',
      },
      {
        day: 1,
        time: isSunrise ? '06.00' : '12.00',
        title: isSunrise
          ? 'Sunrise viewpoint, breakfast, and photo session'
          : `${tourTitle || 'Main Guided Experience'} highlight stop`,
        description: isSunrise
          ? 'Enjoy panoramic sunrise views, light breakfast, hot drinks, and photo time with your guide.'
          : 'Explore the main destination at a comfortable pace with local insights and photo opportunities.',
        locationNote: '',
      },
      {
        day: 1,
        time: isSunrise ? '08.30' : '16.00',
        title: 'Return to your accommodation',
        description: 'Relax on the private return drive back to your hotel.',
        locationNote: '',
      }
    );
  }

  const steps: TourJsonPackageItineraryStep[] = rawSteps.map((s, idx) => ({
    id: makeFactoryId('step', idSeedOffset * 20 + idx + 1),
    day: explicitMultiDay ? s.day : idx + 1,
    time: s.time,
    image: '',
    title: s.title,
    stepNumber: idx + 1,
    description: s.description,
    locationNote: s.locationNote,
  }));

  return {
    steps,
    detectedTimeSlots,
    isMultiDay: explicitMultiDay,
  };
}

export function inferLocation(title: string, text: string): string {
  const combined = `${title} ${text}`.toLowerCase();
  if (combined.includes('mount batur') || combined.includes('mt. batur') || combined.includes('mt batur')) {
    return 'Mount Batur';
  }
  if (combined.includes('kintamani')) return 'Kintamani, Bali';
  if (combined.includes('mount agung') || combined.includes('mt. agung')) return 'Mount Agung';
  if (combined.includes('ubud')) return 'Ubud, Bali';
  if (combined.includes('nusa penida')) return 'Nusa Penida';
  if (combined.includes('uluwatu')) return 'Uluwatu, Bali';
  if (combined.includes('bedugul') || combined.includes('munduk') || combined.includes('sekumpul')) {
    return 'North Bali';
  }
  if (combined.includes('lempuyang') || combined.includes('besakih') || combined.includes('sidemen')) {
    return 'East Bali';
  }
  if (combined.includes('ijen')) return 'Mount Ijen';
  return 'Bali, Indonesia';
}

export function buildDefaultImportantInfo(
  title: string,
  supplierName?: string,
  contactEmail?: string,
  contactPhone?: string
): string {
  const isTrek = /hike|hiking|trek|trekking|volcano|batur|agung|summit|climb/i.test(title);
  const paragraphs = [
    'This activity is not recommended for pregnant women, persons with epilepsy, heart or back conditions, or mobility impairments.',
    isTrek
      ? 'Participants should be in good physical condition and comfortable hiking uphill on uneven volcanic terrain.'
      : 'Moderate physical fitness is recommended to enjoy all scheduled stops comfortably.',
    'A full refund will be issued for cancellations made at least 24 hours before the scheduled pick-up time.',
    'The driver will wait up to 30 minutes from the confirmed pick-up time; no refunds are provided for late arrivals or no-shows.',
    isTrek
      ? 'Sunrise and mountain views depend on local weather and visibility conditions and cannot be guaranteed.'
      : 'Itinerary timings may adjust slightly depending on local traffic and weather conditions.',
  ];
  if (supplierName && (contactEmail || contactPhone)) {
    const contact = [contactEmail, contactPhone].filter(Boolean).join(' / ');
    paragraphs.push(`For booking changes up to 24 hours before start time, contact ${supplierName} via ${contact}.`);
  }
  return paragraphs.join('\n\n');
}

export function buildDefaultImportantInfoSections(
  title: string,
  options?: {
    whatToWear?: string[];
    whatToBring?: string[];
    needsExtraClothes?: boolean;
  }
): TourJsonImportantInfoSection[] {
  const isTrek = /hike|hiking|trek|trekking|volcano|batur|agung|summit|sunrise/i.test(title);
  const defaultWear = isTrek
    ? [
        'Comfortable sportswear',
        'A warm jacket or sweater, as temperatures can be cool at the summit',
        'Long pants for better protection during the hike',
        'Hiking shoes or comfortable sneakers with good grip',
        'Comfortable socks',
      ]
    : [
        'Breathable, comfortable outdoor clothing',
        'Comfortable walking shoes or sandals',
        'Light jacket or cover-up for breezy areas',
      ];

  const defaultBring = [
    'A small backpack',
    ...(options?.needsExtraClothes ? ['Extra clothes and swimwear'] : []),
    'Camera or smartphone for photos',
    'Sunscreen and sunglasses',
    'Cash for personal expenses',
  ];

  const wearList =
    options?.whatToWear && options.whatToWear.length > 0 ? options.whatToWear : defaultWear;
  const bringList =
    options?.whatToBring && options.whatToBring.length > 0
      ? options.needsExtraClothes && !options.whatToBring.some((x) => /extra\s*cloth|change\s*of\s*cloth|swim/i.test(x))
        ? ['Extra clothes', ...options.whatToBring]
        : options.whatToBring
      : defaultBring;

  return [
    { title: 'What to Wear', content: wearList },
    { title: 'What to Bring', content: bringList },
  ];
}

export function buildDefaultWhatToExpect(
  title: string,
  steps: TourJsonPackageItineraryStep[],
  comboNames: string[] = []
): TourJsonWhatToExpectItem[] {
  const items: TourJsonWhatToExpectItem[] = [];

  if (steps.length >= 3) {
    steps.slice(0, 6).forEach((step, idx) => {
      items.push({
        id: makeFactoryId('wte', idx + 1),
        image: step.image || '',
        title: step.title,
        description:
          step.description ||
          `Experience ${step.title} as part of your guided ${title} itinerary.`,
      });
    });
  } else {
    const isSunrise = /sunrise|batur|agung/i.test(title);
    const defaults = isSunrise
      ? [
          {
            title: 'Early Morning Hotel Pick-up',
            description:
              'Start your adventure with comfortable private hotel pick-up from selected areas in Bali.',
          },
          {
            title: 'Meet Your Local Guide',
            description:
              'Arrive at the starting point and meet your experienced local trekking guide for a safety briefing.',
          },
          {
            title: 'Guided Sunrise Trekking',
            description:
              'Begin your guided hike along scenic volcanic trails under the early morning sky.',
          },
          {
            title: 'Reach the Summit & Sunrise Views',
            description:
              'Arrive at the viewpoint for panoramic views of the sunrise, surrounding mountains, and Lake Batur.',
          },
          {
            title: 'Breakfast at the Summit',
            description:
              'Relax and enjoy a light breakfast with hot drinks while soaking in the volcanic scenery.',
          },
          {
            title: 'Descend the Mountain',
            description:
              'Follow your guide back down the mountain trails while taking in daytime views of the landscape.',
          },
        ]
      : [
          {
            title: 'Private Hotel Pick-up',
            description:
              'Begin your day with convenient door-to-door pickup from your accommodation in Bali.',
          },
          {
            title: 'Meet Your Local Expert',
            description:
              'Connect with your knowledgeable local guide for an overview of the day’s highlights.',
          },
          {
            title: title,
            description:
              'Enjoy the main guided experience at a relaxed, unhurried pace with curated photo stops.',
          },
          {
            title: 'Local Flavors & Refreshments',
            description:
              'Take a break for included refreshments or optional local culinary stops along the route.',
          },
          {
            title: 'Comfortable Return Transfer',
            description:
              'Unwind on the scenic drive back to your hotel after a memorable day in Bali.',
          },
        ];

    defaults.forEach((d, idx) => {
      items.push({
        id: makeFactoryId('wte', idx + 1),
        image: '',
        title: d.title,
        description: d.description,
      });
    });
  }

  if (comboNames.length > 0 && items.length < 7) {
    items.push({
      id: makeFactoryId('wte', items.length + 1),
      image: '',
      title: 'Continue Your Next Experience',
      description: `If you select a combination package, continue your journey to your chosen add-on experience such as ${comboNames.slice(0, 5).join(', ')}.`,
    });
  }

  return items;
}

function buildComboPackageCustomization(
  addonName: string,
  baseSteps: TourJsonPackageItineraryStep[],
  baseInclusions: string[]
): {
  details: string;
  steps: TourJsonPackageItineraryStep[];
  inclusions: string[];
  needsExtraClothes: boolean;
} {
  const lower = addonName.toLowerCase();
  const isHotSpring = /hot\s*spring|pemandian/i.test(lower);
  const isRafting = /rafting/i.test(lower);
  const isAtv = /\batv\b|quad/i.test(lower);
  const isWaterfall = /waterfall|air\s*terjun/i.test(lower);
  const isCafe = /cafe|coffee|kopi/i.test(lower);
  const isSwing = /swing|terrace/i.test(lower);

  const needsExtraClothes = isHotSpring || isRafting || isAtv || isWaterfall;

  const details = isHotSpring
    ? 'Relax your body in natural volcanic hot springs after your guided adventure.'
    : isRafting
    ? "Enjoy an adrenaline-filled white water rafting experience along Bali's scenic tropical river."
    : isAtv
    ? "Continue your adventure with an exciting ATV ride through Ubud's jungle trails, rice fields, and tunnels."
    : isWaterfall
    ? "Discover one of Bali's scenic waterfalls and enjoy the refreshing tropical surroundings."
    : isCafe
    ? 'Enjoy freshly brewed Balinese coffee or brunch while admiring panoramic mountain views.'
    : isSwing
    ? 'Experience an iconic jungle swing adventure with sweeping tropical scenery and photo spots.'
    : `Enhance your tour with an additional guided stop at ${addonName}.`;

  const extraInclusions: string[] = [`Admission to: ${addonName}`];
  if (isHotSpring) extraInclusions.push('Towels at hot springs');
  if (isRafting) extraInclusions.push('Lunch after rafting', 'Towel at rafting');
  if (isAtv) extraInclusions.push('Lunch after ATV', 'Towel at ATV');

  const mergedInclusions = Array.from(new Set([...baseInclusions, ...extraInclusions]));

  const comboStopTitle = isHotSpring
    ? `Visit and Relax at ${addonName}`
    : isWaterfall
    ? `Visit ${addonName}`
    : addonName;

  const comboTime = isRafting || isAtv || isSwing ? '10.00' : isWaterfall ? '09.30' : '08.30';
  const returnTime = isRafting ? '14.00' : isAtv || isSwing ? '12.30' : '10.30';

  const cloned = baseSteps.map((s, idx) => ({
    ...s,
    id: makeFactoryId('step', 100 + idx),
  }));

  const returnIdx = cloned.findIndex((s) => /return|drop[\s-]?off/i.test(s.title));
  const insertAt = returnIdx >= 0 ? returnIdx : cloned.length;

  const comboStep: TourJsonPackageItineraryStep = {
    id: makeFactoryId('step', 250),
    day: insertAt + 1,
    time: comboTime,
    image: '',
    title: comboStopTitle,
    stepNumber: insertAt + 1,
    description: details,
    locationNote: '',
  };

  cloned.splice(insertAt, 0, comboStep);
  const renumbered = cloned.map((step, idx) => ({
    ...step,
    day: idx + 1,
    stepNumber: idx + 1,
    time: idx === cloned.length - 1 && /return|drop[\s-]?off/i.test(step.title) ? returnTime : step.time,
  }));

  return {
    details,
    steps: renumbered,
    inclusions: mergedInclusions,
    needsExtraClothes,
  };
}

export function buildDefaultTourJson(input: TourJsonGeneratorInput): TourJsonOutput {
  const title = (input.title || '').trim() || 'Private Bali Guided Adventure Experience';
  const supplierName = (input.supplierName || '').trim();
  const contactEmail = (input.contactEmail || '').trim();
  const contactPhone = (input.contactPhone || '').trim();
  const status = input.status || 'published';
  const autoGroupTiers = input.autoGroupTiers !== false;

  const { steps: baseSteps, detectedTimeSlots, isMultiDay } = parseItineraryToPackageSteps(
    input.itineraryText,
    title
  );
  const location = inferLocation(title, input.itineraryText);
  const duration = isMultiDay
    ? `${Math.max(2, ...baseSteps.map((s) => s.day))} days`
    : '8 hours';

  const isTrek = /hike|hiking|trek|trekking|volcano|batur|agung|sunrise/i.test(title);

  const defaultInclusions = isTrek
    ? [
        `Admission to: ${location}`,
        'Round-trip transfer from and to your hotel',
        'English-speaking driver',
        'English-speaking local trekking guide',
        'Breakfast',
        'Hot drinks',
        'Mineral water',
        'Headlamps / flashlight',
        'Trekking pole',
        'Parking fees',
        'Fuel fees',
      ]
    : [
        `Admission to: ${location}`,
        'Round-trip transfer from and to your hotel',
        'English-speaking driver',
        'English-speaking local guide',
        'Mineral water',
        'Parking fees',
        'Fuel fees',
      ];

  const defaultExclusions = ['Other personal expenses', 'Tip and gratuities'];

  const rawPackages =
    Array.isArray(input.packages) && input.packages.length > 0
      ? input.packages.filter((p) => p.name.trim() || p.price.trim())
      : [{ id: 'pkg-1', name: title.replace(/^private\s+/i, '').trim() || title, price: '65' }];

  const finalRawPackages =
    rawPackages.length > 0
      ? rawPackages
      : [{ id: 'pkg-1', name: title.replace(/^private\s+/i, '').trim() || title, price: '65' }];

  const defaultImportantInfo = buildDefaultImportantInfo(
    title,
    supplierName,
    contactEmail,
    contactPhone
  );

  const packages: TourJsonPackage[] = finalRawPackages.map((pkg, idx) => {
    const pkgName = pkg.name.trim() || title;
    const tiers = parsePackagePriceTiers(pkg.price, autoGroupTiers);
    const pkgSteps = baseSteps.map((s, stepIdx) => ({
      ...s,
      id: makeFactoryId('step', idx * 10 + stepIdx + 1),
    }));
    const needsExtraClothes = /hot\s*spring|rafting|atv|waterfall|swim|snork/i.test(pkgName);
    const summary =
      pkg.details?.trim() ||
      `Experience ${pkgName} with private round-trip hotel transfers, an experienced local guide, and carefully timed stops.`;

    return {
      id: makeFactoryId('pkg', idx + 1),
      name: pkgName,
      tiers,
      details: summary,
      itinerary: pkgSteps,
      exclusions: [...defaultExclusions],
      inclusions: [...defaultInclusions],
      description: summary,
      bookingModel: 'tiered',
      meetingPoint: '',
      importantInfo: defaultImportantInfo,
      meetingPointType: 'Pick up Location',
      importantInfoSections: buildDefaultImportantInfoSections(title, { needsExtraClothes }),
    };
  });

  const { lowestPrice: regularPrice, highestPriceInCheapestPackage: discountPrice } =
    getCheapestPackagePriceRange(packages);
  const timeSlots =
    detectedTimeSlots.length > 0
      ? detectedTimeSlots
      : isTrek
      ? ['01:30', '02:30']
      : ['08:00', '09:00'];

  const highlights = [
    ...baseSteps
      .filter((s) => !/return|pick\s*up/i.test(s.title))
      .slice(0, 4)
      .map((s) => `Experience ${s.title} with an experienced local guide.`),
    `Enjoy comfortable private round-trip hotel transfers across Bali to ${location}.`,
    'Flexible package options with transparent group pricing for solo travelers and groups.',
  ].slice(0, 6);

  const description = [
    `Experience an unforgettable adventure with ${title} in ${location}. Enjoy private round-trip hotel transfers and explore Bali's iconic scenery with an experienced local guide.`,
    `Your itinerary covers ${baseSteps
      .map((s) => s.title)
      .slice(0, 5)
      .join(', ')}, thoughtfully paced for both comfort and memorable photo opportunities.`,
    packages.length > 1
      ? `Choose from ${packages.length} curated packages including ${packages
          .slice(0, 4)
          .map((p) => p.name)
          .join(', ')} to customize your day in Bali.`
      : 'Ideal for travelers seeking authentic nature, warm local hospitality, and seamless door-to-door logistics.',
  ].join('\n\n');

  const whatToExpect = buildDefaultWhatToExpect(
    title,
    baseSteps,
    packages.slice(1).map((p) => p.name)
  );

  return {
    faqs: [],
    slug: slugifyTourTitle(title),
    title,
    addOns: [],
    status,
    gallery: [],
    addOnIds: [],
    duration,
    labelIds: [],
    location,
    packages,
    itinerary: [],
    languages: ['English'],
    timeSlots,
    categoryId: '',
    exclusions: [],
    highlights,
    inclusions: [],
    locationId: '',
    supplierId: '',
    tourTypeId: '',
    transports: [],
    description,
    maxCapacity: 0,
    bookingModel: 'tiered',
    customAddOns: [],
    imageLabelId: '',
    infoSections: [],
    meetingPoint: '',
    priceLabelId: '',
    regularPrice,
    slotCapacity: 0,
    supplierName,
    transportIds: [],
    whatToExpect,
    discountPrice,
    featuredImage: '',
    importantInfo: '',
    locationMapUrl: '',
    urgencyPointIds: [],
    belowTitleLabelId: '',
  };
}

// ---------------------------------------------------------------------------
// Deterministic Structured Document / Pasted Content Parser
// Supports Indonesian & English product sheets, Google Docs/PDF copy-paste (●/•),
// price discount notes, explicit group tiers, priced add-ons, and policies
// ---------------------------------------------------------------------------
export interface ParsedDocumentExtractedMeta {
  discountPercent: number;
  rawTiers: TourJsonPackageTier[];
  explicitTiers: TourJsonPackageTier[];
  rawAddOns: TourJsonCustomAddOn[];
  explicitAddOns: TourJsonCustomAddOn[];
  notAllowed: string[];
  notSuitableFor: string[];
  whatToBring: string[];
  whatToWear: string[];
  knowBeforeYouGo: string[];
  policyParagraphs: string[];
  meetingPoint: string;
}

export interface ParsedDocumentResult {
  tour: TourJsonOutput;
  formSync: {
    title: string;
    itineraryText: string;
    packages: TourJsonPackageInput[];
  };
  detectedSections: string[];
  extractedMeta: ParsedDocumentExtractedMeta;
}

type DocSectionKey =
  | 'title'
  | 'short_description'
  | 'full_description'
  | 'highlights'
  | 'what_to_expect'
  | 'inclusions'
  | 'exclusions'
  | 'itinerary'
  | 'important_info'
  | 'policy'
  | 'addons'
  | 'packages'
  | 'duration'
  | 'location'
  | 'faqs'
  | 'unknown';

/**
 * Splits inline Google Docs / PDF copy-paste bullets (`●` and `•`) onto their
 * own lines so headings like `Title ● Short description` or multi-item lines
 * like `•Group of 2 Person: $ 47.91 •Group of 4 Person: $ 44.90` parse cleanly.
 */
function preprocessPastedTourText(rawDoc: string): string {
  return String(rawDoc || '')
    .replace(/\r\n/g, '\n')
    // Put every `●` section marker on its own line
    .replace(/([^\n])\s*(●\s*)/g, '$1\n$2')
    // Put every inline `•` bullet item on its own line
    .replace(/([^\n])\s*(•\s*)/g, '$1\n$2');
}

function matchTopSectionHeading(rawLine: string): { key: DocSectionKey; inlineValue?: string; preserveSubheading?: string } | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  const isMarkerPrefixed = /^[*#●•◆▪▸▶]{1,3}\s*/.test(trimmed);
  const cleaned = trimmed
    .replace(/^[*#●•◆▪▸▶]+\s*/, '')
    .replace(/\s*[:\-–]+\s*$/, '')
    .trim();

  const colonIdx = cleaned.indexOf(':');
  const headCandidate = (colonIdx > 0 && colonIdx < 40 ? cleaned.slice(0, colonIdx) : cleaned)
    .trim()
    .toLowerCase();
  const inlineValue = colonIdx > 0 && colonIdx < 40 ? cleaned.slice(colonIdx + 1).trim() : '';

  const patterns: Array<[DocSectionKey, RegExp, string?]> = [
    ['title', /^(?:judul|title|tour\s*title|nama\s*tour|nama\s*produk|product\s*title)$/i],
    ['short_description', /^(?:short\s*description|ringkasan|summary|deskripsi\s*singkat)$/i],
    ['full_description', /^(?:full\s*description|description|deskripsi|deskripsi\s*lengkap|overview|about(?:\s*this\s*tour)?)$/i],
    ['highlights', /^(?:highlights?|keunggulan)$/i],
    ['what_to_expect', /^(?:what\s*to\s*expect|experience|journey\s*highlights)$/i],
    ['inclusions', /^(?:inclusions?|included|what(?:'s|\s+is)\s+included|termasuk)$/i],
    ['exclusions', /^(?:exclusions?|not\s*included|excluded|tidak\s*termasuk)$/i],
    ['itinerary', /^(?:itinerar(?:y|ies)|jadwal|schedule|rundown)$/i],
    ['important_info', /^(?:important\s*information|important\s*info|informasi\s*penting)$/i],
    ['policy', /^(?:policy\s*(?:&|and)\s*terms|policies?\s*(?:&|and)\s*terms|policy|terms(?:\s*(?:&|and)\s*conditions?)?|kebijakan)$/i],
    ['policy', /^(?:cancellation\s*policy)$/i, 'Cancellation policy'],
    ['policy', /^(?:booking\s*changes?\s*policy|reschedule\s*policy)$/i, 'Booking changes policy'],
    ['addons', /^(?:add\s*-?\s*ons?|optional\s*(?:activities|add\s*-?\s*ons?)|extended\s*itinerary|combos?|tambahan)$/i],
    ['packages', /^(?:packages?|package\s*(?:&|and)\s*prices?|pricing|prices?|price\s*list|options?|harga|paket)$/i],
    ['duration', /^(?:duration|durasi)$/i],
    ['location', /^(?:location|lokasi|area)$/i],
    ['faqs', /^(?:faqs?|frequently\s*asked\s*questions?)$/i],
  ];

  for (const [key, regex, subLabel] of patterns) {
    if (regex.test(headCandidate)) {
      if (isMarkerPrefixed || inlineValue || cleaned.toLowerCase() === headCandidate) {
        return {
          key,
          inlineValue: inlineValue || undefined,
          preserveSubheading: subLabel,
        };
      }
    }
  }
  return null;
}

function cleanBulletLine(line: string): string {
  return line.replace(/^(?:[●•◆▪▸▶\-–—*+]|\d+[.)])\s*/, '').trim();
}

function extractDiscountPercentFromLines(lines: string[]): number {
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // Matches: "NOTE: Make all prices bellow discount 15%", "discount 15%", "15% discount", "15% off", "less 15%"
    const m1 = line.match(/\b(?:discount|disc\.?|off|less|reduce(?:\s+prices?)?\s+by)\s*[:=]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i);
    if (m1) {
      const pct = Number(m1[1]);
      if (Number.isFinite(pct) && pct > 0 && pct < 90) return pct;
    }
    const m2 = line.match(/(\d{1,2}(?:\.\d+)?)\s*%\s*(?:discount|disc\.?|off)\b/i);
    if (m2) {
      const pct = Number(m2[1]);
      if (Number.isFinite(pct) && pct > 0 && pct < 90) return pct;
    }
  }
  return 0;
}

function parseDocUsdAmount(raw: string): number {
  const str = String(raw || '').trim();
  if (!str) return 0;
  const isIdr = /\b(?:idr|rp)\b/i.test(str);
  // Look for explicit currency amount first: "$ 47.91", "USD 47.91", "47.91 USD"
  const usdMatch =
    str.match(/\$\s*([\d.,]+)/) ||
    str.match(/\bUSD\s*([\d.,]+)/i) ||
    str.match(/([\d.,]+)\s*USD\b/i) ||
    str.match(/([\d.,]+)/);
  if (!usdMatch?.[1]) return 0;
  const cleaned = usdMatch[1];
  let num: number;
  if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    num = Number(cleaned.replace(/\./g, ''));
  } else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
    num = Number(cleaned.replace(/,/g, ''));
  } else {
    num = Number(cleaned.replace(/,/g, ''));
  }
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (isIdr || num > 10_000) {
    return roundPrice(num / 16_000);
  }
  return roundPrice(num);
}

function applyPercentDiscount(price: number, discountPercent: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (!discountPercent || discountPercent <= 0) return roundPrice(price);
  return roundPrice(price * (1 - discountPercent / 100));
}

function parseExplicitGroupTierLines(
  lines: string[],
  discountPercent: number
): { rawTiers: TourJsonPackageTier[]; discountedTiers: TourJsonPackageTier[] } {
  const entries: Array<{ min: number; explicitMax?: number; rawPrice: number }> = [];

  for (const rawLine of lines) {
    const line = cleanBulletLine(rawLine);
    if (!line || /^note\b/i.test(line)) continue;

    // Match range or single group count + price:
    // e.g. "Group of 2 Person: $ 47.91 USD / Person"
    // e.g. "2-3 Person: $45" or "4 Pax: $38.50" or "10+ persons: $34.50"
    const groupMatch = line.match(
      /^(?:group\s+of\s+)?(\d{1,2})\s*(?:(?:-|to|–)\s*(\d{1,2})|(\+))?\s*(?:persons?|people|pax|guests?|adults?)?\s*[:=\-–]?\s*(.*)$/i
    );
    if (!groupMatch) continue;
    const min = parseInt(groupMatch[1], 10);
    const explicitMax = groupMatch[2]
      ? parseInt(groupMatch[2], 10)
      : groupMatch[3]
      ? 99
      : undefined;
    const pricePart = groupMatch[4] || '';
    if (!/[\$\d]/.test(pricePart)) continue;
    const rawPrice = parseDocUsdAmount(pricePart);
    if (min >= 1 && rawPrice > 0) {
      entries.push({ min, explicitMax, rawPrice });
    }
  }

  if (entries.length === 0) {
    return { rawTiers: [], discountedTiers: [] };
  }

  // Sort ascending by min participants to compute contiguous maxParticipants cleanly
  const sortedAsc = [...entries].sort((a, b) => a.min - b.min);
  const rawTiersAsc: TourJsonPackageTier[] = sortedAsc.map((entry, idx) => {
    const next = sortedAsc[idx + 1];
    let max: number;
    if (entry.explicitMax && entry.explicitMax >= entry.min) {
      max = entry.explicitMax;
    } else if (!next) {
      max = 99;
    } else {
      max = Math.max(entry.min, next.min - 1);
    }
    return {
      minParticipants: entry.min,
      maxParticipants: max,
      adultPrice: roundPrice(entry.rawPrice),
      childPrice: roundPrice(entry.rawPrice),
    };
  });

  // Latest schema orders tiers descending by minParticipants (e.g. 10-99, 8-9, 6-7, 4-5, 2-3)
  const rawTiers = [...rawTiersAsc].sort((a, b) => b.minParticipants - a.minParticipants);
  const discountedTiers = rawTiers.map((t) => {
    const p = applyPercentDiscount(t.adultPrice, discountPercent);
    return { ...t, adultPrice: p, childPrice: p };
  });

  return { rawTiers, discountedTiers };
}

function parsePricedAddOnLines(
  lines: string[],
  discountPercent: number
): { rawAddOns: TourJsonCustomAddOn[]; discountedAddOns: TourJsonCustomAddOn[] } {
  const rawAddOns: TourJsonCustomAddOn[] = [];

  lines.forEach((rawLine, idx) => {
    const line = cleanBulletLine(rawLine);
    if (!line || /^note\b/i.test(line)) return;

    // Match: "Ubud Swing Single: $ 14.18 USD / Person" or "Ubud Water Rafting adventure & lunch $ 22.90 USD / Person"
    const match = line.match(
      /^(.*?)\s*(?:[:=\-–]\s*|\s+(?=\$|USD\b|IDR\b|Rp\.?\b))(\$?\s*[\d.,]+(?:\s*(?:USD|IDR|Rp))?(?:\s*\/\s*[a-zA-Z\s]+)?)$/i
    );
    if (!match) return;

    const rawName = match[1]
      .replace(/[:\-–\s]+$/, '')
      .replace(/\bSinge\b/g, 'Single')
      .replace(/\bDeparature\b/gi, 'Departure')
      .trim();
    const priceChunk = match[2].trim();
    const rawPrice = parseDocUsdAmount(priceChunk);
    if (!rawName || rawPrice <= 0) return;

    const lowerChunk = priceChunk.toLowerCase();
    const unit: 'per person' | 'per booking' | 'per car' = /\/\s*car\b|per\s+car\b/.test(lowerChunk)
      ? 'per car'
      : /\/\s*(?:booking|group|order)\b|per\s+(?:booking|group)\b/.test(lowerChunk)
      ? 'per booking'
      : 'per person';

    rawAddOns.push({
      id: `tour_addon_${Date.now() + idx}_${Math.random().toString(36).slice(2, 7)}`,
      name: rawName,
      unit,
      image: '',
      price: rawPrice,
      scope: 'tour',
      description: '',
    });
  });

  const discountedAddOns = rawAddOns.map((a) => ({
    ...a,
    price: applyPercentDiscount(a.price, discountPercent),
  }));

  return { rawAddOns, discountedAddOns };
}

function extractTimeSlotsFromText(text: string): string[] {
  const slots: string[] = [];
  const regex = /\b(\d{1,2})[:.](\d{2})\s*(AM|PM)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    let hour = parseInt(match[1], 10);
    const minute = match[2];
    const ampm = (match[3] || '').toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23) {
      const hhmm = `${String(hour).padStart(2, '0')}:${minute}`;
      if (!slots.includes(hhmm)) slots.push(hhmm);
    }
  }
  return slots.slice(0, 4);
}

function parseBulletBlocks(lines: string[]): Array<{ heading: string; bodyLines: string[] }> {
  const blocks: Array<{ heading: string; bodyLines: string[] }> = [];
  let current: { heading: string; bodyLines: string[] } | null = null;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (/^[●•\-–—]\s*\S/.test(trimmed)) {
      const heading = trimmed.replace(/^[●•\-–—]\s*/, '').trim();
      current = { heading, bodyLines: [] };
      blocks.push(current);
    } else if (current) {
      current.bodyLines.push(trimmed);
    } else {
      current = { heading: trimmed, bodyLines: [] };
      blocks.push(current);
    }
  }
  return blocks;
}

export function parseTourDocumentToJson(
  rawDoc: string,
  options?: {
    fallbackPrice?: string | number;
    autoGroupTiers?: boolean;
    supplierName?: string;
    contactEmail?: string;
    contactPhone?: string;
    status?: 'published' | 'draft';
    includeAddonPackages?: boolean;
  }
): ParsedDocumentResult {
  const normalizedDoc = preprocessPastedTourText(rawDoc);
  const lines = normalizedDoc.split('\n');
  const sections = new Map<DocSectionKey, string[]>();
  const detectedSections: string[] = [];
  let activeSection: DocSectionKey = 'unknown';

  for (const rawLine of lines) {
    const headingMatch = matchTopSectionHeading(rawLine);
    if (headingMatch) {
      activeSection = headingMatch.key;
      if (!sections.has(activeSection)) {
        sections.set(activeSection, []);
        detectedSections.push(activeSection);
      }
      if (headingMatch.preserveSubheading) {
        sections.get(activeSection)!.push(`• ${headingMatch.preserveSubheading}`);
      }
      if (headingMatch.inlineValue) {
        sections.get(activeSection)!.push(headingMatch.inlineValue);
      }
      continue;
    }
    if (activeSection !== 'unknown') {
      sections.get(activeSection)!.push(rawLine);
    }
  }

  const getLines = (key: DocSectionKey): string[] =>
    (sections.get(key) || []).map((l) => l.trim()).filter(Boolean);

  const getParagraphs = (key: DocSectionKey): string[] => {
    const rawLines = sections.get(key) || [];
    const paragraphs: string[] = [];
    let buf: string[] = [];
    for (const l of rawLines) {
      const t = l.trim();
      if (!t) {
        if (buf.length > 0) {
          paragraphs.push(buf.join(' '));
          buf = [];
        }
      } else {
        buf.push(t);
      }
    }
    if (buf.length > 0) paragraphs.push(buf.join(' '));
    return paragraphs;
  };

  // 1. Title
  const titleLines = getLines('title');
  const firstMeaningfulLine = lines
    .map((l) => l.trim())
    .find((l) => l && !/^data[\s\-–]+/i.test(l) && !matchTopSectionHeading(l));
  const title = (titleLines[0] || firstMeaningfulLine || 'Private Bali Guided Tour Experience')
    .replace(/\.+$/, '')
    .trim();

  // 2. Description
  const shortParas = getParagraphs('short_description');
  const fullParas = getParagraphs('full_description');
  const combinedDesc =
    fullParas.length > 0
      ? fullParas.join('\n\n')
      : shortParas.length > 0
      ? shortParas.join('\n\n')
      : '';

  // 3. Highlights, Inclusions, Exclusions
  const highlights = getLines('highlights').map(cleanBulletLine).filter(Boolean);
  const inclusions = getLines('inclusions').map(cleanBulletLine).filter(Boolean);
  const exclusions = getLines('exclusions').map(cleanBulletLine).filter(Boolean);

  // 4. Itinerary -> package-level steps with time & stepNumber
  const rawItinLines = sections.get('itinerary') || [];
  const hasBulletBlocks = rawItinLines.some((l) => /^\s*[●•]/.test(l));
  let parsedSteps: TourJsonPackageItineraryStep[] = [];
  let detectedPickupTimes: string[] = [];

  if (hasBulletBlocks) {
    const blocks = parseBulletBlocks(rawItinLines);
    parsedSteps = blocks.map((block, idx) => {
      const cleanTitle = block.heading
        .replace(/^deparature$/i, 'Pick up from your accommodation')
        .replace(/^departure$/i, 'Pick up from your accommodation')
        .replace(/^cofee\b/i, 'Coffee')
        .replace(/^return$/i, 'Return to your accommodation');
      const body = block.bodyLines.join(' ').replace(/^\((.+)\)$/, '$1').trim();
      const timesInBody = extractTimeSlotsFromText(body);
      const isPickup = /pickup|pick\s*up|departure|deparature/i.test(block.heading) || /pick\s*up/i.test(body);
      if (isPickup && detectedPickupTimes.length === 0 && timesInBody.length > 0) {
        detectedPickupTimes = timesInBody;
      }
      const stepTime = timesInBody[0] ? timesInBody[0].replace(':', '.') : '';
      return {
        id: makeFactoryId('step', idx + 1),
        day: idx + 1,
        time: stepTime,
        image: '',
        title: cleanTitle,
        stepNumber: idx + 1,
        description: body,
        locationNote: '',
      };
    });
  } else {
    const simpleItin = parseItineraryToPackageSteps(rawItinLines.join('\n'), title);
    parsedSteps = simpleItin.steps;
    detectedPickupTimes = simpleItin.detectedTimeSlots;
  }

  const itineraryTextForSync = parsedSteps
    .map((s) => `${s.time ? `${s.time.replace('.', ':')} - ` : ''}${s.title}${s.description ? `: ${s.description}` : ''}`)
    .join('\n');

  // 5. Important Information sub-sections (What to Wear, What to Bring, Not suitable for, Not Allowed, Know before you go)
  const impBlocks = parseBulletBlocks(sections.get('important_info') || []);
  let whatToWear: string[] = [];
  let whatToBring: string[] = [];
  let notSuitableFor: string[] = [];
  let notAllowed: string[] = [];
  let knowBeforeYouGo: string[] = [];
  let inKnowBeforeYouGo = false;

  for (const b of impBlocks) {
    const h = b.heading.toLowerCase();
    const items = b.bodyLines.map(cleanBulletLine).filter(Boolean);
    if (/what\s*to\s*wear|dress|pakaian/i.test(h)) {
      inKnowBeforeYouGo = false;
      whatToWear.push(...items);
    } else if (/what\s*to\s*bring|yang\s*harus\s*dibawa/i.test(h)) {
      inKnowBeforeYouGo = false;
      whatToBring.push(...items);
    } else if (/not\s*suitable/i.test(h)) {
      inKnowBeforeYouGo = false;
      notSuitableFor.push(...items);
    } else if (/not\s*allowed|prohibited/i.test(h)) {
      inKnowBeforeYouGo = false;
      notAllowed.push(...items);
    } else if (/know\s*before\s*you\s*go|before\s*you\s*book/i.test(h)) {
      inKnowBeforeYouGo = true;
      knowBeforeYouGo.push(...items);
    } else if (inKnowBeforeYouGo) {
      // Bullet items inside Know before you go (each prefixed with •)
      knowBeforeYouGo.push(cleanBulletLine(b.heading));
      if (items.length > 0) knowBeforeYouGo.push(...items);
    } else {
      knowBeforeYouGo.push(...(items.length > 0 ? items : [cleanBulletLine(b.heading)]));
    }
  }

  // Detect pickup areas for meetingPoint from Know before you go
  const pickupAreaLine = knowBeforeYouGo.find((l) => /hotel\s*pick\s*up|pick\s*up.*area/i.test(l)) || '';

  // 6. Policy & Terms (Confirmation, Cancellation policy, Booking changes policy)
  const policyBlocks = parseBulletBlocks(sections.get('policy') || []);
  const policyParagraphs: string[] = [];
  for (const b of policyBlocks) {
    const cleanH = cleanBulletLine(b.heading);
    const bodyStr = b.bodyLines.map(cleanBulletLine).filter(Boolean).join(' ');
    if (cleanH && bodyStr) {
      policyParagraphs.push(`${cleanH}: ${bodyStr}`);
    } else if (bodyStr) {
      policyParagraphs.push(bodyStr);
    } else if (cleanH) {
      policyParagraphs.push(cleanH);
    }
  }

  const importantInfoParts: string[] = [];
  if (notSuitableFor.length > 0) {
    importantInfoParts.push(`Not suitable for: ${notSuitableFor.join(', ')}.`);
  }
  if (notAllowed.length > 0) {
    importantInfoParts.push(`Not allowed: ${notAllowed.join(', ')}.`);
  }
  if (knowBeforeYouGo.length > 0) {
    importantInfoParts.push(`Know before you go:\n${knowBeforeYouGo.map((k) => `• ${k}`).join('\n')}`);
  }
  if (policyParagraphs.length > 0) {
    importantInfoParts.push(...policyParagraphs);
  }

  // 7. Discount Note + Pricing Tiers + Priced Add-ons
  const rawPackageLines = getLines('packages');
  const rawAddonLines = getLines('addons');
  const discountPercent = extractDiscountPercentFromLines([
    ...rawPackageLines,
    ...rawAddonLines,
    ...lines,
  ]);

  const { rawTiers, discountedTiers: explicitTiers } = parseExplicitGroupTierLines(
    rawPackageLines,
    discountPercent
  );
  const { rawAddOns, discountedAddOns: explicitAddOns } = parsePricedAddOnLines(
    rawAddonLines,
    discountPercent
  );

  // Non-priced addon names (used for combo packages only if addons do not have standalone prices)
  const unpricedAddonItems =
    explicitAddOns.length === 0 ? rawAddonLines.map(cleanBulletLine).filter(Boolean) : [];
  const cleanedPackageLines = rawPackageLines
    .map(cleanBulletLine)
    .filter((l) => l && !/^note\b/i.test(l));

  const fallbackPrice = String(options?.fallbackPrice ?? '').trim() || '65';
  const includeAddonPackages = options?.includeAddonPackages !== false;
  const basePackageName =
    title
      .replace(/^(?:bali:\s*|private\s+)/i, '')
      .replace(/\s*(?:&|and|with)\s+optional.*$/i, '')
      .replace(/[.\s]+$/, '')
      .trim() || title;

  const baseNumericPrice = Number(fallbackPrice.replace(/[^0-9.]/g, '')) || 65;
  const estimateAddonSurcharge = (addonName: string): number => {
    const l = addonName.toLowerCase();
    if (/atv|quad|rafting|jeep|4wd|volcano/.test(l)) return 35;
    if (/hot\s*spring|spa|massage/.test(l)) return 20;
    if (/waterfall|swing|cafe|coffee|temple|terrace/.test(l)) return 15;
    return 20;
  };

  const formPackages: TourJsonPackageInput[] = [];
  if (explicitTiers.length > 0) {
    // Explicit group tiers belong to the main tour package
    const tierSpec = explicitTiers
      .map((t) =>
        t.minParticipants === t.maxParticipants
          ? `${t.minParticipants}: ${t.adultPrice}`
          : `${t.minParticipants}-${t.maxParticipants}: ${t.adultPrice}`
      )
      .join(', ');
    formPackages.push({
      id: 'doc-pkg-1',
      name: basePackageName,
      price: tierSpec,
    });
  } else if (cleanedPackageLines.length > 0) {
    for (let i = 0; i < cleanedPackageLines.length; i++) {
      const line = cleanedPackageLines[i];
      const priceMatch = line.match(/^(.*?)\s*[:=\-–]\s*(.+)$/);
      if (priceMatch && /\d/.test(priceMatch[2])) {
        const parsedAmount = applyPercentDiscount(
          parseDocUsdAmount(priceMatch[2]),
          discountPercent
        );
        formPackages.push({
          id: `doc-pkg-${i + 1}`,
          name: priceMatch[1].trim() || `Option ${i + 1}`,
          price: parsedAmount > 0 ? String(parsedAmount) : priceMatch[2].trim(),
        });
      } else {
        formPackages.push({
          id: `doc-pkg-${i + 1}`,
          name: line,
          price: fallbackPrice,
        });
      }
    }
  } else {
    formPackages.push({
      id: 'doc-pkg-1',
      name: basePackageName,
      price: fallbackPrice,
    });
    if (includeAddonPackages && unpricedAddonItems.length > 0) {
      const isSimpleNumericFallback = /^\s*\$?\d+(?:\.\d+)?\s*$/.test(fallbackPrice);
      unpricedAddonItems.forEach((addon, idx) => {
        const comboPrice = isSimpleNumericFallback
          ? String(Math.round(baseNumericPrice + estimateAddonSurcharge(addon)))
          : fallbackPrice;
        formPackages.push({
          id: `doc-addon-pkg-${idx + 1}`,
          name: `${basePackageName} + ${addon}`,
          price: comboPrice,
        });
      });
    }
  }

  const baseJson = buildDefaultTourJson({
    title,
    itineraryText: itineraryTextForSync,
    packages: formPackages,
    autoGroupTiers: options?.autoGroupTiers ?? true,
    supplierName: options?.supplierName,
    contactEmail: options?.contactEmail,
    contactPhone: options?.contactPhone,
    status: options?.status || 'published',
  });

  const baseInclusions = inclusions.length > 0 ? inclusions : baseJson.packages[0].inclusions;
  const baseExclusions = exclusions.length > 0 ? exclusions : baseJson.packages[0].exclusions;
  const packageImportantInfo =
    importantInfoParts.length > 0
      ? importantInfoParts.join('\n\n')
      : baseJson.packages[0].importantInfo;

  const buildFullInfoSections = (needsExtraClothes: boolean): TourJsonImportantInfoSection[] => {
    const secs = buildDefaultImportantInfoSections(title, {
      whatToWear,
      whatToBring,
      needsExtraClothes,
    });
    if (notSuitableFor.length > 0) {
      secs.push({ title: 'Not Suitable For', content: [...notSuitableFor] });
    }
    if (notAllowed.length > 0) {
      secs.push({ title: 'Not Allowed', content: [...notAllowed] });
    }
    return secs;
  };

  const finalPackages: TourJsonPackage[] = baseJson.packages.map((pkg, idx) => {
    const addonForPkg =
      explicitTiers.length === 0 &&
      cleanedPackageLines.length === 0 &&
      includeAddonPackages &&
      idx > 0
        ? unpricedAddonItems[idx - 1]
        : undefined;

    if (addonForPkg) {
      const custom = buildComboPackageCustomization(addonForPkg, parsedSteps, baseInclusions);
      return {
        ...pkg,
        details: custom.details,
        description: custom.details,
        itinerary: custom.steps,
        inclusions: custom.inclusions,
        exclusions: [...baseExclusions],
        meetingPoint: pickupAreaLine || pkg.meetingPoint,
        importantInfo: packageImportantInfo,
        importantInfoSections: buildFullInfoSections(custom.needsExtraClothes),
      };
    }

    const summary = shortParas[0] || pkg.description;
    return {
      ...pkg,
      tiers: idx === 0 && explicitTiers.length > 0 ? explicitTiers : pkg.tiers,
      details: summary,
      description: summary,
      itinerary: parsedSteps.map((s, sIdx) => ({
        ...s,
        id: makeFactoryId('step', idx * 20 + sIdx + 1),
      })),
      inclusions: [...baseInclusions],
      exclusions: [...baseExclusions],
      meetingPoint: pickupAreaLine || pkg.meetingPoint,
      importantInfo: packageImportantInfo,
      importantInfoSections: buildFullInfoSections(
        /hot\s*spring|rafting|atv|waterfall|swim/i.test(pkg.name)
      ),
    };
  });

  // What to Expect cards (explicit section or auto-derived from itinerary & combos)
  const wteBlocks = parseBulletBlocks(sections.get('what_to_expect') || []);
  const whatToExpect: TourJsonWhatToExpectItem[] =
    wteBlocks.length > 0
      ? wteBlocks.map((b, idx) => ({
          id: makeFactoryId('wte', idx + 1),
          image: '',
          title: b.heading,
          description: b.bodyLines.join(' ') || `Experience ${b.heading} during your tour.`,
        }))
      : buildDefaultWhatToExpect(
          title,
          parsedSteps,
          unpricedAddonItems.length > 0 ? unpricedAddonItems : explicitAddOns.map((a) => a.name)
        );

  const durationOverride = getLines('duration')[0];
  const locationOverride = getLines('location')[0];

  const finalTour: TourJsonOutput = {
    ...baseJson,
    title,
    slug: slugifyTourTitle(title),
    duration: durationOverride || baseJson.duration,
    location: locationOverride || baseJson.location,
    description: combinedDesc || baseJson.description,
    highlights: highlights.length > 0 ? highlights : baseJson.highlights,
    timeSlots: detectedPickupTimes.length > 0 ? detectedPickupTimes : baseJson.timeSlots,
    packages: finalPackages,
    customAddOns: explicitAddOns,
    regularPrice: getCheapestPackagePriceRange(finalPackages).lowestPrice,
    discountPrice: getCheapestPackagePriceRange(finalPackages).highestPriceInCheapestPackage,
    whatToExpect,
  };

  return {
    tour: finalTour,
    formSync: {
      title,
      itineraryText: itineraryTextForSync,
      packages: formPackages,
    },
    detectedSections,
    extractedMeta: {
      discountPercent,
      rawTiers,
      explicitTiers,
      rawAddOns,
      explicitAddOns,
      notAllowed,
      notSuitableFor,
      whatToBring,
      whatToWear,
      knowBeforeYouGo,
      policyParagraphs,
      meetingPoint: pickupAreaLine,
    },
  };
}

// ---------------------------------------------------------------------------
// Deterministic Final JSON Compiler from User-Approved Draft
// Guarantees 100% schema fidelity after user reviews & approves AI suggestion
// ---------------------------------------------------------------------------
export function buildTourJsonFromApprovedDraft(
  draft: TourJsonOutput,
  options?: {
    supplierName?: string;
    contactEmail?: string;
    contactPhone?: string;
    status?: 'published' | 'draft';
  }
): TourJsonOutput {
  const cleanTitle = String(draft.title || '').trim() || 'Private Bali Guided Tour Experience';
  const cleanLocation = String(draft.location || '').trim() || inferLocation(cleanTitle, draft.description || '');
  const cleanDuration = String(draft.duration || '').trim() || '8 hours';

  const normalizedPackages: TourJsonPackage[] = (
    Array.isArray(draft.packages) && draft.packages.length > 0
      ? draft.packages
      : [
          {
            id: makeFactoryId('pkg', 1),
            name: cleanTitle,
            tiers: parsePackagePriceTiers('65', true),
            details: `Experience ${cleanTitle} with private hotel pickup and a local guide.`,
            itinerary: [],
            exclusions: ['Other personal expenses', 'Tip and gratuities'],
            inclusions: ['Round-trip transfer from and to your hotel', 'English-speaking guide'],
            description: `Experience ${cleanTitle} with private hotel pickup and a local guide.`,
            bookingModel: 'tiered' as const,
            meetingPoint: '',
            importantInfo: buildDefaultImportantInfo(
              cleanTitle,
              options?.supplierName,
              options?.contactEmail,
              options?.contactPhone
            ),
            meetingPointType: 'Pick up Location' as const,
            importantInfoSections: buildDefaultImportantInfoSections(cleanTitle),
          },
        ]
  ).map((pkg, pkgIdx) => {
    const pkgName = String(pkg.name || '').trim() || `Package ${pkgIdx + 1}`;
    const validTiers = (Array.isArray(pkg.tiers) ? pkg.tiers : [])
      .map((t) => {
        const min = Math.max(1, Math.round(Number(t.minParticipants) || 1));
        const max = Math.max(min, Math.round(Number(t.maxParticipants) || min));
        const adult = roundPrice(Math.max(0, Number(t.adultPrice) || 0));
        const child = roundPrice(
          Number.isFinite(Number(t.childPrice)) && Number(t.childPrice) >= 0
            ? Number(t.childPrice)
            : adult
        );
        return {
          adultPrice: adult,
          childPrice: child,
          maxParticipants: max,
          minParticipants: min,
        };
      })
      .filter((t) => t.adultPrice > 0)
      .sort((a, b) => b.minParticipants - a.minParticipants);

    const tiers = validTiers.length > 0 ? validTiers : parsePackagePriceTiers('65', true);

    const itinerary = (Array.isArray(pkg.itinerary) ? pkg.itinerary : [])
      .filter((s) => s && String(s.title || '').trim())
      .map((s, stepIdx) => ({
        id: s.id || makeFactoryId('step', pkgIdx * 20 + stepIdx + 1),
        day: Math.max(1, Math.round(Number(s.day) || stepIdx + 1)),
        time: normalizeStepTime(s.time),
        image: String(s.image || '').trim(),
        title: String(s.title).trim(),
        stepNumber: stepIdx + 1,
        description: String(s.description || '').trim(),
        locationNote: String(s.locationNote || '').trim(),
      }));

    const inclusions = (Array.isArray(pkg.inclusions) ? pkg.inclusions : [])
      .map((x) => String(x || '').trim())
      .filter(Boolean);

    const exclusions = (Array.isArray(pkg.exclusions) ? pkg.exclusions : [])
      .map((x) => String(x || '').trim())
      .filter(Boolean);

    const importantInfoSections = (
      Array.isArray(pkg.importantInfoSections) ? pkg.importantInfoSections : []
    )
      .map((sec) => ({
        title: String(sec?.title || '').trim(),
        content: (Array.isArray(sec?.content) ? sec.content : [])
          .map((c) => String(c || '').trim())
          .filter(Boolean),
      }))
      .filter((sec) => sec.title && sec.content.length > 0);

    const details =
      String(pkg.details || pkg.description || '').trim() ||
      `Experience ${pkgName} with private transfers and a local guide.`;

    const inferredTransferMode: 'meet_on_location' | 'shared_transfer' | 'private_transfer' =
      pkg.transferMode === 'meet_on_location' ||
      pkg.transferMode === 'shared_transfer' ||
      pkg.transferMode === 'private_transfer'
        ? pkg.transferMode
        : pkg.meetingPointType === 'Meeting Point'
        ? /shared|group|shuttle/i.test(pkgName)
          ? 'shared_transfer'
          : 'meet_on_location'
        : 'private_transfer';

    return {
      id: pkg.id || makeFactoryId('pkg', pkgIdx + 1),
      name: pkgName,
      tiers,
      details,
      itinerary,
      exclusions: exclusions.length > 0 ? exclusions : ['Other personal expenses', 'Tip and gratuities'],
      inclusions,
      description: String(pkg.description || details).trim(),
      bookingModel: pkg.bookingModel || 'tiered',
      meetingPoint: String(pkg.meetingPoint || '').trim(),
      importantInfo:
        String(pkg.importantInfo || '').trim() ||
        buildDefaultImportantInfo(
          cleanTitle,
          options?.supplierName,
          options?.contactEmail,
          options?.contactPhone
        ),
      meetingPointType:
        inferredTransferMode === 'private_transfer' ? 'Pick up Location' : 'Meeting Point',
      transferMode: inferredTransferMode,
      ...(typeof pkg.ticketsIncluded === 'boolean' ? { ticketsIncluded: pkg.ticketsIncluded } : {}),
      ...(pkg.meetingPointMapUrl ? { meetingPointMapUrl: String(pkg.meetingPointMapUrl).trim() } : {}),
      ...(pkg.pickupCoverage ? { pickupCoverage: String(pkg.pickupCoverage).trim() } : {}),
      ...(pkg.baseVehicleLabel ? { baseVehicleLabel: String(pkg.baseVehicleLabel).trim() } : {}),
      allowTransportUpgrade:
        typeof pkg.allowTransportUpgrade === 'boolean'
          ? pkg.allowTransportUpgrade
          : inferredTransferMode !== 'meet_on_location',
      importantInfoSections:
        importantInfoSections.length > 0
          ? importantInfoSections
          : buildDefaultImportantInfoSections(cleanTitle, {
              needsExtraClothes: /hot\s*spring|rafting|atv|waterfall|swim/i.test(pkgName),
            }),
    };
  });

  const highlights = (Array.isArray(draft.highlights) ? draft.highlights : [])
    .map((h) => String(h || '').replace(/^[*•\-–—]+\s*/, '').trim())
    .filter(Boolean);

  const timeSlots = (Array.isArray(draft.timeSlots) ? draft.timeSlots : [])
    .map((s) => String(s || '').trim().replace('.', ':'))
    .filter((s) => /^\d{1,2}:\d{2}$/.test(s))
    .map((s) => (s.length === 4 ? `0${s}` : s));

  const languages = (Array.isArray(draft.languages) ? draft.languages : [])
    .map((l) => String(l || '').trim())
    .filter(Boolean);

  const whatToExpect = (Array.isArray(draft.whatToExpect) ? draft.whatToExpect : [])
    .filter((w) => w && String(w.title || '').trim())
    .map((w, idx) => ({
      id: w.id || makeFactoryId('wte', idx + 1),
      image: String(w.image || '').trim(),
      title: String(w.title).trim(),
      description: String(w.description || '').trim(),
    }));

  const faqs = (Array.isArray(draft.faqs) ? draft.faqs : [])
    .filter((f) => f && String(f.question || '').trim() && String(f.answer || '').trim())
    .map((f) => ({
      question: String(f.question).trim(),
      answer: String(f.answer).trim(),
    }));

  const customAddOns: TourJsonCustomAddOn[] = (
    Array.isArray(draft.customAddOns) ? draft.customAddOns : []
  )
    .filter((a) => a && String(a.name || '').trim())
    .map((a, idx) => ({
      id: a.id || `tour_addon_${Date.now() + idx}_${Math.random().toString(36).slice(2, 7)}`,
      name: String(a.name).trim(),
      unit:
        a.unit === 'per booking' || a.unit === 'per car' || a.unit === 'per item'
          ? a.unit
          : 'per person',
      ...(a.category ? { category: a.category } : {}),
      image: String(a.image || '').trim(),
      price: roundPrice(Math.max(0, Number(a.price) || 0)),
      scope: 'tour' as const,
      description: String(a.description || '').trim(),
    }));

  const extendedItinerary: TourJsonExtendedStop[] = (
    Array.isArray(draft.extendedItinerary) ? draft.extendedItinerary : []
  )
    .filter((s) => s && String(s.title || '').trim())
    .map((s, idx) => ({
      id: s.id || `ext_stop_${Date.now() + idx}_${Math.random().toString(36).slice(2, 6)}`,
      title: String(s.title).trim(),
      description: String(s.description || '').trim(),
      extraDuration: String(s.extraDuration || '').trim(),
      price: roundPrice(Math.max(0, Number(s.price) || 0)),
      unit: s.unit === 'per_person' ? 'per_person' : 'per_booking',
      image: String(s.image || '').trim(),
    }));

  return {
    faqs,
    slug: slugifyTourTitle(cleanTitle),
    title: cleanTitle,
    addOns: Array.isArray(draft.addOns) ? draft.addOns : [],
    status: options?.status || draft.status || 'published',
    gallery: Array.isArray(draft.gallery) ? draft.gallery : [],
    addOnIds: Array.isArray(draft.addOnIds) ? draft.addOnIds : [],
    duration: cleanDuration,
    labelIds: Array.isArray(draft.labelIds) ? draft.labelIds : [],
    location: cleanLocation,
    packages: normalizedPackages,
    itinerary: [],
    languages: languages.length > 0 ? languages : ['English'],
    timeSlots: timeSlots.length > 0 ? timeSlots : ['01:30', '02:30'],
    categoryId: String(draft.categoryId || ''),
    exclusions: [],
    highlights,
    inclusions: [],
    locationId: String(draft.locationId || ''),
    ...(draft.locationZone ? { locationZone: String(draft.locationZone).trim() } : {}),
    supplierId: String(draft.supplierId || ''),
    tourTypeId: String(draft.tourTypeId || ''),
    ...(draft.tourFormat === 'private' || draft.tourFormat === 'group'
      ? { tourFormat: draft.tourFormat }
      : {}),
    transports: Array.isArray(draft.transports) ? draft.transports : [],
    description: String(draft.description || '').trim(),
    maxCapacity: Number(draft.maxCapacity) || 0,
    bookingModel: draft.bookingModel || 'tiered',
    customAddOns,
    extendedItinerary,
    ...(draft.maxExtendedStops ? { maxExtendedStops: Number(draft.maxExtendedStops) } : {}),
    imageLabelId: String(draft.imageLabelId || ''),
    infoSections: [],
    meetingPoint: String(draft.meetingPoint || ''),
    priceLabelId: String(draft.priceLabelId || ''),
    regularPrice: getCheapestPackagePriceRange(normalizedPackages).lowestPrice,
    slotCapacity: Number(draft.slotCapacity) || 0,
    supplierName: (options?.supplierName ?? draft.supplierName ?? '').trim(),
    transportIds: Array.isArray(draft.transportIds) ? draft.transportIds : [],
    whatToExpect,
    discountPrice:
      Number(draft.discountPrice) > getCheapestPackagePriceRange(normalizedPackages).lowestPrice
        ? Number(draft.discountPrice)
        : getCheapestPackagePriceRange(normalizedPackages).highestPriceInCheapestPackage,
    featuredImage: String(draft.featuredImage || ''),
    importantInfo: '',
    locationMapUrl: String(draft.locationMapUrl || ''),
    urgencyPointIds: Array.isArray(draft.urgencyPointIds) ? draft.urgencyPointIds : [],
    belowTitleLabelId: String(draft.belowTitleLabelId || ''),
  };
}

/**
 * Converts an existing Tour record (from the catalog or the Tour Editor) into a
 * normalized TourJsonOutput draft ready for cloning and AI-assisted rewriting.
 */
export function convertTourToDraftJson(
  tour: Record<string, any>,
  options?: {
    asClone?: boolean;
    supplierName?: string;
    contactEmail?: string;
    contactPhone?: string;
  }
): TourJsonOutput {
  const rawTitle = String(tour?.title || '').trim() || 'Untitled Bali Tour';
  const title = options?.asClone && !/\(copy\)$/i.test(rawTitle) ? rawTitle : rawTitle;
  const topItinerary = Array.isArray(tour?.itinerary) ? tour.itinerary : [];
  const topInclusions = Array.isArray(tour?.inclusions)
    ? tour.inclusions.map((x: any) => String(x || '').trim()).filter(Boolean)
    : [];
  const topExclusions = Array.isArray(tour?.exclusions)
    ? tour.exclusions.map((x: any) => String(x || '').trim()).filter(Boolean)
    : [];

  const fallbackSteps: TourJsonPackageItineraryStep[] = topItinerary
    .filter((s: any) => s && String(s.title || '').trim())
    .map((s: any, idx: number) => ({
      id: String(s.id || makeFactoryId('step', idx + 1)),
      day: Math.max(1, Math.round(Number(s.day) || 1)),
      time: normalizeStepTime(s.time),
      image: String(s.image || '').trim(),
      title: String(s.title || '').trim(),
      stepNumber: Number(s.stepNumber) || idx + 1,
      description: String(s.description || '').trim(),
      locationNote: String(s.locationNote || '').trim(),
    }));

  const rawPackages = Array.isArray(tour?.packages) ? tour.packages : [];
  const packages: TourJsonPackage[] =
    rawPackages.length > 0
      ? rawPackages.map((pkg: any, pkgIdx: number) => {
          const pkgSteps: TourJsonPackageItineraryStep[] =
            Array.isArray(pkg?.itinerary) && pkg.itinerary.length > 0
              ? pkg.itinerary
                  .filter((s: any) => s && String(s.title || '').trim())
                  .map((s: any, sIdx: number) => ({
                    id: String(s.id || makeFactoryId('step', pkgIdx * 20 + sIdx + 1)),
                    day: Math.max(1, Math.round(Number(s.day) || 1)),
                    time: normalizeStepTime(s.time),
                    image: String(s.image || '').trim(),
                    title: String(s.title || '').trim(),
                    stepNumber: Number(s.stepNumber) || sIdx + 1,
                    description: String(s.description || '').trim(),
                    locationNote: String(s.locationNote || '').trim(),
                  }))
              : fallbackSteps.map((s, sIdx) => ({
                  ...s,
                  id: makeFactoryId('step', pkgIdx * 20 + sIdx + 1),
                }));

          const pkgInclusions =
            Array.isArray(pkg?.inclusions) && pkg.inclusions.length > 0
              ? pkg.inclusions.map((x: any) => String(x || '').trim()).filter(Boolean)
              : topInclusions;
          const pkgExclusions =
            Array.isArray(pkg?.exclusions) && pkg.exclusions.length > 0
              ? pkg.exclusions.map((x: any) => String(x || '').trim()).filter(Boolean)
              : topExclusions.length > 0
              ? topExclusions
              : ['Other personal expenses', 'Tip and gratuities'];

          const validTiers: TourJsonPackageTier[] = Array.isArray(pkg?.tiers)
            ? pkg.tiers
                .map((t: any) => ({
                  minParticipants: Math.max(1, Math.round(Number(t?.minParticipants) || 1)),
                  maxParticipants: Math.max(
                    1,
                    Math.round(Number(t?.maxParticipants) || Number(t?.minParticipants) || 1)
                  ),
                  adultPrice: roundPrice(Math.max(0, Number(t?.adultPrice) || 0)),
                  childPrice: roundPrice(
                    Math.max(0, Number(t?.childPrice ?? t?.adultPrice) || 0)
                  ),
                }))
                .filter((t: TourJsonPackageTier) => t.adultPrice > 0)
            : [];

          return {
            id: String(pkg?.id || makeFactoryId('pkg', pkgIdx + 1)),
            name: String(pkg?.name || '').trim() || `Package ${pkgIdx + 1}`,
            tiers:
              validTiers.length > 0
                ? validTiers
                : parsePackagePriceTiers(String(tour?.regularPrice || 65), true),
            details: String(pkg?.details || pkg?.description || '').trim(),
            itinerary: pkgSteps,
            inclusions: pkgInclusions,
            exclusions: pkgExclusions,
            description: String(pkg?.description || pkg?.details || '').trim(),
            bookingModel:
              pkg?.bookingModel === 'single_tandem' || pkg?.bookingModel === 'both'
                ? pkg.bookingModel
                : 'tiered',
            meetingPoint: String(pkg?.meetingPoint || tour?.meetingPoint || '').trim(),
            importantInfo: String(pkg?.importantInfo || tour?.importantInfo || '').trim(),
            meetingPointType:
              pkg?.meetingPointType === 'Meeting Point' ? 'Meeting Point' : 'Pick up Location',
            ...(pkg?.transferMode ? { transferMode: pkg.transferMode } : {}),
            ...(typeof pkg?.ticketsIncluded === 'boolean'
              ? { ticketsIncluded: pkg.ticketsIncluded }
              : {}),
            ...(pkg?.meetingPointMapUrl ? { meetingPointMapUrl: String(pkg.meetingPointMapUrl) } : {}),
            ...(pkg?.pickupCoverage ? { pickupCoverage: String(pkg.pickupCoverage) } : {}),
            ...(pkg?.baseVehicleLabel ? { baseVehicleLabel: String(pkg.baseVehicleLabel) } : {}),
            ...(typeof pkg?.allowTransportUpgrade === 'boolean'
              ? { allowTransportUpgrade: pkg.allowTransportUpgrade }
              : {}),
            importantInfoSections: Array.isArray(pkg?.importantInfoSections)
              ? pkg.importantInfoSections
              : Array.isArray(tour?.infoSections)
              ? tour.infoSections
              : [],
          };
        })
      : [
          {
            id: makeFactoryId('pkg', 1),
            name: title,
            tiers: parsePackagePriceTiers(String(tour?.regularPrice || 65), true),
            details: String(tour?.description || '').slice(0, 220),
            itinerary: fallbackSteps,
            inclusions: topInclusions,
            exclusions:
              topExclusions.length > 0
                ? topExclusions
                : ['Other personal expenses', 'Tip and gratuities'],
            description: String(tour?.description || '').slice(0, 220),
            bookingModel:
              tour?.bookingModel === 'single_tandem' || tour?.bookingModel === 'both'
                ? tour.bookingModel
                : 'tiered',
            meetingPoint: String(tour?.meetingPoint || '').trim(),
            importantInfo: String(tour?.importantInfo || '').trim(),
            meetingPointType: 'Pick up Location',
            importantInfoSections: Array.isArray(tour?.infoSections) ? tour.infoSections : [],
          },
        ];

  return buildTourJsonFromApprovedDraft(
    {
      faqs: Array.isArray(tour?.faqs) ? tour.faqs : [],
      slug: String(tour?.slug || slugifyTourTitle(title)),
      title,
      addOns: Array.isArray(tour?.addOns) ? tour.addOns : [],
      status: tour?.status === 'draft' ? 'draft' : 'published',
      gallery: Array.isArray(tour?.gallery) ? tour.gallery : [],
      addOnIds: Array.isArray(tour?.addOnIds) ? tour.addOnIds : [],
      duration: String(tour?.duration || '8 hours').trim(),
      labelIds: Array.isArray(tour?.labelIds) ? tour.labelIds : [],
      location: String(tour?.location || 'Bali, Indonesia').trim(),
      packages,
      itinerary: [],
      languages:
        Array.isArray(tour?.languages) && tour.languages.length > 0
          ? tour.languages
          : ['English'],
      timeSlots:
        Array.isArray(tour?.timeSlots) && tour.timeSlots.length > 0
          ? tour.timeSlots
          : ['08:00', '09:00'],
      categoryId: String(tour?.categoryId || ''),
      exclusions: [],
      highlights: Array.isArray(tour?.highlights) ? tour.highlights : [],
      inclusions: [],
      locationId: String(tour?.locationId || ''),
      ...(tour?.locationZone ? { locationZone: String(tour.locationZone) } : {}),
      supplierId: String(tour?.supplierId || ''),
      tourTypeId: String(tour?.tourTypeId || ''),
      ...(tour?.tourFormat === 'private' || tour?.tourFormat === 'group'
        ? { tourFormat: tour.tourFormat }
        : {}),
      transports: Array.isArray(tour?.transports) ? tour.transports : [],
      description: String(tour?.description || '').trim(),
      maxCapacity: Number(tour?.maxCapacity) || 0,
      bookingModel:
        tour?.bookingModel === 'single_tandem' || tour?.bookingModel === 'both'
          ? tour.bookingModel
          : 'tiered',
      customAddOns: Array.isArray(tour?.customAddOns) ? tour.customAddOns : [],
      extendedItinerary: Array.isArray(tour?.extendedItinerary) ? tour.extendedItinerary : [],
      ...(tour?.maxExtendedStops ? { maxExtendedStops: Number(tour.maxExtendedStops) } : {}),
      imageLabelId: String(tour?.imageLabelId || ''),
      infoSections: [],
      meetingPoint: String(tour?.meetingPoint || ''),
      priceLabelId: String(tour?.priceLabelId || ''),
      regularPrice: Number(tour?.regularPrice) || 0,
      slotCapacity: Number(tour?.slotCapacity) || 0,
      supplierName: String(tour?.supplierName || options?.supplierName || '').trim(),
      transportIds: Array.isArray(tour?.transportIds) ? tour.transportIds : [],
      whatToExpect: Array.isArray(tour?.whatToExpect) ? tour.whatToExpect : [],
      discountPrice: Number(tour?.discountPrice) || 0,
      featuredImage: String(tour?.featuredImage || ''),
      importantInfo: String(tour?.importantInfo || ''),
      locationMapUrl: String(tour?.locationMapUrl || ''),
      urgencyPointIds: Array.isArray(tour?.urgencyPointIds) ? tour.urgencyPointIds : [],
      belowTitleLabelId: String(tour?.belowTitleLabelId || ''),
    },
    {
      supplierName: String(tour?.supplierName || options?.supplierName || '').trim(),
      contactEmail: options?.contactEmail,
      contactPhone: options?.contactPhone,
      status: tour?.status === 'draft' ? 'draft' : 'published',
    }
  );
}
