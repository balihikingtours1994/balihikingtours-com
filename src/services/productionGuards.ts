/**
 * Shared production-readiness guards with zero Node-only dependencies,
 * usable identically in both Cloudflare Workers (`cloudflare/worker.ts`)
 * and the Express Node server (`server.ts`).
 *
 * Covers:
 * - Per-IP sliding-window rate limiting with tiered route caps
 * - Strict CORS origin allowlist evaluation (never wildcard `*`)
 * - Server-side input & backup payload validation
 * - Lightweight in-memory TTL cache + server-side currency rate proxy helper
 * - Structured JSON error logging & rolling error-spike alerting
 */

export interface RateLimitRule {
  id: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  ruleId: string;
  limit: number;
  remaining: number;
  resetSec: number;
  retryAfterSec: number;
}

const RATE_LIMIT_BUCKETS = new Map<string, number[]>();
let rateLimitPruneCounter = 0;

export function selectRateLimitRule(pathname: string): RateLimitRule {
  if (pathname.startsWith('/api/auth/')) {
    return { id: 'auth', limit: 20, windowMs: 60_000 };
  }
  if (
    pathname === '/api/bookings/track' ||
    pathname === '/api/coupons/validate' ||
    pathname.startsWith('/api/bookings/voucher/')
  ) {
    return { id: 'lookup', limit: 15, windowMs: 60_000 };
  }
  if (pathname === '/api/bookings/create' || pathname.startsWith('/api/paypal/')) {
    return { id: 'checkout', limit: 20, windowMs: 60_000 };
  }
  if (
    pathname === '/api/chat' ||
    pathname === '/api/chatbot' ||
    pathname.startsWith('/api/ai/') ||
    pathname.startsWith('/api/gemini/')
  ) {
    return { id: 'ai', limit: 25, windowMs: 60_000 };
  }
  if (
    pathname === '/api/send-email' ||
    pathname === '/api/upload' ||
    pathname === '/api/admin/restore' ||
    pathname === '/api/admin/restore/verify' ||
    pathname === '/api/admin/backup'
  ) {
    return { id: 'sensitive', limit: 30, windowMs: 60_000 };
  }
  return { id: 'default', limit: 100, windowMs: 60_000 };
}

export function shouldSkipRateLimit(pathname: string): boolean {
  return (
    pathname === '/api/health' ||
    pathname.startsWith('/api/media/') ||
    !pathname.startsWith('/api/')
  );
}

export function checkRateLimit(
  clientIp: string,
  pathname: string,
  nowMs = Date.now()
): RateLimitResult {
  const rule = selectRateLimitRule(pathname);
  const ip = (clientIp || 'unknown').trim().slice(0, 96);
  const key = `${rule.id}:${ip}`;
  const windowStart = nowMs - rule.windowMs;

  const existing = RATE_LIMIT_BUCKETS.get(key) || [];
  const active = existing.filter((ts) => ts > windowStart);

  const allowed = active.length < rule.limit;
  if (allowed) {
    active.push(nowMs);
  }
  RATE_LIMIT_BUCKETS.set(key, active);

  // Periodically prune stale buckets and enforce a hard upper bound to prevent memory exhaustion.
  const MAX_RATE_LIMIT_BUCKETS = 10_000;
  rateLimitPruneCounter += 1;
  if (rateLimitPruneCounter >= 250 || RATE_LIMIT_BUCKETS.size > 5000) {
    rateLimitPruneCounter = 0;
    const cutoff = nowMs - 120_000;
    for (const [bucketKey, timestamps] of RATE_LIMIT_BUCKETS.entries()) {
      const latest = timestamps[timestamps.length - 1] ?? 0;
      if (latest < cutoff) {
        RATE_LIMIT_BUCKETS.delete(bucketKey);
      }
    }
    if (RATE_LIMIT_BUCKETS.size > MAX_RATE_LIMIT_BUCKETS) {
      const overflow = RATE_LIMIT_BUCKETS.size - MAX_RATE_LIMIT_BUCKETS;
      let removed = 0;
      for (const oldestKey of RATE_LIMIT_BUCKETS.keys()) {
        RATE_LIMIT_BUCKETS.delete(oldestKey);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  const oldestInWindow = active[0] ?? nowMs;
  const resetMs = Math.max(1000, oldestInWindow + rule.windowMs - nowMs);
  const resetSec = Math.ceil(resetMs / 1000);
  const remaining = Math.max(0, rule.limit - active.length);

  return {
    allowed,
    ruleId: rule.id,
    limit: rule.limit,
    remaining,
    resetSec,
    retryAfterSec: allowed ? 0 : resetSec,
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetSec),
  };
  if (!result.allowed) {
    headers['Retry-After'] = String(Math.max(1, result.retryAfterSec));
  }
  return headers;
}

// --- Strict CORS Origin Allowlist ---

function normalizeOrigin(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export function parseAllowedOrigins(rawEnv?: string): Set<string> {
  const set = new Set<string>();
  if (!rawEnv) return set;
  for (const entry of rawEnv.split(',')) {
    const normalized = normalizeOrigin(entry);
    if (normalized) set.add(normalized);
  }
  return set;
}

export function resolveCorsOrigin(
  requestOrigin: string | null | undefined,
  expectedHosts: Iterable<string>,
  allowedOriginsEnv?: string
): { allowed: boolean; origin: string | null } {
  if (!requestOrigin) {
    // Non-CORS / same-origin navigation or server-to-server request without Origin header.
    return { allowed: true, origin: null };
  }
  const normalized = normalizeOrigin(requestOrigin);
  if (!normalized) {
    return { allowed: false, origin: null };
  }

  try {
    const parsed = new URL(normalized);
    const hostLower = parsed.host.toLowerCase();
    for (const host of expectedHosts) {
      if (host && hostLower === host.trim().toLowerCase()) {
        return { allowed: true, origin: normalized };
      }
    }
  } catch {
    return { allowed: false, origin: null };
  }

  const configured = parseAllowedOrigins(allowedOriginsEnv);
  if (configured.has(normalized)) {
    return { allowed: true, origin: normalized };
  }

  return { allowed: false, origin: null };
}

export function buildCorsHeaders(verifiedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: 'Origin',
  };
  if (verifiedOrigin) {
    headers['Access-Control-Allow-Origin'] = verifiedOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      'Content-Type, Authorization, X-Requested-With, X-Request-Id';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}

// --- Server-Side Input & Backup Validation ---

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  return EMAIL_REGEX.test(trimmed);
}

export function isSafeNonNegativeNumber(value: unknown, max = 1_000_000_000): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
}

export function isBoundedString(value: unknown, maxLength: number, minLength = 0): value is string {
  return typeof value === 'string' && value.length >= minLength && value.length <= maxLength;
}

export function hasUnsafeKeys(value: unknown, maxDepth = 12): boolean {
  if (maxDepth < 0 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasUnsafeKeys(item, maxDepth - 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasUnsafeKeys((value as Record<string, unknown>)[key], maxDepth - 1)) return true;
  }
  return false;
}

export interface BackupVerificationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  totalRecords: number;
  collections: Record<string, number>;
  unknownCollections: string[];
  exportedAt: string | null;
}

export function validateBackupPayload(
  payload: unknown,
  allowedCollections: readonly string[]
): BackupVerificationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<string, number> = {};
  const unknownCollections: string[] = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      errors: ['Backup payload must be a JSON object.'],
      warnings,
      totalRecords: 0,
      collections: counts,
      unknownCollections,
      exportedAt: null,
    };
  }

  if (hasUnsafeKeys(payload)) {
    return {
      valid: false,
      errors: ['Backup payload contains disallowed object keys.'],
      warnings,
      totalRecords: 0,
      collections: counts,
      unknownCollections,
      exportedAt: null,
    };
  }

  const root = payload as Record<string, unknown>;
  const rawCollections = root.data ?? root.collections;
  const metaObj =
    root.metadata && typeof root.metadata === 'object' && !Array.isArray(root.metadata)
      ? (root.metadata as Record<string, unknown>)
      : null;
  const exportedAt =
    typeof root.exportedAt === 'string'
      ? root.exportedAt
      : typeof metaObj?.timestamp === 'string'
      ? metaObj.timestamp
      : null;

  if (!rawCollections || typeof rawCollections !== 'object' || Array.isArray(rawCollections)) {
    return {
      valid: false,
      errors: ['Backup payload is missing a valid "data" or "collections" object.'],
      warnings,
      totalRecords: 0,
      collections: counts,
      unknownCollections,
      exportedAt,
    };
  }

  const allowedSet = new Set<string>(allowedCollections);
  let totalRecords = 0;

  for (const [colName, rows] of Object.entries(rawCollections as Record<string, unknown>)) {
    if (!allowedSet.has(colName)) {
      unknownCollections.push(colName);
      warnings.push(`Unknown collection "${colName}" will be ignored during restore.`);
      continue;
    }
    if (!Array.isArray(rows)) {
      errors.push(`Collection "${colName}" must be an array of documents.`);
      continue;
    }

    let validRows = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        errors.push(`Collection "${colName}" item #${i} is not an object.`);
        continue;
      }
      const doc = row as Record<string, unknown>;
      if (typeof doc.id !== 'string' || !doc.id.trim() || doc.id.length > 200) {
        errors.push(`Collection "${colName}" item #${i} is missing a valid string "id".`);
        continue;
      }
      validRows += 1;
    }
    counts[colName] = validRows;
    totalRecords += validRows;
  }

  if (totalRecords === 0 && errors.length === 0) {
    warnings.push('Backup contains 0 restorable documents across allowed collections.');
  }

  return {
    valid: errors.length === 0,
    errors: errors.slice(0, 50),
    warnings: warnings.slice(0, 50),
    totalRecords,
    collections: counts,
    unknownCollections,
    exportedAt,
  };
}

// --- In-Memory TTL Cache ---

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  cachedAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private hits = 0;
  private misses = 0;
  private readonly maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  get(key: string, nowMs = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (entry.expiresAt <= nowMs) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, nowMs = Date.now()): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const firstKey = this.store.keys().next().value;
      if (firstKey !== undefined) {
        this.store.delete(firstKey);
      }
    }
    this.store.set(key, {
      value,
      cachedAt: nowMs,
      expiresAt: nowMs + Math.max(1000, ttlMs),
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  stats() {
    return {
      entries: this.store.size,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

export interface CurrencyRatesPayload {
  base: 'USD';
  rates: Record<string, number>;
  source: string;
  updatedAt: string;
}

const FALLBACK_CURRENCY_RATES: Record<string, number> = {
  USD: 1,
  IDR: 16200,
  AUD: 1.54,
  EUR: 0.92,
  GBP: 0.79,
  SGD: 1.35,
  JPY: 155,
  MYR: 4.45,
};

export const CURRENCY_RATES_CACHE = new TtlCache<CurrencyRatesPayload>(4);
export const SITEMAP_XML_CACHE = new TtlCache<string>(4);

export async function fetchCachedCurrencyRates(
  serverApiKey?: string
): Promise<{ payload: CurrencyRatesPayload; cacheHit: boolean }> {
  const cached = CURRENCY_RATES_CACHE.get('USD');
  if (cached) {
    return { payload: cached, cacheHit: true };
  }

  const trimmedKey = (serverApiKey || '').trim();
  const candidates: Array<{ url: string; source: string; parse: (data: any) => Record<string, number> | null }> = [];

  if (trimmedKey) {
    candidates.push({
      url: `https://v6.exchangerate-api.com/v6/${encodeURIComponent(trimmedKey)}/latest/USD`,
      source: 'exchangerate-api-v6',
      parse: (data) => (data?.result === 'success' && data?.conversion_rates ? data.conversion_rates : null),
    });
  }

  candidates.push(
    {
      url: 'https://open.er-api.com/v6/latest/USD',
      source: 'open-er-api',
      parse: (data) => (data?.result === 'success' && data?.rates ? data.rates : null),
    },
    {
      url: 'https://api.frankfurter.app/latest?from=USD',
      source: 'frankfurter',
      parse: (data) => (data?.rates ? { USD: 1, ...data.rates } : null),
    }
  );

  for (const candidate of candidates) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(candidate.url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);
      if (!res.ok) continue;
      const json = await res.json();
      const parsedRates = candidate.parse(json);
      if (parsedRates && typeof parsedRates === 'object' && Object.keys(parsedRates).length > 3) {
        const sanitized: Record<string, number> = { USD: 1 };
        for (const [code, val] of Object.entries(parsedRates)) {
          if (/^[A-Z]{3}$/.test(code) && typeof val === 'number' && Number.isFinite(val) && val > 0) {
            sanitized[code] = val;
          }
        }
        const payload: CurrencyRatesPayload = {
          base: 'USD',
          rates: { ...FALLBACK_CURRENCY_RATES, ...sanitized },
          source: candidate.source,
          updatedAt: new Date().toISOString(),
        };
        CURRENCY_RATES_CACHE.set('USD', payload, 60 * 60 * 1000); // 1 hour
        return { payload, cacheHit: false };
      }
    } catch {
      // Try next provider
    }
  }

  const fallbackPayload: CurrencyRatesPayload = {
    base: 'USD',
    rates: FALLBACK_CURRENCY_RATES,
    source: 'fallback-static',
    updatedAt: new Date().toISOString(),
  };
  CURRENCY_RATES_CACHE.set('USD', fallbackPayload, 5 * 60 * 1000); // retry upstream after 5 min
  return { payload: fallbackPayload, cacheHit: false };
}

// --- Structured Logging & Rolling Error-Spike Monitoring ---

export type MonitoredErrorCategory = 'payment' | 'email' | 'auth' | 'ai' | 'api';

interface MonitoredErrorEvent {
  timestamp: number;
  category: MonitoredErrorCategory;
  route: string;
  status: number;
  message: string;
  requestId?: string;
}

const MONITORED_ERRORS: MonitoredErrorEvent[] = [];
const MAX_MONITORED_ERRORS = 200;
const LAST_ALERT_EMITTED = new Map<MonitoredErrorCategory, number>();
const STARTED_AT_MS = Date.now();

const SPIKE_THRESHOLDS_PER_MINUTE: Record<MonitoredErrorCategory, number> = {
  payment: 3,
  email: 3,
  auth: 8,
  ai: 5,
  api: 10,
};

export function createRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function logStructured(
  level: 'info' | 'warn' | 'error' | 'alert',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  };
  const line = JSON.stringify(record);
  if (level === 'error' || level === 'alert') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function recordMonitoredError(
  category: MonitoredErrorCategory,
  route: string,
  status: number,
  message: string,
  requestId?: string
): { alertTriggered: boolean; countLastMinute: number } {
  const now = Date.now();
  MONITORED_ERRORS.push({
    timestamp: now,
    category,
    route,
    status,
    message: String(message || 'Unknown error').slice(0, 300),
    requestId,
  });
  if (MONITORED_ERRORS.length > MAX_MONITORED_ERRORS) {
    MONITORED_ERRORS.splice(0, MONITORED_ERRORS.length - MAX_MONITORED_ERRORS);
  }

  const oneMinAgo = now - 60_000;
  let countLastMinute = 0;
  for (let i = MONITORED_ERRORS.length - 1; i >= 0; i -= 1) {
    const evt = MONITORED_ERRORS[i];
    if (evt.timestamp < oneMinAgo) break;
    if (evt.category === category) countLastMinute += 1;
  }

  logStructured('error', 'api_error', {
    category,
    route,
    status,
    requestId,
    message: String(message || '').slice(0, 300),
  });

  const threshold = SPIKE_THRESHOLDS_PER_MINUTE[category];
  const lastAlert = LAST_ALERT_EMITTED.get(category) ?? 0;
  let alertTriggered = false;
  if (countLastMinute >= threshold && now - lastAlert >= 60_000) {
    LAST_ALERT_EMITTED.set(category, now);
    alertTriggered = true;
    logStructured('alert', 'error_spike_threshold_reached', {
      category,
      countLastMinute,
      thresholdPerMinute: threshold,
      route,
      requestId,
    });
  }

  return { alertTriggered, countLastMinute };
}

export function getSystemHealthSnapshot(runtime: 'cloudflare-worker' | 'node-express') {
  const now = Date.now();
  const oneMinAgo = now - 60_000;
  const fiveMinAgo = now - 300_000;

  const last1m: Record<MonitoredErrorCategory, number> = {
    payment: 0,
    email: 0,
    auth: 0,
    ai: 0,
    api: 0,
  };
  const last5m: Record<MonitoredErrorCategory, number> = {
    payment: 0,
    email: 0,
    auth: 0,
    ai: 0,
    api: 0,
  };

  for (let i = MONITORED_ERRORS.length - 1; i >= 0; i -= 1) {
    const evt = MONITORED_ERRORS[i];
    if (evt.timestamp < fiveMinAgo) break;
    last5m[evt.category] += 1;
    if (evt.timestamp >= oneMinAgo) {
      last1m[evt.category] += 1;
    }
  }

  const activeAlerts: Array<{ category: MonitoredErrorCategory; countLastMinute: number; threshold: number }> = [];
  for (const cat of Object.keys(SPIKE_THRESHOLDS_PER_MINUTE) as MonitoredErrorCategory[]) {
    if (last1m[cat] >= SPIKE_THRESHOLDS_PER_MINUTE[cat]) {
      activeAlerts.push({
        category: cat,
        countLastMinute: last1m[cat],
        threshold: SPIKE_THRESHOLDS_PER_MINUTE[cat],
      });
    }
  }

  return {
    status: activeAlerts.length > 0 ? 'degraded' : 'ok',
    runtime,
    uptimeSec: Math.floor((now - STARTED_AT_MS) / 1000),
    timestamp: new Date(now).toISOString(),
    alerts: activeAlerts,
    errorCounts: {
      last1m,
      last5m,
    },
    recentErrors: MONITORED_ERRORS.slice(-15).reverse().map((e) => ({
      timestamp: new Date(e.timestamp).toISOString(),
      category: e.category,
      route: e.route,
      status: e.status,
      requestId: e.requestId,
      message: e.message,
    })),
    cache: {
      currencyRates: CURRENCY_RATES_CACHE.stats(),
      sitemapXml: SITEMAP_XML_CACHE.stats(),
    },
    rateLimiter: {
      activeBuckets: RATE_LIMIT_BUCKETS.size,
    },
  };
}
