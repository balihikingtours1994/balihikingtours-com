import { db, collection, addDoc, doc, getDoc, serverTimestamp } from './convexDb';
import { auth } from './convexAuth';

export type ImageUploadProfile = 'hero' | 'gallery' | 'itinerary' | 'logo' | 'avatar' | 'general';

export interface R2UploadResult {
  url: string;
  originalSizeKb: number;
  compressedSizeKb: number;
  percentSaved: number;
  width: number;
  height: number;
  storageBackend: 'cloudinary' | 'd1-db' | 'cloudflare-r2' | 'convex-db';
}

export type SupabaseUploadResult = R2UploadResult;
export type FirebaseUploadResult = R2UploadResult;
export type CloudinaryUploadResult = R2UploadResult;

interface CompressionConfig {
  maxWidth: number;
  maxHeight: number;
  initialQuality: number;
  maxDbBytes: number;
  folder: string;
}

const PROFILE_CONFIGS: Record<ImageUploadProfile, CompressionConfig> = {
  hero: {
    maxWidth: 1920,
    maxHeight: 1280,
    initialQuality: 0.88,
    maxDbBytes: 620_000,
    folder: 'hero',
  },
  gallery: {
    maxWidth: 1600,
    maxHeight: 1200,
    initialQuality: 0.86,
    maxDbBytes: 560_000,
    folder: 'tours',
  },
  itinerary: {
    maxWidth: 1280,
    maxHeight: 960,
    initialQuality: 0.84,
    maxDbBytes: 450_000,
    folder: 'itineraries',
  },
  logo: {
    maxWidth: 800,
    maxHeight: 400,
    initialQuality: 0.9,
    maxDbBytes: 280_000,
    folder: 'branding',
  },
  avatar: {
    maxWidth: 500,
    maxHeight: 500,
    initialQuality: 0.84,
    maxDbBytes: 200_000,
    folder: 'avatars',
  },
  general: {
    maxWidth: 1600,
    maxHeight: 1200,
    initialQuality: 0.86,
    maxDbBytes: 540_000,
    folder: 'media',
  },
};

const mediaCache = new Map<string, string>();
const inFlightResolutions = new Map<string, Promise<string>>();

const MEDIA_DB_NAME = 'balitrava_media_cache_v1';
const MEDIA_STORE_NAME = 'uploads';
let mediaDbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  if (mediaDbPromise) return mediaDbPromise;
  mediaDbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(MEDIA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(MEDIA_STORE_NAME)) {
          database.createObjectStore(MEDIA_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return mediaDbPromise;
}

async function readPersistentMedia(key: string): Promise<string | null> {
  const database = await openMediaCacheDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(MEDIA_STORE_NAME, 'readonly');
      const req = tx.objectStore(MEDIA_STORE_NAME).get(key);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writePersistentMedia(key: string, value: string): Promise<void> {
  const database = await openMediaCacheDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(MEDIA_STORE_NAME, 'readwrite');
      tx.objectStore(MEDIA_STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isConvexMediaRef(url?: string | null): boolean {
  return (
    typeof url === 'string' &&
    (url.startsWith('d1://uploads/') ||
      url.startsWith('convex://uploads/') ||
      url.startsWith('supabase://uploads/') ||
      url.startsWith('firestore://uploads/'))
  );
}

export const isSupabaseMediaRef = isConvexMediaRef;
export const isFirestoreMediaRef = isConvexMediaRef;

export async function resolveConvexMediaUrl(url?: string | null): Promise<string> {
  if (!url) return '';
  if (!isConvexMediaRef(url)) return url;

  const cached = mediaCache.get(url);
  if (cached) return cached;

  const existingPromise = inFlightResolutions.get(url);
  if (existingPromise) return existingPromise;

  const uploadId = url
    .replace('d1://uploads/', '')
    .replace('convex://uploads/', '')
    .replace('supabase://uploads/', '')
    .replace('firestore://uploads/', '')
    .trim();
  if (!uploadId) return '';

  const promise = (async () => {
    try {
      const persisted = await readPersistentMedia(url);
      if (persisted) {
        mediaCache.set(url, persisted);
        return persisted;
      }

      const snap = await getDoc(doc(db, 'uploads', uploadId));
      if (snap.exists()) {
        const data = snap.data();
        const resolved = (data?.dataUrl || data?.url || '') as string;
        if (resolved) {
          mediaCache.set(url, resolved);
          void writePersistentMedia(url, resolved);
          return resolved;
        }
      }
      return '';
    } catch (err) {
      console.error('[R2Media] Failed to resolve media ref:', uploadId, err);
      return '';
    } finally {
      inFlightResolutions.delete(url);
    }
  })();

  inFlightResolutions.set(url, promise);
  return promise;
}

export const resolveSupabaseMediaUrl = resolveConvexMediaUrl;
export const resolveFirebaseMediaUrl = resolveConvexMediaUrl;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read compressed image data.'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export async function compressImageToWebP(
  file: File,
  profile: ImageUploadProfile = 'general'
): Promise<{
  blob: Blob;
  file: File;
  width: number;
  height: number;
  originalSizeKb: number;
  compressedSizeKb: number;
  percentSaved: number;
}> {
  const cfg = PROFILE_CONFIGS[profile] || PROFILE_CONFIGS.general;
  const originalSizeKb = Math.max(1, Number((file.size / 1024).toFixed(1)));

  if (
    typeof window === 'undefined' ||
    !window.HTMLCanvasElement ||
    !file.type.startsWith('image/') ||
    file.type === 'image/svg+xml'
  ) {
    return {
      blob: file,
      file,
      width: 0,
      height: 0,
      originalSizeKb,
      compressedSizeKb: originalSizeKb,
      percentSaved: 0,
    };
  }

  let img: HTMLImageElement;
  try {
    const dataUrl = await blobToDataUrl(file);
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Browser could not decode image for client compression.'));
      image.src = dataUrl;
    });
  } catch (decodeErr) {
    console.warn('[R2Media] Client-side decode skipped, uploading original file directly:', decodeErr);
    return {
      blob: file,
      file,
      width: 0,
      height: 0,
      originalSizeKb,
      compressedSizeKb: originalSizeKb,
      percentSaved: 0,
    };
  }

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > cfg.maxWidth) {
    height = Math.max(1, Math.round((height * cfg.maxWidth) / width));
    width = cfg.maxWidth;
  }
  if (height > cfg.maxHeight) {
    width = Math.max(1, Math.round((width * cfg.maxHeight) / height));
    height = cfg.maxHeight;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      blob: file,
      file,
      width,
      height,
      originalSizeKb,
      compressedSizeKb: originalSizeKb,
      percentSaved: 0,
    };
  }

  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  let quality = cfg.initialQuality;
  // Brand logos & favicons MUST remain crisp transparent PNG (not WebP),
  // because Gmail's image proxy flattens WebP alpha transparency to solid black
  // and Outlook desktop does not render WebP images.
  let targetMime = profile === 'logo' ? 'image/png' : 'image/webp';
  let blob = await canvasToBlob(canvas, targetMime, quality);

  if (profile !== 'logo' && (!blob || blob.type !== 'image/webp')) {
    targetMime = 'image/jpeg';
    const jpegCanvas = document.createElement('canvas');
    jpegCanvas.width = width;
    jpegCanvas.height = height;
    const jpegCtx = jpegCanvas.getContext('2d');
    if (jpegCtx) {
      jpegCtx.fillStyle = '#FFFFFF';
      jpegCtx.fillRect(0, 0, width, height);
      jpegCtx.imageSmoothingEnabled = true;
      jpegCtx.imageSmoothingQuality = 'high';
      jpegCtx.drawImage(img, 0, 0, width, height);
      blob = await canvasToBlob(jpegCanvas, targetMime, quality);
    } else {
      blob = await canvasToBlob(canvas, targetMime, quality);
    }
  }

  while (blob && blob.size > cfg.maxDbBytes && quality > 0.62) {
    quality = Number((quality - 0.06).toFixed(2));
    const smaller = await canvasToBlob(canvas, targetMime, quality);
    if (!smaller || smaller.size >= blob.size) break;
    blob = smaller;
  }

  if (blob && blob.size > cfg.maxDbBytes && width > 1200) {
    const scale = 0.82;
    width = Math.round(width * scale);
    height = Math.round(height * scale);
    canvas.width = width;
    canvas.height = height;
    const resizedCtx = canvas.getContext('2d');
    if (resizedCtx) {
      if (targetMime === 'image/jpeg') {
        resizedCtx.fillStyle = '#FFFFFF';
        resizedCtx.fillRect(0, 0, width, height);
      }
      resizedCtx.imageSmoothingEnabled = true;
      resizedCtx.imageSmoothingQuality = 'high';
      resizedCtx.drawImage(img, 0, 0, width, height);
      const smaller = await canvasToBlob(canvas, targetMime, 0.8);
      if (smaller) blob = smaller;
    }
  }

  const finalBlob =
    blob && (blob.size < file.size || file.size > cfg.maxDbBytes)
      ? blob
      : blob || file;
  const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const ext =
    finalBlob.type === 'image/webp'
      ? 'webp'
      : finalBlob.type === 'image/jpeg'
      ? 'jpg'
      : 'png';
  const optimizedFile = new File([finalBlob], `${baseName}_compressed.${ext}`, {
    type: finalBlob.type || targetMime,
    lastModified: Date.now(),
  });

  const compressedSizeKb = Math.max(1, Number((optimizedFile.size / 1024).toFixed(1)));
  const percentSaved = Math.max(0, Math.round((1 - optimizedFile.size / Math.max(1, file.size)) * 100));

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('image-optimized', {
        detail: {
          originalName: file.name,
          optimizedName: optimizedFile.name,
          originalSizeKb,
          optimizedSizeKb: compressedSizeKb,
          percentSaved,
          width,
          height,
        },
      })
    );
  }

  return {
    blob: finalBlob,
    file: optimizedFile,
    width,
    height,
    originalSizeKb,
    compressedSizeKb,
    percentSaved,
  };
}

async function ensureHighResDataUrl(
  rawDataUrl: string,
  maxChars = 880_000,
  targetMaxWidth = 1600,
  preserveAlphaPng = false
): Promise<{ dataUrl: string; width: number; height: number; contentType: string }> {
  if (typeof window === 'undefined' || !window.HTMLCanvasElement) {
    return { dataUrl: rawDataUrl, width: 0, height: 0, contentType: preserveAlphaPng ? 'image/png' : 'image/webp' };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode image for optimization.'));
    image.src = rawDataUrl;
  });

  let width = img.naturalWidth || img.width || 1280;
  let height = img.naturalHeight || img.height || 960;

  if (width > targetMaxWidth) {
    height = Math.max(1, Math.round((height * targetMaxWidth) / width));
    width = targetMaxWidth;
  }

  const isPng = rawDataUrl.startsWith('data:image/png');
  if (rawDataUrl.length <= maxChars && (!isPng || preserveAlphaPng)) {
    const match = rawDataUrl.match(/^data:([^;]+);/);
    return {
      dataUrl: rawDataUrl,
      width,
      height,
      contentType: match?.[1] || (preserveAlphaPng ? 'image/png' : 'image/webp'),
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: rawDataUrl, width, height, contentType: 'image/jpeg' };
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  let mime = 'image/webp';
  let quality = 0.85;
  let blob = await canvasToBlob(canvas, mime, quality);
  if (!blob || blob.type !== 'image/webp') {
    mime = 'image/jpeg';
    blob = await canvasToBlob(canvas, mime, quality);
  }

  let resultUrl = blob ? await blobToDataUrl(blob) : rawDataUrl;
  while (resultUrl.length > maxChars && quality > 0.6) {
    quality = Number((quality - 0.08).toFixed(2));
    const nextBlob = await canvasToBlob(canvas, mime, quality);
    if (!nextBlob) break;
    const nextUrl = await blobToDataUrl(nextBlob);
    if (nextUrl.length >= resultUrl.length) break;
    resultUrl = nextUrl;
  }

  return {
    dataUrl: resultUrl,
    width,
    height,
    contentType: mime,
  };
}

export interface UploadedMediaRecord {
  url: string;
  name: string;
  profile: ImageUploadProfile;
  storageBackend: 'cloudinary' | 'd1-db' | 'cloudflare-r2' | 'convex-db';
  createdAtMs: number;
}

const recentUploadedMedia: UploadedMediaRecord[] = [];

export function getRecentUploadedMedia(): UploadedMediaRecord[] {
  return [...recentUploadedMedia];
}

async function registerUploadedMediaInGallery(params: {
  url: string;
  name: string;
  profile: ImageUploadProfile;
  storageBackend: 'cloudinary' | 'd1-db' | 'cloudflare-r2' | 'convex-db';
  width?: number;
  height?: number;
  originalSizeKb?: number;
  compressedSizeKb?: number;
  skipDbWrite?: boolean;
}): Promise<void> {
  const cleanUrl = String(params.url || '').trim();
  if (!cleanUrl || cleanUrl.startsWith('data:image/')) return;

  const cleanName = (params.name || `image_${Date.now()}`).slice(0, 200);
  const now = Date.now();

  const existingIdx = recentUploadedMedia.findIndex((item) => item.url === cleanUrl);
  if (existingIdx !== -1) {
    recentUploadedMedia.splice(existingIdx, 1);
  }
  recentUploadedMedia.unshift({
    url: cleanUrl,
    name: cleanName,
    profile: params.profile,
    storageBackend: params.storageBackend,
    createdAtMs: now,
  });
  if (recentUploadedMedia.length > 200) {
    recentUploadedMedia.length = 200;
  }

  if (params.skipDbWrite) return;

  try {
    await addDoc(collection(db, 'uploads'), {
      url: cleanUrl,
      name: cleanName,
      profile: params.profile,
      storageBackend: params.storageBackend,
      width: params.width || 0,
      height: params.height || 0,
      originalSizeKb: params.originalSizeKb || 0,
      compressedSizeKb: params.compressedSizeKb || 0,
      uploadedBy: auth.currentUser?.uid || 'anonymous',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[Media] Could not index uploaded image in gallery:', err);
  }
}

async function uploadBlobToR2Api(
  blob: Blob | File,
  filename: string,
  folder: string
): Promise<{ url: string; backend: 'cloudinary' | 'd1-db' | 'cloudflare-r2' | 'convex-db' } | null> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';

  const formData = new FormData();
  formData.append('image', blob, filename);
  formData.append('folder', folder);

  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch('/api/upload', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: formData,
  });

  const payload = await response.json().catch(() => ({}));
  if (response.ok && payload?.url) {
    const backend: 'cloudinary' | 'd1-db' | 'cloudflare-r2' | 'convex-db' =
      payload.backend === 'cloudinary'
        ? 'cloudinary'
        : payload.backend === 'cloudflare-r2'
        ? 'cloudflare-r2'
        : 'd1-db';
    return {
      url: String(payload.url),
      backend,
    };
  }

  throw new Error(payload?.error || `Cloudinary upload failed (${response.status})`);
}

export async function offloadInlineDataUrlToR2(
  url: string,
  nameHint = 'tour_media',
  profile: ImageUploadProfile = 'gallery'
): Promise<string> {
  if (!url || !url.startsWith('data:image/')) {
    return url;
  }

  try {
    const optimized = await ensureHighResDataUrl(url, 880_000, 1600);
    const compressedSizeKb = Math.max(1, Math.round((optimized.dataUrl.length * 0.75) / 1024));
    const cfg = PROFILE_CONFIGS[profile] || PROFILE_CONFIGS.general;
    const ext = optimized.contentType === 'image/webp' ? 'webp' : 'jpg';
    const fileName = `${nameHint}_${Date.now()}.${ext}`;
    const res = await fetch(optimized.dataUrl);
    const blob = await res.blob();

    // 1. Primary: Cloudflare R2 via authenticated `/api/upload`
    try {
      const r2Res = await uploadBlobToR2Api(blob, fileName, cfg.folder);
      if (r2Res?.url) {
        void registerUploadedMediaInGallery({
          url: r2Res.url,
          name: fileName,
          profile,
          storageBackend: r2Res.backend,
          width: optimized.width,
          height: optimized.height,
          originalSizeKb: compressedSizeKb,
          compressedSizeKb,
        });
        return r2Res.url;
      }
    } catch (r2Err) {
      console.warn('[R2Media] Direct R2 offload skipped, falling back to Convex uploads:', r2Err);
    }

    // 2. Fallback: Convex `uploads` collection
    const docRef = await addDoc(collection(db, 'uploads'), {
      name: fileName.slice(0, 200),
      profile,
      contentType: optimized.contentType,
      dataUrl: optimized.dataUrl,
      width: optimized.width,
      height: optimized.height,
      originalSizeKb: compressedSizeKb,
      compressedSizeKb,
      uploadedBy: auth.currentUser?.uid || 'anonymous',
      createdAt: serverTimestamp(),
    });

    const mediaRef = `d1://uploads/${docRef.id}`;
    mediaCache.set(mediaRef, optimized.dataUrl);
    void writePersistentMedia(mediaRef, optimized.dataUrl);
    void registerUploadedMediaInGallery({
      url: mediaRef,
      name: fileName,
      profile,
      storageBackend: 'd1-db',
      skipDbWrite: true,
    });
    return mediaRef;
  } catch (err) {
    console.warn('[R2Media] Failed to offload inline dataUrl:', err);
    return url;
  }
}

export const offloadInlineDataUrlToSupabase = offloadInlineDataUrlToR2;
export const offloadInlineDataUrlToFirestore = offloadInlineDataUrlToR2;

/**
 * Compresses an image client-side into WebP and uploads to Cloudflare R2
 * (via `/api/upload`), indexing every uploaded image into the shared Convex `uploads` library.
 */
export async function uploadImageToR2(
  file: File,
  profile: ImageUploadProfile = 'general'
): Promise<R2UploadResult> {
  const cfg = PROFILE_CONFIGS[profile] || PROFILE_CONFIGS.general;
  const compressed = await compressImageToWebP(file, profile);
  const displayName = (file.name || compressed.file.name || `upload_${Date.now()}`).slice(0, 200);
  const safeName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${compressed.file.name}`;

  // 1. Primary path: Cloudflare R2 via authenticated `/api/upload`
  try {
    const r2Result = await uploadBlobToR2Api(compressed.file, safeName, cfg.folder);
    if (r2Result?.url) {
      await registerUploadedMediaInGallery({
        url: r2Result.url,
        name: displayName,
        profile,
        storageBackend: r2Result.backend,
        width: compressed.width,
        height: compressed.height,
        originalSizeKb: compressed.originalSizeKb,
        compressedSizeKb: compressed.compressedSizeKb,
      });
      return {
        url: r2Result.url,
        originalSizeKb: compressed.originalSizeKb,
        compressedSizeKb: compressed.compressedSizeKb,
        percentSaved: compressed.percentSaved,
        width: compressed.width,
        height: compressed.height,
        storageBackend: r2Result.backend,
      };
    }
  } catch (r2Error) {
    console.warn('[R2Media] Cloudflare R2 upload failed, falling back to Convex uploads:', r2Error);
  }

  // 2. Fallback path: Convex `uploads` collection
  const rawDataUrl = await blobToDataUrl(compressed.blob);
  const hiRes = await ensureHighResDataUrl(rawDataUrl, 880_000, cfg.maxWidth, profile === 'logo');
  const finalDataUrl = hiRes.dataUrl;
  const finalWidth = hiRes.width || compressed.width;
  const finalHeight = hiRes.height || compressed.height;
  const finalSizeKb = Math.max(1, Math.round((finalDataUrl.length * 0.75) / 1024));

  try {
    const docRef = await addDoc(collection(db, 'uploads'), {
      name: displayName,
      profile,
      contentType: hiRes.contentType || compressed.file.type || 'image/webp',
      dataUrl: finalDataUrl,
      width: finalWidth,
      height: finalHeight,
      originalSizeKb: compressed.originalSizeKb,
      compressedSizeKb: finalSizeKb,
      uploadedBy: auth.currentUser?.uid || 'anonymous',
      createdAt: serverTimestamp(),
    });

    const mediaRef = `d1://uploads/${docRef.id}`;
    mediaCache.set(mediaRef, finalDataUrl);
    void writePersistentMedia(mediaRef, finalDataUrl);
    void registerUploadedMediaInGallery({
      url: mediaRef,
      name: displayName,
      profile,
      storageBackend: 'd1-db',
      skipDbWrite: true,
    });

    return {
      url: mediaRef,
      originalSizeKb: compressed.originalSizeKb,
      compressedSizeKb: finalSizeKb,
      percentSaved: compressed.percentSaved,
      width: finalWidth,
      height: finalHeight,
      storageBackend: 'd1-db',
    };
  } catch (err) {
    console.warn('[Media] D1 uploads fallback failed, returning compressed inline dataUrl:', err);
    const fallbackHiRes = await ensureHighResDataUrl(finalDataUrl, 360_000, 1280);
    return {
      url: fallbackHiRes.dataUrl,
      originalSizeKb: compressed.originalSizeKb,
      compressedSizeKb: Math.max(1, Math.round((fallbackHiRes.dataUrl.length * 0.75) / 1024)),
      percentSaved: compressed.percentSaved,
      width: fallbackHiRes.width || finalWidth,
      height: fallbackHiRes.height || finalHeight,
      storageBackend: 'd1-db',
    };
  }
}

export const uploadImageToSupabase = uploadImageToR2;
export const uploadImageToFirebase = uploadImageToR2;
export const uploadImageToCloudinary = uploadImageToR2;

/**
 * Returns true if a logo URL is WebP, SVG, inline data URL, or internal media ref
 * that email clients (especially Gmail's image proxy) either drop or flatten with a black background.
 */
export function isEmailUnsafeLogoUrl(url?: string | null): boolean {
  const clean = String(url || '').trim().toLowerCase();
  if (!clean) return false;
  if (
    clean.startsWith('data:') ||
    clean.startsWith('d1://') ||
    clean.startsWith('convex://') ||
    clean.startsWith('supabase://') ||
    clean.startsWith('firestore://')
  ) {
    return true;
  }
  const pathOnly = clean.split('?')[0].split('#')[0];
  if (pathOnly.endsWith('.webp') || pathOnly.endsWith('.svg') || pathOnly.endsWith('.avif')) {
    return true;
  }
  return false;
}

/**
 * Converts any browser-readable brand logo (such as a transparent WebP already stored in R2)
 * into a crisp, lossless transparent PNG and uploads it to R2 (`branding` folder) so
 * Gmail, Apple Mail, and Outlook render it cleanly with zero black background box.
 */
export async function ensureEmailSafeLogoPng(sourceLogoUrl?: string | null): Promise<string | null> {
  const raw = String(sourceLogoUrl || '').trim();
  if (!raw || typeof window === 'undefined' || !window.HTMLCanvasElement) return null;

  if (!isEmailUnsafeLogoUrl(raw)) {
    return raw;
  }

  try {
    const resolvedSrc = isConvexMediaRef(raw) ? await resolveConvexMediaUrl(raw) : raw;
    if (!resolvedSrc) return null;

    // Fetch via same-origin or CORS when possible to avoid canvas tainting
    let objectUrl: string | null = null;
    let imgSrc = resolvedSrc;
    if (!resolvedSrc.startsWith('data:')) {
      try {
        const res = await fetch(resolvedSrc, { mode: 'cors', credentials: 'same-origin' });
        if (res.ok) {
          const fetchedBlob = await res.blob();
          objectUrl = URL.createObjectURL(fetchedBlob);
          imgSrc = objectUrl;
        }
      } catch {
        // Fall back to direct Image load with crossOrigin='anonymous'
      }
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      if (!imgSrc.startsWith('blob:') && !imgSrc.startsWith('data:')) {
        image.crossOrigin = 'anonymous';
      }
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not decode brand logo for email PNG conversion.'));
      image.src = imgSrc;
    }).finally(() => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });

    const naturalW = img.naturalWidth || img.width || 320;
    const naturalH = img.naturalHeight || img.height || 100;
    // Render crisp retina-ready dimensions for email headers (displayed at ~44-52px height)
    const maxW = 600;
    const maxH = 220;
    const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Keep transparent alpha channel cleanly intact on lossless PNG
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await canvasToBlob(canvas, 'image/png', 1);
    if (!pngBlob) return null;

    const pngFileName = `brand_logo_email_${Date.now()}.png`;
    const pngFile = new File([pngBlob], pngFileName, {
      type: 'image/png',
      lastModified: Date.now(),
    });

    const uploaded = await uploadBlobToR2Api(pngFile, pngFileName, 'branding');
    if (uploaded?.url) {
      return uploaded.url;
    }
    return null;
  } catch (err) {
    console.warn('[R2Media] Email-safe PNG logo conversion skipped:', err);
    return null;
  }
}

export function countTourInlineImages(tour: Record<string, any> | null | undefined): {
  inlineCount: number;
  inlineBytes: number;
} {
  if (!tour) return { inlineCount: 0, inlineBytes: 0 };
  let inlineCount = 0;
  let inlineBytes = 0;

  const checkStr = (s: unknown) => {
    if (typeof s === 'string' && s.startsWith('data:image/')) {
      inlineCount += 1;
      inlineBytes += s.length;
    }
  };

  checkStr(tour.featuredImage);
  if (Array.isArray(tour.gallery)) {
    tour.gallery.forEach(checkStr);
  }
  if (Array.isArray(tour.whatToExpect)) {
    tour.whatToExpect.forEach((item: any) => checkStr(item?.image));
  }
  if (Array.isArray(tour.itinerary)) {
    tour.itinerary.forEach((step: any) => checkStr(step?.image));
  }
  if (Array.isArray(tour.packages)) {
    tour.packages.forEach((pkg: any) => {
      if (Array.isArray(pkg?.itinerary)) {
        pkg.itinerary.forEach((step: any) => checkStr(step?.image));
      }
    });
  }

  return { inlineCount, inlineBytes };
}

export async function offloadTourPayloadInlineMedia<T extends Record<string, any>>(
  tour: T
): Promise<{ cleanedPayload: T; offloadedCount: number }> {
  const { cleanedPayload: _dropSelf, offloadedCount: _dropCount, ...rest } = tour as Record<string, any>;
  const cloned: Record<string, any> = { ...rest };
  let offloadedCount = 0;
  const slugHint = String(cloned.slug || cloned.title || 'tour')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 40);

  if (typeof cloned.featuredImage === 'string' && cloned.featuredImage.startsWith('data:image/')) {
    cloned.featuredImage = await offloadInlineDataUrlToR2(
      cloned.featuredImage,
      `${slugHint}_featured`,
      'hero'
    );
    offloadedCount += 1;
  }

  if (Array.isArray(cloned.gallery)) {
    const nextGallery: string[] = [];
    for (let i = 0; i < cloned.gallery.length; i++) {
      const img = cloned.gallery[i];
      if (typeof img === 'string' && img.startsWith('data:image/')) {
        nextGallery.push(
          await offloadInlineDataUrlToR2(img, `${slugHint}_gallery_${i + 1}`, 'gallery')
        );
        offloadedCount += 1;
      } else {
        nextGallery.push(img);
      }
    }
    cloned.gallery = nextGallery;
  }

  if (Array.isArray(cloned.whatToExpect)) {
    const nextWte = [];
    for (let i = 0; i < cloned.whatToExpect.length; i++) {
      const item = cloned.whatToExpect[i];
      if (item && typeof item.image === 'string' && item.image.startsWith('data:image/')) {
        const refUrl = await offloadInlineDataUrlToR2(
          item.image,
          `${slugHint}_wte_${i + 1}`,
          'gallery'
        );
        nextWte.push({ ...item, image: refUrl });
        offloadedCount += 1;
      } else {
        nextWte.push(item);
      }
    }
    cloned.whatToExpect = nextWte;
  }

  if (Array.isArray(cloned.itinerary)) {
    const nextItin = [];
    for (let i = 0; i < cloned.itinerary.length; i++) {
      const step = cloned.itinerary[i];
      if (step && typeof step.image === 'string' && step.image.startsWith('data:image/')) {
        const refUrl = await offloadInlineDataUrlToR2(
          step.image,
          `${slugHint}_itin_${i + 1}`,
          'itinerary'
        );
        nextItin.push({ ...step, image: refUrl });
        offloadedCount += 1;
      } else {
        nextItin.push(step);
      }
    }
    cloned.itinerary = nextItin;
  }

  if (Array.isArray(cloned.packages)) {
    const nextPkgs = [];
    for (let pIdx = 0; pIdx < cloned.packages.length; pIdx++) {
      const pkg = cloned.packages[pIdx];
      if (pkg && Array.isArray(pkg.itinerary)) {
        const nextPkgItin = [];
        for (let sIdx = 0; sIdx < pkg.itinerary.length; sIdx++) {
          const step = pkg.itinerary[sIdx];
          if (step && typeof step.image === 'string' && step.image.startsWith('data:image/')) {
            const refUrl = await offloadInlineDataUrlToR2(
              step.image,
              `${slugHint}_pkg${pIdx + 1}_step${sIdx + 1}`,
              'itinerary'
            );
            nextPkgItin.push({ ...step, image: refUrl });
            offloadedCount += 1;
          } else {
            nextPkgItin.push(step);
          }
        }
        nextPkgs.push({ ...pkg, itinerary: nextPkgItin });
      } else {
        nextPkgs.push(pkg);
      }
    }
    cloned.packages = nextPkgs;
  }

  return { cleanedPayload: cloned as T, offloadedCount };
}

export async function uploadImage(
  file: File,
  profile: ImageUploadProfile = 'general'
): Promise<string> {
  const result = await uploadImageToR2(file, profile);
  return result.url;
}

export async function uploadImageWithMeta(
  file: File,
  profile: ImageUploadProfile = 'general'
): Promise<R2UploadResult> {
  return uploadImageToR2(file, profile);
}
