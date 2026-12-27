import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  BookmarkCheck,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudSun,
  Compass,
  Copy,
  CornerUpLeft,
  Droplets,
  Flame,
  Heart,
  Home,
  Hotel,
  Landmark,
  Leaf,
  Loader2,
  LogIn,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  Mountain,
  Palmtree,
  Plus,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Star,
  Sun,
  Sunrise,
  Ticket,
  Umbrella,
  User,
  Users,
  Utensils,
  Wallet,
  Waves,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  addDoc,
  collection,
  db,
  getDocs,
  query,
  serverTimestamp,
  where,
} from '../lib/convexDb';
import { useAuth } from '../lib/AuthContext';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { generateItinerary, GeneratedItinerary } from '../services/geminiService';
import { Helmet } from 'react-helmet-async';
import { cn } from '../lib/utils';
import { Tour } from '../types';
import SmartImage from '../components/SmartImage';
import FormattedPrice from '../components/FormattedPrice';
import { getTourStartingPriceInfo } from '../lib/pricingUtils';

const PENDING_PLAN_STORAGE_KEY = 'bali_pending_itinerary_draft_v1';
const DURATION_PRESETS = [3, 5, 7, 10, 14];
const TOTAL_STEPS = 8;

interface TileOption {
  id: string;
  label: string;
  sub: string;
  icon: LucideIcon;
  badgeBg: string;
  iconColor: string;
  defaultCount?: number;
}

const COMPANION_OPTIONS: TileOption[] = [
  {
    id: 'Just me',
    label: 'just myself',
    sub: 'solo, own pace',
    icon: User,
    badgeBg: 'bg-[#FFD57A]',
    iconColor: 'text-[#4F3400]',
    defaultCount: 1,
  },
  {
    id: 'My partner',
    label: 'my partner',
    sub: 'for two, romantic',
    icon: Heart,
    badgeBg: 'bg-[#BFEBE6]',
    iconColor: 'text-[#124B47]',
    defaultCount: 2,
  },
  {
    id: 'My family',
    label: 'my family',
    sub: 'easy, all ages',
    icon: Home,
    badgeBg: 'bg-[#CBD6F6]',
    iconColor: 'text-[#1F2F61]',
    defaultCount: 4,
  },
  {
    id: 'My friends',
    label: 'my friends',
    sub: 'shared adventure',
    icon: Users,
    badgeBg: 'bg-[#E5C9B6]',
    iconColor: 'text-[#4B2B17]',
    defaultCount: 4,
  },
];

const STYLE_OPTIONS: TileOption[] = [
  {
    id: 'Relaxed & Scenic',
    label: 'relaxed & scenic',
    sub: 'unrushed mornings',
    icon: Sun,
    badgeBg: 'bg-[#FFD57A]',
    iconColor: 'text-[#4F3400]',
  },
  {
    id: 'Culture & Heritage',
    label: 'cultural & local',
    sub: 'temples, craft',
    icon: Landmark,
    badgeBg: 'bg-[#E5C9B6]',
    iconColor: 'text-[#4B2B17]',
  },
  {
    id: 'Active & Adventure',
    label: 'active & adventurous',
    sub: 'hikes, waterfalls',
    icon: Mountain,
    badgeBg: 'bg-[#BFEBE6]',
    iconColor: 'text-[#124B47]',
  },
  {
    id: 'Romantic & Honeymoon',
    label: 'romantic',
    sub: 'villas, sunsets',
    icon: Heart,
    badgeBg: 'bg-[#F5CAD2]',
    iconColor: 'text-[#611B2B]',
  },
  {
    id: 'Family-Friendly',
    label: 'family-friendly',
    sub: 'calm, playful',
    icon: CloudSun,
    badgeBg: 'bg-[#D6E0F7]',
    iconColor: 'text-[#203363]',
  },
  {
    id: 'Wellness & Slow Travel',
    label: 'slow & wellness',
    sub: 'spa, quiet, lush',
    icon: Leaf,
    badgeBg: 'bg-[#D4E6CD]',
    iconColor: 'text-[#1E4420]',
  },
];

const BUDGET_OPTIONS: TileOption[] = [
  {
    id: 'Budget (~$50/day)',
    label: 'budget (~$50/day)',
    sub: 'local stays & warungs',
    icon: Compass,
    badgeBg: 'bg-[#D6E0F7]',
    iconColor: 'text-[#203363]',
  },
  {
    id: 'Mid-Range ($100–200/day)',
    label: 'mid-range ($100–200/day)',
    sub: 'private driver & boutique',
    icon: CloudSun,
    badgeBg: 'bg-[#BFEBE6]',
    iconColor: 'text-[#124B47]',
  },
  {
    id: 'Boutique ($300–500/day)',
    label: 'boutique ($300–500/day)',
    sub: 'private pool villas',
    icon: Hotel,
    badgeBg: 'bg-[#FFD57A]',
    iconColor: 'text-[#4F3400]',
  },
  {
    id: 'Luxury ($500+/day)',
    label: 'luxury ($500+/day)',
    sub: 'five-star resorts',
    icon: Sparkles,
    badgeBg: 'bg-[#3D6B7D]',
    iconColor: 'text-white',
  },
];

const REGION_OPTIONS: TileOption[] = [
  {
    id: 'Ubud',
    label: 'Ubud',
    sub: 'jungle, culture',
    icon: Leaf,
    badgeBg: 'bg-[#D4E6CD]',
    iconColor: 'text-[#1E4420]',
  },
  {
    id: 'Uluwatu',
    label: 'Uluwatu',
    sub: 'cliffs, sunsets',
    icon: Sunrise,
    badgeBg: 'bg-[#FFD57A]',
    iconColor: 'text-[#4F3400]',
  },
  {
    id: 'Nusa Penida',
    label: 'Nusa Penida',
    sub: 'coves, islands',
    icon: Waves,
    badgeBg: 'bg-[#BFEBE6]',
    iconColor: 'text-[#124B47]',
  },
  {
    id: 'Kintamani',
    label: 'Kintamani',
    sub: 'volcano, lake',
    icon: Mountain,
    badgeBg: 'bg-[#D6E0F7]',
    iconColor: 'text-[#203363]',
  },
  {
    id: 'Canggu',
    label: 'Canggu',
    sub: 'cafés, surf',
    icon: Sun,
    badgeBg: 'bg-[#E5C9B6]',
    iconColor: 'text-[#4B2B17]',
  },
  {
    id: 'Seminyak',
    label: 'Seminyak',
    sub: 'dining, beach',
    icon: Umbrella,
    badgeBg: 'bg-[#F5CAD2]',
    iconColor: 'text-[#611B2B]',
  },
  {
    id: 'Sidemen',
    label: 'Sidemen',
    sub: 'quiet terraces',
    icon: Palmtree,
    badgeBg: 'bg-[#CBD6F6]',
    iconColor: 'text-[#1F2F61]',
  },
  {
    id: 'East Bali & Amed',
    label: 'East Bali',
    sub: 'snorkeling, slow',
    icon: Compass,
    badgeBg: 'bg-[#3D6B7D]',
    iconColor: 'text-white',
  },
];

const INTEREST_OPTIONS: TileOption[] = [
  {
    id: 'Waterfalls & Nature',
    label: 'waterfalls',
    sub: 'canyons, jungle',
    icon: Droplets,
    badgeBg: 'bg-[#BFEBE6]',
    iconColor: 'text-[#124B47]',
  },
  {
    id: 'Sacred Temples',
    label: 'sacred temples',
    sub: 'rituals, shrines',
    icon: Landmark,
    badgeBg: 'bg-[#E5C9B6]',
    iconColor: 'text-[#4B2B17]',
  },
  {
    id: 'Sunrise Volcano Hike',
    label: 'sunrise volcano trek',
    sub: 'mt. batur dawn',
    icon: Flame,
    badgeBg: 'bg-[#FFD57A]',
    iconColor: 'text-[#4F3400]',
  },
  {
    id: 'Local Balinese Food',
    label: 'local food',
    sub: 'warungs, spices',
    icon: Utensils,
    badgeBg: 'bg-[#F5CAD2]',
    iconColor: 'text-[#611B2B]',
  },
  {
    id: 'Beaches & Cliff Views',
    label: 'beaches & cliffs',
    sub: 'ocean, hidden bays',
    icon: Waves,
    badgeBg: 'bg-[#D6E0F7]',
    iconColor: 'text-[#203363]',
  },
  {
    id: 'Rice Terraces',
    label: 'rice terraces',
    sub: 'valley walks',
    icon: Leaf,
    badgeBg: 'bg-[#D4E6CD]',
    iconColor: 'text-[#1E4420]',
  },
  {
    id: 'Spa & Wellness',
    label: 'spa & wellness',
    sub: 'massage, healing',
    icon: Sparkles,
    badgeBg: 'bg-[#CBD6F6]',
    iconColor: 'text-[#1F2F61]',
  },
  {
    id: 'Sunset Photography',
    label: 'golden hour spots',
    sub: 'scenic vistas',
    icon: Sunrise,
    badgeBg: 'bg-[#5A47D8]',
    iconColor: 'text-white',
  },
];

const DELIVERY_OPTIONS: TileOption[] = [
  {
    id: 'email',
    label: 'email',
    sub: 'inbox delivery',
    icon: Mail,
    badgeBg: 'bg-[#FFD57A]',
    iconColor: 'text-[#4F3400]',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    sub: 'instant message',
    icon: MessageCircle,
    badgeBg: 'bg-[#BFEBE6]',
    iconColor: 'text-[#124B47]',
  },
  {
    id: 'both',
    label: 'email & WhatsApp',
    sub: 'send to both',
    icon: Send,
    badgeBg: 'bg-[#CBD6F6]',
    iconColor: 'text-[#1F2F61]',
  },
];

const COUNTRY_CODES = [
  { code: '+62', label: '+62' },
  { code: '+61', label: '+61' },
  { code: '+1', label: '+1' },
  { code: '+44', label: '+44' },
  { code: '+65', label: '+65' },
  { code: '+60', label: '+60' },
  { code: '+49', label: '+49' },
  { code: '+33', label: '+33' },
  { code: '+31', label: '+31' },
  { code: '+81', label: '+81' },
  { code: '+82', label: '+82' },
  { code: '+91', label: '+91' },
  { code: '+971', label: '+971' },
];

type DeliveryPreference = 'email' | 'whatsapp' | 'both';

type DropdownField =
  | null
  | 'date'
  | 'days'
  | 'companion'
  | 'partySize'
  | 'style'
  | 'budget'
  | 'regions'
  | 'interests'
  | 'notes'
  | 'delivery';

interface PlannerFormState {
  name: string;
  startDate: string;
  flexibleDates: boolean;
  duration: number;
  companion: string;
  customCompanion: string;
  partySize: number;
  travelStyle: string;
  customStyle: string;
  budget: string;
  customBudget: string;
  regions: string[];
  interests: string[];
  notes: string;
  email: string;
  whatsappCountryCode: string;
  whatsappNumber: string;
  preferredContact: DeliveryPreference;
}

const formatDisplayDate = (isoDate: string): string => {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return isoDate;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const sanitizeWhatsAppDigits = (countryCode: string, localNum: string): string => {
  const cc = countryCode.replace(/\D/g, '');
  const local = localNum.replace(/\D/g, '').replace(/^0+/, '');
  return `${cc}${local}`;
};

const buildWhatsAppShareUrl = (
  phoneDigits: string,
  plan: GeneratedItinerary,
  form: PlannerFormState,
  siteName: string
): string => {
  const daysPreview = (plan.dailyPlans || [])
    .slice(0, 7)
    .map((d) => `Day ${d.day}: ${d.title}`)
    .join('\n');
  const message = [
    `Hi ${form.name || 'there'}! Here is your ${form.duration}-day Bali trip plan from ${siteName}:`,
    '',
    `*${plan.planTitle}*`,
    plan.summary,
    '',
    daysPreview,
    plan.dailyPlans.length > 7 ? `...and ${plan.dailyPlans.length - 7} more days!` : '',
    '',
    plan.estimatedTotalBudget?.amount ? `Estimated Budget: ${plan.estimatedTotalBudget.amount}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
};

function DropdownOptionRow({
  label,
  sub,
  icon: Icon,
  badgeBg,
  iconColor,
  selected,
  onClick,
}: {
  label: string;
  sub: string;
  icon: LucideIcon;
  badgeBg: string;
  iconColor: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group flex items-center gap-3 text-left px-2.5 py-2 rounded-2xl transition-all',
        selected
          ? 'bg-[#FCFBF8] ring-[1.75px] ring-[#181816]'
          : 'bg-transparent ring-1 ring-transparent hover:bg-[#F7F4EE]'
      )}
    >
      <span
        className={cn(
          'w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 transition-transform group-hover:scale-[1.04]',
          badgeBg,
          iconColor
        )}
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-[#181816] leading-tight truncate">
          {label}
        </span>
        <span className="block text-[11px] text-[#737069] mt-0.5 truncate">{sub}</span>
      </span>
    </button>
  );
}

/**
 * Backgroundless inline picker: inherits exact reading font size & family,
 * extra-bold dark answer ink, dashed warm underline + downward chevron.
 */
function InlinePicker({
  children,
  active,
  isPrompt,
  onClick,
}: {
  children: React.ReactNode;
  active?: boolean;
  isPrompt?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-baseline gap-1 bg-transparent border-b-2 px-0.5 pb-0.5 mx-1 transition-colors cursor-pointer align-baseline text-left',
        isPrompt ? 'font-semibold text-[#8A857C]' : 'font-extrabold text-[#181816]',
        active
          ? 'border-[#181816]'
          : isPrompt
            ? 'border-[#D5CEC0] border-dashed hover:border-[#181816] hover:text-[#181816]'
            : 'border-[#C8C2B5] hover:border-[#181816]'
      )}
    >
      <span>{children}</span>
      <ChevronDown
        className={cn(
          'inline h-[0.58em] w-[0.58em] text-[#5C5850] self-center transition-transform duration-150 shrink-0',
          active && 'rotate-180 text-[#181816]'
        )}
        strokeWidth={2.5}
      />
    </button>
  );
}

/**
 * Splits a headline cleanly into two joyful typographic tones:
 * muted stone lead-in + extrabold ink anchor.
 */
function splitTwoToneHeadline(text: string): { lead: string; emphasis: string } {
  const clean = (text || '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return { lead: '', emphasis: clean };
  const splitIdx = Math.max(1, Math.floor(words.length / 2));
  return {
    lead: words.slice(0, splitIdx).join(' '),
    emphasis: words.slice(splitIdx).join(' '),
  };
}

function JoyfulEmblem({
  variant = 'sparkle',
  className = 'h-9 w-9',
}: {
  variant?: 'sparkle' | 'moon' | 'sun' | 'pencil' | 'compass';
  className?: string;
}) {
  if (variant === 'moon') {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <path
          d="M25.5 23.5C20.5 23.5 16.5 19.5 16.5 14.5C16.5 11.4 18.1 8.6 20.5 7C14.7 7.3 10 12.1 10 18C10 24.1 14.9 29 21 29C25.3 29 29 26.5 30.8 22.8C29.2 23.3 27.4 23.5 25.5 23.5Z"
          fill="#FFD57A"
          stroke="#181816"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (variant === 'pencil') {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <path
          d="M24.5 6.5L29.5 11.5L13.5 27.5L7 29L8.5 22.5L24.5 6.5Z"
          fill="#F05D23"
          stroke="#181816"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M21 10L26 15" stroke="#181816" strokeWidth="2.2" />
      </svg>
    );
  }
  if (variant === 'sun') {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <circle cx="18" cy="18" r="8" fill="#FFD57A" stroke="#181816" strokeWidth="2.2" />
        <path
          d="M18 4V7M18 29V32M4 18H7M29 18H32M8.1 8.1L10.3 10.3M25.7 25.7L27.9 27.9M27.9 8.1L25.7 10.3M10.3 25.7L8.1 27.9"
          stroke="#181816"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (variant === 'compass') {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
        <circle cx="18" cy="18" r="11" fill="#BFEBE6" stroke="#181816" strokeWidth="2.2" />
        <path
          d="M22.5 13.5L19.8 19.8L13.5 22.5L16.2 16.2L22.5 13.5Z"
          fill="#F05D23"
          stroke="#181816"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <path
        d="M18 4L21.5 14.5L32 18L21.5 21.5L18 32L14.5 21.5L4 18L14.5 14.5L18 4Z"
        fill="#3B82F6"
        stroke="#181816"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="29" r="3.5" fill="#FFD57A" stroke="#181816" strokeWidth="2" />
    </svg>
  );
}

function getActivityVisual(type: string): {
  label: string;
  icon: LucideIcon;
  badgeBg: string;
  iconColor: string;
  dotColor: string;
} {
  switch (type) {
    case 'meal':
      return {
        label: 'dining',
        icon: Utensils,
        badgeBg: 'bg-[#F5CAD2]',
        iconColor: 'text-[#611B2B]',
        dotColor: '#E84A5F',
      };
    case 'transport':
      return {
        label: 'transfer',
        icon: Car,
        badgeBg: 'bg-[#CBD6F6]',
        iconColor: 'text-[#1F2F61]',
        dotColor: '#3B82F6',
      };
    case 'hotel':
      return {
        label: 'stay',
        icon: Hotel,
        badgeBg: 'bg-[#BFEBE6]',
        iconColor: 'text-[#124B47]',
        dotColor: '#0D9488',
      };
    default:
      return {
        label: 'highlight',
        icon: Sun,
        badgeBg: 'bg-[#FFD57A]',
        iconColor: 'text-[#4F3400]',
        dotColor: '#F05D23',
      };
  }
}

const STOP_WORDS = new Set([
  'bali',
  'trip',
  'tour',
  'tours',
  'day',
  'days',
  'with',
  'your',
  'from',
  'into',
  'that',
  'this',
  'best',
  'private',
  'experience',
  'morning',
  'afternoon',
  'evening',
  'arrival',
  'departure',
  'transfer',
  'hotel',
  'check',
  'dinner',
  'lunch',
  'breakfast',
]);

function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

interface MatchedDayTour {
  tour: Tour;
  reason: string;
}

/**
 * Matches a real website bookable tour to each day of the itinerary,
 * prioritizing AI-suggested tours and geographical/keyword overlap while
 * avoiding repeating the same tour across consecutive days when possible.
 */
function matchToursToDays(
  dailyPlans: GeneratedItinerary['dailyPlans'],
  recommendedTours: GeneratedItinerary['recommendedTours'] | undefined,
  catalogTours: Tour[]
): Record<number, MatchedDayTour | null> {
  const result: Record<number, MatchedDayTour | null> = {};
  if (!dailyPlans.length || !catalogTours.length) return result;

  const usedCounts = new Map<string, number>();
  const aiRecBySlug = new Map(
    (recommendedTours || []).map((r) => [r.slug?.toLowerCase() || '', r])
  );
  const aiRecById = new Map((recommendedTours || []).map((r) => [r.tourId || '', r]));

  for (const dayItem of dailyPlans) {
    const dayCorpus = [
      dayItem.title,
      ...(dayItem.activities || []).map((a) => `${a.title} ${a.description}`),
    ]
      .join(' ')
      .toLowerCase();
    const dayKeywords = extractKeywords(dayCorpus);

    let bestTour: Tour | null = null;
    let bestScore = -1;
    let bestMatchedWords: string[] = [];

    for (const tour of catalogTours) {
      if (!tour.slug) continue;
      const tourText = [
        tour.title,
        tour.location || '',
        tour.description || '',
        ...(tour.highlights || []),
      ]
        .join(' ')
        .toLowerCase();

      let score = 0;
      const matchedWords: string[] = [];

      for (const kw of dayKeywords) {
        if (tour.title.toLowerCase().includes(kw)) {
          score += 5;
          if (!matchedWords.includes(kw)) matchedWords.push(kw);
        } else if ((tour.location || '').toLowerCase().includes(kw)) {
          score += 4;
          if (!matchedWords.includes(kw)) matchedWords.push(kw);
        } else if (tourText.includes(kw)) {
          score += 2;
          if (!matchedWords.includes(kw)) matchedWords.push(kw);
        }
      }

      const aiRec = aiRecById.get(tour.id) || aiRecBySlug.get(tour.slug.toLowerCase());
      if (aiRec) {
        score += 3;
      }

      if (tour.isPopular) score += 1;

      const timesUsed = usedCounts.get(tour.id) || 0;
      // Strongly prefer fresh tours per day
      score -= timesUsed * 25;

      if (score > bestScore) {
        bestScore = score;
        bestTour = tour;
        bestMatchedWords = matchedWords;
      }
    }

    if (bestTour && bestScore >= 2) {
      usedCounts.set(bestTour.id, (usedCounts.get(bestTour.id) || 0) + 1);
      const aiRec =
        aiRecById.get(bestTour.id) || aiRecBySlug.get(bestTour.slug.toLowerCase());
      const reason =
        aiRec?.reason ||
        (bestMatchedWords.length > 0
          ? `Matches Day ${dayItem.day} highlights around ${bestMatchedWords.slice(0, 2).join(' & ')}.`
          : `Handpicked guided tour that pairs seamlessly with Day ${dayItem.day}.`);

      result[dayItem.day] = { tour: bestTour, reason };
    } else {
      result[dayItem.day] = null;
    }
  }

  return result;
}

export default function AIPlanner() {
  const { user, profile } = useAuth();
  const { settings } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();

  const siteName =
    settings?.siteName?.trim() ||
    settings?.companyProfile?.legalName?.trim() ||
    DEFAULT_BRAND_NAME;

  const [revealedStep, setRevealedStep] = useState<number>(1);
  const [notesHandled, setNotesHandled] = useState<boolean>(false);
  const [openDropdown, setOpenDropdown] = useState<DropdownField>(null);
  const dropdownContainerRef = useRef<HTMLDivElement>(null);

  const [catalogTours, setCatalogTours] = useState<Tour[]>([]);

  const [form, setForm] = useState<PlannerFormState>({
    name: '',
    startDate: '',
    flexibleDates: false,
    duration: 0,
    companion: '',
    customCompanion: '',
    partySize: 0,
    travelStyle: '',
    customStyle: '',
    budget: '',
    customBudget: '',
    regions: [],
    interests: [],
    notes: '',
    email: '',
    whatsappCountryCode: '+62',
    whatsappNumber: '',
    preferredContact: 'email',
  });

  const [customRegionInput, setCustomRegionInput] = useState('');
  const [customInterestInput, setCustomInterestInput] = useState('');
  const [stepError, setStepError] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [plan, setPlan] = useState<GeneratedItinerary | null>(null);

  // Carousel slide state: 0 = Cover, 1..N = Day 1..N, N+1 = Budget & Tips, N+2 = Save & Send
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [slideDirection, setSlideDirection] = useState<number>(1);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const carouselTopRef = useRef<HTMLDivElement>(null);

  const [emailStatus, setEmailStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [emailStatusMessage, setEmailStatusMessage] = useState<string>('');
  const [whatsappStatus, setWhatsappStatus] = useState<'idle' | 'sending' | 'sent' | 'ready'>('idle');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [isShareOpen, setIsShareOpen] = useState<boolean>(false);
  const [shareCopyNotice, setShareCopyNotice] = useState<string | null>(null);
  const autoSaveTriggeredRef = useRef(false);

  // Fetch published website tours so every matching day embeds a real bookable tour
  useEffect(() => {
    let active = true;
    const loadTours = async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'tours'), where('status', 'in', ['published', 'active']))
        );
        if (!active) return;
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Tour));
        setCatalogTours(rows);
      } catch (err) {
        console.error('Could not load tours for AI planner matching:', err);
      }
    };
    void loadTours();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      name: prev.name || profile?.displayName || user?.displayName || '',
      email: prev.email || user?.email || '',
    }));
  }, [user, profile]);

  useEffect(() => {
    const navState = location.state as { savedPlan?: any } | null;
    if (navState?.savedPlan?.planData) {
      setPlan(navState.savedPlan.planData);
      setSlideIndex(0);
      if (navState.savedPlan.preferences) {
        setForm((prev) => ({ ...prev, ...navState.savedPlan.preferences }));
      }
      setSaveStatus('saved');
      return;
    }

    try {
      const rawDraft = sessionStorage.getItem(PENDING_PLAN_STORAGE_KEY);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed?.plan && parsed?.form) {
          setForm((prev) => ({ ...prev, ...parsed.form }));
          setPlan(parsed.plan);
          setSlideIndex(0);
          if (user && !autoSaveTriggeredRef.current) {
            autoSaveTriggeredRef.current = true;
            void savePlanToAccount(parsed.plan, parsed.form).then((ok) => {
              if (ok) {
                sessionStorage.removeItem(PENDING_PLAN_STORAGE_KEY);
              }
            });
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, user?.uid]);

  const revealStep = useCallback((nextStep: number) => {
    setRevealedStep((prev) => (prev < nextStep ? Math.min(TOTAL_STEPS, nextStep) : prev));
    setStepError(null);
  }, []);

  // Unified auto-load engine: automatically reveals the next paragraph for EVERY step (1 through 8)
  useEffect(() => {
    if (openDropdown || plan || isGenerating) return;

    const step1Ready =
      form.name.trim().length >= 2 &&
      (form.flexibleDates || Boolean(form.startDate)) &&
      form.duration > 0;
    const step2Ready =
      (Boolean(form.customCompanion.trim()) || Boolean(form.companion)) && form.partySize > 0;
    const step3Ready = Boolean(form.customStyle.trim() || form.travelStyle);
    const step4Ready = Boolean(form.customBudget.trim() || form.budget);
    const step5Ready = form.regions.length > 0;
    const step6Ready = form.interests.length > 0;
    const step7Ready = notesHandled || Boolean(form.notes.trim());

    let nextTarget = revealedStep;
    if (revealedStep === 1 && step1Ready) nextTarget = 2;
    else if (revealedStep === 2 && step2Ready) nextTarget = 3;
    else if (revealedStep === 3 && step3Ready) nextTarget = 4;
    else if (revealedStep === 4 && step4Ready) nextTarget = 5;
    else if (revealedStep === 5 && step5Ready) nextTarget = 6;
    else if (revealedStep === 6 && step6Ready) nextTarget = 7;
    else if (revealedStep === 7 && step7Ready) nextTarget = 8;

    if (nextTarget > revealedStep) {
      const delayMs = revealedStep === 1 ? 260 : 120;
      const timer = setTimeout(() => {
        revealStep(nextTarget);
      }, delayMs);
      return () => clearTimeout(timer);
    }
  }, [
    revealedStep,
    openDropdown,
    plan,
    isGenerating,
    form.name,
    form.startDate,
    form.flexibleDates,
    form.duration,
    form.companion,
    form.customCompanion,
    form.partySize,
    form.travelStyle,
    form.customStyle,
    form.budget,
    form.customBudget,
    form.regions.length,
    form.interests.length,
    form.notes,
    notesHandled,
    revealStep,
  ]);

  // Handle outside click & Escape on floating picker — auto-advance multi-select & notes steps cleanly
  useEffect(() => {
    if (!openDropdown) return;
    const closeAndMaybeAdvance = () => {
      if (openDropdown === 'regions' && form.regions.length > 0) {
        revealStep(6);
      } else if (openDropdown === 'interests' && form.interests.length > 0) {
        revealStep(7);
      } else if (openDropdown === 'notes') {
        setNotesHandled(true);
        revealStep(8);
      }
      setOpenDropdown(null);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAndMaybeAdvance();
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(e.target as Node)
      ) {
        closeAndMaybeAdvance();
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [openDropdown, form.regions.length, form.interests.length, revealStep]);

  const effectiveCompanion = form.customCompanion.trim() || form.companion || 'Traveler';
  const effectiveStyle = form.customStyle.trim() || form.travelStyle || 'Relaxed & Scenic';
  const effectiveBudget = form.customBudget.trim() || form.budget || 'Mid-Range ($100–200/day)';
  const effectiveDuration = form.duration > 0 ? form.duration : 7;
  const displayStartDate = form.flexibleDates
    ? 'with flexible dates'
    : form.startDate
      ? `on ${formatDisplayDate(form.startDate)}`
      : 'pick date';
  const fullWhatsAppDigits = sanitizeWhatsAppDigits(form.whatsappCountryCode, form.whatsappNumber);
  const fullWhatsAppDisplay = form.whatsappNumber.trim()
    ? `${form.whatsappCountryCode} ${form.whatsappNumber.trim()}`
    : '';

  const styleMeta = STYLE_OPTIONS.find((s) => s.id === form.travelStyle) || null;
  const companionMeta = COMPANION_OPTIONS.find((c) => c.id === form.companion) || null;
  const budgetMeta = BUDGET_OPTIONS.find((b) => b.id === form.budget) || null;
  const deliveryMeta =
    DELIVERY_OPTIONS.find((d) => d.id === form.preferredContact) || DELIVERY_OPTIONS[0];

  const todayIso = useMemo(() => new Date().toISOString().split('T')[0], []);

  // Friendly, natural second-person concierge reply talking straight to the visitor
  const narrativeSummary = useMemo(() => {
    const hasName = Boolean(form.name.trim());
    const guestName = form.name.trim() || 'friend';
    const dayPhrase = form.duration > 0 ? `${form.duration}-day trip` : 'trip';

    const formatListHuman = (items: string[]) => {
      if (items.length === 0) return 'Bali';
      if (items.length === 1) return items[0];
      if (items.length === 2) return `${items[0]} and ${items[1]}`;
      return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
    };

    const getSpokenCompanion = () => {
      const custom = form.customCompanion.trim();
      if (custom) {
        const secondPersonCustom = custom
          .replace(/^my\s+/i, 'your ')
          .replace(/^myself/i, 'yourself')
          .replace(/^me\s+and\s+my\s+/i, 'you and your ')
          .replace(/^our\s+/i, 'your ');
        const hasWith = /^(with|for)\s+/i.test(secondPersonCustom);
        const base = hasWith ? secondPersonCustom : `with ${secondPersonCustom}`;
        return form.partySize > 1 && !/\d/.test(secondPersonCustom)
          ? `${base} (${form.partySize} people)`
          : base;
      }
      if (form.companion === 'Just me') {
        return form.partySize > 1 ? `for your group of ${form.partySize}` : 'for your solo adventure';
      }
      if (form.companion === 'My partner') {
        return form.partySize > 2
          ? `with your partner (${form.partySize} people total)`
          : 'with your partner';
      }
      if (form.companion === 'My family') {
        return form.partySize > 1 ? `with your family of ${form.partySize}` : 'with your family';
      }
      if (form.companion === 'My friends') {
        return form.partySize > 1 ? `with your ${form.partySize} friends` : 'with your friends';
      }
      return form.partySize > 0
        ? `with ${form.partySize} ${form.partySize === 1 ? 'traveler' : 'travelers'}`
        : '';
    };

    const companionPhrase = getSpokenCompanion();
    const styleText = (form.customStyle.trim() || styleMeta?.label || '').toLowerCase();
    const budgetText = (form.customBudget.trim() || budgetMeta?.label || '').toLowerCase();
    const interestLabels = form.interests.map(
      (i) => INTEREST_OPTIONS.find((o) => o.id === i)?.label || i.toLowerCase()
    );

    if (revealedStep === 1) {
      if (!hasName) {
        return `Hello! Type your name, pick when you plan to visit, and choose how many days — the next line will load automatically.`;
      }
      const dateNote = form.flexibleDates
        ? ' whenever your dates work best'
        : form.startDate
          ? ` starting ${formatDisplayDate(form.startDate)}`
          : '';
      return `Nice to meet you, ${guestName}! Excited to plan your ${dayPhrase} to Bali${dateNote}${form.duration > 0 ? '' : ' — pick how many days above to continue'}.`;
    }

    if (revealedStep === 2) {
      return companionPhrase
        ? `Thank you, ${guestName}! Excited to plan your ${dayPhrase} to Bali ${companionPhrase}.`
        : `Thank you, ${guestName}! Excited to plan your ${dayPhrase} to Bali — tap above to tell me who is joining.`;
    }

    if (revealedStep === 3) {
      return styleText
        ? `Love that—a ${styleText} pace will make this ${dayPhrase} to Bali unforgettable${companionPhrase ? ` ${companionPhrase}` : ''}.`
        : `Great, ${guestName}! Excited to plan your ${dayPhrase} to Bali${companionPhrase ? ` ${companionPhrase}` : ''}. Tap "choose vibe" above to set the pace.`;
    }

    if (revealedStep === 4) {
      return budgetText
        ? `Got it, ${guestName}! We'll tailor your ${dayPhrase} comfortably around a ${budgetText} style.`
        : `Lovely choice! Now pick the comfort budget that feels right for your trip.`;
    }

    if (revealedStep === 5) {
      return form.regions.length > 0
        ? `Wonderful picks! Exploring ${formatListHuman(form.regions)} will give you a great mix of Bali.`
        : `Which parts of Bali catch your eye? Tap above to pick one or more regions.`;
    }

    if (revealedStep === 6) {
      return interestLabels.length > 0
        ? `I can already picture ${formatListHuman(interestLabels)} in your route!`
        : `Tap above to tell me what highlights matter most to you on this trip.`;
    }

    if (revealedStep === 7) {
      return form.notes.trim()
        ? `Noted, ${guestName}! We'll weave your notes right into the itinerary.`
        : `Have any special requests (diet, anniversary, flight timing)? Add a note above or tap Skip.`;
    }

    return `Everything looks great, ${guestName}! Enter your contact on the last line and tap Generate to receive your custom ${dayPhrase} Bali itinerary${companionPhrase ? ` ${companionPhrase}` : ''}.`;
  }, [revealedStep, form, styleMeta?.label, budgetMeta?.label]);

  const validateForStep = (targetStep: number): string | null => {
    if (targetStep >= 1) {
      if (!form.name.trim()) return 'Tell us your name first on the opening line.';
      if (!form.flexibleDates && !form.startDate) {
        return 'Tap "pick date" to choose when you visit, or pick flexible dates.';
      }
      if (form.duration <= 0) return 'Tap "pick days" to choose how many days in Bali.';
    }
    if (targetStep >= 2 && !form.customCompanion.trim() && !form.companion) {
      return 'Tell us who is joining on line 2.';
    }
    if (targetStep >= 3 && !form.customStyle.trim() && !form.travelStyle) {
      return 'Pick a trip vibe on line 3.';
    }
    if (targetStep >= 4 && !form.customBudget.trim() && !form.budget) {
      return 'Pick a comfort budget on line 4.';
    }
    if (targetStep >= 5 && form.regions.length === 0) {
      return 'Pick at least one Bali region to explore.';
    }
    if (targetStep >= 6 && form.interests.length === 0) {
      return 'Pick at least one highlight that matters most.';
    }
    if (targetStep >= 8) {
      const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
      const waValid = fullWhatsAppDigits.length >= 8;
      if (form.preferredContact === 'email' && !emailValid) {
        return 'Add your email address on the last line so we can send your plan.';
      }
      if (form.preferredContact === 'whatsapp' && !waValid) {
        return 'Add your WhatsApp number with country code on the last line.';
      }
      if (form.preferredContact === 'both') {
        if (!emailValid) return 'Add your email address on the last line.';
        if (!waValid) return 'Add your WhatsApp number with country code on the last line.';
      }
    }
    return null;
  };

  const toggleDropdown = (field: DropdownField) => {
    setStepError(null);
    setOpenDropdown((prev) => (prev === field ? null : field));
  };

  const toggleMulti = (field: 'regions' | 'interests', item: string) => {
    setForm((prev) => {
      const exists = prev[field].includes(item);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((v) => v !== item) : [...prev[field], item],
      };
    });
    setStepError(null);
  };

  const addCustomRegion = () => {
    const value = customRegionInput.trim();
    if (!value) return;
    setForm((prev) => ({
      ...prev,
      regions: prev.regions.includes(value) ? prev.regions : [...prev.regions, value],
    }));
    setCustomRegionInput('');
    setStepError(null);
  };

  const addCustomInterest = () => {
    const value = customInterestInput.trim();
    if (!value) return;
    setForm((prev) => ({
      ...prev,
      interests: prev.interests.includes(value) ? prev.interests : [...prev.interests, value],
    }));
    setCustomInterestInput('');
    setStepError(null);
  };

  const savePlanToAccount = async (targetPlan: GeneratedItinerary, targetForm: PlannerFormState) => {
    if (!user) return false;
    setSaveStatus('saving');
    try {
      await addDoc(collection(db, 'saved_itineraries'), {
        userId: user.uid,
        userEmail: user.email || targetForm.email,
        title: targetPlan.planTitle,
        duration: targetForm.duration,
        preferences: {
          name: targetForm.name,
          startDate: targetForm.startDate,
          flexibleDates: targetForm.flexibleDates,
          duration: targetForm.duration,
          companion: targetForm.customCompanion.trim() || targetForm.companion,
          partySize: targetForm.partySize,
          travelStyle: targetForm.customStyle.trim() || targetForm.travelStyle,
          budget: targetForm.customBudget.trim() || targetForm.budget,
          regions: targetForm.regions,
          interests: targetForm.interests,
          notes: targetForm.notes,
          email: targetForm.email,
          whatsapp: targetForm.whatsappNumber.trim()
            ? `${targetForm.whatsappCountryCode} ${targetForm.whatsappNumber.trim()}`
            : '',
          preferredContact: targetForm.preferredContact,
        },
        planData: targetPlan,
        createdAt: serverTimestamp(),
      });
      setSaveStatus('saved');
      return true;
    } catch (err) {
      console.error('Failed to save itinerary:', err);
      setSaveStatus('error');
      return false;
    }
  };

  const sendTripPlanEmail = async (targetPlan: GeneratedItinerary, targetForm: PlannerFormState) => {
    const recipient = targetForm.email.trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return;
    setEmailStatus('sending');
    setEmailStatusMessage('');
    try {
      const idToken = user ? await user.getIdToken().catch(() => undefined) : undefined;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/send-email', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          to: recipient,
          type: 'trip_plan',
          tripPlan: {
            travelerName: targetForm.name.trim() || 'Traveler',
            startDate: targetForm.flexibleDates
              ? 'Flexible dates'
              : formatDisplayDate(targetForm.startDate),
            duration: targetForm.duration,
            companion: targetForm.customCompanion.trim() || targetForm.companion,
            partySize: targetForm.partySize,
            travelStyle: targetForm.customStyle.trim() || targetForm.travelStyle,
            budget: targetForm.customBudget.trim() || targetForm.budget,
            regions: targetForm.regions,
            planTitle: targetPlan.planTitle,
            summary: targetPlan.summary,
            estimatedTotalBudget: targetPlan.estimatedTotalBudget,
            dailyPlans: targetPlan.dailyPlans,
            travelTips: targetPlan.travelTips,
            siteName,
            appUrl: window.location.origin,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.skipped) {
        setEmailStatus('error');
        setEmailStatusMessage(
          data?.reason ||
            data?.error ||
            'Email delivery is not active yet — you can still print or save your plan.'
        );
        return;
      }
      setEmailStatus('sent');
      setEmailStatusMessage(`Sent to ${recipient}`);
    } catch (err: any) {
      setEmailStatus('error');
      setEmailStatusMessage(err?.message || 'Could not reach email service right now.');
    }
  };

  const dispatchWhatsAppPlan = async (targetPlan: GeneratedItinerary, targetForm: PlannerFormState) => {
    const digits = sanitizeWhatsAppDigits(targetForm.whatsappCountryCode, targetForm.whatsappNumber);
    if (digits.length < 8) return;
    setWhatsappStatus('sending');
    try {
      const idToken = user ? await user.getIdToken().catch(() => undefined) : undefined;
      if (idToken) {
        const summaryLines = [
          `Hi ${targetForm.name.trim() || 'there'}! Your ${targetForm.duration}-day Bali itinerary from ${siteName}:`,
          `*${targetPlan.planTitle}*`,
          ...(targetPlan.dailyPlans || []).slice(0, 7).map((d) => `Day ${d.day}: ${d.title}`),
          targetPlan.estimatedTotalBudget?.amount
            ? `Budget: ${targetPlan.estimatedTotalBudget.amount}`
            : '',
        ]
          .filter(Boolean)
          .join('\n');

        const res = await fetch('/api/send-whatsapp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            to: digits,
            message: summaryLines,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success && !data?.skipped) {
          setWhatsappStatus('sent');
          return;
        }
      }
      setWhatsappStatus('ready');
    } catch {
      setWhatsappStatus('ready');
    }
  };

  const handleGeneratePlan = async () => {
    const err = validateForStep(8);
    if (err) {
      setStepError(err);
      return;
    }

    setStepError(null);
    setGenerationError(null);
    setIsGenerating(true);
    setEmailStatus('idle');
    setWhatsappStatus('idle');
    setSaveStatus('idle');

    try {
      const idToken = user ? await user.getIdToken().catch(() => undefined) : undefined;

      const userData = {
        name: form.name.trim(),
        startDate: form.flexibleDates ? 'Flexible dates' : form.startDate,
        travelPeriod: displayStartDate,
        duration: form.duration,
        companion: effectiveCompanion,
        partySize: form.partySize,
        travelStyle: effectiveStyle,
        budget: effectiveBudget,
        regions: form.regions,
        interests: form.interests,
        notes: form.notes.trim(),
        email: form.email.trim(),
        whatsapp: fullWhatsAppDisplay,
      };

      const generated = await generateItinerary(userData, 'auto', idToken);
      setPlan(generated);
      setSlideIndex(0);
      setSlideDirection(1);

      try {
        sessionStorage.setItem(PENDING_PLAN_STORAGE_KEY, JSON.stringify({ plan: generated, form }));
      } catch {
        // Ignore storage limits
      }

      if (user) {
        void savePlanToAccount(generated, form).then((ok) => {
          if (ok) {
            try {
              sessionStorage.removeItem(PENDING_PLAN_STORAGE_KEY);
            } catch {
              // Ignore
            }
          }
        });
      }

      if (
        (form.preferredContact === 'email' || form.preferredContact === 'both') &&
        form.email.trim()
      ) {
        void sendTripPlanEmail(generated, form);
      }
      if (
        (form.preferredContact === 'whatsapp' || form.preferredContact === 'both') &&
        fullWhatsAppDigits.length >= 8
      ) {
        void dispatchWhatsAppPlan(generated, form);
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e: any) {
      console.error('[AIPlanner Generate Error]:', e);
      setGenerationError(
        e?.message || 'We ran into a snag creating your Bali itinerary. Please try again.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleLoginToSave = () => {
    if (plan) {
      try {
        sessionStorage.setItem(PENDING_PLAN_STORAGE_KEY, JSON.stringify({ plan, form }));
      } catch {
        // Ignore
      }
    }
    navigate('/login?redirect=/planner', { state: { from: { pathname: '/planner' } } });
  };

  const handleStartOver = () => {
    setPlan(null);
    setGenerationError(null);
    setStepError(null);
    setEmailStatus('idle');
    setWhatsappStatus('idle');
    setSaveStatus('idle');
    setRevealedStep(1);
    setNotesHandled(false);
    setOpenDropdown(null);
    setSlideIndex(0);
    setForm((prev) => ({
      ...prev,
      startDate: '',
      flexibleDates: false,
      duration: 0,
      companion: '',
      customCompanion: '',
      partySize: 0,
      travelStyle: '',
      customStyle: '',
      budget: '',
      customBudget: '',
      regions: [],
      interests: [],
      notes: '',
    }));
    try {
      sessionStorage.removeItem(PENDING_PLAN_STORAGE_KEY);
    } catch {
      // Ignore
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const whatsappHref = useMemo(() => {
    if (!plan) return '';
    return buildWhatsAppShareUrl(fullWhatsAppDigits, plan, form, siteName);
  }, [plan, fullWhatsAppDigits, form, siteName]);

  const shareSummaryText = useMemo(() => {
    if (!plan) return '';
    const daysPreview = (plan.dailyPlans || [])
      .slice(0, 7)
      .map((d) => `Day ${d.day}: ${d.title}`)
      .join('\n');
    return [
      `${plan.planTitle} (${effectiveDuration} days in Bali)`,
      '',
      plan.summary,
      '',
      daysPreview,
      '',
      `Planned on ${siteName}: ${typeof window !== 'undefined' ? window.location.origin : ''}/planner`,
    ]
      .filter(Boolean)
      .join('\n');
  }, [plan, effectiveDuration, siteName]);

  const plannerShareUrl = useMemo(
    () => (typeof window !== 'undefined' ? `${window.location.origin}/planner` : '/planner'),
    []
  );

  const friendWhatsappShareHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(shareSummaryText)}`,
    [shareSummaryText]
  );

  const facebookShareHref = useMemo(
    () =>
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(plannerShareUrl)}&quote=${encodeURIComponent(plan?.planTitle || 'My Bali Trip Plan')}`,
    [plannerShareUrl, plan?.planTitle]
  );

  const telegramShareHref = useMemo(
    () =>
      `https://t.me/share/url?url=${encodeURIComponent(plannerShareUrl)}&text=${encodeURIComponent(shareSummaryText)}`,
    [plannerShareUrl, shareSummaryText]
  );

  const mailtoShareHref = useMemo(
    () =>
      `mailto:?subject=${encodeURIComponent(plan?.planTitle || 'Bali Trip Itinerary')}&body=${encodeURIComponent(shareSummaryText)}`,
    [plan?.planTitle, shareSummaryText]
  );

  const handleCopyShareText = async (noticeLabel = 'Copied itinerary to clipboard!') => {
    try {
      await navigator.clipboard.writeText(shareSummaryText);
      setShareCopyNotice(noticeLabel);
      setTimeout(() => setShareCopyNotice(null), 3200);
    } catch {
      setShareCopyNotice('Copy not supported here — select and copy text manually.');
      setTimeout(() => setShareCopyNotice(null), 3200);
    }
  };

  const handleOpenShare = async () => {
    setIsShareOpen(true);
    setShareCopyNotice(null);
  };

  const handleNativeDeviceShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: plan?.planTitle || `Bali Trip Plan — ${siteName}`,
          text: shareSummaryText,
          url: plannerShareUrl,
        });
      } catch {
        // User dismissed native share sheet
      }
    }
  };

  const matchedDayTours = useMemo(() => {
    if (!plan) return {};
    return matchToursToDays(plan.dailyPlans || [], plan.recommendedTours, catalogTours);
  }, [plan, catalogTours]);

  // Carousel Slide Definitions: Cover -> Day 1..N -> Budget & Tips -> Save & Share
  type CarouselSlide =
    | { id: string; label: string; kind: 'cover' }
    | { id: string; label: string; kind: 'day'; dayItem: GeneratedItinerary['dailyPlans'][number] }
    | { id: string; label: string; kind: 'budget' }
    | { id: string; label: string; kind: 'actions' };

  const slides: CarouselSlide[] = useMemo(() => {
    if (!plan) return [];
    const list: CarouselSlide[] = [{ id: 'cover', label: 'Cover', kind: 'cover' }];
    (plan.dailyPlans || []).forEach((d) => {
      list.push({ id: `day-${d.day}`, label: `Day ${d.day}`, kind: 'day', dayItem: d });
    });
    list.push({ id: 'budget', label: 'Budget & Tips', kind: 'budget' });
    list.push({ id: 'actions', label: 'Share & Save', kind: 'actions' });
    return list;
  }, [plan]);

  const goToSlide = useCallback(
    (targetIdx: number) => {
      if (!slides.length) return;
      const clamped = Math.max(0, Math.min(slides.length - 1, targetIdx));
      setSlideDirection(clamped >= slideIndex ? 1 : -1);
      setSlideIndex(clamped);
    },
    [slides.length, slideIndex]
  );

  // Keyboard arrow navigation when carousel result is open
  useEffect(() => {
    if (!plan) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goToSlide(slideIndex + 1);
      if (e.key === 'ArrowLeft') goToSlide(slideIndex - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [plan, slideIndex, goToSlide]);

  const regionsDisplayText =
    form.regions.length > 2
      ? `${form.regions.slice(0, 2).join(', ')} +${form.regions.length - 2}`
      : form.regions.join(' & ') || 'choose regions';

  const interestsDisplayText =
    form.interests.length > 2
      ? `${form.interests
          .slice(0, 2)
          .map((i) => INTEREST_OPTIONS.find((o) => o.id === i)?.label || i)
          .join(', ')} +${form.interests.length - 2}`
      : form.interests
          .map((i) => INTEREST_OPTIONS.find((o) => o.id === i)?.label || i)
          .join(' & ') || 'what matters';

  const todayDisplay = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    []
  );

  const currentSlide = slides[slideIndex];

  return (
    <div className="min-h-screen relative overflow-x-clip bg-[#FBF9F4] text-[#181816] pt-20 sm:pt-24 pb-32 sm:pb-24">
      {/* Joyful sunrise ambient horizon glow shared across both form & carousel */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 h-[44vh] z-0"
        style={{
          background:
            'radial-gradient(125% 95% at 50% 100%, rgba(255, 204, 122, 0.54) 0%, rgba(242, 179, 148, 0.34) 45%, rgba(251, 249, 244, 0) 85%)',
        }}
      />

      <Helmet>
        <title>Bali Trip Planner — {siteName}</title>
        <meta
          name="description"
          content={`Write a quick note to ${siteName} and receive a personalized day-by-day Bali itinerary carousel with matched tours.`}
        />
      </Helmet>

      {/* =================================================================== */}
      {/* JOYFUL BORDERLESS CAROUSEL RESULT — CIRCLED NAV + MIDDLE ARROWS      */}
      {/* =================================================================== */}
      {plan && currentSlide ? (
        <div ref={carouselTopRef} className="relative z-10 max-w-4xl mx-auto px-4 sm:px-8 pt-2 sm:pt-5">
          {/* Quiet Top Header + Plan Another */}
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[#8A857C]">
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full"
                style={{
                  background: 'linear-gradient(180deg, #F05D23 0%, #FFD57A 65%, #CBD6F6 100%)',
                }}
              />
              <span className="font-extrabold text-[#181816]">{form.name || 'Your'}</span>
              <span>·</span>
              <span className="font-bold text-[#181816]">
                {effectiveDuration} {effectiveDuration === 1 ? 'day' : 'days'}
              </span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-medium">
                {form.flexibleDates ? 'Flexible dates' : formatDisplayDate(form.startDate)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleStartOver}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8A857C] hover:text-[#181816] transition-colors no-print cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Plan another</span>
            </button>
          </div>

          {/* Circled Navigation Strip (Cover icon · Circled Day Numbers 1..N · Budget · Finish) */}
          <div className="mb-6 no-print">
            <div className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto py-1.5 px-1 no-scrollbar">
              {slides.map((s, idx) => {
                const isActive = idx === slideIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => goToSlide(idx)}
                    title={s.label}
                    aria-label={s.label}
                    style={{ borderRadius: '9999px' }}
                    className={cn(
                      'shrink-0 w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-xs sm:text-sm font-extrabold transition-all cursor-pointer',
                      isActive
                        ? 'bg-[#181816] text-white ring-[3px] ring-[#FFD57A] scale-105 shadow-[0_6px_16px_rgba(24,24,22,0.18)]'
                        : 'bg-[#F3EDE1]/85 text-[#5E5A52] hover:bg-[#EAE2D2] hover:text-[#181816]'
                    )}
                  >
                    {s.kind === 'cover' ? (
                      <BookOpen className="h-4 w-4" />
                    ) : s.kind === 'day' ? (
                      <span>{s.dayItem.day}</span>
                    ) : s.kind === 'budget' ? (
                      <Wallet className="h-4 w-4" />
                    ) : (
                      <BookmarkCheck className="h-4 w-4" />
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-center text-xs font-bold text-[#8A857C] mt-1.5">
              {currentSlide.kind === 'day'
                ? `Day ${currentSlide.dayItem.day} of ${plan.dailyPlans.length} · ${currentSlide.dayItem.title}`
                : currentSlide.label}
            </p>
          </div>

          {/* Open Borderless Carousel Stage with Middle Circular Arrows (Mobile + Desktop) */}
          <div
            className="relative"
            onTouchStart={(e) => {
              const touch = e.touches[0];
              if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY };
            }}
            onTouchEnd={(e) => {
              const start = touchStartRef.current;
              touchStartRef.current = null;
              const touch = e.changedTouches[0];
              if (!start || !touch) return;
              const dx = touch.clientX - start.x;
              const dy = touch.clientY - start.y;
              if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.35) {
                if (dx < 0) goToSlide(slideIndex + 1);
                else goToSlide(slideIndex - 1);
              }
            }}
          >
            {/* Middle Left Arrow (Visible on BOTH Mobile & Desktop) */}
            <button
              type="button"
              onClick={() => goToSlide(slideIndex - 1)}
              disabled={slideIndex === 0}
              aria-label="Previous slide"
              style={{ borderRadius: '9999px' }}
              className="flex absolute left-0 sm:-left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-11 sm:h-11 bg-[#181816] text-white shadow-[0_8px_22px_rgba(24,24,22,0.18)] items-center justify-center hover:scale-105 transition-all disabled:opacity-0 disabled:pointer-events-none no-print cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>

            {/* Middle Right Arrow (Visible on BOTH Mobile & Desktop) */}
            <button
              type="button"
              onClick={() => goToSlide(slideIndex + 1)}
              disabled={slideIndex === slides.length - 1}
              aria-label="Next slide"
              style={{ borderRadius: '9999px' }}
              className="flex absolute right-0 sm:-right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-11 sm:h-11 bg-[#181816] text-white shadow-[0_8px_22px_rgba(24,24,22,0.18)] items-center justify-center hover:scale-105 transition-all disabled:opacity-0 disabled:pointer-events-none no-print cursor-pointer"
            >
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentSlide.id}
                initial={{ opacity: 0, x: slideDirection * 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: slideDirection * -24 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="px-11 sm:px-14 lg:px-16 py-4 sm:py-6 min-h-[420px] flex flex-col justify-between"
              >
                {/* SLIDE 0: BORDERLESS JOYFUL COVER */}
                {currentSlide.kind === 'cover' && (() => {
                  const headline = splitTwoToneHeadline(plan.planTitle);
                  return (
                    <div className="space-y-8">
                      <div className="space-y-4">
                        <div className="flex items-center gap-3">
                          <JoyfulEmblem variant="sparkle" className="h-9 w-9" />
                          <span className="text-xs sm:text-sm font-bold text-[#8A857C]">
                            Made just for {form.name || 'you'}
                          </span>
                        </div>

                        <h1 className="text-3xl sm:text-[46px] font-extrabold leading-[1.1] tracking-tight [text-wrap:balance]">
                          {headline.lead && (
                            <span className="text-[#8A857C] font-semibold">{headline.lead} </span>
                          )}
                          <span className="text-[#181816]">{headline.emphasis}</span>
                        </h1>

                        <p className="text-base sm:text-xl text-[#4E4B44] font-medium leading-relaxed max-w-3xl">
                          {plan.summary}
                        </p>
                      </div>

                      {/* Unboxed Inline Snapshot Strip Separated by Dashed Hairlines */}
                      <div className="py-5 border-y border-dashed border-[#DFD7C8] grid grid-cols-2 sm:grid-cols-4 gap-5">
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-[#8A857C]">Duration</p>
                          <p className="text-base sm:text-lg font-extrabold text-[#181816]">
                            {effectiveDuration} {effectiveDuration === 1 ? 'day' : 'days'}
                          </p>
                        </div>

                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-[#8A857C]">Travelers</p>
                          <p className="text-base sm:text-lg font-extrabold text-[#181816]">
                            {form.partySize} {form.partySize === 1 ? 'guest' : 'guests'}
                          </p>
                        </div>

                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-[#8A857C]">Vibe</p>
                          <p className="text-base sm:text-lg font-extrabold text-[#181816] truncate">
                            {form.customStyle.trim() || styleMeta?.label || effectiveStyle}
                          </p>
                        </div>

                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-[#8A857C]">Est. budget</p>
                          <p className="text-base sm:text-lg font-extrabold text-[#181816] truncate">
                            {plan.estimatedTotalBudget?.amount || effectiveBudget}
                          </p>
                        </div>
                      </div>

                      {/* Borderless Day Jump Chapters Separated by Subtle Dashed Lines */}
                      {plan.dailyPlans && plan.dailyPlans.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-[#8A857C] mb-2">
                            Tap any day to jump right in
                          </p>
                          <div className="divide-y divide-dashed divide-[#E4DDD0]">
                            {plan.dailyPlans.map((d, dIdx) => {
                              const splitDay = splitTwoToneHeadline(d.title);
                              return (
                                <button
                                  key={d.day}
                                  type="button"
                                  onClick={() => goToSlide(dIdx + 1)}
                                  className="group w-full flex items-center gap-3.5 text-left py-3.5 hover:pl-1.5 transition-all cursor-pointer"
                                >
                                  <span
                                    style={{ borderRadius: '9999px' }}
                                    className="w-8 h-8 bg-[#FFD57A] font-extrabold text-xs text-[#4F3400] flex items-center justify-center shrink-0"
                                  >
                                    {d.day}
                                  </span>
                                  <span className="min-w-0 flex-1 text-base sm:text-lg font-extrabold tracking-tight leading-snug">
                                    {splitDay.lead && (
                                      <span className="text-[#8A857C] font-semibold">
                                        {splitDay.lead}{' '}
                                      </span>
                                    )}
                                    <span className="text-[#181816] group-hover:text-[#F05D23] transition-colors">
                                      {splitDay.emphasis}
                                    </span>
                                  </span>
                                  <ArrowRight className="h-4 w-4 text-[#8A857C] group-hover:text-[#181816] group-hover:translate-x-0.5 transition-all shrink-0" />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* SLIDES 1..N: BORDERLESS DAY STORY + STAY + BOOKABLE TOUR */}
                {currentSlide.kind === 'day' && (() => {
                  const dayItem = currentSlide.dayItem;
                  const dayTourMatch = matchedDayTours[dayItem.day];
                  const tour = dayTourMatch?.tour;
                  const tourImage = tour ? tour.featuredImage || tour.gallery?.[0] : '';
                  const priceInfo = tour ? getTourStartingPriceInfo(tour) : null;
                  const dayTitleParts = splitTwoToneHeadline(dayItem.title);

                  return (
                    <div className="space-y-8">
                      <div className="space-y-2 pb-5 border-b border-dashed border-[#DFD7C8]">
                        <div className="flex items-center gap-2.5">
                          <JoyfulEmblem
                            variant={dayItem.day % 2 === 0 ? 'moon' : 'sun'}
                            className="h-8 w-8"
                          />
                          <span className="text-xs sm:text-sm font-bold text-[#F05D23]">
                            Day {dayItem.day} of {plan.dailyPlans.length}
                          </span>
                        </div>
                        <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.12]">
                          {dayTitleParts.lead && (
                            <span className="text-[#8A857C] font-semibold">
                              {dayTitleParts.lead}{' '}
                            </span>
                          )}
                          <span className="text-[#181816]">{dayTitleParts.emphasis}</span>
                        </h2>
                      </div>

                      {/* Open Borderless Activities Flow */}
                      <div className="divide-y divide-dashed divide-[#E5DEC9]">
                        {(dayItem.activities || []).map((act, idx) => {
                          const visual = getActivityVisual(act.type);
                          const ActIcon = visual.icon;
                          const actTitleParts = splitTwoToneHeadline(act.title);
                          return (
                            <div
                              key={idx}
                              className="py-5 first:pt-1 flex items-start gap-4"
                            >
                              <span
                                style={{ borderRadius: '9999px' }}
                                className={cn(
                                  'w-10 h-10 flex items-center justify-center shrink-0 mt-0.5',
                                  visual.badgeBg,
                                  visual.iconColor
                                )}
                              >
                                <ActIcon className="h-5 w-5" strokeWidth={2.2} />
                              </span>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-baseline gap-2 text-xs">
                                  <span
                                    className="font-extrabold"
                                    style={{ color: visual.dotColor }}
                                  >
                                    {act.time}
                                  </span>
                                  <span className="font-semibold text-[#8A857C]">
                                    · {visual.label}
                                  </span>
                                </div>
                                <h3 className="text-lg sm:text-xl font-extrabold leading-snug tracking-tight">
                                  {actTitleParts.lead && (
                                    <span className="text-[#8A857C] font-semibold">
                                      {actTitleParts.lead}{' '}
                                    </span>
                                  )}
                                  <span className="text-[#181816]">{actTitleParts.emphasis}</span>
                                </h3>
                                <p className="text-sm sm:text-base text-[#4E4B44] leading-relaxed">
                                  {act.description}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Open Where to Stay + Matched Bookable Tour (Zero Boxes / Zero Borders) */}
                      <div className="pt-6 border-t border-dashed border-[#DFD7C8] grid lg:grid-cols-2 gap-8 items-start">
                        {dayItem.accommodationRecommendation?.name && (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-2.5">
                              <span
                                style={{ borderRadius: '9999px' }}
                                className="w-9 h-9 bg-[#BFEBE6] text-[#124B47] flex items-center justify-center shrink-0"
                              >
                                <Hotel className="h-4 w-4" />
                              </span>
                              <span className="text-xs font-bold text-[#8A857C]">
                                Where to rest tonight
                              </span>
                            </div>
                            <p className="text-lg sm:text-xl font-extrabold tracking-tight leading-snug">
                              <span className="text-[#8A857C] font-semibold">Stay at </span>
                              <span className="text-[#181816]">
                                {dayItem.accommodationRecommendation.name}
                              </span>
                            </p>
                            <p className="text-sm text-[#4E4B44] leading-relaxed">
                              {dayItem.accommodationRecommendation.reason}
                            </p>
                            {dayItem.accommodationRecommendation.estimatedPrice && (
                              <p className="text-xs sm:text-sm font-extrabold text-[#181816]">
                                {dayItem.accommodationRecommendation.estimatedPrice}
                              </p>
                            )}
                          </div>
                        )}

                        {tour ? (
                          <div className="space-y-3">
                            {tourImage && (
                              <Link
                                to={`/tour/${tour.slug}`}
                                className="block relative h-44 rounded-[14px] overflow-hidden"
                              >
                                <SmartImage
                                  src={tourImage}
                                  alt={tour.title}
                                  className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                                />
                              </Link>
                            )}
                            <div className="space-y-1.5">
                              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F05D23]">
                                <Ticket className="h-3.5 w-3.5" />
                                <span>Bookable for Day {dayItem.day}</span>
                              </div>
                              <h3 className="text-lg sm:text-xl font-extrabold text-[#181816] leading-snug">
                                {tour.title}
                              </h3>
                              <p className="text-xs sm:text-sm text-[#4E4B44] leading-relaxed">
                                {dayTourMatch.reason}
                              </p>
                              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#8A857C] pt-1">
                                {tour.duration && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3.5 w-3.5 text-[#F05D23]" />
                                    {tour.duration}
                                  </span>
                                )}
                                {tour.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 text-[#F05D23]" />
                                    {tour.location}
                                  </span>
                                )}
                                {tour.rating ? (
                                  <span className="inline-flex items-center gap-1 font-extrabold text-[#181816]">
                                    <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                                    {tour.rating.toFixed(1)}
                                  </span>
                                ) : null}
                              </div>
                              <div className="pt-2.5 flex items-center justify-between gap-3">
                                <div>
                                  {priceInfo && priceInfo.price > 0 ? (
                                    <p className="text-base font-extrabold text-[#181816]">
                                      <span className="text-xs font-semibold text-[#8A857C] mr-1">
                                        From
                                      </span>
                                      <FormattedPrice amount={priceInfo.price} />
                                    </p>
                                  ) : (
                                    <span className="text-xs font-bold text-[#8A857C]">
                                      Private guided tour
                                    </span>
                                  )}
                                </div>
                                <Link
                                  to={`/tour/${tour.slug}`}
                                  style={{ borderRadius: '9999px' }}
                                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#181816] text-white text-xs font-bold hover:bg-[#2E2E29] transition-colors"
                                >
                                  <span>Book tour</span>
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-2.5">
                              <JoyfulEmblem variant="compass" className="h-8 w-8" />
                              <span className="text-xs font-bold text-[#8A857C]">
                                Flexible ride
                              </span>
                            </div>
                            <p className="text-lg font-extrabold text-[#181816]">
                              <span className="text-[#8A857C] font-semibold">Want a </span>
                              private driver on Day {dayItem.day}?
                            </p>
                            <p className="text-sm text-[#4E4B44] leading-relaxed">
                              Pair this route with a relaxed private car or curated day tour.
                            </p>
                            <Link
                              to="/tours"
                              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#F05D23] hover:underline"
                            >
                              Browse website tours <ArrowRight className="h-4 w-4" />
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* SLIDE N+1: BORDERLESS JOYFUL BUDGET & LOCAL TIPS */}
                {currentSlide.kind === 'budget' && (
                  <div className="space-y-8">
                    <div className="space-y-3 pb-6 border-b border-dashed border-[#DFD7C8]">
                      <div className="flex items-center gap-2.5">
                        <JoyfulEmblem variant="pencil" className="h-8 w-8" />
                        <span className="text-xs sm:text-sm font-bold text-[#8A857C]">
                          Good to know
                        </span>
                      </div>
                      <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.15]">
                        <span className="text-[#8A857C] font-semibold">Expect around </span>
                        <span className="text-[#181816]">
                          {plan.estimatedTotalBudget?.amount || effectiveBudget}
                        </span>
                        <span className="text-[#8A857C] font-semibold"> for the trip.</span>
                      </h2>
                      {plan.estimatedTotalBudget?.breakdown && (
                        <p className="text-sm sm:text-lg text-[#4E4B44] leading-relaxed max-w-2xl">
                          {plan.estimatedTotalBudget.breakdown}
                        </p>
                      )}
                    </div>

                    {plan.travelTips && plan.travelTips.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                          <span className="text-[#8A857C] font-semibold">Little local notes </span>
                          <span className="text-[#181816]">worth packing.</span>
                        </h3>
                        <ul className="divide-y divide-dashed divide-[#E5DEC9]">
                          {plan.travelTips.map((tip, i) => (
                            <li
                              key={i}
                              className="py-3.5 flex items-start gap-3 text-sm sm:text-base text-[#4B4842] font-medium leading-relaxed"
                            >
                              <span
                                style={{ borderRadius: '9999px' }}
                                className="w-6 h-6 bg-[#FFD57A] text-[#4F3400] font-extrabold text-xs flex items-center justify-center shrink-0 mt-0.5"
                              >
                                {i + 1}
                              </span>
                              <span>{tip}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {plan.recommendedTours && plan.recommendedTours.length > 0 && (
                      <div className="pt-4 border-t border-dashed border-[#DFD7C8] space-y-3">
                        <p className="text-xs font-bold text-[#8A857C]">
                          Website tours that fit right into this route
                        </p>
                        <div className="divide-y divide-dashed divide-[#E5DEC9]">
                          {plan.recommendedTours.map((t, idx) => (
                            <Link
                              key={t.tourId || idx}
                              to={`/tour/${t.slug}`}
                              className="group py-3.5 flex items-center justify-between gap-4 hover:pl-1.5 transition-all"
                            >
                              <div className="min-w-0">
                                <p className="text-base font-extrabold text-[#181816] group-hover:text-[#F05D23] transition-colors">
                                  {t.title}
                                </p>
                                <p className="text-xs sm:text-sm text-[#6A665E] mt-0.5">
                                  {t.reason}
                                </p>
                              </div>
                              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#F05D23] shrink-0">
                                Book <ArrowRight className="h-3.5 w-3.5" />
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* FINAL SLIDE: BORDERLESS CELEBRATION — JUST TWO PILL CTAs */}
                {currentSlide.kind === 'actions' && (
                  <div className="py-8 sm:py-12 text-center max-w-xl mx-auto space-y-6">
                    <div className="flex justify-center">
                      <JoyfulEmblem variant="sparkle" className="h-12 w-12" />
                    </div>
                    <div className="space-y-3">
                      <p className="text-xs sm:text-sm font-bold text-[#F05D23]">
                        All yours, {form.name || 'friend'}!
                      </p>
                      <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
                        <span className="text-[#8A857C] font-semibold">Your </span>
                        <span className="text-[#181816]">
                          {effectiveDuration}-day Bali adventure
                        </span>
                        <span className="text-[#8A857C] font-semibold"> is ready.</span>
                      </h2>
                      <p className="text-sm sm:text-lg text-[#5E5A52] leading-relaxed">
                        Send this itinerary to travel buddies or save a copy to your account.
                      </p>
                    </div>

                    {(emailStatus === 'sent' || whatsappStatus === 'sent') && (
                      <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-[#1B6B46]">
                        {emailStatus === 'sent' && (
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4" />
                            Emailed to {form.email}
                          </span>
                        )}
                        {whatsappStatus === 'sent' && (
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4" />
                            Sent on WhatsApp
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenShare()}
                        style={{ borderRadius: '9999px' }}
                        className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-white text-[#181816] shadow-[0_8px_24px_rgba(24,24,22,0.08)] text-sm font-extrabold hover:-translate-y-0.5 transition-all cursor-pointer"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>Share</span>
                      </button>

                      {user ? (
                        saveStatus === 'saved' ? (
                          <Link
                            to="/customer/my-plans"
                            style={{ borderRadius: '9999px' }}
                            className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#1B6B46] text-white shadow-[0_10px_24px_rgba(27,107,70,0.2)] text-sm font-extrabold hover:opacity-95 transition-opacity"
                          >
                            <BookmarkCheck className="h-4 w-4" />
                            <span>Saved · Open My Plans</span>
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled={saveStatus === 'saving'}
                            onClick={() => void savePlanToAccount(plan, form)}
                            style={{ borderRadius: '9999px' }}
                            className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#181816] text-white shadow-[0_10px_24px_rgba(24,24,22,0.18)] text-sm font-extrabold hover:bg-[#2C2C28] transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            <BookmarkCheck className="h-4 w-4" />
                            <span>{saveStatus === 'saving' ? 'Saving...' : 'Save to my Plan'}</span>
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={handleLoginToSave}
                          style={{ borderRadius: '9999px' }}
                          className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#181816] text-white shadow-[0_10px_24px_rgba(24,24,22,0.18)] text-sm font-extrabold hover:bg-[#2C2C28] transition-colors cursor-pointer"
                        >
                          <LogIn className="h-4 w-4" />
                          <span>Save to my Plan</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Two Clean Borderless Pill CTAs Below Carousel: Share & Save to my Plan */}
          <div className="mt-6 pt-5 border-t border-dashed border-[#DFD7C8] flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 no-print">
            <button
              type="button"
              onClick={() => void handleOpenShare()}
              style={{ borderRadius: '9999px' }}
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-white text-[#181816] shadow-[0_8px_22px_rgba(24,24,22,0.07)] text-sm font-extrabold hover:-translate-y-0.5 transition-all cursor-pointer"
            >
              <Share2 className="h-4 w-4" />
              <span>Share</span>
            </button>

            {user ? (
              saveStatus === 'saved' ? (
                <Link
                  to="/customer/my-plans"
                  style={{ borderRadius: '9999px' }}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#1B6B46] text-white shadow-[0_8px_22px_rgba(27,107,70,0.2)] text-sm font-extrabold hover:opacity-95 transition-opacity"
                >
                  <BookmarkCheck className="h-4 w-4" />
                  <span>Saved to my Plan</span>
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={saveStatus === 'saving'}
                  onClick={() => void savePlanToAccount(plan, form)}
                  style={{ borderRadius: '9999px' }}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#181816] text-white shadow-[0_8px_22px_rgba(24,24,22,0.16)] text-sm font-extrabold hover:bg-[#2C2C28] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <BookmarkCheck className="h-4 w-4" />
                  <span>{saveStatus === 'saving' ? 'Saving...' : 'Save to my Plan'}</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleLoginToSave}
                style={{ borderRadius: '9999px' }}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#181816] text-white shadow-[0_8px_22px_rgba(24,24,22,0.16)] text-sm font-extrabold hover:bg-[#2C2C28] transition-colors cursor-pointer"
              >
                <BookmarkCheck className="h-4 w-4" />
                <span>Save to my Plan</span>
              </button>
            )}
          </div>

          {/* Joyful Share Modal / Panel (WhatsApp, Facebook, Instagram, Telegram, Email, Copy & Device Share) */}
          <AnimatePresence>
            {isShareOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
                onClick={() => setIsShareOpen(false)}
              >
                <motion.div
                  initial={{ y: 24, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 24, opacity: 0 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#FFFDF8] shadow-[0_24px_60px_rgba(0,0,0,0.2)] p-6 space-y-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[#F05D23]">Share itinerary</p>
                      <h3 className="text-2xl font-extrabold tracking-tight mt-0.5">
                        <span className="text-[#8A857C] font-semibold">Send to </span>
                        <span className="text-[#181816]">a friend</span>
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsShareOpen(false)}
                      aria-label="Close share dialog"
                      style={{ borderRadius: '9999px' }}
                      className="w-8 h-8 flex items-center justify-center bg-[#F3EDE1] text-[#181816] hover:bg-[#E7DFCE] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {shareCopyNotice && (
                    <div className="rounded-[12px] bg-[#D4E6CD] text-[#1E4420] px-3.5 py-2.5 text-xs font-bold flex items-center gap-2">
                      <Check className="h-4 w-4 shrink-0" />
                      <span>{shareCopyNotice}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <a
                      href={friendWhatsappShareHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 p-3 rounded-[14px] bg-[#F7F3EA] hover:bg-[#EFE8D9] transition-colors"
                    >
                      <span
                        style={{ borderRadius: '9999px' }}
                        className="w-9 h-9 bg-[#BFEBE6] text-[#124B47] flex items-center justify-center shrink-0 font-extrabold text-xs"
                      >
                        WA
                      </span>
                      <span className="text-sm font-bold text-[#181816]">WhatsApp</span>
                    </a>

                    <a
                      href={facebookShareHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 p-3 rounded-[14px] bg-[#F7F3EA] hover:bg-[#EFE8D9] transition-colors"
                    >
                      <span
                        style={{ borderRadius: '9999px' }}
                        className="w-9 h-9 bg-[#CBD6F6] text-[#1F2F61] flex items-center justify-center shrink-0 font-extrabold text-xs"
                      >
                        FB
                      </span>
                      <span className="text-sm font-bold text-[#181816]">Facebook</span>
                    </a>

                    <a
                      href="https://www.instagram.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void handleCopyShareText('Copied trip summary — paste it in your Instagram DM!')}
                      className="flex items-center gap-3 p-3 rounded-[14px] bg-[#F7F3EA] hover:bg-[#EFE8D9] transition-colors"
                    >
                      <span
                        style={{ borderRadius: '9999px' }}
                        className="w-9 h-9 bg-[#F5CAD2] text-[#611B2B] flex items-center justify-center shrink-0 font-extrabold text-xs"
                      >
                        IG
                      </span>
                      <span className="text-sm font-bold text-[#181816]">Instagram</span>
                    </a>

                    <a
                      href={telegramShareHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 p-3 rounded-[14px] bg-[#F7F3EA] hover:bg-[#EFE8D9] transition-colors"
                    >
                      <span
                        style={{ borderRadius: '9999px' }}
                        className="w-9 h-9 bg-[#D6E0F7] text-[#203363] flex items-center justify-center shrink-0 font-extrabold text-xs"
                      >
                        TG
                      </span>
                      <span className="text-sm font-bold text-[#181816]">Telegram</span>
                    </a>

                    <a
                      href={mailtoShareHref}
                      className="flex items-center gap-3 p-3 rounded-[14px] bg-[#F7F3EA] hover:bg-[#EFE8D9] transition-colors"
                    >
                      <span
                        style={{ borderRadius: '9999px' }}
                        className="w-9 h-9 bg-[#FFD57A] text-[#4F3400] flex items-center justify-center shrink-0"
                      >
                        <Mail className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-bold text-[#181816]">Email Friend</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleCopyShareText('Trip summary & link copied!')}
                      className="flex items-center gap-3 p-3 rounded-[14px] bg-[#F7F3EA] hover:bg-[#EFE8D9] transition-colors text-left cursor-pointer"
                    >
                      <span
                        style={{ borderRadius: '9999px' }}
                        className="w-9 h-9 bg-[#E5C9B6] text-[#4B2B17] flex items-center justify-center shrink-0"
                      >
                        <Copy className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-bold text-[#181816]">Copy Text</span>
                    </button>
                  </div>

                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      onClick={() => void handleNativeDeviceShare()}
                      style={{ borderRadius: '9999px' }}
                      className="w-full py-3.5 bg-[#181816] text-white text-sm font-extrabold hover:bg-[#2C2C28] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Share2 className="h-4 w-4" />
                      <span>Share via device apps...</span>
                    </button>
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        /* =================================================================== */
        /* FIRST-PERSON LETTER TO BALI ADVENTOURS — AUTO-LOADING PARAGRAPHS    */
        /* =================================================================== */
        <div
          ref={dropdownContainerRef}
          className="relative z-10 max-w-3xl mx-auto px-5 sm:px-8 pt-2 sm:pt-8"
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-[#8A857C] mb-5 sm:mb-7">
            <span
              aria-hidden="true"
              className="h-3 w-3 rounded-full"
              style={{
                background: 'linear-gradient(180deg, #F05D23 0%, #FFD57A 65%, #CBD6F6 100%)',
              }}
            />
            <span>{todayDisplay}</span>
          </div>

          {isGenerating ? (
            <div className="py-14 sm:py-20 space-y-5 max-w-2xl">
              <JoyfulEmblem variant="sun" className="h-10 w-10" />
              <h2 className="text-3xl sm:text-[42px] font-extrabold leading-[1.15] tracking-tight">
                <span className="text-[#8A857C] font-semibold">Hang tight, </span>
                <span className="text-[#181816]">{form.name.trim() || 'friend'}!</span>
                <span className="text-[#8A857C] font-semibold"> We are crafting </span>
                <span className="text-[#181816]">your dream trip.</span>
              </h2>
              <p className="text-sm sm:text-lg text-[#5E5A52] leading-relaxed">
                Usually takes 10–20 seconds — pairing scenic routes, cozy stays, and bookable tours across {form.regions.join(', ')}.
              </p>
              <div className="inline-flex items-center gap-2 pt-2 text-xs sm:text-sm font-bold text-[#F05D23]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Putting everything together for you...</span>
              </div>
            </div>
          ) : (
            <>
              {/* STEP PARAGRAPHS — FIRST-PERSON VOICE, EXTRA-BOLD TWO-TONE CONTRAST, AUTO-LOADING */}
              <div className="space-y-4 sm:space-y-5 text-[24px] sm:text-[31px] lg:text-[34px] font-semibold tracking-tight leading-[1.46] text-[#8A857C]">
                {/* Step 1: Hi <SiteName>, I am ..., I plan to visit Bali ... for ... days */}
                <p>
                  <span>Hi </span>
                  <span className="text-[#181816] font-extrabold">{siteName}</span>
                  <span>, I am </span>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, name: e.target.value }));
                      setStepError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!form.flexibleDates && !form.startDate) {
                          setOpenDropdown('date');
                        } else if (form.duration <= 0) {
                          setOpenDropdown('days');
                        } else if (form.name.trim()) {
                          revealStep(2);
                        }
                      }
                    }}
                    placeholder="your name"
                    aria-label="Your name"
                    style={{
                      width: `${Math.max(8, Math.min(18, (form.name || 'your name').length + 1))}ch`,
                    }}
                    className="inline-reading-input inline-block bg-transparent border-b-2 border-[#C8C2B5] focus:border-[#181816] text-[24px] sm:text-[31px] lg:text-[34px] leading-[1.46] tracking-tight [font-family:inherit] font-extrabold text-[#181816] placeholder:font-semibold placeholder:text-[#B8B2A5] focus:outline-none px-0.5 pb-0.5 mx-1 transition-colors"
                  />
                  <span>, I plan to visit Bali </span>
                  <InlinePicker
                    active={openDropdown === 'date'}
                    isPrompt={!form.flexibleDates && !form.startDate}
                    onClick={() => toggleDropdown('date')}
                  >
                    {displayStartDate}
                  </InlinePicker>
                  <span> for </span>
                  <InlinePicker
                    active={openDropdown === 'days'}
                    isPrompt={form.duration <= 0}
                    onClick={() => toggleDropdown('days')}
                  >
                    {form.duration > 0
                      ? `${form.duration} ${form.duration === 1 ? 'day' : 'days'}`
                      : 'pick days'}
                  </InlinePicker>
                  <span>.</span>
                </p>

                {/* Step 2: Help me plan my trip. I'm coming with ..., ... people */}
                {revealedStep >= 2 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>Help me plan my trip. I&apos;m coming with </span>
                    <InlinePicker
                      active={openDropdown === 'companion'}
                      isPrompt={!form.customCompanion.trim() && !companionMeta}
                      onClick={() => toggleDropdown('companion')}
                    >
                      {form.customCompanion.trim() || companionMeta?.label || "who's joining"}
                    </InlinePicker>
                    <span>, </span>
                    <InlinePicker
                      active={openDropdown === 'partySize'}
                      isPrompt={form.partySize <= 0}
                      onClick={() => toggleDropdown('partySize')}
                    >
                      {form.partySize > 0
                        ? `${form.partySize} ${form.partySize === 1 ? 'person' : 'people'}`
                        : 'how many'}
                    </InlinePicker>
                    <span> total.</span>
                  </motion.p>
                )}

                {/* Step 3: Travel style */}
                {revealedStep >= 3 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>I want the vibe to feel </span>
                    <InlinePicker
                      active={openDropdown === 'style'}
                      isPrompt={!form.customStyle.trim() && !styleMeta}
                      onClick={() => toggleDropdown('style')}
                    >
                      {form.customStyle.trim() || styleMeta?.label || 'choose trip vibe'}
                    </InlinePicker>
                    <span>.</span>
                  </motion.p>
                )}

                {/* Step 4: Comfort budget */}
                {revealedStep >= 4 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>My budget comfort is </span>
                    <InlinePicker
                      active={openDropdown === 'budget'}
                      isPrompt={!form.customBudget.trim() && !budgetMeta}
                      onClick={() => toggleDropdown('budget')}
                    >
                      {form.customBudget.trim() || budgetMeta?.label || 'choose budget'}
                    </InlinePicker>
                    <span>.</span>
                  </motion.p>
                )}

                {/* Step 5: Regions */}
                {revealedStep >= 5 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>I&apos;d love to explore </span>
                    <InlinePicker
                      active={openDropdown === 'regions'}
                      isPrompt={form.regions.length === 0}
                      onClick={() => toggleDropdown('regions')}
                    >
                      {form.regions.length > 0 ? regionsDisplayText : 'choose regions'}
                    </InlinePicker>
                    <span>.</span>
                  </motion.p>
                )}

                {/* Step 6: What matters most */}
                {revealedStep >= 6 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>What matters most to me is </span>
                    <InlinePicker
                      active={openDropdown === 'interests'}
                      isPrompt={form.interests.length === 0}
                      onClick={() => toggleDropdown('interests')}
                    >
                      {form.interests.length > 0 ? interestsDisplayText : 'choose highlights'}
                    </InlinePicker>
                    <span>.</span>
                  </motion.p>
                )}

                {/* Step 7: Special notes */}
                {revealedStep >= 7 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>Special notes: </span>
                    <InlinePicker
                      active={openDropdown === 'notes'}
                      isPrompt={!form.notes.trim() && !notesHandled}
                      onClick={() => toggleDropdown('notes')}
                    >
                      {form.notes.trim()
                        ? form.notes.trim().slice(0, 26) + (form.notes.trim().length > 26 ? '…' : '')
                        : notesHandled
                          ? 'none'
                          : 'add note or skip'}
                    </InlinePicker>
                    <span>.</span>
                  </motion.p>
                )}

                {/* Step 8: Delivery preference */}
                {revealedStep >= 8 && (
                  <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <span>I want the plan sent to my </span>
                    <InlinePicker
                      active={openDropdown === 'delivery'}
                      onClick={() => toggleDropdown('delivery')}
                    >
                      {deliveryMeta.label}
                    </InlinePicker>
                    {(form.preferredContact === 'email' || form.preferredContact === 'both') && (
                      <>
                        <span>: </span>
                        <input
                          type="email"
                          value={form.email}
                          onChange={(e) => {
                            setForm((prev) => ({ ...prev, email: e.target.value }));
                            setStepError(null);
                          }}
                          placeholder="you@email.com"
                          aria-label="Email address"
                          style={{
                            width: `${Math.max(12, Math.min(26, (form.email || 'you@email.com').length + 1))}ch`,
                          }}
                          className="inline-reading-input inline-block bg-transparent border-b-2 border-[#C8C2B5] focus:border-[#181816] text-[24px] sm:text-[31px] lg:text-[34px] leading-[1.46] tracking-tight [font-family:inherit] font-extrabold text-[#181816] placeholder:font-semibold placeholder:text-[#B8B2A5] focus:outline-none px-0.5 pb-0.5 mx-1 transition-colors"
                        />
                      </>
                    )}
                    {(form.preferredContact === 'whatsapp' || form.preferredContact === 'both') && (
                      <>
                        <span>{form.preferredContact === 'both' ? ' and ' : ': '}</span>
                        <select
                          value={form.whatsappCountryCode}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, whatsappCountryCode: e.target.value }))
                          }
                          aria-label="WhatsApp country code"
                          className="inline-reading-input inline-block bg-transparent border-b-2 border-[#C8C2B5] focus:border-[#181816] text-[24px] sm:text-[31px] lg:text-[34px] leading-[1.46] tracking-tight [font-family:inherit] font-extrabold text-[#181816] px-0.5 pb-0.5 mx-1 focus:outline-none cursor-pointer"
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="tel"
                          value={form.whatsappNumber}
                          onChange={(e) => {
                            setForm((prev) => ({ ...prev, whatsappNumber: e.target.value }));
                            setStepError(null);
                          }}
                          placeholder="812 3456 7890"
                          aria-label="WhatsApp phone number"
                          style={{
                            width: `${Math.max(12, Math.min(16, (form.whatsappNumber || '812 3456 7890').length + 1))}ch`,
                          }}
                          className="inline-reading-input inline-block bg-transparent border-b-2 border-[#C8C2B5] focus:border-[#181816] text-[24px] sm:text-[31px] lg:text-[34px] leading-[1.46] tracking-tight [font-family:inherit] font-extrabold text-[#181816] placeholder:font-semibold placeholder:text-[#B8B2A5] focus:outline-none px-0.5 pb-0.5 mx-1 transition-colors"
                        />
                      </>
                    )}
                    <span>.</span>
                  </motion.p>
                )}
              </div>

              {/* BORDERLESS FLOATING POPOVER MENU (ONLY OPEN WHEN AN UNDERLINED PICKER IS TAPPED) */}
              <AnimatePresence>
                {openDropdown && (
                  <motion.div
                    key={openDropdown}
                    initial={{ opacity: 0, y: 8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.985 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="mt-5 rounded-[24px] bg-white/95 backdrop-blur-md shadow-[0_24px_60px_rgba(24,24,22,0.12)] p-5"
                  >
                    {openDropdown === 'date' && (
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-[#181816]">
                          When do you plan to visit Bali?
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                          <input
                            type="date"
                            min={todayIso}
                            value={form.startDate}
                            onChange={(e) => {
                              setForm((prev) => ({
                                ...prev,
                                startDate: e.target.value,
                                flexibleDates: false,
                              }));
                              setStepError(null);
                              setOpenDropdown(form.duration <= 0 ? 'days' : null);
                            }}
                            className="flex-1 min-w-[180px] bg-transparent border-b-2 border-[#D5CEBF] focus:border-[#181816] py-2 text-sm font-bold text-[#181816] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({ ...prev, flexibleDates: true }));
                              setStepError(null);
                              setOpenDropdown(form.duration <= 0 ? 'days' : null);
                            }}
                            className={cn(
                              'px-4 py-2 rounded-full text-xs font-semibold transition-all',
                              form.flexibleDates
                                ? 'bg-[#181816] text-white'
                                : 'bg-[#F5F1E8] text-[#5D5952] hover:bg-[#ECE6DA]'
                            )}
                          >
                            flexible dates
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'days' && (
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-[#181816]">
                          How many days in Bali?
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap gap-2">
                            {DURATION_PRESETS.map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => {
                                  setForm((prev) => ({ ...prev, duration: d }));
                                  setOpenDropdown(null);
                                }}
                                className={cn(
                                  'px-4 py-2 rounded-full text-sm font-semibold transition-all',
                                  form.duration === d
                                    ? 'bg-[#181816] text-white'
                                    : 'bg-[#F5F1E8] text-[#5D5952] hover:bg-[#ECE6DA]'
                                )}
                              >
                                {d} days
                              </button>
                            ))}
                          </div>
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  duration: Math.max(1, (prev.duration || 1) - 1),
                                }))
                              }
                              aria-label="Decrease days"
                              className="h-8 w-8 rounded-full bg-[#F5F1E8] text-[#181816] flex items-center justify-center hover:bg-[#ECE6DA]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-sm font-bold min-w-[38px] text-center">
                              {form.duration || 1}d
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  duration: Math.min(21, (prev.duration || 0) + 1),
                                }))
                              }
                              aria-label="Increase days"
                              className="h-8 w-8 rounded-full bg-[#F5F1E8] text-[#181816] flex items-center justify-center hover:bg-[#ECE6DA]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setForm((prev) => ({
                                  ...prev,
                                  duration: prev.duration > 0 ? prev.duration : 7,
                                }));
                                setOpenDropdown(null);
                              }}
                              className="text-xs font-bold text-[#181816] px-2"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'companion' && (
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-[#181816]">
                          Who is joining you?
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {COMPANION_OPTIONS.map((opt) => (
                            <DropdownOptionRow
                              key={opt.id}
                              label={opt.label}
                              sub={opt.sub}
                              icon={opt.icon}
                              badgeBg={opt.badgeBg}
                              iconColor={opt.iconColor}
                              selected={!form.customCompanion.trim() && form.companion === opt.id}
                              onClick={() => {
                                setForm((prev) => ({
                                  ...prev,
                                  companion: opt.id,
                                  customCompanion: '',
                                  partySize: opt.defaultCount ?? prev.partySize,
                                }));
                                setOpenDropdown(null);
                                revealStep(3);
                              }}
                            />
                          ))}
                        </div>
                        <div className="flex gap-2 pt-2 border-t border-[#EFE8DC]">
                          <input
                            type="text"
                            value={form.customCompanion}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, customCompanion: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                setOpenDropdown(null);
                                revealStep(3);
                              }
                            }}
                            placeholder="Or type custom companion..."
                            className="flex-1 bg-transparent border-b border-[#D5CEBF] focus:border-[#181816] focus:outline-none text-sm font-semibold py-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDropdown(null);
                              revealStep(3);
                            }}
                            className="text-xs font-bold text-[#181816] px-3"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'partySize' && (
                      <div className="flex items-center justify-between gap-4">
                        <p className="text-base font-semibold text-[#181816]">How many people?</p>
                        <div className="flex items-center gap-3">
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  partySize: Math.max(1, (prev.partySize || 1) - 1),
                                }))
                              }
                              aria-label="Decrease guests"
                              className="h-8 w-8 rounded-full bg-[#F5F1E8] text-[#181816] flex items-center justify-center hover:bg-[#ECE6DA]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-base font-bold min-w-[32px] text-center">
                              {form.partySize || 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  partySize: Math.min(30, (prev.partySize || 1) + 1),
                                }))
                              }
                              aria-label="Increase guests"
                              className="h-8 w-8 rounded-full bg-[#F5F1E8] text-[#181816] flex items-center justify-center hover:bg-[#ECE6DA]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({
                                ...prev,
                                partySize: prev.partySize > 0 ? prev.partySize : 1,
                              }));
                              setOpenDropdown(null);
                            }}
                            className="px-4 py-1.5 rounded-full bg-[#181816] text-white text-xs font-bold"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'style' && (
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-[#181816]">
                          How should the trip feel?
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                          {STYLE_OPTIONS.map((opt) => (
                            <DropdownOptionRow
                              key={opt.id}
                              label={opt.label}
                              sub={opt.sub}
                              icon={opt.icon}
                              badgeBg={opt.badgeBg}
                              iconColor={opt.iconColor}
                              selected={!form.customStyle.trim() && form.travelStyle === opt.id}
                              onClick={() => {
                                setForm((prev) => ({
                                  ...prev,
                                  travelStyle: opt.id,
                                  customStyle: '',
                                }));
                                setOpenDropdown(null);
                                revealStep(4);
                              }}
                            />
                          ))}
                        </div>
                        <div className="flex gap-2 pt-2 border-t border-[#EFE8DC]">
                          <input
                            type="text"
                            value={form.customStyle}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, customStyle: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                setOpenDropdown(null);
                                revealStep(4);
                              }
                            }}
                            placeholder="Or describe your own style..."
                            className="flex-1 bg-transparent border-b border-[#D5CEBF] focus:border-[#181816] focus:outline-none text-sm font-semibold py-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDropdown(null);
                              revealStep(4);
                            }}
                            className="text-xs font-bold text-[#181816] px-3"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'budget' && (
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-[#181816]">
                          What comfort level fits best?
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {BUDGET_OPTIONS.map((opt) => (
                            <DropdownOptionRow
                              key={opt.id}
                              label={opt.label}
                              sub={opt.sub}
                              icon={opt.icon}
                              badgeBg={opt.badgeBg}
                              iconColor={opt.iconColor}
                              selected={!form.customBudget.trim() && form.budget === opt.id}
                              onClick={() => {
                                setForm((prev) => ({
                                  ...prev,
                                  budget: opt.id,
                                  customBudget: '',
                                }));
                                setOpenDropdown(null);
                                revealStep(5);
                              }}
                            />
                          ))}
                        </div>
                        <div className="flex gap-2 pt-2 border-t border-[#EFE8DC]">
                          <input
                            type="text"
                            value={form.customBudget}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, customBudget: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                setOpenDropdown(null);
                                revealStep(5);
                              }
                            }}
                            placeholder="Or type custom budget..."
                            className="flex-1 bg-transparent border-b border-[#D5CEBF] focus:border-[#181816] focus:outline-none text-sm font-semibold py-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDropdown(null);
                              revealStep(5);
                            }}
                            className="text-xs font-bold text-[#181816] px-3"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'regions' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-base font-semibold text-[#181816]">
                            Which regions of Bali?
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDropdown(null);
                              if (form.regions.length > 0) revealStep(6);
                            }}
                            className="px-4 py-1.5 rounded-full bg-[#181816] text-white text-xs font-bold"
                          >
                            Done →
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                          {REGION_OPTIONS.map((opt) => (
                            <DropdownOptionRow
                              key={opt.id}
                              label={opt.label}
                              sub={opt.sub}
                              icon={opt.icon}
                              badgeBg={opt.badgeBg}
                              iconColor={opt.iconColor}
                              selected={form.regions.includes(opt.id)}
                              onClick={() => toggleMulti('regions', opt.id)}
                            />
                          ))}
                        </div>
                        <div className="flex gap-2 pt-2 border-t border-[#EFE8DC]">
                          <input
                            type="text"
                            value={customRegionInput}
                            onChange={(e) => setCustomRegionInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addCustomRegion();
                              }
                            }}
                            placeholder="Add another region (e.g. Munduk)..."
                            className="flex-1 bg-transparent border-b border-[#D5CEBF] focus:border-[#181816] focus:outline-none text-sm font-semibold py-1.5"
                          />
                          <button
                            type="button"
                            onClick={addCustomRegion}
                            className="text-xs font-bold text-[#181816] px-3"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'interests' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-base font-semibold text-[#181816]">
                            What matters most to you?
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDropdown(null);
                              if (form.interests.length > 0) revealStep(7);
                            }}
                            className="px-4 py-1.5 rounded-full bg-[#181816] text-white text-xs font-bold"
                          >
                            Done →
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                          {INTEREST_OPTIONS.map((opt) => (
                            <DropdownOptionRow
                              key={opt.id}
                              label={opt.label}
                              sub={opt.sub}
                              icon={opt.icon}
                              badgeBg={opt.badgeBg}
                              iconColor={opt.iconColor}
                              selected={form.interests.includes(opt.id)}
                              onClick={() => toggleMulti('interests', opt.id)}
                            />
                          ))}
                        </div>
                        <div className="flex gap-2 pt-2 border-t border-[#EFE8DC]">
                          <input
                            type="text"
                            value={customInterestInput}
                            onChange={(e) => setCustomInterestInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addCustomInterest();
                              }
                            }}
                            placeholder="Add another focus (e.g. surf lesson)..."
                            className="flex-1 bg-transparent border-b border-[#D5CEBF] focus:border-[#181816] focus:outline-none text-sm font-semibold py-1.5"
                          />
                          <button
                            type="button"
                            onClick={addCustomInterest}
                            className="text-xs font-bold text-[#181816] px-3"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    )}

                    {openDropdown === 'notes' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-base font-semibold text-[#181816]">
                            Any special notes?
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setNotesHandled(true);
                              setOpenDropdown(null);
                              revealStep(8);
                            }}
                            className="px-4 py-1.5 rounded-full bg-[#181816] text-white text-xs font-bold"
                          >
                            {form.notes.trim() ? 'Done →' : 'Skip →'}
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          autoFocus
                          value={form.notes}
                          onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              setNotesHandled(true);
                              setOpenDropdown(null);
                              revealStep(8);
                            }
                          }}
                          placeholder="Dietary needs, anniversary dinner, flight time, or must-see places..."
                          className="w-full bg-transparent border-b-2 border-[#D5CEBF] focus:border-[#181816] py-2 text-sm font-semibold text-[#181816] focus:outline-none resize-none"
                        />
                      </div>
                    )}

                    {openDropdown === 'delivery' && (
                      <div className="space-y-3">
                        <p className="text-base font-semibold text-[#181816]">
                          Where should we send your plan?
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          {DELIVERY_OPTIONS.map((opt) => (
                            <DropdownOptionRow
                              key={opt.id}
                              label={opt.label}
                              sub={opt.sub}
                              icon={opt.icon}
                              badgeBg={opt.badgeBg}
                              iconColor={opt.iconColor}
                              selected={form.preferredContact === opt.id}
                              onClick={() => {
                                setForm((prev) => ({
                                  ...prev,
                                  preferredContact: opt.id as DeliveryPreference,
                                }));
                                setStepError(null);
                                setOpenDropdown(null);
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Quiet inline helpers */}
              <div className="mt-6 flex flex-wrap items-center gap-5 text-xs sm:text-sm font-medium text-[#6C6860]">
                {revealedStep > 1 && (
                  <button
                    type="button"
                    onClick={handleStartOver}
                    className="inline-flex items-center gap-1.5 hover:text-[#181816] transition-colors"
                  >
                    <CornerUpLeft className="h-3.5 w-3.5" />
                    Start over
                  </button>
                )}
                {revealedStep < TOTAL_STEPS && (
                  <button
                    type="button"
                    onClick={() => {
                      setRevealedStep(TOTAL_STEPS);
                      setOpenDropdown(null);
                      setStepError(null);
                    }}
                    className="hover:text-[#181816] transition-colors"
                  >
                    Show all lines
                  </button>
                )}
              </div>

              {/* Warm Second-Person Reply from <SiteName> */}
              <p className="mt-7 pt-5 border-t border-dashed border-[#DFD7C8] text-base sm:text-lg font-medium text-[#5E5A52] leading-relaxed max-w-2xl">
                {narrativeSummary}
              </p>

              {(stepError || generationError) && (
                <p className="mt-4 text-sm font-bold text-[#A13D17]">
                  {stepError || generationError}
                </p>
              )}

              {/* Primary Action — appears automatically on the final step */}
              {revealedStep >= TOTAL_STEPS && (
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void handleGeneratePlan()}
                    style={{ borderRadius: '9999px' }}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#181816] text-white text-sm sm:text-base font-extrabold shadow-[0_14px_34px_rgba(24,24,22,0.18)] hover:bg-[#2B2B26] hover:-translate-y-0.5 transition-all cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4 text-[#FFD57A]" />
                    <span>Generate my Bali plan</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
