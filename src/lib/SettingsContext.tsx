import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, collection, query, orderBy, db, isQuotaExceededError } from './convexDb';
import { SiteSettings, TourLabel, CompanyProfile, HomePageHeadings, FrontPageSectionCopy } from '../types';
import { resolveFirebaseMediaUrl } from './r2Media';
import {
  DESIGN_PRESETS,
  DesignPreset,
  DesignPresetId,
  HeroStyleId,
  SearchBarStyleId,
  getDesignPresetById,
  resolveFontStack,
  darkenHex,
  ensureAccessibleTextColor,
} from './designPresets';
import {
  DEFAULT_BRAND_DESCRIPTION,
  DEFAULT_BRAND_EMAIL,
  DEFAULT_BRAND_NAME,
  DEFAULT_BRAND_TAGLINE,
} from './brandDefaults';
import { defaultMenuConfig, isDarkHexColor, normalizeMenuConfig } from './menuDefaults';
import { resolveAbsoluteAssetUrl, resolveHomeTitle, resolveRouteSeo } from '../services/seoResolver';

export interface ResolvedViewportTheme {
  isMobile: boolean;
  isUsingMobileOverride: boolean;
  presetId: DesignPresetId;
  preset: DesignPreset;
  heroStyle: HeroStyleId;
  searchBarStyle: SearchBarStyleId;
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
  hasCustomNavColor: boolean;
  isNavDark: boolean;
  headingFont: string;
  bodyFont: string;
  buttonRadius: string;
  cardRadius: string;
  hasCustomColors: boolean;
  hasCustomFonts: boolean;
  hasCustomShape: boolean;
}

interface SettingsContextType {
  settings: SiteSettings | null;
  labels: TourLabel[];
  loading: boolean;
  hydrated: boolean;
  isMobileViewport: boolean;
  activePresetId: DesignPresetId;
  activePreset: DesignPreset;
  resolvedTheme: ResolvedViewportTheme;
}

export const defaultCompanyProfile: CompanyProfile = {
  tagline: DEFAULT_BRAND_TAGLINE,
  legalName: `${DEFAULT_BRAND_NAME} Travel & Experiences`,
  licenseNumber: '',
  foundedYear: String(new Date().getFullYear()),
  shortBio:
    `${DEFAULT_BRAND_NAME} connects travelers with trusted local hosts, handcrafted private itineraries, and transparent group pricing.`,
  heroHeadline: 'Discover Unforgettable Local Journeys',
  heroSubheadline:
    'Handcrafted private tours, cultural immersions, and curated experiences led by trusted local specialists.',
  storyTitle: 'Rooted in Authentic Local Hospitality',
  storyContent:
    `Every journey on ${DEFAULT_BRAND_NAME} is designed with local guides who know their destination beyond the main roads. We focus on thoughtful pacing, transparent pricing, and personal care from pickup to drop-off.`,
  aboutStoryTitle: 'Rooted in Authentic Local Hospitality',
  aboutStory:
    `Every journey on ${DEFAULT_BRAND_NAME} is designed with local guides who know their destination beyond the main roads. We focus on thoughtful pacing, transparent pricing, and personal care from pickup to drop-off.`,
  aboutHeroImage: '',
  mission:
    'To make authentic, locally guided travel effortless to discover and book with complete transparency in every package and itinerary.',
  vision:
    'To be a trusted travel platform celebrating local heritage, sustainable tourism, and craft hospitality.',
  operatingHours: 'Daily, 08:00 – 20:00 (Local Time)',
  mapEmbedUrl: '',
  stats: [
    { value: '100%', label: 'Private Local Hosts' },
    { value: '24/7', label: 'Concierge Support' },
    { value: 'Direct', label: 'Transparent Tier Pricing' },
  ],
  values: [
    {
      title: 'Authentic Local Expertise',
      description: 'Every route and itinerary is shaped by experienced local guides who share real cultural context.',
    },
    {
      title: 'Transparent Package Clarity',
      description: 'Clear inclusions, exclusions, visual itineraries, and tiered group rates before you book.',
    },
    {
      title: 'Thoughtful Travel Care',
      description: 'Responsible partnerships supporting local drivers, communities, and conservation efforts.',
    },
  ],
};

export const defaultHomePageHeadings: HomePageHeadings = {
  featuredTours: {
    eyebrow: 'Curated Collection',
    heading: 'Signature Experiences',
    subheading:
      'Private guides, transparent tiered package rates, and thoughtful local pacing.',
    ctaLabel: 'View All Experiences',
  },
  guestFavorites: {
    eyebrow: 'Highest Rated',
    heading: 'Guest Favorites',
    subheading: 'Most consistently praised journeys by travelers.',
  },
  values: {
    eyebrow: 'Why Travel With {{siteName}}',
    heading: '',
    subheading: '',
  },
  reviews: {
    eyebrow: 'Verified Travelers',
    heading: 'Words From Our Guests',
    subheading: '',
  },
  journal: {
    eyebrow: 'Travel Journal',
    heading: 'Stories & Local Guides',
    subheading: '',
    ctaLabel: 'Read All Articles',
  },
  spotlight: {
    eyebrow: 'Spotlight',
    heading: 'Designed for effortless days.',
    subheading: '',
  },
};

export function interpolateSiteName(text: string | undefined, siteName: string): string {
  if (!text) return '';
  return text.replace(/\{\{\s*siteName\s*\}\}/gi, siteName || DEFAULT_BRAND_NAME);
}

export const defaultSettings: SiteSettings = {
  siteName: DEFAULT_BRAND_NAME,
  siteDescription: DEFAULT_BRAND_DESCRIPTION,
  siteKeywords: 'private tours, local guides, curated travel, day trips, cultural experiences',
  supportEmail: DEFAULT_BRAND_EMAIL,
  supportPhone: '+1 (555) 010-2000',
  whatsappNumber: '+15550102000',
  logoURL: '',
  emailLogoURL: '',
  emailLogoSourceURL: '',
  faviconURL: '',
  heroImage: '',
  heroImages: [],
  heroSlides: [],
  officeAddress: '123 Main Street, City, Country',
  designPreset: 'default',
  mobileDesignPreset: 'same-as-desktop',
  heroStyle: 'preset',
  searchBarStyle: 'preset',
  mobileHeroStyle: 'preset',
  mobileSearchBarStyle: 'preset',
  primaryColor: '#B86B1E',
  secondaryColor: '#163326',
  backgroundColor: '#FAF7F2',
  surfaceColor: '#F3EDE2',
  textColor: '#15231C',
  bodyFont: 'Plus Jakarta Sans',
  headingFont: 'Fraunces',
  buttonRadius: 'default',
  cardRadius: 'default',
  currency: 'USD',
  homeTitleFormat: '{{siteName}} — Curated Private Tours & Local Experiences',
  pageTitleFormat: '{{title}} | {{siteName}}',
  tourTitleFormat: '{{title}} | {{siteName}}',
  blogTitleFormat: '{{title}} — {{siteName}}',
  companyProfile: defaultCompanyProfile,
  homePageHeadings: defaultHomePageHeadings,
  homeFilterMode: 'category',
  menuConfig: defaultMenuConfig,
  navBgColor: '',
  navTextColor: '',
};

function resolveRadiusToken(
  override: string | undefined,
  fallback: string,
  map: Record<string, string>
): string {
  if (!override || override === 'default') return fallback;
  return map[override] || fallback;
}

export function resolveViewportTheme(
  data: SiteSettings | null | undefined,
  isMobile: boolean
): ResolvedViewportTheme {
  const hasSeparateMobile =
    isMobile &&
    Boolean(data?.mobileDesignPreset && data.mobileDesignPreset !== 'same-as-desktop');

  const presetId: DesignPresetId = hasSeparateMobile
    ? (data!.mobileDesignPreset as DesignPresetId)
    : (data?.designPreset || 'default');
  const preset = getDesignPresetById(presetId);

  const heroStyle: HeroStyleId = isMobile
    ? data?.mobileHeroStyle && data.mobileHeroStyle !== 'preset'
      ? data.mobileHeroStyle
      : hasSeparateMobile
      ? 'preset'
      : data?.heroStyle || 'preset'
    : data?.heroStyle || 'preset';

  const searchBarStyle: SearchBarStyleId = isMobile
    ? data?.mobileSearchBarStyle && data.mobileSearchBarStyle !== 'preset'
      ? data.mobileSearchBarStyle
      : hasSeparateMobile
      ? 'preset'
      : data?.searchBarStyle || 'preset'
    : data?.searchBarStyle || 'preset';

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
  const hasCustomNavColor = Boolean((rawNavBg && rawNavBg.trim()) || (rawNavText && rawNavText.trim()));
  const navBgColor = (rawNavBg && rawNavBg.trim()) || defaultNavBg;
  const isNavDark = isDarkHexColor(navBgColor);
  const navTextColor =
    (rawNavText && rawNavText.trim()) || (isNavDark ? '#FAF7F2' : inkColor);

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

  const basePreset = DESIGN_PRESETS[0];
  const hasCustomColors =
    primaryColor.toLowerCase() !== basePreset.colors.primary.toLowerCase() ||
    secondaryColor.toLowerCase() !== basePreset.colors.secondary.toLowerCase() ||
    backgroundColor.toLowerCase() !== basePreset.colors.background.toLowerCase() ||
    surfaceColor.toLowerCase() !== basePreset.colors.surface.toLowerCase() ||
    hasCustomNavColor;

  const hasCustomFonts =
    headingFont !== basePreset.fonts.heading || bodyFont !== basePreset.fonts.body;

  const hasCustomShape = Boolean(
    (rawButtonRadius && rawButtonRadius !== 'default') ||
      (rawCardRadius && rawCardRadius !== 'default')
  );

  const primaryTextColor = ensureAccessibleTextColor(primaryColor, backgroundColor, 4.65);
  const mutedOnBg = ensureAccessibleTextColor(preset.colors.muted, backgroundColor, 4.65);
  const mutedColor = ensureAccessibleTextColor(mutedOnBg, surfaceColor, 4.65);

  return {
    isMobile,
    isUsingMobileOverride: hasSeparateMobile,
    presetId,
    preset,
    heroStyle,
    searchBarStyle,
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
    hasCustomNavColor,
    isNavDark,
    headingFont,
    bodyFont,
    buttonRadius,
    cardRadius,
    hasCustomColors,
    hasCustomFonts,
    hasCustomShape,
  };
}

const initialResolvedTheme = resolveViewportTheme(defaultSettings, false);

const SettingsContext = createContext<SettingsContextType>({
  settings: defaultSettings,
  labels: [],
  loading: true,
  hydrated: false,
  isMobileViewport: false,
  activePresetId: initialResolvedTheme.presetId,
  activePreset: initialResolvedTheme.preset,
  resolvedTheme: initialResolvedTheme,
});

export const useSettings = () => useContext(SettingsContext);

function mergeSettings(raw?: Partial<SiteSettings> | null): SiteSettings {
  if (!raw) return defaultSettings;
  const normalizedSiteName =
    typeof raw.siteName === 'string' && raw.siteName.trim()
      ? raw.siteName.trim()
      : defaultSettings.siteName;

  const rawCompany: Partial<CompanyProfile> = raw.companyProfile || {};
  const resolvedStoryTitle = rawCompany.aboutStoryTitle || rawCompany.storyTitle || defaultCompanyProfile.storyTitle;
  const resolvedStoryContent = rawCompany.aboutStory || rawCompany.storyContent || defaultCompanyProfile.storyContent;

  const normalizedSlides = Array.isArray(raw.heroSlides)
    ? raw.heroSlides.map((sl) => {
        const img = sl.image || sl.imageUrl || '';
        return { ...sl, image: img, imageUrl: img };
      })
    : [];

  const rawHeadings: Partial<HomePageHeadings> = raw.homePageHeadings || {};
  const mergedHeadings: HomePageHeadings = {
    featuredTours: {
      ...defaultHomePageHeadings.featuredTours,
      ...(rawHeadings.featuredTours || {}),
    },
    guestFavorites: {
      ...defaultHomePageHeadings.guestFavorites,
      ...(rawHeadings.guestFavorites || {}),
    },
    values: {
      ...defaultHomePageHeadings.values,
      ...(rawHeadings.values || {}),
    },
    reviews: {
      ...defaultHomePageHeadings.reviews,
      ...(rawHeadings.reviews || {}),
    },
    journal: {
      ...defaultHomePageHeadings.journal,
      ...(rawHeadings.journal || {}),
    },
    spotlight: {
      ...defaultHomePageHeadings.spotlight,
      ...(rawHeadings.spotlight || {}),
    },
  };

  return {
    ...defaultSettings,
    ...raw,
    siteName: normalizedSiteName,
    designPreset: raw.designPreset || 'default',
    mobileDesignPreset: raw.mobileDesignPreset || 'same-as-desktop',
    companyProfile: {
      ...defaultCompanyProfile,
      ...rawCompany,
      storyTitle: resolvedStoryTitle,
      aboutStoryTitle: resolvedStoryTitle,
      storyContent: resolvedStoryContent,
      aboutStory: resolvedStoryContent,
      stats: rawCompany.stats?.length ? rawCompany.stats : defaultCompanyProfile.stats,
      values: rawCompany.values?.length ? rawCompany.values : defaultCompanyProfile.values,
    },
    homePageHeadings: mergedHeadings,
    homeFilterMode: raw.homeFilterMode === 'locationZone' ? 'locationZone' : 'category',
    menuConfig: normalizeMenuConfig(raw.menuConfig),
    heroSlides: normalizedSlides,
    heroImages: Array.isArray(raw.heroImages) ? raw.heroImages : [],
  };
}

const SETTINGS_CACHE_KEY = 'balitrava_settings_cache_v3';
const LABELS_CACHE_KEY = 'balitrava_labels_cache_v1';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function readInitialBootstrappedSettings(): { data: SiteSettings; hydrated: boolean } {
  if (typeof window !== 'undefined') {
    let serverInjected = (window as any).__INITIAL_SETTINGS__;
    if (!serverInjected && typeof document !== 'undefined') {
      try {
        const el = document.getElementById('initial-settings');
        if (el?.textContent) {
          serverInjected = JSON.parse(el.textContent);
        }
      } catch {
        // Ignore parse errors
      }
    }
    if (serverInjected && typeof serverInjected === 'object') {
      const merged = mergeSettings(serverInjected as Partial<SiteSettings>);
      try {
        localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore storage errors
      }
      return { data: merged, hydrated: true };
    }
    try {
      const cached = localStorage.getItem(SETTINGS_CACHE_KEY);
      if (cached) {
        return { data: mergeSettings(JSON.parse(cached)), hydrated: true };
      }
    } catch {
      // Ignore storage read errors
    }
  }
  return { data: defaultSettings, hydrated: false };
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const initialBootstrap = useMemo(() => readInitialBootstrappedSettings(), []);
  const [settings, setSettings] = useState<SiteSettings | null>(initialBootstrap.data);
  const [hydrated, setHydrated] = useState<boolean>(initialBootstrap.hydrated);
  const [labels, setLabels] = useState<TourLabel[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem(LABELS_CACHE_KEY);
        if (cached) return JSON.parse(cached) as TourLabel[];
      } catch {
        // Ignore storage read errors
      }
    }
    return [];
  });
  const [loading, setLoading] = useState(!initialBootstrap.hydrated);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const handleChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);

    if (mq.addEventListener) {
      mq.addEventListener('change', handleChange);
      return () => mq.removeEventListener('change', handleChange);
    }
    mq.addListener(handleChange);
    return () => mq.removeListener(handleChange);
  }, []);

  const resolvedTheme = useMemo(
    () => resolveViewportTheme(settings, isMobileViewport),
    [settings, isMobileViewport]
  );

  const applySettings = (data: SiteSettings, theme: ResolvedViewportTheme) => {
    if (typeof document === 'undefined') return;
    const siteName = data.siteName || DEFAULT_BRAND_NAME;
    const resolvedTitle = resolveHomeTitle(data, siteName);
    const resolvedDesc = data.siteDescription || '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const isHomePath = typeof window === 'undefined' || window.location.pathname === '/';
    const resolvedOgImg =
      resolveAbsoluteAssetUrl(origin, data.ogImage) ||
      resolveAbsoluteAssetUrl(origin, Array.isArray(data.heroSlides) ? data.heroSlides[0]?.image : '') ||
      resolveAbsoluteAssetUrl(origin, data.logoURL);

    const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
      if (!content) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    if (isHomePath) {
      document.title = resolvedTitle;
      upsertMeta('name', 'description', resolvedDesc);
      upsertMeta('property', 'og:title', resolvedTitle);
      upsertMeta('property', 'og:description', resolvedDesc);
      upsertMeta('name', 'twitter:title', resolvedTitle);
      upsertMeta('name', 'twitter:description', resolvedDesc);
      if (resolvedOgImg) {
        upsertMeta('property', 'og:image', resolvedOgImg);
        upsertMeta('name', 'twitter:image', resolvedOgImg);
      }
    } else if (typeof window !== 'undefined' && siteName && siteName !== DEFAULT_BRAND_NAME) {
      const currentTitle = document.title || '';
      const isGenericOrPlaceholderTitle =
        !currentTitle ||
        currentTitle.includes(DEFAULT_BRAND_NAME) ||
        currentTitle === 'Curated Private Tours & Local Experiences';
      if (isGenericOrPlaceholderTitle) {
        const routeSeo = resolveRouteSeo({
          origin,
          pathname: window.location.pathname,
          settings: data,
          routeKind: 'page',
        });
        document.title = routeSeo.title;
      }
    }
    upsertMeta('property', 'og:site_name', siteName);
    upsertMeta('name', 'apple-mobile-web-app-title', siteName);
    if (data.siteKeywords) {
      upsertMeta('name', 'keywords', data.siteKeywords);
    }

    const root = document.documentElement;
    root.style.setProperty('--primary-color', theme.primaryColor);
    root.style.setProperty('--secondary-color', theme.secondaryColor);
    root.style.setProperty('--theme-primary', theme.primaryColor);
    root.style.setProperty('--theme-primary-hover', theme.primaryHoverColor);
    root.style.setProperty('--theme-primary-text', theme.primaryTextColor);
    root.style.setProperty('--theme-secondary', theme.secondaryColor);
    root.style.setProperty('--theme-bg', theme.backgroundColor);
    root.style.setProperty('--theme-surface', theme.surfaceColor);
    root.style.setProperty('--theme-card', theme.cardColor);
    root.style.setProperty('--theme-border', theme.borderColor);
    root.style.setProperty('--theme-ink', theme.inkColor);
    root.style.setProperty('--theme-muted', theme.mutedColor);
    root.style.setProperty('--theme-nav-bg', theme.navBgColor);
    root.style.setProperty('--theme-nav-text', theme.navTextColor);
    root.style.setProperty('--theme-card-radius', theme.cardRadius);
    root.style.setProperty('--theme-btn-radius', theme.buttonRadius);

    // Load Google Fonts dynamically when non-system fonts are selected
    const families: string[] = [];
    const seen = new Set<string>();
    const addGoogleFont = (fontName?: string) => {
      if (!fontName || fontName === 'System Apple' || seen.has(fontName)) return;
      seen.add(fontName);
      families.push(`family=${fontName.trim().replace(/\s+/g, '+')}:wght@400;500;600;700`);
    };
    addGoogleFont(theme.headingFont);
    addGoogleFont(theme.bodyFont);

    if (families.length > 0) {
      const fontId = 'google-fonts-link';
      let link = document.getElementById(fontId) as HTMLLinkElement;
      if (!link) {
        link = document.createElement('link');
        link.id = fontId;
        link.rel = 'stylesheet';
        document.head.appendChild(link);
      }
      const nextHref = `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
      if (link.href !== nextHref) {
        link.media = 'all';
        link.href = nextHref;
      }
    }

    root.style.setProperty('--font-heading', resolveFontStack(theme.headingFont, 'serif'));
    root.style.setProperty('--font-body', resolveFontStack(theme.bodyFont, 'sans'));

    if (data.faviconURL) {
      resolveFirebaseMediaUrl(data.faviconURL).then((resolved) => {
        if (!resolved) return;
        let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = resolved;
      });
    }
  };

  // Apply CSS variables & fonts synchronously before paint whenever settings or breakpoint changes
  useIsoLayoutEffect(() => {
    if (settings) {
      applySettings(settings, resolvedTheme);
    }
  }, [settings, resolvedTheme]);

  useEffect(() => {
    // Safety valve so the storefront never waits forever if neither SSR nor Convex responds promptly
    const safetyTimer = !hydrated
      ? setTimeout(() => {
          setHydrated(true);
          setLoading(false);
        }, 1500)
      : null;

    const docRef = doc(db, 'settings', 'general');

    const unsubscribeSettings = onSnapshot(
      docRef,
      (snapshot) => {
        if (safetyTimer) clearTimeout(safetyTimer);
        const merged = snapshot.exists()
          ? mergeSettings(snapshot.data() as Partial<SiteSettings>)
          : defaultSettings;
        setSettings(merged);
        setHydrated(true);
        setLoading(false);
        try {
          localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore quota errors
        }
      },
      (error) => {
        if (safetyTimer) clearTimeout(safetyTimer);
        if (isQuotaExceededError(error)) {
          console.warn('[SettingsContext] Firestore daily read quota exceeded; using cached settings.');
        } else {
          console.error('[Settings Snapshot Error]:', error);
        }
        setHydrated(true);
        setLoading(false);
      }
    );

    const unsubscribeLabels = onSnapshot(
      query(collection(db, 'tourLabels'), orderBy('name')),
      (snapshot) => {
        const labelDocs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as TourLabel));
        setLabels(labelDocs);
        try {
          localStorage.setItem(LABELS_CACHE_KEY, JSON.stringify(labelDocs));
        } catch {
          // Ignore storage errors
        }
        setLoading(false);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          console.warn('[SettingsContext] Firestore daily read quota exceeded; using cached tour labels.');
        } else {
          console.error('[TourLabels Snapshot Error]:', error);
        }
        setLoading(false);
      }
    );

    return () => {
      if (safetyTimer) clearTimeout(safetyTimer);
      unsubscribeSettings();
      unsubscribeLabels();
    };
  }, []);

  return (
    <SettingsContext.Provider
      value={{
        settings,
        labels,
        loading,
        hydrated,
        isMobileViewport,
        activePresetId: resolvedTheme.presetId,
        activePreset: resolvedTheme.preset,
        resolvedTheme,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}
