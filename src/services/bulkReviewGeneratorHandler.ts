import { Type } from '@google/genai';
import type { AiProviderPreference } from '../lib/aiProviders.ts';
import {
  callStructuredAiJson,
  type AiExecutionMeta,
} from './aiProviderEngine.ts';

export const REVIEW_COUNTRIES = [
  'Australia',
  'United States',
  'United Kingdom',
  'Germany',
  'France',
  'Japan',
  'Singapore',
  'Malaysia',
  'China',
  'Indonesia',
  'Canada',
  'Netherlands',
  'South Korea',
  'India',
  'New Zealand',
  'Switzerland',
  'Italy',
  'Spain',
  'Sweden',
  'Ireland',
  'Norway',
  'Denmark',
  'Austria',
  'Belgium',
  'Brazil',
] as const;

export const REVIEW_TONES = [
  'Enthusiastic & Warm',
  'Detailed & Informative',
  'Short & Casual',
  'Family-Friendly',
  'Couple / Romantic',
  'Solo Traveler',
  'Adventure-Focused',
  'Photography & Scenic',
  'Balanced & Constructive',
] as const;

export type ReviewRatingProfile =
  | 'realistic_5_4'
  | 'five_star_only'
  | 'balanced_4_5'
  | 'varied_3_5';

export interface BulkReviewTourInput {
  id: string;
  title: string;
  location?: string;
  duration?: string;
  highlights?: string[];
  packages?: string[];
  description?: string;
}

export interface BulkReviewGenerateInput {
  count?: number;
  tours?: BulkReviewTourInput[];
  dateStart?: string;
  dateEnd?: string;
  countries?: string[];
  tones?: string[];
  ratingProfile?: ReviewRatingProfile;
  customInstructions?: string;
  providerPreference?: AiProviderPreference | string;
}

export interface GeneratedReviewItem {
  tourId: string;
  tourTitle: string;
  userName: string;
  nationality: string;
  tourDate: string;
  rating: number;
  title: string;
  comment: string;
  tone: string;
}

export interface BulkReviewGenerateResult {
  reviews: GeneratedReviewItem[];
  meta: AiExecutionMeta;
}

const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayUTC(): Date {
  const now = new Date();
  const todayUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(todayUtcMidnight - 24 * 60 * 60 * 1000);
}

function parseIsoDateUTC(raw?: string): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!ISO_DATE_ONLY_RE.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function clampDateRange(rawStart?: string, rawEnd?: string): { startMs: number; endMs: number } {
  const yesterday = getYesterdayUTC();
  const maxEndMs = yesterday.getTime();
  const minFloorMs = Date.UTC(2019, 0, 1);

  const parsedEnd = parseIsoDateUTC(rawEnd);
  let endMs = parsedEnd ? Math.min(parsedEnd.getTime(), maxEndMs) : maxEndMs;
  if (endMs < minFloorMs) endMs = maxEndMs;

  const defaultStartMs = Math.max(minFloorMs, endMs - 180 * 24 * 60 * 60 * 1000);
  const parsedStart = parseIsoDateUTC(rawStart);
  let startMs = parsedStart ? Math.max(minFloorMs, parsedStart.getTime()) : defaultStartMs;

  if (startMs > endMs) {
    startMs = Math.max(minFloorMs, endMs - 30 * 24 * 60 * 60 * 1000);
  }

  return { startMs, endMs };
}

function pickRandomDateBetween(startMs: number, endMs: number): string {
  const dayMs = 24 * 60 * 60 * 1000;
  const totalDays = Math.max(0, Math.floor((endMs - startMs) / dayMs));
  const offsetDays = totalDays > 0 ? Math.floor(Math.random() * (totalDays + 1)) : 0;
  return formatDateUTC(new Date(startMs + offsetDays * dayMs));
}

function pickRandomItem<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickRatingForProfile(profile: ReviewRatingProfile, tone: string): number {
  if (profile === 'five_star_only') return 5;
  if (tone === 'Balanced & Constructive') {
    return profile === 'varied_3_5' ? (Math.random() < 0.35 ? 3 : 4) : 4;
  }
  const r = Math.random();
  if (profile === 'balanced_4_5') {
    return r < 0.55 ? 5 : 4;
  }
  if (profile === 'varied_3_5') {
    if (r < 0.55) return 5;
    if (r < 0.85) return 4;
    return 3;
  }
  // realistic_5_4 (default)
  return r < 0.8 ? 5 : 4;
}

function stripHtmlTags(text: string): string {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeTours(rawTours: unknown): BulkReviewTourInput[] {
  if (!Array.isArray(rawTours)) return [];
  const cleaned: BulkReviewTourInput[] = [];
  const seen = new Set<string>();

  for (const item of rawTours) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const id = String(t.id || '').trim().slice(0, 120);
    const title = String(t.title || '').trim().slice(0, 180);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);

    const highlights = Array.isArray(t.highlights)
      ? t.highlights
          .map((h) => String(h || '').trim().slice(0, 140))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const packages = Array.isArray(t.packages)
      ? t.packages
          .map((p) => String(p || '').trim().slice(0, 100))
          .filter(Boolean)
          .slice(0, 5)
      : [];

    cleaned.push({
      id,
      title,
      location: String(t.location || '').trim().slice(0, 100),
      duration: String(t.duration || '').trim().slice(0, 60),
      highlights,
      packages,
      description: stripHtmlTags(String(t.description || '')).slice(0, 380),
    });

    if (cleaned.length >= 20) break;
  }

  return cleaned;
}

const BULK_REVIEW_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reviews: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          slot: { type: Type.INTEGER },
          userName: { type: Type.STRING },
          title: { type: Type.STRING },
          comment: { type: Type.STRING },
        },
        required: ['slot', 'userName', 'title', 'comment'],
      },
    },
  },
  required: ['reviews'],
};

const BULK_REVIEW_SCHEMA_HINT = `{
  "reviews": [
    {
      "slot": 1,
      "userName": "Culturally authentic traveler name matching the slot's country",
      "title": "Short natural headline (3-9 words)",
      "comment": "Authentic first-person traveler review (2-5 sentences, 70-420 characters) matching the assigned tour, rating, and tone"
    }
  ]
}`;

export async function generateBulkReviews(
  input: BulkReviewGenerateInput,
  env?: Record<string, any>
): Promise<BulkReviewGenerateResult> {
  const tours = sanitizeTours(input.tours);
  if (tours.length === 0) {
    const err: any = new Error('Please select at least one tour to map reviews to.');
    err.statusCode = 400;
    throw err;
  }

  const rawCount = Number(input.count ?? 5);
  const count = Number.isFinite(rawCount) ? Math.min(25, Math.max(1, Math.round(rawCount))) : 5;

  const allowedCountries = Array.isArray(input.countries) && input.countries.length > 0
    ? input.countries
        .map((c) => String(c || '').trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 35)
    : [...REVIEW_COUNTRIES];

  const allowedTones = Array.isArray(input.tones) && input.tones.length > 0
    ? input.tones
        .map((t) => String(t || '').trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 15)
    : [...REVIEW_TONES];

  const ratingProfile: ReviewRatingProfile =
    input.ratingProfile === 'five_star_only' ||
    input.ratingProfile === 'balanced_4_5' ||
    input.ratingProfile === 'varied_3_5' ||
    input.ratingProfile === 'realistic_5_4'
      ? input.ratingProfile
      : 'realistic_5_4';

  const customInstructions = String(input.customInstructions || '')
    .trim()
    .slice(0, 400);

  const { startMs, endMs } = clampDateRange(input.dateStart, input.dateEnd);

  // Pre-build randomized review slots server-side so dates (< today), countries,
  // tones, ratings, and tour mappings are genuinely randomized and strictly validated.
  interface ReviewSlot {
    slot: number;
    tour: BulkReviewTourInput;
    nationality: string;
    tourDate: string;
    tone: string;
    rating: number;
  }

  const slots: ReviewSlot[] = [];
  for (let i = 0; i < count; i++) {
    const tour = tours.length === 1 ? tours[0] : tours[i % tours.length];
    const nationality = pickRandomItem(allowedCountries);
    const tone = pickRandomItem(allowedTones);
    const tourDate = pickRandomDateBetween(startMs, endMs);
    const rating = pickRatingForProfile(ratingProfile, tone);

    slots.push({
      slot: i + 1,
      tour,
      nationality,
      tourDate,
      tone,
      rating,
    });
  }

  // Shuffle tour assignment when multiple tours are selected so slots aren't strictly periodic
  if (tours.length > 1) {
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmpTour = slots[i].tour;
      slots[i].tour = slots[j].tour;
      slots[j].tour = tmpTour;
    }
  }

  const tourCatalogBlock = tours
    .map((t, idx) => {
      const parts = [
        `Tour #${idx + 1}: "${t.title}"`,
        t.location ? `Location: ${t.location}` : '',
        t.duration ? `Duration: ${t.duration}` : '',
        t.highlights && t.highlights.length > 0 ? `Highlights: ${t.highlights.join('; ')}` : '',
        t.packages && t.packages.length > 0 ? `Packages: ${t.packages.join(', ')}` : '',
        t.description ? `Summary: ${t.description}` : '',
      ].filter(Boolean);
      return parts.join('\n  ');
    })
    .join('\n\n');

  const slotSpecBlock = slots
    .map(
      (s) =>
        `Slot ${s.slot}: Tour="${s.tour.title}" | Country="${s.nationality}" | Date="${s.tourDate}" | Rating=${s.rating}/5 | Tone="${s.tone}"`
    )
    .join('\n');

  const systemInstruction = `You are a travel review writer generating realistic, natural-sounding traveler reviews for real tours.
Follow these strict authenticity rules:
1. Generate EXACTLY ${slots.length} reviews, one for each numbered slot below.
2. Every reviewer name MUST be unique across the entire batch and culturally realistic for that slot's Country (mix formats naturally: some "First Last", some "First L.", some couples like "Tom & Sarah" when tone is Couple / Romantic).
3. Vary sentence structure, length, vocabulary, and opening lines dramatically so NO two reviews sound templated or repetitive. Avoid cliché AI phrases like "hidden gem", "exceeded all expectations", "unforgettable journey", "seamless from start to finish", or overusing exclamation marks.
4. Match the assigned Tone and Rating faithfully:
   - "Short & Casual": 2-3 punchy conversational sentences (~80-160 chars).
   - "Detailed & Informative": 4-5 helpful sentences mentioning specific logistics, timing, or stops (~220-420 chars).
   - "Balanced & Constructive" or 3-4 star ratings: genuinely positive overall but mention one realistic minor caveat (e.g., early pickup, steep stairs, humid weather, traffic, crowded viewpoint).
   - Reference real details from the mapped tour's title, location, highlights, or packages naturally.
5. Every comment must be at least 60 characters and under 500 characters, in natural English (with occasional light natural phrasing suited to the traveler's background).
6. Return ONLY valid JSON matching the required schema.`;

  const prompt = `TOURS CONTEXT:
${tourCatalogBlock}

${customInstructions ? `ADDITIONAL CONTEXT / PREFERENCES:\n${customInstructions}\n\n` : ''}GENERATE EXACTLY ${slots.length} REVIEWS FOR THESE SLOTS:
${slotSpecBlock}

Return JSON with a "reviews" array containing ${slots.length} objects, each with { "slot", "userName", "title", "comment" }.`;

  const aiResult = await callStructuredAiJson({
    prompt,
    systemInstruction,
    responseSchema: BULK_REVIEW_RESPONSE_SCHEMA,
    schemaHint: BULK_REVIEW_SCHEMA_HINT,
    providerPreference: input.providerPreference || 'auto',
    env,
  });

  const rawItems: any[] = Array.isArray(aiResult.parsed?.reviews)
    ? aiResult.parsed.reviews
    : Array.isArray(aiResult.parsed)
    ? aiResult.parsed
    : [];

  if (rawItems.length === 0) {
    const err: any = new Error('AI returned no reviews. Please try again.');
    err.statusCode = 502;
    throw err;
  }

  // Index AI output by slot number (falling back to positional index)
  const bySlot = new Map<number, any>();
  rawItems.forEach((item, idx) => {
    const slotNum = Number(item?.slot);
    if (Number.isInteger(slotNum) && slotNum >= 1 && slotNum <= slots.length && !bySlot.has(slotNum)) {
      bySlot.set(slotNum, item);
    } else if (!bySlot.has(idx + 1)) {
      bySlot.set(idx + 1, item);
    }
  });

  const yesterdayStr = formatDateUTC(getYesterdayUTC());
  const reviews: GeneratedReviewItem[] = [];

  for (const slot of slots) {
    const generated = bySlot.get(slot.slot);
    if (!generated) continue;

    const userName = String(generated.userName || '').trim().slice(0, 80);
    const title = String(generated.title || '').trim().slice(0, 140);
    const comment = String(generated.comment || '').trim().slice(0, 950);

    if (!userName || !comment) continue;

    // Final guarantee: tourDate is strictly before today
    const safeDate = slot.tourDate <= yesterdayStr ? slot.tourDate : yesterdayStr;

    reviews.push({
      tourId: slot.tour.id,
      tourTitle: slot.tour.title,
      userName,
      nationality: slot.nationality,
      tourDate: safeDate,
      rating: Math.min(5, Math.max(1, Math.round(slot.rating))),
      title: title || `Great experience on ${slot.tour.title.slice(0, 50)}`,
      comment,
      tone: slot.tone,
    });
  }

  if (reviews.length === 0) {
    const err: any = new Error('AI response could not be parsed into valid reviews. Please try again.');
    err.statusCode = 502;
    throw err;
  }

  // Sort preview by tourDate descending (newest past dates first)
  reviews.sort((a, b) => b.tourDate.localeCompare(a.tourDate));

  return {
    reviews,
    meta: {
      providerUsed: aiResult.providerUsed,
      providerName: aiResult.providerName,
      modelUsed: aiResult.modelUsed,
      fellBackFrom: aiResult.fellBackFrom,
      attemptedProviders: aiResult.attemptedProviders,
    },
  };
}
