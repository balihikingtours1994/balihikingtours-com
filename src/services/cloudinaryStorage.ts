/**
 * Cloudinary Signed Upload & Verification Service
 * Uses pure Web APIs (fetch, FormData, crypto.subtle SHA-1) so it runs natively on
 * Cloudflare Workers, Cloudflare Pages Functions, and Node.js without Node-only SDKs.
 *
 * Security: CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET remain strictly server-side.
 */

import {
  detectRasterImageMime,
  isPrivateOrBlockedHost,
  normalizeSafeImageMime,
  readResponseBytesWithLimit,
  verifyPublicHostViaDoh,
} from '../lib/mediaSecurity.ts';

export interface CloudinaryEnvConfig {
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  CLOUDINARY_UPLOAD_FOLDER?: string;
}

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  cloudName: string;
}

const MAX_CLOUDINARY_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const CLOUD_NAME_REGEX = /^[a-z0-9_-]{2,80}$/i;

function readEnv(override?: CloudinaryEnvConfig) {
  const proc: CloudinaryEnvConfig =
    typeof process !== 'undefined' && process.env ? (process.env as any) : {};
  const cloudName = String(
    override?.CLOUDINARY_CLOUD_NAME ?? proc.CLOUDINARY_CLOUD_NAME ?? ''
  ).trim();
  const apiKey = String(
    override?.CLOUDINARY_API_KEY ?? proc.CLOUDINARY_API_KEY ?? ''
  ).trim();
  const apiSecret = String(
    override?.CLOUDINARY_API_SECRET ?? proc.CLOUDINARY_API_SECRET ?? ''
  ).trim();
  const folder = sanitizeCloudinaryFolder(
    override?.CLOUDINARY_UPLOAD_FOLDER ?? proc.CLOUDINARY_UPLOAD_FOLDER ?? 'balitrava'
  );
  return { cloudName, apiKey, apiSecret, folder };
}

export function sanitizeCloudinaryFolder(raw?: string): string {
  const cleaned = String(raw || 'balitrava')
    .trim()
    .replace(/[^a-zA-Z0-9/_-]+/g, '-')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 120);
  return cleaned || 'balitrava';
}

export function sanitizeCloudinaryPublicId(raw: string): string {
  return String(raw || 'image')
    .trim()
    .replace(/\.[a-z0-9]{1,8}$/i, '')
    .replace(/[^a-zA-Z0-9/_-]+/g, '-')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 180) || 'image';
}

export function getCloudinaryCloudName(override?: CloudinaryEnvConfig): string {
  return readEnv(override).cloudName;
}

export function getCloudinaryDefaultFolder(override?: CloudinaryEnvConfig): string {
  return readEnv(override).folder;
}

export function isCloudinaryConfigured(override?: CloudinaryEnvConfig): boolean {
  const cfg = readEnv(override);
  return Boolean(
    cfg.cloudName &&
      CLOUD_NAME_REGEX.test(cfg.cloudName) &&
      cfg.apiKey &&
      cfg.apiSecret
  );
}

export function getCloudinaryStatus(override?: CloudinaryEnvConfig) {
  const cfg = readEnv(override);
  return {
    configured: isCloudinaryConfigured(override),
    cloudName: cfg.cloudName || null,
    defaultFolder: cfg.folder,
    hasApiKey: Boolean(cfg.apiKey),
    hasApiSecret: Boolean(cfg.apiSecret),
  };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export async function signCloudinaryParams(
  params: Record<string, string | number | boolean | undefined>,
  apiSecret: string
): Promise<string> {
  const entries = Object.entries(params)
    .filter(([k, v]) => {
      if (v === undefined || v === null || v === '') return false;
      if (k === 'file' || k === 'cloud_name' || k === 'resource_type' || k === 'api_key' || k === 'signature') {
        return false;
      }
      return true;
    })
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${String(v)}`);

  const toSign = `${entries.join('&')}${apiSecret}`;
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(toSign));
  return bytesToHex(new Uint8Array(digest));
}

export function isTargetCloudinaryUrl(url: string, override?: CloudinaryEnvConfig): boolean {
  const cloudName = getCloudinaryCloudName(override);
  if (!cloudName || typeof url !== 'string') return false;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return false;
    return parsed.pathname.toLowerCase().startsWith(`/${cloudName.toLowerCase()}/`);
  } catch {
    return false;
  }
}

export function extractCloudinaryCloudNameFromUrl(url: string): string | null {
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 3) return null;
    const candidate = segments[0].trim();
    return CLOUD_NAME_REGEX.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function extractCloudinaryPublicIdFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return null;
    // Pattern: /<cloud_name>/image/upload/<optional_transforms>/<optional_v1234>/<public_id>.<ext>
    const match = parsed.pathname.match(/\/(?:image|raw|video)\/(?:upload|fetch|authenticated)\/(.+)$/i);
    if (!match) return null;
    const parts = match[1].split('/').filter(Boolean);
    if (parts.length === 0) return null;

    // Strip leading transformation segments (contain commas or known transform prefixes) and version segments (v123456)
    let startIdx = 0;
    while (startIdx < parts.length - 1) {
      const seg = parts[startIdx];
      const isVersion = /^v\d{5,}$/.test(seg);
      const isTransform =
        seg.includes(',') ||
        /^(?:f_|q_|w_|h_|c_|g_|dpr_|ar_|e_|t_|fl_|b_|bo_|r_|a_|l_|u_)/.test(seg);
      if (isVersion) {
        startIdx += 1;
        break;
      }
      if (isTransform) {
        startIdx += 1;
        continue;
      }
      break;
    }

    const tail = parts.slice(startIdx).join('/');
    if (!tail) return null;
    return sanitizeCloudinaryPublicId(decodeURIComponent(tail));
  } catch {
    return null;
  }
}

/**
 * Strips delivery transforms from an old Cloudinary URL so we import the highest-quality original asset.
 */
export function normalizeCloudinaryOriginalUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return rawUrl.trim();
    const match = parsed.pathname.match(/^\/([^/]+)\/image\/upload\/(.+)$/i);
    if (!match) return rawUrl.trim();
    const cloudName = match[1];
    const parts = match[2].split('/').filter(Boolean);
    const cleanedParts: string[] = [];
    let passedTransforms = false;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      if (!passedTransforms && i < parts.length - 1) {
        const isTransform =
          seg.includes(',') ||
          /^(?:f_|q_|w_|h_|c_|g_|dpr_|ar_|e_|t_|fl_|b_|bo_|r_|a_)/.test(seg);
        if (isTransform) {
          continue;
        }
        passedTransforms = true;
      }
      cleanedParts.push(seg);
    }
    if (cleanedParts.length === 0) return rawUrl.trim();
    return `https://res.cloudinary.com/${cloudName}/image/upload/${cleanedParts.join('/')}`;
  } catch {
    return rawUrl.trim();
  }
}

export async function uploadBytesToCloudinary(options: {
  bytes: Uint8Array;
  fileName?: string;
  contentType?: string;
  folder?: string;
  publicId?: string;
  overwrite?: boolean;
  uniqueFilename?: boolean;
  env?: CloudinaryEnvConfig;
}): Promise<CloudinaryUploadResult> {
  const cfg = readEnv(options.env);
  if (!isCloudinaryConfigured(options.env)) {
    throw new Error(
      'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
    );
  }

  if (!options.bytes || options.bytes.byteLength === 0) {
    throw new Error('Empty image payload.');
  }
  if (options.bytes.byteLength > MAX_CLOUDINARY_IMAGE_BYTES) {
    throw new Error('Image exceeds the 10MB upload limit.');
  }

  const detectedMime = detectRasterImageMime(options.bytes);
  if (!detectedMime) {
    throw new Error('Only verified raster images (JPEG, PNG, WebP, GIF, AVIF) are supported.');
  }
  const safeMime = normalizeSafeImageMime(options.contentType) || detectedMime;

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = sanitizeCloudinaryFolder(options.folder || cfg.folder);
  const signParams: Record<string, string | number | boolean | undefined> = {
    folder,
    timestamp,
    overwrite: options.overwrite !== false ? 'true' : 'false',
    unique_filename: options.uniqueFilename === true ? 'true' : 'false',
  };

  if (options.publicId) {
    signParams.public_id = sanitizeCloudinaryPublicId(options.publicId);
  }

  const signature = await signCloudinaryParams(signParams, cfg.apiSecret);

  const ext =
    safeMime === 'image/png'
      ? 'png'
      : safeMime === 'image/webp'
      ? 'webp'
      : safeMime === 'image/gif'
      ? 'gif'
      : safeMime === 'image/avif'
      ? 'avif'
      : 'jpg';
  const safeFileName = (options.fileName || `upload.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '-');

  const copy = new Uint8Array(options.bytes.byteLength);
  copy.set(options.bytes);
  const blob = new Blob([copy.buffer], { type: safeMime });

  const form = new FormData();
  form.append('file', blob, safeFileName);
  form.append('api_key', cfg.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('overwrite', String(signParams.overwrite));
  form.append('unique_filename', String(signParams.unique_filename));
  if (signParams.public_id) {
    form.append('public_id', String(signParams.public_id));
  }
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    body: form,
  });

  const bodyText = await resp.text();
  let parsed: any = {};
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    parsed = {};
  }

  if (!resp.ok || !parsed?.secure_url) {
    const errMsg = parsed?.error?.message || `Cloudinary upload failed (${resp.status})`;
    throw new Error(errMsg);
  }

  return {
    secureUrl: String(parsed.secure_url),
    publicId: String(parsed.public_id || ''),
    format: String(parsed.format || ext),
    bytes: Number(parsed.bytes || options.bytes.byteLength),
    width: typeof parsed.width === 'number' ? parsed.width : undefined,
    height: typeof parsed.height === 'number' ? parsed.height : undefined,
    cloudName: cfg.cloudName,
  };
}

/**
 * Downloads a remote public HTTPS image with SSRF protection (host allow/block, DNS DoH check,
 * redirect validation, 10MB cap, and raster magic-byte verification).
 */
export async function fetchVerifiedRemoteImage(
  sourceUrl: string,
  maxBytes = MAX_CLOUDINARY_IMAGE_BYTES
): Promise<{ bytes: Uint8Array; contentType: string; finalUrl: string }> {
  let currentUrl = sourceUrl.trim();

  for (let hop = 0; hop <= 4; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new Error('Invalid image URL.');
    }

    if (parsed.protocol !== 'https:') {
      throw new Error('Only HTTPS image URLs can be imported.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs with embedded credentials are not allowed.');
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) {
      throw new Error('Private or internal network hosts are blocked.');
    }
    const dnsOk = await verifyPublicHostViaDoh(parsed.hostname);
    if (!dnsOk) {
      throw new Error('Source host resolved to a blocked or private IP address.');
    }

    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5',
      },
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location || hop >= 4) {
        throw new Error('Too many redirects while fetching source image.');
      }
      currentUrl = new URL(location, parsed).toString();
      continue;
    }

    if (!resp.ok) {
      throw new Error(`Source returned HTTP ${resp.status}`);
    }

    const contentLengthHeader = resp.headers.get('content-length');
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (Number.isFinite(len) && len > maxBytes) {
        throw new Error('Source image exceeds the 10MB limit.');
      }
    }

    const bytes = await readResponseBytesWithLimit(resp, maxBytes);
    const detectedMime = detectRasterImageMime(bytes);
    if (!detectedMime) {
      throw new Error('Source URL did not return a valid raster image (JPEG, PNG, WebP, GIF, AVIF).');
    }

    const headerMime = normalizeSafeImageMime(resp.headers.get('content-type') || '');
    return {
      bytes,
      contentType: headerMime || detectedMime,
      finalUrl: parsed.toString(),
    };
  }

  throw new Error('Failed to fetch source image.');
}

export async function testCloudinaryConnection(
  override?: CloudinaryEnvConfig
): Promise<{
  ok: boolean;
  cloudName: string | null;
  defaultFolder: string;
  message: string;
}> {
  const cfg = readEnv(override);
  if (!isCloudinaryConfigured(override)) {
    return {
      ok: false,
      cloudName: cfg.cloudName || null,
      defaultFolder: cfg.folder,
      message:
        'Cloudinary credentials are incomplete. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
    };
  }

  try {
    const authHeader = `Basic ${btoa(`${cfg.apiKey}:${cfg.apiSecret}`)}`;
    const resp = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/ping`,
      {
        method: 'GET',
        headers: { Authorization: authHeader },
      }
    );
    const bodyText = await resp.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      parsed = {};
    }

    if (!resp.ok || parsed?.status !== 'ok') {
      return {
        ok: false,
        cloudName: cfg.cloudName,
        defaultFolder: cfg.folder,
        message: parsed?.error?.message || `Cloudinary rejected credentials (HTTP ${resp.status}).`,
      };
    }

    return {
      ok: true,
      cloudName: cfg.cloudName,
      defaultFolder: cfg.folder,
      message: `Connected to Cloudinary account "${cfg.cloudName}" (folder: ${cfg.folder}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      cloudName: cfg.cloudName,
      defaultFolder: cfg.folder,
      message: `Could not reach Cloudinary API: ${err?.message || 'Network error'}`,
    };
  }
}
