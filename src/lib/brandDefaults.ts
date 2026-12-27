export const DEFAULT_BRAND_NAME = 'Your Tour Site';
export const DEFAULT_BRAND_EMAIL = 'hello@yourtoursite.com';
export const DEFAULT_BRAND_DOMAIN = 'https://yourtoursite.com';
export const DEFAULT_BRAND_HOST = 'yourtoursite.com';
export const DEFAULT_BRAND_TAGLINE = 'Curated Private Tours & Local Experiences';
export const DEFAULT_BRAND_DESCRIPTION =
  'Discover curated private tours, cultural journeys, and local experiences with transparent pricing.';

/**
 * Generates clean 2-character brand initials for avatars/sidebar badges
 * (e.g. "Your Tour Site" -> "YT", "Balitrava.com" -> "BA").
 */
export function getBrandInitials(siteName?: string | null): string {
  const clean = (siteName || DEFAULT_BRAND_NAME)
    .replace(/\.[a-z]{2,}$/i, '')
    .trim();
  if (!clean) return 'YT';
  const words = clean.split(/[\s\-_]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function getBrandSlug(siteName?: string | null): string {
  const clean = (siteName || DEFAULT_BRAND_NAME)
    .replace(/\.[a-z]{2,}$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'your-tour-site';
}
