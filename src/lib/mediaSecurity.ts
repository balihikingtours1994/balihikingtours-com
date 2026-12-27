export const ALLOWED_RASTER_IMAGE_MIMES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const SANDBOX_MEDIA_CSP = "default-src 'none'; sandbox;";

export const SAFE_UPLOAD_ID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;

export const MAX_IMAGE_PROXY_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Normalizes a Content-Type header value and returns it ONLY if it is in the
 * strict raster-only image allowlist (explicitly rejects SVG, HTML, XML, etc.).
 */
export function normalizeSafeImageMime(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let mime = raw.split(';')[0].trim().toLowerCase();
  if (mime === 'image/jpg') mime = 'image/jpeg';
  return ALLOWED_RASTER_IMAGE_MIMES.has(mime) ? mime : null;
}

/**
 * Validates raster image magic bytes to prevent MIME spoofing, SVG XSS uploads,
 * and HTML/polyglot file uploads.
 */
export function detectRasterImageMime(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // AVIF / ISOBMFF: ....ftyp(avif|avis|mif1|msf1)
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1' || brand === 'msf1') {
      return 'image/avif';
    }
  }

  return null;
}

function isBlockedIpv4Tuple(a: number, b: number, c: number, d: number): boolean {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    !Number.isInteger(d) ||
    a < 0 ||
    a > 255 ||
    b < 0 ||
    b > 255 ||
    c < 0 ||
    c > 255 ||
    d < 0 ||
    d > 255
  ) {
    return true;
  }
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast, reserved, broadcast
  return false;
}

/**
 * Parses an IPv6 address (including compressed `::` and embedded IPv4 suffix)
 * into 8 normalized 16-bit groups. Returns null if malformed.
 */
function parseIpv6Hextets(raw: string): number[] | null {
  // Strip zone index if present (e.g. fe80::1%eth0)
  let addr = raw.split('%')[0];
  if (!addr) return null;

  // Handle embedded dotted IPv4 tail (e.g. ::ffff:127.0.0.1, ::127.0.0.1, 64:ff9b::169.254.169.254)
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = addr.slice(lastColon + 1);
    const m = ipv4Tail.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const nums = m.slice(1).map(Number);
    if (nums.some((n) => n < 0 || n > 255)) return null;
    const hi = ((nums[0] << 8) | nums[1]).toString(16);
    const lo = ((nums[2] << 8) | nums[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = addr.split('::');
  if (parts.length > 2) return null;

  const parseGroupList = (s: string): number[] | null => {
    if (!s) return [];
    const groups = s.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  if (parts.length === 1) {
    const full = parseGroupList(parts[0]);
    return full && full.length === 8 ? full : null;
  }

  const left = parseGroupList(parts[0]);
  const right = parseGroupList(parts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv6Hextets(h: number[]): boolean {
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h;
  const allZeroPrefix6 = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0;

  // Unspecified (::) and loopback (::1) in any zero-padded representation
  if (allZeroPrefix6 && h6 === 0 && (h7 === 0 || h7 === 1)) return true;

  // IPv4-compatible IPv6 (::/96, e.g. ::127.0.0.1, ::169.254.169.254)
  if (allZeroPrefix6) {
    return isBlockedIpv4Tuple((h6 >> 8) & 0xff, h6 & 0xff, (h7 >> 8) & 0xff, h7 & 0xff);
  }

  // IPv4-mapped IPv6 (::ffff:0:0/96)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isBlockedIpv4Tuple((h6 >> 8) & 0xff, h6 & 0xff, (h7 >> 8) & 0xff, h7 & 0xff);
  }

  // NAT64 well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48)
  if (h0 === 0x0064 && h1 === 0xff9b) {
    if (h2 === 0x0001) return true;
    if (h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
      return isBlockedIpv4Tuple((h6 >> 8) & 0xff, h6 & 0xff, (h7 >> 8) & 0xff, h7 & 0xff);
    }
  }

  // 6to4 (2002::/16) — embeds IPv4 in h1 & h2
  if (h0 === 0x2002) {
    return isBlockedIpv4Tuple((h1 >> 8) & 0xff, h1 & 0xff, (h2 >> 8) & 0xff, h2 & 0xff);
  }

  // Teredo (2001:0000::/32) & Documentation (2001:db8::/32)
  if (h0 === 0x2001 && (h1 === 0x0000 || h1 === 0x0db8)) return true;

  // Unique Local Addresses (fc00::/7)
  if ((h0 & 0xfe00) === 0xfc00) return true;

  // Link-Local (fe80::/10) and deprecated Site-Local (fec0::/10)
  if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) return true;

  // Multicast (ff00::/8)
  if ((h0 & 0xff00) === 0xff00) return true;

  return false;
}

/**
 * Blocks loopback, RFC1918, CGNAT, link-local/cloud metadata, multicast,
 * IPv6 private/mapped/NAT64/6to4/IPv4-compatible ranges, and obfuscated numeric IP forms.
 */
export function isPrivateOrBlockedHost(hostname: string): boolean {
  const raw = String(hostname || '').trim().toLowerCase();
  if (!raw) return true;

  // Strip IPv6 brackets and trailing DNS root dots
  const host = raw.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // Block pure integer / hex / octal IPv4 obfuscation (e.g., 2130706433, 0x7f000001, 0177.0.0.1, 127.1)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  if (/^[\da-fx.]+$/i.test(host) && !/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
    const parts = host.split('.');
    if (parts.every((p) => /^(0x[0-9a-f]+|\d+)$/i.test(p))) {
      return true;
    }
  }

  // Standard dotted IPv4 (also catch octal leading zeroes like 0177.0.0.1)
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    if (ipv4Match.slice(1).some((part) => part.length > 1 && part.startsWith('0'))) {
      return true;
    }
    return isBlockedIpv4Tuple(
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4])
    );
  }

  // IPv6 normalized validation (fail closed if malformed IPv6 literal)
  if (host.includes(':')) {
    const hextets = parseIpv6Hextets(host);
    if (!hextets) return true;
    return isBlockedIpv6Hextets(hextets);
  }

  return false;
}

/**
 * Resolves A and AAAA records via DNS-over-HTTPS (works in both Cloudflare Workers and Node)
 * and fails closed if any resolved IP is private/reserved or if resolution fails.
 */
export async function verifyPublicHostViaDoh(hostname: string): Promise<boolean> {
  const cleanHost = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!cleanHost || isPrivateOrBlockedHost(cleanHost)) return false;

  // Already a validated public IP literal (no DNS lookup needed)
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(cleanHost) || cleanHost.includes(':')) {
    return !isPrivateOrBlockedHost(cleanHost);
  }

  try {
    const queryTypes = ['A', 'AAAA'] as const;
    let resolvedAny = false;

    for (const qType of queryTypes) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(
          `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(cleanHost)}&type=${qType}`,
          {
            headers: { Accept: 'application/dns-json' },
            signal: controller.signal,
          }
        );
        if (!res.ok) continue;
        const data: any = await res.json().catch(() => null);
        const answers: any[] = Array.isArray(data?.Answer) ? data.Answer : [];
        for (const ans of answers) {
          // Record type 1 = A, 28 = AAAA
          if ((ans?.type === 1 || ans?.type === 28) && typeof ans?.data === 'string') {
            resolvedAny = true;
            if (isPrivateOrBlockedHost(ans.data)) {
              return false;
            }
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    return resolvedAny;
  } catch {
    return false;
  }
}

/**
 * Streams a fetch Response body into a Uint8Array while strictly enforcing a byte cap
 * before buffering into memory (prevents OOM/DoS on chunked responses without Content-Length).
 */
export async function readResponseBytesWithLimit(
  response: Response,
  maxBytes: number
): Promise<Uint8Array | null> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    return buf.byteLength <= maxBytes ? buf : null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}
