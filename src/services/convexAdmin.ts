/**
 * Cloudflare D1 SQLite Server Admin Adapter
 * Preserves the server-side `getAdminDb` / session verification API surface while running
 * directly against Cloudflare D1 (Workers / Pages Functions) or local SQLite (Node.js dev).
 */

import {
  isD1Configured,
  resolveD1Database,
  type D1DatabaseLike,
  type D1EnvConfig,
} from './d1Database.ts';
import {
  d1DeleteDoc,
  d1GetDoc,
  d1MintShortLivedToken,
  d1QueryDocs,
  d1SignOut,
  d1UpsertDoc,
  d1VerifySession,
} from './d1Engine.ts';

const COLLECTION_TO_TABLE: Record<string, string> = {
  users: 'users',
  settings: 'settings',
  generalSettings: 'general_settings',
  partnerSettings: 'partner_settings',
  communicationSettings: 'communication_settings',
  tours: 'tours',
  bookings: 'bookings',
  reviews: 'reviews',
  posts: 'posts',
  categories: 'categories',
  tourTypes: 'tour_types',
  tourLabels: 'tour_labels',
  locationMeta: 'location_meta',
  guides: 'guides',
  globalAddOns: 'global_addons',
  globalTransports: 'global_transports',
  urgencyPoints: 'urgency_points',
  pages: 'pages',
  coupons: 'coupons',
  popups: 'popups',
  payouts: 'payouts',
  inquiries: 'inquiries',
  inventory: 'inventory',
  supportTickets: 'support_tickets',
  saved_itineraries: 'saved_itineraries',
  aiFaqs: 'ai_faqs',
  aiTips: 'ai_tips',
  whatsapp_chats: 'whatsapp_chats',
  whatsapp_messages: 'whatsapp_messages',
  email_logs: 'email_logs',
  analytics_pageviews: 'analytics_pageviews',
  uploads: 'uploads',
  paypal_orders: 'paypal_orders',
};

const D1_INDEXED_FIELDS = new Set([
  'slug',
  'status',
  'email',
  'role',
  'tourId',
  'userId',
  'supplierId',
  'customerData.email',
  'code',
  'chatId',
  'isPublished',
]);

function resolveTable(collectionName: string): string {
  return COLLECTION_TO_TABLE[collectionName] || collectionName.toLowerCase();
}

export interface D1ServerEnv extends D1EnvConfig {
  DB?: D1DatabaseLike;
  ADMIN_EMAIL?: string;
  LOCAL_SQLITE_PATH?: string;
  VOUCHER_SIGNING_SECRET?: string;
  SUPERADMIN_SETUP_SECRET?: string;
  CONVEX_SERVER_SECRET?: string;
  sessionToken?: string;
}

// Backward-compatible type alias used across existing services & routes
export type ConvexServerEnv = D1ServerEnv;

function getEnv(override?: D1ServerEnv): D1ServerEnv {
  const procEnv: D1ServerEnv =
    typeof process !== 'undefined' && process.env ? (process.env as any) : {};
  if (!override) return procEnv;
  return {
    ...procEnv,
    ...override,
    DB: override.DB ?? procEnv.DB,
    ADMIN_EMAIL: override.ADMIN_EMAIL ?? procEnv.ADMIN_EMAIL,
    LOCAL_SQLITE_PATH: override.LOCAL_SQLITE_PATH ?? procEnv.LOCAL_SQLITE_PATH,
    VOUCHER_SIGNING_SECRET: override.VOUCHER_SIGNING_SECRET ?? procEnv.VOUCHER_SIGNING_SECRET,
    SUPERADMIN_SETUP_SECRET: override.SUPERADMIN_SETUP_SECRET ?? procEnv.SUPERADMIN_SETUP_SECRET,
    CONVEX_SERVER_SECRET: override.CONVEX_SERVER_SECRET ?? procEnv.CONVEX_SERVER_SECRET,
    sessionToken: override.sessionToken,
  };
}

export function getConvexUrl(_overrideEnv?: D1ServerEnv): string {
  return 'cloudflare-d1://local';
}

export function getConvexServerSecret(overrideEnv?: D1ServerEnv): string {
  const env = getEnv(overrideEnv);
  return (
    env.VOUCHER_SIGNING_SECRET ||
    env.SUPERADMIN_SETUP_SECRET ||
    env.CONVEX_SERVER_SECRET ||
    ''
  ).trim();
}

export function isD1ServerConfigured(overrideEnv?: D1ServerEnv): boolean {
  return isD1Configured(getEnv(overrideEnv));
}

// Backward-compatible aliases
export const isConvexServerConfigured = isD1ServerConfigured;
export const isSupabaseServerConfigured = isD1ServerConfigured;

export function getConvexAdminClient(overrideEnv?: D1ServerEnv) {
  return isD1ServerConfigured(overrideEnv) ? getAdminDb(overrideEnv) : null;
}

export function getAdminApp(overrideEnv?: D1ServerEnv) {
  return getConvexAdminClient(overrideEnv);
}

export async function getRawD1Database(overrideEnv?: D1ServerEnv): Promise<D1DatabaseLike> {
  return resolveD1Database(getEnv(overrideEnv));
}

function randomDocId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function serializeData(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (obj instanceof Date) return obj.toISOString();
  if (Array.isArray(obj)) return obj.map(serializeData);
  if (typeof obj === 'object') {
    if (obj.__sbOp === 'serverTimestamp' || '_methodName' in obj || obj._type === 'server_timestamp') {
      return new Date().toISOString();
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = serializeData(v);
      }
    }
    return out;
  }
  return obj;
}

function getNested(obj: any, path: string): any {
  if (!obj || typeof obj !== 'object') return undefined;
  if (path in obj) return obj[path];
  return path
    .split('.')
    .reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);
}

function matchesFilter(data: Record<string, any>, field: string, op: string, value: any): boolean {
  const val = getNested(data, field);
  switch (op) {
    case '==':
      if (
        typeof val === 'string' &&
        typeof value === 'string' &&
        (field === 'email' || field === 'customerData.email')
      ) {
        return val.toLowerCase() === value.toLowerCase();
      }
      return val === value;
    case '!=':
      return val !== value;
    case '<':
      return val < value;
    case '<=':
      return val <= value;
    case '>':
      return val > value;
    case '>=':
      return val >= value;
    case 'in':
      return Array.isArray(value) && value.includes(val);
    case 'not-in':
      return Array.isArray(value) && !value.includes(val);
    case 'array-contains':
      return Array.isArray(val) && val.includes(value);
    default:
      return true;
  }
}

function makeDocWrapper(
  table: string,
  id: string,
  row: { id: string; data: Record<string, any>; created_at?: string; updated_at?: string } | null,
  overrideEnv?: D1ServerEnv
) {
  const docRef = createDocRef(table, id, overrideEnv);
  if (!row) {
    return {
      id,
      exists: false,
      ref: docRef,
      data: () => undefined as any,
    };
  }
  const merged = {
    ...(row.data || {}),
    ...(row.data?.createdAt === undefined && row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.data?.updatedAt === undefined && row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  return {
    id: row.id,
    exists: true,
    ref: docRef,
    data: () => merged,
  };
}

function createDocRef(table: string, id: string, overrideEnv?: D1ServerEnv) {
  return {
    id,
    async get() {
      const env = getEnv(overrideEnv);
      if (!isD1ServerConfigured(env)) return makeDocWrapper(table, id, null, overrideEnv);
      const row = await d1GetDoc(
        {
          collection: table,
          docId: id,
          isServer: true,
          sessionToken: env.sessionToken,
        },
        env
      );
      return makeDocWrapper(table, id, row || null, overrideEnv);
    },
    async set(payload: Record<string, any>, options?: { merge?: boolean }) {
      const env = getEnv(overrideEnv);
      await d1UpsertDoc(
        {
          collection: table,
          docId: id,
          data: serializeData(payload),
          merge: Boolean(options?.merge),
          isServer: true,
          sessionToken: env.sessionToken,
        },
        env
      );
    },
    async update(patch: Record<string, any>) {
      const env = getEnv(overrideEnv);
      await d1UpsertDoc(
        {
          collection: table,
          docId: id,
          data: serializeData(patch),
          merge: true,
          isServer: true,
          sessionToken: env.sessionToken,
        },
        env
      );
    },
    async delete() {
      const env = getEnv(overrideEnv);
      await d1DeleteDoc(
        {
          collection: table,
          docId: id,
          isServer: true,
          sessionToken: env.sessionToken,
        },
        env
      );
    },
  };
}

class D1CollectionQuery {
  private readonly table: string;
  private readonly filters: Array<{ field: string; op: string; value: any }>;
  private readonly orders: Array<{ field: string; direction: 'asc' | 'desc' }>;
  private readonly limitCount?: number;
  private readonly overrideEnv?: D1ServerEnv;

  constructor(
    table: string,
    filters: Array<{ field: string; op: string; value: any }> = [],
    orders: Array<{ field: string; direction: 'asc' | 'desc' }> = [],
    limitCount?: number,
    overrideEnv?: D1ServerEnv
  ) {
    this.table = table;
    this.filters = filters;
    this.orders = orders;
    this.limitCount = limitCount;
    this.overrideEnv = overrideEnv;
  }

  doc(id?: string) {
    return createDocRef(this.table, id || randomDocId(), this.overrideEnv);
  }

  async add(payload: Record<string, any>) {
    const env = getEnv(this.overrideEnv);
    const id = randomDocId();
    const serialized = serializeData(payload);
    if (!serialized.createdAt) serialized.createdAt = new Date().toISOString();
    await d1UpsertDoc(
      {
        collection: this.table,
        docId: id,
        data: serialized,
        merge: false,
        isServer: true,
        sessionToken: env.sessionToken,
      },
      env
    );
    return createDocRef(this.table, id, this.overrideEnv);
  }

  where(field: string, op: string, value: any) {
    return new D1CollectionQuery(
      this.table,
      [...this.filters, { field, op, value }],
      this.orders,
      this.limitCount,
      this.overrideEnv
    );
  }

  orderBy(field: string, direction: 'asc' | 'desc' = 'asc') {
    return new D1CollectionQuery(
      this.table,
      this.filters,
      [...this.orders, { field, direction }],
      this.limitCount,
      this.overrideEnv
    );
  }

  limit(n: number) {
    return new D1CollectionQuery(this.table, this.filters, this.orders, n, this.overrideEnv);
  }

  async get() {
    const env = getEnv(this.overrideEnv);
    if (!isD1ServerConfigured(env)) {
      return { empty: true, size: 0, docs: [] as any[], forEach: (_cb: (doc: any) => void) => {} };
    }

    let indexField: string | undefined;
    let indexValue: any;
    const remaining: Array<{ field: string; op: string; value: any }> = [];

    for (const f of this.filters) {
      if (!indexField && f.op === '==' && D1_INDEXED_FIELDS.has(f.field) && f.value !== undefined) {
        indexField = f.field;
        indexValue = f.value;
      } else {
        remaining.push(f);
      }
    }

    let rows = await d1QueryDocs(
      {
        collection: this.table,
        ...(indexField !== undefined ? { indexField, indexValue } : {}),
        isServer: true,
        sessionToken: env.sessionToken,
      },
      env
    );

    if (remaining.length > 0) {
      rows = rows.filter((row) =>
        remaining.every((f) => matchesFilter(row.data || {}, f.field, f.op, f.value))
      );
    }

    if (this.orders.length > 0) {
      rows.sort((a, b) => {
        for (const ob of this.orders) {
          const va =
            ob.field === 'createdAt'
              ? a.data?.createdAt ?? a.created_at ?? ''
              : ob.field === 'updatedAt'
              ? a.data?.updatedAt ?? a.updated_at ?? ''
              : getNested(a.data, ob.field) ?? '';
          const vb =
            ob.field === 'createdAt'
              ? b.data?.createdAt ?? b.created_at ?? ''
              : ob.field === 'updatedAt'
              ? b.data?.updatedAt ?? b.updated_at ?? ''
              : getNested(b.data, ob.field) ?? '';
          if (va === vb) continue;
          const cmp =
            typeof va === 'string' && typeof vb === 'string'
              ? va.localeCompare(vb)
              : va < vb
              ? -1
              : 1;
          return ob.direction === 'desc' ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (this.limitCount !== undefined && rows.length > this.limitCount) {
      rows = rows.slice(0, this.limitCount);
    }

    const docs = rows.map((row) => makeDocWrapper(this.table, row.id, row, this.overrideEnv));
    return {
      empty: docs.length === 0,
      size: docs.length,
      docs,
      forEach: (cb: (doc: any) => void) => docs.forEach(cb),
    };
  }
}

export function getAdminDb(overrideEnv?: D1ServerEnv) {
  return {
    databaseId: 'cloudflare-d1',
    collection(collectionName: string) {
      return new D1CollectionQuery(resolveTable(collectionName), [], [], undefined, overrideEnv);
    },
  };
}

export async function getDocViaRest(
  collectionName: string,
  docId: string,
  _authToken?: string
): Promise<any> {
  const db = getAdminDb();
  const snap = await db.collection(collectionName).doc(docId).get();
  return snap.exists ? snap.data() : null;
}

export async function createDocViaRest(
  collectionName: string,
  data: any,
  _authToken?: string
): Promise<any> {
  const db = getAdminDb();
  const ref = await db.collection(collectionName).add(data);
  return { id: ref.id, name: `${collectionName}/${ref.id}` };
}

/**
 * Verifies a D1 session token against `auth_sessions`.
 */
export async function safeVerifyIdToken(
  idToken: string,
  overrideEnv?: D1ServerEnv
): Promise<{
  uid: string;
  email: string;
  role?: string;
  admin?: boolean;
  isSuperAdmin?: boolean;
  emailVerified: boolean;
}> {
  if (!idToken) {
    throw new Error('Missing authentication token.');
  }

  const env = getEnv(overrideEnv);
  if (!isD1ServerConfigured(env)) {
    throw new Error('Cloudflare D1 database binding is not configured.');
  }

  const session = await d1VerifySession(idToken.trim(), env);
  if (!session || !session.uid) {
    throw new Error('Invalid or expired session token.');
  }

  return {
    uid: session.uid,
    email: session.email || '',
    role: session.role,
    admin: Boolean(session.isAdmin),
    isSuperAdmin: Boolean(session.isSuperAdmin),
    emailVerified: Boolean(session.emailVerified),
  };
}

export interface VerifiedSessionDetails {
  uid: string;
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
  role?: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  emailVerified: boolean;
}

export async function verifySessionDetails(
  idToken: string,
  overrideEnv?: D1ServerEnv
): Promise<VerifiedSessionDetails | null> {
  if (!idToken || !idToken.trim()) return null;
  const env = getEnv(overrideEnv);
  if (!isD1ServerConfigured(env)) return null;

  try {
    const session = await d1VerifySession(idToken.trim(), env);
    if (!session || !session.uid) return null;
    return {
      uid: session.uid,
      email: session.email || '',
      displayName: session.displayName ?? null,
      photoURL: session.photoURL ?? null,
      role: session.role,
      isAdmin: Boolean(session.isAdmin),
      isSuperAdmin: Boolean(session.isSuperAdmin),
      emailVerified: Boolean(session.emailVerified),
    };
  } catch {
    return null;
  }
}

export type MintShortLivedTokenResult =
  | { status: 'ok'; token: string; expiresAt: number }
  | { status: 'invalid_session' }
  | { status: 'server_misconfigured'; reason: string };

export async function mintShortLivedSessionTokenDetailed(
  cookieSessionToken: string,
  overrideEnv?: D1ServerEnv
): Promise<MintShortLivedTokenResult> {
  if (!cookieSessionToken || !cookieSessionToken.trim()) {
    return { status: 'invalid_session' };
  }
  const env = getEnv(overrideEnv);
  if (!isD1ServerConfigured(env)) {
    return {
      status: 'server_misconfigured',
      reason: 'Cloudflare D1 database binding (DB) is not configured.',
    };
  }

  try {
    const res = await d1MintShortLivedToken(cookieSessionToken.trim(), env);
    if (res?.token && typeof res.token === 'string') {
      return {
        status: 'ok',
        token: res.token,
        expiresAt: Number(res.expiresAt || Date.now() + 600_000),
      };
    }
    return { status: 'invalid_session' };
  } catch (err: any) {
    console.error('[Auth] d1MintShortLivedToken failed:', err?.message || err);
    return {
      status: 'server_misconfigured',
      reason: 'Database session minting failed.',
    };
  }
}

export async function mintShortLivedSessionToken(
  cookieSessionToken: string,
  overrideEnv?: D1ServerEnv
): Promise<{ token: string; expiresAt: number } | null> {
  const res = await mintShortLivedSessionTokenDetailed(cookieSessionToken, overrideEnv);
  return res.status === 'ok' ? { token: res.token, expiresAt: res.expiresAt } : null;
}

export async function signOutSessionInConvex(
  idToken: string,
  overrideEnv?: D1ServerEnv
): Promise<void> {
  if (!idToken || !idToken.trim()) return;
  const env = getEnv(overrideEnv);
  if (!isD1ServerConfigured(env)) return;
  try {
    await d1SignOut(idToken.trim(), env);
  } catch {
    // Ignore errors when revoking expired/unknown session tokens
  }
}

export async function verifyAdmin(idToken?: string, overrideEnv?: D1ServerEnv) {
  if (!idToken) {
    return { isAdmin: false, error: 'No authentication token provided.' };
  }

  try {
    const decodedToken = await safeVerifyIdToken(idToken, overrideEnv);
    const env = getEnv(overrideEnv);
    const configuredAdminEmail = (env.ADMIN_EMAIL || '').trim().toLowerCase();
    const userEmail = (decodedToken.email || '').trim().toLowerCase();

    const isAdmin =
      decodedToken.admin === true ||
      decodedToken.isSuperAdmin === true ||
      decodedToken.role === 'admin' ||
      decodedToken.role === 'superadmin' ||
      Boolean(
        decodedToken.emailVerified === true &&
          configuredAdminEmail &&
          userEmail === configuredAdminEmail
      );

    if (!isAdmin) {
      return {
        isAdmin: false,
        error: `Access denied. ${decodedToken.email} is not authorized as an administrator.`,
      };
    }

    return { isAdmin: true, decodedToken };
  } catch (e: any) {
    console.error('[verifyAdmin] Token verification failed:', e?.message || e);
    return { isAdmin: false, error: `Token verification failed: ${e?.message || 'Invalid token'}` };
  }
}

export async function verifyUser(
  idToken?: string,
  userId?: string,
  overrideEnv?: D1ServerEnv
): Promise<boolean> {
  if (!idToken) return false;
  try {
    const decodedToken = await safeVerifyIdToken(idToken, overrideEnv);
    if (decodedToken.admin || decodedToken.isSuperAdmin) return true;
    return Boolean(userId && decodedToken.uid === userId);
  } catch {
    return false;
  }
}
