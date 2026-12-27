/**
 * Cloudinary Account-to-Account & Legacy Storage Image Importer Service
 *
 * Scans Cloudflare D1 collections for:
 *  - Old Cloudinary account URLs (res.cloudinary.com/<old_cloud>/...)
 *  - Legacy Cloudflare R2 URLs (/api/media/..., *.r2.dev/..., *.r2.cloudflarestorage.com/...)
 *  - Legacy Firebase Storage / Firestore / Supabase / D1 inline upload refs
 *  - Arbitrary pasted public HTTPS image URLs or JSON exports
 *
 * Downloads each image with SSRF & raster magic-byte verification, uploads it to the
 * configured target Cloudinary account (with deterministic public_id for idempotent retries),
 * and rewrites matching URLs across selected D1 collections.
 */

import { getAdminDb, isD1ServerConfigured, type D1ServerEnv } from './convexAdmin.ts';
import {
  extractCloudinaryCloudNameFromUrl,
  extractCloudinaryPublicIdFromUrl,
  fetchVerifiedRemoteImage,
  getCloudinaryCloudName,
  getCloudinaryDefaultFolder,
  getCloudinaryStatus,
  isCloudinaryConfigured,
  isTargetCloudinaryUrl,
  normalizeCloudinaryOriginalUrl,
  sanitizeCloudinaryFolder,
  sanitizeCloudinaryPublicId,
  testCloudinaryConnection,
  uploadBytesToCloudinary,
  type CloudinaryEnvConfig,
} from './cloudinaryStorage.ts';
import {
  detectRasterImageMime,
  isPrivateOrBlockedHost,
  normalizeSafeImageMime,
} from '../lib/mediaSecurity.ts';
import { getFromR2, type R2EnvConfig } from './r2Storage.ts';

export type MigrationEnv = D1ServerEnv & CloudinaryEnvConfig & R2EnvConfig;

export const MIGRATABLE_COLLECTIONS = [
  'tours',
  'posts',
  'settings',
  'generalSettings',
  'partnerSettings',
  'locationMeta',
  'categories',
  'tourTypes',
  'tourLabels',
  'pages',
  'popups',
  'guides',
  'globalAddOns',
  'globalTransports',
  'reviews',
  'users',
  'bookings',
] as const;

const CLOUDINARY_URL_REGEX =
  /https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/[^\s"'<>\\`)\]]+/gi;
const R2_URL_REGEX =
  /https:\/\/[a-zA-Z0-9.-]+\.(?:r2\.dev|r2\.cloudflarestorage\.com)\/[^\s"'<>\\`)\]]+/gi;
const FIREBASE_URL_REGEX =
  /https:\/\/(?:firebasestorage\.googleapis\.com|storage\.googleapis\.com)\/[^\s"'<>\\`)\]]+/gi;
const INTERNAL_REF_REGEX = /(?:firestore|supabase|convex|d1):\/\/uploads\/[a-zA-Z0-9_-]{4,128}/gi;
const FULL_API_UPLOAD_REGEX = /https:\/\/[a-zA-Z0-9.-]+\/api\/(?:uploads|media)\/[^\s"'<>\\`)\]]+/gi;
const REL_API_UPLOAD_REGEX = /\/api\/(?:uploads|media)\/[^\s"'<>\\`)\]]+/gi;
const GENERIC_HTTPS_IMAGE_REGEX = /https:\/\/[^\s"'<>\\`)\]]+/gi;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB

export type ImportSourceKind =
  | 'old_cloudinary'
  | 'r2_media'
  | 'firebase_storage'
  | 'internal_upload_ref'
  | 'external_url';

export interface MigrationScanItem {
  url: string;
  kind: ImportSourceKind;
  sourceCloudName?: string;
  occurrences: number;
  collections: string[];
  sampleDocIds: string[];
}

export interface MigrationScanResult {
  targetCloudName: string | null;
  targetFolder: string;
  totalDocsScanned: number;
  docsWithMigratableImages: number;
  alreadyOnTargetCloudinary: number;
  toursWithNoImages: number;
  detectedOldCloudNames: Array<{ cloudName: string; count: number }>;
  countsByKind: Record<ImportSourceKind, number>;
  collectionBreakdown: Array<{
    collection: string;
    totalDocs: number;
    docsWithImages: number;
    uniqueImages: number;
  }>;
  items: MigrationScanItem[];
}

export interface TransferItemResult {
  sourceUrl: string;
  cloudinaryUrl?: string;
  publicId?: string;
  kind: ImportSourceKind;
  sourceCloudName?: string;
  status: 'transferred' | 'skipped_already_target' | 'failed';
  bytes?: number;
  contentType?: string;
  error?: string;
}

function cleanMatchedUrl(raw: string): string {
  return raw.replace(/[.,;:'")\]}]+$/, '').trim();
}

export function normalizeLegacySiteOrigin(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrBlockedHost(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function classifyImageSource(
  rawRef: string,
  targetCloudName: string | null
): { kind: ImportSourceKind; sourceCloudName?: string } | null {
  if (typeof rawRef !== 'string') return null;
  const trimmed = rawRef.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  // 1. Cloudinary URL
  const cloudName = extractCloudinaryCloudNameFromUrl(trimmed);
  if (cloudName) {
    if (targetCloudName && cloudName.toLowerCase() === targetCloudName.toLowerCase()) {
      return null; // Already on target Cloudinary account
    }
    return { kind: 'old_cloudinary', sourceCloudName: cloudName };
  }

  // 2. Internal upload ref (firestore://, convex://, supabase://, d1://, /api/uploads/...)
  if (
    /^(?:firestore|supabase|convex|d1):\/\/uploads\/[a-zA-Z0-9_-]{4,128}$/i.test(trimmed) ||
    /^\/api\/uploads\/[a-zA-Z0-9_-]{4,128}$/i.test(trimmed)
  ) {
    return { kind: 'internal_upload_ref' };
  }

  // 3. Relative or full R2 media URL
  if (trimmed.startsWith('/api/media/') && !trimmed.includes('..')) {
    return { kind: 'r2_media' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrBlockedHost(host)) return null;

    if (host === 'firebasestorage.googleapis.com' || host === 'storage.googleapis.com') {
      return { kind: 'firebase_storage' };
    }
    if (
      host.endsWith('.r2.dev') ||
      host.endsWith('.r2.cloudflarestorage.com') ||
      parsed.pathname.startsWith('/api/media/')
    ) {
      return { kind: 'r2_media' };
    }
    if (parsed.pathname.startsWith('/api/uploads/')) {
      return { kind: 'internal_upload_ref' };
    }
    return { kind: 'external_url' };
  } catch {
    return null;
  }
}

function extractMigratableUrlsFromValue(
  value: unknown,
  targetCloudName: string | null,
  migratableOut: Set<string>,
  alreadyTargetOut: Set<string>
): void {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return;

    // Cloudinary URLs (old vs target)
    if (trimmed.includes('res.cloudinary.com')) {
      const matches = trimmed.match(CLOUDINARY_URL_REGEX);
      if (matches) {
        for (const m of matches) {
          const cleaned = cleanMatchedUrl(m);
          const cloud = extractCloudinaryCloudNameFromUrl(cleaned);
          if (!cloud) continue;
          if (targetCloudName && cloud.toLowerCase() === targetCloudName.toLowerCase()) {
            alreadyTargetOut.add(cleaned);
          } else {
            migratableOut.add(cleaned);
          }
        }
      }
    }

    // R2 URLs
    if (trimmed.includes('.r2.dev') || trimmed.includes('.r2.cloudflarestorage.com')) {
      const matches = trimmed.match(R2_URL_REGEX);
      if (matches) {
        for (const m of matches) migratableOut.add(cleanMatchedUrl(m));
      }
    }

    // Firebase Storage URLs
    if (trimmed.includes('googleapis.com')) {
      const matches = trimmed.match(FIREBASE_URL_REGEX);
      if (matches) {
        for (const m of matches) migratableOut.add(cleanMatchedUrl(m));
      }
    }

    // Internal refs
    if (trimmed.includes('://uploads/')) {
      const matches = trimmed.match(INTERNAL_REF_REGEX);
      if (matches) {
        for (const m of matches) migratableOut.add(cleanMatchedUrl(m));
      }
    }

    // /api/uploads/ or /api/media/
    if (trimmed.includes('/api/uploads/') || trimmed.includes('/api/media/')) {
      const fullMatches = trimmed.match(FULL_API_UPLOAD_REGEX);
      if (fullMatches) {
        for (const m of fullMatches) migratableOut.add(cleanMatchedUrl(m));
      }
      const stripped = trimmed.replace(FULL_API_UPLOAD_REGEX, '');
      const relMatches = stripped.match(REL_API_UPLOAD_REGEX);
      if (relMatches) {
        for (const m of relMatches) migratableOut.add(cleanMatchedUrl(m));
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      extractMigratableUrlsFromValue(item, targetCloudName, migratableOut, alreadyTargetOut);
    }
    return;
  }

  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      extractMigratableUrlsFromValue(v, targetCloudName, migratableOut, alreadyTargetOut);
    }
  }
}

export async function getCloudinaryMigrationStatus(env?: MigrationEnv) {
  const status = getCloudinaryStatus(env);
  return {
    d1Configured: isD1ServerConfigured(env),
    cloudinaryConfigured: status.configured,
    cloudName: status.cloudName,
    defaultFolder: status.defaultFolder,
    hasApiKey: status.hasApiKey,
    hasApiSecret: status.hasApiSecret,
    migratableCollections: [...MIGRATABLE_COLLECTIONS],
  };
}

export async function testCloudinaryMigrationConnection(env?: MigrationEnv) {
  return testCloudinaryConnection(env);
}

/**
 * Scans all D1 collections for old Cloudinary account URLs and legacy storage references.
 */
export async function scanImagesForCloudinaryMigration(
  collections?: string[],
  env?: MigrationEnv
): Promise<MigrationScanResult> {
  const targetCloudName = getCloudinaryCloudName(env) || null;
  const targetFolder = getCloudinaryDefaultFolder(env);
  const db = getAdminDb(env);

  const allowedSet = new Set<string>(MIGRATABLE_COLLECTIONS);
  const targetCollections =
    Array.isArray(collections) && collections.length > 0
      ? collections.filter((c) => allowedSet.has(c))
      : [...MIGRATABLE_COLLECTIONS];

  const urlMap = new Map<
    string,
    {
      kind: ImportSourceKind;
      sourceCloudName?: string;
      occurrences: number;
      collections: Set<string>;
      sampleDocIds: Set<string>;
    }
  >();
  const alreadyTargetSet = new Set<string>();
  const oldCloudCounts = new Map<string, number>();

  let totalDocsScanned = 0;
  let docsWithMigratableImages = 0;
  let toursWithNoImages = 0;

  const collectionBreakdown: MigrationScanResult['collectionBreakdown'] = [];

  for (const col of targetCollections) {
    const snap = await db.collection(col).get();
    let docsWithImagesInCol = 0;
    const uniqueInCol = new Set<string>();

    for (const docSnap of snap.docs) {
      totalDocsScanned++;
      const data = docSnap.data() || {};

      const docMigratable = new Set<string>();
      const docAlreadyTarget = new Set<string>();
      extractMigratableUrlsFromValue(data, targetCloudName, docMigratable, docAlreadyTarget);

      for (const t of docAlreadyTarget) alreadyTargetSet.add(t);

      if (col === 'tours') {
        const hasAnyImg =
          docMigratable.size > 0 ||
          docAlreadyTarget.size > 0 ||
          (typeof data.image === 'string' && data.image.trim().length > 0) ||
          (Array.isArray(data.images) && data.images.some((x: any) => typeof x === 'string' && x.trim().length > 0)) ||
          (Array.isArray(data.gallery) && data.gallery.some((x: any) => typeof x === 'string' && x.trim().length > 0));
        if (!hasAnyImg) toursWithNoImages++;
      }

      if (docMigratable.size > 0) {
        docsWithMigratableImages++;
        docsWithImagesInCol++;
      }

      for (const ref of docMigratable) {
        const classified = classifyImageSource(ref, targetCloudName);
        if (!classified) continue;
        uniqueInCol.add(ref);
        let entry = urlMap.get(ref);
        if (!entry) {
          entry = {
            kind: classified.kind,
            sourceCloudName: classified.sourceCloudName,
            occurrences: 0,
            collections: new Set(),
            sampleDocIds: new Set(),
          };
          urlMap.set(ref, entry);
        }
        entry.occurrences++;
        entry.collections.add(col);
        if (entry.sampleDocIds.size < 5) {
          entry.sampleDocIds.add(`${col}/${docSnap.id}`);
        }
      }
    }

    collectionBreakdown.push({
      collection: col,
      totalDocs: snap.size,
      docsWithImages: docsWithImagesInCol,
      uniqueImages: uniqueInCol.size,
    });
  }

  const countsByKind: Record<ImportSourceKind, number> = {
    old_cloudinary: 0,
    r2_media: 0,
    firebase_storage: 0,
    internal_upload_ref: 0,
    external_url: 0,
  };

  const items: MigrationScanItem[] = [];
  for (const [url, meta] of urlMap.entries()) {
    countsByKind[meta.kind]++;
    if (meta.kind === 'old_cloudinary' && meta.sourceCloudName) {
      oldCloudCounts.set(
        meta.sourceCloudName,
        (oldCloudCounts.get(meta.sourceCloudName) || 0) + 1
      );
    }
    items.push({
      url,
      kind: meta.kind,
      sourceCloudName: meta.sourceCloudName,
      occurrences: meta.occurrences,
      collections: Array.from(meta.collections),
      sampleDocIds: Array.from(meta.sampleDocIds),
    });
  }

  // Sort old Cloudinary accounts first, then by occurrences descending
  items.sort((a, b) => {
    if (a.kind === 'old_cloudinary' && b.kind !== 'old_cloudinary') return -1;
    if (b.kind === 'old_cloudinary' && a.kind !== 'old_cloudinary') return 1;
    return b.occurrences - a.occurrences;
  });

  const detectedOldCloudNames = Array.from(oldCloudCounts.entries())
    .map(([cloudName, count]) => ({ cloudName, count }))
    .sort((a, b) => b.count - a.count);

  return {
    targetCloudName,
    targetFolder,
    totalDocsScanned,
    docsWithMigratableImages,
    alreadyOnTargetCloudinary: alreadyTargetSet.size,
    toursWithNoImages,
    detectedOldCloudNames,
    countsByKind,
    collectionBreakdown,
    items,
  };
}

async function shortSha256(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function buildDeterministicPublicId(sourceUrl: string, kind: ImportSourceKind): Promise<string> {
  const hash = await shortSha256(sourceUrl);
  if (kind === 'old_cloudinary') {
    const oldPublicId = extractCloudinaryPublicIdFromUrl(sourceUrl);
    if (oldPublicId) {
      const leaf = oldPublicId.split('/').filter(Boolean).slice(-2).join('/');
      return sanitizeCloudinaryPublicId(`${leaf}-${hash}`);
    }
  }
  try {
    const parsed = new URL(sourceUrl);
    const leaf = parsed.pathname.split('/').filter(Boolean).pop() || 'image';
    return sanitizeCloudinaryPublicId(`${leaf}-${hash}`);
  } catch {
    const leaf = sourceUrl.split('/').filter(Boolean).pop() || 'image';
    return sanitizeCloudinaryPublicId(`${leaf}-${hash}`);
  }
}

function decodeBase64ToBytes(rawBase64: string): Uint8Array {
  const clean = rawBase64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseDataUrl(dataUrl: string): { bytes: Uint8Array; contentType: string } | null {
  const match = dataUrl.trim().match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  const bytes = decodeBase64ToBytes(match[2]);
  const detected = detectRasterImageMime(bytes);
  if (!detected) return null;
  return {
    bytes,
    contentType: normalizeSafeImageMime(match[1]) || detected,
  };
}

async function resolveSourceImageBytes(
  sourceUrl: string,
  kind: ImportSourceKind,
  options: { oldSiteOrigin?: string | null; env?: MigrationEnv }
): Promise<{ bytes: Uint8Array; contentType: string; fileName: string }> {
  // 1. Old Cloudinary URL -> strip transforms so we fetch the original clean image
  if (kind === 'old_cloudinary') {
    const originalUrl = normalizeCloudinaryOriginalUrl(sourceUrl);
    try {
      const fetched = await fetchVerifiedRemoteImage(originalUrl, MAX_IMAGE_BYTES);
      return {
        bytes: fetched.bytes,
        contentType: fetched.contentType,
        fileName: sourceUrl.split('/').pop()?.split('?')[0] || 'cloudinary-image.jpg',
      };
    } catch {
      // Fallback to exact URL if original path differs
      const fetched = await fetchVerifiedRemoteImage(sourceUrl, MAX_IMAGE_BYTES);
      return {
        bytes: fetched.bytes,
        contentType: fetched.contentType,
        fileName: sourceUrl.split('/').pop()?.split('?')[0] || 'cloudinary-image.jpg',
      };
    }
  }

  // 2. Internal upload ref -> check D1 `uploads` table first, then oldSiteOrigin
  if (kind === 'internal_upload_ref') {
    const idMatch = sourceUrl.match(/\/uploads\/([a-zA-Z0-9_-]{4,128})$/i);
    const uploadId = idMatch?.[1];
    if (uploadId) {
      const db = getAdminDb(options.env);
      const snap = await db.collection('uploads').doc(uploadId).get();
      if (snap.exists) {
        const docData = snap.data() || {};
        if (typeof docData.dataUrl === 'string') {
          const parsed = parseDataUrl(docData.dataUrl);
          if (parsed) {
            return {
              bytes: parsed.bytes,
              contentType: parsed.contentType,
              fileName: String(docData.fileName || `${uploadId}.jpg`),
            };
          }
        }
        if (typeof docData.base64 === 'string') {
          const bytes = decodeBase64ToBytes(docData.base64);
          const detected = detectRasterImageMime(bytes);
          if (detected) {
            return {
              bytes,
              contentType: normalizeSafeImageMime(docData.mimeType) || detected,
              fileName: String(docData.fileName || `${uploadId}.jpg`),
            };
          }
        }
      }
      if (sourceUrl.startsWith('https://')) {
        const fetched = await fetchVerifiedRemoteImage(sourceUrl, MAX_IMAGE_BYTES);
        return {
          bytes: fetched.bytes,
          contentType: fetched.contentType,
          fileName: `${uploadId}.jpg`,
        };
      }
      if (options.oldSiteOrigin) {
        const fetched = await fetchVerifiedRemoteImage(
          `${options.oldSiteOrigin}/api/uploads/${encodeURIComponent(uploadId)}`,
          MAX_IMAGE_BYTES
        );
        return {
          bytes: fetched.bytes,
          contentType: fetched.contentType,
          fileName: `${uploadId}.jpg`,
        };
      }
      throw new Error(
        'Upload record was not found in D1. Provide the Legacy Site Origin URL or upload your JSON export.'
      );
    }
  }

  // 3. R2 media ref (/api/media/... or https://...r2.dev/...)
  if (kind === 'r2_media') {
    if (sourceUrl.startsWith('/api/media/')) {
      const key = decodeURIComponent(sourceUrl.slice('/api/media/'.length));
      // Try reading directly from bound MEDIA_BUCKET if still attached during transition
      const r2Obj = await getFromR2(key, options.env);
      if (r2Obj) {
        const detected = detectRasterImageMime(r2Obj.bytes);
        if (!detected) throw new Error('R2 object is not a valid raster image.');
        return {
          bytes: r2Obj.bytes,
          contentType: normalizeSafeImageMime(r2Obj.contentType) || detected,
          fileName: key.split('/').pop() || 'r2-image.jpg',
        };
      }
      if (options.oldSiteOrigin) {
        const fetched = await fetchVerifiedRemoteImage(
          `${options.oldSiteOrigin}${sourceUrl}`,
          MAX_IMAGE_BYTES
        );
        return {
          bytes: fetched.bytes,
          contentType: fetched.contentType,
          fileName: key.split('/').pop() || 'r2-image.jpg',
        };
      }
      throw new Error(
        'Relative /api/media/ image requires your Legacy Site Origin (e.g. https://old-site.com) to download.'
      );
    }
    const fetched = await fetchVerifiedRemoteImage(sourceUrl, MAX_IMAGE_BYTES);
    return {
      bytes: fetched.bytes,
      contentType: fetched.contentType,
      fileName: sourceUrl.split('/').pop()?.split('?')[0] || 'r2-image.jpg',
    };
  }

  // 4. Firebase Storage & External Public HTTPS URLs
  let cleanUrl = sourceUrl.trim();
  if (cleanUrl.includes('firebasestorage.googleapis.com')) {
    const dupMatch = cleanUrl.match(/\/v0\/b\/([^/]+)\/v0\/b\/\1\//);
    if (dupMatch) {
      cleanUrl = cleanUrl.replace(
        `/v0/b/${dupMatch[1]}/v0/b/${dupMatch[1]}/`,
        `/v0/b/${dupMatch[1]}/`
      );
    }
  }
  const fetched = await fetchVerifiedRemoteImage(cleanUrl, MAX_IMAGE_BYTES);
  return {
    bytes: fetched.bytes,
    contentType: fetched.contentType,
    fileName: cleanUrl.split('/').pop()?.split('?')[0] || 'imported-image.jpg',
  };
}

/**
 * Transfers a batch of image URLs (max 10 per request to stay well within Worker subrequest budgets)
 * into the target Cloudinary account.
 */
export async function transferUrlsToNewCloudinary(options: {
  urls: string[];
  folder?: string;
  oldSiteOrigin?: string;
  env?: MigrationEnv;
}): Promise<{
  results: TransferItemResult[];
  urlMap: Record<string, string>;
  transferred: number;
  failed: number;
}> {
  if (!isCloudinaryConfigured(options.env)) {
    throw new Error(
      'New Cloudinary account is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
    );
  }

  const targetCloudName = getCloudinaryCloudName(options.env);
  const folder = sanitizeCloudinaryFolder(
    options.folder || getCloudinaryDefaultFolder(options.env)
  );
  const oldSiteOrigin = normalizeLegacySiteOrigin(options.oldSiteOrigin);

  const uniqueUrls = Array.from(
    new Set(
      (options.urls || [])
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u) => u.length > 0 && u.length <= 2048)
    )
  ).slice(0, 10);

  const results: TransferItemResult[] = [];
  const urlMap: Record<string, string> = {};
  let transferred = 0;
  let failed = 0;

  for (const sourceUrl of uniqueUrls) {
    if (isTargetCloudinaryUrl(sourceUrl, options.env)) {
      results.push({
        sourceUrl,
        cloudinaryUrl: sourceUrl,
        kind: 'old_cloudinary',
        status: 'skipped_already_target',
      });
      continue;
    }

    const classified = classifyImageSource(sourceUrl, targetCloudName);
    if (!classified) {
      failed++;
      results.push({
        sourceUrl,
        kind: 'external_url',
        status: 'failed',
        error: 'Unsupported or blocked URL format.',
      });
      continue;
    }

    try {
      const downloaded = await resolveSourceImageBytes(sourceUrl, classified.kind, {
        oldSiteOrigin,
        env: options.env,
      });
      const publicId = await buildDeterministicPublicId(sourceUrl, classified.kind);
      const uploaded = await uploadBytesToCloudinary({
        bytes: downloaded.bytes,
        fileName: downloaded.fileName,
        contentType: downloaded.contentType,
        folder,
        publicId,
        overwrite: true,
        uniqueFilename: false,
        env: options.env,
      });

      transferred++;
      urlMap[sourceUrl] = uploaded.secureUrl;
      results.push({
        sourceUrl,
        cloudinaryUrl: uploaded.secureUrl,
        publicId: uploaded.publicId,
        kind: classified.kind,
        sourceCloudName: classified.sourceCloudName,
        status: 'transferred',
        bytes: uploaded.bytes,
        contentType: downloaded.contentType,
      });
    } catch (err: any) {
      failed++;
      results.push({
        sourceUrl,
        kind: classified.kind,
        sourceCloudName: classified.sourceCloudName,
        status: 'failed',
        error: err?.message || 'Transfer failed',
      });
    }
  }

  return { results, urlMap, transferred, failed };
}

/**
 * Imports a batch of items from a JSON export (supports dataUrl/base64 records AND
 * Cloudinary/backup JSON objects containing `url` / `secure_url`).
 */
export async function importJsonBatchToCloudinary(options: {
  items: Array<{
    id?: string;
    fileName?: string;
    mimeType?: string;
    dataUrl?: string;
    base64?: string;
    url?: string;
    secure_url?: string;
    originalRefs?: string[];
  }>;
  folder?: string;
  env?: MigrationEnv;
}): Promise<{
  results: Array<{
    id: string;
    sourceRef: string;
    cloudinaryUrl?: string;
    status: 'imported' | 'failed';
    error?: string;
  }>;
  urlMap: Record<string, string>;
  imported: number;
  failed: number;
}> {
  if (!isCloudinaryConfigured(options.env)) {
    throw new Error('New Cloudinary account is not configured on the server.');
  }

  const folder = sanitizeCloudinaryFolder(
    options.folder || getCloudinaryDefaultFolder(options.env)
  );
  const batch = (options.items || []).slice(0, 10);

  const results: Array<{
    id: string;
    sourceRef: string;
    cloudinaryUrl?: string;
    status: 'imported' | 'failed';
    error?: string;
  }> = [];
  const urlMap: Record<string, string> = {};
  let imported = 0;
  let failed = 0;

  for (let i = 0; i < batch.length; i++) {
    const item = batch[i] || {};
    const id = String(item.id || `item_${i + 1}`).trim();
    const remoteUrl = String(item.secure_url || item.url || '').trim();
    const sourceRef = remoteUrl || `d1://uploads/${id}`;

    try {
      let bytes: Uint8Array;
      let contentType: string;
      const fileName = String(item.fileName || `${id}.jpg`);

      if (typeof item.dataUrl === 'string' && item.dataUrl.trim().startsWith('data:')) {
        const parsed = parseDataUrl(item.dataUrl);
        if (!parsed) throw new Error('Invalid or non-raster dataUrl.');
        bytes = parsed.bytes;
        contentType = parsed.contentType;
      } else if (typeof item.base64 === 'string' && item.base64.trim().length > 0) {
        bytes = decodeBase64ToBytes(item.base64);
        const detected = detectRasterImageMime(bytes);
        if (!detected) throw new Error('Invalid or non-raster base64 image.');
        contentType = normalizeSafeImageMime(item.mimeType) || detected;
      } else if (remoteUrl && remoteUrl.startsWith('https://')) {
        const normalized = extractCloudinaryCloudNameFromUrl(remoteUrl)
          ? normalizeCloudinaryOriginalUrl(remoteUrl)
          : remoteUrl;
        const fetched = await fetchVerifiedRemoteImage(normalized, MAX_IMAGE_BYTES);
        bytes = fetched.bytes;
        contentType = fetched.contentType;
      } else {
        throw new Error('Item must contain dataUrl, base64, or a valid https:// image URL.');
      }

      const publicId = await buildDeterministicPublicId(
        remoteUrl || `${id}:${fileName}`,
        remoteUrl && extractCloudinaryCloudNameFromUrl(remoteUrl) ? 'old_cloudinary' : 'external_url'
      );

      const uploaded = await uploadBytesToCloudinary({
        bytes,
        fileName,
        contentType,
        folder,
        publicId,
        overwrite: true,
        uniqueFilename: false,
        env: options.env,
      });

      imported++;
      if (remoteUrl) {
        urlMap[remoteUrl] = uploaded.secureUrl;
      }
      if (item.id && /^[a-zA-Z0-9_-]{4,128}$/.test(item.id)) {
        urlMap[`firestore://uploads/${item.id}`] = uploaded.secureUrl;
        urlMap[`supabase://uploads/${item.id}`] = uploaded.secureUrl;
        urlMap[`convex://uploads/${item.id}`] = uploaded.secureUrl;
        urlMap[`d1://uploads/${item.id}`] = uploaded.secureUrl;
        urlMap[`/api/uploads/${item.id}`] = uploaded.secureUrl;
      }
      if (Array.isArray(item.originalRefs)) {
        for (const r of item.originalRefs) {
          if (typeof r === 'string' && r.trim()) {
            urlMap[r.trim()] = uploaded.secureUrl;
          }
        }
      }

      results.push({
        id,
        sourceRef,
        cloudinaryUrl: uploaded.secureUrl,
        status: 'imported',
      });
    } catch (err: any) {
      failed++;
      results.push({
        id,
        sourceRef,
        status: 'failed',
        error: err?.message || 'Import failed',
      });
    }
  }

  return { results, urlMap, imported, failed };
}

function replaceUrlsRecursively(
  value: unknown,
  entries: Array<[string, string]>
): { next: unknown; replacements: number } {
  if (typeof value === 'string') {
    let updated = value;
    let count = 0;
    for (const [fromUrl, toUrl] of entries) {
      if (updated.includes(fromUrl)) {
        const parts = updated.split(fromUrl);
        count += parts.length - 1;
        updated = parts.join(toUrl);
      }
    }
    return { next: updated, replacements: count };
  }

  if (Array.isArray(value)) {
    let total = 0;
    const nextArr = value.map((item) => {
      const r = replaceUrlsRecursively(item, entries);
      total += r.replacements;
      return r.next;
    });
    return { next: nextArr, replacements: total };
  }

  if (value && typeof value === 'object') {
    let total = 0;
    const nextObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const r = replaceUrlsRecursively(v, entries);
      total += r.replacements;
      nextObj[k] = r.next;
    }
    return { next: nextObj, replacements: total };
  }

  return { next: value, replacements: 0 };
}

/**
 * Rewrites old image URLs across D1 collections to the verified target Cloudinary account URLs.
 */
export async function rewriteD1ImageUrls(options: {
  urlMap: Record<string, string>;
  collections?: string[];
  dryRun?: boolean;
  env?: MigrationEnv;
}): Promise<{
  docsChecked: number;
  docsUpdated: number;
  totalReplacements: number;
  dryRun: boolean;
  updatedDocs: Array<{ collection: string; id: string; replacements: number }>;
}> {
  if (!isCloudinaryConfigured(options.env)) {
    throw new Error('Target Cloudinary account must be configured before rewriting URLs.');
  }

  const rawEntries = Object.entries(options.urlMap || {});
  const safeEntries: Array<[string, string]> = [];

  for (const [fromUrl, toUrl] of rawEntries) {
    const cleanFrom = String(fromUrl || '').trim();
    const cleanTo = String(toUrl || '').trim();
    if (!cleanFrom || cleanFrom.length > 2048) continue;
    // Security: only allow rewriting INTO the configured target Cloudinary account
    if (!isTargetCloudinaryUrl(cleanTo, options.env)) continue;
    if (cleanFrom === cleanTo) continue;
    safeEntries.push([cleanFrom, cleanTo]);
  }

  // Sort longest match first so prefix collisions never corrupt replacement
  safeEntries.sort((a, b) => b[0].length - a[0].length);

  if (safeEntries.length === 0) {
    return {
      docsChecked: 0,
      docsUpdated: 0,
      totalReplacements: 0,
      dryRun: Boolean(options.dryRun),
      updatedDocs: [],
    };
  }

  const db = getAdminDb(options.env);
  const allowedSet = new Set<string>(MIGRATABLE_COLLECTIONS);
  const targetCollections =
    Array.isArray(options.collections) && options.collections.length > 0
      ? options.collections.filter((c) => allowedSet.has(c))
      : [...MIGRATABLE_COLLECTIONS];

  let docsChecked = 0;
  let docsUpdated = 0;
  let totalReplacements = 0;
  const updatedDocs: Array<{ collection: string; id: string; replacements: number }> = [];

  for (const col of targetCollections) {
    const snap = await db.collection(col).get();
    for (const docSnap of snap.docs) {
      docsChecked++;
      const data = docSnap.data() || {};
      const res = replaceUrlsRecursively(data, safeEntries);
      if (res.replacements > 0) {
        docsUpdated++;
        totalReplacements += res.replacements;
        updatedDocs.push({ collection: col, id: docSnap.id, replacements: res.replacements });
        if (!options.dryRun) {
          await db.collection(col).doc(docSnap.id).set(res.next as Record<string, any>);
        }
      }
    }
  }

  return {
    docsChecked,
    docsUpdated,
    totalReplacements,
    dryRun: Boolean(options.dryRun),
    updatedDocs,
  };
}

/**
 * Helper to extract any HTTPS image URLs from pasted text or JSON.
 */
export function extractCandidateUrlsFromText(text: string): string[] {
  const found = new Set<string>();
  const matches = text.match(GENERIC_HTTPS_IMAGE_REGEX) || [];
  for (const raw of matches) {
    const cleaned = cleanMatchedUrl(raw);
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:' && !isPrivateOrBlockedHost(parsed.hostname)) {
        found.add(cleaned);
      }
    } catch {
      // ignore invalid
    }
  }
  const internalMatches = text.match(INTERNAL_REF_REGEX) || [];
  for (const m of internalMatches) found.add(cleanMatchedUrl(m));
  return Array.from(found);
}
