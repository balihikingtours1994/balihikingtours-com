import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocsFromServer,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from '../../lib/convexDb';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { db, isQuotaExceededError } from '../../lib/convexDb';
import {
  countTourInlineImages,
  offloadTourPayloadInlineMedia,
} from '../../lib/r2Media';
import { convexUrl, isConvexConfigured } from '../../lib/convex';
import { Tour } from '../../types';
import { cn } from '../../lib/utils';

export interface SyncDiagnosticPanelProps {
  tours: Tour[];
  onToursRefreshed?: (freshTours: Tour[]) => void;
  onOpenFullDiagnostics?: () => void;
  compact?: boolean;
}

interface StorageAudit {
  localKeys: string[];
  sessionKeys: string[];
  cacheStorageNames: string[];
  serviceWorkersCount: number;
  indexedDbNames: string[];
}

export function extractTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function formatDiagnosticTimestamp(ms: number | null): string {
  if (!ms || ms <= 0) return 'Never recorded';
  try {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function formatRelativeAge(ms: number | null, nowMs: number): string {
  if (!ms || ms <= 0) return 'No timestamp';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

const KNOWN_CACHE_PREFIXES = [
  'balitrava_home_',
  'balitrava_tour_',
  'balitrava_review_',
  'balitrava_settings',
  'balitrava_labels',
  'balitrava_posts',
  'bali_cached_',
  'currency_rates_cache',
];

async function inspectBrowserCaches(): Promise<StorageAudit> {
  const localKeys: string[] = [];
  const sessionKeys: string[] = [];
  let cacheStorageNames: string[] = [];
  let serviceWorkersCount = 0;
  let indexedDbNames: string[] = [];

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && KNOWN_CACHE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        localKeys.push(k);
      }
    }
  } catch {
    // Ignore storage access errors
  }

  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (
        k &&
        (k.startsWith('balitrava_') || k.startsWith('bali_'))
      ) {
        sessionKeys.push(k);
      }
    }
  } catch {
    // Ignore storage access errors
  }

  try {
    if ('caches' in window) {
      cacheStorageNames = await caches.keys();
    }
  } catch {
    // Ignore cache storage errors
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      serviceWorkersCount = regs.length;
    }
  } catch {
    // Ignore SW errors
  }

  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      indexedDbNames = dbs
        .map((d) => d.name || '')
        .filter((name) => name.toLowerCase().includes('firestore'));
    }
  } catch {
    // Ignore indexedDB enumeration errors
  }

  return {
    localKeys,
    sessionKeys,
    cacheStorageNames,
    serviceWorkersCount,
    indexedDbNames,
  };
}

export async function clearAllAppCaches(): Promise<{
  removedLocal: number;
  removedSession: number;
  removedCacheBuckets: number;
  removedIndexedDb: number;
  updatedWorkers: number;
}> {
  let removedLocal = 0;
  let removedSession = 0;
  let removedCacheBuckets = 0;
  let removedIndexedDb = 0;
  let updatedWorkers = 0;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && KNOWN_CACHE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => {
      localStorage.removeItem(k);
      removedLocal += 1;
    });
  } catch {
    // Ignore localStorage errors
  }

  try {
    const sKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && (k.startsWith('balitrava_') || k.startsWith('bali_'))) {
        sKeys.push(k);
      }
    }
    sKeys.forEach((k) => {
      sessionStorage.removeItem(k);
      removedSession += 1;
    });
  } catch {
    // Ignore sessionStorage errors
  }

  try {
    if ('caches' in window) {
      const names = await caches.keys();
      for (const name of names) {
        const deleted = await caches.delete(name);
        if (deleted) removedCacheBuckets += 1;
      }
    }
  } catch {
    // Ignore Cache API errors
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        try {
          await reg.update();
          updatedWorkers += 1;
        } catch {
          // Ignore single SW update failure
        }
      }
    }
  } catch {
    // Ignore SW errors
  }

  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      const fsDbs = dbs
        .map((d) => d.name || '')
        .filter((name) => name.toLowerCase().includes('firestore'));
      for (const dbName of fsDbs) {
        await new Promise<void>((resolve) => {
          try {
            const req = indexedDB.deleteDatabase(dbName);
            req.onsuccess = () => {
              removedIndexedDb += 1;
              resolve();
            };
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
            setTimeout(() => resolve(), 1200);
          } catch {
            resolve();
          }
        });
      }
    }
  } catch {
    // Ignore IndexedDB cleanup errors
  }

  return {
    removedLocal,
    removedSession,
    removedCacheBuckets,
    removedIndexedDb,
    updatedWorkers,
  };
}

export default function SyncDiagnosticPanel({
  tours,
  onToursRefreshed,
  onOpenFullDiagnostics,
  compact = false,
}: SyncDiagnosticPanelProps) {
  const [serverTours, setServerTours] = useState<Tour[] | null>(null);
  const [lastServerCheckMs, setLastServerCheckMs] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [isOffloadingMedia, setIsOffloadingMedia] = useState(false);
  const [audit, setAudit] = useState<StorageAudit | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const refreshAudit = useCallback(async () => {
    const result = await inspectBrowserCaches();
    setAudit(result);
  }, []);

  const fetchLatestFromServer = useCallback(
    async (silent = false) => {
      setIsRefreshing(true);
      if (!silent) setNotice(null);
      const started = performance.now();
      try {
        let snap;
        try {
          snap = await getDocsFromServer(
            query(collection(db, 'tours'), orderBy('createdAt', 'desc'))
          );
        } catch {
          snap = await getDocsFromServer(collection(db, 'tours'));
        }
        const elapsed = Math.round(performance.now() - started);
        const fresh = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Tour));
        fresh.sort(
          (a, b) =>
            Math.max(extractTimestampMs(b.updatedAt), extractTimestampMs(b.createdAt)) -
            Math.max(extractTimestampMs(a.updatedAt), extractTimestampMs(a.createdAt))
        );
        setServerTours(fresh);
        setLastServerCheckMs(Date.now());
        setLatencyMs(elapsed);
        if (onToursRefreshed) {
          onToursRefreshed(fresh);
        }
        if (!silent) {
          setNotice({
            type: 'success',
            message: `Fetched ${fresh.length} live tours directly from Convex in ${elapsed} ms.`,
          });
        }
      } catch (err: any) {
        console.error('[SyncDiagnostic] Server fetch failed:', err);
        const msg = isQuotaExceededError(err)
          ? 'Database rate limit reached. Please wait a moment and try again.'
          : err?.message || 'Unable to reach Convex deployment.';
        setNotice({ type: 'error', message: msg });
      } finally {
        setIsRefreshing(false);
        void refreshAudit();
      }
    },
    [onToursRefreshed, refreshAudit]
  );

  useEffect(() => {
    void refreshAudit();
    if (!compact) {
      void fetchLatestFromServer(true);
    }
  }, [compact, fetchLatestFromServer, refreshAudit]);

  const handleClearCacheAndRefresh = async () => {
    setIsClearingCache(true);
    setNotice(null);
    try {
      const cleared = await clearAllAppCaches();
      await fetchLatestFromServer(true);
      const totalCleared =
        cleared.removedLocal +
        cleared.removedSession +
        cleared.removedCacheBuckets +
        cleared.removedIndexedDb;
      setNotice({
        type: 'success',
        message:
          totalCleared > 0
            ? `Cleared ${totalCleared} cached storage ${totalCleared === 1 ? 'entry' : 'entries'} (${cleared.removedLocal} local, ${cleared.removedSession} session, ${cleared.removedCacheBuckets} cache buckets, ${cleared.removedIndexedDb} legacy IndexedDB) and synced live data from Convex.`
            : 'Browser cache is clean and live tour data has been refreshed directly from Convex.',
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        message: err?.message || 'Failed to clear browser cache.',
      });
    } finally {
      setIsClearingCache(false);
      void refreshAudit();
    }
  };

  // Compute the most recent Firestore document timestamp across serverTours (preferred) or live snapshot tours
  const activeDataset = serverTours ?? tours;

  // Detect tours with heavy inline data:image/... strings embedded inside the tour document
  const inlineMediaAudit = useMemo(() => {
    let affectedTours = 0;
    let totalInlineImages = 0;
    let totalInlineBytes = 0;
    const affectedTitles: string[] = [];

    activeDataset.forEach((t) => {
      const info = countTourInlineImages(t);
      if (info.inlineCount > 0) {
        affectedTours += 1;
        totalInlineImages += info.inlineCount;
        totalInlineBytes += info.inlineBytes;
        affectedTitles.push(t.title || t.id);
      }
    });

    return {
      affectedTours,
      totalInlineImages,
      totalInlineKb: Math.round(totalInlineBytes / 1024),
      affectedTitles,
    };
  }, [activeDataset]);

  const handleOffloadInlineTourMedia = async () => {
    if (inlineMediaAudit.affectedTours === 0) return;
    setIsOffloadingMedia(true);
    setNotice(null);
    try {
      let migratedTours = 0;
      let migratedImages = 0;

      for (const tour of activeDataset) {
        const check = countTourInlineImages(tour);
        if (check.inlineCount === 0) continue;

        const { id, ...rest } = tour as any;
        const { cleanedPayload, offloadedCount } = await offloadTourPayloadInlineMedia(rest);
        if (offloadedCount > 0) {
          await updateDoc(doc(db, 'tours', tour.id), {
            featuredImage: cleanedPayload.featuredImage ?? '',
            gallery: cleanedPayload.gallery ?? [],
            whatToExpect: cleanedPayload.whatToExpect ?? [],
            itinerary: cleanedPayload.itinerary ?? [],
            packages: cleanedPayload.packages ?? [],
            seo: cleanedPayload.seo ?? {},
            updatedAt: serverTimestamp(),
          });
          migratedTours += 1;
          migratedImages += offloadedCount;
        }
      }

      await fetchLatestFromServer(true);
      setNotice({
        type: 'success',
        message:
          migratedImages > 0
            ? `Offloaded ${migratedImages} embedded base64 ${migratedImages === 1 ? 'image' : 'images'} across ${migratedTours} ${migratedTours === 1 ? 'tour' : 'tours'} into Cloudflare R2 storage. Tour payloads are now fast and lightweight.`
            : 'No inline base64 images remained to offload.',
      });
    } catch (err: any) {
      console.error('[SyncDiagnostic] Offload inline media failed:', err);
      setNotice({
        type: 'error',
        message: err?.message || 'Failed to offload inline images.',
      });
    } finally {
      setIsOffloadingMedia(false);
    }
  };

  const latestFirestoreInfo = useMemo(() => {
    let latestMs = 0;
    let latestTourTitle = '';
    activeDataset.forEach((t) => {
      const ts = Math.max(
        extractTimestampMs(t.updatedAt),
        extractTimestampMs(t.createdAt)
      );
      if (ts > latestMs) {
        latestMs = ts;
        latestTourTitle = t.title || t.id;
      }
    });
    return { latestMs, latestTourTitle };
  }, [activeDataset]);

  const recentUpdates = useMemo(() => {
    return [...activeDataset]
      .sort(
        (a, b) =>
          Math.max(extractTimestampMs(b.updatedAt), extractTimestampMs(b.createdAt)) -
          Math.max(extractTimestampMs(a.updatedAt), extractTimestampMs(a.createdAt))
      )
      .slice(0, 10);
  }, [activeDataset]);

  const publishedCount = useMemo(
    () =>
      activeDataset.filter(
        (t) => t.status === 'published' || String(t.status) === 'active'
      ).length,
    [activeDataset]
  );

  const countMismatch =
    serverTours !== null && serverTours.length !== tours.length;

  const convexHost = convexUrl
    ? convexUrl.replace(/^https?:\/\//, '')
    : 'Not configured';
  const dbEngine = isConvexConfigured ? 'Convex Reactive Cloud DB' : 'Unconfigured';

  // Compact strip embedded inside Tour Catalog
  if (compact) {
    return (
      <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-3.5 sm:px-4 sm:py-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#64756B]">
            <div className="flex items-center gap-1.5 text-[#15231C] font-semibold">
              <Clock className="h-3.5 w-3.5 text-[#163326]" />
              <span>Last Convex Update:</span>
              <span className="font-mono tabular-nums text-[#163326]">
                {formatDiagnosticTimestamp(latestFirestoreInfo.latestMs)}
              </span>
              {latestFirestoreInfo.latestMs > 0 && (
                <span className="text-[#64756B] font-normal">
                  ({formatRelativeAge(latestFirestoreInfo.latestMs, nowMs)})
                </span>
              )}
            </div>
            <span className="hidden md:inline text-[#E6DDD0]" aria-hidden="true">
              |
            </span>
            <span className="tabular-nums">
              {activeDataset.length} tours total · {publishedCount} published
            </span>
            {inlineMediaAudit.affectedTours > 0 && (
              <>
                <span className="hidden md:inline text-[#E6DDD0]" aria-hidden="true">
                  |
                </span>
                <span className="text-[#B86B1E] font-semibold tabular-nums">
                  {inlineMediaAudit.affectedTours} tour ({inlineMediaAudit.totalInlineKb.toLocaleString()} KB inline media)
                </span>
              </>
            )}
            {lastServerCheckMs && (
              <>
                <span className="hidden lg:inline text-[#E6DDD0]" aria-hidden="true">
                  |
                </span>
                <span className="tabular-nums">
                  Verified {formatRelativeAge(lastServerCheckMs, nowMs)}
                  {latencyMs !== null ? ` (${latencyMs} ms)` : ''}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {inlineMediaAudit.affectedTours > 0 && (
              <button
                type="button"
                disabled={isOffloadingMedia || isRefreshing || isClearingCache}
                onClick={() => void handleOffloadInlineTourMedia()}
                className="px-3 py-1.5 bg-[#FFF6EB] hover:bg-[#FCEAD3] text-[#8E4F10] border border-[#F3D7B3] rounded-[8px] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                title={`Offload ${inlineMediaAudit.totalInlineImages} embedded base64 images on ${inlineMediaAudit.affectedTitles.join(', ')}`}
              >
                <ImageIcon className={cn('h-3.5 w-3.5', isOffloadingMedia && 'animate-pulse')} />
                {isOffloadingMedia
                  ? 'Offloading...'
                  : `Optimize Inline Media (${inlineMediaAudit.totalInlineImages})`}
              </button>
            )}
            <button
              type="button"
              disabled={isRefreshing || isClearingCache}
              onClick={() => void fetchLatestFromServer(false)}
              className="px-3 py-1.5 bg-[#FAF7F2] hover:bg-[#EEF4F0] text-[#15231C] border border-[#E6DDD0] rounded-[8px] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5 text-[#163326]', isRefreshing && 'animate-spin')} />
              Sync Server
            </button>
            <button
              type="button"
              disabled={isClearingCache || isRefreshing}
              onClick={() => void handleClearCacheAndRefresh()}
              className="px-3 py-1.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isClearingCache ? 'Clearing...' : 'Clear Cache'}
            </button>
            {onOpenFullDiagnostics && (
              <button
                type="button"
                onClick={onOpenFullDiagnostics}
                className="px-2.5 py-1.5 text-[#163326] hover:underline text-xs font-semibold"
              >
                Full Diagnostics
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div
            className={cn(
              'flex items-center justify-between gap-3 px-3.5 py-2 rounded-[8px] border text-xs font-medium',
              notice.type === 'success'
                ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]'
                : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'
            )}
          >
            <div className="flex items-center gap-2">
              {notice.type === 'success' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-0.5 rounded-[6px] hover:bg-black/5"
              aria-label="Dismiss message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  // Full Diagnostic Console View (Settings -> Sync & Diagnostics)
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#15231C] tracking-tight">
            Convex &amp; Cloudflare R2 Diagnostics
          </h1>
          <p className="text-sm text-[#64756B]">
            Verify live server timestamps, inspect browser caches, and force-sync tours across devices.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {inlineMediaAudit.affectedTours > 0 && (
            <button
              type="button"
              disabled={isOffloadingMedia || isRefreshing || isClearingCache}
              onClick={() => void handleOffloadInlineTourMedia()}
              className="bg-[#FFF6EB] hover:bg-[#FCEAD3] text-[#8E4F10] border border-[#F3D7B3] px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              <ImageIcon className={cn('h-4 w-4', isOffloadingMedia && 'animate-pulse')} />
              {isOffloadingMedia
                ? 'Offloading Inline Media...'
                : `Offload Inline Media (${inlineMediaAudit.totalInlineImages} images · ${inlineMediaAudit.totalInlineKb.toLocaleString()} KB)`}
            </button>
          )}
          <button
            type="button"
            disabled={isRefreshing || isClearingCache}
            onClick={() => void fetchLatestFromServer(false)}
            className="bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={cn('h-4 w-4 text-[#163326]', isRefreshing && 'animate-spin')} />
            Force Server Fetch
          </button>
          <button
            type="button"
            disabled={isClearingCache || isRefreshing}
            onClick={() => void handleClearCacheAndRefresh()}
            className="bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            {isClearingCache ? 'Clearing Cache...' : 'Clear Cache & Refresh'}
          </button>
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={cn(
            'flex items-center justify-between gap-3 px-4 py-3 rounded-[8px] border text-xs font-medium',
            notice.type === 'success'
              ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]'
              : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'
          )}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded-[6px] hover:bg-black/5"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64756B]">
            <span>Last Convex Update</span>
            <Clock className="h-4 w-4 text-[#163326]" />
          </div>
          <div className="text-base font-bold text-[#15231C] font-mono tabular-nums">
            {formatDiagnosticTimestamp(latestFirestoreInfo.latestMs)}
          </div>
          <p className="text-xs text-[#64756B] truncate">
            {latestFirestoreInfo.latestTourTitle
              ? `${formatRelativeAge(latestFirestoreInfo.latestMs, nowMs)} · ${latestFirestoreInfo.latestTourTitle}`
              : 'No tour timestamps found'}
          </p>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64756B]">
            <span>Server Sync Check</span>
            <Server className="h-4 w-4 text-[#163326]" />
          </div>
          <div className="text-base font-bold text-[#15231C] font-mono tabular-nums">
            {lastServerCheckMs ? formatDiagnosticTimestamp(lastServerCheckMs) : 'Checking...'}
          </div>
          <p className="text-xs text-[#64756B] tabular-nums">
            {latencyMs !== null
              ? `Direct server round-trip: ${latencyMs} ms`
              : 'Waiting for server response'}
          </p>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64756B]">
            <span>Tours Parity (Server / View)</span>
            <Database className="h-4 w-4 text-[#163326]" />
          </div>
          <div className="text-2xl font-bold text-[#15231C] tabular-nums">
            {serverTours !== null ? serverTours.length : '—'}{' '}
            <span className="text-sm font-normal text-[#64756B]">/ {tours.length}</span>
          </div>
          <p
            className={cn(
              'text-xs font-medium',
              countMismatch ? 'text-[#9E3B33]' : 'text-[#1F5E3B]'
            )}
          >
            {countMismatch
              ? 'Difference detected — click Clear Cache & Refresh'
              : `${publishedCount} published · In sync with server`}
          </p>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64756B]">
            <span>Browser Cache Entries</span>
            <HardDrive className="h-4 w-4 text-[#163326]" />
          </div>
          <div className="text-2xl font-bold text-[#15231C] tabular-nums">
            {audit
              ? audit.localKeys.length +
                audit.sessionKeys.length +
                audit.cacheStorageNames.length +
                audit.indexedDbNames.length
              : 0}
          </div>
          <p className="text-xs text-[#64756B] tabular-nums">
            {audit
              ? `${audit.localKeys.length} local · ${audit.cacheStorageNames.length} SW cache · ${audit.indexedDbNames.length} IDB`
              : 'Scanning storage...'}
          </p>
        </div>
      </div>

      {/* Environment & Storage Inspection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[#15231C]">Active Convex &amp; Cloudflare Stack</h2>
            <p className="text-xs text-[#64756B] mt-0.5">
              Compare these values across devices to confirm every client is connected to the same Convex deployment and Cloudflare R2 media layer.
            </p>
          </div>
          <dl className="divide-y divide-[#E6DDD0] text-xs">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Convex Deployment Host</dt>
              <dd className="font-mono text-[#15231C] font-semibold truncate">{convexHost}</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Database Engine</dt>
              <dd className="font-mono text-[#15231C] font-semibold truncate">{dbEngine}</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Sync &amp; Media Layer</dt>
              <dd className="font-mono text-[#15231C]">Convex WebSockets + Cloudflare R2</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Current Origin</dt>
              <dd className="font-mono text-[#15231C] truncate">
                {typeof window !== 'undefined' ? window.location.origin : ''}
              </dd>
            </div>
          </dl>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#15231C]">Browser Storage Audit</h2>
              <p className="text-xs text-[#64756B] mt-0.5">
                Cached keys and service workers currently stored on this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 bg-[#FAF7F2] hover:bg-[#E6DDD0]/60 border border-[#E6DDD0] rounded-[8px] text-xs font-semibold text-[#15231C] transition-colors"
            >
              Hard Reload Page
            </button>
          </div>

          <dl className="divide-y divide-[#E6DDD0] text-xs">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">App localStorage Cache Keys</dt>
              <dd className="font-mono text-[#15231C] tabular-nums">
                {audit?.localKeys.length ?? 0}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Session Storage Cache Keys</dt>
              <dd className="font-mono text-[#15231C] tabular-nums">
                {audit?.sessionKeys.length ?? 0}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Service Worker Cache Buckets</dt>
              <dd className="font-mono text-[#15231C] tabular-nums">
                {audit?.cacheStorageNames.length
                  ? audit.cacheStorageNames.join(', ')
                  : 'None (0)'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#64756B] font-medium">Legacy Firestore IndexedDBs</dt>
              <dd className="font-mono text-[#15231C] tabular-nums">
                {audit?.indexedDbNames.length ?? 0}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Recent Server Tour Updates Table */}
      <div className="bg-white border border-[#E6DDD0] rounded-[10px] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6DDD0] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#15231C]">
              Latest Tour Updates in Convex
            </h2>
            <p className="text-xs text-[#64756B] mt-0.5">
              Most recently modified or created tours verified directly against the Convex backend.
            </p>
          </div>
          <span className="text-xs text-[#64756B] tabular-nums">
            Showing top {recentUpdates.length} of {activeDataset.length}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#64756B]">
                <th className="px-5 py-3">Tour Title</th>
                <th className="px-4 py-3">Record ID</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Media Storage</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-5 py-3 text-right">Last Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0] text-xs">
              {recentUpdates.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#64756B]">
                    No tours returned from Convex.
                  </td>
                </tr>
              ) : (
                recentUpdates.map((t) => {
                  const ts = Math.max(
                    extractTimestampMs(t.updatedAt),
                    extractTimestampMs(t.createdAt)
                  );
                  const inlineInfo = countTourInlineImages(t);
                  return (
                    <tr key={t.id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                      <td className="px-5 py-3 font-semibold text-[#15231C] max-w-[260px] truncate">
                        {t.title}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#64756B]">{t.id}</td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'capitalize font-semibold',
                            t.status === 'published' || String(t.status) === 'active'
                              ? 'text-[#1F5E3B]'
                              : t.status === 'pending'
                              ? 'text-[#B86B1E]'
                              : 'text-[#64756B]'
                          )}
                        >
                          {t.status || 'unspecified'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {inlineInfo.inlineCount > 0 ? (
                          <span className="text-[#B86B1E] font-semibold">
                            {inlineInfo.inlineCount} inline ({Math.round(inlineInfo.inlineBytes / 1024)} KB)
                          </span>
                        ) : (
                          <span className="text-[#1F5E3B]">Optimized refs</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#15231C]">
                        ${Number(t.discountPrice || t.regularPrice || 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-[#64756B] whitespace-nowrap">
                        {formatDiagnosticTimestamp(ts)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
