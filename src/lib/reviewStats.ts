import { useEffect, useState } from 'react';
import { collection, getDocs, onSnapshot } from './convexDb';
import { db } from './convexDb';

export interface TourReviewStat {
  count: number;
  rating: number;
}

export interface ReviewStatsMap {
  byId: Record<string, TourReviewStat>;
  byTitle: Record<string, TourReviewStat>;
  loaded: boolean;
}

const CACHE_KEY = 'balitrava_review_stats_cache_v2';

function normalizeKey(value?: string): string {
  return (value || '').trim().toLowerCase();
}

function loadCachedStats(): ReviewStatsMap {
  if (typeof window === 'undefined') {
    return { byId: {}, byTitle: {}, loaded: false };
  }
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return { byId: {}, byTitle: {}, loaded: false };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.byId && parsed.byTitle) {
      return {
        byId: parsed.byId,
        byTitle: parsed.byTitle,
        loaded: true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { byId: {}, byTitle: {}, loaded: false };
}

function saveCachedStats(stats: ReviewStatsMap) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        byId: stats.byId,
        byTitle: stats.byTitle,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // ignore storage errors
  }
}

let currentStats: ReviewStatsMap = loadCachedStats();
const listeners = new Set<(stats: ReviewStatsMap) => void>();
let unsubscribeSnapshot: (() => void) | null = null;
let initStarted = false;

function notifyListeners() {
  for (const listener of listeners) {
    listener(currentStats);
  }
}

function computeStatsFromDocs(docs: Array<{ id: string; data: () => any }>): ReviewStatsMap {
  const sumById: Record<string, { total: number; count: number }> = {};
  const sumByTitle: Record<string, { total: number; count: number }> = {};

  for (const docSnap of docs) {
    const data = docSnap.data();
    if (!data) continue;
    // Include all reviews written by admin or guest unless explicitly rejected
    if (data.status === 'rejected') continue;

    const numericRating = Number(data.rating);
    const rating = Number.isFinite(numericRating) && numericRating > 0 ? Math.min(5, Math.max(1, numericRating)) : 5;

    const tourId = typeof data.tourId === 'string' ? data.tourId.trim() : '';
    const tourTitle = normalizeKey(data.tourTitle);

    if (tourId) {
      if (!sumById[tourId]) sumById[tourId] = { total: 0, count: 0 };
      sumById[tourId].total += rating;
      sumById[tourId].count += 1;
    }

    if (tourTitle) {
      if (!sumByTitle[tourTitle]) sumByTitle[tourTitle] = { total: 0, count: 0 };
      sumByTitle[tourTitle].total += rating;
      sumByTitle[tourTitle].count += 1;
    }
  }

  const byId: Record<string, TourReviewStat> = {};
  for (const [id, agg] of Object.entries(sumById)) {
    byId[id] = {
      count: agg.count,
      rating: Number((agg.total / agg.count).toFixed(1)),
    };
  }

  const byTitle: Record<string, TourReviewStat> = {};
  for (const [title, agg] of Object.entries(sumByTitle)) {
    byTitle[title] = {
      count: agg.count,
      rating: Number((agg.total / agg.count).toFixed(1)),
    };
  }

  return { byId, byTitle, loaded: true };
}

function ensureReviewStatsSubscription() {
  if (initStarted) return;
  initStarted = true;

  try {
    unsubscribeSnapshot = onSnapshot(
      collection(db, 'reviews'),
      (snapshot) => {
        currentStats = computeStatsFromDocs(snapshot.docs);
        saveCachedStats(currentStats);
        notifyListeners();
      },
      async () => {
        // Fallback to single getDocs or cached stats if snapshot fails (e.g., quota/offline)
        try {
          const snap = await getDocs(collection(db, 'reviews'));
          currentStats = computeStatsFromDocs(snap.docs);
          saveCachedStats(currentStats);
          notifyListeners();
        } catch {
          currentStats = { ...currentStats, loaded: true };
          notifyListeners();
        }
      }
    );
  } catch {
    currentStats = { ...currentStats, loaded: true };
    notifyListeners();
  }
}

export async function refreshReviewStats(): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'reviews'));
    currentStats = computeStatsFromDocs(snap.docs);
    saveCachedStats(currentStats);
    notifyListeners();
  } catch {
    // keep cached stats
  }
}

export function resolveTourReviewStat(
  stats: ReviewStatsMap,
  tour?: {
    id?: string;
    slug?: string;
    title?: string;
    rating?: number;
    reviewsCount?: number;
  } | null
): { rating: number; count: number; hasReviews: boolean } {
  if (!tour) {
    return { rating: 0, count: 0, hasReviews: false };
  }

  const idMatch = tour.id ? stats.byId[tour.id] : undefined;
  const slugMatch = !idMatch && tour.slug ? stats.byId[tour.slug] : undefined;
  const titleMatch = !idMatch && !slugMatch && tour.title ? stats.byTitle[normalizeKey(tour.title)] : undefined;

  // If both ID and title have matches (e.g. legacy admin reviews linked by tourTitle), merge or pick the larger count
  const matchedById = idMatch || slugMatch;
  const matchedByTitle = tour.title ? stats.byTitle[normalizeKey(tour.title)] : undefined;

  let liveStat: TourReviewStat | undefined = matchedById || titleMatch;
  if (matchedById && matchedByTitle && matchedByTitle.count > matchedById.count) {
    liveStat = matchedByTitle;
  }

  if (liveStat && liveStat.count > 0) {
    return {
      rating: liveStat.rating,
      count: liveStat.count,
      hasReviews: true,
    };
  }

  // If the reviews collection has loaded and there are 0 matching documents in `reviews`,
  // check if the tour document itself has an explicit positive reviewsCount (only before live collection loads or if synced)
  if (!stats.loaded) {
    const docCount = Number(tour.reviewsCount);
    const docRating = Number(tour.rating);
    if (Number.isFinite(docCount) && docCount > 0) {
      return {
        rating: Number.isFinite(docRating) && docRating > 0 ? Number(docRating.toFixed(1)) : 5.0,
        count: docCount,
        hasReviews: true,
      };
    }
  }

  return {
    rating: 0,
    count: 0,
    hasReviews: false,
  };
}

export function useAllReviewStats(): ReviewStatsMap {
  const [stats, setStats] = useState<ReviewStatsMap>(currentStats);

  useEffect(() => {
    listeners.add(setStats);
    ensureReviewStatsSubscription();
    return () => {
      listeners.delete(setStats);
    };
  }, []);

  return stats;
}

export function useTourReviewStats(
  tour?: {
    id?: string;
    slug?: string;
    title?: string;
    rating?: number;
    reviewsCount?: number;
  } | null
): { rating: number; count: number; hasReviews: boolean } {
  const stats = useAllReviewStats();
  return resolveTourReviewStat(stats, tour);
}
