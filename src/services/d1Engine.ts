/**
 * Cloudflare D1 SQLite Document Store, RBAC Security Layer & Authentication Engine
 * Replaces Convex backend logic directly inside Cloudflare Workers / Pages Functions (and local Node SQLite).
 * Every SQL query is strictly parameterized via `.prepare(...).bind(...)`.
 */

import {
  resolveD1Database,
  type D1DatabaseLike,
  type D1EnvConfig,
} from './d1Database.ts';

export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

const ALLOWED_ROLES = new Set(['superadmin', 'admin', 'supplier', 'agent', 'customer']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Explicit default-deny public read allowlist
const PUBLIC_READ_COLLECTIONS = new Set([
  'tours',
  'reviews',
  'categories',
  'tour_types',
  'tour_labels',
  'location_meta',
  'guides',
  'global_addons',
  'global_transports',
  'urgency_points',
  'pages',
  'popups',
  'inventory',
  'general_settings',
  'partner_settings',
]);

const PUBLIC_READ_SETTINGS_DOCS = new Set([
  'general',
  'analytics',
  'timeslots',
  'email_public',
  'payment',
]);

const ADMIN_ONLY_READ_COLLECTIONS = new Set([
  'communication_settings',
  'whatsapp_chats',
  'whatsapp_messages',
  'email_logs',
  'inquiries',
  'analytics_pageviews',
  'uploads',
  'paypal_orders',
]);

const ALLOWED_RASTER_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const PAYMENT_SECRET_FIELDS = [
  'paypalSecret',
  'paypalSandboxSecret',
  'stripeSecretKey',
  'webhookSecret',
];

const USER_SELF_EDITABLE_FIELDS = new Set([
  'displayName',
  'phoneNumber',
  'country',
  'photoURL',
  'companyName',
  'bio',
  'address',
  'publicEmail',
  'whatsapp',
  'payoutMethod',
  'wishlist',
  'savedTours',
  'preferences',
  'updatedAt',
]);

// Allowlist mapping logical index fields to actual SQLite column names (prevents SQL identifier injection)
const INDEX_FIELD_TO_COLUMN: Record<string, string> = {
  slug: 'slug',
  status: 'status',
  email: 'email',
  role: 'role',
  tourId: 'tour_id',
  userId: 'user_id',
  supplierId: 'supplier_id',
  'customerData.email': 'customer_email',
  code: 'code',
  chatId: 'chat_id',
  isPublished: 'is_published',
};

export interface VerifiedSessionInfo {
  userId: string;
  email: string;
  role: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isSupplier: boolean;
  emailVerified: boolean;
}

export class D1AuthError extends Error {
  public readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'D1AuthError';
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Crypto & Validation Helpers (Web Crypto API — works on Workers & Node.js)
// ---------------------------------------------------------------------------
export function normalizeEmailSafe(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function isValidEmailSafe(raw: unknown): boolean {
  const email = normalizeEmailSafe(raw);
  return email.length >= 5 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  if (ab.length !== bb.length || ab.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function generateRandomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function generateUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `usr_${generateRandomHex(16)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPassword(
  password: string,
  existingSalt?: string
): Promise<{ hash: string; salt: string }> {
  const salt = existingSalt || generateRandomHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(salt);
  const saltCopy = new Uint8Array(saltBytes.byteLength);
  saltCopy.set(saltBytes);
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return { hash: bytesToHex(new Uint8Array(derived)), salt };
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  storedSalt: string
): Promise<boolean> {
  if (!password || !storedHash || !storedSalt) return false;
  const { hash } = await hashPassword(password, storedSalt);
  return timingSafeEqualStr(hash, storedHash);
}

function getEnvAdminEmail(env?: D1EnvConfig): string {
  const raw =
    env?.ADMIN_EMAIL ??
    (typeof process !== 'undefined' ? process.env?.ADMIN_EMAIL : '') ??
    '';
  return normalizeEmailSafe(raw);
}

function safeParseJson(raw: unknown): Record<string, any> {
  if (typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function extractIndexedFields(collection: string, data: Record<string, any> | null | undefined) {
  const d = data && typeof data === 'object' ? data : {};
  const emailRaw = typeof d.email === 'string' ? d.email.trim().toLowerCase() : null;
  const customerEmailRaw =
    d.customerData && typeof d.customerData.email === 'string'
      ? d.customerData.email.trim().toLowerCase()
      : null;
  const codeRaw = typeof d.code === 'string' ? d.code.trim().toUpperCase() : null;

  return {
    email: emailRaw || null,
    role: typeof d.role === 'string' ? d.role : collection === 'users' ? 'customer' : null,
    status: typeof d.status === 'string' ? d.status : null,
    slug: typeof d.slug === 'string' ? d.slug : null,
    tour_id: typeof d.tourId === 'string' ? d.tourId : null,
    user_id: typeof d.userId === 'string' ? d.userId : null,
    supplier_id: typeof d.supplierId === 'string' ? d.supplierId : null,
    category: typeof d.category === 'string' ? d.category : null,
    location: typeof d.location === 'string' ? d.location : null,
    customer_email: customerEmailRaw || null,
    code: codeRaw || null,
    chat_id: typeof d.chatId === 'string' ? d.chatId : null,
    is_published: typeof d.isPublished === 'boolean' ? (d.isPublished ? 1 : 0) : null,
  };
}

function stripPaymentSecrets(data: Record<string, any> | null | undefined): Record<string, any> {
  if (!data || typeof data !== 'object') return {};
  const clone = { ...data };
  for (const key of PAYMENT_SECRET_FIELDS) {
    delete clone[key];
  }
  return clone;
}

function projectPublicUserDoc(data: Record<string, any> | null | undefined, docId: string): Record<string, any> {
  const d = data && typeof data === 'object' ? data : {};
  return {
    uid: d.uid || docId,
    displayName: typeof d.displayName === 'string' ? d.displayName : '',
    companyName: typeof d.companyName === 'string' ? d.companyName : '',
    photoURL: typeof d.photoURL === 'string' ? d.photoURL : '',
    role: d.role === 'supplier' || d.role === 'agent' ? d.role : 'customer',
    ...(typeof d.publicEmail === 'string' && d.publicEmail ? { publicEmail: d.publicEmail } : {}),
  };
}

function sanitizeReadableDocData(
  collection: string,
  doc: { docId: string; data: any },
  caller: VerifiedSessionInfo | null,
  isServer: boolean
): any {
  if (isServer) return doc.data;

  if (collection === 'settings' && doc.docId === 'payment') {
    return stripPaymentSecrets(doc.data);
  }

  if (collection === 'users') {
    const isSelf = Boolean(
      caller &&
        (doc.docId === caller.userId ||
          (doc.data?.email && normalizeEmailSafe(doc.data.email) === caller.email))
    );
    if (!caller?.isAdmin && !isSelf) {
      return projectPublicUserDoc(doc.data, doc.docId);
    }
  }

  if (collection === 'bookings' && !caller?.isAdmin) {
    const isOwningSupplier = Boolean(caller?.isSupplier && doc.data?.supplierId === caller.userId);
    if (!isOwningSupplier) {
      const cleaned = { ...(doc.data || {}) };
      delete cleaned.merchantFee;
      delete cleaned.supplierEarnings;
      delete cleaned.supplierEmail;
      delete cleaned.payoutStatus;
      delete cleaned.adminNotes;
      delete cleaned.internalNotes;
      return cleaned;
    }
  }

  return doc.data;
}

function canReadDocument(
  collection: string,
  doc: { docId: string; data: any },
  caller: VerifiedSessionInfo | null
): boolean {
  if (caller?.isAdmin) return true;
  if (ADMIN_ONLY_READ_COLLECTIONS.has(collection)) return false;

  if (collection === 'settings') {
    return PUBLIC_READ_SETTINGS_DOCS.has(doc.docId);
  }

  if (collection === 'coupons') {
    return false;
  }

  if (collection === 'bookings') {
    if (!caller) return false;
    const customerEmail = normalizeEmailSafe(doc.data?.customerData?.email);
    return (
      doc.data?.userId === caller.userId ||
      (caller.isSupplier && doc.data?.supplierId === caller.userId) ||
      (caller.emailVerified === true && customerEmail !== '' && customerEmail === caller.email)
    );
  }

  if (collection === 'support_tickets' || collection === 'saved_itineraries') {
    return Boolean(caller && doc.data?.userId === caller.userId);
  }
  if (collection === 'payouts') {
    return Boolean(caller && doc.data?.supplierId === caller.userId);
  }
  if (collection === 'posts') {
    const st = doc.data?.status || 'draft';
    return st === 'published' || st === 'active';
  }
  if (collection === 'ai_faqs' || collection === 'ai_tips') {
    return Boolean(doc.data?.isPublished === true);
  }
  if (collection === 'users') {
    if (!caller) {
      return doc.data?.role === 'supplier' || doc.data?.role === 'agent';
    }
    return (
      doc.docId === caller.userId ||
      doc.data?.role === 'supplier' ||
      doc.data?.role === 'agent' ||
      (caller.emailVerified === true &&
        doc.data?.email &&
        normalizeEmailSafe(doc.data.email) === caller.email)
    );
  }

  return PUBLIC_READ_COLLECTIONS.has(collection);
}

async function assertCanWriteDocument(
  db: D1DatabaseLike,
  collection: string,
  docId: string,
  existingData: Record<string, any> | null,
  nextData: Record<string, any>,
  caller: VerifiedSessionInfo | null
): Promise<void> {
  if (collection === 'settings' && (docId === 'access' || docId === 'payment')) {
    if (!caller?.isSuperAdmin) {
      throw new D1AuthError(`Unauthorized: Superadmin privileges required to modify settings/${docId}.`, 403);
    }
    return;
  }

  if (collection === 'users' && caller?.isAdmin) {
    const existingIsSuper =
      existingData?.role === 'superadmin' || existingData?.isSuperAdmin === true;
    const nextIsSuper =
      nextData?.role === 'superadmin' || nextData?.isSuperAdmin === true;
    if ((existingIsSuper || nextIsSuper) && !caller.isSuperAdmin) {
      throw new D1AuthError('Unauthorized: Only a Superadmin can manage Superadmin profiles.', 403);
    }
    return;
  }

  if (caller?.isAdmin) return;

  if (collection === 'email_logs') {
    throw new D1AuthError('Unauthorized: Only server or admin workflows can write email logs.', 403);
  }

  if (collection === 'inquiries' || collection === 'analytics_pageviews') {
    if (existingData) {
      throw new D1AuthError(`Unauthorized: Admin privileges required to modify existing ${collection}.`, 403);
    }
    if (!nextData || typeof nextData !== 'object' || Object.keys(nextData).length === 0) {
      throw new D1AuthError(`Invalid ${collection} payload.`, 400);
    }
    if (collection === 'inquiries') {
      const msg = String(nextData.message || nextData.subject || '').trim();
      const email = normalizeEmailSafe(nextData.email);
      if (!isValidEmailSafe(email) || !msg || msg.length > 5000) {
        throw new D1AuthError('A valid email address and message (up to 5,000 characters) are required for inquiries.', 400);
      }
      if (nextData.name !== undefined && String(nextData.name).length > 160) {
        throw new D1AuthError('Inquiry name must be under 160 characters.', 400);
      }
    }
    return;
  }

  if (collection === 'bookings') {
    if (!existingData) {
      throw new D1AuthError('Unauthorized: New bookings must be created through the verified checkout API.', 403);
    }
    if (!caller) {
      throw new D1AuthError('Authentication required to update an existing booking.', 401);
    }

    const PROTECTED_FINANCIAL_FIELDS = [
      'totalAmount',
      'verifiedPaidAmount',
      'discountAmount',
      'agentDiscount',
      'merchantFee',
      'supplierEarnings',
      'paymentId',
      'paymentIds',
      'paymentMethod',
      'payoutStatus',
      'supplierId',
      'userId',
      'pricingBreakdown',
      'proposedUpdate',
    ];

    if (caller.isSupplier && existingData.supplierId === caller.userId) {
      for (const field of PROTECTED_FINANCIAL_FIELDS) {
        if (
          nextData[field] !== undefined &&
          JSON.stringify(nextData[field]) !== JSON.stringify(existingData[field])
        ) {
          throw new D1AuthError(`Unauthorized: Suppliers cannot modify booking "${field}".`, 403);
        }
      }
      return;
    }

    const existingCustomerEmail = normalizeEmailSafe(existingData.customerData?.email);
    const isOwner = Boolean(
      existingData.userId === caller.userId ||
        (caller.emailVerified === true &&
          existingCustomerEmail !== '' &&
          existingCustomerEmail === caller.email)
    );
    if (isOwner) {
      const OWNER_ALLOWED_FIELDS = new Set([
        'customerData',
        'changeRequest',
        'cancellationRequest',
        'specialRequirements',
        'updatedAt',
      ]);
      for (const key of Object.keys(nextData)) {
        if (
          !OWNER_ALLOWED_FIELDS.has(key) &&
          JSON.stringify(nextData[key]) !== JSON.stringify(existingData[key])
        ) {
          throw new D1AuthError(`Unauthorized: Customers cannot directly modify booking "${key}".`, 403);
        }
      }
      const nextEmail = normalizeEmailSafe(nextData.customerData?.email);
      if (existingCustomerEmail && nextEmail && nextEmail !== existingCustomerEmail) {
        throw new D1AuthError('Unauthorized: Customer email on an existing booking cannot be changed directly.', 403);
      }
      return;
    }

    throw new D1AuthError('Unauthorized: Cannot modify an existing booking.', 403);
  }

  if (collection === 'inventory') {
    if (caller?.isSupplier) {
      const targetTourId = String(existingData?.tourId || nextData?.tourId || '').trim();
      if (!targetTourId) {
        throw new D1AuthError('Unauthorized: Inventory record must reference a valid tourId.', 400);
      }
      if (existingData?.tourId && nextData?.tourId && existingData.tourId !== nextData.tourId) {
        throw new D1AuthError('Unauthorized: Cannot reassign inventory to a different tour.', 403);
      }
      const tourRow = await db
        .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
        .bind('tours', targetTourId)
        .first<{ data: string }>();
      const tourData = tourRow ? safeParseJson(tourRow.data) : null;
      if (!tourData || tourData.supplierId !== caller.userId) {
        throw new D1AuthError('Unauthorized: Suppliers can only manage inventory for their own tours.', 403);
      }
      if (
        nextData.bookedCount !== undefined &&
        (!Number.isInteger(nextData.bookedCount) || nextData.bookedCount < 0 || nextData.bookedCount > 10_000)
      ) {
        throw new D1AuthError('Invalid inventory bookedCount.', 400);
      }
      if (
        nextData.maxCapacity !== undefined &&
        (!Number.isInteger(nextData.maxCapacity) || nextData.maxCapacity < 0 || nextData.maxCapacity > 10_000)
      ) {
        throw new D1AuthError('Invalid inventory maxCapacity.', 400);
      }
      return;
    }
    throw new D1AuthError('Unauthorized: Admin or owning supplier privileges required to modify inventory.', 403);
  }

  if (collection === 'ai_faqs' && existingData?.isPublished === true) {
    const allowedCounterKeys = new Set(['views', 'viewCount', 'helpful', 'helpfulCount', 'notHelpful']);
    for (const key of Object.keys(nextData)) {
      if (key === 'updatedAt') continue;
      if (allowedCounterKeys.has(key)) {
        const prevVal = Number(existingData[key] ?? 0);
        const nextVal = nextData[key];
        if (JSON.stringify(nextVal) === JSON.stringify(existingData[key])) continue;
        if (
          typeof nextVal !== 'number' ||
          !Number.isInteger(nextVal) ||
          nextVal < 0 ||
          nextVal !== (Number.isFinite(prevVal) ? prevVal + 1 : 1)
        ) {
          throw new D1AuthError(`Invalid FAQ counter update for "${key}".`, 400);
        }
        continue;
      }
      if (JSON.stringify(nextData[key]) !== JSON.stringify(existingData[key])) {
        throw new D1AuthError('Unauthorized: Only admins can edit FAQ content.', 403);
      }
    }
    return;
  }

  if (!caller) {
    throw new D1AuthError(`Authentication required to modify "${collection}".`, 401);
  }

  if (collection === 'users') {
    if (docId !== caller.userId) {
      throw new D1AuthError('Unauthorized: You can only update your own profile.', 403);
    }
    const protectedFields = [
      'role',
      'isSuperAdmin',
      'status',
      'commissionRate',
      'discountRate',
      'email',
      'uid',
    ];
    for (const field of protectedFields) {
      if (
        nextData[field] !== undefined &&
        JSON.stringify(nextData[field]) !== JSON.stringify(existingData?.[field])
      ) {
        throw new D1AuthError(`Unauthorized: You cannot modify "${field}" on your own account.`, 403);
      }
    }
    for (const key of Object.keys(nextData)) {
      if (
        !USER_SELF_EDITABLE_FIELDS.has(key) &&
        JSON.stringify(nextData[key]) !== JSON.stringify(existingData?.[key])
      ) {
        throw new D1AuthError(`Unauthorized: Field "${key}" cannot be modified directly.`, 403);
      }
    }
    return;
  }

  if (collection === 'reviews') {
    if ((existingData && existingData.userId !== caller.userId) || nextData.userId !== caller.userId) {
      throw new D1AuthError('Unauthorized: You can only manage your own reviews.', 403);
    }
    if (
      nextData.rating !== undefined &&
      (typeof nextData.rating !== 'number' || !Number.isFinite(nextData.rating) || nextData.rating < 1 || nextData.rating > 5)
    ) {
      throw new D1AuthError('Review rating must be a number between 1 and 5.', 400);
    }
    if (nextData.comment !== undefined && String(nextData.comment).length > 5000) {
      throw new D1AuthError('Review comment must be under 5,000 characters.', 400);
    }
    return;
  }

  if (collection === 'support_tickets' || collection === 'saved_itineraries') {
    if ((existingData && existingData.userId !== caller.userId) || nextData.userId !== caller.userId) {
      throw new D1AuthError(`Unauthorized: You can only manage your own ${collection}.`, 403);
    }
    return;
  }

  if (collection === 'tours' || collection === 'guides') {
    if (caller.isSupplier && nextData.supplierId === caller.userId) {
      if (!existingData || existingData.supplierId === caller.userId) {
        return;
      }
    }
    throw new D1AuthError(`Unauthorized: Only admins or the owning supplier can modify ${collection}.`, 403);
  }

  if (collection === 'uploads') {
    if (existingData) {
      throw new D1AuthError('Unauthorized: Existing upload records cannot be overwritten.', 403);
    }
    // Allow Cloudinary URL metadata records (without inline dataUrl) OR validated raster uploads
    const hasCloudinaryUrl = typeof nextData.url === 'string' && nextData.url.startsWith('https://res.cloudinary.com/');
    if (!hasCloudinaryUrl) {
      const mime = String(nextData.mimetype || nextData.contentType || '').trim().toLowerCase();
      if (!ALLOWED_RASTER_UPLOAD_MIMES.has(mime)) {
        throw new D1AuthError('Unauthorized: Only raster image MIME types are permitted in uploads.', 400);
      }
      if (typeof nextData.dataUrl === 'string') {
        const m = nextData.dataUrl.match(/^data:([^;]+);base64,/i);
        if (!m || !ALLOWED_RASTER_UPLOAD_MIMES.has(m[1].trim().toLowerCase())) {
          throw new D1AuthError('Unauthorized: Invalid image data URL MIME type.', 400);
        }
      }
    }
    return;
  }

  throw new D1AuthError(`Unauthorized: Admin privileges required to modify "${collection}".`, 403);
}

function assertCanDeleteDocument(
  collection: string,
  docId: string,
  existingData: Record<string, any> | null,
  caller: VerifiedSessionInfo | null
): void {
  if (collection === 'users' && (existingData?.role === 'superadmin' || existingData?.isSuperAdmin === true)) {
    if (!caller?.isSuperAdmin) {
      throw new D1AuthError('Unauthorized: Only a Superadmin can delete a Superadmin account.', 403);
    }
    return;
  }
  if (collection === 'settings' && (docId === 'access' || docId === 'payment')) {
    if (!caller?.isSuperAdmin) {
      throw new D1AuthError(`Unauthorized: Only a Superadmin can delete settings/${docId}.`, 403);
    }
    return;
  }
  if (caller?.isAdmin) return;
  if (!caller) {
    throw new D1AuthError(`Authentication required to delete from "${collection}".`, 401);
  }

  if (collection === 'users') {
    if (
      docId === caller.userId ||
      (existingData?.email && normalizeEmailSafe(existingData.email) === caller.email)
    ) {
      return;
    }
  }
  if (collection === 'reviews' && existingData?.userId === caller.userId) return;
  if (collection === 'saved_itineraries' && existingData?.userId === caller.userId) return;
  if ((collection === 'tours' || collection === 'guides') && caller.isSupplier && existingData?.supplierId === caller.userId) {
    return;
  }

  throw new D1AuthError(`Unauthorized: Admin privileges required to delete from "${collection}".`, 403);
}

// ---------------------------------------------------------------------------
// Internal DB Write Helper
// ---------------------------------------------------------------------------
async function rawUpsertDocRow(
  db: D1DatabaseLike,
  collection: string,
  docId: string,
  data: Record<string, any>,
  nowMs: number
): Promise<void> {
  const idx = extractIndexedFields(collection, data);
  const serialized = JSON.stringify(data);
  await db
    .prepare(
      `INSERT INTO documents (
        collection, doc_id, data,
        email, role, status, slug, tour_id, user_id, supplier_id,
        category, location, customer_email, code, chat_id, is_published,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(collection, doc_id) DO UPDATE SET
        data = excluded.data,
        email = excluded.email,
        role = excluded.role,
        status = excluded.status,
        slug = excluded.slug,
        tour_id = excluded.tour_id,
        user_id = excluded.user_id,
        supplier_id = excluded.supplier_id,
        category = excluded.category,
        location = excluded.location,
        customer_email = excluded.customer_email,
        code = excluded.code,
        chat_id = excluded.chat_id,
        is_published = excluded.is_published,
        updated_at = excluded.updated_at`
    )
    .bind(
      collection,
      docId,
      serialized,
      idx.email,
      idx.role,
      idx.status,
      idx.slug,
      idx.tour_id,
      idx.user_id,
      idx.supplier_id,
      idx.category,
      idx.location,
      idx.customer_email,
      idx.code,
      idx.chat_id,
      idx.is_published,
      nowMs,
      nowMs
    )
    .run();
}

// ---------------------------------------------------------------------------
// Session Resolution & Auth Operations (D1 SQLite)
// ---------------------------------------------------------------------------
export async function resolveD1SessionUser(
  db: D1DatabaseLike,
  sessionToken?: string,
  env?: D1EnvConfig
): Promise<VerifiedSessionInfo | null> {
  const token = (sessionToken || '').trim();
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const session = await db
    .prepare('SELECT user_id, email, role, expires_at FROM auth_sessions WHERE token_hash = ? LIMIT 1')
    .bind(tokenHash)
    .first<{ user_id: string; email: string; role: string; expires_at: number }>();

  if (!session || Number(session.expires_at) < Date.now()) {
    return null;
  }

  const account = await db
    .prepare(
      'SELECT user_id, email, display_name, photo_url, role, is_super_admin, status, email_verified FROM auth_accounts WHERE user_id = ? LIMIT 1'
    )
    .bind(session.user_id)
    .first<any>();

  if (!account) return null;

  const userDocRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('users', session.user_id)
    .first<{ data: string }>();
  const userDocData = userDocRow ? safeParseJson(userDocRow.data) : null;

  const status = String(account.status || userDocData?.status || 'active').toLowerCase();
  if (status === 'suspended' || String(userDocData?.status || '').toLowerCase() === 'suspended') {
    return null;
  }

  const emailLower = normalizeEmailSafe(account.email || session.email);
  const accountRole = String(account.role || session.role || 'customer').toLowerCase();
  const envAdminEmail = getEnvAdminEmail(env);
  const isVerifiedAccount = Number(account.email_verified) === 1;

  let isSuperAdmin =
    accountRole === 'superadmin' ||
    Number(account.is_super_admin) === 1 ||
    (isVerifiedAccount && emailLower !== '' && envAdminEmail !== '' && emailLower === envAdminEmail);
  let isAdmin = isSuperAdmin || accountRole === 'admin';

  if (!isAdmin && isVerifiedAccount && emailLower) {
    const accessRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('settings', 'access')
      .first<{ data: string }>();
    const accessData = accessRow ? safeParseJson(accessRow.data) : null;
    if (accessData) {
      const superList: string[] = Array.isArray(accessData.superadminEmails)
        ? accessData.superadminEmails.map((e: any) => normalizeEmailSafe(e))
        : [];
      const adminList: string[] = Array.isArray(accessData.adminEmails)
        ? accessData.adminEmails.map((e: any) => normalizeEmailSafe(e))
        : [];
      if (superList.includes(emailLower)) {
        isSuperAdmin = true;
        isAdmin = true;
      } else if (adminList.includes(emailLower)) {
        isAdmin = true;
      }
    }
  }

  const effectiveRole = isSuperAdmin ? 'superadmin' : isAdmin ? 'admin' : accountRole;
  return {
    userId: session.user_id,
    email: emailLower,
    role: effectiveRole,
    isAdmin,
    isSuperAdmin,
    isSupplier: effectiveRole === 'supplier',
    emailVerified: isVerifiedAccount,
  };
}

async function createSessionForAccount(
  db: D1DatabaseLike,
  userId: string,
  email: string,
  role: string,
  ttlMs = SESSION_TTL_MS
): Promise<{ token: string; expiresAt: number }> {
  const rawToken = generateRandomHex(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const expiresAt = now + ttlMs;
  await db
    .prepare(
      'INSERT INTO auth_sessions (token_hash, user_id, email, role, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .bind(tokenHash, userId, email, role, expiresAt, now)
    .run();
  return { token: rawToken, expiresAt };
}

async function syncAccessRegistry(db: D1DatabaseLike, emailLower: string, role: string): Promise<void> {
  if (role !== 'superadmin' && role !== 'admin') return;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const existingRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('settings', 'access')
    .first<{ data: string }>();
  const existingData = existingRow ? safeParseJson(existingRow.data) : {};

  const superSet = new Set<string>(
    (Array.isArray(existingData.superadminEmails) ? existingData.superadminEmails : [])
      .map((e: any) => normalizeEmailSafe(e))
      .filter(Boolean)
  );
  const adminSet = new Set<string>(
    (Array.isArray(existingData.adminEmails) ? existingData.adminEmails : [])
      .map((e: any) => normalizeEmailSafe(e))
      .filter(Boolean)
  );

  if (role === 'superadmin') {
    superSet.add(emailLower);
    adminSet.delete(emailLower);
  } else {
    adminSet.add(emailLower);
  }

  await rawUpsertDocRow(
    db,
    'settings',
    'access',
    {
      ...existingData,
      superadminEmails: Array.from(superSet),
      adminEmails: Array.from(adminSet),
      updatedAt: nowIso,
    },
    now
  );
}

export async function d1HasAnySuperadmin(env?: D1EnvConfig): Promise<boolean> {
  const db = await resolveD1Database(env);
  if (!db) return false;
  const authSuper = await db
    .prepare('SELECT user_id FROM auth_accounts WHERE role = ? OR is_super_admin = 1 LIMIT 1')
    .bind('superadmin')
    .first();
  if (authSuper) return true;
  const docSuper = await db
    .prepare('SELECT doc_id FROM documents WHERE collection = ? AND role = ? LIMIT 1')
    .bind('users', 'superadmin')
    .first();
  return Boolean(docSuper);
}

export async function d1BootstrapSuperadmin(
  input: { email: string; password: string; displayName?: string },
  env?: D1EnvConfig
) {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);

  const exists = await d1HasAnySuperadmin(env);
  if (exists) {
    throw new D1AuthError(
      'Initial superadmin setup is locked because a superadmin account already exists.',
      403
    );
  }

  const emailLower = normalizeEmailSafe(input.email);
  if (!isValidEmailSafe(emailLower)) {
    throw new D1AuthError('Please provide a valid email address.', 400);
  }
  if (!input.password || input.password.length < 8 || input.password.length > 128) {
    throw new D1AuthError('Password must be between 8 and 128 characters.', 400);
  }

  const displayName = (input.displayName || '').trim().slice(0, 120) || 'Super Admin';
  const { hash, salt } = await hashPassword(input.password);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const existingAccount = await db
    .prepare('SELECT user_id FROM auth_accounts WHERE email = ? LIMIT 1')
    .bind(emailLower)
    .first<{ user_id: string }>();

  let userId: string;
  if (existingAccount) {
    userId = existingAccount.user_id;
    await db
      .prepare(
        `UPDATE auth_accounts
         SET password_hash = ?, password_salt = ?, display_name = ?, role = 'superadmin',
             is_super_admin = 1, status = 'active', email_verified = 1, updated_at = ?
         WHERE user_id = ?`
      )
      .bind(hash, salt, displayName, now, userId)
      .run();
  } else {
    userId = generateUid();
    await db
      .prepare(
        `INSERT INTO auth_accounts (
          user_id, email, password_hash, password_salt, display_name, photo_url,
          role, is_super_admin, status, email_verified, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '', 'superadmin', 1, 'active', 1, ?, ?)`
      )
      .bind(userId, emailLower, hash, salt, displayName, now, now)
      .run();
  }

  const existingDoc = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('users', userId)
    .first<{ data: string }>();
  const userPayload = {
    ...(existingDoc ? safeParseJson(existingDoc.data) : {}),
    uid: userId,
    email: emailLower,
    displayName,
    photoURL: '',
    role: 'superadmin',
    isSuperAdmin: true,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await rawUpsertDocRow(db, 'users', userId, userPayload, now);
  await syncAccessRegistry(db, emailLower, 'superadmin');

  const { token } = await createSessionForAccount(db, userId, emailLower, 'superadmin');
  return {
    token,
    user: {
      uid: userId,
      email: emailLower,
      displayName,
      photoURL: null,
      role: 'superadmin',
      isAdmin: true,
      isSuperAdmin: true,
      emailVerified: true,
    },
  };
}

export async function d1SignUp(
  input: { email: string; password: string; displayName?: string },
  env?: D1EnvConfig
) {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);

  const emailLower = normalizeEmailSafe(input.email);
  if (!isValidEmailSafe(emailLower)) {
    throw new D1AuthError('Please enter a valid email address.', 400);
  }
  if (!input.password || input.password.length < 8 || input.password.length > 128) {
    throw new D1AuthError('Password must be between 8 and 128 characters.', 400);
  }

  const existingAccount = await db
    .prepare('SELECT user_id FROM auth_accounts WHERE email = ? LIMIT 1')
    .bind(emailLower)
    .first();
  if (existingAccount) {
    throw new D1AuthError('An account with this email already exists. Please sign in instead.', 409);
  }

  const displayName = (input.displayName || '').trim().slice(0, 120) || emailLower.split('@')[0];
  const { hash, salt } = await hashPassword(input.password);
  const userId = generateUid();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  await db
    .prepare(
      `INSERT INTO auth_accounts (
        user_id, email, password_hash, password_salt, display_name, photo_url,
        role, is_super_admin, status, email_verified, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, '', 'customer', 0, 'active', 0, ?, ?)`
    )
    .bind(userId, emailLower, hash, salt, displayName, now, now)
    .run();

  const userPayload = {
    uid: userId,
    email: emailLower,
    displayName,
    photoURL: '',
    role: 'customer',
    isSuperAdmin: false,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await rawUpsertDocRow(db, 'users', userId, userPayload, now);

  const { token } = await createSessionForAccount(db, userId, emailLower, 'customer');
  return {
    token,
    user: {
      uid: userId,
      email: emailLower,
      displayName,
      photoURL: null,
      role: 'customer',
      isAdmin: false,
      isSuperAdmin: false,
      emailVerified: false,
    },
  };
}

export async function d1SignIn(
  input: { email: string; password: string },
  env?: D1EnvConfig
) {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);

  const emailLower = normalizeEmailSafe(input.email);
  if (!isValidEmailSafe(emailLower)) {
    throw new D1AuthError('Invalid email or password.', 401);
  }

  const now = Date.now();
  const attemptRow = await db
    .prepare('SELECT email, failed_count, window_start, locked_until FROM auth_login_attempts WHERE email = ? LIMIT 1')
    .bind(emailLower)
    .first<{ email: string; failed_count: number; window_start: number; locked_until: number | null }>();

  if (attemptRow?.locked_until && Number(attemptRow.locked_until) > now) {
    const remainingMins = Math.max(1, Math.ceil((Number(attemptRow.locked_until) - now) / 60_000));
    throw new D1AuthError(
      `Too many failed sign-in attempts. Please wait ${remainingMins} minute${remainingMins === 1 ? '' : 's'} and try again.`,
      429
    );
  }

  const recordFailure = async () => {
    if (!attemptRow) {
      await db
        .prepare(
          'INSERT INTO auth_login_attempts (email, failed_count, window_start, locked_until, updated_at) VALUES (?, 1, ?, NULL, ?)'
        )
        .bind(emailLower, now, now)
        .run();
      return;
    }
    const withinWindow = now - Number(attemptRow.window_start) <= LOGIN_WINDOW_MS;
    const nextCount = withinWindow ? Number(attemptRow.failed_count) + 1 : 1;
    const nextWindowStart = withinWindow ? Number(attemptRow.window_start) : now;
    const lockedUntil = nextCount >= LOGIN_MAX_FAILED_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : null;
    await db
      .prepare(
        'UPDATE auth_login_attempts SET failed_count = ?, window_start = ?, locked_until = ?, updated_at = ? WHERE email = ?'
      )
      .bind(nextCount, nextWindowStart, lockedUntil, now, emailLower)
      .run();
  };

  const account = await db
    .prepare(
      'SELECT user_id, email, password_hash, password_salt, display_name, photo_url, role, is_super_admin, status, email_verified FROM auth_accounts WHERE email = ? LIMIT 1'
    )
    .bind(emailLower)
    .first<any>();

  if (!account) {
    await hashPassword(input.password || 'dummy-password', '00000000000000000000000000000000');
    await recordFailure();
    throw new D1AuthError('Invalid email or password.', 401);
  }

  const valid = await verifyPassword(input.password, account.password_hash, account.password_salt);
  if (!valid) {
    await recordFailure();
    throw new D1AuthError('Invalid email or password.', 401);
  }

  if (account.status === 'suspended') {
    throw new D1AuthError('This account has been suspended. Please contact support.', 403);
  }

  if (attemptRow) {
    await db.prepare('DELETE FROM auth_login_attempts WHERE email = ?').bind(emailLower).run();
  }

  const userDocRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('users', account.user_id)
    .first<{ data: string }>();
  const userDocData = userDocRow ? safeParseJson(userDocRow.data) : null;

  const effectiveRole = String(account.role || userDocData?.role || 'customer');
  const { token } = await createSessionForAccount(db, account.user_id, emailLower, effectiveRole);

  return {
    token,
    user: {
      uid: account.user_id,
      email: emailLower,
      displayName: userDocData?.displayName || account.display_name || null,
      photoURL: userDocData?.photoURL || account.photo_url || null,
      role: effectiveRole,
      isAdmin: effectiveRole === 'admin' || effectiveRole === 'superadmin' || Number(account.is_super_admin) === 1,
      isSuperAdmin: effectiveRole === 'superadmin' || Number(account.is_super_admin) === 1,
      emailVerified: Number(account.email_verified) === 1,
    },
  };
}

export async function d1VerifySession(sessionToken: string, env?: D1EnvConfig) {
  const db = await resolveD1Database(env);
  if (!db) return null;

  const resolved = await resolveD1SessionUser(db, sessionToken, env);
  if (!resolved) return null;

  const account = await db
    .prepare('SELECT display_name, photo_url, email_verified FROM auth_accounts WHERE user_id = ? LIMIT 1')
    .bind(resolved.userId)
    .first<any>();

  const userDocRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('users', resolved.userId)
    .first<{ data: string }>();
  const userDocData = userDocRow ? safeParseJson(userDocRow.data) : null;

  return {
    uid: resolved.userId,
    email: resolved.email,
    displayName: userDocData?.displayName || account?.display_name || null,
    photoURL: userDocData?.photoURL || account?.photo_url || null,
    role: resolved.role,
    isAdmin: resolved.isAdmin,
    isSuperAdmin: resolved.isSuperAdmin,
    emailVerified: Boolean(Number(account?.email_verified ?? 1) === 1),
  };
}

export async function d1SignOut(sessionToken: string, env?: D1EnvConfig): Promise<void> {
  const token = (sessionToken || '').trim();
  if (!token) return;
  const db = await resolveD1Database(env);
  if (!db) return;

  const tokenHash = await sha256Hex(token);
  const session = await db
    .prepare('SELECT user_id FROM auth_sessions WHERE token_hash = ? LIMIT 1')
    .bind(tokenHash)
    .first<{ user_id: string }>();
  if (session) {
    await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(tokenHash).run();
    // Prune expired sessions and short-lived tokens for this user
    await db
      .prepare('DELETE FROM auth_sessions WHERE user_id = ? AND (expires_at < ? OR (expires_at - created_at) <= ?)')
      .bind(session.user_id, Date.now(), 15 * 60 * 1000)
      .run();
  }
}

export async function d1MintShortLivedToken(sessionToken: string, env?: D1EnvConfig) {
  const db = await resolveD1Database(env);
  if (!db) return null;
  const resolved = await resolveD1SessionUser(db, sessionToken, env);
  if (!resolved) return null;

  const now = Date.now();
  await db
    .prepare('DELETE FROM auth_sessions WHERE user_id = ? AND expires_at < ?')
    .bind(resolved.userId, now)
    .run();

  const { token, expiresAt } = await createSessionForAccount(
    db,
    resolved.userId,
    resolved.email,
    resolved.role,
    10 * 60 * 1000
  );
  return { token, expiresAt };
}

export async function d1UpdateProfile(
  sessionToken: string,
  profile: { displayName?: string; photoURL?: string },
  env?: D1EnvConfig
) {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);
  const resolved = await resolveD1SessionUser(db, sessionToken, env);
  if (!resolved) throw new D1AuthError('Authentication required.', 401);

  const now = Date.now();
  const nextName = profile.displayName !== undefined ? profile.displayName.trim().slice(0, 120) : undefined;
  const nextPhoto = profile.photoURL !== undefined ? profile.photoURL.trim().slice(0, 2000) : undefined;

  if (nextName !== undefined || nextPhoto !== undefined) {
    const account = await db
      .prepare('SELECT display_name, photo_url FROM auth_accounts WHERE user_id = ? LIMIT 1')
      .bind(resolved.userId)
      .first<any>();
    if (account) {
      await db
        .prepare('UPDATE auth_accounts SET display_name = ?, photo_url = ?, updated_at = ? WHERE user_id = ?')
        .bind(nextName ?? account.display_name, nextPhoto ?? account.photo_url, now, resolved.userId)
        .run();
    }

    const userDocRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('users', resolved.userId)
      .first<{ data: string }>();
    if (userDocRow) {
      const existingData = safeParseJson(userDocRow.data);
      await rawUpsertDocRow(
        db,
        'users',
        resolved.userId,
        {
          ...existingData,
          ...(nextName !== undefined ? { displayName: nextName } : {}),
          ...(nextPhoto !== undefined ? { photoURL: nextPhoto } : {}),
          updatedAt: new Date(now).toISOString(),
        },
        now
      );
    }
  }
  return { ok: true };
}

export async function d1AdminProvisionUser(
  args: {
    sessionToken?: string;
    isServer?: boolean;
    email: string;
    password?: string;
    displayName: string;
    role: string;
    status?: string;
    companyName?: string;
    phoneNumber?: string;
    country?: string;
    commissionRate?: number;
    discountRate?: number;
  },
  env?: D1EnvConfig
) {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);

  const role = args.role.trim().toLowerCase();
  if (!ALLOWED_ROLES.has(role)) {
    throw new D1AuthError(`Invalid role "${role}".`, 400);
  }

  let caller: VerifiedSessionInfo | null = null;
  if (!args.isServer) {
    caller = await resolveD1SessionUser(db, args.sessionToken, env);
    if (!caller || !caller.isAdmin) {
      throw new D1AuthError('Unauthorized: Admin access required.', 403);
    }
    if (role === 'superadmin' && !caller.isSuperAdmin) {
      throw new D1AuthError('Unauthorized: Only a Superadmin can create or promote Superadmin accounts.', 403);
    }
  }

  const emailLower = normalizeEmailSafe(args.email);
  if (!isValidEmailSafe(emailLower)) {
    throw new D1AuthError('Please provide a valid email address.', 400);
  }

  const displayName = args.displayName.trim().slice(0, 120) || emailLower.split('@')[0];
  const status = args.status === 'pending' || args.status === 'suspended' ? args.status : 'active';
  const password = (args.password || '').trim();
  if (password && (password.length < 8 || password.length > 128)) {
    throw new D1AuthError('Password must be between 8 and 128 characters.', 400);
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const existingAccount = await db
    .prepare('SELECT user_id, role, is_super_admin, status FROM auth_accounts WHERE email = ? LIMIT 1')
    .bind(emailLower)
    .first<any>();

  if (
    !args.isServer &&
    existingAccount &&
    (existingAccount.role === 'superadmin' || Number(existingAccount.is_super_admin) === 1) &&
    !caller?.isSuperAdmin
  ) {
    throw new D1AuthError('Unauthorized: Only a Superadmin can modify an existing Superadmin account.', 403);
  }

  let userId: string;
  let createdAuthUser = false;
  let updatedExistingAuthUser = false;

  if (existingAccount) {
    userId = existingAccount.user_id;
    const shouldRevokeSessions =
      Boolean(password) || existingAccount.role !== role || existingAccount.status !== status;

    if (password) {
      const { hash, salt } = await hashPassword(password);
      await db
        .prepare(
          `UPDATE auth_accounts
           SET display_name = ?, role = ?, is_super_admin = ?, status = ?, email_verified = 1,
               password_hash = ?, password_salt = ?, updated_at = ?
           WHERE user_id = ?`
        )
        .bind(displayName, role, role === 'superadmin' ? 1 : 0, status, hash, salt, now, userId)
        .run();
    } else {
      await db
        .prepare(
          `UPDATE auth_accounts
           SET display_name = ?, role = ?, is_super_admin = ?, status = ?, email_verified = 1, updated_at = ?
           WHERE user_id = ?`
        )
        .bind(displayName, role, role === 'superadmin' ? 1 : 0, status, now, userId)
        .run();
    }

    if (shouldRevokeSessions) {
      await db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(userId).run();
    }
    updatedExistingAuthUser = true;
  } else {
    if (!password) {
      throw new D1AuthError('A password (minimum 8 characters) is required when creating a new user account.', 400);
    }
    const { hash, salt } = await hashPassword(password);
    userId = generateUid();
    await db
      .prepare(
        `INSERT INTO auth_accounts (
          user_id, email, password_hash, password_salt, display_name, photo_url,
          role, is_super_admin, status, email_verified, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, 1, ?, ?)`
      )
      .bind(userId, emailLower, hash, salt, displayName, role, role === 'superadmin' ? 1 : 0, status, now, now)
      .run();
    createdAuthUser = true;
  }

  const existingDocRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('users', userId)
    .first<{ data: string }>();
  const existingProfile = existingDocRow ? safeParseJson(existingDocRow.data) : {};

  const nextProfile = {
    ...existingProfile,
    uid: userId,
    email: emailLower,
    displayName,
    role,
    isSuperAdmin: role === 'superadmin',
    status,
    companyName:
      args.companyName !== undefined ? args.companyName.trim().slice(0, 120) : existingProfile.companyName || '',
    phoneNumber:
      args.phoneNumber !== undefined ? args.phoneNumber.trim().slice(0, 40) : existingProfile.phoneNumber || '',
    country: args.country !== undefined ? args.country.trim().slice(0, 80) : existingProfile.country || '',
    commissionRate:
      role === 'supplier'
        ? Number(args.commissionRate ?? existingProfile.commissionRate ?? 15)
        : Number(existingProfile.commissionRate ?? 0),
    discountRate:
      role === 'agent'
        ? Number(args.discountRate ?? existingProfile.discountRate ?? 10)
        : Number(existingProfile.discountRate ?? 0),
    photoURL: existingProfile.photoURL || '',
    createdAt: existingProfile.createdAt || nowIso,
    updatedAt: nowIso,
  };

  await rawUpsertDocRow(db, 'users', userId, nextProfile, now);

  // Clean up temporary placeholder profiles for the same email
  const dupRows = await db
    .prepare('SELECT doc_id FROM documents WHERE collection = ? AND email = ?')
    .bind('users', emailLower)
    .all<{ doc_id: string }>();
  for (const dup of dupRows.results || []) {
    if (dup.doc_id !== userId && (dup.doc_id.startsWith('u_') || dup.doc_id.startsWith('user_'))) {
      await db
        .prepare('DELETE FROM documents WHERE collection = ? AND doc_id = ?')
        .bind('users', dup.doc_id)
        .run();
    }
  }

  if (role === 'superadmin' || role === 'admin') {
    await syncAccessRegistry(db, emailLower, role);
  }

  return {
    uid: userId,
    email: emailLower,
    displayName,
    role,
    status,
    createdAuthUser,
    updatedExistingAuthUser,
  };
}

// ---------------------------------------------------------------------------
// Document Store Operations (RBAC-enforced for Client API & Server-privileged)
// ---------------------------------------------------------------------------
export interface D1DocRow {
  id: string;
  data: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export async function d1GetDoc(
  params: {
    collection: string;
    docId: string;
    sessionToken?: string;
    isServer?: boolean;
  },
  env?: D1EnvConfig
): Promise<D1DocRow | null> {
  const db = await resolveD1Database(env);
  if (!db) return null;

  const isServer = Boolean(params.isServer);
  const caller = isServer ? null : await resolveD1SessionUser(db, params.sessionToken, env);

  const row = await db
    .prepare('SELECT doc_id, data, created_at, updated_at FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind(params.collection, params.docId)
    .first<{ doc_id: string; data: string; created_at: number; updated_at: number }>();

  if (!row) return null;
  const parsedData = safeParseJson(row.data);
  if (!isServer && !canReadDocument(params.collection, { docId: row.doc_id, data: parsedData }, caller)) {
    return null;
  }

  return {
    id: row.doc_id,
    data: sanitizeReadableDocData(params.collection, { docId: row.doc_id, data: parsedData }, caller, isServer),
    created_at: new Date(Number(row.created_at) || Date.now()).toISOString(),
    updated_at: new Date(Number(row.updated_at) || Date.now()).toISOString(),
  };
}

export async function d1QueryDocs(
  params: {
    collection: string;
    indexField?: string;
    indexValue?: any;
    sessionToken?: string;
    isServer?: boolean;
  },
  env?: D1EnvConfig
): Promise<D1DocRow[]> {
  const db = await resolveD1Database(env);
  if (!db) return [];

  const isServer = Boolean(params.isServer);
  const caller = isServer ? null : await resolveD1SessionUser(db, params.sessionToken, env);

  if (!isServer && ADMIN_ONLY_READ_COLLECTIONS.has(params.collection) && !caller?.isAdmin) {
    return [];
  }
  if (!isServer && !caller?.isAdmin && params.collection === 'coupons') {
    return [];
  }
  if (!isServer && !caller && params.collection === 'bookings') {
    return [];
  }

  let rows: Array<{ doc_id: string; data: string; created_at: number; updated_at: number }> = [];
  const column = params.indexField ? INDEX_FIELD_TO_COLUMN[params.indexField] : undefined;

  if (column && params.indexValue !== undefined) {
    let bindVal = params.indexValue;
    if (column === 'email' || column === 'customer_email') {
      bindVal = String(bindVal).trim().toLowerCase();
    } else if (column === 'code') {
      bindVal = String(bindVal).trim().toUpperCase();
    } else if (column === 'is_published') {
      bindVal = bindVal ? 1 : 0;
    }
    const res = await db
      .prepare(
        `SELECT doc_id, data, created_at, updated_at FROM documents WHERE collection = ? AND ${column} = ? ORDER BY created_at DESC`
      )
      .bind(params.collection, bindVal)
      .all<{ doc_id: string; data: string; created_at: number; updated_at: number }>();
    rows = res.results || [];
  } else {
    const res = await db
      .prepare('SELECT doc_id, data, created_at, updated_at FROM documents WHERE collection = ? ORDER BY created_at DESC')
      .bind(params.collection)
      .all<{ doc_id: string; data: string; created_at: number; updated_at: number }>();
    rows = res.results || [];
  }

  const out: D1DocRow[] = [];
  for (const row of rows) {
    const parsedData = safeParseJson(row.data);
    if (!isServer && !canReadDocument(params.collection, { docId: row.doc_id, data: parsedData }, caller)) {
      continue;
    }
    out.push({
      id: row.doc_id,
      data: sanitizeReadableDocData(params.collection, { docId: row.doc_id, data: parsedData }, caller, isServer),
      created_at: new Date(Number(row.created_at) || Date.now()).toISOString(),
      updated_at: new Date(Number(row.updated_at) || Date.now()).toISOString(),
    });
  }
  return out;
}

export async function d1UpsertDoc(
  params: {
    collection: string;
    docId: string;
    data: Record<string, any>;
    merge?: boolean;
    sessionToken?: string;
    isServer?: boolean;
  },
  env?: D1EnvConfig
): Promise<{ id: string }> {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);

  const isServer = Boolean(params.isServer);
  const caller = isServer ? null : await resolveD1SessionUser(db, params.sessionToken, env);

  const existingRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind(params.collection, params.docId)
    .first<{ data: string }>();
  const existingData = existingRow ? safeParseJson(existingRow.data) : null;

  let nextData =
    params.merge && existingData && typeof existingData === 'object'
      ? { ...existingData, ...(params.data || {}) }
      : params.data || {};

  if (params.collection === 'settings' && params.docId === 'payment') {
    nextData = stripPaymentSecrets(nextData);
  }

  if (!isServer) {
    await assertCanWriteDocument(db, params.collection, params.docId, existingData, nextData, caller);
  }

  await rawUpsertDocRow(db, params.collection, params.docId, nextData, Date.now());
  return { id: params.docId };
}

export async function d1DeleteDoc(
  params: {
    collection: string;
    docId: string;
    sessionToken?: string;
    isServer?: boolean;
  },
  env?: D1EnvConfig
): Promise<{ deleted: boolean }> {
  const db = await resolveD1Database(env);
  if (!db) throw new D1AuthError('D1 database is not configured.', 503);

  const isServer = Boolean(params.isServer);
  const caller = isServer ? null : await resolveD1SessionUser(db, params.sessionToken, env);

  const existingRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind(params.collection, params.docId)
    .first<{ data: string }>();
  if (!existingRow) return { deleted: false };

  const existingData = safeParseJson(existingRow.data);
  if (!isServer) {
    assertCanDeleteDocument(params.collection, params.docId, existingData, caller);
  }

  await db
    .prepare('DELETE FROM documents WHERE collection = ? AND doc_id = ?')
    .bind(params.collection, params.docId)
    .run();
  return { deleted: true };
}

// ---------------------------------------------------------------------------
// Atomic Checkout Helpers on D1 SQLite (batch transaction)
// ---------------------------------------------------------------------------
export async function d1ClaimPayPalOrderAtomic(
  args: {
    orderId: string;
    expectedQuoteHash: string;
    inventoryCheck?: { inventoryId: string; deltaTravelers: number; maxCapacity: number };
    couponId?: string | null;
  },
  env?: D1EnvConfig
): Promise<{ ok: boolean; code?: number; error?: string; order?: Record<string, any> }> {
  const db = await resolveD1Database(env);
  if (!db) return { ok: false, code: 503, error: 'Database is not configured.' };

  const orderRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('paypal_orders', args.orderId)
    .first<{ data: string }>();
  if (!orderRow) {
    return { ok: false, code: 404, error: 'PayPal order session was not found or has expired. Please start checkout again.' };
  }

  const orderData = safeParseJson(orderRow.data);
  if (orderData.status === 'captured') {
    return { ok: false, code: 409, error: 'This PayPal payment has already been finalized.' };
  }
  if (orderData.status === 'capturing') {
    const startedAt = Number(orderData.capturingAt || 0);
    if (Date.now() - startedAt < 60_000) {
      return { ok: false, code: 409, error: 'This PayPal payment is already being processed.' };
    }
  }
  if (orderData.quoteHash !== args.expectedQuoteHash) {
    return { ok: false, code: 400, error: 'Checkout details changed after PayPal approval. Please restart PayPal checkout.' };
  }

  if (args.inventoryCheck && args.inventoryCheck.deltaTravelers > 0) {
    const invRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('inventory', args.inventoryCheck.inventoryId)
      .first<{ data: string }>();
    const currentBooked = invRow ? Number(safeParseJson(invRow.data).bookedCount || 0) : 0;
    if (currentBooked + args.inventoryCheck.deltaTravelers > args.inventoryCheck.maxCapacity) {
      const spotsLeft = Math.max(0, args.inventoryCheck.maxCapacity - currentBooked);
      return {
        ok: false,
        code: 409,
        error: `Insufficient capacity. Only ${spotsLeft} spot${spotsLeft === 1 ? '' : 's'} left for this selection.`,
      };
    }
  }

  if (args.couponId) {
    const couponRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('coupons', args.couponId)
      .first<{ data: string }>();
    const couponData = couponRow ? safeParseJson(couponRow.data) : null;
    if (!couponData || couponData.isActive !== true) {
      return { ok: false, code: 400, error: 'Selected coupon is no longer active.' };
    }
    const maxUses = Number(couponData.maxUses ?? 0);
    const usedCount = Number(couponData.usedCount ?? 0);
    if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) {
      return { ok: false, code: 409, error: 'This coupon code has reached its redemption limit.' };
    }
  }

  const now = Date.now();
  const nextOrder = { ...orderData, status: 'capturing', capturingAt: now, updatedAt: new Date(now).toISOString() };
  // Optimistic compare-and-swap on status to prevent concurrent capture races
  const updateRes = await db
    .prepare(
      `UPDATE documents SET data = ?, status = 'capturing', updated_at = ?
       WHERE collection = 'paypal_orders' AND doc_id = ? AND (status IS NULL OR status != 'captured')`
    )
    .bind(JSON.stringify(nextOrder), now, args.orderId)
    .run();

  if (updateRes.meta && updateRes.meta.changes === 0) {
    return { ok: false, code: 409, error: 'This PayPal payment has already been finalized.' };
  }

  return { ok: true, order: nextOrder };
}

export async function d1FinalizeBookingAtomic(
  args: {
    bookingId: string;
    isUpgrade: boolean;
    bookingData: Record<string, any>;
    inventoryUpdate?: {
      inventoryId: string;
      tourId: string;
      date: string;
      timeSlot: string;
      deltaTravelers: number;
      maxCapacity: number;
    };
    releaseInventoryUpdate?: {
      inventoryId: string;
      deltaTravelers: number;
    };
    couponId?: string | null;
    paypalOrderId?: string;
    paypalCaptureId?: string;
  },
  env?: D1EnvConfig
): Promise<{ ok: boolean; code?: number; error?: string; bookingId?: string; bookingData?: Record<string, any> }> {
  const db = await resolveD1Database(env);
  if (!db) return { ok: false, code: 503, error: 'Database is not configured.' };

  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  // 1. Verify PayPal order lock if present
  let existingOrderData: Record<string, any> | null = null;
  if (args.paypalOrderId) {
    const orderRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('paypal_orders', args.paypalOrderId)
      .first<{ data: string }>();
    existingOrderData = orderRow ? safeParseJson(orderRow.data) : null;
    if (!existingOrderData || existingOrderData.status === 'captured') {
      return { ok: false, code: 409, error: 'This PayPal order has already been finalized.' };
    }
  }

  const batchStmts: Array<ReturnType<D1DatabaseLike['prepare']>> = [];

  const queueUpsert = (collection: string, docId: string, data: Record<string, any>) => {
    const idx = extractIndexedFields(collection, data);
    batchStmts.push(
      db
        .prepare(
          `INSERT INTO documents (
            collection, doc_id, data,
            email, role, status, slug, tour_id, user_id, supplier_id,
            category, location, customer_email, code, chat_id, is_published,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(collection, doc_id) DO UPDATE SET
            data = excluded.data,
            email = excluded.email,
            role = excluded.role,
            status = excluded.status,
            slug = excluded.slug,
            tour_id = excluded.tour_id,
            user_id = excluded.user_id,
            supplier_id = excluded.supplier_id,
            category = excluded.category,
            location = excluded.location,
            customer_email = excluded.customer_email,
            code = excluded.code,
            chat_id = excluded.chat_id,
            is_published = excluded.is_published,
            updated_at = excluded.updated_at`
        )
        .bind(
          collection,
          docId,
          JSON.stringify(data),
          idx.email,
          idx.role,
          idx.status,
          idx.slug,
          idx.tour_id,
          idx.user_id,
          idx.supplier_id,
          idx.category,
          idx.location,
          idx.customer_email,
          idx.code,
          idx.chat_id,
          idx.is_published,
          now,
          now
        )
    );
  };

  // 2. Inventory check & reservation
  if (args.inventoryUpdate && args.inventoryUpdate.deltaTravelers !== 0) {
    const inv = args.inventoryUpdate;
    const invRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('inventory', inv.inventoryId)
      .first<{ data: string }>();
    const existingInv = invRow ? safeParseJson(invRow.data) : null;
    const currentBooked = existingInv ? Number(existingInv.bookedCount || 0) : 0;
    const nextBooked = Math.max(0, currentBooked + inv.deltaTravelers);
    if (inv.deltaTravelers > 0 && nextBooked > inv.maxCapacity) {
      const spotsLeft = Math.max(0, inv.maxCapacity - currentBooked);
      return {
        ok: false,
        code: 409,
        error: `Insufficient capacity. Only ${spotsLeft} spot${spotsLeft === 1 ? '' : 's'} left for this selection.`,
      };
    }
    if (existingInv) {
      queueUpsert('inventory', inv.inventoryId, { ...existingInv, bookedCount: nextBooked, updatedAt: nowIso });
    } else if (nextBooked > 0) {
      queueUpsert('inventory', inv.inventoryId, {
        tourId: inv.tourId,
        date: inv.date,
        timeSlot: inv.timeSlot,
        bookedCount: nextBooked,
        maxCapacity: inv.maxCapacity,
        updatedAt: nowIso,
      });
    }
  }

  // 2b. Release previous slot capacity on schedule-change upgrade
  if (args.releaseInventoryUpdate && args.releaseInventoryUpdate.deltaTravelers > 0) {
    const rel = args.releaseInventoryUpdate;
    const oldInvRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('inventory', rel.inventoryId)
      .first<{ data: string }>();
    if (oldInvRow) {
      const existingOldInv = safeParseJson(oldInvRow.data);
      const currentBooked = Number(existingOldInv.bookedCount || 0);
      const nextBooked = Math.max(0, currentBooked - rel.deltaTravelers);
      queueUpsert('inventory', rel.inventoryId, { ...existingOldInv, bookedCount: nextBooked, updatedAt: nowIso });
    }
  }

  // 3. Coupon redemption check & increment
  if (args.couponId) {
    const couponRow = await db
      .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
      .bind('coupons', args.couponId)
      .first<{ data: string }>();
    const couponData = couponRow ? safeParseJson(couponRow.data) : null;
    if (!couponData || couponData.isActive !== true) {
      return { ok: false, code: 400, error: 'Selected coupon is no longer active.' };
    }
    const maxUses = Number(couponData.maxUses ?? 0);
    const usedCount = Number(couponData.usedCount ?? 0);
    if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) {
      return { ok: false, code: 409, error: 'This coupon code has reached its redemption limit.' };
    }
    queueUpsert('coupons', args.couponId, { ...couponData, usedCount: usedCount + 1, updatedAt: nowIso });
  }

  // 4. Write or update the booking document
  const existingBookingRow = await db
    .prepare('SELECT data FROM documents WHERE collection = ? AND doc_id = ? LIMIT 1')
    .bind('bookings', args.bookingId)
    .first<{ data: string }>();
  if (args.isUpgrade && !existingBookingRow) {
    return { ok: false, code: 404, error: 'Referenced booking for upgrade was not found.' };
  }
  const existingBookingData = existingBookingRow ? safeParseJson(existingBookingRow.data) : null;
  const nextBookingData = existingBookingData
    ? { ...existingBookingData, ...(args.bookingData || {}), proposedUpdate: null, updatedAt: nowIso }
    : { ...(args.bookingData || {}), createdAt: nowIso, updatedAt: nowIso };
  queueUpsert('bookings', args.bookingId, nextBookingData);

  // 5. Mark PayPal order intent captured atomically
  if (args.paypalOrderId && existingOrderData) {
    queueUpsert('paypal_orders', args.paypalOrderId, {
      ...existingOrderData,
      status: 'captured',
      captureId: args.paypalCaptureId || args.paypalOrderId,
      bookingId: args.bookingId,
      capturedAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Execute all mutations in a single D1 SQLite atomic batch transaction
  await db.batch(batchStmts);

  return {
    ok: true,
    bookingId: args.bookingId,
    bookingData: nextBookingData,
  };
}
