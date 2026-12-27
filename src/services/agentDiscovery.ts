import { TtlCache } from './productionGuards';

/**
 * Shared AI Agent & Search Engine Discoverability Service (zero Node-only imports).
 * Powers:
 *  - /.well-known/ard.json   (Agentic Resource Discovery v0.91 manifest)
 *  - /llms.txt               (Concise Markdown index for ChatGPT, Perplexity, Gemini, Claude)
 *  - /llms-full.txt          (Full Markdown catalog of published tours, pricing & travel guides)
 *  - /api/ai/catalog.json    (Structured public JSON catalog for AI agents & registries)
 *  - /robots.txt             (Dynamic robots.txt with Agentmap + Sitemap + AI crawler rules)
 *  - Server-rendered Schema.org JSON-LD & <noscript> semantic snapshots
 */

export interface AgentCatalogSnapshot {
  siteName: string;
  tagline: string;
  description: string;
  supportEmail: string;
  supportPhone: string;
  whatsappNumber: string;
  operatingHours: string;
  logoUrl: string;
  categories: Array<{ id: string; name: string; description?: string }>;
  tours: Array<{
    id: string;
    slug: string;
    title: string;
    description: string;
    location: string;
    category: string;
    duration: string;
    startingPrice: number | null;
    currency: string;
    rating: number | null;
    reviewsCount: number;
    highlights: string[];
    inclusions: string[];
    exclusions: string[];
    packages: Array<{ name: string; price: number | null; description?: string }>;
    image: string;
  }>;
  articles: Array<{
    id: string;
    slug: string;
    title: string;
    excerpt: string;
    publishedAt: string;
    image: string;
  }>;
  generatedAt: string;
}

export const AGENT_CATALOG_CACHE = new TtlCache<AgentCatalogSnapshot>(4);

function stripHtmlTags(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function toAbsoluteUrl(origin: string, rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  if (trimmed.startsWith('/')) return `${origin.replace(/\/+$/, '')}${trimmed}`;
  return '';
}

function sanitizeUrnPublisher(hostname: string): string {
  const cleaned = (hostname || 'localhost')
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/[^a-z0-9.-]/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'localhost';
}

function resolveTourStartingPrice(t: any): number | null {
  const candidates: number[] = [];
  const pushValid = (v: unknown) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) candidates.push(n);
  };

  pushValid(t?.startingPrice);
  pushValid(t?.discountPrice);
  pushValid(t?.regularPrice);

  if (Array.isArray(t?.packages)) {
    for (const pkg of t.packages) {
      pushValid(pkg?.discountPrice);
      pushValid(pkg?.price);
      pushValid(pkg?.regularPrice);
      if (Array.isArray(pkg?.pricingTiers)) {
        for (const tier of pkg.pricingTiers) {
          pushValid(tier?.pricePerPerson ?? tier?.price ?? tier?.amount);
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  return Math.min(...candidates);
}

function toIsoDate(val: any): string {
  if (!val) return '';
  if (typeof val?.seconds === 'number') {
    return new Date(val.seconds * 1000).toISOString();
  }
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

export function normalizeCatalogSnapshot(
  origin: string,
  settingsData: Record<string, any> | null,
  rawTours: any[],
  rawCategories: any[],
  rawPosts: any[]
): AgentCatalogSnapshot {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const siteName =
    (typeof settingsData?.siteName === 'string' && settingsData.siteName.trim()) ||
    'Bali Adventours';
  const tagline =
    (typeof settingsData?.companyProfile?.tagline === 'string' &&
      settingsData.companyProfile.tagline.trim()) ||
    'Curated Private Tours & Local Experiences';
  const description =
    stripHtmlTags(
      settingsData?.siteDescription ||
        settingsData?.metaDescription ||
        settingsData?.companyProfile?.shortBio ||
        ''
    ) ||
    'Discover curated private tours, cultural journeys, waterfall adventures, and authentic local experiences in Bali with transparent pricing and trusted local guides.';

  const categories = (Array.isArray(rawCategories) ? rawCategories : [])
    .filter((c) => c && typeof c.name === 'string' && c.name.trim())
    .map((c) => ({
      id: String(c.id || ''),
      name: c.name.trim(),
      description: stripHtmlTags(c.description || '').slice(0, 200) || undefined,
    }));

  const tours = (Array.isArray(rawTours) ? rawTours : [])
    .filter((t) => t && t.slug && t.title)
    .map((t) => {
      const packages = Array.isArray(t.packages)
        ? t.packages
            .filter((p: any) => p && typeof p.name === 'string' && p.name.trim())
            .slice(0, 8)
            .map((p: any) => {
              let pkgPrice: number | null = null;
              const pVals = [p.discountPrice, p.price, p.regularPrice]
                .map(Number)
                .filter((n) => Number.isFinite(n) && n > 0);
              if (Array.isArray(p.pricingTiers)) {
                for (const tier of p.pricingTiers) {
                  const n = Number(tier?.pricePerPerson ?? tier?.price ?? tier?.amount);
                  if (Number.isFinite(n) && n > 0) pVals.push(n);
                }
              }
              if (pVals.length > 0) pkgPrice = Math.min(...pVals);
              return {
                name: p.name.trim(),
                price: pkgPrice,
                description: stripHtmlTags(p.description || '').slice(0, 220) || undefined,
              };
            })
        : [];

      const highlights = Array.isArray(t.highlights)
        ? t.highlights.map((h: any) => stripHtmlTags(h)).filter(Boolean).slice(0, 8)
        : [];
      const inclusions = Array.isArray(t.inclusions)
        ? t.inclusions.map((i: any) => stripHtmlTags(i)).filter(Boolean).slice(0, 10)
        : [];
      const exclusions = Array.isArray(t.exclusions)
        ? t.exclusions.map((e: any) => stripHtmlTags(e)).filter(Boolean).slice(0, 8)
        : [];

      const ratingNum = Number(t.rating);
      const reviewsNum = Number(t.reviewsCount);

      return {
        id: String(t.id || ''),
        slug: String(t.slug).trim(),
        title: stripHtmlTags(t.title),
        description: stripHtmlTags(t.description || t.excerpt || '').slice(0, 600),
        location: stripHtmlTags(t.location || 'Bali, Indonesia'),
        category: stripHtmlTags(
          t.category || (Array.isArray(t.categories) && t.categories[0]) || 'Private Tours'
        ),
        duration: stripHtmlTags(t.duration || 'Full Day'),
        startingPrice: resolveTourStartingPrice(t),
        currency: 'USD',
        rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : null,
        reviewsCount: Number.isFinite(reviewsNum) && reviewsNum > 0 ? Math.round(reviewsNum) : 0,
        highlights,
        inclusions,
        exclusions,
        packages,
        image: toAbsoluteUrl(
          cleanOrigin,
          t.featuredImage || (Array.isArray(t.gallery) && t.gallery[0]) || ''
        ),
      };
    });

  const articles = (Array.isArray(rawPosts) ? rawPosts : [])
    .filter((p) => p && p.slug && p.title && (!p.status || p.status === 'published'))
    .slice(0, 40)
    .map((p) => ({
      id: String(p.id || ''),
      slug: String(p.slug).trim(),
      title: stripHtmlTags(p.title),
      excerpt: stripHtmlTags(p.excerpt || p.seo?.description || p.content || '').slice(0, 320),
      publishedAt: toIsoDate(p.publishedAt || p.createdAt),
      image: toAbsoluteUrl(cleanOrigin, p.featuredImage || p.coverImage || ''),
    }));

  return {
    siteName,
    tagline,
    description,
    supportEmail: String(settingsData?.supportEmail || '').trim(),
    supportPhone: String(settingsData?.supportPhone || '').trim(),
    whatsappNumber: String(settingsData?.whatsappNumber || '').trim(),
    operatingHours: String(
      settingsData?.companyProfile?.operatingHours || 'Daily, 08:00 - 20:00 (WITA / UTC+8)'
    ).trim(),
    logoUrl: toAbsoluteUrl(cleanOrigin, settingsData?.logoURL || ''),
    categories,
    tours,
    articles,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Fetches and caches public catalog snapshot from Convex (5 min TTL).
 */
export async function loadAgentCatalogSnapshot(
  db: any,
  origin: string,
  cacheKey = 'global'
): Promise<AgentCatalogSnapshot> {
  const key = `${cacheKey}:${origin}`;
  const cached = AGENT_CATALOG_CACHE.get(key);
  if (cached) return cached;

  const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([
      p.catch(() => fallback),
      new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);

  let settingsData: Record<string, any> | null = null;
  let rawTours: any[] = [];
  let rawCategories: any[] = [];
  let rawPosts: any[] = [];

  if (db) {
    const [settingsSnap, toursSnap, catsSnap, postsSnap] = await Promise.all([
      withTimeout(db.collection('settings').doc('general').get(), 2200, null),
      withTimeout(
        db.collection('tours').where('status', 'in', ['published', 'active']).limit(100).get(),
        2200,
        null
      ),
      withTimeout(db.collection('categories').orderBy('name', 'asc').limit(50).get(), 2200, null),
      withTimeout(db.collection('posts').limit(50).get(), 2200, null),
    ]);

    if (settingsSnap?.exists) {
      settingsData = (settingsSnap.data() || {}) as Record<string, any>;
    }
    if (toursSnap?.docs) {
      rawTours = toursSnap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
    }
    if (catsSnap?.docs) {
      rawCategories = catsSnap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
    }
    if (postsSnap?.docs) {
      rawPosts = postsSnap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
    }
  }

  const snapshot = normalizeCatalogSnapshot(origin, settingsData, rawTours, rawCategories, rawPosts);
  AGENT_CATALOG_CACHE.set(key, snapshot, 5 * 60 * 1000);
  return snapshot;
}

/**
 * Builds an ARD v0.91 compliant manifest for /.well-known/ard.json
 */
export function buildArdManifest(urlObj: URL, snapshot: AgentCatalogSnapshot): Record<string, any> {
  const origin = `${urlObj.protocol}//${urlObj.host}`;
  const publisher = sanitizeUrnPublisher(urlObj.hostname);
  const hostObj: Record<string, string> = {
    displayName: snapshot.siteName,
    identifier: publisher,
    documentationUrl: `${origin}/llms.txt`,
  };
  if (snapshot.logoUrl) {
    hostObj.logoUrl = snapshot.logoUrl;
  }

  const tourNamesSample = snapshot.tours
    .slice(0, 2)
    .map((t) => t.title)
    .join(', ');

  return {
    specVersion: '0.91',
    host: hostObj,
    entries: [
      {
        '@context': 'https://agenticresourcediscovery.org/context/v1',
        identifier: `urn:air:${publisher}:catalog:tours-and-experiences`,
        displayName: `${snapshot.siteName} Tour Catalog API`,
        type: 'application/json',
        url: `${origin}/api/ai/catalog.json`,
        description: `Structured JSON catalog of private tours, day trips, packages, USD pricing, itineraries, and travel guides offered by ${snapshot.siteName}.${tourNamesSample ? ` Featured experiences include ${tourNamesSample}.` : ''}`,
        capabilities: [
          'listPublishedTours',
          'compareTourPackagesAndPricing',
          'discoverTourCategories',
          'readTravelGuides',
        ],
        representativeQueries: [
          `What private tours and day trips does ${snapshot.siteName} offer?`,
          'How much do private Bali temple, waterfall, and island day tours cost?',
          'Compare private Bali tour packages, durations, and inclusions',
          `How can I contact or book a private tour with ${snapshot.siteName}?`,
        ],
        trustManifest: {
          identity: publisher,
          publisher: snapshot.siteName,
          updatedAt: snapshot.generatedAt,
        },
      },
      {
        '@context': 'https://agenticresourcediscovery.org/context/v1',
        identifier: `urn:air:${publisher}:docs:llms-index`,
        displayName: `${snapshot.siteName} LLMs Overview`,
        type: 'text/markdown',
        url: `${origin}/llms.txt`,
        description: `Concise Markdown overview of ${snapshot.siteName}, business contact info, categories, and direct links to every tour and travel guide.`,
        capabilities: ['summarizeBusiness', 'browseTourIndex', 'findBookingLinks'],
        representativeQueries: [
          `Overview of ${snapshot.siteName} tours and services`,
          `Where can I browse all tours offered by ${snapshot.siteName}?`,
        ],
        trustManifest: {
          identity: publisher,
          publisher: snapshot.siteName,
          updatedAt: snapshot.generatedAt,
        },
      },
      {
        '@context': 'https://agenticresourcediscovery.org/context/v1',
        identifier: `urn:air:${publisher}:docs:llms-full`,
        displayName: `${snapshot.siteName} Complete AI Knowledge Base`,
        type: 'text/markdown',
        url: `${origin}/llms-full.txt`,
        description: `Comprehensive Markdown knowledge base containing full descriptions, package options, starting prices, highlights, inclusions, and travel guides for AI assistants.`,
        capabilities: ['readFullTourDescriptions', 'inspectTourInclusions', 'planBaliItinerary'],
        representativeQueries: [
          'Plan a 3-day private Bali itinerary with prices and highlights',
          'Which Bali private tours include hotel pickup, tickets, and a private driver?',
        ],
        trustManifest: {
          identity: publisher,
          publisher: snapshot.siteName,
          updatedAt: snapshot.generatedAt,
        },
      },
    ],
  };
}

/**
 * Builds public structured JSON catalog for /api/ai/catalog.json
 */
export function buildPublicAiCatalogJson(
  origin: string,
  snapshot: AgentCatalogSnapshot
): Record<string, any> {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return {
    schemaVersion: '1.0',
    generatedAt: snapshot.generatedAt,
    organization: {
      name: snapshot.siteName,
      tagline: snapshot.tagline,
      description: snapshot.description,
      url: cleanOrigin,
      logo: snapshot.logoUrl || undefined,
      supportEmail: snapshot.supportEmail || undefined,
      supportPhone: snapshot.supportPhone || undefined,
      whatsapp: snapshot.whatsappNumber || undefined,
      operatingHours: snapshot.operatingHours,
      links: {
        home: `${cleanOrigin}/`,
        tours: `${cleanOrigin}/tours`,
        destinations: `${cleanOrigin}/destinations`,
        tripPlanner: `${cleanOrigin}/trip-planner`,
        blog: `${cleanOrigin}/blog`,
        about: `${cleanOrigin}/about`,
        contact: `${cleanOrigin}/contact`,
        sitemap: `${cleanOrigin}/sitemap.xml`,
        llmsTxt: `${cleanOrigin}/llms.txt`,
        llmsFullTxt: `${cleanOrigin}/llms-full.txt`,
        ardManifest: `${cleanOrigin}/.well-known/ard.json`,
      },
    },
    categories: snapshot.categories,
    tours: snapshot.tours.map((t) => ({
      ...t,
      url: `${cleanOrigin}/tour/${encodeURIComponent(t.slug)}`,
    })),
    articles: snapshot.articles.map((a) => ({
      ...a,
      url: `${cleanOrigin}/blog/${encodeURIComponent(a.slug)}`,
    })),
  };
}

/**
 * Builds concise /llms.txt in Markdown following the llmstxt.org standard.
 */
export function buildLlmsTxt(origin: string, snapshot: AgentCatalogSnapshot): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const lines: string[] = [
    `# ${snapshot.siteName}`,
    '',
    `> ${snapshot.description}`,
    '',
    '## About & Contact',
    `- Website: ${cleanOrigin}`,
    `- Tagline: ${snapshot.tagline}`,
    `- Operating Hours: ${snapshot.operatingHours}`,
  ];
  if (snapshot.supportEmail) lines.push(`- Email: ${snapshot.supportEmail}`);
  if (snapshot.supportPhone) lines.push(`- Phone: ${snapshot.supportPhone}`);
  if (snapshot.whatsappNumber) lines.push(`- WhatsApp: ${snapshot.whatsappNumber}`);

  lines.push(
    '',
    '## AI-Readable Resources',
    `- [Full Tour & Guide Knowledge Base (Markdown)](${cleanOrigin}/llms-full.txt): Complete details, prices, packages, highlights, and inclusions for all published tours`,
    `- [Structured Tour Catalog (JSON)](${cleanOrigin}/api/ai/catalog.json): Machine-readable JSON feed of all live tours, categories, and articles`,
    `- [ARD Manifest](${cleanOrigin}/.well-known/ard.json): Agentic Resource Discovery manifest`,
    `- [XML Sitemap](${cleanOrigin}/sitemap.xml): Complete list of indexable pages`,
    '',
    '## Key Pages',
    `- [Home](${cleanOrigin}/): Featured signature tours, curated categories, and guest favorites`,
    `- [All Tours](${cleanOrigin}/tours): Browse and filter all private tours and activities`,
    `- [Destinations](${cleanOrigin}/destinations): Explore experiences by region`,
    `- [Trip Planner](${cleanOrigin}/trip-planner): Build a tailored multi-day itinerary`,
    `- [Travel Journal](${cleanOrigin}/blog): Local travel guides, itineraries, and cultural tips`,
    `- [Track Booking](${cleanOrigin}/track-booking): Check status and vouchers for existing reservations`,
    `- [About Us](${cleanOrigin}/about): Our local team, values, and hospitality standards`,
    `- [Contact](${cleanOrigin}/contact): Reach our travel concierge team`
  );

  if (snapshot.categories.length > 0) {
    lines.push('', '## Experience Categories');
    for (const cat of snapshot.categories) {
      lines.push(`- ${cat.name}${cat.description ? `: ${cat.description}` : ''}`);
    }
  }

  if (snapshot.tours.length > 0) {
    lines.push('', `## Published Tours (${snapshot.tours.length})`);
    for (const tour of snapshot.tours) {
      const url = `${cleanOrigin}/tour/${encodeURIComponent(tour.slug)}`;
      const meta: string[] = [];
      if (tour.startingPrice !== null) meta.push(`From $${tour.startingPrice} USD`);
      if (tour.duration) meta.push(tour.duration);
      if (tour.location) meta.push(tour.location);
      if (tour.rating) meta.push(`${tour.rating}/5 (${tour.reviewsCount || 1}+ reviews)`);
      const suffix = meta.length > 0 ? `: ${meta.join(' · ')}` : '';
      lines.push(`- [${tour.title}](${url})${suffix}`);
    }
  }

  if (snapshot.articles.length > 0) {
    lines.push('', `## Travel Journal Articles (${snapshot.articles.length})`);
    for (const article of snapshot.articles.slice(0, 20)) {
      const url = `${cleanOrigin}/blog/${encodeURIComponent(article.slug)}`;
      lines.push(
        `- [${article.title}](${url})${article.excerpt ? `: ${article.excerpt.slice(0, 140)}` : ''}`
      );
    }
  }

  lines.push(
    '',
    '## Policies',
    `- [Terms & Conditions](${cleanOrigin}/terms)`,
    `- [Privacy Policy](${cleanOrigin}/privacy)`,
    ''
  );

  return lines.join('\n');
}

/**
 * Builds comprehensive /llms-full.txt in Markdown so AI agents can ingest full tour data in 1 request.
 */
export function buildLlmsFullTxt(origin: string, snapshot: AgentCatalogSnapshot): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const lines: string[] = [
    `# ${snapshot.siteName} — Complete Tour & Travel Knowledge Base`,
    '',
    `> ${snapshot.description}`,
    '',
    `- Canonical Website: ${cleanOrigin}`,
    `- Structured JSON API: ${cleanOrigin}/api/ai/catalog.json`,
    `- Operating Hours: ${snapshot.operatingHours}`,
  ];
  if (snapshot.supportEmail) lines.push(`- Support Email: ${snapshot.supportEmail}`);
  if (snapshot.supportPhone) lines.push(`- Support Phone: ${snapshot.supportPhone}`);
  if (snapshot.whatsappNumber) lines.push(`- WhatsApp: ${snapshot.whatsappNumber}`);
  lines.push(`- Last Updated: ${snapshot.generatedAt}`, '');

  if (snapshot.tours.length > 0) {
    lines.push('---', '', `## Complete Tour Catalog (${snapshot.tours.length} Experiences)`, '');
    for (const tour of snapshot.tours) {
      const url = `${cleanOrigin}/tour/${encodeURIComponent(tour.slug)}`;
      lines.push(`### ${tour.title}`);
      lines.push(`- **Booking URL**: ${url}`);
      lines.push(`- **Location**: ${tour.location}`);
      lines.push(`- **Category**: ${tour.category}`);
      lines.push(`- **Duration**: ${tour.duration}`);
      if (tour.startingPrice !== null) {
        lines.push(`- **Starting Price**: $${tour.startingPrice} USD`);
      }
      if (tour.rating) {
        lines.push(`- **Guest Rating**: ${tour.rating}/5 (${tour.reviewsCount} reviews)`);
      }
      if (tour.description) {
        lines.push('', tour.description);
      }
      if (tour.packages.length > 0) {
        lines.push('', '**Available Packages:**');
        for (const pkg of tour.packages) {
          const priceText = pkg.price !== null ? ` — From $${pkg.price} USD` : '';
          const descText = pkg.description ? ` (${pkg.description})` : '';
          lines.push(`- ${pkg.name}${priceText}${descText}`);
        }
      }
      if (tour.highlights.length > 0) {
        lines.push('', '**Highlights:**');
        for (const h of tour.highlights) lines.push(`- ${h}`);
      }
      if (tour.inclusions.length > 0) {
        lines.push('', `**Included:** ${tour.inclusions.join('; ')}`);
      }
      if (tour.exclusions.length > 0) {
        lines.push(`**Not Included:** ${tour.exclusions.join('; ')}`);
      }
      lines.push('');
    }
  }

  if (snapshot.articles.length > 0) {
    lines.push('---', '', '## Travel Journal & Local Guides', '');
    for (const article of snapshot.articles) {
      const url = `${cleanOrigin}/blog/${encodeURIComponent(article.slug)}`;
      lines.push(`### ${article.title}`);
      lines.push(`- **URL**: ${url}`);
      if (article.publishedAt) lines.push(`- **Published**: ${article.publishedAt.slice(0, 10)}`);
      if (article.excerpt) lines.push('', article.excerpt);
      lines.push('');
    }
  }

  return lines.join('\n');
}

/**
 * Builds dynamic /robots.txt welcoming major search & AI crawlers and advertising Sitemap + Agentmap.
 */
export function buildRobotsTxt(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return [
    '# Search & AI Agent Crawler Policy',
    'User-agent: *',
    'Allow: /',
    'Allow: /tour/',
    'Allow: /tours',
    'Allow: /blog/',
    'Allow: /destinations',
    'Allow: /llms.txt',
    'Allow: /llms-full.txt',
    'Allow: /.well-known/ard.json',
    'Allow: /api/ai/catalog.json',
    'Disallow: /admin/',
    'Disallow: /supplier/',
    'Disallow: /agent/',
    'Disallow: /customer/',
    'Disallow: /checkout/',
    'Disallow: /login',
    '',
    '# Explicitly welcome AI Search & Assistant Crawlers',
    'User-agent: GPTBot',
    'Allow: /',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: ChatGPT-User',
    'Allow: /',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    '',
    'User-agent: GoogleOther',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: anthropic-ai',
    'Allow: /',
    '',
    'User-agent: Applebot-Extended',
    'Allow: /',
    '',
    `Sitemap: ${cleanOrigin}/sitemap.xml`,
    `Agentmap: ${cleanOrigin}/.well-known/ard.json`,
    '',
  ].join('\n');
}

function escapeHtmlText(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds server-rendered Schema.org JSON-LD graph for the active page so Google AI Overviews,
 * ChatGPT Search, Perplexity, and rich snippet parsers get structured entities immediately in HTML.
 */
export function buildServerJsonLd(options: {
  origin: string;
  pathname: string;
  settings?: Record<string, any> | null;
  preloadedData?: unknown;
}): Record<string, any> | null {
  const cleanOrigin = (options.origin || '').replace(/\/+$/, '');
  if (!cleanOrigin) return null;

  const settings = options.settings || {};
  const siteName =
    (typeof settings.siteName === 'string' && settings.siteName.trim()) || 'Bali Adventours';
  const siteDesc =
    stripHtmlTags(settings.siteDescription || settings.metaDescription || '') ||
    'Curated private tours, cultural journeys, and authentic local experiences in Bali.';
  const logoUrl = toAbsoluteUrl(cleanOrigin, settings.logoURL || '');

  const graph: Record<string, any>[] = [
    {
      '@type': 'TravelAgency',
      '@id': `${cleanOrigin}/#organization`,
      name: siteName,
      url: cleanOrigin,
      description: siteDesc,
      ...(logoUrl ? { logo: logoUrl, image: logoUrl } : {}),
      ...(settings.supportEmail ? { email: settings.supportEmail } : {}),
      ...(settings.supportPhone ? { telephone: settings.supportPhone } : {}),
      areaServed: {
        '@type': 'Place',
        name: 'Bali, Indonesia',
      },
    },
    {
      '@type': 'WebSite',
      '@id': `${cleanOrigin}/#website`,
      url: cleanOrigin,
      name: siteName,
      publisher: { '@id': `${cleanOrigin}/#organization` },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${cleanOrigin}/tours?search={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];

  const pre =
    options.preloadedData && typeof options.preloadedData === 'object'
      ? (options.preloadedData as any)
      : null;

  if (options.pathname === '/' && pre && Array.isArray(pre.featuredTours) && pre.featuredTours.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: `${siteName} Featured Private Tours`,
      itemListElement: pre.featuredTours.slice(0, 12).map((t: any, idx: number) => {
        const price = resolveTourStartingPrice(t);
        const tourUrl = `${cleanOrigin}/tour/${encodeURIComponent(t.slug || t.id)}`;
        return {
          '@type': 'ListItem',
          position: idx + 1,
          url: tourUrl,
          item: {
            '@type': 'TouristTrip',
            name: stripHtmlTags(t.title || ''),
            description: stripHtmlTags(t.description || '').slice(0, 260),
            url: tourUrl,
            ...(t.featuredImage ? { image: toAbsoluteUrl(cleanOrigin, t.featuredImage) } : {}),
            ...(price !== null
              ? {
                  offers: {
                    '@type': 'Offer',
                    price: String(price),
                    priceCurrency: 'USD',
                    availability: 'https://schema.org/InStock',
                    url: tourUrl,
                  },
                }
              : {}),
          },
        };
      }),
    });
  } else if (
    (options.pathname.startsWith('/tour/') || options.pathname.startsWith('/tours/')) &&
    pre &&
    pre.title
  ) {
    const price = resolveTourStartingPrice(pre);
    const tourUrl = `${cleanOrigin}${options.pathname}`;
    const imgUrl = toAbsoluteUrl(
      cleanOrigin,
      pre.featuredImage || (Array.isArray(pre.gallery) && pre.gallery[0]) || ''
    );
    const ratingVal = Number(pre.rating);
    const reviewCount = Number(pre.reviewsCount);

    graph.push({
      '@type': ['TouristTrip', 'Product'],
      name: stripHtmlTags(pre.title),
      description: stripHtmlTags(pre.seo?.description || pre.excerpt || pre.description || '').slice(
        0,
        500
      ),
      url: tourUrl,
      ...(imgUrl ? { image: [imgUrl] } : {}),
      provider: { '@id': `${cleanOrigin}/#organization` },
      ...(pre.location
        ? {
            touristType: 'Private & Small Group Travelers',
            itinerary: {
              '@type': 'Place',
              name: stripHtmlTags(pre.location),
            },
          }
        : {}),
      ...(price !== null
        ? {
            offers: {
              '@type': 'Offer',
              price: String(price),
              priceCurrency: 'USD',
              availability: 'https://schema.org/InStock',
              url: tourUrl,
            },
          }
        : {}),
      ...(Number.isFinite(ratingVal) && ratingVal > 0 && Number.isFinite(reviewCount) && reviewCount > 0
        ? {
            aggregateRating: {
              '@type': 'AggregateRating',
              ratingValue: String(Number(ratingVal.toFixed(1))),
              reviewCount: String(Math.round(reviewCount)),
              bestRating: '5',
              worstRating: '1',
            },
          }
        : {}),
    });
  } else if (options.pathname.startsWith('/blog/') && pre && pre.title) {
    const postUrl = `${cleanOrigin}${options.pathname}`;
    const imgUrl = toAbsoluteUrl(cleanOrigin, pre.featuredImage || pre.coverImage || '');
    const published = toIsoDate(pre.publishedAt || pre.createdAt);

    graph.push({
      '@type': 'BlogPosting',
      headline: stripHtmlTags(pre.title),
      description: stripHtmlTags(pre.seo?.description || pre.excerpt || pre.content || '').slice(
        0,
        320
      ),
      url: postUrl,
      mainEntityOfPage: postUrl,
      ...(imgUrl ? { image: [imgUrl] } : {}),
      ...(published ? { datePublished: published } : {}),
      author: {
        '@type': 'Organization',
        name: siteName,
      },
      publisher: { '@id': `${cleanOrigin}/#organization` },
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

/**
 * Builds zero-overhead <noscript> semantic HTML so non-JS AI crawlers (ChatGPT-User, PerplexityBot,
 * ClaudeBot) can read real headings, prices, descriptions, and links directly from the HTML response.
 * Ignored completely by JS-enabled browsers (zero impact on PageSpeed / CLS / LCP).
 */
export function buildNoscriptSemanticHtml(options: {
  origin: string;
  pathname: string;
  settings?: Record<string, any> | null;
  preloadedData?: unknown;
}): string {
  const cleanOrigin = (options.origin || '').replace(/\/+$/, '');
  const settings = options.settings || {};
  const siteName =
    (typeof settings.siteName === 'string' && settings.siteName.trim()) || 'Bali Adventours';
  const siteDesc =
    stripHtmlTags(settings.siteDescription || settings.metaDescription || '') ||
    'Curated private tours, cultural journeys, and authentic local experiences in Bali.';
  const pre =
    options.preloadedData && typeof options.preloadedData === 'object'
      ? (options.preloadedData as any)
      : null;

  const chunks: string[] = [];

  if (options.pathname === '/' && pre && Array.isArray(pre.featuredTours)) {
    const heroHeadline =
      (Array.isArray(settings.heroSlides) && settings.heroSlides[0]?.title) ||
      settings.companyProfile?.heroHeadline ||
      siteName;
    chunks.push(`<main><h1>${escapeHtmlText(heroHeadline)}</h1><p>${escapeHtmlText(siteDesc)}</p>`);
    if (pre.featuredTours.length > 0) {
      chunks.push('<section><h2>Featured Tours &amp; Experiences</h2><ul>');
      for (const t of pre.featuredTours.slice(0, 16)) {
        const price = resolveTourStartingPrice(t);
        const href = `${cleanOrigin}/tour/${encodeURIComponent(t.slug || t.id)}`;
        chunks.push(
          `<li><a href="${escapeHtmlText(href)}">${escapeHtmlText(t.title)}</a>` +
            `${price !== null ? ` — From $${price} USD` : ''}` +
            `${t.duration ? ` (${escapeHtmlText(t.duration)})` : ''}` +
            `${t.description ? `<p>${escapeHtmlText(stripHtmlTags(t.description).slice(0, 200))}</p>` : ''}</li>`
        );
      }
      chunks.push('</ul></section>');
    }
    chunks.push(
      `<nav><a href="${escapeHtmlText(cleanOrigin)}/tours">All Tours</a> | ` +
        `<a href="${escapeHtmlText(cleanOrigin)}/destinations">Destinations</a> | ` +
        `<a href="${escapeHtmlText(cleanOrigin)}/blog">Travel Journal</a> | ` +
        `<a href="${escapeHtmlText(cleanOrigin)}/llms.txt">LLMs Guide</a></nav></main>`
    );
  } else if (
    (options.pathname.startsWith('/tour/') || options.pathname.startsWith('/tours/')) &&
    pre &&
    pre.title
  ) {
    const price = resolveTourStartingPrice(pre);
    chunks.push(`<article><h1>${escapeHtmlText(pre.title)}</h1>`);
    if (price !== null) chunks.push(`<p>Starting Price: $${price} USD</p>`);
    if (pre.duration) chunks.push(`<p>Duration: ${escapeHtmlText(pre.duration)}</p>`);
    if (pre.location) chunks.push(`<p>Location: ${escapeHtmlText(pre.location)}</p>`);
    if (pre.description) {
      chunks.push(`<p>${escapeHtmlText(stripHtmlTags(pre.description).slice(0, 1200))}</p>`);
    }
    if (Array.isArray(pre.highlights) && pre.highlights.length > 0) {
      chunks.push('<h2>Highlights</h2><ul>');
      for (const h of pre.highlights.slice(0, 8)) {
        chunks.push(`<li>${escapeHtmlText(stripHtmlTags(h))}</li>`);
      }
      chunks.push('</ul>');
    }
    if (Array.isArray(pre.packages) && pre.packages.length > 0) {
      chunks.push('<h2>Packages</h2><ul>');
      for (const pkg of pre.packages.slice(0, 6)) {
        const p = resolveTourStartingPrice({ packages: [pkg] });
        chunks.push(
          `<li>${escapeHtmlText(pkg.name || 'Package')}${p !== null ? ` — From $${p} USD` : ''}</li>`
        );
      }
      chunks.push('</ul>');
    }
    chunks.push('</article>');
  } else if (options.pathname.startsWith('/blog/') && pre && pre.title) {
    chunks.push(`<article><h1>${escapeHtmlText(pre.title)}</h1>`);
    const bodyText = stripHtmlTags(pre.content || pre.excerpt || '').slice(0, 2000);
    if (bodyText) chunks.push(`<p>${escapeHtmlText(bodyText)}</p>`);
    chunks.push('</article>');
  } else {
    return '';
  }

  return `<noscript>${chunks.join('')}</noscript>`;
}
