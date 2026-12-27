import { FooterMenuColumn, MenuLinkItem, SiteMenuConfig } from '../types';

export const DEFAULT_HEADER_LINKS: MenuLinkItem[] = [
  { id: 'hdr-home', label: 'Home', url: '/', openInNewTab: false },
  { id: 'hdr-tours', label: 'Tours', url: '/tours', openInNewTab: false },
  { id: 'hdr-planner', label: 'Trip Planner', url: '/planner', openInNewTab: false, highlight: true },
  { id: 'hdr-journal', label: 'Journal', url: '/blog', openInNewTab: false },
  { id: 'hdr-about', label: 'About', url: '/about', openInNewTab: false },
  { id: 'hdr-contact', label: 'Contact', url: '/contact', openInNewTab: false },
];

export const DEFAULT_FOOTER_COLUMNS: FooterMenuColumn[] = [
  {
    id: 'ftr-experiences',
    title: 'Experiences',
    links: [
      { id: 'ftr-tours', label: 'All Tours & Journeys', url: '/tours' },
      { id: 'ftr-destinations', label: 'Explore Destinations', url: '/destinations' },
      { id: 'ftr-prices', label: 'Packages & Rates', url: '/price-list' },
      { id: 'ftr-planner', label: 'Custom Trip Planner', url: '/planner' },
    ],
  },
  {
    id: 'ftr-guest-support',
    title: 'Guest Support',
    links: [
      { id: 'ftr-contact', label: 'Contact Concierge', url: '/contact' },
      { id: 'ftr-track', label: 'Track My Booking', url: '/track-booking' },
      { id: 'ftr-ai-hub', label: 'Travel Advisory & FAQ', url: '/ai-hub' },
    ],
  },
  {
    id: 'ftr-company',
    title: 'Company',
    links: [
      { id: 'ftr-about', label: 'Our Story', url: '/about' },
      { id: 'ftr-blog', label: 'Travel Journal', url: '/blog' },
      { id: 'ftr-terms', label: 'Terms', url: '/terms' },
      { id: 'ftr-privacy', label: 'Privacy Policy', url: '/privacy' },
    ],
  },
];

export const defaultMenuConfig: SiteMenuConfig = {
  useCustomHeader: false,
  headerLinks: DEFAULT_HEADER_LINKS,
  useCustomFooter: false,
  footerColumns: DEFAULT_FOOTER_COLUMNS,
};

export const BUILTIN_ROUTE_PRESETS: Array<{ label: string; url: string }> = [
  { label: 'Home', url: '/' },
  { label: 'Tours', url: '/tours' },
  { label: 'Destinations', url: '/destinations' },
  { label: 'Trip Planner', url: '/planner' },
  { label: 'Prices', url: '/price-list' },
  { label: 'Travel Journal', url: '/blog' },
  { label: 'AI Hub', url: '/ai-hub' },
  { label: 'About Us', url: '/about' },
  { label: 'Contact', url: '/contact' },
  { label: 'Track Booking', url: '/track-booking' },
  { label: 'Terms & Conditions', url: '/terms' },
  { label: 'Privacy Policy', url: '/privacy' },
];

/**
 * Sanitizes navigation URLs to prevent javascript:/data:/vbscript: injection.
 */
export function sanitizeMenuUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '/';

  // Remove control characters and whitespace tricks before protocol inspection
  const cleaned = trimmed.replace(/[\u0000-\u001F\u007F]/g, '');
  const lower = cleaned.replace(/\s+/g, '').toLowerCase();

  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return '/';
  }

  if (
    cleaned.startsWith('/') ||
    cleaned.startsWith('#') ||
    /^https?:\/\//i.test(cleaned) ||
    /^mailto:/i.test(cleaned) ||
    /^tel:/i.test(cleaned)
  ) {
    return cleaned;
  }

  return `/${cleaned.replace(/^\/+/, '')}`;
}

export function isExternalMenuUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:|tel:)/i.test(url.trim());
}

export function normalizeMenuConfig(raw?: Partial<SiteMenuConfig> | null): SiteMenuConfig {
  const headerLinks = Array.isArray(raw?.headerLinks) && raw!.headerLinks.length > 0
    ? raw!.headerLinks
        .filter((item) => item && typeof item.label === 'string' && item.label.trim().length > 0)
        .map((item, idx) => ({
          id: item.id || `hdr-${idx}-${Date.now()}`,
          label: item.label.trim().slice(0, 60),
          url: sanitizeMenuUrl(item.url),
          openInNewTab: Boolean(item.openInNewTab),
          highlight: Boolean(item.highlight),
        }))
    : DEFAULT_HEADER_LINKS;

  const footerColumns = Array.isArray(raw?.footerColumns) && raw!.footerColumns.length > 0
    ? raw!.footerColumns
        .filter((col) => col && typeof col.title === 'string')
        .slice(0, 4)
        .map((col, colIdx) => ({
          id: col.id || `ftr-col-${colIdx}`,
          title: (col.title || 'Links').trim().slice(0, 50),
          links: Array.isArray(col.links)
            ? col.links
                .filter((l) => l && typeof l.label === 'string' && l.label.trim().length > 0)
                .map((l, lIdx) => ({
                  id: l.id || `ftr-link-${colIdx}-${lIdx}`,
                  label: l.label.trim().slice(0, 60),
                  url: sanitizeMenuUrl(l.url),
                  openInNewTab: Boolean(l.openInNewTab),
                }))
            : [],
        }))
    : DEFAULT_FOOTER_COLUMNS;

  return {
    useCustomHeader: Boolean(raw?.useCustomHeader),
    headerLinks,
    useCustomFooter: Boolean(raw?.useCustomFooter),
    footerColumns,
  };
}

/**
 * Determines whether a hex color is perceptually dark so we can auto-pick contrasting nav text.
 */
export function isDarkHexColor(hex?: string | null): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const cleaned = hex.trim().replace(/^#/, '');
  let full = cleaned;
  if (cleaned.length === 3) {
    full = cleaned
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  // Relative luminance heuristic
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.52;
}
