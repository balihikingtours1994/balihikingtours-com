import dns from 'node:dns/promises';
import net from 'node:net';
import { Type } from '@google/genai';
import { isPrivateOrBlockedHost, verifyPublicHostViaDoh } from '../lib/mediaSecurity';
import {
  buildDefaultImportantInfo,
  buildDefaultImportantInfoSections,
  buildDefaultTourJson,
  buildDefaultWhatToExpect,
  getCheapestPackagePriceRange,
  getLowestTourPrice,
  inferLocation,
  makeFactoryId,
  normalizeStepTime,
  parsePackagePriceTiers,
  parseTourDocumentToJson,
  slugifyTourTitle,
  type ParsedDocumentExtractedMeta,
  type TourJsonCustomAddOn,
  type TourJsonFaqItem,
  type TourJsonGeneratorInput,
  type TourJsonImportantInfoSection,
  type TourJsonOutput,
  type TourJsonPackage,
  type TourJsonPackageInput,
  type TourJsonPackageItineraryStep,
  type TourJsonPackageTier,
  type TourJsonWhatToExpectItem,
} from '../lib/tourJsonTemplate.ts';
import type {
  AiProviderPreference,
  AiProvidersStatusResponse,
} from '../lib/aiProviders.ts';
import {
  callStructuredAiJson,
  getAiProvidersStatus,
  getGeminiServerClient,
  type AiExecutionMeta,
  type AiImagePart,
} from './aiProviderEngine.ts';

export type { AiProviderPreference, AiExecutionMeta };
export type AiProviderStatus = AiProvidersStatusResponse;

export async function getAiProviderStatus(
  env?: Record<string, any>
): Promise<AiProvidersStatusResponse> {
  return getAiProvidersStatus(env);
}

// ---------------------------------------------------------------------------
// SSRF-safe public URL validation & webpage text + image extraction
// ---------------------------------------------------------------------------
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      return true;
    }
    const firstHextet = parseInt(clean.split(':')[0] || '0', 16);
    if (Number.isNaN(firstHextet) || firstHextet === 0) return true;
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    const err: any = new Error('Please enter a valid website URL (starting with https:// or http://).');
    err.statusCode = 400;
    throw err;
  }

  // Auto-prepend https:// if user pasted a domain path without scheme (e.g. www.example.com/tour)
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^[a-z]+:/i.test(trimmed)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|\?|#|$)/i.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    const err: any = new Error('Invalid URL format. Example: https://example.com/bali-mount-batur-tour');
    err.statusCode = 400;
    throw err;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err: any = new Error('Only public http:// and https:// website URLs are supported.');
    err.statusCode = 400;
    throw err;
  }

  if (parsed.username || parsed.password) {
    const err: any = new Error('URLs with embedded credentials are not allowed.');
    err.statusCode = 400;
    throw err;
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    const err: any = new Error('Only standard web ports (80 / 443) are supported.');
    err.statusCode = 400;
    throw err;
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    const err: any = new Error('Private or internal network URLs are not allowed.');
    err.statusCode = 400;
    throw err;
  }

  if (isPrivateOrBlockedHost(host)) {
    const err: any = new Error('Private or internal network URLs are not allowed.');
    err.statusCode = 400;
    throw err;
  }

  const hostIpVersion = net.isIP(host.replace(/^\[|\]$/g, ''));
  if (hostIpVersion !== 0) {
    if (isPrivateOrReservedIp(host) || isPrivateOrBlockedHost(host)) {
      const err: any = new Error('Private or reserved IP addresses are not allowed.');
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      const err: any = new Error(`Could not resolve domain "${host}".`);
      err.statusCode = 400;
      throw err;
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address) || isPrivateOrBlockedHost(rec.address)) {
        const err: any = new Error('Target domain resolves to a private or internal network address.');
        err.statusCode = 400;
        throw err;
      }
    }
  } catch (dnsErr: any) {
    if (dnsErr?.statusCode) throw dnsErr;
    const errMsg = String(dnsErr?.message || dnsErr || '').toLowerCase();
    const isWorkerStub =
      dnsErr?.code === 'ENOSYS' ||
      errMsg.includes('unenv') ||
      errMsg.includes('not implemented');
    if (isWorkerStub) {
      const dohOk = await verifyPublicHostViaDoh(host);
      if (!dohOk) {
        const err: any = new Error('Target domain could not be verified as a public network address.');
        err.statusCode = 400;
        throw err;
      }
    } else {
      const err: any = new Error(`Could not resolve domain "${host}". Please check the URL.`);
      err.statusCode = 400;
      throw err;
    }
  }

  return parsed;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : ' ';
    });
}

function extractJsonStringsForTourContext(obj: any, out: string[], depth = 0): void {
  if (depth > 8 || out.length > 450 || obj == null) return;
  if (typeof obj === 'string') {
    const clean = obj.replace(/\s+/g, ' ').trim();
    if (
      clean.length >= 6 &&
      clean.length <= 1400 &&
      !/^https?:\/\/\S+\.(js|css|woff2?|svg|ico)$/i.test(clean) &&
      !/^[a-f0-9-]{24,}$/i.test(clean)
    ) {
      out.push(clean);
    }
    return;
  }
  if (Array.isArray(obj)) {
    for (const item of obj.slice(0, 60)) {
      extractJsonStringsForTourContext(item, out, depth + 1);
      if (out.length > 450) break;
    }
    return;
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (
        /^(buildId|assetPrefix|gssp|isFallback|scriptLoader|__N_SSP|nonce|csrf|token|cookie|analytics|gtm|gaId|pixel)/i.test(
          k
        )
      ) {
        continue;
      }
      if (
        (typeof v === 'number' || typeof v === 'string') &&
        /(price|amount|currency|duration|title|name|location|time|rating|discount|pax|participant)/i.test(
          k
        )
      ) {
        const valStr = String(v).trim();
        if (valStr && valStr.length <= 240) {
          out.push(`${k}: ${valStr}`);
          continue;
        }
      }
      extractJsonStringsForTourContext(v, out, depth + 1);
      if (out.length > 450) break;
    }
  }
}

function isSafePublicImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

function extractReadablePageContent(
  html: string,
  finalUrl: string
): { text: string; imageUrls: string[] } {
  const chunks: string[] = [`Source URL: ${finalUrl}`];
  const imageSet = new Set<string>();

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    chunks.push(`Page Title: ${decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim())}`);
  }

  const metaRegex = /<meta\s+[^>]*>/gi;
  const metaTags = html.match(metaRegex) || [];
  for (const tag of metaTags) {
    const nameMatch = tag.match(
      /(?:name|property)=["'](description|og:title|og:description|og:image|twitter:image|product:price:amount|product:price:currency|keywords)["']/i
    );
    const contentMatch = tag.match(/content=["']([^"']+)["']/i);
    if (nameMatch?.[1] && contentMatch?.[1]) {
      const key = nameMatch[1].toLowerCase();
      const val = decodeHtmlEntities(contentMatch[1].trim());
      if (key === 'og:image' || key === 'twitter:image') {
        try {
          const resolved = new URL(val, finalUrl).toString();
          if (isSafePublicImageUrl(resolved)) imageSet.add(resolved);
        } catch {
          // ignore invalid image url
        }
      } else {
        chunks.push(`Meta ${nameMatch[1]}: ${val}`);
      }
    }
  }

  // Extract JSON-LD structured data (often contains full Product/TouristTrip/FAQPage/Offer data)
  const ldJsonRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  const ldBlocks: string[] = [];
  while ((ldMatch = ldJsonRegex.exec(html)) !== null) {
    const raw = (ldMatch[1] || '').trim();
    if (raw && raw.length < 35_000) {
      ldBlocks.push(raw);
      try {
        const parsedLd = JSON.parse(raw);
        const candidates = Array.isArray(parsedLd) ? parsedLd : [parsedLd];
        for (const node of candidates) {
          const imgs = Array.isArray(node?.image)
            ? node.image
            : node?.image
            ? [node.image]
            : [];
          for (const img of imgs) {
            const url = typeof img === 'string' ? img : img?.url;
            if (typeof url === 'string' && isSafePublicImageUrl(url)) {
              imageSet.add(url);
            }
          }
        }
      } catch {
        // ignore invalid JSON-LD
      }
    }
    if (ldBlocks.length >= 8) break;
  }
  if (ldBlocks.length > 0) {
    chunks.push(`Structured JSON-LD Data:\n${ldBlocks.join('\n').slice(0, 18_000)}`);
  }

  // Extract Next.js / SPA hydrated JSON payloads (e.g. __NEXT_DATA__) that carry tour details
  const nextDataMatch = html.match(
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (nextDataMatch?.[1]) {
    try {
      const parsedNext = JSON.parse(nextDataMatch[1]);
      const extractedStrings: string[] = [];
      extractJsonStringsForTourContext(parsedNext?.props?.pageProps || parsedNext, extractedStrings);
      const uniqueStrings = Array.from(new Set(extractedStrings));
      if (uniqueStrings.length > 0) {
        chunks.push(`Hydrated App Data (__NEXT_DATA__):\n${uniqueStrings.join('\n').slice(0, 16_000)}`);
      }
    } catch {
      // ignore non-JSON payload
    }
  }

  const stripBlockTagLinear = (source: string, tagName: string): string => {
    const lower = source.toLowerCase();
    const openNeedle = `<${tagName}`;
    const closeNeedle = `</${tagName}`;
    let out = '';
    let cursor = 0;
    while (cursor < source.length) {
      const start = lower.indexOf(openNeedle, cursor);
      if (start === -1) {
        out += source.slice(cursor);
        break;
      }
      const nextCh = lower[start + openNeedle.length] || '';
      if (nextCh && /[a-z0-9_-]/.test(nextCh)) {
        out += source.slice(cursor, start + openNeedle.length);
        cursor = start + openNeedle.length;
        continue;
      }
      out += source.slice(cursor, start) + ' ';
      const closeStart = lower.indexOf(closeNeedle, start + openNeedle.length);
      if (closeStart === -1) break;
      const closeEnd = lower.indexOf('>', closeStart + closeNeedle.length);
      cursor = closeEnd === -1 ? source.length : closeEnd + 1;
    }
    return out;
  };

  let stripped = html.slice(0, 500_000);
  // Strip HTML comments linearly
  while (true) {
    const cStart = stripped.indexOf('<!--');
    if (cStart === -1) break;
    const cEnd = stripped.indexOf('-->', cStart + 4);
    stripped = cEnd === -1 ? stripped.slice(0, cStart) : stripped.slice(0, cStart) + ' ' + stripped.slice(cEnd + 3);
  }
  for (const tag of ['script', 'style', 'noscript', 'svg', 'iframe', 'canvas', 'template']) {
    stripped = stripBlockTagLinear(stripped, tag);
  }
  stripped = stripped
    .replace(/<\/(?:p|div|section|article|li|tr|td|th|dt|dd|h[1-6]|br)>/gi, '\n')
    .replace(/<[^>]{0,2000}>/g, ' ');

  const cleanedText = decodeHtmlEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 2)
    .join('\n');

  if (cleanedText) {
    chunks.push(`Page Content:\n${cleanedText.slice(0, 32_000)}`);
  }

  return {
    text: chunks.join('\n\n'),
    imageUrls: Array.from(imageSet).slice(0, 8),
  };
}

/**
 * Evaluates whether directly-fetched HTML contains substantial tour data
 * (not just a JS shell, navigation bar, cookie banner, and footer).
 */
function hasSubstantialTourContent(text: string): boolean {
  const clean = String(text || '').trim();
  if (clean.length < 1100) return false;

  const lower = clean.toLowerCase();
  const signalGroups: RegExp[] = [
    /\b(itinerary|schedule|pickup|pick-up|pick up|drop-off|drop off|departure|return)\b/,
    /\b(includ|exclud|what's included|not included)\b/,
    /\b(highlight|what to expect|overview|full description|about this)\b/,
    /(\$\s*\d|\busd\b|\bidr\b|\brp\.?\s*\d|per person|per adult|package|option|from\s+\$)/,
    /\b(duration|\d+\s*(?:hours?|hrs?|days?)|morning|sunrise|sunset)\b/,
    /\b(what to bring|what to wear|cancellation|not suitable|know before|faq|meeting point)\b/,
  ];

  const matchedSignals = signalGroups.filter((rx) => rx.test(lower)).length;
  return matchedSignals >= 4;
}

async function fetchPublicWebpageSafely(rawUrl: string): Promise<{
  ok: boolean;
  richContent: boolean;
  finalUrl: string;
  extractedText: string;
  imageUrls: string[];
  reason?: string;
}> {
  let currentUrl = await assertPublicHttpUrl(rawUrl);
  const maxRedirects = 4;
  const maxBytes = 2_000_000;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            ok: false,
            richContent: false,
            finalUrl: currentUrl.toString(),
            extractedText: '',
            imageUrls: [],
            reason: 'Empty redirect location',
          };
        }
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = await assertPublicHttpUrl(resolved);
        continue;
      }

      if (!response.ok) {
        return {
          ok: false,
          richContent: false,
          finalUrl: currentUrl.toString(),
          extractedText: '',
          imageUrls: [],
          reason:
            response.status === 403 || response.status === 429
              ? `${currentUrl.hostname} blocks automated page fetching (HTTP ${response.status})`
              : `Website responded with HTTP ${response.status}`,
        };
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('text/plain') &&
        !contentType.includes('application/xhtml') &&
        !contentType.includes('application/json')
      ) {
        return {
          ok: false,
          richContent: false,
          finalUrl: currentUrl.toString(),
          extractedText: '',
          imageUrls: [],
          reason: `Unsupported content type (${contentType})`,
        };
      }

      const reader = response.body?.getReader();
      let rawText = '';
      if (reader) {
        const decoder = new TextDecoder('utf-8', { fatal: false });
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            received += value.byteLength;
            rawText += decoder.decode(value, { stream: true });
            if (received >= maxBytes) {
              try {
                await reader.cancel();
              } catch {
                // ignore
              }
              break;
            }
          }
        }
        rawText += decoder.decode();
      } else {
        rawText = (await response.text()).slice(0, maxBytes);
      }

      const lowerRaw = rawText.slice(0, 6000).toLowerCase();
      const isBotChallenge =
        lowerRaw.includes('just a moment...') ||
        lowerRaw.includes('cf-browser-verification') ||
        lowerRaw.includes('attention required! | cloudflare') ||
        lowerRaw.includes('enable javascript and cookies to continue') ||
        lowerRaw.includes('captcha-delivery') ||
        lowerRaw.includes('access denied') && rawText.length < 6000;
      if (isBotChallenge) {
        return {
          ok: false,
          richContent: false,
          finalUrl: currentUrl.toString(),
          extractedText: '',
          imageUrls: [],
          reason: `${currentUrl.hostname} uses anti-bot verification that blocks direct page fetching`,
        };
      }

      const extracted = contentType.includes('application/json')
        ? {
            text: `Source URL: ${currentUrl.toString()}\n\nJSON Content:\n${rawText.slice(0, 32_000)}`,
            imageUrls: [] as string[],
          }
        : extractReadablePageContent(rawText, currentUrl.toString());

      const richContent = hasSubstantialTourContent(extracted.text);

      return {
        ok: extracted.text.length >= 250,
        richContent,
        finalUrl: currentUrl.toString(),
        extractedText: extracted.text,
        imageUrls: extracted.imageUrls,
        reason: !richContent
          ? 'Direct HTML fetch returned limited tour details (likely JS-rendered).'
          : undefined,
      };
    } catch (err: any) {
      return {
        ok: false,
        richContent: false,
        finalUrl: currentUrl.toString(),
        extractedText: '',
        imageUrls: [],
        reason: err?.message || 'Direct webpage fetch failed',
      };
    }
  }

  return {
    ok: false,
    richContent: false,
    finalUrl: currentUrl.toString(),
    extractedText: '',
    imageUrls: [],
    reason: 'Too many redirects',
  };
}

// ---------------------------------------------------------------------------
// Shared Latest-Format AI Response Schema & Factory Assembler
// ---------------------------------------------------------------------------
const LATEST_TOUR_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedOptionCards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          description: { type: Type.STRING },
          duration: { type: Type.STRING },
          startTimes: { type: Type.ARRAY, items: { type: Type.STRING } },
          perPersonPriceRaw: { type: Type.STRING },
          perPersonPriceUsd: { type: Type.NUMBER },
          includesEntryTickets: { type: Type.STRING },
          tourStyle: { type: Type.STRING },
          maxGroupSize: { type: Type.INTEGER },
        },
        required: [
          'name',
          'description',
          'duration',
          'startTimes',
          'perPersonPriceRaw',
          'perPersonPriceUsd',
          'includesEntryTickets',
          'tourStyle',
        ],
      },
    },
    title: { type: Type.STRING },
    duration: { type: Type.STRING },
    location: { type: Type.STRING },
    description: { type: Type.STRING },
    highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
    timeSlots: { type: Type.ARRAY, items: { type: Type.STRING } },
    languages: { type: Type.ARRAY, items: { type: Type.STRING } },
    whatToExpect: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ['title', 'description'],
      },
    },
    faqs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
        required: ['question', 'answer'],
      },
    },
    packages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          details: { type: Type.STRING },
          description: { type: Type.STRING },
          startingPriceUsd: { type: Type.NUMBER },
          meetingPoint: { type: Type.STRING },
          meetingPointType: { type: Type.STRING },
          tiers: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                minParticipants: { type: Type.INTEGER },
                maxParticipants: { type: Type.INTEGER },
                adultPrice: { type: Type.NUMBER },
                childPrice: { type: Type.NUMBER },
              },
              required: ['minParticipants', 'maxParticipants', 'adultPrice', 'childPrice'],
            },
          },
          itinerary: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                day: { type: Type.INTEGER },
                stepNumber: { type: Type.INTEGER },
                time: { type: Type.STRING },
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                locationNote: { type: Type.STRING },
              },
              required: ['day', 'stepNumber', 'time', 'title', 'description', 'locationNote'],
            },
          },
          inclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
          exclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
          importantInfo: { type: Type.STRING },
          importantInfoSections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                content: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['title', 'content'],
            },
          },
        },
        required: [
          'name',
          'details',
          'description',
          'startingPriceUsd',
          'meetingPoint',
          'meetingPointType',
          'tiers',
          'itinerary',
          'inclusions',
          'exclusions',
          'importantInfo',
          'importantInfoSections',
        ],
      },
    },
    customAddOns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          price: { type: Type.NUMBER },
          unit: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ['name', 'price', 'unit', 'description'],
      },
    },
  },
  required: [
    'title',
    'duration',
    'location',
    'description',
    'highlights',
    'timeSlots',
    'languages',
    'whatToExpect',
    'faqs',
    'packages',
    'customAddOns',
  ],
};

const LATEST_TOUR_SCHEMA_HINT = `{
  "detectedOptionCards": [
    {
      "name": "Small-Group Tour",
      "description": "Shared experience with a maximum of 4 people.",
      "duration": "9.5 hours",
      "startTimes": ["08:00"],
      "perPersonPriceRaw": "Rp 935,000",
      "perPersonPriceUsd": 58.44,
      "includesEntryTickets": "included",
      "tourStyle": "shared",
      "maxGroupSize": 4
    },
    {
      "name": "Private Tour without Entry Tickets",
      "description": "Private guided tour with hotel transfer; entry tickets paid separately.",
      "duration": "8 hours",
      "startTimes": ["04:00"],
      "perPersonPriceRaw": "Rp 517,500",
      "perPersonPriceUsd": 32.34,
      "includesEntryTickets": "excluded",
      "tourStyle": "private"
    }
  ],
  "title": "string (clean product title)",
  "duration": "string (e.g. '8 hours' or '2 days')",
  "location": "string (e.g. 'Mount Batur', 'Ubud, Bali')",
  "description": "string (2-3 rich paragraphs separated by \\n\\n)",
  "highlights": ["5-6 clear highlight sentences"],
  "timeSlots": ["01:30", "02:30"],
  "languages": ["English"],
  "whatToExpect": [
    { "title": "Early morning hotel pick up", "description": "string" }
  ],
  "faqs": [
    { "question": "string", "answer": "string" }
  ],
  "packages": [
    {
      "name": "Small-Group Tour (Example Option 1 — include ONE object per visible option/package card!)",
      "details": "1-sentence package summary",
      "description": "1-sentence package summary",
      "startingPriceUsd": 58,
      "meetingPoint": "Hotel pickup in Ubud, Seminyak, Canggu, Kuta, Sanur, Nusa Dua",
      "meetingPointType": "Pick up Location",
      "tiers": [
        { "minParticipants": 4, "maxParticipants": 99, "adultPrice": 58, "childPrice": 58 },
        { "minParticipants": 3, "maxParticipants": 3, "adultPrice": 58, "childPrice": 58 },
        { "minParticipants": 2, "maxParticipants": 2, "adultPrice": 58, "childPrice": 58 },
        { "minParticipants": 1, "maxParticipants": 1, "adultPrice": 58, "childPrice": 58 }
      ],
      "itinerary": [
        { "day": 1, "stepNumber": 1, "time": "08.00", "title": "Pick up from your accommodation", "description": "Air-conditioned hotel transfer", "locationNote": "" }
      ],
      "inclusions": ["Round-trip hotel transfer", "English-speaking guide", "All entrance tickets"],
      "exclusions": ["Lunch", "Personal expenses", "Tips and gratuities"],
      "importantInfo": "Multi-paragraph practical notes, restrictions, pickup zones & 24h cancellation policy separated by \\n\\n",
      "importantInfoSections": [
        { "title": "What to Wear", "content": ["Comfortable sportswear", "A light jacket"] },
        { "title": "What to Bring", "content": ["A small backpack", "Camera or smartphone"] }
      ]
    },
    {
      "name": "Private Tour without Entry Tickets (Example Option 2 — repeat for EVERY option card in the source!)",
      "details": "1-sentence summary tailored to this specific option",
      "description": "1-sentence summary tailored to this specific option",
      "startingPriceUsd": 36,
      "meetingPoint": "Hotel pickup in Ubud, Seminyak, Canggu, Kuta, Sanur, Nusa Dua",
      "meetingPointType": "Pick up Location",
      "tiers": [
        { "minParticipants": 4, "maxParticipants": 99, "adultPrice": 36, "childPrice": 36 },
        { "minParticipants": 3, "maxParticipants": 3, "adultPrice": 40, "childPrice": 40 },
        { "minParticipants": 2, "maxParticipants": 2, "adultPrice": 45, "childPrice": 45 },
        { "minParticipants": 1, "maxParticipants": 1, "adultPrice": 60, "childPrice": 60 }
      ],
      "itinerary": [
        { "day": 1, "stepNumber": 1, "time": "08.00", "title": "Pick up from your accommodation", "description": "Private air-conditioned hotel transfer", "locationNote": "" }
      ],
      "inclusions": ["Private round-trip hotel transfer", "English-speaking guide"],
      "exclusions": ["Entry tickets", "Lunch", "Personal expenses", "Tips and gratuities"],
      "importantInfo": "Multi-paragraph practical notes, restrictions, pickup zones & 24h cancellation policy separated by \\n\\n",
      "importantInfoSections": [
        { "title": "What to Wear", "content": ["Comfortable sportswear", "A light jacket"] },
        { "title": "What to Bring", "content": ["Cash for entry tickets", "Camera or smartphone"] }
      ]
    }
  ],
  "customAddOns": [
    { "name": "Natural Hot Spring", "price": 25, "unit": "per person", "description": "Optional post-hike visit to Batur Natural Hot Spring" }
  ]
}`;

function pickStringList(raw: any): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          return String(item.title || item.name || item.text || item.label || '');
        }
        return String(item ?? '');
      })
      .map((s) => s.replace(/^[*•\-–—✔✓✅❌]+\s*/, '').trim())
      .filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/\r?\n|;|•/)
      .map((s) => s.replace(/^[*•\-–—✔✓✅❌]+\s*/, '').trim())
      .filter(Boolean);
  }
  return [];
}

function parseNumericUsdPrice(raw: any): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 10_000 ? Math.round((raw / 16_000) * 100) / 100 : Math.round(raw * 100) / 100;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const str = raw.trim();
    const isIdr = /\b(idr|rp)\b/i.test(str);
    const cleaned = str.replace(/[^\d.,]/g, '');
    if (!cleaned) return 0;
    // Handle IDR thousand separators like "950.000" or "1.200.000"
    let num: number;
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      num = Number(cleaned.replace(/\./g, ''));
    } else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
      num = Number(cleaned.replace(/,/g, ''));
    } else {
      num = Number(cleaned.replace(/,/g, ''));
    }
    if (!Number.isFinite(num) || num <= 0) return 0;
    if (isIdr || num > 10_000) {
      return Math.max(1, Math.round((num / 16_000) * 100) / 100);
    }
    return Math.round(num * 100) / 100;
  }
  return 0;
}

function normalizeAiPackageSteps(
  rawSteps: any,
  fallbackSteps: TourJsonPackageItineraryStep[],
  pkgIndex: number
): TourJsonPackageItineraryStep[] {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return fallbackSteps.map((s, idx) => ({
      ...s,
      id: makeFactoryId('step', pkgIndex * 20 + idx + 1),
    }));
  }

  const normalized = rawSteps
    .map((s: any, idx: number) => {
      if (typeof s === 'string') {
        const clean = s.trim();
        if (!clean) return null;
        return {
          id: makeFactoryId('step', pkgIndex * 20 + idx + 1),
          day: idx + 1,
          time: '',
          image: '',
          title: clean,
          stepNumber: idx + 1,
          description: '',
          locationNote: '',
        };
      }
      if (!s || typeof s !== 'object') return null;
      const title = String(s.title || s.name || s.stop || s.activity || '').trim();
      const description = String(s.description || s.details || s.note || '').trim();
      if (!title && !description) return null;
      return {
        id: makeFactoryId('step', pkgIndex * 20 + idx + 1),
        day: Math.max(1, Number(s.day) || idx + 1),
        time: normalizeStepTime(s.time || s.startTime || s.timestamp || ''),
        image: '',
        title: title || description.slice(0, 80),
        stepNumber: Math.max(1, Number(s.stepNumber || s.step || s.order) || idx + 1),
        description,
        locationNote: String(s.locationNote || s.location || '').trim(),
      };
    })
    .filter((item): item is TourJsonPackageItineraryStep => Boolean(item));

  if (normalized.length > 0) return normalized;

  return fallbackSteps.map((s, idx) => ({
    ...s,
    id: makeFactoryId('step', pkgIndex * 20 + idx + 1),
  }));
}

function normalizeAiImportantInfoSections(
  rawSections: any,
  title: string,
  pkgName: string,
  fallbackSections: TourJsonImportantInfoSection[]
): TourJsonImportantInfoSection[] {
  if (Array.isArray(rawSections) && rawSections.length > 0) {
    const cleaned = rawSections
      .filter((sec: any) => sec?.title && (Array.isArray(sec?.content) || typeof sec?.content === 'string' || Array.isArray(sec?.items)))
      .map((sec: any) => ({
        title: String(sec.title).trim(),
        content: pickStringList(sec.content ?? sec.items),
      }))
      .filter((sec: TourJsonImportantInfoSection) => sec.title && sec.content.length > 0);
    if (cleaned.length > 0) return cleaned;
  }
  if (fallbackSections && fallbackSections.length > 0) {
    return fallbackSections.map((s) => ({ title: s.title, content: [...s.content] }));
  }
  return buildDefaultImportantInfoSections(title, {
    needsExtraClothes: /hot\s*spring|rafting|atv|waterfall|swim/i.test(pkgName),
  });
}

function extractTopLevelImportantInfoSections(aiData: any): TourJsonImportantInfoSection[] {
  const direct = aiData?.importantInfoSections ?? aiData?.infoSections;
  const result: TourJsonImportantInfoSection[] = [];

  if (Array.isArray(direct)) {
    for (const sec of direct) {
      if (!sec?.title) continue;
      const items = pickStringList(sec.content ?? sec.items);
      if (items.length > 0) {
        result.push({ title: String(sec.title).trim(), content: items });
      }
    }
  }

  const pushNamed = (sectionTitle: string, rawVal: any) => {
    const items = pickStringList(rawVal);
    if (
      items.length > 0 &&
      !result.some((s) => s.title.toLowerCase() === sectionTitle.toLowerCase())
    ) {
      result.push({ title: sectionTitle, content: items });
    }
  };

  pushNamed('What to Wear', aiData?.whatToWear);
  pushNamed('What to Bring', aiData?.whatToBring);
  pushNamed('Not Suitable For', aiData?.notSuitableFor);
  pushNamed('Not Allowed', aiData?.notAllowed);
  pushNamed('Know Before You Go', aiData?.knowBeforeYouGo);

  return result;
}

function extractTopLevelImportantInfoText(aiData: any): string {
  const parts: string[] = [];
  const pushText = (label: string | null, raw: any) => {
    if (!raw) return;
    if (typeof raw === 'string' && raw.trim()) {
      parts.push(label ? `${label}: ${raw.trim()}` : raw.trim());
    } else if (Array.isArray(raw)) {
      const items = pickStringList(raw);
      if (items.length > 0) {
        parts.push(label ? `${label}: ${items.join(', ')}` : items.join('\n'));
      }
    }
  };

  pushText(null, aiData?.importantInfo);
  pushText(null, aiData?.policies);
  pushText(null, aiData?.policyAndTerms);
  pushText('Not suitable for', aiData?.notSuitableFor);
  pushText('Know before you go', aiData?.knowBeforeYouGo);
  pushText('Cancellation policy', aiData?.cancellationPolicy);
  pushText(null, aiData?.additionalInfo);

  return Array.from(new Set(parts.map((p) => p.trim()).filter(Boolean))).join('\n\n');
}

function normalizeReconcileKey(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/\bsinge\b/g, 'single')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function addOnNamesMatch(a: string, b: string): boolean {
  const ka = normalizeReconcileKey(a);
  const kb = normalizeReconcileKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (ka.includes(kb) || kb.includes(ka)) {
    const shorter = Math.min(ka.length, kb.length);
    const longer = Math.max(ka.length, kb.length);
    if (shorter / longer >= 0.72) return true;
  }
  const ta = new Set(ka.split(' ').filter((w) => w.length > 1));
  const tb = new Set(kb.split(' ').filter((w) => w.length > 1));
  if (ta.size === 0 || tb.size === 0) return false;
  let overlap = 0;
  for (const w of ta) {
    if (tb.has(w)) overlap++;
  }
  const minSize = Math.min(ta.size, tb.size);
  const maxSize = Math.max(ta.size, tb.size);
  // Distinguish variants like "Single" vs "Tandem" or "Single" vs "Couple" or "Flowy Dress"
  const distinguishers = ['single', 'tandem', 'couple', 'dress', 'lunch', 'rafting', 'swing', 'atv'];
  for (const d of distinguishers) {
    if (ta.has(d) !== tb.has(d)) return false;
  }
  return overlap >= minSize && overlap / maxSize >= 0.75;
}

function tiersNeedDeterministicEnforcement(
  aiTiers: TourJsonPackageTier[],
  docMeta: ParsedDocumentExtractedMeta
): boolean {
  if (!docMeta.explicitTiers || docMeta.explicitTiers.length < 2) return false;
  if (!Array.isArray(aiTiers) || aiTiers.length < docMeta.explicitTiers.length) return true;

  // Check if any explicit tier minParticipants is missing or price drifts (e.g. ignored discount)
  for (const expected of docMeta.explicitTiers) {
    const matched = aiTiers.find(
      (t) =>
        t.minParticipants === expected.minParticipants ||
        (expected.minParticipants >= t.minParticipants && expected.minParticipants <= t.maxParticipants)
    );
    if (!matched) return true;
    if (Math.abs(matched.adultPrice - expected.adultPrice) > 0.35) {
      return true;
    }
  }
  return false;
}

function reconcileCustomAddOnsWithDocMeta(
  aiAddOns: TourJsonCustomAddOn[],
  docMeta?: ParsedDocumentExtractedMeta
): TourJsonCustomAddOn[] {
  if (!docMeta || !Array.isArray(docMeta.explicitAddOns) || docMeta.explicitAddOns.length === 0) {
    return aiAddOns;
  }

  const usedAiIndexes = new Set<number>();
  const reconciled: TourJsonCustomAddOn[] = [];

  for (const docItem of docMeta.explicitAddOns) {
    const matchIdx = aiAddOns.findIndex(
      (aiItem, idx) => !usedAiIndexes.has(idx) && addOnNamesMatch(aiItem.name, docItem.name)
    );
    if (matchIdx >= 0) {
      usedAiIndexes.add(matchIdx);
      const aiItem = aiAddOns[matchIdx];
      // Keep AI's polished description/image, but enforce exact source/discounted price & unit
      const priceMismatch =
        aiItem.price <= 0 ||
        docMeta.discountPercent > 0 ||
        Math.abs(aiItem.price - docItem.price) > 0.25;
      reconciled.push({
        ...aiItem,
        name: aiItem.name.replace(/\bsinge\b/gi, 'Single').trim() || docItem.name,
        price: priceMismatch ? docItem.price : aiItem.price,
        unit: docItem.unit || aiItem.unit,
        scope: 'tour',
      });
    } else {
      // Restore add-on dropped by AI so zero priced add-ons are ever lost
      reconciled.push({
        ...docItem,
        id: `tour_addon_${Date.now()}_${reconciled.length}_${Math.random().toString(36).slice(2, 6)}`,
        scope: 'tour',
      });
    }
  }

  // If the document only had 1-2 explicit add-ons, allow genuinely extra non-duplicate AI add-ons;
  // if the document already provided an exhaustive priced add-on menu (3+), stick strictly to the menu.
  if (docMeta.explicitAddOns.length < 3) {
    aiAddOns.forEach((aiItem, idx) => {
      if (!usedAiIndexes.has(idx)) {
        reconciled.push(aiItem);
      }
    });
  }

  return reconciled;
}

function mergeSectionChecklist(
  sections: TourJsonImportantInfoSection[],
  title: string,
  titlePattern: RegExp,
  requiredItems: string[]
): TourJsonImportantInfoSection[] {
  if (!requiredItems || requiredItems.length === 0) return sections;
  const next = sections.map((s) => ({ ...s, content: [...s.content] }));
  const existingIdx = next.findIndex((s) => titlePattern.test(s.title));
  if (existingIdx >= 0) {
    const existingKeys = new Set(next[existingIdx].content.map((c) => normalizeReconcileKey(c)));
    for (const item of requiredItems) {
      const k = normalizeReconcileKey(item);
      if (k && !Array.from(existingKeys).some((ek) => ek.includes(k) || k.includes(ek))) {
        next[existingIdx].content.push(item);
        existingKeys.add(k);
      }
    }
    return next;
  }
  return [...next, { title, content: [...requiredItems] }];
}

function reconcileImportantInfoWithDocMeta(
  aiImportantInfo: string,
  docMeta?: ParsedDocumentExtractedMeta
): string {
  if (!docMeta) return aiImportantInfo;
  let result = String(aiImportantInfo || '').trim();
  const normalizedResult = normalizeReconcileKey(result);

  const missingKnowBefore: string[] = [];
  for (const line of docMeta.knowBeforeYouGo || []) {
    const cleanLine = line.trim();
    if (!cleanLine || cleanLine.length < 8) continue;
    const normLine = normalizeReconcileKey(cleanLine);

    // Check high-value concrete tokens (numbers/surcharges, excluded areas, equipment rules)
    const numericTokens = cleanLine.match(/\b\d[\d.,]*\b/g) || [];
    const hasMissingNumber = numericTokens.some(
      (num) => num.length >= 3 && !result.includes(num) && !result.includes(num.replace(/,/g, ''))
    );

    const keyPhrases = [
      'karangasem',
      'singaraja',
      'negara',
      'tabanan',
      '150,000',
      '150.000',
      'atv single',
      'atv tandem',
      'swing single',
      'swing couple',
      'do not provide pickup',
    ];
    const matchedCriticalPhrase = keyPhrases.find(
      (phrase) => normLine.includes(normalizeReconcileKey(phrase)) && !normalizedResult.includes(normalizeReconcileKey(phrase))
    );

    if (hasMissingNumber || matchedCriticalPhrase) {
      missingKnowBefore.push(cleanLine);
    }
  }

  const missingPolicies: string[] = [];
  for (const para of docMeta.policyParagraphs || []) {
    const cleanPara = para.trim();
    if (!cleanPara || cleanPara.length < 10) continue;
    const normPara = normalizeReconcileKey(cleanPara);

    const hasEmail = cleanPara.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
    const hasPhone = cleanPara.match(/\+?\d[\d\s-]{8,}/);
    const isConfirmation = /^confirmation\b/i.test(cleanPara);
    const isBookingChanges = /^booking changes/i.test(cleanPara);

    const missingEmail = Boolean(hasEmail && !result.toLowerCase().includes(hasEmail[0].toLowerCase()));
    const missingPhone = Boolean(
      hasPhone && !result.replace(/[\s-]/g, '').includes(hasPhone[0].replace(/[\s-]/g, ''))
    );
    const missingConfirmation = isConfirmation && !normalizedResult.includes('confirmation');
    const missingBookingChanges =
      isBookingChanges && !normalizedResult.includes('booking change') && !normalizedResult.includes('change your booking');

    // Also keep any short unique policy paragraph whose first 5 words aren't present
    const firstFiveWords = normPara.split(' ').slice(0, 6).join(' ');
    const totallyAbsent = firstFiveWords.length > 15 && !normalizedResult.includes(firstFiveWords);

    if (missingEmail || missingPhone || missingConfirmation || missingBookingChanges || (totallyAbsent && (isConfirmation || isBookingChanges))) {
      missingPolicies.push(cleanPara);
    }
  }

  const additions: string[] = [];
  if (missingKnowBefore.length > 0) {
    additions.push(`Additional Important Notes:\n${missingKnowBefore.map((l) => `• ${l}`).join('\n')}`);
  }
  if (missingPolicies.length > 0) {
    additions.push(missingPolicies.join('\n\n'));
  }

  if (additions.length === 0) return result;
  return result ? `${result}\n\n${additions.join('\n\n')}` : additions.join('\n\n');
}

function buildDocMetaPromptHint(docMeta?: ParsedDocumentExtractedMeta): string {
  if (!docMeta) return '';
  const hints: string[] = [];

  if (docMeta.discountPercent > 0) {
    hints.push(
      `MANDATORY DISCOUNT INSTRUCTION DETECTED: Apply an EXACT ${docMeta.discountPercent}% discount (multiply every listed price by ${(1 - docMeta.discountPercent / 100).toFixed(2)}, rounded to 2 decimal places) to ALL package tier prices AND ALL optional add-on prices.`
    );
  }

  if (docMeta.explicitTiers.length >= 2) {
    const tierSummary = docMeta.explicitTiers
      .map(
        (t) =>
          `${t.minParticipants === t.maxParticipants ? `${t.minParticipants} pax` : `${t.minParticipants}-${t.maxParticipants} pax`}: $${t.adultPrice.toFixed(2)} USD/person`
      )
      .join(' | ');
    hints.push(
      `MANDATORY GROUP PRICING TIERS (${docMeta.explicitTiers.length} tiers — DO NOT DROP ANY TIER): ${tierSummary}`
    );
  }

  if (docMeta.explicitAddOns.length > 0) {
    const addOnSummary = docMeta.explicitAddOns
      .map((a) => `${a.name}: $${a.price.toFixed(2)} (${a.unit})`)
      .join('; ');
    hints.push(
      `MANDATORY STANDALONE ADD-ONS (${docMeta.explicitAddOns.length} items — INCLUDE EVERY SINGLE ONE in "customAddOns[]" with these exact prices; do NOT drop any item and do NOT replace them with unrequested combo packages): ${addOnSummary}`
    );
  }

  if (docMeta.notAllowed.length > 0) {
    hints.push(
      `MANDATORY "Not Allowed" SECTION: Include { "title": "Not Allowed", "content": ${JSON.stringify(docMeta.notAllowed)} } inside packages[].importantInfoSections.`
    );
  }

  if (hints.length === 0) return '';
  return `\nVERIFIED EXTRACTED DATA CHECKLIST (MUST BE FOLLOWED EXACTLY):\n- ${hints.join('\n- ')}\n`;
}

export interface ExtractedScreenshotOption {
  name: string;
  description: string;
  duration: string;
  startTimes: string[];
  perPersonPriceRaw: string;
  perPersonPriceUsd: number;
  includesEntryTickets: 'included' | 'excluded' | 'unspecified';
  tourStyle: 'shared' | 'private' | 'unspecified';
  maxGroupSize?: number;
}

function normalizeExtractedScreenshotOptions(rawList: unknown): ExtractedScreenshotOption[] {
  const list: any[] = Array.isArray(rawList) ? rawList : [];
  if (list.length === 0) return [];

  const seen = new Set<string>();
  const results: ExtractedScreenshotOption[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || item.title || '').trim();
    if (!name) continue;
    const key = normalizeReconcileKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const rawPrice = String(item.perPersonPriceRaw || '').trim();
    const parsedUsdFromRaw = rawPrice ? parseNumericUsdPrice(rawPrice) : 0;
    const parsedUsdDirect = parseNumericUsdPrice(item.perPersonPriceUsd);
    const perPersonPriceUsd =
      parsedUsdDirect > 0 && parsedUsdDirect < 5000
        ? parsedUsdDirect
        : parsedUsdFromRaw > 0
        ? parsedUsdFromRaw
        : 0;

    const rawTicket = String(item.includesEntryTickets || '').toLowerCase();
    const nameLower = name.toLowerCase();
    const includesEntryTickets: 'included' | 'excluded' | 'unspecified' =
      rawTicket === 'excluded' || /\bwithout\s+(?:entry|entrance)\s*ticket/i.test(nameLower)
        ? 'excluded'
        : rawTicket === 'included' || /\bwith\s+(?:entry|entrance)\s*ticket/i.test(nameLower)
        ? 'included'
        : 'unspecified';

    const rawStyle = String(item.tourStyle || '').toLowerCase();
    const tourStyle: 'shared' | 'private' | 'unspecified' =
      rawStyle === 'shared' || /\b(small[- ]group|shared|group tour)\b/i.test(nameLower)
        ? 'shared'
        : rawStyle === 'private' || /\bprivate\b/i.test(nameLower)
        ? 'private'
        : 'unspecified';

    const startTimes = Array.isArray(item.startTimes)
      ? item.startTimes.map((t: any) => String(t || '').trim()).filter(Boolean)
      : [];

    const maxGroupSize =
      Number.isFinite(Number(item.maxGroupSize)) && Number(item.maxGroupSize) > 0
        ? Math.round(Number(item.maxGroupSize))
        : undefined;

    results.push({
      name,
      description: String(item.description || '').trim(),
      duration: String(item.duration || '').trim(),
      startTimes,
      perPersonPriceRaw: rawPrice,
      perPersonPriceUsd,
      includesEntryTickets,
      tourStyle,
      maxGroupSize,
    });
  }

  return results;
}

function buildSinglePassScreenshotOptionInstructions(screenshotCount: number): string {
  if (screenshotCount <= 0) return '';
  return `
CRITICAL SCREENSHOT MULTI-OPTION EXTRACTION (DO THIS FIRST IN "detectedOptionCards[]" AND THEN MATCH EVERY CARD IN "packages[]"):
- Scan ALL ${screenshotCount} attached screenshot panel(s) from LEFT to RIGHT and TOP to BOTTOM.
- Identify EVERY SINGLE distinct booking option / package card visible (for example, side-by-side cards on GetYourGuide, Viator, Klook, TripAdvisor, or supplier sheets — including UNSELECTED cards, cards with empty radio buttons, "Select" buttons, or "Most booked" badges!).
- NEVER stop at only the highlighted/selected card! If 3 cards sit side-by-side (e.g., "Small-Group Tour", "Private Tour without Entry Tickets", "Private Tour with Entry Tickets"), you MUST output ALL 3 objects in "detectedOptionCards[]" AND create ALL 3 corresponding complete package objects in "packages[]"!
- Per-Person Price vs Multi-Participant Total:
  * Look closely at lines like "Participants × 2  Rp 935,000" under a bold total "Rp 1,870,000": the PER-PERSON price is Rp 935,000 (~$58.44 USD), NOT Rp 1,870,000!
  * If a card shows a crossed-out price and a discounted active per-person price (e.g. Rp 575,000 -> Rp 517,500 per person), prefer the active selling per-person price.
  * Convert currencies to USD using 16,000 IDR = 1 USD, 1 EUR = 1.08 USD, 1 AUD = 0.66 USD, 1 GBP = 1.27 USD.
- Tailor each package's inclusions[] and exclusions[] to its option card:
  * For "without Entry Tickets", REMOVE entrance tickets from inclusions[] and ADD "Entrance tickets" to exclusions[].
  * For "with Entry Tickets", INCLUDE "All entrance tickets" in inclusions[] and omit entrance tickets from exclusions[].
`;
}

async function fetchGeminiUrlContextBounded(
  url: string,
  timeoutMs = 20_000,
  env?: Record<string, any>
): Promise<string> {
  const geminiClient = getGeminiServerClient(env);
  if (!geminiClient) return '';

  const promptText = `Read this tour webpage and concisely list all factual tour details found on the page: ${url}

Include: tour title, location, pickup zones/meeting point, duration, overview description, highlights, step-by-step itinerary with times, all package options & prices (with currency), inclusions, exclusions, start times, languages, what to wear/bring, not suitable for, cancellation policy, and FAQs.`;

  const runWithTimeout = async <T>(p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        p,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('URL context timed out')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const urlModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  for (const model of urlModels) {
    // 1. Try modern Interactions API url_context tool
    try {
      if (typeof (geminiClient as any).interactions?.create === 'function') {
        const interaction: any = await runWithTimeout(
          (geminiClient as any).interactions.create({
            model,
            input: promptText,
            tools: [{ type: 'url_context' }],
            store: false,
          })
        );
        const text = String(interaction?.output_text || '').trim();
        if (text.length >= 80) return text;
      }
    } catch (err: any) {
      console.warn(
        `[TourFromUrl] Interactions url_context (${model}) skipped:`,
        err?.message || err
      );
    }

    // 2. Fallback to models.generateContent urlContext tool
    try {
      const res = await runWithTimeout(
        geminiClient.models.generateContent({
          model,
          contents: promptText,
          config: {
            tools: [{ urlContext: {} }],
          },
        })
      );
      const text = String(res.text || '').trim();
      if (text.length >= 80) return text;
    } catch (err: any) {
      console.warn(
        `[TourFromUrl] generateContent urlContext (${model}) skipped:`,
        err?.message || err
      );
    }
  }
  return '';
}

async function fetchGeminiSearchFallbackForUrl(
  url: string,
  timeoutMs = 18_000,
  env?: Record<string, any>
): Promise<string> {
  const geminiClient = getGeminiServerClient(env);
  if (!geminiClient) return '';

  let slugHint = '';
  try {
    const parsed = new URL(url);
    slugHint = decodeURIComponent(parsed.pathname)
      .replace(/[-_/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    // ignore
  }

  const promptText = `Find the public travel tour listing for this exact URL: ${url}${
    slugHint ? ` (URL topic hint: "${slugHint}")` : ''
  }.

Summarize every verifiable tour detail available from search results for this listing: tour title, destination/location, duration, pickup/meeting point, overview, highlights, itinerary stops & timing, package options & approximate prices, inclusions, exclusions, what to bring, cancellation policy, and common FAQs.`;

  const runWithTimeout = async <T>(p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        p,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Search fallback timed out')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  for (const model of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
    try {
      if (typeof (geminiClient as any).interactions?.create === 'function') {
        const interaction: any = await runWithTimeout(
          (geminiClient as any).interactions.create({
            model,
            input: promptText,
            tools: [{ type: 'google_search' }],
            store: false,
          })
        );
        const text = String(interaction?.output_text || '').trim();
        if (text.length >= 100) return text;
      }
    } catch (err: any) {
      console.warn(
        `[TourFromUrl] Interactions google_search (${model}) skipped:`,
        err?.message || err
      );
    }

    try {
      const res = await runWithTimeout(
        geminiClient.models.generateContent({
          model,
          contents: promptText,
          config: {
            tools: [{ googleSearch: {} }],
          },
        })
      );
      const text = String(res.text || '').trim();
      if (text.length >= 100) return text;
    } catch (err: any) {
      console.warn(
        `[TourFromUrl] generateContent googleSearch (${model}) skipped:`,
        err?.message || err
      );
    }
  }
  return '';
}

function packageNamesMatchForOption(pkgName: string, optName: string): boolean {
  const kp = normalizeReconcileKey(pkgName);
  const ko = normalizeReconcileKey(optName);
  if (!kp || !ko) return false;
  if (kp === ko) return true;

  // Never let "with entry tickets" match "without entry tickets" or "private" match "small group"
  const pWithout = /\bwithout\b/.test(kp);
  const oWithout = /\bwithout\b/.test(ko);
  if (pWithout !== oWithout) return false;

  const pShared = /\b(small group|shared)\b/.test(kp);
  const oShared = /\b(small group|shared)\b/.test(ko);
  if (pShared !== oShared) return false;

  const pPrivate = /\bprivate\b/.test(kp);
  const oPrivate = /\bprivate\b/.test(ko);
  if (pPrivate !== oPrivate) return false;

  if (kp.includes(ko) || ko.includes(kp)) return true;

  const tp = new Set(kp.split(' ').filter((w) => w.length > 1));
  const to = new Set(ko.split(' ').filter((w) => w.length > 1));
  let overlap = 0;
  for (const w of to) {
    if (tp.has(w)) overlap++;
  }
  return to.size > 0 && overlap / to.size >= 0.75;
}

function applyOptionTicketAndStyleRules(
  pkg: TourJsonPackage,
  opt: ExtractedScreenshotOption
): TourJsonPackage {
  let inclusions = [...(pkg.inclusions || [])];
  let exclusions = [...(pkg.exclusions || [])];

  if (opt.includesEntryTickets === 'excluded') {
    inclusions = inclusions.filter(
      (item) => !/\b(entry|entrance|admission)\s*tickets?\b/i.test(item)
    );
    if (!exclusions.some((item) => /\b(entry|entrance|admission)\s*tickets?\b/i.test(item))) {
      exclusions = ['Entry tickets', ...exclusions];
    }
  } else if (opt.includesEntryTickets === 'included') {
    exclusions = exclusions.filter(
      (item) => !/\b(entry|entrance|admission)\s*tickets?\b/i.test(item)
    );
    inclusions = inclusions.map((item) =>
      /\(if selected\)/i.test(item) ? item.replace(/\s*\(if selected\)/i, '').trim() : item
    );
    if (!inclusions.some((item) => /\b(entry|entrance|admission)\s*tickets?\b/i.test(item))) {
      inclusions.push('All entrance tickets');
    }
  }

  if (opt.tourStyle === 'shared') {
    inclusions = inclusions.map((item) =>
      item.replace(/\bprivate\s+air-conditioned\b/i, 'Shared air-conditioned')
    );
    if (
      opt.maxGroupSize &&
      !inclusions.some((item) => /small[- ]group|shared/i.test(item))
    ) {
      inclusions.unshift(`Shared small-group tour (maximum ${opt.maxGroupSize} guests)`);
    }
  }

  return {
    ...pkg,
    inclusions,
    exclusions,
  };
}

function reconcilePackagesWithScreenshotOptions(params: {
  finalPackages: TourJsonPackage[];
  screenshotOptions?: ExtractedScreenshotOption[];
  autoGroupTiers: boolean;
  fallbackPriceNum: number;
  preserveBaselineTiers?: boolean;
}): TourJsonPackage[] {
  const { finalPackages, screenshotOptions, autoGroupTiers, fallbackPriceNum, preserveBaselineTiers } =
    params;
  if (!screenshotOptions || screenshotOptions.length === 0) {
    return finalPackages;
  }

  const templatePkg = finalPackages[0];
  if (!templatePkg) return finalPackages;

  const usedPkgIndexes = new Set<number>();
  const reconciled: TourJsonPackage[] = [];

  for (let i = 0; i < screenshotOptions.length; i++) {
    const opt = screenshotOptions[i];
    const matchIdx = finalPackages.findIndex(
      (pkg, idx) => !usedPkgIndexes.has(idx) && packageNamesMatchForOption(pkg.name, opt.name)
    );

    const buildTiersForOption = (): TourJsonPackageTier[] => {
      if (opt.perPersonPriceUsd <= 0) {
        return templatePkg.tiers.map((t) => ({ ...t }));
      }
      const roundedUsd = Math.round(opt.perPersonPriceUsd);
      if (opt.tourStyle === 'shared') {
        // Shared small-group tours usually have flat per-person pricing
        const maxPax = opt.maxGroupSize && opt.maxGroupSize > 1 ? opt.maxGroupSize : 10;
        return [
          {
            minParticipants: 1,
            maxParticipants: maxPax,
            adultPrice: roundedUsd,
            childPrice: roundedUsd,
          },
        ];
      }
      return parsePackagePriceTiers(String(roundedUsd), autoGroupTiers);
    };

    if (matchIdx >= 0) {
      usedPkgIndexes.add(matchIdx);
      let matched = { ...finalPackages[matchIdx] };

      // If AI fell back to default fallbackPrice while screenshot has a real per-person price, fix tiers
      if (!preserveBaselineTiers && opt.perPersonPriceUsd > 0) {
        const currentLowest = Math.min(...matched.tiers.map((t) => t.adultPrice));
        const looksLikeFallback =
          fallbackPriceNum > 0 &&
          Math.abs(currentLowest - fallbackPriceNum) < 0.01 &&
          Math.abs(opt.perPersonPriceUsd - fallbackPriceNum) > 4;
        if (looksLikeFallback || currentLowest <= 0) {
          matched.tiers = buildTiersForOption();
        }
      }

      matched = applyOptionTicketAndStyleRules(matched, opt);
      reconciled.push(matched);
    } else {
      // Reconstruct the option card dropped by the LLM from the best template package
      const baseSummary =
        opt.description ||
        (opt.tourStyle === 'shared'
          ? `Shared small-group tour${
              opt.maxGroupSize ? ` (maximum ${opt.maxGroupSize} people)` : ''
            }${opt.duration ? ` · Duration: ${opt.duration}` : ''}.`
          : `Private guided tour${
              opt.includesEntryTickets === 'excluded'
                ? ' without entry tickets'
                : opt.includesEntryTickets === 'included'
                ? ' with all entry tickets included'
                : ''
            }${opt.duration ? ` · Duration: ${opt.duration}` : ''}.`);

      const clonedSteps = (templatePkg.itinerary || []).map((step, sIdx) => ({
        ...step,
        id: makeFactoryId('step', (i + 1) * 20 + sIdx + 1),
      }));

      let created: TourJsonPackage = {
        ...templatePkg,
        id: makeFactoryId('pkg', i + 1),
        name: opt.name,
        details: baseSummary,
        description: baseSummary,
        tiers: buildTiersForOption(),
        itinerary: clonedSteps,
        inclusions: [...(templatePkg.inclusions || [])],
        exclusions: [...(templatePkg.exclusions || [])],
        importantInfoSections: (templatePkg.importantInfoSections || []).map((s) => ({
          title: s.title,
          content: [...s.content],
        })),
      };

      created = applyOptionTicketAndStyleRules(created, opt);
      reconciled.push(created);
    }
  }

  // Keep any additional distinct AI packages that didn't duplicate a screenshot option
  finalPackages.forEach((pkg, idx) => {
    if (!usedPkgIndexes.has(idx)) {
      reconciled.push(pkg);
    }
  });

  return reconciled.map((pkg, idx) => ({
    ...pkg,
    id: makeFactoryId('pkg', idx + 1),
  }));
}

function assembleLatestTourJsonFromAi(params: {
  aiData: any;
  baseline: TourJsonOutput;
  docMeta?: ParsedDocumentExtractedMeta;
  screenshotOptions?: ExtractedScreenshotOption[];
  fallbackPrice?: string;
  autoGroupTiers?: boolean;
  preserveBaselineTiers?: boolean;
  supplierName?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'published' | 'draft';
  discoveredImages?: string[];
}): {
  tour: TourJsonOutput;
  formSync: {
    title: string;
    itineraryText: string;
    packages: TourJsonPackageInput[];
  };
} {
  const { aiData, baseline, docMeta, screenshotOptions } = params;
  const autoGroupTiers = params.autoGroupTiers !== false;
  const cleanTitle =
    String(aiData?.title || aiData?.tourTitle || aiData?.name || baseline.title).trim() ||
    baseline.title;
  const cleanLocation =
    String(aiData?.location || aiData?.destination || '').trim() ||
    baseline.location ||
    inferLocation(cleanTitle, '');
  const cleanDuration =
    String(aiData?.duration || aiData?.tourDuration || '').trim() || baseline.duration || '8 hours';

  // Extract top-level fallback pools so NOTHING valid returned by any AI provider is ever dropped
  const topInclusions = pickStringList(
    aiData?.inclusions ?? aiData?.included ?? aiData?.whatsIncluded ?? aiData?.priceIncludes
  );
  const topExclusions = pickStringList(
    aiData?.exclusions ?? aiData?.notIncluded ?? aiData?.whatsNotIncluded ?? aiData?.priceExcludes
  );
  const topItineraryRaw = aiData?.itinerary ?? aiData?.schedule ?? aiData?.steps ?? aiData?.timeline;
  const topImportantInfo = extractTopLevelImportantInfoText(aiData);
  const topImportantInfoSections = extractTopLevelImportantInfoSections(aiData);
  const topMeetingPoint = String(
    aiData?.meetingPoint || aiData?.pickupLocation || aiData?.pickupDetails || ''
  ).trim();
  const topPriceUsd = parseNumericUsdPrice(
    aiData?.startingPriceUsd ?? aiData?.regularPrice ?? aiData?.price ?? aiData?.priceUsd
  );

  const baselinePkg = baseline.packages[0];
  const rawAiPkgs: any[] = Array.isArray(aiData?.packages) && aiData.packages.length > 0
    ? aiData.packages
    : Array.isArray(aiData?.options) && aiData.options.length > 0
    ? aiData.options
    : [];

  const formPackages: TourJsonPackageInput[] = [];
  const finalPackages: TourJsonPackage[] = [];

  if (rawAiPkgs.length > 0) {
    rawAiPkgs.forEach((rawPkg, idx) => {
      const refBaselinePkg = baseline.packages[idx] || baselinePkg;
      const firstFinalPkg = finalPackages[0];
      const pkgName = String(rawPkg?.name || rawPkg?.title || refBaselinePkg?.name || cleanTitle).trim();
      const summary =
        String(rawPkg?.details || rawPkg?.description || rawPkg?.summary || refBaselinePkg?.details || '').trim() ||
        `Experience ${pkgName} with private round-trip hotel transfers and an experienced local guide.`;

      // Resolve tiers from tiers[], explicit price aliases, top-level price, or fallback
      let tiers =
        refBaselinePkg?.tiers || parsePackagePriceTiers(params.fallbackPrice || '65', autoGroupTiers);
      if (!params.preserveBaselineTiers) {
        const aiTiers = Array.isArray(rawPkg?.tiers)
          ? rawPkg.tiers
              .map((t: any) => {
                const adult = parseNumericUsdPrice(t?.adultPrice ?? t?.price ?? t?.rate);
                const childRaw = parseNumericUsdPrice(t?.childPrice);
                const min = Math.max(1, Math.round(Number(t?.minParticipants ?? t?.minPax ?? 1)));
                const max = Math.max(min, Math.round(Number(t?.maxParticipants ?? t?.maxPax ?? min)));
                if (adult <= 0) return null;
                return {
                  adultPrice: adult,
                  childPrice: childRaw > 0 ? childRaw : adult,
                  maxParticipants: max,
                  minParticipants: min,
                };
              })
              .filter((t: any): t is NonNullable<typeof t> => Boolean(t))
              .sort((a: any, b: any) => b.minParticipants - a.minParticipants)
          : [];

        const pkgStartingPrice = parseNumericUsdPrice(
          rawPkg?.startingPriceUsd ??
            rawPkg?.price ??
            rawPkg?.priceUsd ??
            rawPkg?.adultPrice ??
            rawPkg?.regularPrice ??
            rawPkg?.cost ??
            rawPkg?.rate
        );

        if (aiTiers.length >= 2) {
          tiers = aiTiers;
        } else if (pkgStartingPrice > 0) {
          tiers = parsePackagePriceTiers(String(pkgStartingPrice), autoGroupTiers);
        } else if (aiTiers.length === 1) {
          tiers = parsePackagePriceTiers(String(aiTiers[0].adultPrice), autoGroupTiers);
        } else if (topPriceUsd > 0) {
          tiers = parsePackagePriceTiers(String(topPriceUsd), autoGroupTiers);
        } else if (params.fallbackPrice?.trim()) {
          tiers = parsePackagePriceTiers(params.fallbackPrice, autoGroupTiers);
        }

        // Deterministic pricing & discount guardrail: if pasted doc had explicit group tiers
        // (and/or a discount rule like "discount 15%"), ensure the base package never drops tiers
        // or outputs undiscounted prices.
        if (
          docMeta &&
          docMeta.explicitTiers.length >= 2 &&
          (idx === 0 || rawAiPkgs.length === 1) &&
          tiersNeedDeterministicEnforcement(tiers, docMeta)
        ) {
          tiers = docMeta.explicitTiers.map((t) => ({ ...t }));
        }
      }

      const rawPkgSteps = rawPkg?.itinerary ?? rawPkg?.schedule ?? rawPkg?.steps;
      const fallbackSteps =
        (Array.isArray(topItineraryRaw) && topItineraryRaw.length > 0
          ? normalizeAiPackageSteps(topItineraryRaw, [], idx)
          : null) ||
        (firstFinalPkg?.itinerary?.length ? firstFinalPkg.itinerary : null) ||
        refBaselinePkg?.itinerary ||
        [];

      const steps = normalizeAiPackageSteps(rawPkgSteps, fallbackSteps, idx);

      const rawPkgInclusions = pickStringList(
        rawPkg?.inclusions ?? rawPkg?.included ?? rawPkg?.whatsIncluded
      );
      const inclusions =
        rawPkgInclusions.length > 0
          ? rawPkgInclusions
          : topInclusions.length > 0
          ? [...topInclusions]
          : firstFinalPkg?.inclusions?.length
          ? [...firstFinalPkg.inclusions]
          : [...(refBaselinePkg?.inclusions || [])];

      const rawPkgExclusions = pickStringList(
        rawPkg?.exclusions ?? rawPkg?.notIncluded ?? rawPkg?.whatsNotIncluded
      );
      const exclusions =
        rawPkgExclusions.length > 0
          ? rawPkgExclusions
          : topExclusions.length > 0
          ? [...topExclusions]
          : firstFinalPkg?.exclusions?.length
          ? [...firstFinalPkg.exclusions]
          : [...(refBaselinePkg?.exclusions || ['Other personal expenses', 'Tip and gratuities'])];

      const pkgImportantInfo = String(
        rawPkg?.importantInfo || rawPkg?.policies || rawPkg?.cancellationPolicy || ''
      ).trim();
      const baseImportantInfo =
        pkgImportantInfo ||
        topImportantInfo ||
        firstFinalPkg?.importantInfo ||
        refBaselinePkg?.importantInfo ||
        buildDefaultImportantInfo(cleanTitle, params.supplierName, params.contactEmail, params.contactPhone);
      const importantInfo = reconcileImportantInfoWithDocMeta(baseImportantInfo, docMeta);

      const fallbackInfoSections =
        topImportantInfoSections.length > 0
          ? topImportantInfoSections
          : firstFinalPkg?.importantInfoSections?.length
          ? firstFinalPkg.importantInfoSections
          : refBaselinePkg?.importantInfoSections || [];

      let importantInfoSections = normalizeAiImportantInfoSections(
        rawPkg?.importantInfoSections ?? rawPkg?.infoSections,
        cleanTitle,
        pkgName,
        fallbackInfoSections
      );
      if (docMeta) {
        importantInfoSections = mergeSectionChecklist(
          importantInfoSections,
          'What to Wear',
          /what\s*to\s*wear/i,
          docMeta.whatToWear
        );
        importantInfoSections = mergeSectionChecklist(
          importantInfoSections,
          'What to Bring',
          /what\s*to\s*bring/i,
          docMeta.whatToBring
        );
        importantInfoSections = mergeSectionChecklist(
          importantInfoSections,
          'Not Suitable For',
          /not\s*suitable/i,
          docMeta.notSuitableFor
        );
        importantInfoSections = mergeSectionChecklist(
          importantInfoSections,
          'Not Allowed',
          /not\s*allowed|prohibited/i,
          docMeta.notAllowed
        );
      }

      const rawMeetingPoint = String(
        rawPkg?.meetingPoint ||
          rawPkg?.pickupLocation ||
          topMeetingPoint ||
          docMeta?.meetingPoint ||
          refBaselinePkg?.meetingPoint ||
          ''
      ).trim();

      const meetingPointType: 'Pick up Location' | 'Meeting Point' =
        String(rawPkg?.meetingPointType || '').toLowerCase().includes('meeting')
          ? 'Meeting Point'
          : 'Pick up Location';

      const pkgNameLower = pkgName.toLowerCase();
      const transferMode: 'meet_on_location' | 'shared_transfer' | 'private_transfer' =
        rawPkg?.transferMode === 'meet_on_location' ||
        rawPkg?.transferMode === 'shared_transfer' ||
        rawPkg?.transferMode === 'private_transfer'
          ? rawPkg.transferMode
          : refBaselinePkg?.transferMode
          ? refBaselinePkg.transferMode
          : meetingPointType === 'Meeting Point'
          ? /shared|group|shuttle/i.test(pkgNameLower)
            ? 'shared_transfer'
            : 'meet_on_location'
          : /meet on|own transport|self arrival|without transfer|no transfer/i.test(pkgNameLower)
          ? 'meet_on_location'
          : /shared|group tour|shuttle/i.test(pkgNameLower)
          ? 'shared_transfer'
          : 'private_transfer';

      const ticketsIncluded: boolean | undefined =
        typeof rawPkg?.ticketsIncluded === 'boolean'
          ? rawPkg.ticketsIncluded
          : typeof refBaselinePkg?.ticketsIncluded === 'boolean'
          ? refBaselinePkg.ticketsIncluded
          : /without ticket|no ticket|exclude.*ticket/i.test(pkgNameLower)
          ? false
          : /with ticket|all[- ]inclusive|entrance ticket/i.test(pkgNameLower)
          ? true
          : undefined;

      finalPackages.push({
        id: refBaselinePkg?.id || makeFactoryId('pkg', idx + 1),
        name: pkgName,
        tiers,
        details: summary,
        itinerary: steps,
        exclusions,
        inclusions,
        description: String(rawPkg?.description || summary).trim(),
        bookingModel: refBaselinePkg?.bookingModel || 'tiered',
        meetingPoint: rawMeetingPoint,
        importantInfo,
        meetingPointType:
          refBaselinePkg?.meetingPointType ||
          (transferMode === 'private_transfer' ? 'Pick up Location' : 'Meeting Point'),
        transferMode,
        ...(typeof ticketsIncluded === 'boolean' ? { ticketsIncluded } : {}),
        ...(rawPkg?.meetingPointMapUrl || refBaselinePkg?.meetingPointMapUrl
          ? { meetingPointMapUrl: String(rawPkg?.meetingPointMapUrl || refBaselinePkg?.meetingPointMapUrl) }
          : {}),
        ...(rawPkg?.pickupCoverage || refBaselinePkg?.pickupCoverage
          ? { pickupCoverage: String(rawPkg?.pickupCoverage || refBaselinePkg?.pickupCoverage) }
          : {}),
        ...(rawPkg?.baseVehicleLabel || refBaselinePkg?.baseVehicleLabel
          ? { baseVehicleLabel: String(rawPkg?.baseVehicleLabel || refBaselinePkg?.baseVehicleLabel) }
          : {}),
        allowTransportUpgrade:
          typeof refBaselinePkg?.allowTransportUpgrade === 'boolean'
            ? refBaselinePkg.allowTransportUpgrade
            : transferMode !== 'meet_on_location',
        allowExtendedItinerary:
          typeof refBaselinePkg?.allowExtendedItinerary === 'boolean'
            ? refBaselinePkg.allowExtendedItinerary
            : true,
        allowAddOns:
          typeof refBaselinePkg?.allowAddOns === 'boolean'
            ? refBaselinePkg.allowAddOns
            : true,
        importantInfoSections,
      });

      const priceStr =
        tiers.length >= 2
          ? tiers
              .map((t) => {
                const range =
                  t.minParticipants === t.maxParticipants
                    ? `${t.minParticipants}`
                    : `${t.minParticipants}-${t.maxParticipants}`;
                return `${range}: ${t.adultPrice}`;
              })
              .join(', ')
          : String(tiers[0]?.adultPrice ?? 65);

      formPackages.push({
        id: `ai-pkg-${idx + 1}`,
        name: pkgName,
        price: priceStr,
        details: summary,
      });
    });
  } else {
    // Even if AI omitted packages[], still apply any top-level extracted itinerary/inclusions/exclusions/policies!
    baseline.packages.forEach((pkg, idx) => {
      const steps =
        Array.isArray(topItineraryRaw) && topItineraryRaw.length > 0
          ? normalizeAiPackageSteps(topItineraryRaw, pkg.itinerary, idx)
          : pkg.itinerary;
      let tiers =
        !params.preserveBaselineTiers && topPriceUsd > 0
          ? parsePackagePriceTiers(String(topPriceUsd), autoGroupTiers)
          : pkg.tiers;
      if (
        !params.preserveBaselineTiers &&
        docMeta &&
        docMeta.explicitTiers.length >= 2 &&
        idx === 0 &&
        tiersNeedDeterministicEnforcement(tiers, docMeta)
      ) {
        tiers = docMeta.explicitTiers.map((t) => ({ ...t }));
      }
      let mergedSections =
        topImportantInfoSections.length > 0
          ? topImportantInfoSections
          : pkg.importantInfoSections;
      if (docMeta) {
        mergedSections = mergeSectionChecklist(mergedSections, 'What to Wear', /what\s*to\s*wear/i, docMeta.whatToWear);
        mergedSections = mergeSectionChecklist(mergedSections, 'What to Bring', /what\s*to\s*bring/i, docMeta.whatToBring);
        mergedSections = mergeSectionChecklist(mergedSections, 'Not Suitable For', /not\s*suitable/i, docMeta.notSuitableFor);
        mergedSections = mergeSectionChecklist(mergedSections, 'Not Allowed', /not\s*allowed|prohibited/i, docMeta.notAllowed);
      }
      const mergedPkg: TourJsonPackage = {
        ...pkg,
        name: idx === 0 && cleanTitle ? cleanTitle : pkg.name,
        tiers,
        itinerary: steps,
        inclusions: topInclusions.length > 0 ? topInclusions : pkg.inclusions,
        exclusions: topExclusions.length > 0 ? topExclusions : pkg.exclusions,
        importantInfo: reconcileImportantInfoWithDocMeta(topImportantInfo || pkg.importantInfo, docMeta),
        meetingPoint: topMeetingPoint || docMeta?.meetingPoint || pkg.meetingPoint,
        importantInfoSections: mergedSections,
      };
      finalPackages.push(mergedPkg);
      formPackages.push({
        id: `base-pkg-${idx + 1}`,
        name: mergedPkg.name,
        price: String(mergedPkg.tiers[0]?.adultPrice ?? 65),
        details: mergedPkg.details,
      });
    });
  }

  // Deterministic multi-option screenshot reconciliation: guarantee EVERY visible option card
  // detected in screenshots (e.g. Small-Group Tour, Private Tour without Entry Tickets,
  // Private Tour with Entry Tickets) is present in finalPackages with accurate USD pricing!
  const fallbackPriceNum = parseNumericUsdPrice(params.fallbackPrice || '65');
  const reconciledPackages = reconcilePackagesWithScreenshotOptions({
    finalPackages,
    screenshotOptions,
    autoGroupTiers,
    fallbackPriceNum,
    preserveBaselineTiers: params.preserveBaselineTiers,
  });

  if (reconciledPackages !== finalPackages) {
    finalPackages.length = 0;
    finalPackages.push(...reconciledPackages);
    formPackages.length = 0;
    finalPackages.forEach((pkg, idx) => {
      const priceStr =
        pkg.tiers.length >= 2
          ? pkg.tiers
              .map((t) => {
                const range =
                  t.minParticipants === t.maxParticipants
                    ? `${t.minParticipants}`
                    : `${t.minParticipants}-${t.maxParticipants}`;
                return `${range}: ${t.adultPrice}`;
              })
              .join(', ')
          : String(pkg.tiers[0]?.adultPrice ?? 65);
      formPackages.push({
        id: `reconciled-pkg-${idx + 1}`,
        name: pkg.name,
        price: priceStr,
        details: pkg.details,
      });
    });
  }

  const primarySteps = finalPackages[0]?.itinerary || [];
  const itineraryText = primarySteps
    .map(
      (s) =>
        `${s.time ? `${s.time.replace('.', ':')} - ` : ''}${s.title}${s.description ? `: ${s.description}` : ''}`
    )
    .join('\n');

  const rawWhatToExpect = aiData?.whatToExpect ?? aiData?.experienceHighlights ?? aiData?.journey;
  const whatToExpect: TourJsonWhatToExpectItem[] =
    Array.isArray(rawWhatToExpect) && rawWhatToExpect.length > 0
      ? rawWhatToExpect
          .map((item: any, idx: number) => {
            if (typeof item === 'string' && item.trim()) {
              return {
                id: makeFactoryId('wte', idx + 1),
                image: '',
                title: item.trim(),
                description: '',
              };
            }
            if (!item || typeof item !== 'object') return null;
            const title = String(item.title || item.heading || item.name || '').trim();
            const description = String(item.description || item.text || item.details || '').trim();
            if (!title && !description) return null;
            return {
              id: makeFactoryId('wte', idx + 1),
              image: '',
              title: title || description.slice(0, 60),
              description,
            };
          })
          .filter((item): item is TourJsonWhatToExpectItem => Boolean(item))
      : buildDefaultWhatToExpect(
          cleanTitle,
          primarySteps,
          finalPackages.slice(1).map((p) => p.name)
        );

  const rawFaqs = aiData?.faqs ?? aiData?.faq ?? aiData?.frequentlyAskedQuestions;
  const faqs: TourJsonFaqItem[] =
    Array.isArray(rawFaqs) && rawFaqs.length > 0
      ? rawFaqs
          .filter((f: any) => (f?.question || f?.q) && (f?.answer || f?.a))
          .map((f: any) => ({
            question: String(f.question || f.q).trim(),
            answer: String(f.answer || f.a).trim(),
          }))
      : baseline.faqs || [];

  const rawTimeSlots = [
    ...(Array.isArray(aiData?.timeSlots ?? aiData?.startTimes ?? aiData?.pickupTimes)
      ? aiData?.timeSlots ?? aiData?.startTimes ?? aiData?.pickupTimes
      : []),
    ...((screenshotOptions || []).flatMap((opt) => opt.startTimes || [])),
  ];
  const validTimeSlots = Array.isArray(rawTimeSlots)
    ? Array.from(
        new Set(
          rawTimeSlots
            .map((s: any) => {
              const str = String(s || '').trim();
              const m = str.match(/(\d{1,2})[:.](\d{2})\s*(am|pm)?/i);
              if (!m) return '';
              let hh = Number(m[1]);
              const mm = m[2];
              const mer = (m[3] || '').toLowerCase();
              if (mer === 'pm' && hh < 12) hh += 12;
              if (mer === 'am' && hh === 12) hh = 0;
              if (hh < 0 || hh > 23) return '';
              return `${String(hh).padStart(2, '0')}:${mm}`;
            })
            .filter(Boolean)
        )
      ).sort()
    : [];

  const rawLanguages = pickStringList(aiData?.languages ?? aiData?.guideLanguages);
  const languages =
    rawLanguages.length > 0
      ? rawLanguages
      : baseline.languages.length > 0
      ? baseline.languages
      : ['English'];

  const rawHighlights = pickStringList(aiData?.highlights ?? aiData?.keyHighlights);
  const highlights = rawHighlights.length > 0 ? rawHighlights : baseline.highlights;

  const rawCustomAddOns =
    aiData?.customAddOns ??
    aiData?.extendedItinerary ??
    aiData?.optionalAddOns ??
    aiData?.optionalActivities ??
    aiData?.addOns;

  const aiCustomAddOns: TourJsonCustomAddOn[] =
    Array.isArray(rawCustomAddOns) && rawCustomAddOns.length > 0
      ? rawCustomAddOns
          .map((a: any, idx: number) => {
            if (typeof a === 'string' && a.trim()) {
              return {
                id: `tour_addon_${Date.now() + idx}_${Math.random().toString(36).slice(2, 7)}`,
                name: a.trim(),
                unit: 'per person' as const,
                image: '',
                price: 0,
                scope: 'tour' as const,
                description: '',
              };
            }
            if (!a || typeof a !== 'object') return null;
            const name = String(a.name || a.title || '').trim();
            if (!name) return null;
            const rawUnit = String(a.unit || '').toLowerCase();
            const unit: TourJsonCustomAddOn['unit'] = rawUnit.includes('car')
              ? 'per car'
              : rawUnit.includes('item')
              ? 'per item'
              : rawUnit.includes('booking') || rawUnit.includes('group')
              ? 'per booking'
              : 'per person';
            return {
              id: `tour_addon_${Date.now() + idx}_${Math.random().toString(36).slice(2, 7)}`,
              name,
              unit,
              image: String(a.image || '').trim(),
              price: parseNumericUsdPrice(a.price ?? a.priceUsd ?? a.cost),
              scope: 'tour' as const,
              description: String(a.description || a.details || '').trim(),
            } as TourJsonCustomAddOn;
          })
          .filter((item): item is TourJsonCustomAddOn => Boolean(item))
      : Array.isArray(baseline.customAddOns)
      ? baseline.customAddOns
      : [];

  const customAddOns = reconcileCustomAddOnsWithDocMeta(aiCustomAddOns, docMeta);

  const discoveredImages = Array.isArray(params.discoveredImages)
    ? params.discoveredImages.filter((u) => isSafePublicImageUrl(u))
    : [];
  const featuredImage = baseline.featuredImage || discoveredImages[0] || '';
  const gallery =
    baseline.gallery && baseline.gallery.length > 0 ? baseline.gallery : discoveredImages;

  const descriptionText = String(
    aiData?.description || aiData?.fullDescription || aiData?.overview || baseline.description || ''
  ).trim();

  const tour: TourJsonOutput = {
    faqs,
    slug: slugifyTourTitle(cleanTitle),
    title: cleanTitle,
    addOns: Array.isArray(baseline.addOns) ? baseline.addOns : [],
    status: params.status || baseline.status || 'published',
    gallery,
    addOnIds: Array.isArray(baseline.addOnIds) ? baseline.addOnIds : [],
    duration: cleanDuration,
    labelIds: Array.isArray(baseline.labelIds) ? baseline.labelIds : [],
    location: cleanLocation,
    packages: finalPackages,
    itinerary: [],
    languages,
    timeSlots: validTimeSlots.length > 0 ? validTimeSlots : baseline.timeSlots,
    categoryId: String(baseline.categoryId || ''),
    exclusions: [],
    highlights,
    inclusions: [],
    locationId: String(baseline.locationId || ''),
    ...(baseline.locationZone ? { locationZone: String(baseline.locationZone) } : {}),
    supplierId: String(baseline.supplierId || ''),
    tourTypeId: String(baseline.tourTypeId || ''),
    ...(baseline.tourFormat === 'private' || baseline.tourFormat === 'group'
      ? { tourFormat: baseline.tourFormat }
      : {}),
    transports: Array.isArray(baseline.transports) ? baseline.transports : [],
    description: descriptionText,
    maxCapacity: Number(baseline.maxCapacity) || 0,
    bookingModel: baseline.bookingModel || 'tiered',
    customAddOns,
    ...(Array.isArray(baseline.extendedItinerary) && baseline.extendedItinerary.length > 0
      ? { extendedItinerary: baseline.extendedItinerary }
      : {}),
    ...(baseline.maxExtendedStops ? { maxExtendedStops: baseline.maxExtendedStops } : {}),
    imageLabelId: String(baseline.imageLabelId || ''),
    infoSections: [],
    meetingPoint: String(baseline.meetingPoint || ''),
    priceLabelId: String(baseline.priceLabelId || ''),
    regularPrice: getCheapestPackagePriceRange(finalPackages).lowestPrice,
    slotCapacity: Number(baseline.slotCapacity) || 0,
    supplierName: params.supplierName?.trim() || String(baseline.supplierName || ''),
    transportIds: Array.isArray(baseline.transportIds) ? baseline.transportIds : [],
    whatToExpect,
    discountPrice:
      Number(baseline.discountPrice) > getCheapestPackagePriceRange(finalPackages).lowestPrice &&
      params.preserveBaselineTiers
        ? Number(baseline.discountPrice)
        : getCheapestPackagePriceRange(finalPackages).highestPriceInCheapestPackage,
    featuredImage,
    importantInfo: '',
    locationMapUrl: String(baseline.locationMapUrl || ''),
    urgencyPointIds: Array.isArray(baseline.urgencyPointIds) ? baseline.urgencyPointIds : [],
    belowTitleLabelId: String(baseline.belowTitleLabelId || ''),
  };

  return {
    tour,
    formSync: {
      title: cleanTitle,
      itineraryText,
      packages: formPackages,
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Polish Manual Title/Itinerary/Packages/Prices with AI (Latest Format)
// ---------------------------------------------------------------------------
export interface EnhancedTourJsonInput extends TourJsonGeneratorInput {
  aiProvider?: AiProviderPreference;
}

export async function generateEnhancedTourJson(
  input: EnhancedTourJsonInput,
  env?: Record<string, any>
): Promise<{ tour: TourJsonOutput } & AiExecutionMeta> {
  const baseJson = buildDefaultTourJson(input);
  const firstSteps = baseJson.packages[0]?.itinerary || [];

  const prompt = `You are a senior Bali travel catalog editor. Expand and polish the brief tour details below into a complete, publication-ready tour matching our latest package-centric JSON format.

Tour Title: ${baseJson.title}
Location hint: ${baseJson.location}
Raw Itinerary Input:
${input.itineraryText || firstSteps.map((s) => `${s.time ? `${s.time} ` : ''}${s.title}: ${s.description}`).join('\n')}

Packages Input (keep exact package order and names):
${baseJson.packages.map((p, i) => `${i + 1}. ${p.name} (lowest tier $${Math.min(...p.tiers.map((t) => t.adultPrice))})`).join('\n')}

Enrichment Rules (add helpful details where missing):
- Write a warm, engaging 2-3 paragraph overview description separated by blank lines (\\n\\n).
- Write 5-6 crisp highlights (no leading asterisks or bullet characters).
- Generate 5-7 chronological "whatToExpect" story cards ({ title, description }) covering the full guest journey from hotel pickup to the main experience and optional combos.
- For EACH package in packages[], provide tailored:
  - 1-sentence "details" and "description"
  - package-level "itinerary" steps with realistic HH.MM times (e.g. "01.30", "03.30", "06.00", "08.30"), stepNumber (1, 2, 3...), title, and brief description (customize combo stops for combo packages!)
  - package-level "inclusions" and "exclusions" tailored to that package
  - package-level "importantInfo" (health restrictions, fitness guidance, 24h free cancellation, 30-min driver wait policy, weather note separated by \\n\\n)
  - package-level "importantInfoSections" containing "What to Wear" and "What to Bring" (add "Extra clothes" if the package includes water/hot springs/rafting/ATV)
- Include 3-4 helpful guest FAQs in "faqs" and realistic pickup "timeSlots" (HH:MM).`;

  const { parsed: aiData, providerUsed, providerName, modelUsed, fellBackFrom, attemptedProviders } =
    await callStructuredAiJson({
      prompt,
      systemInstruction:
        'Return strictly valid JSON matching the requested schema. Enrich missing practical Bali travel details thoughtfully without inventing false prices or dropping any user-provided packages.',
      responseSchema: LATEST_TOUR_RESPONSE_SCHEMA,
      schemaHint: LATEST_TOUR_SCHEMA_HINT,
      providerPreference: input.aiProvider,
      env,
    });

  const assembled = assembleLatestTourJsonFromAi({
    aiData,
    baseline: baseJson,
    autoGroupTiers: input.autoGroupTiers ?? true,
    preserveBaselineTiers: true,
    supplierName: input.supplierName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    status: input.status || 'published',
  });

  return {
    tour: assembled.tour,
    providerUsed,
    providerName,
    modelUsed,
    fellBackFrom,
    attemptedProviders,
  };
}

// ---------------------------------------------------------------------------
// 2. Generate Latest Tour JSON from Any Pasted Content / Document / Notes
// ---------------------------------------------------------------------------
export interface TourFromDocumentInput {
  documentText: string;
  fallbackPrice?: string;
  autoGroupTiers?: boolean;
  includeAddonPackages?: boolean;
  supplierName?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'published' | 'draft';
  aiProvider?: AiProviderPreference;
}

export interface TourFromDocumentResult extends AiExecutionMeta {
  tour: TourJsonOutput;
  formSync: {
    title: string;
    itineraryText: string;
    packages: TourJsonPackageInput[];
  };
}

export async function generateTourJsonFromDocument(
  input: TourFromDocumentInput,
  env?: Record<string, any>
): Promise<TourFromDocumentResult> {
  const rawDoc = String(input.documentText || '').trim();
  if (!rawDoc || rawDoc.length < 15) {
    const err: any = new Error('Please paste your tour content or product document text first.');
    err.statusCode = 400;
    throw err;
  }

  const includeAddonPackages = input.includeAddonPackages !== false;
  const fallbackPrice = String(input.fallbackPrice ?? '').trim() || '65';

  // Deterministic baseline ensures solid defaults even if AI skips a field
  const baseline = parseTourDocumentToJson(rawDoc, {
    fallbackPrice,
    autoGroupTiers: input.autoGroupTiers ?? true,
    includeAddonPackages,
    supplierName: input.supplierName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    status: input.status || 'published',
  });

  const docPromptHint = buildDocMetaPromptHint(baseline.extractedMeta);
  const hasExplicitStandaloneAddOns = baseline.extractedMeta.explicitAddOns.length > 0;

  const prompt = `You are a travel product catalog architect for "${input.supplierName || 'Bali Hiking Tours'}".
Convert the pasted tour content below (which may be a product sheet with Indonesian/English headings, Google Docs bullets ●/•, rough WhatsApp notes, supplier brochure text, or copied listing text) into our complete, publication-ready latest tour JSON format.
${docPromptHint}
Important Rules & Smart Enrichment:
1. Fix spelling and grammar typos (e.g. "Singe" -> "Single", "Deparature" -> "Departure") while keeping EVERY factual detail from the pasted content intact — NEVER drop pricing tiers, discount instructions, optional add-ons, "Not Allowed" rules, pickup surcharges (e.g. IDR 150,000 per car), non-serviced areas, ATV/Swing definitions, or supplier Confirmation / Cancellation / Booking Changes policies!
2. ADD helpful missing information where needed so the tour is complete and ready to publish:
   - Write a rich 2-3 paragraph "description" separated by \\n\\n.
   - Write 5-6 clear "highlights" (clean text without leading '*' or bullet characters).
   - Generate 5-7 chronological "whatToExpect" story cards ({ title, description }) describing the guest journey step by step.
   - Generate 3-4 practical guest "faqs" if not already present.
   - Estimate realistic "duration" (e.g. "6-8 hours"), "location" (e.g. "Mount Batur"), and pickup "timeSlots" (e.g. ["05:40", "06:40"]).
3. PACKAGE-CENTRIC STRUCTURE (CRITICAL):
   - Every itinerary, inclusion list, exclusion list, practical policy ("importantInfo"), and checklist ("importantInfoSections": "What to Wear", "What to Bring", "Not Suitable For", "Not Allowed") MUST live inside each object in "packages[]".
   - ${
     hasExplicitStandaloneAddOns
       ? 'The source already lists standalone priced add-ons with USD prices. Put EVERY SINGLE ONE of them into top-level "customAddOns[]" (with any discount note accurately applied!), and keep "packages[]" faithful to the tour package(s) defined in the source without inventing duplicate combo packages.'
       : includeAddonPackages
       ? 'If the pasted content mentions optional add-ons or combo activities (such as Hot Springs, Coffee/Cafe, Waterfall, Ubud Rafting, ATV Ride, Jungle Swing), create a base package PLUS separate combo packages — and customize EACH combo package\'s itinerary stops, timings, inclusions, details, and What to Bring!'
       : 'Create package entries matching the main tour options found in the pasted content.'
   }
   - Pricing & Discounts: Preserve EVERY explicit group tier found in the text (e.g. Group of 2, 4, 6, 8, 10 — never drop a tier!). If the text contains a discount instruction (e.g. "discount 15%"), calculate and apply that EXACT discount to every tier and every add-on price. Convert IDR using ~16000 IDR = 1 USD if prices are in IDR. If no price is mentioned, use startingPriceUsd: ${fallbackPrice} and 4-tier pricing.
   - Every itinerary step inside packages[].itinerary should have sequential stepNumber (1, 2, 3...), day, time in "HH.MM" format (e.g. "05.40", "11.30"), title, and concise description.
   - Include "What to Wear", "What to Bring", and (when present in source) "Not Suitable For" and "Not Allowed" inside each package's "importantInfoSections".

PASTED CONTENT:
${rawDoc.slice(0, 28_000)}`;

  const { parsed: aiData, providerUsed, providerName, modelUsed, fellBackFrom, attemptedProviders } =
    await callStructuredAiJson({
      prompt,
      systemInstruction:
        'Return strictly valid JSON matching the requested schema. Clean typos, apply any explicit discount math accurately, preserve EVERY group tier, EVERY add-on, Not Allowed items, surcharges, and supplier policies without dropping any field.',
      responseSchema: LATEST_TOUR_RESPONSE_SCHEMA,
      schemaHint: LATEST_TOUR_SCHEMA_HINT,
      providerPreference: input.aiProvider,
      env,
    });

  const assembled = assembleLatestTourJsonFromAi({
    aiData,
    baseline: baseline.tour,
    docMeta: baseline.extractedMeta,
    fallbackPrice,
    autoGroupTiers: input.autoGroupTiers ?? true,
    supplierName: input.supplierName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    status: input.status || 'published',
  });

  return {
    tour: assembled.tour,
    formSync: assembled.formSync,
    providerUsed,
    providerName,
    modelUsed,
    fellBackFrom,
    attemptedProviders,
  };
}

// ---------------------------------------------------------------------------
// 3. Generate Latest Tour JSON from an External Tour Website URL
// ---------------------------------------------------------------------------
export interface TourFromUrlInput {
  url: string;
  fallbackPrice?: string;
  autoGroupTiers?: boolean;
  includeAddonPackages?: boolean;
  notes?: string;
  supplierName?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'published' | 'draft';
  aiProvider?: AiProviderPreference;
}

export interface TourFromUrlResult extends AiExecutionMeta {
  tour: TourJsonOutput;
  sourceUrl: string;
  extractionSource: 'direct-fetch' | 'gemini-url-context' | 'gemini-search-fallback';
  formSync: {
    title: string;
    itineraryText: string;
    packages: TourJsonPackageInput[];
  };
}

export async function generateTourJsonFromUrl(
  input: TourFromUrlInput,
  env?: Record<string, any>
): Promise<TourFromUrlResult> {
  const validatedUrl = await assertPublicHttpUrl(input.url);
  const fallbackPrice = String(input.fallbackPrice ?? '').trim() || '65';
  const includeAddonPackages = input.includeAddonPackages !== false;
  const adminNotes = String(input.notes || '').trim();

  // Stage A: Safe direct server fetch of the public webpage
  const fetched = await fetchPublicWebpageSafely(validatedUrl.toString());
  let sourceMaterial = fetched.extractedText;
  let extractionSource: 'direct-fetch' | 'gemini-url-context' | 'gemini-search-fallback' =
    'direct-fetch';

  // Stage B: If direct fetch failed/blocked OR returned thin/JS-shell HTML, enrich via bounded Gemini URL Context
  if (!fetched.ok || !fetched.richContent) {
    if (!input.aiProvider || input.aiProvider === 'auto' || input.aiProvider === 'gemini') {
      const urlNotes = await fetchGeminiUrlContextBounded(validatedUrl.toString(), 20_000, env);
      if (urlNotes && urlNotes.length >= 80) {
        extractionSource = 'gemini-url-context';
        sourceMaterial =
          sourceMaterial && sourceMaterial.trim().length >= 120
            ? `Source URL: ${validatedUrl.toString()}\n\nAI URL Context Extraction:\n${urlNotes}\n\nAdditional Page Metadata / HTML Extract:\n${sourceMaterial.slice(0, 12_000)}`
            : `Source URL: ${validatedUrl.toString()}\n\nExtracted Tour Notes:\n${urlNotes}`;
      }
    }

    // Stage C: If bot protection (403/Cloudflare) blocked both direct fetch & URL context, try Google Search grounding for that URL
    if (
      (!sourceMaterial || sourceMaterial.trim().length < 180) &&
      (!input.aiProvider || input.aiProvider === 'auto' || input.aiProvider === 'gemini')
    ) {
      const searchNotes = await fetchGeminiSearchFallbackForUrl(validatedUrl.toString(), 18_000, env);
      if (searchNotes && searchNotes.length >= 100) {
        extractionSource = 'gemini-search-fallback';
        sourceMaterial = `Source URL: ${validatedUrl.toString()}\n\nGrounded Web Search Extract for Listing:\n${searchNotes}${
          sourceMaterial && sourceMaterial.trim().length >= 60
            ? `\n\nPartial Page Metadata:\n${sourceMaterial.slice(0, 6_000)}`
            : ''
        }`;
      }
    }

    if (!sourceMaterial || sourceMaterial.trim().length < 80) {
      const err: any = new Error(
        fetched.reason
          ? `Could not fetch readable content from that URL (${fetched.reason}). Try another public tour link, or paste the page text / upload a screenshot instead.`
          : 'Could not read tour content from that URL. Please check that the page is publicly accessible or upload a screenshot instead.'
      );
      err.statusCode = 422;
      throw err;
    }
  }

  const structuredPrompt = `You are a travel product catalog architect for "${input.supplierName || 'Bali Hiking Tours'}". Convert the tour webpage information below into original, clean, publication-ready structured tour data matching our latest package-centric JSON format.

Rules & Smart Enrichment (DO NOT SKIP ANY FIELD):
- Rewrite descriptions, highlights, and itinerary steps in fresh, natural travel-editorial English (remove competitor brand names, agency watermarks, third-party URLs, and competitor phone/email details).
- Populate EVERY top-level field completely:
  - "title", "duration" (e.g. "8 hours"), "location", "timeSlots" (HH:MM array), "languages" (array)
  - 2-3 paragraph "description" (\\n\\n separated)
  - 5-6 clear "highlights" (without leading '*' bullets)
  - 5-7 chronological "whatToExpect" story cards ({ title, description })
  - 3-5 practical guest "faqs" ({ question, answer })
  - "customAddOns" (optional standalone paid extras/extended itinerary stops with name, USD price, unit: "per person"|"per booking"|"per car", description; empty array [] only if none apply)
- PACKAGE-CENTRIC STRUCTURE (CRITICAL):
  - Extract ALL packages / tour options listed on the page into "packages[]". ${
    includeAddonPackages
      ? 'If the page lists optional combo add-ons (like Hot Springs, Cafe, Waterfall, Rafting, ATV, Swing), also generate dedicated combo packages with customized itineraries, inclusions, and What to Bring.'
      : ''
  }
  - Convert prices to USD (use ~16000 IDR = 1 USD, ~1.08 USD = 1 EUR, ~0.66 USD = 1 AUD; if no price is found, use startingPriceUsd: ${fallbackPrice}).
  - If explicit group tiers exist, include them in packages[].tiers (ordered descending by minParticipants: e.g. 4-99, 3, 2, 1); otherwise provide startingPriceUsd and 4-tier pricing.
  - Every package MUST have its own complete "details", "description", "meetingPoint", "meetingPointType" ("Pick up Location" or "Meeting Point"), "itinerary" (steps with stepNumber, day, HH.MM time, title, description, locationNote), "inclusions", "exclusions", "importantInfo" (health/fitness/not suitable for/know before you go/24h cancellation/30-min wait/weather notes separated by \\n\\n), and "importantInfoSections" ("What to Wear" and "What to Bring").
${adminNotes ? `\nADDITIONAL ADMIN INSTRUCTIONS:\n${adminNotes.slice(0, 2000)}\n` : ''}
SOURCE MATERIAL:
${sourceMaterial.slice(0, 34_000)}`;

  const { parsed: aiData, providerUsed, providerName, modelUsed, fellBackFrom, attemptedProviders } =
    await callStructuredAiJson({
      prompt: structuredPrompt,
      systemInstruction:
        'Return strictly valid JSON matching the requested schema. Extract every factual detail from the webpage without dropping fields, and enrich missing sections so the tour JSON is publication-ready.',
      responseSchema: LATEST_TOUR_RESPONSE_SCHEMA,
      schemaHint: LATEST_TOUR_SCHEMA_HINT,
      providerPreference: input.aiProvider,
      env,
    });

  const baseline = buildDefaultTourJson({
    title: String(aiData?.title || 'Private Bali Guided Tour Experience').trim(),
    itineraryText: '',
    packages: [{ id: 'url-pkg-1', name: String(aiData?.title || 'Standard Package').trim(), price: fallbackPrice }],
    autoGroupTiers: input.autoGroupTiers ?? true,
    supplierName: input.supplierName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    status: input.status || 'published',
  });

  const assembled = assembleLatestTourJsonFromAi({
    aiData,
    baseline,
    fallbackPrice,
    autoGroupTiers: input.autoGroupTiers ?? true,
    supplierName: input.supplierName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    status: input.status || 'published',
    discoveredImages: fetched.imageUrls,
  });

  return {
    tour: assembled.tour,
    sourceUrl: validatedUrl.toString(),
    extractionSource,
    formSync: assembled.formSync,
    providerUsed,
    providerName,
    modelUsed,
    fellBackFrom,
    attemptedProviders,
  };
}

// ---------------------------------------------------------------------------
// 4. Unified AI Suggestion & Refinement Engine (Text / Document / URL / Screenshots)
// Powers the guided flow: Submit Source -> AI Suggests Draft -> User Reviews & Approves -> Final JSON
// ---------------------------------------------------------------------------
export interface SuggestTourDraftInput {
  documentText?: string;
  url?: string;
  screenshots?: Array<{ mimeType: string; data: string }>;
  notes?: string;
  currentDraft?: TourJsonOutput;
  refinementInstruction?: string;
  preserveBaselineTiers?: boolean;
  fallbackPrice?: string;
  autoGroupTiers?: boolean;
  includeAddonPackages?: boolean;
  supplierName?: string;
  contactEmail?: string;
  contactPhone?: string;
  status?: 'published' | 'draft';
  aiProvider?: AiProviderPreference;
}

export interface SuggestTourDraftResult extends AiExecutionMeta {
  draft: TourJsonOutput;
  detectedSources: string[];
  summary: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

function sanitizeScreenshots(raw: any): AiImagePart[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: AiImagePart[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item.data !== 'string') continue;
    let mimeType = String(item.mimeType || 'image/jpeg').trim().toLowerCase();
    let base64Data = item.data.trim();
    const dataUrlMatch = base64Data.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      mimeType = dataUrlMatch[1].toLowerCase();
      base64Data = dataUrlMatch[2];
    }
    if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) continue;
    if (!base64Data || base64Data.length > 6_000_000) continue;
    cleaned.push({ mimeType, data: base64Data });
  }
  return cleaned;
}

export async function suggestTourDraft(
  input: SuggestTourDraftInput,
  env?: Record<string, any>
): Promise<SuggestTourDraftResult> {
  const rawDoc = String(input.documentText || '').trim();
  const rawUrl = String(input.url || '').trim();
  const rawNotes = String(input.notes || '').trim();
  const refinementInstruction = String(input.refinementInstruction || '').trim();
  const screenshots = sanitizeScreenshots(input.screenshots);
  const fallbackPrice = String(input.fallbackPrice ?? '').trim() || '65';
  const includeAddonPackages = input.includeAddonPackages !== false;
  const autoGroupTiers = input.autoGroupTiers !== false;

  // Mode A: Iterative AI Refinement of an Existing Suggestion Draft
  if (input.currentDraft && refinementInstruction) {
    const screenshotInstructions = buildSinglePassScreenshotOptionInstructions(screenshots.length);

    const draftCompact = JSON.stringify(
      {
        title: input.currentDraft.title,
        duration: input.currentDraft.duration,
        location: input.currentDraft.location,
        description: input.currentDraft.description,
        highlights: input.currentDraft.highlights,
        timeSlots: input.currentDraft.timeSlots,
        languages: input.currentDraft.languages,
        whatToExpect: input.currentDraft.whatToExpect,
        faqs: input.currentDraft.faqs,
        packages: input.currentDraft.packages,
        customAddOns: input.currentDraft.customAddOns || [],
      },
      null,
      2
    );

    const refinePrompt = `You are a senior Bali travel catalog editor refining an existing tour draft based on the admin's feedback${
      screenshots.length > 0 ? ' and attached screenshot(s)' : ''
    }.
${screenshotInstructions}
ADMIN REFINEMENT REQUEST:
${refinementInstruction}

CURRENT TOUR DRAFT (JSON):
${draftCompact.slice(0, 30_000)}

Rules:
- Apply every requested change accurately (adjust itinerary stops/times, inclusions, exclusions, packages, tiers/prices, extended itinerary customAddOns, description, highlights, FAQs, importantInfo, importantInfoSections, or What to Expect as requested).
- If screenshots show multiple option/package cards (e.g. Small-Group Tour, Private Tour without Entry Tickets, Private Tour with Entry Tickets), list ALL of them in detectedOptionCards[] AND output ALL of them as separate objects in packages[] with accurate USD per-person pricing and tailored inclusions/exclusions!
- Keep ALL untouched sections intact and high quality — do NOT drop existing FAQs, timeSlots, languages, customAddOns, meetingPoint, or importantInfoSections.
- Maintain our exact package-centric schema: every package in packages[] must include its own tiers, itinerary (with HH.MM times, sequential stepNumber, description, locationNote), inclusions, exclusions, meetingPoint, meetingPointType, importantInfo, and importantInfoSections ("What to Wear" and "What to Bring").`;

    const { parsed: aiData, providerUsed, providerName, modelUsed, fellBackFrom, attemptedProviders } =
      await callStructuredAiJson({
        prompt: refinePrompt,
        systemInstruction:
          'Return strictly valid JSON matching the requested schema. Apply the admin refinement request accurately while preserving every untouched field and every package option shown in any attached screenshots.',
        responseSchema: LATEST_TOUR_RESPONSE_SCHEMA,
        schemaHint: LATEST_TOUR_SCHEMA_HINT,
        providerPreference: input.aiProvider,
        images: screenshots,
        env,
      });

    const screenshotOptions =
      screenshots.length > 0
        ? normalizeExtractedScreenshotOptions(aiData?.detectedOptionCards)
        : [];

    const assembled = assembleLatestTourJsonFromAi({
      aiData,
      baseline: input.currentDraft,
      screenshotOptions,
      fallbackPrice,
      autoGroupTiers,
      preserveBaselineTiers: Boolean(input.preserveBaselineTiers),
      supplierName: input.supplierName,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      status: input.status || input.currentDraft.status || 'published',
    });

    return {
      draft: assembled.tour,
      detectedSources:
        screenshots.length > 0 ? ['draft-refinement', `${screenshots.length} screenshot(s)`] : ['draft-refinement'],
      summary: `Refined "${assembled.tour.title}" based on your instruction (${assembled.tour.packages.length} package${
        assembled.tour.packages.length === 1 ? '' : 's'
      }). Review and approve to generate final JSON.`,
      providerUsed,
      providerName,
      modelUsed,
      fellBackFrom,
      attemptedProviders,
    };
  }

  // Mode B: Initial AI Suggestion from Document/Text, Website URL, and/or Screenshots
  if (!rawDoc && !rawUrl && screenshots.length === 0) {
    const err: any = new Error(
      'Please provide a tour idea/document, a website URL, or at least one screenshot to generate an AI suggestion.'
    );
    err.statusCode = 400;
    throw err;
  }

  const detectedSources: string[] = [];
  const sourceBlocks: string[] = [];
  let discoveredImages: string[] = [];

  if (rawUrl) {
    const validatedUrl = await assertPublicHttpUrl(rawUrl);
    const fetched = await fetchPublicWebpageSafely(validatedUrl.toString());
    discoveredImages = fetched.imageUrls;
    let urlMaterial = fetched.extractedText;

    // Trigger bounded Gemini URL Context when HTML failed/thin AND we don't already have a rich document
    const needsUrlContext =
      (!fetched.ok || !fetched.richContent) &&
      rawDoc.length < 300 &&
      !(screenshots.length > 0 && urlMaterial.trim().length >= 500);
    if (
      needsUrlContext &&
      (!input.aiProvider || input.aiProvider === 'auto' || input.aiProvider === 'gemini')
    ) {
      const urlNotes = await fetchGeminiUrlContextBounded(validatedUrl.toString(), 20_000, env);
      if (urlNotes.length >= 80) {
        urlMaterial =
          urlMaterial && urlMaterial.trim().length >= 120
            ? `Source URL: ${validatedUrl.toString()}\n\nAI URL Context Extraction:\n${urlNotes}\n\nDirect HTML / Structured Metadata:\n${urlMaterial.slice(0, 12_000)}`
            : `Source URL: ${validatedUrl.toString()}\n\nExtracted Tour Notes:\n${urlNotes}`;
      } else if (!urlMaterial || urlMaterial.trim().length < 180) {
        const searchNotes = await fetchGeminiSearchFallbackForUrl(validatedUrl.toString(), 18_000, env);
        if (searchNotes.length >= 100) {
          urlMaterial = `Source URL: ${validatedUrl.toString()}\n\nGrounded Web Search Extract for Listing:\n${searchNotes}`;
        }
      }
    }

    if (urlMaterial && urlMaterial.trim().length >= 80) {
      detectedSources.push('url');
      sourceBlocks.push(`WEBSITE PAGE CONTENT:\n${urlMaterial.slice(0, 28_000)}`);
    } else if (!rawDoc && screenshots.length === 0) {
      const err: any = new Error(
        fetched.reason
          ? `Could not fetch readable content from that URL (${fetched.reason}). Try uploading a screenshot of the page or pasting the text instead.`
          : 'Could not read tour content from that URL. Try uploading a screenshot or pasting the text instead.'
      );
      err.statusCode = 422;
      throw err;
    }
  }

  if (rawDoc) {
    detectedSources.push('document');
    sourceBlocks.push(`USER TYPED / PASTED DOCUMENT OR NOTES:\n${rawDoc.slice(0, 28_000)}`);
  }

  if (screenshots.length > 0) {
    detectedSources.push(
      screenshots.length === 1 ? '1 screenshot' : `${screenshots.length} screenshot panels`
    );
  }

  if (rawNotes) {
    sourceBlocks.push(`ADDITIONAL ADMIN INSTRUCTIONS / PRICING NOTES:\n${rawNotes.slice(0, 4_000)}`);
  }

  // Deterministically pre-parse pasted document (plus any admin notes like "discount 15%")
  // BEFORE calling the single-pass AI generator so we both guide the AI AND enforce lossless reconciliation.
  const combinedDocForParser = [rawDoc, rawNotes].filter(Boolean).join('\n\n');
  const parsedDoc = rawDoc
    ? parseTourDocumentToJson(combinedDocForParser, {
        fallbackPrice,
        autoGroupTiers,
        includeAddonPackages,
        supplierName: input.supplierName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        status: input.status || 'published',
      })
    : null;
  const docMeta = parsedDoc?.extractedMeta;
  const docPromptHint = buildDocMetaPromptHint(docMeta);
  const screenshotInstructions = buildSinglePassScreenshotOptionInstructions(screenshots.length);

  const hasExplicitStandaloneAddOns = Boolean(docMeta && docMeta.explicitAddOns.length > 0);
  const hasExternalUrlOnly = Boolean(rawUrl && !rawDoc);

  const prompt = `You are a meticulous travel product catalog architect for "${input.supplierName || 'Bali Hiking Tours'}".
Read EVERY SINGLE DETAIL across all provided source materials (${detectedSources.join(' + ')}) — including every visible section, bullet (●/•), timetable, side-by-side booking option card (left-to-right AND top-to-bottom), price table, discount note, add-on list, footnote, and policy across any attached screenshot panels (note: tall screenshots may be split sequentially into top-to-bottom overlapping panels — read them in order and combine all information without missing a single line).
${docPromptHint}${screenshotInstructions}
CRITICAL COMPLETENESS CHECKLIST (DO NOT LEAVE FIELDS EMPTY OR DROP ITEMS):
1. Fidelity First: Extract EVERY factual detail from the provided text, webpage, or screenshot(s). Fix typos (e.g. "Singe" -> "Single", "Deparature" -> "Departure"). ${
    hasExternalUrlOnly
      ? 'Remove third-party competitor brand names, URLs, and competitor phone/email contacts.'
      : 'If scraping an external third-party URL, remove competitor brand names/contacts; however, ALWAYS KEEP our own supplier policies, Confirmation policy, Booking Changes policy, supplier contact details, pickup surcharges (e.g. 150,000 per car), non-serviced areas, Not Allowed rules, and equipment definitions provided in the user\'s pasted document!'
  }
2. Top-Level Fields (ALL REQUIRED):
   - "detectedOptionCards": If screenshots show booking option cards, list EVERY SINGLE visible option card left-to-right (including unselected cards) with per-person USD pricing BEFORE writing packages[]. Otherwise return [].
   - "title": Crisp, bookable product title
   - "duration": Exact duration from source (e.g. "6-8 hours", "8 hours", "10 hours", "2 days")
   - "location": Main Bali destination (e.g. "Mount Batur", "Ubud, Bali")
   - "description": Complete 2-3 paragraph overview separated by \\n\\n
   - "highlights": 5-6 clear highlights (no leading '*' or bullet markers)
   - "timeSlots": Realistic pickup/start times in HH:MM format (e.g. ["04:00", "08:00"])
   - "languages": Guide languages (e.g. ["English"])
   - "whatToExpect": 5-7 chronological journey story cards ({ title, description })
   - "faqs": 3-5 helpful guest FAQs ({ question, answer }) extracted from source or suggested if missing
   - "customAddOns": EVERY optional tour-specific paid extra / Extended Itinerary stop listed in the source with { name, price (USD, with any discount note applied accurately!), unit ("per person" | "per booking" | "per car"), description }. NEVER truncate or summarize a list of add-ons — if the source lists 11 add-ons, output ALL 11! Output [] only if no optional add-ons are mentioned or implied.
3. Package-Centric Structure (ALL FIELDS REQUIRED ON EVERY PACKAGE):
   - MULTI-OPTION CARDS RULE (CRITICAL): If the source URL or screenshot(s) display multiple booking option cards (such as GetYourGuide / Viator / Klook horizontal cards showing e.g. "Small-Group Tour", "Private Tour without Entry Tickets", "Private Tour with Entry Tickets"), you MUST create a SEPARATE package object inside "packages[]" for EVERY SINGLE visible option card in "detectedOptionCards[]" (NOT just the highlighted/selected card!).
   - ${
     hasExplicitStandaloneAddOns
       ? 'Because the source already defines standalone priced add-ons (which belong in "customAddOns[]"), keep "packages[]" faithful to the main tour package(s) in the source rather than converting add-ons into unrequested combo packages.'
       : includeAddonPackages
       ? 'Include EVERY booking option card found in screenshots/source; if only a single base tour is provided with optional activities (e.g. Hot Springs, Coffee Plantation, Waterfall, Rafting, ATV, Swing), include the base package PLUS curated combo packages with tailored itineraries, inclusions, and What to Bring.'
       : 'Include ALL main tour package options found in the source.'
   }
   - Pricing & Discounts: Preserve EVERY explicit USD price and EVERY group tier found in the source (e.g. Group of 2, 4, 6, 8, 10 — NEVER drop a tier!). Watch out for multi-participant totals (e.g. "Rp 1,870,000 | Participants × 2 Rp 935,000" means the PER-PERSON price is Rp 935,000 ≈ $58 USD, NOT $117!). If a discount instruction appears (e.g. "Make all prices below discount 15%"), apply that EXACT percentage discount to EVERY tier price AND EVERY add-on price! Convert IDR using ~16000 IDR = 1 USD, EUR ~1.08 USD, AUD ~0.66 USD. Only use fallback startingPriceUsd: ${fallbackPrice} if NO price appears anywhere in text or screenshots.
   - Every object in packages[] MUST populate ALL of these fields:
     * "name", "details" (1-sentence summary), "description" (1-sentence summary)
     * "startingPriceUsd" and "tiers" (descending by minParticipants, preserving ALL tiers from the source)
     * "meetingPoint" (full pickup zones or meeting address from source) and "meetingPointType" ("Pick up Location" or "Meeting Point")
     * "itinerary": Every stop with sequential stepNumber (1, 2, 3...), day, time in "HH.MM" format (e.g. "05.40", "11.30"), title, concise description, and locationNote
     * "inclusions": Complete list of included items tailored to THIS specific package (e.g. remove entrance tickets on "without Entry Tickets" packages!)
     * "exclusions": Complete list of excluded items tailored to THIS specific package (e.g. add "Entry tickets" on "without Entry Tickets" packages!)
     * "importantInfo": ALL Know Before You Go details (pickup zones, non-serviced areas, exact surcharge fees like 150,000 per car, ATV/Swing rules), Confirmation policy, Cancellation policy, Booking Changes policy, and weather/health notes separated by \\n\\n
     * "importantInfoSections": "What to Wear", "What to Bring", plus "Not Suitable For" AND "Not Allowed" (e.g. Pets) whenever listed in source, with complete bullet arrays.

${sourceBlocks.length > 0 ? sourceBlocks.join('\n\n---\n\n') : 'Analyze all attached screenshot panels in order from top to bottom and left to right, extracting EVERY visible option card into detectedOptionCards[] and EVERY detail into the complete tour JSON structure.'}`;

  const { parsed: aiData, providerUsed, providerName, modelUsed, fellBackFrom, attemptedProviders } =
    await callStructuredAiJson({
      prompt,
      systemInstruction:
        'Return strictly valid JSON matching the exact requested schema. Read every line and every side-by-side option card across the source text, webpage, and screenshot panels thoroughly so zero package options, zero tiers, zero add-ons, zero policies, and zero Not Allowed rules are missed. Apply explicit discount math and IDR-to-USD per-person conversion accurately.',
      responseSchema: LATEST_TOUR_RESPONSE_SCHEMA,
      schemaHint: LATEST_TOUR_SCHEMA_HINT,
      providerPreference: input.aiProvider,
      images: screenshots,
      env,
    });

  const screenshotOptions =
    screenshots.length > 0
      ? normalizeExtractedScreenshotOptions(aiData?.detectedOptionCards)
      : [];

  const baseline = parsedDoc
    ? parsedDoc.tour
    : buildDefaultTourJson({
        title: String(aiData?.title || 'Private Bali Guided Tour Experience').trim(),
        itineraryText: '',
        packages: [
          {
            id: 'ai-base-1',
            name: String(aiData?.title || 'Standard Package').trim(),
            price: fallbackPrice,
          },
        ],
        autoGroupTiers,
        supplierName: input.supplierName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        status: input.status || 'published',
      });

  const assembled = assembleLatestTourJsonFromAi({
    aiData,
    baseline,
    docMeta,
    screenshotOptions,
    fallbackPrice,
    autoGroupTiers,
    supplierName: input.supplierName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    status: input.status || 'published',
    discoveredImages,
  });

  const firstPkg = assembled.tour.packages[0];
  return {
    draft: assembled.tour,
    detectedSources,
    summary: `Extracted "${assembled.tour.title}" from ${detectedSources.join(' + ')} (${assembled.tour.packages.length} package${assembled.tour.packages.length === 1 ? '' : 's'}, ${firstPkg?.itinerary?.length || 0} stops, ${firstPkg?.inclusions?.length || 0} inclusions, ${assembled.tour.faqs.length} FAQs, ${(assembled.tour.customAddOns || []).length} extended itinerary items). Review below and approve to compile JSON.`,
    providerUsed,
    providerName,
    modelUsed,
    fellBackFrom,
    attemptedProviders,
  };
}
