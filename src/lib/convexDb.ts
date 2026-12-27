/**
 * Cloudflare Workers / Pages + D1 Client Document Adapter
 * Translates document & collection CRUD/queries/subscriptions to same-origin
 * `/api/db/*` endpoints backed by Cloudflare D1 SQLite with RBAC enforcement.
 */

import {
  convexClient,
  convexHttpClient,
  isConvexConfigured,
  isD1Configured,
  convexUrl,
  CONVEX_INDEXED_FIELDS,
  resolveTableName,
} from './convex';
import { auth, getActiveSessionToken } from './convexAuth';

export { auth, convexClient, convexHttpClient, isConvexConfigured, isD1Configured, convexUrl };

// ---------------------------------------------------------------------------
// Timestamp helper compatible with .toDate(), .toMillis(), .seconds, Date(), JSON
// ---------------------------------------------------------------------------
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const TIMESTAMP_KEYS = new Set(['createdAt', 'updatedAt', 'publishedAt', 'timestamp', 'paidAt', 'completedAt']);

export class DbTimestamp {
  private readonly iso: string;
  private readonly ms: number;
  public readonly seconds: number;
  public readonly nanoseconds: number;

  constructor(input: string | number | Date) {
    const d = input instanceof Date ? input : new Date(input);
    this.ms = Number.isNaN(d.getTime()) ? Date.now() : d.getTime();
    this.iso = new Date(this.ms).toISOString();
    this.seconds = Math.floor(this.ms / 1000);
    this.nanoseconds = (this.ms % 1000) * 1_000_000;
  }

  toDate(): Date {
    return new Date(this.ms);
  }

  toMillis(): number {
    return this.ms;
  }

  toISOString(): string {
    return this.iso;
  }

  toJSON(): string {
    return this.iso;
  }

  toString(): string {
    return this.iso;
  }

  valueOf(): number {
    return this.ms;
  }
}

function hydrateTimestamps(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(hydrateTimestamps);
  if (typeof obj === 'object' && !(obj instanceof Date) && !(obj instanceof DbTimestamp)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && TIMESTAMP_KEYS.has(k) && ISO_DATE_RE.test(v)) {
        out[k] = new DbTimestamp(v);
      } else if (v && typeof v === 'object') {
        out[k] = hydrateTimestamps(v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }
  return obj;
}

// ---------------------------------------------------------------------------
// Local + Cross-Tab Pub/Sub Bus (BroadcastChannel) for instant UI updates
// ---------------------------------------------------------------------------
type TableListener = () => void;
const tableListeners = new Map<string, Set<TableListener>>();
let syncChannel: BroadcastChannel | null = null;

if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    syncChannel = new BroadcastChannel('balitrava-d1-sync');
    syncChannel.onmessage = (event) => {
      const table = typeof event?.data?.table === 'string' ? event.data.table : '';
      if (table) {
        notifyLocalListeners(table);
      }
    };
  } catch {
    syncChannel = null;
  }
}

function notifyLocalListeners(table: string) {
  const listeners = tableListeners.get(table);
  if (!listeners) return;
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

function notifyTableChanged(table: string) {
  notifyLocalListeners(table);
  if (syncChannel) {
    try {
      syncChannel.postMessage({ table, ts: Date.now() });
    } catch {
      // ignore broadcast errors
    }
  }
}

function subscribeLocalTable(table: string, fn: TableListener): () => void {
  let set = tableListeners.get(table);
  if (!set) {
    set = new Set();
    tableListeners.set(table, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
  };
}

// ---------------------------------------------------------------------------
// D1 API Transport
// ---------------------------------------------------------------------------
async function d1ApiRequest<T = any>(path: string, body: Record<string, any>): Promise<T> {
  if (typeof window === 'undefined') {
    return null as T;
  }
  const token = getActiveSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: JSON.stringify(body),
  });

  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || `Database request failed (${res.status})`);
  }
  return payload as T;
}

// ---------------------------------------------------------------------------
// Database Reference & Query Types
// ---------------------------------------------------------------------------
export interface ConvexDbHandle {
  readonly __kind: 'convex-db';
}

export const db: ConvexDbHandle = { __kind: 'convex-db' };

export type WhereFilterOp =
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'in'
  | 'not-in'
  | 'array-contains'
  | 'array-contains-any';

export interface QueryConstraint {
  type: 'where' | 'orderBy' | 'limit';
  field?: string;
  op?: WhereFilterOp;
  value?: any;
  direction?: 'asc' | 'desc';
  limitCount?: number;
}

export interface CollectionRef {
  __kind: 'collection';
  collectionName: string;
  table: string;
  path: string;
  implicitFilters: Array<{ field: string; op: WhereFilterOp; value: any }>;
  implicitData?: Record<string, any>;
}

export interface DocumentRef {
  __kind: 'doc';
  collectionName: string;
  table: string;
  id: string;
  path: string;
  implicitData?: Record<string, any>;
}

export interface QueryRef {
  __kind: 'query';
  source: CollectionRef;
  constraints: QueryConstraint[];
}

export interface DocumentSnap<T = Record<string, any>> {
  id: string;
  ref: DocumentRef;
  exists: () => boolean;
  data: () => T;
}

export interface DocChange<T = Record<string, any>> {
  type: 'added' | 'modified' | 'removed';
  doc: DocumentSnap<T>;
  oldIndex: number;
  newIndex: number;
}

export interface QuerySnap<T = Record<string, any>> {
  docs: Array<DocumentSnap<T>>;
  empty: boolean;
  size: number;
  forEach: (cb: (doc: DocumentSnap<T>) => void) => void;
  docChanges: () => Array<DocChange<T>>;
}

// ---------------------------------------------------------------------------
// Field Value Sentinels
// ---------------------------------------------------------------------------
const DOCUMENT_ID_SENTINEL = '__documentId__';

export function documentId(): string {
  return DOCUMENT_ID_SENTINEL;
}

export function serverTimestamp() {
  return { __sbOp: 'serverTimestamp' as const };
}

export function increment(n: number) {
  return { __sbOp: 'increment' as const, value: n };
}

export function arrayUnion(...elements: any[]) {
  return { __sbOp: 'arrayUnion' as const, values: elements };
}

export function arrayRemove(...elements: any[]) {
  return { __sbOp: 'arrayRemove' as const, values: elements };
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

// ---------------------------------------------------------------------------
// Path Resolution
// ---------------------------------------------------------------------------
function normalizePathSegments(segments: string[]): string[] {
  return segments
    .flatMap((s) => String(s).split('/'))
    .map((s) => s.trim())
    .filter(Boolean);
}

export function collection(_db: any, ...pathSegments: string[]): CollectionRef {
  const segs = normalizePathSegments(pathSegments);
  if (segs.length >= 3 && segs[0] === 'tours' && segs[2] === 'reviews') {
    const tourId = segs[1];
    return {
      __kind: 'collection',
      collectionName: 'reviews',
      table: 'reviews',
      path: `tours/${tourId}/reviews`,
      implicitFilters: [{ field: 'tourId', op: '==', value: tourId }],
      implicitData: { tourId },
    };
  }
  const colName = segs[segs.length - 1] || '';
  return {
    __kind: 'collection',
    collectionName: colName,
    table: resolveTableName(colName),
    path: segs.join('/'),
    implicitFilters: [],
  };
}

export function collectionGroup(_db: any, collectionId: string): CollectionRef {
  return {
    __kind: 'collection',
    collectionName: collectionId,
    table: resolveTableName(collectionId),
    path: collectionId,
    implicitFilters: [],
  };
}

export function doc(parent: any, ...pathSegments: string[]): DocumentRef {
  if (parent && parent.__kind === 'collection' && pathSegments.length === 0) {
    const autoId = generateId();
    return {
      __kind: 'doc',
      collectionName: parent.collectionName,
      table: parent.table,
      id: autoId,
      path: `${parent.path}/${autoId}`,
      implicitData: parent.implicitData,
    };
  }

  const baseSegs = parent && parent.__kind === 'collection' ? normalizePathSegments([parent.path]) : [];
  const segs = [...baseSegs, ...normalizePathSegments(pathSegments)];

  if (segs.length >= 4 && segs[0] === 'tours' && segs[2] === 'reviews') {
    const tourId = segs[1];
    const reviewId = segs[3];
    return {
      __kind: 'doc',
      collectionName: 'reviews',
      table: 'reviews',
      id: reviewId,
      path: `reviews/${reviewId}`,
      implicitData: { tourId },
    };
  }

  const colName = segs[0] || '';
  const id = segs[1] || generateId();
  return {
    __kind: 'doc',
    collectionName: colName,
    table: resolveTableName(colName),
    id,
    path: `${colName}/${id}`,
  };
}

// ---------------------------------------------------------------------------
// Query Builders
// ---------------------------------------------------------------------------
export function where(field: string, op: WhereFilterOp, value: any): QueryConstraint {
  return { type: 'where', field, op, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { type: 'orderBy', field, direction };
}

export function limit(limitCount: number): QueryConstraint {
  return { type: 'limit', limitCount };
}

export function query(source: CollectionRef | QueryRef, ...constraints: QueryConstraint[]): QueryRef {
  if (source.__kind === 'query') {
    return {
      __kind: 'query',
      source: source.source,
      constraints: [...source.constraints, ...constraints],
    };
  }
  return {
    __kind: 'query',
    source,
    constraints,
  };
}

// ---------------------------------------------------------------------------
// Nested Field & Sentinel Resolution Helpers
// ---------------------------------------------------------------------------
function getNestedValue(obj: any, fieldPath: string, docId?: string): any {
  if (fieldPath === DOCUMENT_ID_SENTINEL) return docId;
  if (!obj || typeof obj !== 'object') return undefined;
  if (fieldPath in obj) return obj[fieldPath];
  const parts = fieldPath.split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

function setNestedValue(target: Record<string, any>, fieldPath: string, value: any) {
  if (!fieldPath.includes('.')) {
    target[fieldPath] = value;
    return;
  }
  const parts = fieldPath.split('.');
  let cur = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object' || Array.isArray(cur[key])) {
      cur[key] = {};
    } else {
      cur[key] = { ...cur[key] };
    }
    cur = cur[key];
  }
  cur[parts[parts.length - 1]] = value;
}

function normalizeComparable(val: any): any {
  if (val instanceof DbTimestamp) return val.toMillis();
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string' && ISO_DATE_RE.test(val)) {
    const t = Date.parse(val);
    if (!Number.isNaN(t)) return t;
  }
  return val;
}

function matchesConstraint(row: { id: string; data: Record<string, any> }, c: QueryConstraint): boolean {
  if (c.type !== 'where' || !c.field || !c.op) return true;
  const rawVal = getNestedValue(row.data, c.field, row.id);
  const target = c.value;

  switch (c.op) {
    case '==':
      if (typeof rawVal === 'string' && typeof target === 'string' && (c.field === 'email' || c.field === 'customerData.email')) {
        return rawVal.toLowerCase() === target.toLowerCase();
      }
      return rawVal === target;
    case '!=':
      return rawVal !== target;
    case '<':
      return normalizeComparable(rawVal) < normalizeComparable(target);
    case '<=':
      return normalizeComparable(rawVal) <= normalizeComparable(target);
    case '>':
      return normalizeComparable(rawVal) > normalizeComparable(target);
    case '>=':
      return normalizeComparable(rawVal) >= normalizeComparable(target);
    case 'in':
      return Array.isArray(target) && target.includes(rawVal);
    case 'not-in':
      return Array.isArray(target) && !target.includes(rawVal);
    case 'array-contains':
      return Array.isArray(rawVal) && rawVal.includes(target);
    case 'array-contains-any':
      return Array.isArray(rawVal) && Array.isArray(target) && target.some((t) => rawVal.includes(t));
    default:
      return true;
  }
}

function resolvePayloadForWrite(
  existing: Record<string, any> | null,
  patch: Record<string, any>,
  merge: boolean
): Record<string, any> {
  const nowIso = new Date().toISOString();
  const base: Record<string, any> = merge && existing ? { ...existing } : {};

  const resolveValue = (val: any, prevVal: any): any => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (val instanceof DbTimestamp) return val.toISOString();
    if (val instanceof Date) return val.toISOString();

    if (typeof val === 'object' && val.__sbOp) {
      if (val.__sbOp === 'serverTimestamp') return nowIso;
      if (val.__sbOp === 'increment') {
        return (Number(prevVal) || 0) + (Number(val.value) || 0);
      }
      if (val.__sbOp === 'arrayUnion') {
        const current = Array.isArray(prevVal) ? [...prevVal] : [];
        for (const item of val.values || []) {
          if (!current.some((x) => JSON.stringify(x) === JSON.stringify(item))) {
            current.push(item);
          }
        }
        return current;
      }
      if (val.__sbOp === 'arrayRemove') {
        const current = Array.isArray(prevVal) ? prevVal : [];
        const removeSet = (val.values || []).map((x: any) => JSON.stringify(x));
        return current.filter((item) => !removeSet.includes(JSON.stringify(item)));
      }
    }

    if (Array.isArray(val)) {
      return val.map((item) => resolveValue(item, undefined)).filter((x) => x !== undefined);
    }

    if (typeof val === 'object') {
      const cleaned: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        const prevChild = prevVal && typeof prevVal === 'object' ? prevVal[k] : undefined;
        const resolved = resolveValue(v, prevChild);
        if (resolved !== undefined) cleaned[k] = resolved;
      }
      return cleaned;
    }

    return val;
  };

  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) continue;
    const prevVal = getNestedValue(base, key);
    const resolved = resolveValue(val, prevVal);
    if (resolved !== undefined) {
      setNestedValue(base, key, resolved);
    }
  }

  return base;
}

function makeDocSnap<T = Record<string, any>>(
  ref: DocumentRef,
  row: { id: string; data: Record<string, any>; created_at?: string; updated_at?: string } | null
): DocumentSnap<T> {
  if (!row) {
    return {
      id: ref.id,
      ref,
      exists: () => false,
      data: () => undefined as any,
    };
  }

  const rawData: Record<string, any> = {
    ...(row.data || {}),
  };
  if (rawData.createdAt === undefined && row.created_at) {
    rawData.createdAt = row.created_at;
  }
  if (rawData.updatedAt === undefined && row.updated_at) {
    rawData.updatedAt = row.updated_at;
  }

  const hydrated = hydrateTimestamps(rawData) as T;
  return {
    id: row.id,
    ref: { ...ref, id: row.id, path: `${ref.collectionName}/${row.id}` },
    exists: () => true,
    data: () => hydrated,
  };
}

function extractD1QueryArgs(target: CollectionRef | QueryRef) {
  const source = target.__kind === 'query' ? target.source : target;
  const constraints: QueryConstraint[] = [
    ...source.implicitFilters.map((f) => ({ type: 'where' as const, ...f })),
    ...(target.__kind === 'query' ? target.constraints : []),
  ];

  let indexField: string | undefined;
  let indexValue: any;
  const remainingWhere: QueryConstraint[] = [];
  const orderBys: QueryConstraint[] = [];
  let limitVal: number | undefined;

  for (const c of constraints) {
    if (c.type === 'where' && c.field && c.op) {
      if (!indexField && c.op === '==' && CONVEX_INDEXED_FIELDS.has(c.field) && c.value !== undefined) {
        indexField = c.field;
        indexValue = c.value;
      } else {
        remainingWhere.push(c);
      }
    } else if (c.type === 'orderBy') {
      orderBys.push(c);
    } else if (c.type === 'limit' && typeof c.limitCount === 'number') {
      limitVal = c.limitCount;
    }
  }

  return { source, indexField, indexValue, remainingWhere, orderBys, limitVal };
}

function shapeQueryRows<T>(
  source: CollectionRef,
  rawRows: Array<{ id: string; data: Record<string, any>; created_at?: string; updated_at?: string }>,
  remainingWhere: QueryConstraint[],
  orderBys: QueryConstraint[],
  limitVal?: number
): QuerySnap<T> {
  let rows = Array.isArray(rawRows) ? [...rawRows] : [];

  if (remainingWhere.length > 0) {
    rows = rows.filter((row) => remainingWhere.every((c) => matchesConstraint(row, c)));
  }

  if (orderBys.length > 0) {
    rows.sort((a, b) => {
      for (const ob of orderBys) {
        if (!ob.field) continue;
        const rawA =
          ob.field === 'createdAt'
            ? a.data?.createdAt ?? a.created_at
            : ob.field === 'updatedAt'
            ? a.data?.updatedAt ?? a.updated_at
            : getNestedValue(a.data, ob.field, a.id);
        const rawB =
          ob.field === 'createdAt'
            ? b.data?.createdAt ?? b.created_at
            : ob.field === 'updatedAt'
            ? b.data?.updatedAt ?? b.updated_at
            : getNestedValue(b.data, ob.field, b.id);
        const va = normalizeComparable(rawA);
        const vb = normalizeComparable(rawB);
        if (va === vb) continue;
        if (va === undefined || va === null) return 1;
        if (vb === undefined || vb === null) return -1;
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

  if (limitVal !== undefined && rows.length > limitVal) {
    rows = rows.slice(0, limitVal);
  }

  const docs = rows.map((row) =>
    makeDocSnap<T>(
      {
        __kind: 'doc',
        collectionName: source.collectionName,
        table: source.table,
        id: row.id,
        path: `${source.collectionName}/${row.id}`,
      },
      row
    )
  );

  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb) => docs.forEach(cb),
    docChanges: () =>
      docs.map((d, idx) => ({
        type: 'added' as const,
        doc: d,
        oldIndex: -1,
        newIndex: idx,
      })),
  };
}

// ---------------------------------------------------------------------------
// Core CRUD Operations (Cloudflare D1 via `/api/db/*`)
// ---------------------------------------------------------------------------
export async function getDoc<T = Record<string, any>>(ref: DocumentRef): Promise<DocumentSnap<T>> {
  const res = await d1ApiRequest<{ doc: any }>('/api/db/get', {
    collection: ref.table,
    docId: ref.id,
  });
  return makeDocSnap<T>(ref, res?.doc || null);
}

export async function getDocFromServer<T = Record<string, any>>(ref: DocumentRef): Promise<DocumentSnap<T>> {
  return getDoc<T>(ref);
}

async function executeQuery<T = Record<string, any>>(target: CollectionRef | QueryRef): Promise<QuerySnap<T>> {
  const { source, indexField, indexValue, remainingWhere, orderBys, limitVal } =
    extractD1QueryArgs(target);

  const res = await d1ApiRequest<{ docs: any[] }>('/api/db/query', {
    collection: source.table,
    ...(indexField !== undefined ? { indexField, indexValue } : {}),
  });

  return shapeQueryRows<T>(source, res?.docs || [], remainingWhere, orderBys, limitVal);
}

export async function getDocs<T = Record<string, any>>(target: CollectionRef | QueryRef): Promise<QuerySnap<T>> {
  return executeQuery<T>(target);
}

export async function getDocsFromServer<T = Record<string, any>>(target: CollectionRef | QueryRef): Promise<QuerySnap<T>> {
  return executeQuery<T>(target);
}

export async function addDoc(colRef: CollectionRef, payload: Record<string, any>): Promise<DocumentRef> {
  const id = generateId();
  const mergedInput = colRef.implicitData ? { ...colRef.implicitData, ...payload } : payload;
  const resolved = resolvePayloadForWrite(null, mergedInput, false);
  if (!resolved.createdAt) {
    resolved.createdAt = new Date().toISOString();
  }

  await d1ApiRequest('/api/db/upsert', {
    collection: colRef.table,
    docId: id,
    data: resolved,
    merge: false,
  });

  notifyTableChanged(colRef.table);
  return {
    __kind: 'doc',
    collectionName: colRef.collectionName,
    table: colRef.table,
    id,
    path: `${colRef.collectionName}/${id}`,
  };
}

export async function setDoc(
  docRef: DocumentRef,
  payload: Record<string, any>,
  options?: { merge?: boolean }
): Promise<void> {
  const merge = Boolean(options?.merge);
  let existingData: Record<string, any> | null = null;

  if (merge) {
    const existing = await d1ApiRequest<{ doc: any }>('/api/db/get', {
      collection: docRef.table,
      docId: docRef.id,
    });
    existingData = (existing?.doc?.data as Record<string, any>) || null;
  }

  const mergedInput = docRef.implicitData ? { ...docRef.implicitData, ...payload } : payload;
  const resolved = resolvePayloadForWrite(existingData, mergedInput, merge);

  await d1ApiRequest('/api/db/upsert', {
    collection: docRef.table,
    docId: docRef.id,
    data: resolved,
    merge: false,
  });

  notifyTableChanged(docRef.table);
}

export async function updateDoc(docRef: DocumentRef, patch: Record<string, any>): Promise<void> {
  const existing = await d1ApiRequest<{ doc: any }>('/api/db/get', {
    collection: docRef.table,
    docId: docRef.id,
  });

  const existingData = (existing?.doc?.data as Record<string, any>) || {};
  const resolved = resolvePayloadForWrite(existingData, patch, true);

  await d1ApiRequest('/api/db/upsert', {
    collection: docRef.table,
    docId: docRef.id,
    data: resolved,
    merge: false,
  });

  notifyTableChanged(docRef.table);
}

export async function deleteDoc(docRef: DocumentRef): Promise<void> {
  await d1ApiRequest('/api/db/delete', {
    collection: docRef.table,
    docId: docRef.id,
  });

  notifyTableChanged(docRef.table);
}

// ---------------------------------------------------------------------------
// Batches & Transactions
// ---------------------------------------------------------------------------
export function writeBatch(_db: any) {
  const ops: Array<() => Promise<void>> = [];
  return {
    set(docRef: DocumentRef, data: Record<string, any>, options?: { merge?: boolean }) {
      ops.push(() => setDoc(docRef, data, options));
      return this;
    },
    update(docRef: DocumentRef, data: Record<string, any>) {
      ops.push(() => updateDoc(docRef, data));
      return this;
    },
    delete(docRef: DocumentRef) {
      ops.push(() => deleteDoc(docRef));
      return this;
    },
    async commit() {
      for (const op of ops) {
        await op();
      }
    },
  };
}

export async function runTransaction<T>(
  _db: any,
  updateFunction: (transaction: {
    get: <D = Record<string, any>>(ref: DocumentRef) => Promise<DocumentSnap<D>>;
    set: (ref: DocumentRef, data: Record<string, any>, options?: { merge?: boolean }) => void;
    update: (ref: DocumentRef, data: Record<string, any>) => void;
    delete: (ref: DocumentRef) => void;
  }) => Promise<T>
): Promise<T> {
  const pendingWrites: Array<() => Promise<void>> = [];
  const tx = {
    get: <D = Record<string, any>>(ref: DocumentRef) => getDoc<D>(ref),
    set: (ref: DocumentRef, data: Record<string, any>, options?: { merge?: boolean }) => {
      pendingWrites.push(() => setDoc(ref, data, options));
    },
    update: (ref: DocumentRef, data: Record<string, any>) => {
      pendingWrites.push(() => updateDoc(ref, data));
    },
    delete: (ref: DocumentRef) => {
      pendingWrites.push(() => deleteDoc(ref));
    },
  };

  const result = await updateFunction(tx);
  for (const write of pendingWrites) {
    await write();
  }
  return result;
}

// ---------------------------------------------------------------------------
// Reactive Subscriptions (Initial D1 fetch + Same-tab / Cross-tab Bus + Focus Sync)
// ---------------------------------------------------------------------------
export function onSnapshot<T = Record<string, any>>(
  target: DocumentRef | CollectionRef | QueryRef,
  onNext: (snapshot: any) => void,
  onError?: (error: any) => void
): () => void {
  let active = true;
  const table = target.__kind === 'query' ? target.source.table : target.table;
  let lastFetchMs = 0;

  let prevDocsMap: Map<string, { doc: DocumentSnap<T>; serialized: string; index: number }> | null = null;

  const attachDiffDocChanges = (snap: QuerySnap<T>): QuerySnap<T> => {
    const nextMap = new Map<string, { doc: DocumentSnap<T>; serialized: string; index: number }>();
    snap.docs.forEach((d, idx) => {
      let serialized = '';
      try {
        serialized = JSON.stringify(d.data());
      } catch {
        serialized = String(idx);
      }
      nextMap.set(d.id, { doc: d, serialized, index: idx });
    });

    const changes: Array<DocChange<T>> = [];
    if (!prevDocsMap) {
      snap.docs.forEach((d, idx) => {
        changes.push({ type: 'added', doc: d, oldIndex: -1, newIndex: idx });
      });
    } else {
      snap.docs.forEach((d, idx) => {
        const prev = prevDocsMap!.get(d.id);
        const cur = nextMap.get(d.id)!;
        if (!prev) {
          changes.push({ type: 'added', doc: d, oldIndex: -1, newIndex: idx });
        } else if (prev.serialized !== cur.serialized) {
          changes.push({ type: 'modified', doc: d, oldIndex: prev.index, newIndex: idx });
        }
      });
      prevDocsMap.forEach((prev, id) => {
        if (!nextMap.has(id)) {
          changes.push({ type: 'removed', doc: prev.doc, oldIndex: prev.index, newIndex: -1 });
        }
      });
    }
    prevDocsMap = nextMap;

    return {
      ...snap,
      docChanges: () => changes,
    };
  };

  const emitNext = (snap: any) => {
    if (!active) return;
    try {
      const enriched = target.__kind === 'doc' ? snap : attachDiffDocChanges(snap);
      onNext(enriched);
    } catch (cbErr) {
      console.error(`[D1 onSnapshot callback error:${table}]`, cbErr);
    }
  };

  const emitError = (err: any) => {
    if (!active) return;
    if (onError) {
      try {
        onError(err);
      } catch (errCbErr) {
        console.error(`[D1 onSnapshot onError:${table}]`, errCbErr);
      }
    } else {
      console.error(`[D1 onSnapshot:${table}]`, err);
    }
  };

  const fetchOnce = async () => {
    if (!active) return;
    lastFetchMs = Date.now();
    try {
      const snap =
        target.__kind === 'doc' ? await getDoc<T>(target) : await executeQuery<T>(target);
      emitNext(snap);
    } catch (err) {
      emitError(err);
    }
  };

  const unsubLocal = subscribeLocalTable(table, () => void fetchOnce());

  // Re-fetch once when auth state transitions so authenticated collections populate cleanly
  let lastAuthUid = auth.currentUser?.uid || null;
  const unsubAuth = auth.subscribe((u) => {
    const nextUid = u?.uid || null;
    if (nextUid !== lastAuthUid) {
      lastAuthUid = nextUid;
      void fetchOnce();
    }
  });

  // Lightweight visibility sync when returning to the tab (throttled to 15s)
  const handleVisibility = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastFetchMs > 15_000) {
      void fetchOnce();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  void fetchOnce();

  return () => {
    active = false;
    unsubLocal();
    unsubAuth();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}

export function isQuotaExceededError(_error: any): boolean {
  return false;
}

export function isFirestoreQuotaExhausted(): boolean {
  return false;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface DatabaseErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export type FirestoreErrorInfo = DatabaseErrorInfo;

export function handleDatabaseError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: DatabaseErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };

  const errorJson = JSON.stringify(errInfo);
  console.error('D1 DB Error: ', errorJson);
  throw new Error(errorJson);
}

export const handleFirestoreError = handleDatabaseError;
