import {
  getDesignPresetById,
  darkenHex,
  ensureAccessibleTextColor,
  resolveFontStack,
  type DesignPresetId,
} from '../lib/designPresets';
import { isDarkHexColor } from '../lib/menuDefaults';
import { TtlCache } from './productionGuards';
import { buildNoscriptSemanticHtml, buildServerJsonLd } from './agentDiscovery';

/**
 * Shared server/edge HTML bootstrap injector (zero Node-only imports).
 * Embeds the live site theme CSS variables, final Google Fonts, settings JSON,
 * and initial page data straight into the initial HTML response so visitors
 * land directly on the final style & content with zero flash of default presets.
 */

export const SETTINGS_BOOTSTRAP_CACHE = new TtlCache<Record<string, any>>(4);
export const HOME_BOOTSTRAP_CACHE = new TtlCache<{
  featuredTours: any[];
  categories: any[];
}>(4);

const SENSITIVE_KEY_PATTERN = /(secret|apikey|api_key|password|privatekey|private_key|token)/i;

export function safeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value ?? null)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isSafePreloadUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/api/media/') ||
    trimmed.startsWith('/assets/')
  );
}

function sanitizeValueRecursive(val: unknown, depth = 0): unknown {
  if (depth > 8 || val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeValueRecursive(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) continue;
      out[k] = sanitizeValueRecursive(v, depth + 1);
    }
    return out;
  }
  return val;
}

export function sanitizePublicSettings(raw: unknown): Record<string, any> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return sanitizeValueRecursive(raw, 0) as Record<string, any>;
}

export function pruneTourForBootstrap(t: any): Record<string, any> | null {
  if (!t || typeof t !== 'object') return null;
  return {
    id: t.id,
    slug: t.slug || '',
    title: t.title || '',
    description: typeof t.description === 'string' ? t.description.slice(0, 320) : '',
    duration: t.duration || '',
    regularPrice: t.regularPrice ?? 0,
    discountPrice: t.discountPrice ?? null,
    startingPrice: t.startingPrice ?? null,
    bookingModel: t.bookingModel || undefined,
    pricingType: t.pricingType || undefined,
    packages: Array.isArray(t.packages)
      ? t.packages.slice(0, 4).map((p: any) => ({
          id: p?.id,
          name: p?.name,
          price: p?.price,
          regularPrice: p?.regularPrice,
          discountPrice: p?.discountPrice,
          pricingTiers: Array.isArray(p?.pricingTiers) ? p.pricingTiers.slice(0, 8) : undefined,
        }))
      : undefined,
    featuredImage: t.featuredImage || '',
    gallery: Array.isArray(t.gallery) && t.gallery.length > 0 ? t.gallery.slice(0, 2) : [],
    labelIds: Array.isArray(t.labelIds) ? t.labelIds : undefined,
    imageLabelId: t.imageLabelId || null,
    belowTitleLabelId: t.belowTitleLabelId || null,
    priceLabelId: t.priceLabelId || null,
    categoryId: t.categoryId || '',
    category: t.category || '',
    categories: Array.isArray(t.categories) ? t.categories : undefined,
    categoryIds: Array.isArray(t.categoryIds) ? t.categoryIds : undefined,
    tourTypeId: t.tourTypeId || '',
    tourFormat: t.tourFormat || undefined,
    tourType: t.tourType || '',
    tourTypeIds: Array.isArray(t.tourTypeIds) ? t.tourTypeIds : undefined,
    locationId: t.locationId || '',
    locationZone: t.locationZone || '',
    location: t.location || '',
    highlights: Array.isArray(t.highlights) ? t.highlights.slice(0, 5) : undefined,
    rating: t.rating ?? null,
    reviewsCount: t.reviewsCount ?? null,
    status: t.status || null,
    isFeatured: t.isFeatured ?? undefined,
    isPopular: t.isPopular ?? undefined,
    createdAt: t.createdAt || null,
  };
}

interface ResolvedCssTokens {
  primaryColor: string;
  primaryHoverColor: string;
  primaryTextColor: string;
  secondaryColor: string;
  backgroundColor: string;
  surfaceColor: string;
  cardColor: string;
  borderColor: string;
  inkColor: string;
  mutedColor: string;
  navBgColor: string;
  navTextColor: string;
  cardRadius: string;
  buttonRadius: string;
  headingFont: string;
  bodyFont: string;
}

function resolveRadiusToken(
  override: string | undefined,
  fallback: string,
  map: Record<string, string>
): string {
  if (!override || override === 'default') return fallback;
  return map[override] || fallback;
}

function resolveTokensForViewport(data: Record<string, any>, isMobile: boolean): ResolvedCssTokens {
  const hasSeparateMobile =
    isMobile &&
    Boolean(data?.mobileDesignPreset && data.mobileDesignPreset !== 'same-as-desktop');

  const presetId: DesignPresetId = hasSeparateMobile
    ? (data.mobileDesignPreset as DesignPresetId)
    : ((data?.designPreset || 'default') as DesignPresetId);
  const preset = getDesignPresetById(presetId);

  const rawPrimary = hasSeparateMobile ? data?.mobilePrimaryColor : data?.primaryColor;
  const rawSecondary = hasSeparateMobile ? data?.mobileSecondaryColor : data?.secondaryColor;
  const rawBg = hasSeparateMobile ? data?.mobileBackgroundColor : data?.backgroundColor;
  const rawSurface = hasSeparateMobile ? data?.mobileSurfaceColor : data?.surfaceColor;
  const rawInk = hasSeparateMobile ? data?.mobileTextColor : data?.textColor;
  const rawNavBg = hasSeparateMobile ? data?.mobileNavBgColor : data?.navBgColor;
  const rawNavText = hasSeparateMobile ? data?.mobileNavTextColor : data?.navTextColor;
  const rawHeadingFont = hasSeparateMobile ? data?.mobileHeadingFont : data?.headingFont;
  const rawBodyFont = hasSeparateMobile ? data?.mobileBodyFont : data?.bodyFont;
  const rawButtonRadius = hasSeparateMobile ? data?.mobileButtonRadius : data?.buttonRadius;
  const rawCardRadius = hasSeparateMobile ? data?.mobileCardRadius : data?.cardRadius;

  const primaryColor = rawPrimary || preset.colors.primary;
  const primaryHoverColor =
    primaryColor.toLowerCase() === preset.colors.primary.toLowerCase()
      ? preset.colors.primaryHover
      : darkenHex(primaryColor, 12);
  const secondaryColor = rawSecondary || preset.colors.secondary;
  const backgroundColor = rawBg || preset.colors.background;
  const surfaceColor = rawSurface || preset.colors.surface;
  const inkColor = rawInk || preset.colors.ink;
  const headingFont = rawHeadingFont || preset.fonts.heading;
  const bodyFont = rawBodyFont || preset.fonts.body;

  const defaultNavBg = preset.isDark ? '#16181D' : backgroundColor;
  const navBgColor = (typeof rawNavBg === 'string' && rawNavBg.trim()) || defaultNavBg;
  const isNavDark = isDarkHexColor(navBgColor);
  const navTextColor =
    (typeof rawNavText === 'string' && rawNavText.trim()) || (isNavDark ? '#FAF7F2' : inkColor);

  const cardRadius = resolveRadiusToken(rawCardRadius, preset.shape.cardRadius, {
    soft: '10px',
    modern: '8px',
    crisp: '4px',
  });
  const buttonRadius = resolveRadiusToken(rawButtonRadius, preset.shape.buttonRadius, {
    pill: '10px',
    rounded: '8px',
    sharp: '4px',
  });

  const primaryTextColor = ensureAccessibleTextColor(primaryColor, backgroundColor, 4.65);
  const mutedOnBg = ensureAccessibleTextColor(preset.colors.muted, backgroundColor, 4.65);
  const mutedColor = ensureAccessibleTextColor(mutedOnBg, surfaceColor, 4.65);

  return {
    primaryColor,
    primaryHoverColor,
    primaryTextColor,
    secondaryColor,
    backgroundColor,
    surfaceColor,
    cardColor: preset.colors.card,
    borderColor: preset.colors.border,
    inkColor,
    mutedColor,
    navBgColor,
    navTextColor,
    cardRadius,
    buttonRadius,
    headingFont,
    bodyFont,
  };
}

function safeCssColor(value: string, fallback: string): string {
  const trimmed = String(value || '').trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function safeCssRadius(value: string, fallback: string): string {
  const trimmed = String(value || '').trim();
  return /^\d{1,3}(?:\.\d+)?(px|rem|em|%)$/.test(trimmed) ? trimmed : fallback;
}

function safeCssFontStack(value: string, fallback: string): string {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.length > 200) return fallback;
  return /^[a-zA-Z0-9\s,'"-]+$/.test(trimmed) ? trimmed : fallback;
}

function cssVarsBlock(tokens: ResolvedCssTokens): string {
  return [
    `--background:${safeCssColor(tokens.backgroundColor, '#ffffff')}`,
    `--surface:${safeCssColor(tokens.surfaceColor, '#f8fafc')}`,
    `--ink-color:${safeCssColor(tokens.inkColor, '#0f172a')}`,
    `--primary-color:${safeCssColor(tokens.primaryColor, '#0f766e')}`,
    `--secondary-color:${safeCssColor(tokens.secondaryColor, '#b45309')}`,
    `--theme-primary:${safeCssColor(tokens.primaryColor, '#0f766e')}`,
    `--theme-primary-hover:${safeCssColor(tokens.primaryHoverColor, '#0d5e58')}`,
    `--theme-primary-text:${safeCssColor(tokens.primaryTextColor, '#0f766e')}`,
    `--theme-secondary:${safeCssColor(tokens.secondaryColor, '#b45309')}`,
    `--theme-bg:${safeCssColor(tokens.backgroundColor, '#ffffff')}`,
    `--theme-surface:${safeCssColor(tokens.surfaceColor, '#f8fafc')}`,
    `--theme-card:${safeCssColor(tokens.cardColor, '#ffffff')}`,
    `--theme-border:${safeCssColor(tokens.borderColor, '#e2e8f0')}`,
    `--theme-ink:${safeCssColor(tokens.inkColor, '#0f172a')}`,
    `--theme-muted:${safeCssColor(tokens.mutedColor, '#475569')}`,
    `--theme-nav-bg:${safeCssColor(tokens.navBgColor, '#ffffff')}`,
    `--theme-nav-text:${safeCssColor(tokens.navTextColor, '#0f172a')}`,
    `--theme-card-radius:${safeCssRadius(tokens.cardRadius, '10px')}`,
    `--theme-btn-radius:${safeCssRadius(tokens.buttonRadius, '8px')}`,
    `--font-heading:${safeCssFontStack(resolveFontStack(tokens.headingFont, 'serif'), 'Georgia, serif')}`,
    `--font-body:${safeCssFontStack(resolveFontStack(tokens.bodyFont, 'sans'), 'system-ui, sans-serif')}`,
  ].join(';');
}

export interface BootstrapHeadResult {
  earlyHeadHtml: string;
  headHtml: string;
  hasCustomFontLink: boolean;
}

function extractOrigin(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveLcpHeroImageUrl(
  safeSettings: Record<string, any> | null,
  preloadedData: unknown
): string | null {
  const pre = preloadedData && typeof preloadedData === 'object' ? (preloadedData as any) : null;

  // Single tour or blog detail route: hero image is the document's featured image
  if (pre && !Array.isArray(pre.featuredTours)) {
    const docHero = pre.featuredImage || (Array.isArray(pre.gallery) ? pre.gallery[0] : '');
    if (isSafePreloadUrl(docHero)) return docHero.trim();
  }

  // Homepage route: prioritize configured hero slides -> legacy hero images -> first featured tour
  if (safeSettings) {
    const firstSlideImg =
      (Array.isArray(safeSettings.heroSlides) &&
        safeSettings.heroSlides.find((s: any) => isSafePreloadUrl(s?.image || s?.imageUrl))) ||
      null;
    if (firstSlideImg) {
      const candidate = (firstSlideImg.image || firstSlideImg.imageUrl).trim();
      if (isSafePreloadUrl(candidate)) return candidate;
    }

    if (Array.isArray(safeSettings.heroImages)) {
      const legacyImg = safeSettings.heroImages.find(
        (img: unknown) =>
          isSafePreloadUrl(img) &&
          !String(img).includes('ibb.co') &&
          !String(img).includes('unsplash.com') &&
          !String(img).includes('picsum.photos')
      );
      if (legacyImg) return String(legacyImg).trim();
    }

    if (isSafePreloadUrl(safeSettings.heroImage)) {
      return safeSettings.heroImage.trim();
    }
  }

  // Fallback to first featured tour's image when hero slides are empty (matches ThemedHomeLayouts)
  if (pre && Array.isArray(pre.featuredTours) && pre.featuredTours.length > 0) {
    const firstTour = pre.featuredTours[0];
    const tourImg =
      firstTour?.featuredImage || (Array.isArray(firstTour?.gallery) ? firstTour.gallery[0] : '');
    if (isSafePreloadUrl(tourImg)) return tourImg.trim();
  }

  return null;
}

export function buildBootstrapHeadMarkup(options: {
  settings?: Record<string, any> | null;
  preloadedData?: unknown;
  convexUrl?: string;
  origin?: string;
  pathname?: string;
}): BootstrapHeadResult {
  const safeSettings = sanitizePublicSettings(options.settings);
  const earlyParts: string[] = [];
  const parts: string[] = [];
  let hasCustomFontLink = false;

  // 1. Preconnect to Convex backend early (saves ~200-300ms TLS handshake on mobile)
  const convexOrigin = extractOrigin(options.convexUrl);
  if (convexOrigin) {
    earlyParts.push(`<link rel="preconnect" href="${escapeAttr(convexOrigin)}" crossorigin />`);
    earlyParts.push(`<link rel="dns-prefetch" href="${escapeAttr(convexOrigin)}" />`);
  }

  // 2. Preload ONLY the primary LCP hero image with fetchpriority="high" (never compete with logo)
  const lcpImageUrl = resolveLcpHeroImageUrl(safeSettings, options.preloadedData);
  if (lcpImageUrl) {
    earlyParts.push(
      `<link rel="preload" as="image" href="${escapeAttr(lcpImageUrl)}" fetchpriority="high" />`
    );
  }

  // 3. Canonical URL & Server-rendered Schema.org JSON-LD for Google AI / ChatGPT / Perplexity
  const cleanOrigin = (options.origin || '').replace(/\/+$/, '');
  if (cleanOrigin) {
    const cleanPath = options.pathname && options.pathname.startsWith('/') ? options.pathname : '/';
    const canonicalUrl = `${cleanOrigin}${cleanPath === '/' ? '/' : cleanPath.replace(/\/+$/, '')}`;
    parts.push(`<link rel="canonical" href="${escapeAttr(canonicalUrl)}" />`);

    const jsonLd = buildServerJsonLd({
      origin: cleanOrigin,
      pathname: cleanPath,
      settings: safeSettings,
      preloadedData: options.preloadedData,
    });
    if (jsonLd) {
      parts.push(
        `<script id="ssr-jsonld" type="application/ld+json">${safeJsonForHtmlScript(jsonLd)}</script>`
      );
    }
  }

  if (safeSettings) {
    const desktopTokens = resolveTokensForViewport(safeSettings, false);
    const hasSeparateMobile = Boolean(
      safeSettings.mobileDesignPreset && safeSettings.mobileDesignPreset !== 'same-as-desktop'
    );
    const mobileTokens = hasSeparateMobile ? resolveTokensForViewport(safeSettings, true) : null;

    const cssRules = [
      `:root{${cssVarsBlock(desktopTokens)}}`,
      mobileTokens ? `@media (max-width:767px){:root{${cssVarsBlock(mobileTokens)}}}` : '',
    ]
      .filter(Boolean)
      .join('');
    earlyParts.push(`<style id="ssr-theme-vars">${cssRules}</style>`);

    // Build final Google Fonts link as non-render-blocking stylesheet
    const fontFamilies: string[] = [];
    const seen = new Set<string>();
    const addFont = (fontName?: string) => {
      if (!fontName || fontName === 'System Apple' || seen.has(fontName)) return;
      seen.add(fontName);
      fontFamilies.push(`family=${encodeURIComponent(fontName.trim()).replace(/%20/g, '+')}:wght@400;500;600;700`);
    };
    addFont(desktopTokens.headingFont);
    addFont(desktopTokens.bodyFont);
    if (mobileTokens) {
      addFont(mobileTokens.headingFont);
      addFont(mobileTokens.bodyFont);
    }

    if (fontFamilies.length > 0) {
      const fontHref = escapeAttr(
        `https://fonts.googleapis.com/css2?${fontFamilies.join('&')}&display=swap`
      );
      parts.push(`<link id="google-fonts-link" rel="stylesheet" href="${fontHref}" />`);
      hasCustomFontLink = true;
    }

    // Embed favicon immediately if already a direct URL
    if (isSafePreloadUrl(safeSettings.faviconURL)) {
      parts.push(`<link rel="icon" href="${escapeAttr(safeSettings.faviconURL.trim())}" />`);
    }

    // Embed settings JSON for synchronous React mount (hydrated by external /theme-init.js)
    parts.push(
      `<script id="initial-settings" type="application/json">${safeJsonForHtmlScript(safeSettings)}</script>`
    );
  }

  if (options.preloadedData !== undefined && options.preloadedData !== null) {
    parts.push(
      `<script id="preloaded-data" type="application/json">${safeJsonForHtmlScript(options.preloadedData)}</script>`
    );
  }

  return {
    earlyHeadHtml: earlyParts.length > 0 ? `\n    ${earlyParts.join('\n    ')}` : '',
    headHtml: parts.length > 0 ? `\n    ${parts.join('\n    ')}` : '',
    hasCustomFontLink,
  };
}

/**
 * Injects bootstrap markup into HTML <head>. Places preconnect, LCP image preload,
 * and theme CSS variables high in <head> for immediate browser preload-scanner discovery,
 * replaces the static fallback Google Fonts link with the site's actual non-blocking fonts,
 * and appends a zero-cost <noscript> semantic snapshot for non-JS AI crawlers.
 */
export function injectBootstrapIntoHtml(
  html: string,
  options: {
    settings?: Record<string, any> | null;
    preloadedData?: unknown;
    convexUrl?: string;
    origin?: string;
    pathname?: string;
  }
): string {
  const { earlyHeadHtml, headHtml, hasCustomFontLink } = buildBootstrapHeadMarkup(options);
  const noscriptHtml =
    options.origin && options.pathname
      ? buildNoscriptSemanticHtml({
          origin: options.origin,
          pathname: options.pathname,
          settings: sanitizePublicSettings(options.settings),
          preloadedData: options.preloadedData,
        })
      : '';

  if (!earlyHeadHtml && !headHtml && !noscriptHtml) return html;

  let nextHtml = html;
  if (hasCustomFontLink) {
    nextHtml = nextHtml.replace(
      /<noscript>\s*<link[^>]+href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*"[^>]*\/?>\s*<\/noscript>\s*/gi,
      ''
    );
    nextHtml = nextHtml.replace(
      /<link[^>]+href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*"[^>]*\/?>\s*/gi,
      ''
    );
  }

  if (earlyHeadHtml) {
    const viewportRegex = /(<meta\s+name="viewport"[^>]*\/?>)/i;
    if (viewportRegex.test(nextHtml)) {
      nextHtml = nextHtml.replace(viewportRegex, (match) => `${match}${earlyHeadHtml}`);
    } else {
      nextHtml = nextHtml.replace('<head>', () => `<head>${earlyHeadHtml}`);
    }
  }

  if (headHtml) {
    nextHtml = nextHtml.replace('</head>', () => `${headHtml}\n  </head>`);
  }

  if (noscriptHtml) {
    nextHtml = nextHtml.replace('</body>', () => `    ${noscriptHtml}\n  </body>`);
  }

  return nextHtml;
}
