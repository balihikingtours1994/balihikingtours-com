/**
 * Shared dynamic SEO & OpenGraph metadata resolver (zero Node-only imports).
 * Guarantees identical, up-to-date <title>, <meta name="description">, OpenGraph,
 * and Twitter Card tags across Cloudflare Worker SSR, Express SSR, and client React.
 */

export interface ResolvedPageSeo {
  siteName: string;
  title: string;
  description: string;
  keywords: string;
  image: string;
  ogType: 'website' | 'product' | 'article';
  canonicalUrl: string;
}

function stripTags(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveAbsoluteAssetUrl(origin: string, rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('firestore://')) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/')) {
    const cleanOrigin = (origin || '').replace(/\/+$/, '');
    return cleanOrigin ? `${cleanOrigin}${trimmed}` : trimmed;
  }
  return '';
}

function interpolateTemplate(
  template: string | undefined,
  vars: { siteName: string; title?: string }
): string {
  if (!template || typeof template !== 'string') return '';
  return template
    .replace(/\{\{\s*siteName\s*\}\}/gi, vars.siteName)
    .replace(/\{\{\s*title\s*\}\}/gi, vars.title || vars.siteName)
    .trim();
}

function resolveDefaultSiteImage(origin: string, settings?: Record<string, any> | null): string {
  if (!settings) return '';
  const candidates: unknown[] = [
    settings.ogImage,
    Array.isArray(settings.heroSlides) && settings.heroSlides[0]?.image,
    Array.isArray(settings.heroSlides) && settings.heroSlides[0]?.imageUrl,
    Array.isArray(settings.heroImages) && settings.heroImages[0],
    settings.heroImage,
    settings.logoURL,
  ];
  for (const c of candidates) {
    const resolved = resolveAbsoluteAssetUrl(origin, c);
    if (resolved) return resolved;
  }
  return '';
}

export function resolveHomeTitle(settings?: Record<string, any> | null, fallbackSiteName = 'Bali Adventours'): string {
  const siteName =
    (typeof settings?.siteName === 'string' && settings.siteName.trim()) || fallbackSiteName;

  if (typeof settings?.metaTitle === 'string' && settings.metaTitle.trim()) {
    return interpolateTemplate(settings.metaTitle, { siteName });
  }
  if (typeof settings?.homeTitleFormat === 'string' && settings.homeTitleFormat.trim()) {
    return interpolateTemplate(settings.homeTitleFormat, { siteName });
  }
  const tagline =
    (typeof settings?.companyProfile?.tagline === 'string' && settings.companyProfile.tagline.trim()) ||
    'Curated Private Tours & Local Experiences';
  return `${siteName} — ${tagline}`;
}

export function resolveRouteSeo(options: {
  origin: string;
  pathname: string;
  settings?: Record<string, any> | null;
  routeKind?: 'home' | 'tour' | 'post' | 'page';
  routeDoc?: Record<string, any> | null;
}): ResolvedPageSeo {
  const cleanOrigin = (options.origin || '').replace(/\/+$/, '');
  const cleanPath = options.pathname && options.pathname.startsWith('/') ? options.pathname : '/';
  const canonicalUrl = cleanOrigin
    ? `${cleanOrigin}${cleanPath === '/' ? '/' : cleanPath.replace(/\/+$/, '')}`
    : cleanPath;

  const settings = options.settings || {};
  const siteName =
    (typeof settings.siteName === 'string' && settings.siteName.trim()) || 'Bali Adventours';
  const defaultDesc =
    stripTags(settings.siteDescription || settings.metaDescription || settings.companyProfile?.shortBio) ||
    'Discover curated private tours, cultural journeys, and authentic local experiences with transparent pricing and trusted local hosts.';
  const keywords = stripTags(settings.siteKeywords || '');
  const defaultImage = resolveDefaultSiteImage(cleanOrigin, settings);

  const pageFormat =
    (typeof settings.pageTitleFormat === 'string' && settings.pageTitleFormat.trim()) ||
    '{{title}} | {{siteName}}';
  const tourFormat =
    (typeof settings.tourTitleFormat === 'string' && settings.tourTitleFormat.trim()) ||
    '{{title}} | {{siteName}}';

  // 1. Tour Detail Route
  if (options.routeKind === 'tour' && options.routeDoc) {
    const tour = options.routeDoc;
    const rawTitle = stripTags(tour.seo?.title || '') || interpolateTemplate(tourFormat, {
      siteName,
      title: stripTags(tour.title || 'Private Tour'),
    });
    const rawDesc =
      stripTags(tour.seo?.description || tour.excerpt || tour.description || '') || defaultDesc;
    const tourImg =
      resolveAbsoluteAssetUrl(cleanOrigin, tour.seo?.ogImage) ||
      resolveAbsoluteAssetUrl(cleanOrigin, tour.featuredImage) ||
      resolveAbsoluteAssetUrl(cleanOrigin, Array.isArray(tour.gallery) ? tour.gallery[0] : '') ||
      defaultImage;
    const tourKeywords = stripTags(tour.seo?.keywords || '') || keywords;

    return {
      siteName,
      title: rawTitle,
      description: rawDesc.slice(0, 260),
      keywords: tourKeywords,
      image: tourImg,
      ogType: 'product',
      canonicalUrl,
    };
  }

  // 2. Blog Post Route
  if (options.routeKind === 'post' && options.routeDoc) {
    const post = options.routeDoc;
    const rawTitle = stripTags(post.seo?.title || '') || interpolateTemplate(pageFormat, {
      siteName,
      title: stripTags(post.title || 'Travel Journal'),
    });
    const rawDesc =
      stripTags(post.seo?.description || post.excerpt || post.content || '') || defaultDesc;
    const postImg =
      resolveAbsoluteAssetUrl(cleanOrigin, post.seo?.ogImage) ||
      resolveAbsoluteAssetUrl(cleanOrigin, post.featuredImage) ||
      resolveAbsoluteAssetUrl(cleanOrigin, post.coverImage) ||
      defaultImage;
    const postKeywords = stripTags(post.seo?.keywords || '') || keywords;

    return {
      siteName,
      title: rawTitle,
      description: rawDesc.slice(0, 260),
      keywords: postKeywords,
      image: postImg,
      ogType: 'article',
      canonicalUrl,
    };
  }

  // 3. Homepage Route
  if (cleanPath === '/' || options.routeKind === 'home') {
    return {
      siteName,
      title: resolveHomeTitle(settings, siteName),
      description: defaultDesc.slice(0, 260),
      keywords,
      image: defaultImage,
      ogType: 'website',
      canonicalUrl,
    };
  }

  // 4. Named Storefront & Portal Pages
  const segments = cleanPath.split('/').filter(Boolean).map((s) => s.toLowerCase());
  const slug = segments[0] || '';
  const subSlug = segments[1] || '';

  const customerSubPages: Record<string, string> = {
    dashboard: 'My Dashboard',
    bookings: 'My Bookings',
    wishlist: 'Saved Wishlist',
    'my-plans': 'My Trip Plans',
    profile: 'Account Profile',
    tickets: 'Support Desk',
  };

  if (slug === 'customer') {
    const label = customerSubPages[subSlug] || 'My Account';
    return {
      siteName,
      title: interpolateTemplate(pageFormat, { siteName, title: label }),
      description: `Manage your bookings, trip plans, and account with ${siteName}.`.slice(0, 260),
      keywords,
      image: defaultImage,
      ogType: 'website',
      canonicalUrl,
    };
  }

  const staticPages: Record<string, { label: string; desc: string }> = {
    tours: {
      label: 'All Tours & Private Experiences',
      desc: `Explore curated private tours, cultural day trips, and authentic local experiences with ${siteName}.`,
    },
    destinations: {
      label: 'Destinations',
      desc: `Discover top regions, hidden gems, and curated local journeys with ${siteName}.`,
    },
    blog: {
      label: 'Travel Journal & Local Guides',
      desc: `Read local travel stories, itineraries, and cultural guides from ${siteName}.`,
    },
    about: {
      label: 'About Us',
      desc: `Learn about ${siteName}, our local guides, and our commitment to authentic private travel.`,
    },
    contact: {
      label: 'Contact & Concierge',
      desc: `Reach the ${siteName} concierge team to customize your private itinerary or ask a question.`,
    },
    planner: {
      label: 'Custom Trip Planner',
      desc: `Build a personalized multi-day itinerary with ${siteName}.`,
    },
    'trip-planner': {
      label: 'Custom Trip Planner',
      desc: `Build a personalized multi-day itinerary with ${siteName}.`,
    },
    'ai-hub': {
      label: 'Travel Hub & FAQ',
      desc: `Browse travel FAQs, local concierge guidance, and curated travel tips from ${siteName}.`,
    },
    'price-list': {
      label: 'Tour Price List',
      desc: `Transparent private tour rates and tiered group pricing from ${siteName}.`,
    },
    'track-booking': {
      label: 'Track Your Booking',
      desc: `Check your reservation status, pickup details, and e-voucher with ${siteName}.`,
    },
    checkout: {
      label: 'Secure Checkout',
      desc: `Complete your private tour reservation securely with ${siteName}.`,
    },
    'booking-success': {
      label: 'Booking Confirmation',
      desc: `View your booking confirmation and e-voucher from ${siteName}.`,
    },
    'booking-confirmation': {
      label: 'Booking Confirmation',
      desc: `View your booking confirmation and e-voucher from ${siteName}.`,
    },
    login: {
      label: 'Sign In',
      desc: `Sign in to manage your bookings and travel plans with ${siteName}.`,
    },
    admin: {
      label: 'Admin Dashboard',
      desc: `${siteName} operations and administration workspace.`,
    },
    supplier: {
      label: 'Supplier Portal',
      desc: `${siteName} supplier dispatch and partner workspace.`,
    },
    agent: {
      label: 'Agent Portal',
      desc: `${siteName} travel agent partner portal.`,
    },
    terms: {
      label: 'Terms & Conditions',
      desc: `Booking terms, cancellation policy, and traveler guidelines for ${siteName}.`,
    },
    privacy: {
      label: 'Privacy Policy',
      desc: `How ${siteName} protects your personal and booking information.`,
    },
  };

  if (staticPages[slug]) {
    return {
      siteName,
      title: interpolateTemplate(pageFormat, { siteName, title: staticPages[slug].label }),
      description: staticPages[slug].desc.slice(0, 260),
      keywords,
      image: defaultImage,
      ogType: 'website',
      canonicalUrl,
    };
  }

  return {
    siteName,
    title: resolveHomeTitle(settings, siteName),
    description: defaultDesc.slice(0, 260),
    keywords,
    image: defaultImage,
    ogType: 'website',
    canonicalUrl,
  };
}
