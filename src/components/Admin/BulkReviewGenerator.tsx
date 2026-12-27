import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Dice5,
  Globe,
  Loader2,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  User,
} from 'lucide-react';
import {
  addDoc,
  auth,
  collection,
  db,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from '../../lib/convexDb';
import {
  type AiProviderPreference,
  type AiProvidersStatusResponse,
} from '../../lib/aiProviders';
import {
  refreshReviewStats,
  resolveTourReviewStat,
  useAllReviewStats,
} from '../../lib/reviewStats';
import { cn } from '../../lib/utils';
import type { Review, Tour } from '../../types';

const COUNTRIES_LIST = [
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

const TONES_LIST = [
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

type RatingProfile = 'realistic_5_4' | 'five_star_only' | 'balanced_4_5' | 'varied_3_5';
type TourMapMode = 'single' | 'multiple';

interface DraftReview {
  draftId: string;
  selected: boolean;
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

interface GenerationMeta {
  providerName?: string;
  modelUsed?: string;
  fellBackFrom?: string;
}

interface BulkReviewGeneratorProps {
  tours: Tour[];
  onNavigateToReviews?: () => void;
}

function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLocalIsoDate(d);
}

function getDaysAgoIso(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return formatLocalIsoDate(d);
}

function randomPastDateBetween(startIso: string, endIso: string, maxIso: string): string {
  const safeEndIso = endIso && endIso <= maxIso ? endIso : maxIso;
  const endMs = new Date(`${safeEndIso}T00:00:00Z`).getTime();
  const rawStartMs = startIso ? new Date(`${startIso}T00:00:00Z`).getTime() : endMs - 180 * 86400000;
  const startMs = Number.isNaN(rawStartMs) || rawStartMs > endMs ? endMs - 30 * 86400000 : rawStartMs;
  const dayMs = 86400000;
  const spanDays = Math.max(0, Math.floor((endMs - startMs) / dayMs));
  const offset = spanDays > 0 ? Math.floor(Math.random() * (spanDays + 1)) : 0;
  return new Date(startMs + offset * dayMs).toISOString().slice(0, 10);
}

function computeRealisticCreatedAtIso(tourDateIso: string): string {
  const parsed = new Date(`${tourDateIso}T10:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(Date.now() - 3600 * 1000).toISOString();
  }
  // Reviews are typically posted 1–5 days after the tour date, never in the future
  const delayDays = 1 + Math.floor(Math.random() * 5);
  const randomMinutes = Math.floor(Math.random() * 14 * 60);
  const candidateMs = parsed.getTime() + delayDays * 86400000 + randomMinutes * 60000;
  const maxAllowedMs = Date.now() - 5 * 60 * 1000;
  return new Date(Math.min(candidateMs, maxAllowedMs)).toISOString();
}

export default function BulkReviewGenerator({
  tours,
  onNavigateToReviews,
}: BulkReviewGeneratorProps) {
  const reviewStats = useAllReviewStats();
  const yesterdayIso = useMemo(() => getYesterdayIso(), []);

  // Tour mapping state
  const [tourMapMode, setTourMapMode] = useState<TourMapMode>('single');
  const [selectedTourId, setSelectedTourId] = useState<string>('');
  const [selectedTourIds, setSelectedTourIds] = useState<string[]>([]);
  const [tourSearch, setTourSearch] = useState('');

  // Generation parameters
  const [reviewCount, setReviewCount] = useState<number>(5);
  const [dateStart, setDateStart] = useState<string>(() => getDaysAgoIso(180));
  const [dateEnd, setDateEnd] = useState<string>(() => getYesterdayIso());
  const [randomAllCountries, setRandomAllCountries] = useState(true);
  const [selectedCountries, setSelectedCountries] = useState<string[]>([
    'Australia',
    'United States',
    'United Kingdom',
    'Germany',
    'Singapore',
  ]);
  const [randomAllTones, setRandomAllTones] = useState(true);
  const [selectedTones, setSelectedTones] = useState<string[]>([
    'Enthusiastic & Warm',
    'Detailed & Informative',
    'Short & Casual',
  ]);
  const [ratingProfile, setRatingProfile] = useState<RatingProfile>('realistic_5_4');
  const [publishStatus, setPublishStatus] = useState<'approved' | 'pending'>('approved');
  const [customInstructions, setCustomInstructions] = useState('');

  // AI provider state
  const [providerStatus, setProviderStatus] = useState<AiProvidersStatusResponse | null>(null);
  const [providerPreference, setProviderPreference] = useState<AiProviderPreference>('auto');

  // Drafts & workflow state
  const [drafts, setDrafts] = useState<DraftReview[]>([]);
  const [lastMeta, setLastMeta] = useState<GenerationMeta | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [bulkRemapTourId, setBulkRemapTourId] = useState<string>('');

  // Default to first published tour once tours load
  useEffect(() => {
    if (!selectedTourId && tours.length > 0) {
      const firstPublished = tours.find((t) => t.status === 'published') || tours[0];
      if (firstPublished) {
        setSelectedTourId(firstPublished.id);
      }
    }
  }, [tours, selectedTourId]);

  // Load server-configured AI provider status
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken?.();
        const res = await fetch('/api/gemini/generate-tour-json', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return;
        const data = (await res.json()) as AiProvidersStatusResponse;
        if (active) setProviderStatus(data);
      } catch {
        // Ignore non-critical status load error
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filteredTours = useMemo(() => {
    const q = tourSearch.trim().toLowerCase();
    const sorted = [...tours].sort((a, b) => {
      if (a.status === 'published' && b.status !== 'published') return -1;
      if (a.status !== 'published' && b.status === 'published') return 1;
      return (a.title || '').localeCompare(b.title || '');
    });
    if (!q) return sorted;
    return sorted.filter(
      (t) =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.location || '').toLowerCase().includes(q)
    );
  }, [tours, tourSearch]);

  const targetTours = useMemo(() => {
    if (tourMapMode === 'single') {
      const found = tours.find((t) => t.id === selectedTourId);
      return found ? [found] : [];
    }
    return tours.filter((t) => selectedTourIds.includes(t.id));
  }, [tourMapMode, tours, selectedTourId, selectedTourIds]);

  const configuredProviders = useMemo(
    () => (providerStatus?.providers || []).filter((p) => p.configured),
    [providerStatus]
  );

  const selectedDraftsCount = useMemo(
    () => drafts.filter((d) => d.selected).length,
    [drafts]
  );

  const applyDatePreset = (daysBack: number) => {
    setDateStart(getDaysAgoIso(daysBack));
    setDateEnd(yesterdayIso);
  };

  const toggleCountry = (country: string) => {
    setSelectedCountries((prev) =>
      prev.includes(country) ? prev.filter((c) => c !== country) : [...prev, country]
    );
  };

  const toggleTone = (tone: string) => {
    setSelectedTones((prev) =>
      prev.includes(tone) ? prev.filter((t) => t !== tone) : [...prev, tone]
    );
  };

  const toggleMultiTour = (tourId: string) => {
    setSelectedTourIds((prev) =>
      prev.includes(tourId) ? prev.filter((id) => id !== tourId) : [...prev, tourId]
    );
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (targetTours.length === 0) {
      setErrorMsg('Please select at least one tour to map the generated reviews to.');
      return;
    }

    if (!randomAllCountries && selectedCountries.length === 0) {
      setErrorMsg('Please select at least one country, or switch to Randomize All Countries.');
      return;
    }

    if (!randomAllTones && selectedTones.length === 0) {
      setErrorMsg('Please select at least one tone, or switch to Randomize All Tones.');
      return;
    }

    const safeEnd = dateEnd && dateEnd <= yesterdayIso ? dateEnd : yesterdayIso;
    const safeStart = dateStart && dateStart <= safeEnd ? dateStart : getDaysAgoIso(180);

    setIsGenerating(true);
    try {
      const token = await auth.currentUser?.getIdToken?.();
      const response = await fetch('/api/gemini/generate-bulk-reviews', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          count: reviewCount,
          tours: targetTours.map((t) => ({
            id: t.id,
            title: t.title,
            location: t.location,
            duration: t.duration,
            highlights: Array.isArray(t.highlights) ? t.highlights.slice(0, 6) : [],
            packages: Array.isArray(t.packages)
              ? t.packages.map((p) => p.name).filter(Boolean).slice(0, 5)
              : [],
            description: t.description || '',
          })),
          dateStart: safeStart,
          dateEnd: safeEnd,
          countries: randomAllCountries ? undefined : selectedCountries,
          tones: randomAllTones ? undefined : selectedTones,
          ratingProfile,
          customInstructions: customInstructions.trim() || undefined,
          providerPreference,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || `Generation failed (HTTP ${response.status}).`);
      }

      const items: DraftReview[] = (Array.isArray(payload?.reviews) ? payload.reviews : []).map(
        (r: any, idx: number) => ({
          draftId: `draft_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          selected: true,
          tourId: String(r.tourId || targetTours[0].id),
          tourTitle: String(r.tourTitle || targetTours[0].title),
          userName: String(r.userName || '').trim(),
          nationality: String(r.nationality || 'Australia'),
          tourDate:
            r.tourDate && String(r.tourDate) <= yesterdayIso
              ? String(r.tourDate)
              : randomPastDateBetween(safeStart, safeEnd, yesterdayIso),
          rating: Math.min(5, Math.max(1, Number(r.rating) || 5)),
          title: String(r.title || '').trim(),
          comment: String(r.comment || '').trim(),
          tone: String(r.tone || 'Enthusiastic & Warm'),
        })
      );

      if (items.length === 0) {
        throw new Error('The AI did not return any usable reviews. Please try again.');
      }

      setDrafts(items);
      setLastMeta(payload?.meta || null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate reviews. Please check your AI provider settings.');
    } finally {
      setIsGenerating(false);
    }
  };

  const updateDraft = (draftId: string, patch: Partial<DraftReview>) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const updated = { ...d, ...patch };
        if (patch.tourId) {
          const matchedTour = tours.find((t) => t.id === patch.tourId);
          if (matchedTour) updated.tourTitle = matchedTour.title;
        }
        if (patch.tourDate && patch.tourDate > yesterdayIso) {
          updated.tourDate = yesterdayIso;
        }
        return updated;
      })
    );
  };

  const removeDraft = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
  };

  const rerollAllDates = () => {
    setDrafts((prev) =>
      prev
        .map((d) => ({
          ...d,
          tourDate: randomPastDateBetween(dateStart, dateEnd, yesterdayIso),
        }))
        .sort((a, b) => b.tourDate.localeCompare(a.tourDate))
    );
  };

  const rerollAllCountries = () => {
    const pool =
      !randomAllCountries && selectedCountries.length > 0 ? selectedCountries : [...COUNTRIES_LIST];
    setDrafts((prev) =>
      prev.map((d) => ({
        ...d,
        nationality: pool[Math.floor(Math.random() * pool.length)],
      }))
    );
  };

  const handleBulkRemapTour = (newTourId: string) => {
    setBulkRemapTourId(newTourId);
    if (!newTourId) return;
    const matched = tours.find((t) => t.id === newTourId);
    if (!matched) return;
    setDrafts((prev) =>
      prev.map((d) =>
        d.selected ? { ...d, tourId: matched.id, tourTitle: matched.title } : d
      )
    );
    setBulkRemapTourId('');
  };

  const syncTourReviewStats = async (tourId: string) => {
    if (!tourId) return;
    try {
      const reviewsSnap = await getDocs(
        query(collection(db, 'reviews'), where('tourId', '==', tourId))
      );
      const activeReviews = reviewsSnap.docs
        .map((d) => d.data() as Review)
        .filter((r: any) => r.status !== 'rejected');

      const count = activeReviews.length;
      const avg =
        count > 0
          ? parseFloat(
              (
                activeReviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / count
              ).toFixed(1)
            )
          : 0;

      await updateDoc(doc(db, 'tours', tourId), {
        rating: avg,
        reviewsCount: count,
        updatedAt: serverTimestamp(),
      });
    } catch (syncErr) {
      console.warn('Could not sync tour rating summary:', syncErr);
    }
  };

  const handlePublishSelected = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    const toPublish = drafts.filter(
      (d) => d.selected && d.tourId && d.userName.trim() && d.comment.trim()
    );

    if (toPublish.length === 0) {
      setErrorMsg('Please select at least one valid review draft with a mapped tour, reviewer name, and comment.');
      return;
    }

    setIsPublishing(true);
    setPublishProgress({ done: 0, total: toPublish.length });

    const publishedIds = new Set<string>();
    const affectedTourIds = new Set<string>();
    let failedCount = 0;

    try {
      for (let i = 0; i < toPublish.length; i++) {
        const draft = toPublish[i];
        try {
          const matchedTour = tours.find((t) => t.id === draft.tourId);
          const safeRating = Math.min(5, Math.max(1, Math.round(Number(draft.rating) || 5)));
          const safeDate =
            draft.tourDate && draft.tourDate <= yesterdayIso ? draft.tourDate : yesterdayIso;

          // Match exact ReviewManager & ReviewSection schema
          const reviewData = {
            rating: safeRating,
            userName: draft.userName.trim(),
            nationality: draft.nationality || 'Australia',
            title: draft.title.trim(),
            comment: draft.comment.trim(),
            userPhoto: '',
            images: [] as string[],
            image: '',
            tourDate: safeDate,
            tourId: draft.tourId,
            tourTitle: matchedTour?.title || draft.tourTitle || 'Tour',
            status: publishStatus,
            isVerified: true,
            label: 'Verified Guest',
            createdAt: computeRealisticCreatedAtIso(safeDate),
            userId: auth.currentUser?.uid || 'admin',
          };

          await addDoc(collection(db, 'reviews'), reviewData);
          publishedIds.add(draft.draftId);
          affectedTourIds.add(draft.tourId);
        } catch (itemErr) {
          console.error('Failed to publish generated review:', itemErr);
          failedCount += 1;
        }
        setPublishProgress({ done: i + 1, total: toPublish.length });
      }

      // Recalculate rating & reviewsCount for every affected tour
      for (const tId of affectedTourIds) {
        await syncTourReviewStats(tId);
      }
      await refreshReviewStats();

      // Remove published drafts from queue
      setDrafts((prev) => prev.filter((d) => !publishedIds.has(d.draftId)));

      if (publishedIds.size > 0) {
        setSuccessMsg(
          `Published ${publishedIds.size} ${publishedIds.size === 1 ? 'review' : 'reviews'} (${publishStatus}) across ${affectedTourIds.size} ${affectedTourIds.size === 1 ? 'tour' : 'tours'} and synced tour rating stats.${failedCount > 0 ? ` (${failedCount} failed)` : ''}`
        );
      } else {
        setErrorMsg('Failed to publish reviews. Please check your permissions and try again.');
      }
    } finally {
      setIsPublishing(false);
      setPublishProgress(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Unified Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">
            Bulk AI Review Generator
          </h1>
          <p className="text-sm text-[#5A6760] mt-1 max-w-2xl">
            Generate batches of realistic traveler reviews with randomized past dates, countries,
            authentic names, and varied tones—mapped directly to your tours.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {onNavigateToReviews && (
            <button
              type="button"
              onClick={onNavigateToReviews}
              className="px-4 py-2.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] hover:bg-[#F3EDE2] text-xs font-bold text-gray-800 transition-colors cursor-pointer"
            >
              View Reviews Manager
            </button>
          )}
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-[10px] flex items-start gap-3 text-sm font-medium">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3.5 rounded-[10px] flex flex-wrap items-center justify-between gap-3 text-sm font-semibold">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          {onNavigateToReviews && (
            <button
              type="button"
              onClick={onNavigateToReviews}
              className="px-3.5 py-1.5 rounded-[8px] bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Open Reviews
            </button>
          )}
        </div>
      )}

      {/* Configuration Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Column: Tour Mapping */}
        <div className="xl:col-span-5 bg-white p-6 rounded-[10px] border border-[#E6DDD0] shadow-sm space-y-5 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider flex items-center gap-2">
                <MapPin className="h-4 w-4 text-primary" />
                1. Map Reviews to Tour
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                AI reads the selected tour details so reviews mention real stops & highlights.
              </p>
            </div>
          </div>

          {/* Single vs Multi Tour Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#FAF7F2] rounded-[8px] border border-[#E6DDD0]">
            <button
              type="button"
              onClick={() => setTourMapMode('single')}
              className={cn(
                'py-2 px-3 rounded-[6px] text-xs font-bold transition-colors cursor-pointer',
                tourMapMode === 'single'
                  ? 'bg-[#163326] text-white shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              )}
            >
              Specific Tour
            </button>
            <button
              type="button"
              onClick={() => setTourMapMode('multiple')}
              className={cn(
                'py-2 px-3 rounded-[6px] text-xs font-bold transition-colors cursor-pointer',
                tourMapMode === 'multiple'
                  ? 'bg-[#163326] text-white shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              )}
            >
              Multiple Tours ({selectedTourIds.length})
            </button>
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={tourSearch}
              onChange={(e) => setTourSearch(e.target.value)}
              placeholder="Filter tours by title or location..."
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
            />
          </div>

          {tourMapMode === 'multiple' && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-500 font-medium">
                {selectedTourIds.length} selected (randomly distributed)
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedTourIds(
                      tours
                        .filter((t) => t.status === 'published')
                        .slice(0, 10)
                        .map((t) => t.id)
                    )
                  }
                  className="font-bold text-primary hover:underline cursor-pointer"
                >
                  Select Top 10 Published
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTourIds([])}
                  className="font-bold text-gray-400 hover:text-gray-700 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Tour Selection List */}
          <div className="flex-1 min-h-[260px] max-h-[380px] overflow-y-auto space-y-2 pr-1">
            {filteredTours.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-400 border border-dashed border-[#E6DDD0] rounded-[8px]">
                No tours found matching "{tourSearch}".
              </div>
            ) : (
              filteredTours.map((tour) => {
                const stat = resolveTourReviewStat(reviewStats, tour);
                const isSelected =
                  tourMapMode === 'single'
                    ? selectedTourId === tour.id
                    : selectedTourIds.includes(tour.id);

                return (
                  <button
                    key={tour.id}
                    type="button"
                    onClick={() =>
                      tourMapMode === 'single'
                        ? setSelectedTourId(tour.id)
                        : toggleMultiTour(tour.id)
                    }
                    className={cn(
                      'w-full text-left p-3 rounded-[8px] border transition-all flex items-start gap-3 cursor-pointer',
                      isSelected
                        ? 'border-primary bg-[#FDF6EF] ring-1 ring-primary/30'
                        : 'border-[#E6DDD0] bg-white hover:bg-[#FAF7F2]'
                    )}
                  >
                    <div
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0 flex items-center justify-center border transition-colors',
                        tourMapMode === 'single' ? 'rounded-full' : 'rounded-[4px]',
                        isSelected
                          ? 'bg-primary border-primary text-white'
                          : 'border-gray-300 bg-white'
                      )}
                    >
                      {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-gray-900 line-clamp-1">{tour.title}</p>
                        {tour.status !== 'published' && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 shrink-0">
                            {tour.status}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-500">
                        <span className="truncate">{tour.location || 'Bali'}</span>
                        <span className="flex items-center gap-1 shrink-0 font-semibold text-gray-700">
                          <Star className="h-3 w-3 fill-[var(--theme-primary,#B86B1E)] text-[var(--theme-primary,#B86B1E)]" />
                          {stat.hasReviews ? `${stat.rating} (${stat.count})` : '0 reviews'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Randomization & AI Settings */}
        <div className="xl:col-span-7 bg-white p-6 rounded-[10px] border border-[#E6DDD0] shadow-sm space-y-6">
          <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider flex items-center gap-2">
            <Dice5 className="h-4 w-4 text-primary" />
            2. Randomization &amp; Review Settings
          </h3>

          {/* Count & Rating Profile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  Number of Reviews
                </label>
                <span className="text-xs font-black text-primary tabular-nums">
                  {reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {[3, 5, 10, 15, 20].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setReviewCount(n)}
                    className={cn(
                      'flex-1 py-2 rounded-[8px] text-xs font-bold border transition-colors cursor-pointer',
                      reviewCount === n
                        ? 'bg-[#163326] text-white border-[#163326]'
                        : 'bg-[#FAF7F2] text-gray-700 border-[#E6DDD0] hover:bg-[#F3EDE2]'
                    )}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={reviewCount}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val)) setReviewCount(Math.min(25, Math.max(1, val)));
                  }}
                  aria-label="Custom review count"
                  className="w-16 py-2 px-2 text-center text-xs font-bold bg-white border border-[#E6DDD0] rounded-[8px] focus:border-primary focus:outline-none tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block">
                Star Rating Mix
              </label>
              <select
                value={ratingProfile}
                onChange={(e) => setRatingProfile(e.target.value as RatingProfile)}
                className="w-full py-2.5 px-3 text-xs font-bold bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
              >
                <option value="realistic_5_4">Realistic Mix (~80% 5★, ~20% 4★)</option>
                <option value="five_star_only">5★ Only</option>
                <option value="balanced_4_5">Balanced 4★ &amp; 5★ (~55% 5★, ~45% 4★)</option>
                <option value="varied_3_5">Varied (3★ – 5★)</option>
              </select>
            </div>
          </div>

          {/* Random Past Date Range */}
          <div className="space-y-2.5 p-4 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                Random Tour Date Range (Before Today)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: '30d', days: 30 },
                  { label: '90d', days: 90 },
                  { label: '6m', days: 180 },
                  { label: '1y', days: 365 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyDatePreset(preset.days)}
                    className="px-2 py-1 rounded-[6px] bg-white border border-[#E6DDD0] hover:border-primary text-[11px] font-bold text-gray-700 cursor-pointer"
                  >
                    Last {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="text-[11px] font-semibold text-gray-500 block mb-1">
                  Earliest Date
                </span>
                <input
                  type="date"
                  value={dateStart}
                  max={dateEnd || yesterdayIso}
                  onChange={(e) => setDateStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-white border border-[#E6DDD0] rounded-[8px] focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <span className="text-[11px] font-semibold text-gray-500 block mb-1">
                  Latest Date (Max: Yesterday, {yesterdayIso})
                </span>
                <input
                  type="date"
                  value={dateEnd}
                  max={yesterdayIso}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDateEnd(next > yesterdayIso ? yesterdayIso : next);
                  }}
                  className="w-full px-3 py-2 text-xs font-bold bg-white border border-[#E6DDD0] rounded-[8px] focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Random Countries Pool */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-primary" />
                Reviewer Countries
              </label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setRandomAllCountries(true)}
                  className={cn(
                    'px-2.5 py-1 rounded-[6px] font-bold transition-colors cursor-pointer',
                    randomAllCountries
                      ? 'bg-[#163326] text-white'
                      : 'bg-[#FAF7F2] text-gray-600 hover:text-gray-900'
                  )}
                >
                  Random Mix (All {COUNTRIES_LIST.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRandomAllCountries(false)}
                  className={cn(
                    'px-2.5 py-1 rounded-[6px] font-bold transition-colors cursor-pointer',
                    !randomAllCountries
                      ? 'bg-[#163326] text-white'
                      : 'bg-[#FAF7F2] text-gray-600 hover:text-gray-900'
                  )}
                >
                  Pick Countries ({selectedCountries.length})
                </button>
              </div>
            </div>

            {!randomAllCountries && (
              <div className="flex flex-wrap gap-1.5 p-3 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] max-h-36 overflow-y-auto">
                {COUNTRIES_LIST.map((country) => {
                  const active = selectedCountries.includes(country);
                  return (
                    <button
                      key={country}
                      type="button"
                      onClick={() => toggleCountry(country)}
                      className={cn(
                        'px-2.5 py-1 rounded-[6px] text-[11px] font-bold border transition-colors cursor-pointer',
                        active
                          ? 'bg-primary text-white border-primary'
                          : 'bg-white text-gray-600 border-[#E6DDD0] hover:border-gray-400'
                      )}
                    >
                      {country}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Random Review Tones Pool */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                <MessageSquarePlus className="h-3.5 w-3.5 text-primary" />
                Review Tones
              </label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setRandomAllTones(true)}
                  className={cn(
                    'px-2.5 py-1 rounded-[6px] font-bold transition-colors cursor-pointer',
                    randomAllTones
                      ? 'bg-[#163326] text-white'
                      : 'bg-[#FAF7F2] text-gray-600 hover:text-gray-900'
                  )}
                >
                  Random Mix (All {TONES_LIST.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRandomAllTones(false)}
                  className={cn(
                    'px-2.5 py-1 rounded-[6px] font-bold transition-colors cursor-pointer',
                    !randomAllTones
                      ? 'bg-[#163326] text-white'
                      : 'bg-[#FAF7F2] text-gray-600 hover:text-gray-900'
                  )}
                >
                  Pick Tones ({selectedTones.length})
                </button>
              </div>
            </div>

            {!randomAllTones && (
              <div className="flex flex-wrap gap-1.5 p-3 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0]">
                {TONES_LIST.map((tone) => {
                  const active = selectedTones.includes(tone);
                  return (
                    <button
                      key={tone}
                      type="button"
                      onClick={() => toggleTone(tone)}
                      className={cn(
                        'px-2.5 py-1 rounded-[6px] text-[11px] font-bold border transition-colors cursor-pointer',
                        active
                          ? 'bg-primary text-white border-primary'
                          : 'bg-white text-gray-600 border-[#E6DDD0] hover:border-gray-400'
                      )}
                    >
                      {tone}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional Custom Guidance & AI Provider */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-7 space-y-1.5">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block">
                Optional Context / Notes
              </label>
              <input
                type="text"
                maxLength={400}
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="e.g. Occasionally mention local guides Made or Wayan, hotel pickup..."
                className="w-full px-3 py-2.5 text-xs font-medium bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
              />
            </div>

            <div className="sm:col-span-5 space-y-1.5">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block">
                AI Provider
              </label>
              <select
                value={providerPreference}
                onChange={(e) => setProviderPreference(e.target.value as AiProviderPreference)}
                className="w-full px-3 py-2.5 text-xs font-bold bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
              >
                <option value="auto">
                  Auto ({configuredProviders.length > 0 ? configuredProviders[0].shortName : 'Server Default'})
                </option>
                {configuredProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.model})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Generate Button */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#F3EDE2]">
            <div className="text-xs text-gray-500">
              {targetTours.length === 1 ? (
                <span>
                  Target: <strong className="text-gray-800">{targetTours[0].title}</strong>
                </span>
              ) : targetTours.length > 1 ? (
                <span>
                  Distributing across{' '}
                  <strong className="text-gray-800">{targetTours.length} selected tours</strong>
                </span>
              ) : (
                <span className="text-amber-600 font-semibold">Select a tour on the left first</span>
              )}
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating || targetTours.length === 0}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-[8px] bg-[#B86B1E] hover:bg-[#9E5A17] text-white text-xs font-black uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating {reviewCount} Reviews...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate {reviewCount} AI Reviews
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Generated Drafts Preview & Bulk Publish Queue */}
      {drafts.length > 0 && (
        <div className="bg-white rounded-[10px] border border-[#E6DDD0] shadow-sm overflow-hidden">
          {/* Preview Toolbar */}
          <div className="p-5 sm:p-6 border-b border-[#E6DDD0] bg-[#FAF7F2] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black text-gray-900">
                  Generated Review Drafts ({drafts.length})
                </h3>
                {lastMeta?.providerName && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-[6px] bg-white border border-[#E6DDD0] text-gray-600">
                    {lastMeta.providerName} · {lastMeta.modelUsed}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500">
                Inspect, edit, re-roll dates/countries, or remap individual reviews to any tour before publishing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const allSelected = selectedDraftsCount === drafts.length;
                  setDrafts((prev) => prev.map((d) => ({ ...d, selected: !allSelected })));
                }}
                className="px-3 py-2 rounded-[8px] bg-white border border-[#E6DDD0] hover:border-gray-400 text-xs font-bold text-gray-700 cursor-pointer"
              >
                {selectedDraftsCount === drafts.length ? 'Deselect All' : 'Select All'}
              </button>

              <button
                type="button"
                onClick={rerollAllDates}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white border border-[#E6DDD0] hover:border-gray-400 text-xs font-bold text-gray-700 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Re-roll Dates
              </button>

              <button
                type="button"
                onClick={rerollAllCountries}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white border border-[#E6DDD0] hover:border-gray-400 text-xs font-bold text-gray-700 cursor-pointer"
              >
                <Globe className="h-3.5 w-3.5" />
                Re-roll Countries
              </button>

              <select
                value={bulkRemapTourId}
                onChange={(e) => handleBulkRemapTour(e.target.value)}
                aria-label="Remap all selected drafts to a tour"
                className="px-3 py-2 rounded-[8px] bg-white border border-[#E6DDD0] text-xs font-bold text-gray-700 max-w-[200px] focus:border-primary focus:outline-none"
              >
                <option value="">Remap Selected to Tour...</option>
                {tours.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>

              <select
                value={publishStatus}
                onChange={(e) => setPublishStatus(e.target.value as 'approved' | 'pending')}
                aria-label="Publish status"
                className="px-3 py-2 rounded-[8px] bg-white border border-[#E6DDD0] text-xs font-bold text-gray-700 focus:border-primary focus:outline-none"
              >
                <option value="approved">Publish as Approved</option>
                <option value="pending">Save as Pending</option>
              </select>

              <button
                type="button"
                onClick={handlePublishSelected}
                disabled={isPublishing || selectedDraftsCount === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-[8px] bg-[#163326] hover:bg-[#1E4433] text-white text-xs font-black uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isPublishing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {publishProgress
                      ? `Saving ${publishProgress.done}/${publishProgress.total}...`
                      : 'Publishing...'}
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Publish Selected ({selectedDraftsCount})
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Draft Cards */}
          <div className="divide-y divide-[#EFE8DC]">
            {drafts.map((draft) => (
              <div
                key={draft.draftId}
                className={cn(
                  'p-5 sm:p-6 transition-colors space-y-4',
                  draft.selected ? 'bg-white' : 'bg-gray-50/70 opacity-70'
                )}
              >
                {/* Top row: checkbox, reviewer avatar, metadata controls, rating, delete */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={draft.selected}
                      onChange={(e) => updateDraft(draft.draftId, { selected: e.target.checked })}
                      aria-label={`Select review by ${draft.userName}`}
                      className="h-4 w-4 rounded accent-[#163326] cursor-pointer"
                    />
                    <div className="h-9 w-9 rounded-full bg-[#FDF6EF] border border-[#F2E5D8] flex items-center justify-center text-primary font-black text-xs shrink-0">
                      {draft.userName ? draft.userName.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-[6px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326]">
                        Tone: {draft.tone}
                      </span>
                      <span className="text-[11px] text-gray-400 font-medium tabular-nums">
                        {draft.comment.length} chars
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {/* Star Rating Editor */}
                    <div className="flex items-center gap-0.5" role="group" aria-label="Star rating">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => updateDraft(draft.draftId, { rating: star })}
                          className="p-0.5 cursor-pointer"
                          title={`Set ${star} stars`}
                        >
                          <Star
                            className={cn(
                              'h-4 w-4 transition-colors',
                              star <= draft.rating
                                ? 'fill-[var(--theme-primary,#B86B1E)] text-[var(--theme-primary,#B86B1E)]'
                                : 'text-[#E6DDD0] fill-[#F3EDE2]'
                            )}
                          />
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeDraft(draft.draftId)}
                      title="Remove draft"
                      className="p-1.5 rounded-[6px] text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Editable Fields Grid matching Review schema */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                      Mapped Tour
                    </label>
                    <select
                      value={draft.tourId}
                      onChange={(e) => updateDraft(draft.draftId, { tourId: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-bold bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
                    >
                      {tours.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                      Reviewer Name
                    </label>
                    <input
                      type="text"
                      value={draft.userName}
                      onChange={(e) => updateDraft(draft.draftId, { userName: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-bold bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                      Country / Nationality
                    </label>
                    <select
                      value={draft.nationality}
                      onChange={(e) => updateDraft(draft.draftId, { nationality: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-bold bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
                    >
                      {!COUNTRIES_LIST.includes(draft.nationality as any) && draft.nationality && (
                        <option value={draft.nationality}>{draft.nationality}</option>
                      )}
                      {COUNTRIES_LIST.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                      Tour Date (&lt; Today)
                    </label>
                    <input
                      type="date"
                      max={yesterdayIso}
                      value={draft.tourDate}
                      onChange={(e) => updateDraft(draft.draftId, { tourDate: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-bold bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none tabular-nums"
                    />
                  </div>
                </div>

                {/* Headline & Comment */}
                <div className="space-y-2.5">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                      Review Headline
                    </label>
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(e) => updateDraft(draft.draftId, { title: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-bold text-gray-900 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                      Review Comment
                    </label>
                    <textarea
                      rows={3}
                      value={draft.comment}
                      onChange={(e) => updateDraft(draft.draftId, { comment: e.target.value })}
                      className="w-full px-3 py-2 text-xs leading-relaxed text-gray-700 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] focus:bg-white focus:border-primary focus:outline-none resize-y"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
