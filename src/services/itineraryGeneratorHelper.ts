export interface NormalizedItineraryRequest {
  name: string;
  startDate: string;
  travelPeriod: string;
  duration: number;
  companion: string;
  partySize: number;
  travelStyle: string;
  budget: string;
  regions: string[];
  interests: string[];
  notes: string;
  from: string;
}

export interface AvailableTourContext {
  id: string;
  title: string;
  slug: string;
  category?: string;
  highlights?: string;
}

const cleanStr = (val: unknown, maxLen = 240): string =>
  String(val ?? '').trim().slice(0, maxLen);

const toStringList = (val: unknown, maxItems = 12): string[] => {
  if (Array.isArray(val)) {
    return val
      .map((item) => cleanStr(item, 80))
      .filter(Boolean)
      .slice(0, maxItems);
  }
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, maxItems);
  }
  return [];
};

export function normalizeItineraryRequest(userData: any): NormalizedItineraryRequest {
  const rawDuration = Number(userData?.duration ?? userData?.days ?? 5);
  const duration = Number.isFinite(rawDuration)
    ? Math.max(1, Math.min(21, Math.round(rawDuration)))
    : 5;

  const rawPartySize = Number(userData?.partySize ?? userData?.persons ?? 2);
  const partySize = Number.isFinite(rawPartySize)
    ? Math.max(1, Math.min(30, Math.round(rawPartySize)))
    : 2;

  const startDate = cleanStr(userData?.startDate || '', 40);
  const travelPeriod = cleanStr(
    userData?.travelPeriod || userData?.tripTiming || startDate || 'Flexible dates',
    120
  );

  const companion = cleanStr(
    userData?.companion || userData?.companions || (partySize === 1 ? 'Solo traveler' : 'Travel companions'),
    100
  );

  const travelStyle = cleanStr(
    userData?.travelStyle || userData?.experience || userData?.hotelType || 'Balanced Culture, Nature & Comfort',
    140
  );

  const budget = cleanStr(userData?.budget || 'Mid-Range Comfort', 100);

  const regions = toStringList(userData?.regions ?? userData?.places);
  const interests = toStringList(userData?.interests ?? userData?.hotspots);

  const noteParts = [
    cleanStr(userData?.notes, 500),
    cleanStr(userData?.food, 160) ? `Food preferences: ${cleanStr(userData?.food, 160)}` : '',
    cleanStr(userData?.hotelType, 120) && !userData?.travelStyle
      ? `Accommodation style: ${cleanStr(userData?.hotelType, 120)}`
      : '',
  ].filter(Boolean);

  return {
    name: cleanStr(userData?.name || 'Guest', 80) || 'Guest',
    startDate,
    travelPeriod,
    duration,
    companion,
    partySize,
    travelStyle,
    budget,
    regions: regions.length > 0 ? regions : ['Ubud', 'Uluwatu', 'Kintamani'],
    interests: interests.length > 0 ? interests : ['Temples & Culture', 'Waterfalls & Nature', 'Local Dining'],
    notes: noteParts.join(' | '),
    from: cleanStr(userData?.from || '', 80),
  };
}

export function buildItineraryPrompt(
  req: NormalizedItineraryRequest,
  availableTours: AvailableTourContext[]
): { systemInstruction: string; prompt: string; schemaHint: string } {
  const conciseTours = availableTours.slice(0, 12).map((t) => ({
    id: t.id,
    title: t.title,
    slug: t.slug,
    category: t.category || '',
    highlights: (t.highlights || '').slice(0, 140),
  }));

  const systemInstruction = `You are Didi, a senior Bali private trip concierge and local itinerary architect.
Design a realistic, geographically logical, deeply authentic Bali itinerary tailored to the guest.

RULES:
1. Keep daily routes geographically smart so guests do not waste hours zig-zagging across Bali traffic.
2. Create exactly ${req.duration} day entries in dailyPlans (Day 1 through Day ${req.duration}).
3. Keep each day crisp: 3 to 4 well-timed activities per day (activity, meal, hotel, or transport) with vivid 1-2 sentence descriptions.
4. Recommend specific, real Bali hotel/villa areas and realistic nightly price estimates matching their budget.
5. Where relevant, match 1 to 3 actual tours from the provided Available Tours list using their exact tourId, title, and slug. If none fit, return an empty array.
6. Return ONLY valid JSON matching the exact schema.`;

  const prompt = `Create a personalized ${req.duration}-day Bali itinerary for ${req.name}.

TRAVELER PROFILE:
- Traveler Name: ${req.name}
- Travel Dates / Timing: ${req.travelPeriod}
- Trip Duration: ${req.duration} days
- Joining: ${req.companion} (${req.partySize} ${req.partySize === 1 ? 'person' : 'people'} total)
- Travel Style: ${req.travelStyle}
- Budget Comfort: ${req.budget}
- Preferred Regions: ${req.regions.join(', ')}
- What Matters Most: ${req.interests.join(', ')}
${req.from ? `- Traveling From: ${req.from}` : ''}
${req.notes ? `- Special Notes: ${req.notes}` : ''}

AVAILABLE BOOKABLE TOURS (match exact tourId, title, slug when fitting):
${JSON.stringify(conciseTours)}

Build a seamless flow from arrival to departure with authentic dining, local timing tips, and realistic USD budget estimates.`;

  const schemaHint = `{
  "planTitle": "7-Day Bali Highlands & Coast Escape for Didi",
  "summary": "2-3 sentence warm overview tailored to the traveler.",
  "dailyPlans": [
    {
      "day": 1,
      "title": "Arrival & Ubud Sanctuary Settling In",
      "activities": [
        {
          "time": "02:00 PM",
          "title": "Airport Transfer to Ubud",
          "description": "Private air-conditioned transfer north through Gianyar craft villages to your hillside stay.",
          "type": "transport"
        }
      ],
      "accommodationRecommendation": {
        "name": "Komaneka at Bisma, Ubud",
        "reason": "Quiet jungle valley views within walking distance of central Ubud.",
        "estimatedPrice": "$180 - $240 / night"
      }
    }
  ],
  "recommendedTours": [
    {
      "tourId": "exact-id-from-list",
      "title": "Exact Tour Title",
      "reason": "Why this fits the guest's trip.",
      "slug": "exact-tour-slug"
    }
  ],
  "estimatedTotalBudget": {
    "amount": "$1,450 - $2,100 USD",
    "breakdown": "Accommodation, private driver & tours, dining, and temple entry fees for the group."
  },
  "travelTips": [
    "Carry small IDR notes for temple donations and village parking."
  ]
}`;

  return { systemInstruction, prompt, schemaHint };
}

const VALID_ACTIVITY_TYPES = new Set(['activity', 'hotel', 'meal', 'transport']);

export function normalizeItineraryResponse(
  raw: any,
  req: NormalizedItineraryRequest,
  availableTours: AvailableTourContext[]
) {
  const tourById = new Map(availableTours.map((t) => [t.id, t]));
  const tourBySlug = new Map(availableTours.map((t) => [t.slug, t]));

  const rawDays = Array.isArray(raw?.dailyPlans) ? raw.dailyPlans : [];
  const dailyPlans = rawDays.map((dayItem: any, idx: number) => {
    const rawActivities = Array.isArray(dayItem?.activities) ? dayItem.activities : [];
    const activities = rawActivities.map((act: any) => {
      const normalizedType = String(act?.type || 'activity').toLowerCase();
      return {
        time: cleanStr(act?.time || '09:00 AM', 40),
        title: cleanStr(act?.title || 'Local Experience', 160),
        description: cleanStr(act?.description || '', 500),
        type: (VALID_ACTIVITY_TYPES.has(normalizedType) ? normalizedType : 'activity') as
          | 'activity'
          | 'hotel'
          | 'meal'
          | 'transport',
      };
    });

    const acc = dayItem?.accommodationRecommendation || dayItem?.accommodation || {};
    return {
      day: Number(dayItem?.day) || idx + 1,
      title: cleanStr(dayItem?.title || `Day ${idx + 1} in Bali`, 160),
      activities,
      accommodationRecommendation: {
        name: cleanStr(acc?.name || 'Curated Local Boutique Stay', 160),
        reason: cleanStr(acc?.reason || 'Well located for this day’s route and travel style.', 300),
        estimatedPrice: cleanStr(acc?.estimatedPrice || 'Varies by season', 80),
      },
    };
  });

  const rawTours = Array.isArray(raw?.recommendedTours) ? raw.recommendedTours : [];
  const recommendedTours = rawTours
    .map((item: any) => {
      const matched =
        (item?.tourId && tourById.get(String(item.tourId))) ||
        (item?.slug && tourBySlug.get(String(item.slug)));
      if (!matched && !item?.slug && !item?.title) return null;
      return {
        tourId: matched?.id || cleanStr(item?.tourId, 120),
        title: matched?.title || cleanStr(item?.title, 180),
        reason: cleanStr(item?.reason || 'Recommended to match your Bali interests.', 320),
        slug: matched?.slug || cleanStr(item?.slug, 180),
      };
    })
    .filter((t: any): t is NonNullable<typeof t> => Boolean(t && t.title && t.slug))
    .slice(0, 4);

  const budgetObj = raw?.estimatedTotalBudget || {};
  const estimatedTotalBudget = {
    amount: cleanStr(
      typeof budgetObj === 'string' ? budgetObj : budgetObj?.amount || 'Custom quote available',
      120
    ),
    breakdown: cleanStr(
      typeof budgetObj === 'string'
        ? ''
        : budgetObj?.breakdown || `Estimated for ${req.partySize} ${req.partySize === 1 ? 'traveler' : 'travelers'} over ${req.duration} days.`,
      400
    ),
  };

  const travelTips = Array.isArray(raw?.travelTips)
    ? raw.travelTips.map((tip: any) => cleanStr(tip, 280)).filter(Boolean).slice(0, 8)
    : [];

  return {
    planTitle: cleanStr(raw?.planTitle || `${req.duration}-Day Bali Itinerary for ${req.name}`, 180),
    summary: cleanStr(
      raw?.summary ||
        `A tailored ${req.duration}-day Bali journey crafted around ${req.regions.join(', ')} for ${req.name}.`,
      600
    ),
    dailyPlans,
    recommendedTours,
    estimatedTotalBudget,
    travelTips,
  };
}
