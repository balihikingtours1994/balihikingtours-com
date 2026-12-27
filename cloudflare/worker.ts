import { Type } from '@google/genai';
import {
  getAdminDb,
  isConvexServerConfigured,
  isD1ServerConfigured,
  mintShortLivedSessionToken,
  mintShortLivedSessionTokenDetailed,
  safeVerifyIdToken,
  signOutSessionInConvex,
  verifyAdmin,
  verifySessionDetails,
  type ConvexServerEnv,
} from '../src/services/convexAdmin';
import {
  d1DeleteDoc,
  d1GetDoc,
  d1QueryDocs,
  d1SignIn,
  d1SignUp,
  d1UpdateProfile,
  d1UpsertDoc,
  D1AuthError,
} from '../src/services/d1Engine';
import {
  bootstrapInitialSuperadminInConvex,
  hasAnySuperadminInConvex,
  hasConvexAdminAccess,
  provisionConvexUser,
  timingSafeSecretMatch,
  verifySuperAdmin,
  type ManagedUserRole,
} from '../src/services/convexSuperadmin';
import {
  getFromR2,
  isR2Configured,
  uploadToR2,
  type R2EnvConfig,
} from '../src/services/r2Storage';
import {
  getCloudinaryCloudName,
  getCloudinaryDefaultFolder,
  isCloudinaryConfigured,
  uploadBytesToCloudinary,
  type CloudinaryEnvConfig,
} from '../src/services/cloudinaryStorage';
import {
  getCloudinaryMigrationStatus,
  importJsonBatchToCloudinary,
  rewriteD1ImageUrls,
  scanImagesForCloudinaryMigration,
  testCloudinaryMigrationConnection,
  transferUrlsToNewCloudinary,
} from '../src/services/cloudinaryMigrationService';
import {
  callAiText,
  callStructuredAiJson,
  getAiProvidersStatus,
  getGeminiServerClient,
  sanitizeGeminiModel,
  testAiProviderConnection,
} from '../src/services/aiProviderEngine';
import { sanitizeRichHtmlServerSafe } from '../src/lib/htmlSanitizer';
import {
  detectRasterImageMime,
  isPrivateOrBlockedHost,
  MAX_IMAGE_PROXY_BYTES,
  normalizeSafeImageMime,
  readResponseBytesWithLimit,
  SAFE_UPLOAD_ID_REGEX,
  SANDBOX_MEDIA_CSP,
  verifyPublicHostViaDoh,
} from '../src/lib/mediaSecurity';
import {
  normalizeItineraryRequest,
  buildItineraryPrompt,
  normalizeItineraryResponse,
} from '../src/services/itineraryGeneratorHelper';
import { buildSafeTripPlanEmail } from '../src/services/tripPlanEmailBuilder';
import {
  formatFromAddress,
  resolveEmailConfig,
} from '../src/services/email/recipientResolver';
import { renderBookingEmail } from '../src/services/email/bookingEmailRenderer';
import { logEmailAttempt } from '../src/services/email/dbLogger';
import {
  emailBaseTemplate,
} from '../src/services/emailTemplates';
import { isAiProviderId } from '../src/lib/aiProviders';
import {
  generateEnhancedTourJson,
  generateTourJsonFromDocument,
  generateTourJsonFromUrl,
  getAiProviderStatus,
  suggestTourDraft,
} from '../src/services/tourJsonGeneratorHandler';
import { generateBulkReviews } from '../src/services/bulkReviewGeneratorHandler';
import {
  generateBulkBlogs,
  loadExistingBlogSummaries,
  suggestFreshBlogTopics,
} from '../src/services/bulkBlogGeneratorHandler';
import { handleChatbotRequest } from '../src/services/chatbotHandler';
import {
  buildCorsHeaders,
  checkRateLimit,
  createRequestId,
  fetchCachedCurrencyRates,
  getSystemHealthSnapshot,
  hasUnsafeKeys,
  isValidEmail,
  logStructured,
  rateLimitHeaders,
  recordMonitoredError,
  resolveCorsOrigin,
  shouldSkipRateLimit,
  SITEMAP_XML_CACHE,
  validateBackupPayload,
} from '../src/services/productionGuards';
import {
  HOME_BOOTSTRAP_CACHE,
  SETTINGS_BOOTSTRAP_CACHE,
  injectBootstrapIntoHtml,
  pruneTourForBootstrap,
} from '../src/services/ssrBootstrap';
import {
  AGENT_CATALOG_CACHE,
  buildArdManifest,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublicAiCatalogJson,
  buildRobotsTxt,
  loadAgentCatalogSnapshot,
} from '../src/services/agentDiscovery';
import { resolveRouteSeo } from '../src/services/seoResolver';
import {
  capturePayPalOrderServer,
  CheckoutServiceError,
  createPayPalOrderServer,
  createVerifiedBookingServer,
  getBookingVoucherServer,
  testPayPalConnectionServer,
  trackBookingServer,
  validateCouponServer,
} from '../src/services/bookingCheckoutService';

export interface WorkerEnv extends ConvexServerEnv, CloudinaryEnvConfig, R2EnvConfig {
  ASSETS: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  };
  SUPERADMIN_SETUP_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  CURRENCY_API_KEY?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  MAILJET_API_KEY?: string;
  MAILJET_API_SECRET?: string;
  MJ_APIKEY_PUBLIC?: string;
  MJ_APIKEY_PRIVATE?: string;
  SENDER_EMAIL?: string;
  SENDER_NAME?: string;
  ADMIN_EMAIL?: string;
  DEFAULT_EMAIL_PROVIDER?: string;
  APP_ENV?: string;
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  GEMINI_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_MODEL?: string;
  MISTRAL_API_KEY?: string;
  MISTRAL_MODEL?: string;
  XAI_API_KEY?: string;
  XAI_MODEL?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_SANDBOX_CLIENT_ID?: string;
  PAYPAL_SANDBOX_CLIENT_SECRET?: string;
}

const BACKUP_COLLECTIONS = [
  'tours',
  'bookings',
  'users',
  'coupons',
  'generalSettings',
  'communicationSettings',
  'inventory',
  'reviews',
  'partnerSettings',
  'payouts',
  'posts',
  'locationMeta',
  'categories',
  'pages',
  'urgencyPoints',
  'tourLabels',
  'tourTypes',
  'popups',
  'guides',
  'globalAddOns',
];

const SESSION_COOKIE_NAME = 'balitrava_session';
const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 14; // 14 days

const EDGE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'sha256-n8SeBQJ44hfg74Tld0Kj4U20RkgMfIj5ms8CC25yEBk=' https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://res.cloudinary.com https://*.paypal.com https://*.paypalobjects.com https://api.resend.com https://api.mailjet.com https://cloudflareinsights.com https://static.cloudflareinsights.com https://www.google-analytics.com https://region1.google-analytics.com",
  "frame-src 'self' https://*.paypal.com https://*.paypalobjects.com https://*.cardinalcommerce.com https://www.google.com https://maps.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.paypal.com",
  "frame-ancestors 'none'",
].join('; ');

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...(extraHeaders || {}),
    },
  });
}

function getCookie(request: Request, name: string): string {
  const cookieHeader = request.headers.get('cookie') || '';
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const raw = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return '';
}

function buildSessionCookie(token: string, isHttps: boolean): string {
  const encoded = encodeURIComponent(token);
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${SESSION_COOKIE_MAX_AGE}; HttpOnly${secureFlag}; SameSite=Lax`;
}

function buildClearCookie(isHttps: boolean): string {
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly${secureFlag}; SameSite=Lax`;
}

function getBearerToken(request: Request): string {
  const header = request.headers.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function getSessionToken(request: Request): string {
  return getBearerToken(request) || getCookie(request, SESSION_COOKIE_NAME);
}

function isCsrfSafe(request: Request, url: URL): boolean {
  // Requests carrying an explicit Bearer token are immune to ambient-cookie CSRF
  if (getBearerToken(request)) return true;
  // Custom header set by browser fetch/XHR cannot be forged cross-site without CORS preflight
  if (request.headers.get('x-requested-with')) return true;

  const expectedHosts = new Set<string>(
    [url.host]
      .filter((h): h is string => Boolean(h && h.trim()))
      .map((h) => h.trim().toLowerCase())
  );

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      return expectedHosts.has(parsed.host.toLowerCase());
    } catch {
      return false;
    }
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      const parsed = new URL(referer);
      return expectedHosts.has(parsed.host.toLowerCase());
    } catch {
      return false;
    }
  }

  return false;
}

function withSecurityHeaders(
  response: Response,
  isHttps: boolean,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers(response.headers);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      if (v && !headers.has(k)) {
        headers.set(k, v);
      }
    }
  }
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (!headers.has('Permissions-Policy')) {
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  }
  if (!headers.has('X-Frame-Options')) {
    headers.set('X-Frame-Options', 'DENY');
  }
  if (isHttps && !headers.has('Strict-Transport-Security')) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const contentType = (headers.get('content-type') || '').toLowerCase();
  if (!headers.has('Content-Security-Policy') && (contentType.includes('text/html') || contentType.includes('application/json'))) {
    headers.set('Content-Security-Policy', EDGE_CSP);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function escapeHtmlAttr(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function handleMediaGet(pathname: string, env: WorkerEnv): Promise<Response> {
  let rawKey = '';
  try {
    rawKey = decodeURIComponent(pathname.replace(/^\/api\/media\//, '')).trim();
  } catch {
    return new Response('Invalid media path encoding', { status: 400 });
  }
  if (!rawKey || rawKey.includes('..') || rawKey.includes('\0')) {
    return new Response('Invalid media key', { status: 400 });
  }
  const obj = await getFromR2(rawKey, env);
  if (!obj) {
    return new Response('Media object not found', { status: 404 });
  }
  const safeMime = normalizeSafeImageMime(obj.contentType) || detectRasterImageMime(obj.bytes);
  const headers: Record<string, string> = {
    'Content-Type': safeMime || 'application/octet-stream',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': SANDBOX_MEDIA_CSP,
  };
  if (!safeMime) {
    headers['Content-Disposition'] = 'attachment; filename="download.bin"';
  }
  if (obj.etag) headers['ETag'] = obj.etag;
  const copy = new Uint8Array(obj.bytes.byteLength);
  copy.set(obj.bytes);
  return new Response(copy.buffer, { status: 200, headers });
}

async function handleUploadPost(request: Request, url: URL, env: WorkerEnv): Promise<Response> {
  if (!isCsrfSafe(request, url)) {
    return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
  }
  const token = getSessionToken(request);
  if (!token) {
    return jsonResponse({ error: 'Authentication required to upload images.' }, 401);
  }
  try {
    await safeVerifyIdToken(token, env);
  } catch {
    return jsonResponse({ error: 'Invalid or expired session token.' }, 401);
  }

  const formData = await request.formData();
  const file = formData.get('image');
  if (!file || typeof file === 'string') {
    return jsonResponse({ error: 'No image file provided.' }, 400);
  }

  const uploadedFile = file as File;
  const declaredMime = normalizeSafeImageMime(uploadedFile.type);
  if (!declaredMime) {
    return jsonResponse(
      { error: 'Only raster image files (JPEG, PNG, WebP, GIF, AVIF) are allowed.' },
      400
    );
  }
  if (uploadedFile.size > 10 * 1024 * 1024) {
    return jsonResponse({ error: 'Image exceeds the 10MB maximum upload size.' }, 400);
  }

  const folderRaw = formData.get('folder');
  const folder = typeof folderRaw === 'string' && folderRaw.trim() ? folderRaw.trim() : 'uploads';
  const bytes = new Uint8Array(await uploadedFile.arrayBuffer());
  const detectedMime = detectRasterImageMime(bytes);
  if (!detectedMime) {
    return jsonResponse(
      { error: 'Invalid or unsupported image file signature. SVG and HTML uploads are not allowed.' },
      400
    );
  }

  // 1. Primary: Cloudinary signed upload (keeps all media on the configured Cloudinary account)
  if (isCloudinaryConfigured(env)) {
    try {
      const baseFolder = getCloudinaryDefaultFolder(env);
      const targetFolder = folder && folder !== 'uploads' ? `${baseFolder}/${folder}` : baseFolder;
      const uploaded = await uploadBytesToCloudinary({
        bytes,
        fileName: uploadedFile.name || 'image.webp',
        contentType: detectedMime,
        folder: targetFolder,
        uniqueFilename: true,
        overwrite: false,
        env,
      });
      return jsonResponse({
        success: true,
        url: uploaded.secureUrl,
        publicId: uploaded.publicId,
        cloudName: uploaded.cloudName,
        backend: 'cloudinary',
      });
    } catch (cloudErr: any) {
      console.warn('[Worker Upload] Cloudinary upload failed, attempting fallback:', cloudErr?.message || cloudErr);
    }
  }

  // 2. Optional legacy R2 fallback if bound
  if (isR2Configured(env)) {
    try {
      const uploaded = await uploadToR2({
        bytes,
        fileName: uploadedFile.name || 'image.webp',
        contentType: detectedMime,
        folder,
        env,
      });
      return jsonResponse({
        success: true,
        url: uploaded.url,
        key: uploaded.key,
        backend: 'cloudflare-r2',
      });
    } catch (r2Err: any) {
      console.warn('[Worker Upload] R2 fallback failed, attempting D1 uploads fallback:', r2Err?.message || r2Err);
    }
  }

  // 3. Small image fallback stored in Cloudflare D1 `uploads` table
  if (bytes.byteLength < 750_000 && isD1ServerConfigured(env)) {
    const db = getAdminDb(env);
    const ref = await db.collection('uploads').add({
      name: uploadedFile.name || 'image.webp',
      mimetype: detectedMime,
      contentType: detectedMime,
      base64: bytesToBase64(bytes),
      createdAt: new Date().toISOString(),
    });
    return jsonResponse({
      success: true,
      url: `/api/uploads/${ref.id}`,
      backend: 'd1-db',
    });
  }

  return jsonResponse(
    {
      error:
        'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET secrets on Cloudflare Workers/Pages.',
    },
    503
  );
}

async function handleFallbackUploadGet(id: string, env: WorkerEnv): Promise<Response> {
  if (!id || !SAFE_UPLOAD_ID_REGEX.test(id)) {
    return new Response('Invalid upload ID', { status: 400 });
  }
  const db = getAdminDb(env);
  const snap = await db.collection('uploads').doc(id).get();
  if (!snap.exists) return new Response('File not found', { status: 404 });
  const data = snap.data() || {};

  const buildSafeUploadResponse = (bytes: Uint8Array, rawMime?: string) => {
    const safeMime = detectRasterImageMime(bytes) || normalizeSafeImageMime(rawMime);
    const headers: Record<string, string> = {
      'Content-Type': safeMime || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': SANDBOX_MEDIA_CSP,
    };
    if (!safeMime) {
      headers['Content-Disposition'] = 'attachment; filename="download.bin"';
    }
    return new Response(bytes.buffer as ArrayBuffer, { status: 200, headers });
  };

  if (typeof data.base64 === 'string' && data.base64.length > 0) {
    const bytes = base64ToBytes(data.base64);
    return buildSafeUploadResponse(bytes, data.mimetype || data.contentType);
  }
  if (typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:')) {
    const match = data.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      const bytes = base64ToBytes(match[2]);
      return buildSafeUploadResponse(bytes, match[1] || data.contentType);
    }
  }
  return new Response('File data not found', { status: 404 });
}

async function handleImageProxy(urlObj: URL): Promise<Response> {
  const imageUrl = urlObj.searchParams.get('url') || '';
  if (!imageUrl) {
    return new Response('url query parameter is required', { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return new Response('Invalid URL', { status: 400 });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return new Response('Only http/https URLs are supported', { status: 400 });
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return new Response('Blocked destination host', { status: 403 });
  }
  const isPublicDest = await verifyPublicHostViaDoh(parsed.hostname);
  if (!isPublicDest) {
    return new Response('Blocked destination host', { status: 403 });
  }

  const upstream = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': 'Balitrava-Edge-Proxy/1.0',
      Referer: `${parsed.protocol}//${parsed.host}/`,
      Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9',
    },
    redirect: 'manual',
  });

  if (upstream.status >= 300 && upstream.status < 400) {
    return new Response('Upstream redirects are not allowed', { status: 403 });
  }
  if (!upstream.ok) {
    return new Response('Upstream image unavailable', { status: 502 });
  }

  const declaredMime = normalizeSafeImageMime(upstream.headers.get('content-type'));
  if (!declaredMime) {
    return new Response('Upstream resource is not an allowed raster image', { status: 400 });
  }

  const bytes = await readResponseBytesWithLimit(upstream, MAX_IMAGE_PROXY_BYTES);
  if (!bytes) {
    return new Response('Upstream image exceeds maximum allowed size', { status: 413 });
  }
  const detectedMime = detectRasterImageMime(bytes);
  if (!detectedMime) {
    return new Response('Upstream image failed signature validation', { status: 400 });
  }

  return new Response(bytes.buffer as ArrayBuffer, {
    status: 200,
    headers: {
      'Content-Type': detectedMime,
      'Cache-Control': 'public, max-age=2592000',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': SANDBOX_MEDIA_CSP,
    },
  });
}

const GUEST_ALLOWED_BOOKING_EMAIL_TYPES = new Set([
  'booking_pending',
  'booking_confirmed',
  'admin_new_booking',
  'booking_changed',
  'supplier_new_booking',
  'supplier_booking_cancelled',
  'supplier_booking_updated',
  'booking_status_updated',
  'booking_status_confirmed',
  'booking_change_request',
  'booking_change_approved',
  'booking_cancellation_request',
  'tour_completed_review_request',
  'admin_booking_confirmed',
  'admin_booking_change_request',
  'admin_booking_change_approved',
  'admin_booking_cancellation_request',
  'admin_booking_cancellation_approved',
  'admin_booking_completed',
  'supplier_booking_confirmed',
  'supplier_booking_change_request',
  'supplier_booking_change_approved',
  'supplier_booking_cancellation_request',
  'supplier_booking_cancellation_approved',
  'supplier_booking_completed',
]);

async function dispatchEdgeEmail(
  config: Awaited<ReturnType<typeof resolveEmailConfig>>,
  params: { to: string[]; subject: string; html: string }
): Promise<{ ok: boolean; provider?: string; id?: string; status?: number; error?: string }> {
  const provider = String(config.emailProvider || 'none').trim().toLowerCase();
  const cleanSubject = String(params.subject || 'Notification').replace(/[\r\n]+/g, ' ').trim();
  const senderEmail = String(config.senderEmail || 'hello@yourtoursite.com').trim();
  const senderName = String(config.senderName || 'Your Tour Site').trim();

  if (provider === 'resend') {
    const apiKey = String(config.emailApiKey || '').trim();
    if (!apiKey) {
      return {
        ok: false,
        status: 503,
        error: 'Resend API key is missing. Set RESEND_API_KEY via wrangler secret or save your Resend API key in Settings -> Communication.',
      };
    }

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let res: Response | null = null;
    let rawText = '';
    let data: any = {};

    for (let attempt = 1; attempt <= 3; attempt++) {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: formatFromAddress(senderName, senderEmail),
          to: params.to,
          subject: cleanSubject,
          html: params.html,
        }),
      });
      rawText = await res.text();
      data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { message: rawText };
      }
      if (res.ok) {
        return { ok: true, provider: 'resend', id: data?.id };
      }
      const retryable = res.status === 429 || (res.status >= 500 && res.status <= 504);
      if (retryable && attempt < 3) {
        const retryAfterSec = Number(res.headers.get('retry-after'));
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 3000)
            : attempt * 750;
        await sleep(delayMs);
        continue;
      }
      break;
    }

    const status = res?.status || 502;
    const detail = data?.message || data?.error || rawText || `HTTP ${status}`;
    return {
      ok: false,
      status: status >= 400 && status < 500 ? status : 502,
      error: `Resend API error (${status}): ${detail}`,
    };
  }

  if (provider === 'mailjet') {
    const rawKey = String(config.emailApiKey || '').trim();
    const parts = rawKey.includes(':') ? rawKey.split(':') : [rawKey, ''];
    const mailjetKey = (parts[0] || '').trim();
    const mailjetSecret = (parts[1] || '').trim();
    if (!mailjetKey || !mailjetSecret) {
      return {
        ok: false,
        status: 503,
        error: 'Mailjet credentials missing. Configure MAILJET_API_KEY and MAILJET_API_SECRET or save them in Settings -> Communication.',
      };
    }
    const basic = btoa(`${mailjetKey}:${mailjetSecret}`);
    const res = await fetch('https://api.mailjet.com/v3.1/send', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        Messages: [
          {
            From: { Email: senderEmail, Name: senderName },
            To: params.to.map((email) => ({ Email: email })),
            Subject: cleanSubject,
            HTMLPart: params.html,
          },
        ],
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: 502, error: data?.ErrorMessage || `Mailjet API error (${res.status}).` };
    }
    if (Array.isArray(data?.Messages)) {
      const failed = data.Messages.filter((m: any) => m.Status === 'error');
      if (failed.length > 0) {
        const msg = failed
          .flatMap((m: any) => (m.Errors || []).map((e: any) => e.ErrorMessage))
          .filter(Boolean)
          .join('; ');
        return { ok: false, status: 502, error: msg || 'Mailjet delivery failed.' };
      }
    }
    return { ok: true, provider: 'mailjet' };
  }

  if (provider === 'brevo') {
    const apiKey = String(config.emailApiKey || '').trim();
    if (!apiKey) {
      return { ok: false, status: 503, error: 'Brevo API key is missing.' };
    }
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: params.to.map((email) => ({ email })),
        subject: cleanSubject,
        htmlContent: params.html,
      }),
    });
    const rawText = await res.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { message: rawText };
    }
    if (!res.ok) {
      return { ok: false, status: 502, error: data?.message || `Brevo API error (${res.status}).` };
    }
    return { ok: true, provider: 'brevo', id: data?.messageId };
  }

  if (provider === 'sendgrid') {
    const apiKey = String(config.emailApiKey || '').trim();
    if (!apiKey) {
      return { ok: false, status: 503, error: 'SendGrid API key is missing.' };
    }
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        personalizations: [{ to: params.to.map((email) => ({ email })) }],
        from: { email: senderEmail, name: senderName },
        subject: cleanSubject,
        content: [{ type: 'text/html', value: params.html }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: 502, error: errText || `SendGrid API error (${res.status}).` };
    }
    return { ok: true, provider: 'sendgrid' };
  }

  return {
    ok: false,
    status: 503,
    error: `Email provider "${provider}" is not supported on Cloudflare Workers edge runtime. Please use Resend, Mailjet, Brevo, or SendGrid.`,
  };
}

async function handleSendEmailEdge(
  request: Request,
  url: URL,
  env: WorkerEnv,
  scheduleBackground: (task: Promise<unknown>) => void,
  requestId: string
): Promise<Response> {
  if (!isCsrfSafe(request, url)) {
    return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
  }
  const token = getSessionToken(request);
  const payload: any = await request.json().catch(() => ({}));
  if (hasUnsafeKeys(payload)) {
    return jsonResponse({ error: 'Invalid request payload.' }, 400);
  }
  let to = typeof payload?.to === 'string' ? payload.to.trim() : '';
  const emailType = typeof payload?.type === 'string' ? payload.type.trim() : '';
  let subject = typeof payload?.subject === 'string' ? payload.subject.trim() : '';
  let html = typeof payload?.html === 'string' ? payload.html : '';
  let booking = payload?.booking && typeof payload.booking === 'object' ? payload.booking : null;
  const extraInfo = payload?.extraInfo && typeof payload.extraInfo === 'object' ? payload.extraInfo : undefined;
  const runAsync = payload?.async === true && emailType !== 'test';

  const dbEnv = {
    ...(env as unknown as Record<string, any>),
    ...(token ? { sessionToken: token } : {}),
    requestHost: url.host,
  };

  // Resolve caller session if present
  let caller: { uid: string; email: string; role?: string; admin?: boolean; isSuperAdmin?: boolean } | null = null;
  if (token) {
    try {
      caller = await safeVerifyIdToken(token, env);
    } catch {
      caller = null;
    }
  }
  const configuredAdminEmail = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
  const callerEmail = String(caller?.email || '').trim().toLowerCase();
  const isAdmin = Boolean(
    caller &&
      (caller.admin ||
        caller.isSuperAdmin ||
        caller.role === 'admin' ||
        caller.role === 'superadmin' ||
        (configuredAdminEmail && callerEmail === configuredAdminEmail))
  );

  // Verify and load authoritative booking from Convex DB BEFORE evaluating ownership/supplier/guest rules
  let verifiedBookingFromDb = false;
  if (booking && typeof booking === 'object') {
    const bookingId = typeof booking.id === 'string' ? booking.id.trim() : '';
    if (bookingId && isConvexServerConfigured(env)) {
      try {
        const db = getAdminDb(dbEnv);
        const bookingDoc = await db.collection('bookings').doc(bookingId).get();
        if (bookingDoc.exists) {
          verifiedBookingFromDb = true;
          const dbBooking = bookingDoc.data() || {};
          booking = {
            ...dbBooking,
            id: bookingId,
            customerData: {
              ...(dbBooking?.customerData || {}),
            },
          };
        }
      } catch {
        // Handled below
      }
    }
    if (!verifiedBookingFromDb && !isAdmin) {
      return jsonResponse({ error: 'Forbidden: Booking could not be verified.' }, caller ? 403 : 401);
    }
  }

  const bookingSupplierEmail = String(booking?.supplierEmail || '').trim().toLowerCase();
  const isSupplier = Boolean(
    booking &&
      caller &&
      caller.role === 'supplier' &&
      (caller.uid === booking.supplierId ||
        (callerEmail && bookingSupplierEmail && callerEmail === bookingSupplierEmail))
  );
  const isOwner = Boolean(booking && caller && caller.uid === booking.userId);
  const isSelf = Boolean(callerEmail && to && callerEmail === to.toLowerCase());

  const isStructuredTripPlan =
    emailType === 'trip_plan' &&
    payload?.tripPlan &&
    typeof payload.tripPlan === 'object' &&
    typeof payload.tripPlan.planTitle === 'string' &&
    Array.isArray(payload.tripPlan.dailyPlans);

  // Enforce authorization before reading/sending
  if (emailType === 'trip_plan') {
    if (!caller || (!isAdmin && !isSelf)) {
      return jsonResponse(
        { error: 'Unauthorized: Please sign in to email a trip plan to your own email address.' },
        caller ? 403 : 401
      );
    }
    if (!isStructuredTripPlan && !isAdmin) {
      return jsonResponse({ error: 'Structured trip plan data is required.' }, 400);
    }
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return jsonResponse({ error: 'Valid single recipient email is required for trip plan delivery.' }, 400);
    }
  } else if (emailType === 'test') {
    if (!caller) {
      return jsonResponse({ error: 'Unauthorized: Authentication required to send test emails.' }, 401);
    }
    if (!isAdmin) {
      return jsonResponse({ error: 'Unauthorized: Only admins can send test emails.' }, 403);
    }
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return jsonResponse({ error: 'Valid recipient email (to) is required.' }, 400);
    }
  } else if (booking && emailType) {
    const isAnonymousBooking = verifiedBookingFromDb && booking.userId === 'anonymous';
    if (!isAdmin && !isOwner && !isSupplier && !(isAnonymousBooking && GUEST_ALLOWED_BOOKING_EMAIL_TYPES.has(emailType))) {
      return jsonResponse({ error: 'Forbidden: You are not authorized to send emails for this booking.' }, caller ? 403 : 401);
    }
  } else {
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !html) {
      return jsonResponse({ error: 'Valid recipient email (to) and html body are required.' }, 400);
    }
    if (!caller) {
      return jsonResponse({ error: 'Authentication required to dispatch emails.' }, 401);
    }
    if (!isAdmin && !isSelf) {
      return jsonResponse({ error: 'Unauthorized: Sending emails to third-party recipients requires admin access.' }, 403);
    }
  }

  const config = await resolveEmailConfig(dbEnv);
  // Never accept client-supplied extraInfo.appUrl or extraInfo.emailLogoUrl overrides
  const resolvedAppUrl = `${url.protocol}//${url.host}`;
  (config as any).appUrl = resolvedAppUrl;

  if (config.emailProvider === 'none') {
    const reason = 'Provider not configured (set to none)';
    await logEmailAttempt(
      {
        to: to || booking?.customerData?.email || 'Unknown',
        type: emailType || 'custom',
        bookingId: booking?.id || null,
        subject: subject || 'No Subject',
        status: 'skipped',
        reason,
        provider: 'none',
      },
      dbEnv
    );
    return jsonResponse({ success: true, skipped: true, reason });
  }

  // Render email body & resolve recipient according to type
  if (isStructuredTripPlan) {
    const rendered = buildSafeTripPlanEmail(
      payload.tripPlan,
      config.senderName || config.siteName,
      resolvedAppUrl
    );
    subject = rendered.subject;
    html = rendered.html;
  } else if (emailType === 'test') {
    subject = subject || `Test Email - ${config.siteName || config.senderName || 'Your Tour Site'}`;
    const rawHtml = String(html || '');
    if (!rawHtml.trim().toLowerCase().startsWith('<!doctype html')) {
      html = emailBaseTemplate(
        'Test Notification',
        'System check completed successfully.',
        rawHtml || '<p>This is a test notification.</p>',
        config
      );
    }
  } else if (booking && emailType) {
    if (!isAdmin) {
      // Always use the DB-stored recipient email for non-admin booking notifications
      to = '';
    }

    const rendered = await renderBookingEmail({
      type: emailType,
      booking,
      config,
      requestedTo: to,
      extraInfo,
      appUrl: resolvedAppUrl,
      adminFallbackEmail: env.ADMIN_EMAIL,
      overrideEnv: dbEnv,
    });

    if (rendered.skipped) {
      await logEmailAttempt(
        {
          to: to || booking?.customerData?.email || 'none',
          type: emailType,
          bookingId: booking?.id || null,
          subject: subject || 'No Subject',
          status: 'skipped',
          reason: rendered.reason || 'Skipped',
          provider: config.emailProvider,
        },
        dbEnv
      );
      return jsonResponse({ success: true, skipped: true, reason: rendered.reason });
    }

    to = rendered.to || '';
    subject = rendered.subject || subject || 'Booking Notification';
    html = rendered.html || '';
  } else {
    subject = subject || 'Notification';
  }

  const recipientsArray = to
    .split(',')
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  if (recipientsArray.length === 0) {
    return jsonResponse({ error: 'Valid recipient email (to) is required.' }, 400);
  }

  const executeDispatchAndLog = async () => {
    const dispatch = await dispatchEdgeEmail(config, {
      to: recipientsArray,
      subject,
      html,
    });

    if (!dispatch.ok) {
      const errMsg = dispatch.error || 'Email delivery failed.';
      recordMonitoredError('email', '/api/send-email', dispatch.status || 502, errMsg, requestId);
      scheduleBackground(
        logEmailAttempt(
          {
            to: recipientsArray.join(', '),
            type: emailType || 'custom',
            bookingId: booking?.id || null,
            subject,
            status: 'failed',
            reason: errMsg,
            provider: config.emailProvider,
          },
          dbEnv
        )
      );
      return { ok: false as const, errMsg, status: dispatch.status || 502, provider: config.emailProvider };
    }

    const usedProvider = dispatch.provider || config.emailProvider;
    scheduleBackground(
      logEmailAttempt(
        {
          to: recipientsArray.join(', '),
          type: emailType || 'custom',
          bookingId: booking?.id || null,
          subject,
          status: 'success',
          provider: usedProvider,
        },
        dbEnv
      )
    );
    return { ok: true as const, provider: usedProvider, id: dispatch.id };
  };

  if (runAsync) {
    scheduleBackground(executeDispatchAndLog());
    return jsonResponse({ success: true, queued: true, provider: config.emailProvider }, 202);
  }

  const outcome = await executeDispatchAndLog();
  if (!outcome.ok) {
    return jsonResponse({ error: outcome.errMsg, provider: outcome.provider }, outcome.status);
  }
  return jsonResponse({ success: true, provider: outcome.provider, id: outcome.id });
}

async function handleEmailDiagnosticEdge(request: Request, url: URL, env: WorkerEnv): Promise<Response> {
  const token = getSessionToken(request);
  const adminAuth = await verifyAdmin(token, env);
  if (!adminAuth.isAdmin) {
    return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
  }
  const dbEnv = {
    ...(env as unknown as Record<string, any>),
    ...(token ? { sessionToken: token } : {}),
    requestHost: url.host,
  };
  const resolvedConfig = await resolveEmailConfig(dbEnv);
  let logs: any[] = [];
  if (isConvexServerConfigured(env)) {
    try {
      const db = getAdminDb(dbEnv);
      const logsSnap = await db.collection('email_logs').orderBy('createdAt', 'desc').limit(30).get();
      if (!logsSnap.empty) {
        logs = logsSnap.docs.map((doc: any) => ({ id: doc.id, ...(doc.data() || {}) }));
      }
    } catch {
      // Ignore log lookup failure
    }
  }

  const describeSecretPresence = (val?: string) => {
    return val && val.trim() ? 'Configured' : 'Not configured';
  };

  const guestConfigCheck = await resolveEmailConfig({
    ...(env as unknown as Record<string, any>),
    requestHost: url.host,
  });
  const warnings: string[] = [];
  if (!guestConfigCheck.commSettingsLoaded && !env.RESEND_API_KEY) {
    warnings.push(
      'Guest/customer bookings cannot read Admin Communication Settings because CONVEX_SERVER_SECRET is missing or mismatched, and RESEND_API_KEY is not set as a Cloudflare Worker secret.'
    );
  }
  const guestSenderDomain = (guestConfigCheck.senderEmail.split('@')[1] || '').toLowerCase();
  if (
    guestConfigCheck.emailProvider === 'resend' &&
    ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'yourtoursite.com', 'resend.dev'].includes(guestSenderDomain)
  ) {
    warnings.push(
      `Guest checkout sender email is currently "${guestConfigCheck.senderEmail}". Click "Save Communication Settings" (or set SENDER_EMAIL / CONVEX_SERVER_SECRET on Cloudflare Workers) so guest bookings send from your verified Resend domain.`
    );
  }
  const senderDomain = (resolvedConfig.senderEmail.split('@')[1] || '').toLowerCase();
  if (resolvedConfig.emailProvider === 'resend' && ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'yourtoursite.com'].includes(senderDomain)) {
    warnings.push(
      `Sender email "${resolvedConfig.senderEmail}" uses an unverified/public domain (${senderDomain}). Resend requires a verified custom domain.`
    );
  }

  return jsonResponse({
    success: true,
    runtime: 'cloudflare-workers-d1',
    d1Configured: isD1ServerConfigured(env),
    convexConfigFound: isConvexServerConfigured(env),
    cloudinaryConfigured: isCloudinaryConfigured(env),
    cloudinaryCloudName: getCloudinaryCloudName(env) || null,
    r2Configured: isR2Configured(env),
    guestBookingReady: Boolean(
      guestConfigCheck.emailProvider !== 'none' &&
        guestConfigCheck.emailApiKey &&
        !['yourtoursite.com', 'resend.dev'].includes(guestSenderDomain)
    ),
    warnings,
    activeEnvironment: {
      APP_ENV: env.APP_ENV || 'cloudflare-workers',
      D1_BINDING_EXISTS: Boolean(env.DB),
      CLOUDINARY_CONFIGURED: isCloudinaryConfigured(env),
      CLOUDINARY_CLOUD_NAME: getCloudinaryCloudName(env) || undefined,
      DEFAULT_EMAIL_PROVIDER: env.DEFAULT_EMAIL_PROVIDER,
      RESEND_API_KEY_ENV_EXISTS: Boolean(env.RESEND_API_KEY),
      SENDER_EMAIL_ENV_EXISTS: Boolean(env.SENDER_EMAIL),
      ADMIN_EMAIL_ENV_EXISTS: Boolean(env.ADMIN_EMAIL),
      MAILJET_API_KEY_ENV_EXISTS: Boolean(env.MAILJET_API_KEY || env.MJ_APIKEY_PUBLIC),
      MAILJET_API_SECRET_ENV_EXISTS: Boolean(env.MAILJET_API_SECRET || env.MJ_APIKEY_PRIVATE),
      BREVO_API_KEY_ENV_EXISTS: Boolean(env.BREVO_API_KEY),
      SENDGRID_API_KEY_ENV_EXISTS: Boolean(env.SENDGRID_API_KEY),
    },
    resolvedConfiguration: {
      emailProvider: resolvedConfig.emailProvider,
      senderEmail: resolvedConfig.senderEmail,
      guestSenderEmail: guestConfigCheck.senderEmail,
      senderName: resolvedConfig.senderName,
      adminNotificationEmail: resolvedConfig.adminNotificationEmail,
      guestAdminNotificationEmail: guestConfigCheck.adminNotificationEmail,
      commSettingsLoadedAsAdmin: Boolean(resolvedConfig.commSettingsLoaded),
      commSettingsLoadedAsServer: Boolean(guestConfigCheck.commSettingsLoaded),
      publicEmailSettingsLoaded: Boolean(guestConfigCheck.publicEmailSettingsLoaded),
      emailApiKey_configured: Boolean(resolvedConfig.emailApiKey && resolvedConfig.emailApiKey.trim()),
      emailApiKey_masked: describeSecretPresence(resolvedConfig.emailApiKey),
    },
    recentLogs: logs,
  });
}

async function handleSitemap(urlObj: URL, env: WorkerEnv): Promise<Response> {
  const origin = `${urlObj.protocol}//${urlObj.host}`;
  const cachedXml = SITEMAP_XML_CACHE.get(origin);
  if (cachedXml) {
    return new Response(cachedXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
        'X-Cache': 'HIT',
      },
    });
  }

  const urls: string[] = [
    `${origin}/`,
    `${origin}/tours`,
    `${origin}/destinations`,
    `${origin}/blog`,
    `${origin}/about`,
    `${origin}/contact`,
  ];

  if (isConvexServerConfigured(env)) {
    try {
      const db = getAdminDb(env);
      const [toursSnap, postsSnap] = await Promise.all([
        db.collection('tours').where('status', 'in', ['published', 'active']).limit(500).get(),
        db.collection('posts').limit(200).get(),
      ]);
      toursSnap.docs.forEach((d: any) => {
        const slug = d.data()?.slug;
        if (slug) urls.push(`${origin}/tour/${encodeURIComponent(slug)}`);
      });
      postsSnap.docs.forEach((d: any) => {
        const slug = d.data()?.slug;
        if (slug) urls.push(`${origin}/blog/${encodeURIComponent(slug)}`);
      });
    } catch {
      // Fallback to static URLs
    }
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${escapeXml(u)}</loc></url>`).join('\n') +
    `\n</urlset>`;

  SITEMAP_XML_CACHE.set(origin, xml, 5 * 60 * 1000);

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      'X-Cache': 'MISS',
    },
  });
}

async function serveWithEdgeSeo(
  request: Request,
  urlObj: URL,
  env: WorkerEnv,
  options?: { noCache?: boolean }
): Promise<Response> {
  const noCache = Boolean(options?.noCache);
  const indexUrl = new URL('/index.html', urlObj.origin);
  const assetRes = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: 'GET' }));
  if (!assetRes.ok) return env.ASSETS.fetch(request);

  const buildFallbackAssetResponse = () => {
    if (!noCache) return assetRes;
    const headers = new Headers(assetRes.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return new Response(assetRes.body, {
      status: assetRes.status,
      headers,
    });
  };

  if (!isConvexServerConfigured(env)) {
    return buildFallbackAssetResponse();
  }

  const pathname = urlObj.pathname;
  let siteName = 'Private Tours';
  let title = 'Curated Private Tours & Local Experiences';
  let description = 'Discover curated private tours, cultural journeys, and authentic local experiences with transparent pricing and trusted local hosts.';
  let image = '';
  let settingsData: Record<string, any> | null = null;
  let preloadedData: unknown = null;

  try {
    const db = getAdminDb(env);
    const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
      Promise.race([
        p,
        new Promise<T>((_, reject) => setTimeout(() => reject(new Error('edge_seo_timeout')), ms)),
      ]);

    // 1. Kick off settings/general AND route-specific query in parallel (eliminates 2x sequential TTFB!)
    const cachedSettings = SETTINGS_BOOTSTRAP_CACHE.get('general');
    const settingsPromise: Promise<Record<string, any> | null> = cachedSettings
      ? Promise.resolve(cachedSettings)
      : withTimeout(db.collection('settings').doc('general').get(), 1400)
          .then((snap: any) => {
            if (snap?.exists) {
              const data = (snap.data() || {}) as Record<string, any>;
              SETTINGS_BOOTSTRAP_CACHE.set('general', data, 60_000);
              return data;
            }
            return null;
          })
          .catch(() => null);

    let routeDataPromise: Promise<{ kind: string; data: any } | null> = Promise.resolve(null);

    if (!noCache && pathname === '/') {
      const cachedHome = HOME_BOOTSTRAP_CACHE.get('home');
      if (cachedHome) {
        routeDataPromise = Promise.resolve({ kind: 'home', data: cachedHome });
      } else {
        routeDataPromise = withTimeout(
          Promise.all([
            db.collection('tours').where('status', 'in', ['published', 'active']).limit(24).get(),
            db.collection('categories').orderBy('name', 'asc').get(),
          ]),
          1400
        )
          .then(([toursSnap, catsSnap]: any) => {
            const featuredTours = toursSnap.docs
              .map((d: any) => pruneTourForBootstrap({ id: d.id, ...d.data() }))
              .filter(Boolean)
              .sort((a: any, b: any) => {
                const toMs = (val: any): number => {
                  if (!val) return 0;
                  if (typeof val?.seconds === 'number') return val.seconds * 1000;
                  return new Date(val).getTime() || 0;
                };
                return toMs(b.createdAt) - toMs(a.createdAt);
              })
              .slice(0, 24);
            const categories = catsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
            const homePayload = { featuredTours, categories };
            HOME_BOOTSTRAP_CACHE.set('home', homePayload, 60_000);
            return { kind: 'home', data: homePayload };
          })
          .catch(() => null);
      }
    } else if (!noCache && (pathname.startsWith('/tour/') || pathname.startsWith('/tours/'))) {
      const slug = decodeURIComponent(pathname.replace(/^\/tours?\//, '').split('/')[0] || '');
      if (slug) {
        routeDataPromise = withTimeout(
          db.collection('tours').where('slug', '==', slug).limit(1).get(),
          1400
        )
          .then((snap: any) => {
            if (!snap?.empty) {
              return { kind: 'tour', data: { id: snap.docs[0].id, ...(snap.docs[0].data() || {}) } };
            }
            return null;
          })
          .catch(() => null);
      }
    } else if (!noCache && pathname.startsWith('/blog/')) {
      const slug = decodeURIComponent(pathname.replace(/^\/blog\//, '').split('/')[0] || '');
      if (slug) {
        routeDataPromise = withTimeout(
          db.collection('posts').where('slug', '==', slug).limit(1).get(),
          1400
        )
          .then((snap: any) => {
            if (!snap?.empty) {
              return { kind: 'post', data: { id: snap.docs[0].id, ...(snap.docs[0].data() || {}) } };
            }
            return null;
          })
          .catch(() => null);
      }
    }

    const [resolvedSettings, resolvedRoute] = await Promise.all([settingsPromise, routeDataPromise]);
    settingsData = resolvedSettings;
    if (resolvedRoute) {
      preloadedData = resolvedRoute.data;
    }

    const origin = `${urlObj.protocol}//${urlObj.host}`;
    const routeKind: 'home' | 'tour' | 'post' | 'page' =
      resolvedRoute?.kind === 'tour'
        ? 'tour'
        : resolvedRoute?.kind === 'post'
          ? 'post'
          : pathname === '/'
            ? 'home'
            : 'page';

    const resolvedSeo = resolveRouteSeo({
      origin,
      pathname,
      settings: settingsData,
      routeKind,
      routeDoc: resolvedRoute?.kind === 'tour' || resolvedRoute?.kind === 'post' ? resolvedRoute.data : null,
    });

    siteName = resolvedSeo.siteName;
    title = resolvedSeo.title;
    description = resolvedSeo.description;
    image = resolvedSeo.image;

    let html = await assetRes.text();
    const safeTitle = escapeHtmlAttr(title);
    const safeDesc = escapeHtmlAttr(description.slice(0, 260));
    const safeImg = escapeHtmlAttr(image);
    const safeSiteName = escapeHtmlAttr(siteName);
    const safeUrl = escapeHtmlAttr(resolvedSeo.canonicalUrl);
    const safeKeywords = escapeHtmlAttr(resolvedSeo.keywords);

    html = html
      .replace(/<meta\s+[^>]*property="og:[^"]*"[^>]*\/?>/gi, '')
      .replace(/<meta\s+[^>]*property="twitter:[^"]*"[^>]*\/?>/gi, '')
      .replace(/<meta\s+[^>]*name="twitter:[^"]*"[^>]*\/?>/gi, '')
      .replace(/<meta\s+[^>]*name="keywords"[^>]*\/?>/gi, '')
      .replace(/<meta\s+[^>]*name="apple-mobile-web-app-title"[^>]*\/?>/gi, () => `<meta name="apple-mobile-web-app-title" content="${safeSiteName}" />`)
      .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`)
      .replace(/<meta\s+name="description"[^>]*\/?>/i, () => `<meta name="description" content="${safeDesc}" />`);

    const ogTags = [
      safeKeywords ? `<meta name="keywords" content="${safeKeywords}" />` : '',
      `<meta property="og:type" content="${escapeHtmlAttr(resolvedSeo.ogType || 'website')}" />`,
      `<meta property="og:site_name" content="${safeSiteName}" />`,
      `<meta property="og:url" content="${safeUrl}" />`,
      `<meta property="og:title" content="${safeTitle}" />`,
      `<meta property="og:description" content="${safeDesc}" />`,
      safeImg ? `<meta property="og:image" content="${safeImg}" />` : '',
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${safeTitle}" />`,
      `<meta name="twitter:description" content="${safeDesc}" />`,
      safeImg ? `<meta name="twitter:image" content="${safeImg}" />` : '',
    ]
      .filter(Boolean)
      .join('\n    ');

    html = html.replace('</head>', () => `    ${ogTags}\n  </head>`);
    html = injectBootstrapIntoHtml(html, {
      settings: settingsData,
      preloadedData: noCache ? null : preloadedData,
      convexUrl: origin,
      origin,
      pathname,
    });

    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': noCache
          ? 'no-cache, no-store, must-revalidate'
          : 'public, max-age=0, s-maxage=60, stale-while-revalidate=60',
        'Link': '</.well-known/ard.json>; rel="ard", </llms.txt>; rel="alternate"; type="text/markdown"',
      },
    });
  } catch {
    // Serve base HTML cleanly if Convex lookup times out
    return buildFallbackAssetResponse();
  }
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: { waitUntil: (promise: Promise<unknown>) => void }
  ): Promise<Response> {
    const requestId =
      request.headers.get('x-request-id')?.trim().slice(0, 64) || createRequestId();
    const scheduleBackground = (task: Promise<unknown>) => {
      const safe = task.catch((err: any) =>
        logStructured('error', 'background_job_failed', {
          requestId,
          error: String(err?.message || err),
        })
      );
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(safe);
      }
    };

    const url = new URL(request.url);
    const { pathname } = url;
    const isHttps = url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';

    // Strict CORS allowlist for /api/* (canonical request host + ALLOWED_ORIGINS env var, never wildcard `*`)
    const expectedHosts = new Set<string>(
      [url.host]
        .filter((h): h is string => Boolean(h && h.trim()))
        .map((h) => h.trim().toLowerCase())
    );
    const requestOrigin = request.headers.get('origin');
    const cors = resolveCorsOrigin(requestOrigin, expectedHosts, env.ALLOWED_ORIGINS);
    const responseMetaHeaders: Record<string, string> = {
      'X-Request-Id': requestId,
      ...(pathname.startsWith('/api/') ? buildCorsHeaders(cors.origin) : {}),
    };

    if (pathname.startsWith('/api/') && request.method === 'OPTIONS') {
      if (!cors.allowed) {
        return withSecurityHeaders(
          jsonResponse({ error: 'Forbidden: Origin not allowed by CORS policy.' }, 403),
          isHttps,
          responseMetaHeaders
        );
      }
      return withSecurityHeaders(
        new Response(null, { status: 204, headers: buildCorsHeaders(cors.origin) }),
        isHttps,
        responseMetaHeaders
      );
    }

    if (pathname.startsWith('/api/') && requestOrigin && !cors.allowed) {
      return withSecurityHeaders(
        jsonResponse({ error: 'Forbidden: Origin not allowed by CORS policy.' }, 403),
        isHttps,
        responseMetaHeaders
      );
    }

    // Per-IP sliding-window rate limiting on /api/* (use trusted Cloudflare edge IP only)
    if (!shouldSkipRateLimit(pathname)) {
      const clientIp = (request.headers.get('cf-connecting-ip') || 'unknown').trim();
      const rl = checkRateLimit(clientIp, pathname);
      Object.assign(responseMetaHeaders, rateLimitHeaders(rl));
      if (!rl.allowed) {
        logStructured('warn', 'rate_limit_exceeded', {
          requestId,
          pathname,
          ruleId: rl.ruleId,
          limit: rl.limit,
          retryAfterSec: rl.retryAfterSec,
        });
        return withSecurityHeaders(
          jsonResponse(
            {
              error: 'Too many requests. Please slow down and try again shortly.',
              retryAfterSec: rl.retryAfterSec,
            },
            429
          ),
          isHttps,
          responseMetaHeaders
        );
      }
    }

    // Global CSRF & prototype-pollution enforcement on all mutating /api/* routes
    if (
      pathname.startsWith('/api/') &&
      (request.method === 'POST' ||
        request.method === 'PUT' ||
        request.method === 'PATCH' ||
        request.method === 'DELETE')
    ) {
      if (!isCsrfSafe(request, url)) {
        return withSecurityHeaders(
          jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403),
          isHttps,
          responseMetaHeaders
        );
      }
      const contentType = (request.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        try {
          const parsedBody = await request.clone().json();
          if (hasUnsafeKeys(parsedBody)) {
            return withSecurityHeaders(
              jsonResponse({ error: 'Invalid request payload.' }, 400),
              isHttps,
              responseMetaHeaders
            );
          }
        } catch {
          // Malformed JSON will be handled by the route handler
        }
      }
    }

    const handleRequest = async (): Promise<Response> => {
      // 0. Public health check, cached server-side currency rates, and admin system diagnostics
      if (request.method === 'GET' && pathname === '/api/health') {
        return jsonResponse({
          status: 'ok',
          runtime: 'cloudflare-worker',
          timestamp: new Date().toISOString(),
          requestId,
        });
      }

      if (request.method === 'GET' && pathname === '/api/currency-rates') {
        const { payload, cacheHit } = await fetchCachedCurrencyRates(env.CURRENCY_API_KEY);
        return jsonResponse(payload, 200, {
          'Cache-Control': 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400',
          'X-Cache': cacheHit ? 'HIT' : 'MISS',
        });
      }

      if (request.method === 'GET' && pathname === '/api/admin/system-health') {
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        return jsonResponse({
          ...getSystemHealthSnapshot('cloudflare-worker'),
          d1Configured: isD1ServerConfigured(env),
          convexConfigured: isD1ServerConfigured(env),
          cloudinaryConfigured: isCloudinaryConfigured(env),
          cloudinaryCloudName: getCloudinaryCloudName(env) || null,
          r2Configured: isR2Configured(env),
        });
      }

      // 0b. Cloudflare D1 Document Store API (RBAC-enforced)
      if (request.method === 'POST' && pathname === '/api/db/get') {
        const body: any = await request.json().catch(() => ({}));
        const col = typeof body?.collection === 'string' ? body.collection.trim() : '';
        const docId = typeof body?.docId === 'string' ? body.docId.trim() : '';
        if (!col || !docId) {
          return jsonResponse({ error: 'collection and docId are required.' }, 400);
        }
        try {
          const row = await d1GetDoc(
            { collection: col, docId, sessionToken: getSessionToken(request) },
            env
          );
          return jsonResponse({ doc: row }, 200);
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 400;
          return jsonResponse({ error: err?.message || 'Database read failed.' }, status);
        }
      }

      if (request.method === 'POST' && pathname === '/api/db/query') {
        const body: any = await request.json().catch(() => ({}));
        const col = typeof body?.collection === 'string' ? body.collection.trim() : '';
        if (!col) {
          return jsonResponse({ error: 'collection is required.' }, 400);
        }
        try {
          const rows = await d1QueryDocs(
            {
              collection: col,
              ...(typeof body?.indexField === 'string'
                ? { indexField: body.indexField, indexValue: body.indexValue }
                : {}),
              sessionToken: getSessionToken(request),
            },
            env
          );
          return jsonResponse({ docs: rows }, 200);
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 400;
          return jsonResponse({ error: err?.message || 'Database query failed.' }, status);
        }
      }

      if (request.method === 'POST' && pathname === '/api/db/upsert') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const col = typeof body?.collection === 'string' ? body.collection.trim() : '';
        const docId = typeof body?.docId === 'string' ? body.docId.trim() : '';
        if (!col || !docId || !body?.data || typeof body.data !== 'object') {
          return jsonResponse({ error: 'collection, docId, and data object are required.' }, 400);
        }
        try {
          const res = await d1UpsertDoc(
            {
              collection: col,
              docId,
              data: body.data,
              merge: Boolean(body.merge),
              sessionToken: getSessionToken(request),
            },
            env
          );
          return jsonResponse({ ok: true, id: res.id }, 200);
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 403;
          return jsonResponse({ error: err?.message || 'Database write rejected.' }, status);
        }
      }

      if (request.method === 'POST' && pathname === '/api/db/delete') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const col = typeof body?.collection === 'string' ? body.collection.trim() : '';
        const docId = typeof body?.docId === 'string' ? body.docId.trim() : '';
        if (!col || !docId) {
          return jsonResponse({ error: 'collection and docId are required.' }, 400);
        }
        try {
          await d1DeleteDoc(
            { collection: col, docId, sessionToken: getSessionToken(request) },
            env
          );
          return jsonResponse({ ok: true }, 200);
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 403;
          return jsonResponse({ error: err?.message || 'Database delete rejected.' }, status);
        }
      }

      // 1. Cloudflare R2 media delivery
      if (request.method === 'GET' && pathname.startsWith('/api/media/')) {
        return await handleMediaGet(pathname, env);
      }

      // 2. Authenticated R2 upload endpoint
      if (request.method === 'POST' && pathname === '/api/upload') {
        return await handleUploadPost(request, url, env);
      }

      // 3. Convex uploads fallback delivery
      if (request.method === 'GET' && pathname.startsWith('/api/uploads/')) {
        const id = pathname.replace(/^\/api\/uploads\//, '').split('/')[0];
        return await handleFallbackUploadGet(id, env);
      }

      // 4. SSRF-hardened external image proxy
      if (request.method === 'GET' && pathname === '/api/image-proxy') {
        return await handleImageProxy(url);
      }

      // 5. D1 Auth Sign-In / Sign-Up / Profile Update & HttpOnly Session Cookie Management
      if (request.method === 'POST' && pathname === '/api/auth/signin') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await d1SignIn(
            {
              email: typeof body?.email === 'string' ? body.email : '',
              password: typeof body?.password === 'string' ? body.password : '',
            },
            env
          );
          const minted = await mintShortLivedSessionToken(result.token, env);
          return jsonResponse(
            {
              success: true,
              user: result.user,
              token: minted?.token || undefined,
              expiresAt: minted?.expiresAt,
            },
            200,
            { 'Set-Cookie': buildSessionCookie(result.token, isHttps) }
          );
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 401;
          return jsonResponse({ error: err?.message || 'Invalid email or password.' }, status);
        }
      }

      if (request.method === 'POST' && pathname === '/api/auth/signup') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await d1SignUp(
            {
              email: typeof body?.email === 'string' ? body.email : '',
              password: typeof body?.password === 'string' ? body.password : '',
              displayName: typeof body?.displayName === 'string' ? body.displayName : undefined,
            },
            env
          );
          const minted = await mintShortLivedSessionToken(result.token, env);
          return jsonResponse(
            {
              success: true,
              user: result.user,
              token: minted?.token || undefined,
              expiresAt: minted?.expiresAt,
            },
            201,
            { 'Set-Cookie': buildSessionCookie(result.token, isHttps) }
          );
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 400;
          return jsonResponse({ error: err?.message || 'Account creation failed.' }, status);
        }
      }

      if (request.method === 'POST' && pathname === '/api/auth/update-profile') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const token = getSessionToken(request);
        if (!token) {
          return jsonResponse({ error: 'Authentication required.' }, 401);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          await d1UpdateProfile(
            token,
            {
              ...(typeof body?.displayName === 'string' ? { displayName: body.displayName } : {}),
              ...(typeof body?.photoURL === 'string' ? { photoURL: body.photoURL } : {}),
            },
            env
          );
          return jsonResponse({ success: true }, 200);
        } catch (err: any) {
          const status = err instanceof D1AuthError ? err.status : 400;
          return jsonResponse({ error: err?.message || 'Failed to update profile.' }, status);
        }
      }

      if (request.method === 'GET' && pathname === '/api/auth/session') {
        const token = getSessionToken(request);
        if (!token) {
          return jsonResponse({ authenticated: false, user: null }, 200);
        }
        const user = await verifySessionDetails(token, env);
        if (!user) {
          return jsonResponse(
            { authenticated: false, user: null },
            200,
            { 'Set-Cookie': buildClearCookie(isHttps) }
          );
        }
        return jsonResponse({ authenticated: true, user }, 200);
      }

      if (request.method === 'POST' && pathname === '/api/auth/convex-token') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
        if (!cookieToken) {
          return jsonResponse({ error: 'Not authenticated.' }, 401);
        }
        const minted = await mintShortLivedSessionTokenDetailed(cookieToken, env);
        if (minted.status === 'server_misconfigured') {
          return jsonResponse(
            { error: 'Authentication token service is temporarily misconfigured.' },
            503
          );
        }
        if (minted.status !== 'ok') {
          return jsonResponse(
            { error: 'Session expired.' },
            401,
            { 'Set-Cookie': buildClearCookie(isHttps) }
          );
        }
        return jsonResponse({ token: minted.token, expiresAt: minted.expiresAt }, 200);
      }

      if (request.method === 'POST' && pathname === '/api/auth/session') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const token = typeof body?.token === 'string' ? body.token.trim() : '';
        if (!token) {
          return jsonResponse({ error: 'Session token is required.' }, 400);
        }
        const user = await verifySessionDetails(token, env);
        if (!user) {
          return jsonResponse({ error: 'Invalid or expired session token.' }, 401);
        }
        const minted = await mintShortLivedSessionToken(token, env);
        return jsonResponse(
          {
            success: true,
            user,
            ...(minted ? { convexToken: minted.token, expiresAt: minted.expiresAt } : {}),
          },
          200,
          { 'Set-Cookie': buildSessionCookie(token, isHttps) }
        );
      }

      if (request.method === 'POST' && pathname === '/api/auth/logout') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const bodyToken = typeof body?.token === 'string' ? body.token.trim() : '';
        const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
        const bearerToken = getBearerToken(request);
        const tokensToRevoke = Array.from(new Set([cookieToken, bodyToken, bearerToken].filter(Boolean)));
        await Promise.all(tokensToRevoke.map((t) => signOutSessionInConvex(t, env)));
        return jsonResponse(
          { success: true },
          200,
          { 'Set-Cookie': buildClearCookie(isHttps) }
        );
      }

      // 6. Convex Auth bootstrap status
      if (request.method === 'GET' && pathname === '/api/auth/bootstrap-status') {
        const convexConfigured = isConvexServerConfigured(env);
        const adminAccess = hasConvexAdminAccess(env);
        const requiresSetupSecret = Boolean((env.SUPERADMIN_SETUP_SECRET || '').trim());
        if (!convexConfigured || !adminAccess) {
          return jsonResponse({
            convexConfigured,
            supabaseConfigured: convexConfigured,
            serviceRoleConfigured: adminAccess,
            needsBootstrap: false,
            requiresSetupSecret,
          });
        }
        const superadminExists = await hasAnySuperadminInConvex(env);
        return jsonResponse({
          convexConfigured,
          supabaseConfigured: convexConfigured,
          serviceRoleConfigured: adminAccess,
          needsBootstrap: !superadminExists,
          requiresSetupSecret,
        });
      }

      // 7. One-time Superadmin bootstrap on Convex
      if (request.method === 'POST' && pathname === '/api/auth/bootstrap-superadmin') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        if (!hasConvexAdminAccess(env)) {
          return jsonResponse(
            { error: 'Cloudflare D1 database binding (DB) must be configured before creating a superadmin.' },
            503
          );
        }
        const body: any = await request.json().catch(() => ({}));
        const configuredSecret = (env.SUPERADMIN_SETUP_SECRET || '').trim();
        if (!configuredSecret) {
          return jsonResponse(
            { error: 'Initial superadmin bootstrap is disabled until SUPERADMIN_SETUP_SECRET is configured.' },
            503
          );
        }
        const provided = typeof body?.setupSecret === 'string' ? body.setupSecret.trim() : '';
        if (!timingSafeSecretMatch(provided, configuredSecret)) {
          return jsonResponse({ error: 'Invalid setup secret.' }, 403);
        }
        const email = typeof body?.email === 'string' ? body.email.trim() : '';
        const password = typeof body?.password === 'string' ? body.password : '';
        const displayName = typeof body?.displayName === 'string' ? body.displayName.trim() : 'Super Admin';
        if (!isValidEmail(email) || !password || password.length < 8) {
          return jsonResponse({ error: 'A valid email address and password (8+ characters) are required.' }, 400);
        }

        const result: any = await bootstrapInitialSuperadminInConvex(
          { email, password, displayName: displayName || 'Super Admin' },
          env
        );
        const minted = result?.token ? await mintShortLivedSessionToken(String(result.token), env) : null;
        const extraHeaders = result?.token
          ? { 'Set-Cookie': buildSessionCookie(String(result.token), isHttps) }
          : undefined;
        return jsonResponse(
          { success: true, token: minted?.token || result?.token, user: result?.user },
          201,
          extraHeaders
        );
      }

      // 8. Admin / Superadmin user provisioning on Convex
      if (request.method === 'POST' && pathname === '/api/admin/users/create') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const idToken = getSessionToken(request);
        const body: any = await request.json().catch(() => ({}));
        const requestedRole = String(body?.role || 'customer').trim().toLowerCase() as ManagedUserRole;
        const validRoles: ManagedUserRole[] = ['superadmin', 'admin', 'supplier', 'agent', 'customer'];
        if (!validRoles.includes(requestedRole)) {
          return jsonResponse({ error: 'Invalid user role specified.' }, 400);
        }

        if (requestedRole === 'superadmin') {
          const superAuth = await verifySuperAdmin(idToken, env);
          if (!superAuth.isSuperAdmin) {
            return jsonResponse({ error: superAuth.error || 'Superadmin privileges required.' }, 403);
          }
        } else {
          const adminAuth = await verifyAdmin(idToken, env);
          if (!adminAuth.isAdmin) {
            return jsonResponse({ error: adminAuth.error || 'Admin access required.' }, 403);
          }
        }

        const email = typeof body?.email === 'string' ? body.email.trim() : '';
        const displayName = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
        if (!isValidEmail(email) || !displayName || displayName.length > 120) {
          return jsonResponse({ error: 'A valid email address and full name are required.' }, 400);
        }

        const result = await provisionConvexUser(
          {
            sessionToken: idToken,
            email,
            password: typeof body?.password === 'string' && body.password.length > 0 ? body.password : undefined,
            displayName,
            role: requestedRole,
            status: body?.status === 'pending' || body?.status === 'suspended' ? body.status : 'active',
            companyName: typeof body?.companyName === 'string' ? body.companyName : undefined,
            phoneNumber: typeof body?.phoneNumber === 'string' ? body.phoneNumber : undefined,
            country: typeof body?.country === 'string' ? body.country : undefined,
            commissionRate: typeof body?.commissionRate === 'number' ? body.commissionRate : undefined,
            discountRate: typeof body?.discountRate === 'number' ? body.discountRate : undefined,
          },
          env
        );
        return jsonResponse({ success: true, user: result }, 200);
      }

      // 9. Admin Backup & Restore on Convex (Superadmin Only)
      if (request.method === 'GET' && pathname === '/api/admin/backup') {
        const sessionToken = getSessionToken(request);
        const superAuth = await verifySuperAdmin(sessionToken, env);
        if (!superAuth.isSuperAdmin) {
          return jsonResponse({ error: 'Unauthorized: Superadmin access required for backups.' }, 403);
        }
        const db = getAdminDb({ ...env, sessionToken });
        const requestedParam = url.searchParams.get('collections') || '';
        const selected = requestedParam
          ? BACKUP_COLLECTIONS.filter((c) => requestedParam.split(',').map((s) => s.trim()).includes(c))
          : BACKUP_COLLECTIONS;

        const data: Record<string, any[]> = {};
        let totalDocs = 0;
        for (const col of selected) {
          const snap = await db.collection(col).limit(5000).get();
          totalDocs += snap.size;
          data[col] = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
        }

        const timestamp = new Date().toISOString();
        return jsonResponse(
          {
            metadata: {
              version: '4.0-cloudflare-d1',
              timestamp,
              source: 'Cloudflare D1 CMS Backup',
              totalCollections: selected.length,
              totalDocumentsFound: totalDocs,
              databaseId: 'cloudflare-d1',
              userId: superAuth.decodedToken?.uid || 'unknown',
            },
            data,
          },
          200,
          {
            'Content-Disposition': `attachment; filename=site_d1_backup_${timestamp.split('T')[0]}.json`,
          }
        );
      }

      if (request.method === 'POST' && pathname === '/api/admin/restore/verify') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const superAuth = await verifySuperAdmin(sessionToken, env);
        if (!superAuth.isSuperAdmin) {
          return jsonResponse({ error: 'Unauthorized: Superadmin access required for restore verification.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const report = validateBackupPayload(body, BACKUP_COLLECTIONS);
        return jsonResponse({ dryRun: true, ...report }, report.valid ? 200 : 400);
      }

      if (request.method === 'POST' && pathname === '/api/admin/restore') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const superAuth = await verifySuperAdmin(sessionToken, env);
        if (!superAuth.isSuperAdmin) {
          return jsonResponse({ error: 'Unauthorized: Superadmin access required for restore.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const report = validateBackupPayload(body, BACKUP_COLLECTIONS);
        if (!report.valid) {
          return jsonResponse({ error: 'Invalid backup data provided.', report }, 400);
        }
        if (body?.dryRun === true) {
          return jsonResponse({
            message: 'Dry-run restore verification passed. No records were modified.',
            dryRun: true,
            report,
          });
        }

        const allowedSet = new Set<string>(BACKUP_COLLECTIONS);
        const sourceCollections = (body.data || body.collections) as Record<string, any[]>;
        const db = getAdminDb({ ...env, sessionToken });
        const stats: Record<string, number> = {};
        for (const [colName, docs] of Object.entries(sourceCollections)) {
          if (!allowedSet.has(colName) || !Array.isArray(docs)) continue;
          let count = 0;
          for (const docData of docs as any[]) {
            const { id, ...cleanData } = docData || {};
            if (typeof id === 'string' && id.trim()) {
              await db.collection(colName).doc(id.trim()).set(cleanData, { merge: true });
              count += 1;
            }
          }
          stats[colName] = count;
        }
        return jsonResponse({
          message: 'Restore completed successfully',
          stats,
          warnings: report.warnings,
        });
      }

      // 9b. Admin Cloudinary Account-to-Account & Legacy Storage Image Importer
      if (
        request.method === 'GET' &&
        (pathname === '/api/admin/cloudinary-migration/status' ||
          pathname === '/api/admin/r2-migration/status')
      ) {
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const status = await getCloudinaryMigrationStatus({ ...env, sessionToken });
        return jsonResponse(status, 200);
      }

      if (
        request.method === 'POST' &&
        (pathname === '/api/admin/cloudinary-migration/test' ||
          pathname === '/api/admin/r2-migration/test')
      ) {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const adminAuth = await verifyAdmin(getSessionToken(request), env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const result = await testCloudinaryMigrationConnection(env);
        return jsonResponse(result, result.ok ? 200 : 400);
      }

      if (
        request.method === 'GET' &&
        (pathname === '/api/admin/cloudinary-migration/scan' ||
          pathname === '/api/admin/r2-migration/scan')
      ) {
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const colsParam = url.searchParams.get('collections') || '';
        const collections = colsParam
          ? colsParam.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined;
        const result = await scanImagesForCloudinaryMigration(collections, { ...env, sessionToken });
        return jsonResponse(result, 200);
      }

      if (
        request.method === 'POST' &&
        (pathname === '/api/admin/cloudinary-migration/transfer' ||
          pathname === '/api/admin/r2-migration/transfer')
      ) {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const adminAuth = await verifyAdmin(getSessionToken(request), env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const urls = Array.isArray(body?.urls) ? body.urls : [];
        const folder =
          typeof body?.folder === 'string' && body.folder.trim() ? body.folder.trim() : undefined;
        const oldSiteOrigin =
          typeof body?.oldSiteOrigin === 'string'
            ? body.oldSiteOrigin.trim()
            : typeof body?.legacySiteOrigin === 'string'
            ? body.legacySiteOrigin.trim()
            : undefined;
        const result = await transferUrlsToNewCloudinary({
          urls,
          folder,
          oldSiteOrigin,
          env,
        });
        return jsonResponse(result, 200);
      }

      if (
        request.method === 'POST' &&
        (pathname === '/api/admin/cloudinary-migration/import-json-batch' ||
          pathname === '/api/admin/r2-migration/import-json-batch')
      ) {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const adminAuth = await verifyAdmin(getSessionToken(request), env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const items = Array.isArray(body?.items) ? body.items : [];
        const folder =
          typeof body?.folder === 'string' && body.folder.trim() ? body.folder.trim() : undefined;
        const result = await importJsonBatchToCloudinary({ items, folder, env });
        return jsonResponse(result, 200);
      }

      if (
        request.method === 'POST' &&
        (pathname === '/api/admin/cloudinary-migration/rewrite' ||
          pathname === '/api/admin/r2-migration/rewrite')
      ) {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const urlMap =
          body?.urlMap && typeof body.urlMap === 'object'
            ? body.urlMap
            : body?.mapping && typeof body.mapping === 'object'
            ? body.mapping
            : {};
        const collections = Array.isArray(body?.collections)
          ? body.collections.filter((c: unknown) => typeof c === 'string')
          : undefined;
        const result = await rewriteD1ImageUrls({
          urlMap,
          collections,
          dryRun: Boolean(body?.dryRun),
          env: { ...env, sessionToken },
        });
        return jsonResponse(result, 200);
      }

      // 10. Edge Email Delivery & Diagnostics
      if (request.method === 'POST' && pathname === '/api/send-email') {
        return await handleSendEmailEdge(request, url, env, scheduleBackground, requestId);
      }

      if (request.method === 'GET' && pathname === '/api/admin/email-diagnostic') {
        return await handleEmailDiagnosticEdge(request, url, env);
      }

      // 10-checkout. Authoritative Coupon Validation, Booking Creation, Guest Tracking & PayPal v2 Verification
      if (request.method === 'POST' && pathname === '/api/coupons/validate') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        try {
          const body = await request.json();
          if (hasUnsafeKeys(body)) {
            return jsonResponse({ error: 'Invalid request payload.' }, 400);
          }
          const result = await validateCouponServer(
            String(body?.code || ''),
            Number(body?.packageTotal || 0),
            env
          );
          if (!result.valid) {
            return jsonResponse(
              { valid: false, error: result.error || 'Invalid or expired coupon code.' },
              400
            );
          }
          return jsonResponse(result, 200);
        } catch (err: any) {
          const isControlled = err instanceof CheckoutServiceError;
          const status = isControlled ? err.status : 500;
          return jsonResponse(
            { valid: false, error: isControlled ? err.message : 'Failed to validate coupon.' },
            status
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/bookings/create') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        try {
          const body = await request.json();
          if (hasUnsafeKeys(body)) {
            return jsonResponse({ error: 'Invalid request payload.' }, 400);
          }
          const token = getSessionToken(request);
          const caller = token ? await verifySessionDetails(token, env) : null;
          const result = await createVerifiedBookingServer(body, caller, env);
          return jsonResponse(result, 200);
        } catch (err: any) {
          const isControlled = err instanceof CheckoutServiceError;
          const status = isControlled ? err.status : 500;
          if (!isControlled) console.error('[Worker Bookings Create Error]:', err?.message || err);
          return jsonResponse(
            { error: isControlled ? err.message : 'Failed to finalize booking.' },
            status
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/bookings/track') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        try {
          const body = await request.json();
          if (hasUnsafeKeys(body)) {
            return jsonResponse({ error: 'Invalid request payload.' }, 400);
          }
          const result = await trackBookingServer(
            String(body?.bookingId || ''),
            String(body?.email || ''),
            env
          );
          return jsonResponse(result, 200);
        } catch (err: any) {
          const isControlled = err instanceof CheckoutServiceError;
          const status = isControlled ? err.status : 500;
          if (!isControlled) console.error('[Worker Bookings Track Error]:', err?.message || err);
          return jsonResponse(
            { error: isControlled ? err.message : 'Booking lookup failed.' },
            status
          );
        }
      }

      if (request.method === 'GET' && pathname.startsWith('/api/bookings/voucher/')) {
        try {
          const bookingId = decodeURIComponent(
            pathname.replace(/^\/api\/bookings\/voucher\//, '').split('/')[0] || ''
          );
          const voucherToken = url.searchParams.get('token') || '';
          const sessionToken = getSessionToken(request);
          const caller = sessionToken ? await verifySessionDetails(sessionToken, env) : null;
          const result = await getBookingVoucherServer(bookingId, voucherToken, caller, env);
          return jsonResponse(result, 200);
        } catch (err: any) {
          const isControlled = err instanceof CheckoutServiceError;
          const status = isControlled ? err.status : 500;
          if (!isControlled) console.error('[Worker Voucher Error]:', err?.message || err);
          return jsonResponse(
            { error: isControlled ? err.message : 'Unable to load booking voucher.' },
            status
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/paypal/create-order') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        try {
          const body = await request.json();
          if (hasUnsafeKeys(body)) {
            return jsonResponse({ error: 'Invalid request payload.' }, 400);
          }
          const token = getSessionToken(request);
          const caller = token ? await verifySessionDetails(token, env) : null;
          const result = await createPayPalOrderServer(body, caller, env);
          return jsonResponse(result, 200);
        } catch (err: any) {
          const isControlled = err instanceof CheckoutServiceError;
          const status = isControlled ? err.status : 500;
          if (!isControlled) console.error('[Worker PayPal Create Error]:', err?.message || err);
          return jsonResponse(
            { error: isControlled ? err.message : 'Failed to create PayPal order.' },
            status
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/paypal/capture-order') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        try {
          const body = await request.json();
          if (hasUnsafeKeys(body)) {
            return jsonResponse({ error: 'Invalid request payload.' }, 400);
          }
          const token = getSessionToken(request);
          const caller = token ? await verifySessionDetails(token, env) : null;
          const result = await capturePayPalOrderServer(
            String(body?.orderId || ''),
            body?.checkout,
            caller,
            env
          );
          return jsonResponse(result, 200);
        } catch (err: any) {
          const isControlled = err instanceof CheckoutServiceError;
          const status = isControlled ? err.status : 500;
          if (!isControlled) console.error('[Worker PayPal Capture Error]:', err?.message || err);
          return jsonResponse(
            { error: isControlled ? err.message : 'Failed to verify PayPal payment.' },
            status
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/admin/paypal/test') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: adminAuth.error || 'Unauthorized: Admin access required.' }, 403);
        }
        const result = await testPayPalConnectionServer(env);
        return jsonResponse(result, result.ok ? 200 : 400);
      }

      // 10a. Edge WhatsApp Automation Route (graceful no-op when WhatsApp gateway is not configured on edge)
      if (request.method === 'POST' && pathname === '/api/send-whatsapp') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        return jsonResponse(
          {
            success: true,
            skipped: true,
            reason: 'WhatsApp automation is disabled or not configured on Cloudflare Workers edge.',
          },
          200
        );
      }

      // 10b. Multi-Provider AI Status & Connection Testing (Admin Only)
      if (request.method === 'GET' && pathname === '/api/ai/providers') {
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: adminAuth.error || 'Unauthorized: Admin access required.' }, 403);
        }
        const status = await getAiProvidersStatus({
          ...(env as unknown as Record<string, any>),
          ...(sessionToken ? { sessionToken } : {}),
        });
        return jsonResponse(status, 200);
      }

      if (request.method === 'POST' && pathname === '/api/ai/test-provider') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: adminAuth.error || 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const providerId = body?.providerId;
        const model = typeof body?.model === 'string' ? body.model.trim() : undefined;
        if (!isAiProviderId(providerId)) {
          return jsonResponse({ error: 'Invalid AI provider ID.' }, 400);
        }
        const result = await testAiProviderConnection({
          providerId,
          model,
          env: {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          },
        });
        return jsonResponse(result, result.ok ? 200 : 502);
      }

      // 10c. AI Tour JSON Generator & AI Suggestion Tools (Admin Only)
      if (request.method === 'GET' && pathname === '/api/gemini/generate-tour-json') {
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const status = await getAiProvidersStatus({
          ...(env as unknown as Record<string, any>),
          ...(sessionToken ? { sessionToken } : {}),
        });
        return jsonResponse(status, 200);
      }

      if (request.method === 'POST' && pathname === '/api/gemini/generate-tour-json') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await generateEnhancedTourJson(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate enhanced Tour JSON.' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/tour-from-url') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        if (!body?.url || !String(body.url).trim()) {
          return jsonResponse({ error: 'Website URL is required.' }, 400);
        }
        try {
          const result = await generateTourJsonFromUrl(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate Tour JSON from URL.' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/tour-from-document') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        if (!body?.documentText || !String(body.documentText).trim()) {
          return jsonResponse({ error: 'Document text is required.' }, 400);
        }
        try {
          const result = await generateTourJsonFromDocument(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate Tour JSON from document.' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/suggest-tour-draft') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await suggestTourDraft(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate AI tour suggestion.' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/generate-bulk-reviews') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await generateBulkReviews(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate bulk AI reviews.' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/generate-bulk-blogs') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await generateBulkBlogs(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate bulk AI blog posts.' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/suggest-blog-topics') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        try {
          const result = await suggestFreshBlogTopics(body || {}, {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          });
          return jsonResponse(result, 200);
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to suggest fresh blog topics.' },
            safeStatus
          );
        }
      }

      // 10d. AI Tour, Blog, Itinerary, Booking Extraction, AI Hub & Concierge Routes
      if (request.method === 'POST' && pathname === '/api/gemini/generate-tour') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const { prompt, aiProvider } = body || {};
        if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
          return jsonResponse({ error: 'Missing required field: prompt' }, 400);
        }
        try {
          const result = await callStructuredAiJson({
            prompt: prompt.slice(0, 25_000),
            systemInstruction: `You are a professional travel tour designer for a luxury tour company in Bali.
Your task is to take a rough prompt or itinerary list and transform it into a highly detailed, professional tour description.
Use a storytelling, authentic, and conversational tone.
The first item in the itinerary MUST ALWAYS be "Pick up from the hotel" and the last item MUST ALWAYS be "Back to hotel".
The output MUST be in valid JSON format according to the schema provided.`,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                duration: { type: Type.STRING },
                highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                inclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
                exclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
                itinerary: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      day: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                    },
                    required: ['day', 'title', 'description'],
                  },
                },
                importantInfo: { type: Type.STRING },
              },
              required: [
                'title',
                'description',
                'duration',
                'highlights',
                'inclusions',
                'exclusions',
                'itinerary',
              ],
            },
            schemaHint: `{
  "title": "string",
  "description": "string",
  "duration": "string",
  "highlights": ["string"],
  "inclusions": ["string"],
  "exclusions": ["string"],
  "itinerary": [{ "day": 1, "title": "string", "description": "string" }],
  "importantInfo": "string"
}`,
            providerPreference: aiProvider || 'auto',
            env: {
              ...(env as unknown as Record<string, any>),
              ...(sessionToken ? { sessionToken } : {}),
            },
          });
          return jsonResponse({
            ...result.parsed,
            providerUsed: result.providerUsed,
            providerName: result.providerName,
            modelUsed: result.modelUsed,
          });
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate tour' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/generate-blog') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const { prompt, aiProvider } = body || {};
        if (!prompt) {
          return jsonResponse({ error: 'Missing required field: prompt' }, 400);
        }
        try {
          const workerEnvWithToken = {
            ...(env as unknown as Record<string, any>),
            ...(sessionToken ? { sessionToken } : {}),
          };
          const existingPosts = await loadExistingBlogSummaries(workerEnvWithToken);
          const existingContext =
            existingPosts.length > 0
              ? `\n\nExisting blog posts already on this site (make sure your title and angle are original and do not repeat any of these):\n${existingPosts
                  .slice(0, 60)
                  .map((p) => `- ${p.title.slice(0, 120)}`)
                  .join('\n')}`
              : '';
          const result = await callStructuredAiJson({
            prompt: `${prompt}${existingContext}`,
            systemInstruction: `You are a professional travel blogger and SEO expert.
Write high-quality, engaging, and SEO-optimized blog posts about Bali and travel.
Use proper HTML formatting inside the 'content' field (h2, h3, p, ul, li) for readability (600-800+ words).
The output MUST be in valid JSON format including title, excerpt, full HTML content, category, and tags.`,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                excerpt: { type: Type.STRING },
                content: { type: Type.STRING },
                category: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['title', 'excerpt', 'content', 'category', 'tags'],
            },
            schemaHint: `{
  "title": "string",
  "excerpt": "string",
  "content": "<h2>...</h2><p>...</p>",
  "category": "Travel Guide",
  "tags": ["Bali", "Hiking"]
}`,
            providerPreference: aiProvider || 'auto',
            env: {
              ...(env as unknown as Record<string, any>),
              ...(sessionToken ? { sessionToken } : {}),
            },
          });
          const parsed = result.parsed || {};
          const cleanHtml = sanitizeRichHtmlServerSafe(String(parsed.content || '')).trim();
          return jsonResponse({
            title: String(parsed.title || '').trim(),
            excerpt: String(parsed.excerpt || '').trim(),
            content: cleanHtml,
            category: String(parsed.category || 'Travel Guide').trim(),
            tags: Array.isArray(parsed.tags)
              ? parsed.tags.map((t: any) => String(t).trim()).filter(Boolean)
              : [],
            providerUsed: result.providerUsed,
            providerName: result.providerName,
            modelUsed: result.modelUsed,
          });
        } catch (err: any) {
          const status = Number(err?.statusCode);
          const safeStatus = status >= 400 && status < 500 ? status : 500;
          return jsonResponse(
            { error: safeStatus < 500 && err?.message ? String(err.message) : 'Failed to generate blog post' },
            safeStatus
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/generate-itinerary') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        if (hasUnsafeKeys(body)) {
          return jsonResponse({ error: 'Invalid request payload.' }, 400);
        }
        const { userData } = body || {};
        if (!userData || typeof userData !== 'object' || Array.isArray(userData)) {
          return jsonResponse({ error: 'Missing required field: userData' }, 400);
        }
        if (JSON.stringify(userData).length > 4000) {
          return jsonResponse({ error: 'Itinerary preferences payload is too large.' }, 400);
        }
        const normalizedReq = normalizeItineraryRequest(userData);
        let availableTours: any[] = [];
        if (isConvexServerConfigured(env)) {
          try {
            const db = getAdminDb(env);
            const toursSnap = await db
              .collection('tours')
              .where('status', 'in', ['active', 'published'])
              .limit(15)
              .get();
            if (!toursSnap.empty) {
              availableTours = toursSnap.docs.map((doc: any) => ({
                id: doc.id,
                title: doc.data().title,
                slug: doc.data().slug,
                category: doc.data().category,
                highlights: Array.isArray(doc.data().highlights) ? doc.data().highlights.join(', ') : '',
              }));
            }
          } catch {
            // proceed without catalog context
          }
        }
        try {
          const { systemInstruction, prompt, schemaHint } = buildItineraryPrompt(normalizedReq, availableTours);
          const result = await callStructuredAiJson({
            prompt,
            systemInstruction,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                planTitle: { type: Type.STRING },
                summary: { type: Type.STRING },
                dailyPlans: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      day: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      activities: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            time: { type: Type.STRING },
                            title: { type: Type.STRING },
                            description: { type: Type.STRING },
                            type: { type: Type.STRING, enum: ['activity', 'hotel', 'meal', 'transport'] },
                          },
                          required: ['time', 'title', 'description', 'type'],
                        },
                      },
                      accommodationRecommendation: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          reason: { type: Type.STRING },
                          estimatedPrice: { type: Type.STRING },
                        },
                        required: ['name', 'reason'],
                      },
                    },
                    required: ['day', 'title', 'activities', 'accommodationRecommendation'],
                  },
                },
                recommendedTours: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      tourId: { type: Type.STRING },
                      title: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      slug: { type: Type.STRING },
                    },
                  },
                },
                estimatedTotalBudget: {
                  type: Type.OBJECT,
                  properties: {
                    amount: { type: Type.STRING },
                    breakdown: { type: Type.STRING },
                  },
                },
                travelTips: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['planTitle', 'summary', 'dailyPlans', 'recommendedTours', 'estimatedTotalBudget', 'travelTips'],
            },
            schemaHint,
            providerPreference: 'auto',
            env: env as unknown as Record<string, any>,
          });
          const normalized = normalizeItineraryResponse(result.parsed, normalizedReq, availableTours);
          return jsonResponse({
            ...normalized,
            providerUsed: result.providerUsed,
            providerName: result.providerName,
            modelUsed: result.modelUsed,
          });
        } catch (err: any) {
          return jsonResponse({ error: err?.message || 'Failed to generate itinerary' }, err?.statusCode || 500);
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/extract-booking') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const { emailText, aiProvider } = body || {};
        if (!emailText || typeof emailText !== 'string' || !emailText.trim()) {
          return jsonResponse({ error: 'Missing required field: emailText' }, 400);
        }
        try {
          const result = await callStructuredAiJson({
            prompt: `EXTRACT BOOKING DATA FROM THE FOLLOWING EMAIL TEXT:\n"""\n${emailText.slice(0, 25_000)}\n"""`,
            systemInstruction:
              'You are a specialized booking data extractor for Klook, Viator, GetYourGuide, and direct tour bookings. Return valid JSON.',
            schemaHint: `{
  "customerName": "string",
  "customerEmail": "string",
  "customerPhone": "string",
  "tourTitle": "string",
  "date": "YYYY-MM-DD",
  "time": "string",
  "adults": 2,
  "children": 0,
  "totalAmount": 100,
  "currency": "USD",
  "packageName": "string",
  "specialRequirements": "string",
  "bookingReference": "string",
  "source": "Klook"
}`,
            providerPreference: aiProvider || 'auto',
            env: {
              ...(env as unknown as Record<string, any>),
              ...(sessionToken ? { sessionToken } : {}),
            },
          });
          return jsonResponse({
            ...result.parsed,
            providerUsed: result.providerUsed,
            providerName: result.providerName,
            modelUsed: result.modelUsed,
          });
        } catch (err: any) {
          return jsonResponse(
            { error: err?.message || 'Failed to extract booking from email' },
            err?.statusCode || 500
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/admin/generate-ai-hub') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const sessionToken = getSessionToken(request);
        const adminAuth = await verifyAdmin(sessionToken, env);
        if (!adminAuth.isAdmin) {
          return jsonResponse({ error: 'Unauthorized: Admin access required.' }, 403);
        }
        const body: any = await request.json().catch(() => ({}));
        const { type, prompt, category, aiProvider } = body || {};
        if (!type || !prompt || !category) {
          return jsonResponse({ error: 'Missing required fields: type, prompt, category.' }, 400);
        }
        const adminAiEnv = {
          ...(env as unknown as Record<string, any>),
          ...(sessionToken ? { sessionToken } : {}),
        };
        try {
          if (type === 'faq') {
            const result = await callStructuredAiJson({
              prompt: `Create exactly 3 relevant, human questions and detailed expert answers about: "${prompt}" in category "${category}".`,
              systemInstruction:
                'You are an expert Bali SEO content generator. Return strictly valid JSON.',
              schemaHint: '{"faqs":[{"question":"...","answer":"..."}]}',
              providerPreference: aiProvider || 'auto',
              env: adminAiEnv,
            });
            const faqList = Array.isArray(result.parsed)
              ? result.parsed
              : Array.isArray(result.parsed?.faqs)
              ? result.parsed.faqs
              : [];
            return jsonResponse({
              data: faqList,
              providerUsed: result.providerUsed,
              providerName: result.providerName,
              modelUsed: result.modelUsed,
            });
          } else {
            const result = await callStructuredAiJson({
              prompt: `Create a single actionable, detailed Travel Tip about "${prompt}" under category "${category}".`,
              systemInstruction:
                'You are an expert Bali Travel Advisor. Return strictly valid JSON.',
              schemaHint: '{"title":"...","content":"..."}',
              providerPreference: aiProvider || 'auto',
              env: adminAiEnv,
            });
            return jsonResponse({
              data: result.parsed,
              providerUsed: result.providerUsed,
              providerName: result.providerName,
              modelUsed: result.modelUsed,
            });
          }
        } catch (err: any) {
          return jsonResponse(
            { error: err?.message || 'Failed to generate AI contents.' },
            err?.statusCode || 500
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/gemini/ask-concierge') {
        const body: any = await request.json().catch(() => ({}));
        if (hasUnsafeKeys(body)) {
          return jsonResponse({ error: 'Invalid request payload.' }, 400);
        }
        const rawQuery = body?.query;
        if (!rawQuery || typeof rawQuery !== 'string') {
          return jsonResponse({ error: 'Missing query or invalid input.' }, 400);
        }
        const query = rawQuery.trim();
        if (!query || query.length > 1000) {
          return jsonResponse({ error: 'Query must be between 1 and 1000 characters.' }, 400);
        }
        const conciergeSystemPrompt = `You are the AI Travel Concierge for a premium Bali tour operator and local adventure curator. Answer tourist questions with warm Balinese hospitality, accurate local detail, and clear paragraphs.`;
        try {
          const status = await getAiProvidersStatus(env as unknown as Record<string, any>);
          const prefersGeminiFirst = status.activeChain[0] === 'gemini';
          if (prefersGeminiFirst) {
            const geminiClient = getGeminiServerClient(env as unknown as Record<string, any>);
            if (geminiClient) {
              const geminiProviderCfg = status.providers.find((p) => p.id === 'gemini');
              const candidateModels = Array.from(
                new Set([
                  sanitizeGeminiModel(geminiProviderCfg?.model || 'gemini-4-hydrogen'),
                  'gemini-4-hydrogen',
                  'gemini-3.5-flash-lite',
                ])
              );
              for (const model of candidateModels) {
                try {
                  const response = await geminiClient.models.generateContent({
                    model,
                    contents: query,
                    config: {
                      systemInstruction: conciergeSystemPrompt,
                      tools: [{ googleSearch: {} }],
                    },
                  });
                  const answer = response.text || '';
                  if (answer.trim()) {
                    const sources: { title: string; url: string }[] = [];
                    const groundingChunks =
                      response.candidates?.[0]?.groundingMetadata?.groundingChunks;
                    if (Array.isArray(groundingChunks)) {
                      groundingChunks.forEach((chunk: any) => {
                        const web = chunk?.web;
                        if (web?.uri) {
                          sources.push({ title: web.title || 'Reference Source', url: web.uri });
                        }
                      });
                    }
                    const uniqueSources = Array.from(
                      new Map(sources.map((item) => [item.url, item])).values()
                    );
                    return jsonResponse({
                      answer,
                      sources: uniqueSources,
                      fellBack: false,
                      providerUsed: 'gemini',
                      modelUsed: model,
                    });
                  }
                } catch {
                  // Try next Gemini model or fall back to multi-provider router
                }
              }
            }
          }
          const textResult = await callAiText({
            prompt: query,
            systemInstruction: conciergeSystemPrompt,
            providerPreference: 'auto',
            env: env as unknown as Record<string, any>,
          });
          return jsonResponse({
            answer: textResult.text,
            sources: [],
            fellBack: true,
            providerUsed: textResult.providerUsed,
            providerName: textResult.providerName,
            modelUsed: textResult.modelUsed,
          });
        } catch (err: any) {
          return jsonResponse(
            { error: 'Failed to process chat consultation.' },
            err?.statusCode || 500
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/chatbot') {
        const body: any = await request.json().catch(() => ({}));
        if (hasUnsafeKeys(body)) {
          return jsonResponse({ error: 'Invalid request payload.' }, 400);
        }
        const messages = Array.isArray(body?.messages) ? body.messages : [];
        const origin = `${url.protocol}//${url.host}`;
        try {
          const result = await handleChatbotRequest(
            messages,
            origin,
            env as unknown as Record<string, any>
          );
          return jsonResponse(result, 200);
        } catch (err: any) {
          return jsonResponse(
            { error: 'Failed to process chatbot request.' },
            err?.statusCode || 500
          );
        }
      }

      if (request.method === 'POST' && pathname === '/api/admin/invalidate-seo-cache') {
        if (!isCsrfSafe(request, url)) {
          return jsonResponse({ error: 'Forbidden: Invalid request origin.' }, 403);
        }
        const authCheck = await verifyAdmin(getSessionToken(request), env);
        if (!authCheck.isAdmin) {
          return jsonResponse({ error: authCheck.error || 'Unauthorized' }, 403);
        }
        SETTINGS_BOOTSTRAP_CACHE.clear();
        HOME_BOOTSTRAP_CACHE.clear();
        AGENT_CATALOG_CACHE.clear();
        SITEMAP_XML_CACHE.clear();
        return jsonResponse({ ok: true, invalidatedAt: new Date().toISOString() }, 200);
      }

      // 11. Dynamic Sitemap & AI Agent Discoverability (ARD v0.91, llms.txt, llms-full.txt, catalog JSON, robots.txt)
      if (request.method === 'GET' && pathname === '/sitemap.xml') {
        return await handleSitemap(url, env);
      }

      if (request.method === 'GET' && pathname === '/robots.txt') {
        const origin = `${url.protocol}//${url.host}`;
        return new Response(buildRobotsTxt(origin), {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=300, s-maxage=3600',
          },
        });
      }

      if (
        request.method === 'GET' &&
        (pathname === '/.well-known/ard.json' ||
          pathname === '/llms.txt' ||
          pathname === '/llms-full.txt' ||
          pathname === '/api/ai/catalog.json')
      ) {
        const origin = `${url.protocol}//${url.host}`;
        const db = isConvexServerConfigured(env) ? getAdminDb(env) : null;
        const snapshot = await loadAgentCatalogSnapshot(db, origin);

        if (pathname === '/.well-known/ard.json') {
          const manifest = buildArdManifest(url, snapshot);
          return new Response(JSON.stringify(manifest, null, 2), {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=300, s-maxage=600',
              'Access-Control-Allow-Origin': '*',
            },
          });
        }

        if (pathname === '/api/ai/catalog.json') {
          const catalog = buildPublicAiCatalogJson(origin, snapshot);
          return new Response(JSON.stringify(catalog, null, 2), {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=300, s-maxage=600',
              'Access-Control-Allow-Origin': '*',
            },
          });
        }

        const markdown =
          pathname === '/llms-full.txt'
            ? buildLlmsFullTxt(origin, snapshot)
            : buildLlmsTxt(origin, snapshot);
        return new Response(markdown, {
          status: 200,
          headers: {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Cache-Control': 'public, max-age=300, s-maxage=600',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      // 12. Unknown /api/* route
      if (pathname.startsWith('/api/')) {
        return jsonResponse({ error: `API route not found: ${pathname}` }, 404);
      }

      // 12b. Dynamic Web App Manifest reflecting live siteName from Settings
      if (pathname === '/manifest.json' && request.method === 'GET') {
        let settingsData: Record<string, any> | null = SETTINGS_BOOTSTRAP_CACHE.get('general') || null;
        if (!settingsData && isConvexServerConfigured(env)) {
          try {
            const db = getAdminDb(env);
            const snap: any = await Promise.race([
              db.collection('settings').doc('general').get(),
              new Promise((_, reject) => setTimeout(() => reject(new Error('manifest_timeout')), 1200)),
            ]);
            if (snap?.exists) {
              settingsData = (snap.data() || {}) as Record<string, any>;
              SETTINGS_BOOTSTRAP_CACHE.set('general', settingsData, 60_000);
            }
          } catch {
            // Fall through to clean defaults
          }
        }
        const manifestSiteName =
          (typeof settingsData?.siteName === 'string' && settingsData.siteName.trim()) || 'Private Tours';
        const manifestDesc =
          (typeof settingsData?.siteDescription === 'string' && settingsData.siteDescription.trim()) ||
          `${manifestSiteName} — Curated Private Tours & Local Experiences`;
        return new Response(
          JSON.stringify(
            {
              name: manifestSiteName,
              short_name: manifestSiteName,
              description: manifestDesc,
              start_url: '/',
              display: 'standalone',
              background_color: settingsData?.backgroundColor || '#FAF7F2',
              theme_color: settingsData?.secondaryColor || '#163326',
              orientation: 'portrait-primary',
            },
            null,
            2
          ),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/manifest+json; charset=utf-8',
              'Cache-Control': 'public, max-age=300, s-maxage=600',
            },
          }
        );
      }

      // 13. Static assets & missing hashed bundle guard (NEVER return text/html for missing JS/CSS chunks!)
      const looksLikeStaticAsset = /\.[a-z0-9]{2,8}$/i.test(pathname);
      if (pathname.startsWith('/assets/') || looksLikeStaticAsset) {
        const assetRes = await env.ASSETS.fetch(request);
        const assetContentType = (assetRes.headers.get('content-type') || '').toLowerCase();
        const expectsCodeBundle = /\.(m?js|css|map|wasm|json)$/i.test(pathname);
        if (!assetRes.ok || (expectsCodeBundle && assetContentType.includes('text/html'))) {
          return new Response('Asset not found', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'no-store, no-cache, must-revalidate',
            },
          });
        }
        return assetRes;
      }

      // 14. Dashboards, auth, and checkout routes: inject live siteName/theme bootstrap with strict no-cache headers
      const isNoCacheSpaRoute =
        pathname.startsWith('/admin') ||
        pathname.startsWith('/supplier') ||
        pathname.startsWith('/agent') ||
        pathname.startsWith('/customer') ||
        pathname === '/login' ||
        pathname.startsWith('/checkout') ||
        pathname.startsWith('/booking-success') ||
        pathname.startsWith('/booking-confirmation');

      if (request.method === 'GET' && isNoCacheSpaRoute) {
        return await serveWithEdgeSeo(request, url, env, { noCache: true });
      }

      // 15. Edge SEO & Theme/Data Bootstrap hydration for all public SPA routes
      if (request.method === 'GET') {
        return await serveWithEdgeSeo(request, url, env);
      }

      return env.ASSETS.fetch(request);
    };

    try {
      const response = await handleRequest();
      if (pathname.startsWith('/api/') && response.status >= 500) {
        recordMonitoredError('api', pathname, response.status, 'Server error response', requestId);
      }
      return withSecurityHeaders(response, isHttps, responseMetaHeaders);
    } catch (err: any) {
      recordMonitoredError('api', pathname, 500, err?.message || 'Unhandled worker error', requestId);
      return withSecurityHeaders(
        jsonResponse({ error: 'Internal server error', requestId }, 500),
        isHttps,
        responseMetaHeaders
      );
    }
  },
};
