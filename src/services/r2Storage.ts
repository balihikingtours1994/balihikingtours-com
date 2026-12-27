/**
 * Cloudflare R2 Object Storage Service
 * - On Cloudflare Workers: uses the native `MEDIA_BUCKET` R2 binding (zero network hops).
 * - On Node.js / local dev: uses zero-dependency Web Crypto AWS Signature V4 against R2's S3 API.
 */

export interface R2EnvConfig {
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_URL?: string;
  MEDIA_BUCKET?: {
    put: (
      key: string,
      value: ArrayBuffer | Uint8Array | ReadableStream | string,
      options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }
    ) => Promise<any>;
    get: (key: string) => Promise<{
      body: ReadableStream;
      httpEtag?: string;
      httpMetadata?: { contentType?: string; cacheControl?: string };
      arrayBuffer: () => Promise<ArrayBuffer>;
    } | null>;
    delete: (key: string) => Promise<void>;
  };
}

function resolveEnv(override?: R2EnvConfig): R2EnvConfig {
  if (override) return override;
  return (typeof process !== 'undefined' ? (process.env as any) : {}) || {};
}

export function isR2Configured(overrideEnv?: R2EnvConfig): boolean {
  const env = resolveEnv(overrideEnv);
  if (env.MEDIA_BUCKET) return true;
  return Boolean(
    (env.R2_ACCOUNT_ID || '').trim() &&
      (env.R2_ACCESS_KEY_ID || '').trim() &&
      (env.R2_SECRET_ACCESS_KEY || '').trim() &&
      (env.R2_BUCKET_NAME || '').trim()
  );
}

export function sanitizeR2Segment(input: string, fallback = 'media'): string {
  const cleaned = String(input || '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[-_.]+|[-_.]+$/g, '');
  return cleaned || fallback;
}

export function sanitizeR2Key(rawKey: string): string | null {
  const normalized = String(rawKey || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    return null;
  }
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((p) => p === '.' || p === '..' || !/^[a-zA-Z0-9_.-]+$/.test(p))) {
    return null;
  }
  return parts.join('/');
}

export function buildR2PublicUrl(key: string, overrideEnv?: R2EnvConfig): string {
  const env = resolveEnv(overrideEnv);
  const publicBase = (env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (publicBase && publicBase.startsWith('http')) {
    return `${publicBase}/${key}`;
  }
  return `/api/media/${key}`;
}

export function buildR2ObjectKey(folder: string, originalName: string): string {
  const safeFolder = sanitizeR2Segment(folder, 'uploads');
  const safeName = sanitizeR2Segment(originalName, 'image.webp');
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `balitrava/${safeFolder}/${Date.now()}_${randomSuffix}_${safeName}`;
}

// ---------------------------------------------------------------------------
// Zero-dependency Web Crypto AWS Signature V4 helpers for R2 S3 API
// ---------------------------------------------------------------------------
function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hash = await crypto.subtle.digest('SHA-256', copy.buffer);
  return toHex(hash);
}

async function hmacSha256(key: Uint8Array | string, message: string): Promise<Uint8Array> {
  const keyBytes = typeof key === 'string' ? new TextEncoder().encode(key) : key;
  const keyCopy = new Uint8Array(keyBytes.byteLength);
  keyCopy.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

function encodeRfc3986Path(pathStr: string): string {
  return pathStr
    .split('/')
    .map((seg) =>
      encodeURIComponent(seg).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    )
    .join('/');
}

async function signR2Request(params: {
  method: 'PUT' | 'GET' | 'DELETE';
  key: string;
  body?: Uint8Array;
  contentType?: string;
  cacheControl?: string;
  env: R2EnvConfig;
}): Promise<{ url: string; headers: Record<string, string> }> {
  const accountId = (params.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (params.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (params.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (params.env.R2_BUCKET_NAME || '').trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error(
      'Cloudflare R2 S3 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME) are not configured.'
    );
  }

  const host = `${accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${encodeRfc3986Path(bucket)}/${encodeRfc3986Path(params.key)}`;
  const url = `https://${host}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';

  const payloadHash = await sha256(params.body || new Uint8Array(0));

  const headerMap: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headerMap['content-type'] = params.contentType;
  }
  if (params.cacheControl) {
    headerMap['cache-control'] = params.cacheControl;
  }

  const sortedKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap[k].trim()}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: authorization,
  };
  if (params.contentType) headers['Content-Type'] = params.contentType;
  if (params.cacheControl) headers['Cache-Control'] = params.cacheControl;

  return { url, headers };
}

/**
 * Uploads binary image bytes to Cloudflare R2 (native binding on Workers, SigV4 S3 API on Node).
 */
export async function uploadToR2(params: {
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
  folder?: string;
  explicitKey?: string;
  env?: R2EnvConfig;
}): Promise<{ key: string; url: string; backend: 'cloudflare-r2' }> {
  const env = resolveEnv(params.env);
  const sanitizedExplicit = params.explicitKey ? sanitizeR2Key(params.explicitKey) : null;
  const key = sanitizedExplicit || buildR2ObjectKey(params.folder || 'uploads', params.fileName);
  const cacheControl = 'public, max-age=31536000, immutable';

  // 1. Native Cloudflare Workers R2 bucket binding
  if (env.MEDIA_BUCKET) {
    await env.MEDIA_BUCKET.put(key, params.bytes, {
      httpMetadata: {
        contentType: params.contentType,
        cacheControl,
      },
    });
    return {
      key,
      url: buildR2PublicUrl(key, env),
      backend: 'cloudflare-r2',
    };
  }

  // 2. S3-compatible Cloudflare R2 API (Node.js / local dev)
  const { url, headers } = await signR2Request({
    method: 'PUT',
    key,
    body: params.bytes,
    contentType: params.contentType,
    cacheControl,
    env,
  });

  const bodyCopy = new Uint8Array(params.bytes.byteLength);
  bodyCopy.set(params.bytes);

  const response = await fetch(url, {
    method: 'PUT',
    headers,
    body: bodyCopy,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Cloudflare R2 upload failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  return {
    key,
    url: buildR2PublicUrl(key, env),
    backend: 'cloudflare-r2',
  };
}

/**
 * Retrieves an object from Cloudflare R2 for edge serving via `/api/media/:key`.
 */
export async function getFromR2(
  rawKey: string,
  overrideEnv?: R2EnvConfig
): Promise<{
  bytes: Uint8Array;
  contentType: string;
  etag?: string;
} | null> {
  const key = sanitizeR2Key(rawKey);
  if (!key) return null;
  const env = resolveEnv(overrideEnv);

  if (env.MEDIA_BUCKET) {
    const obj = await env.MEDIA_BUCKET.get(key);
    if (!obj) return null;
    const buf = await obj.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType: obj.httpMetadata?.contentType || 'image/webp',
      etag: obj.httpEtag,
    };
  }

  if (!isR2Configured(env)) return null;

  const { url, headers } = await signR2Request({
    method: 'GET',
    key,
    env,
  });

  const response = await fetch(url, { method: 'GET', headers });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Cloudflare R2 fetch failed (${response.status})`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return {
    bytes: new Uint8Array(arrayBuffer),
    contentType: response.headers.get('content-type') || 'image/webp',
    etag: response.headers.get('etag') || undefined,
  };
}
