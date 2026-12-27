/**
 * Cloudflare Workers / Pages + D1 Client Configuration & Table Mapping
 * All database and auth traffic flows over same-origin `/api/db/*` and `/api/auth/*` endpoints
 * executed inside Cloudflare Workers / Pages Functions against Cloudflare D1 SQLite.
 */

export const isD1Configured = true;
export const isConvexConfigured = true;
export const convexUrl =
  typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';

// Legacy exports kept null so any defensive checks remain type-compatible without bundling Convex SDK
export const convexClient = null;
export const convexHttpClient = null;

export const COLLECTION_TO_TABLE: Record<string, string> = {
  users: 'users',
  settings: 'settings',
  generalSettings: 'general_settings',
  partnerSettings: 'partner_settings',
  communicationSettings: 'communication_settings',
  tours: 'tours',
  bookings: 'bookings',
  reviews: 'reviews',
  posts: 'posts',
  categories: 'categories',
  tourTypes: 'tour_types',
  tourLabels: 'tour_labels',
  locationMeta: 'location_meta',
  guides: 'guides',
  globalAddOns: 'global_addons',
  globalTransports: 'global_transports',
  urgencyPoints: 'urgency_points',
  pages: 'pages',
  coupons: 'coupons',
  popups: 'popups',
  payouts: 'payouts',
  inquiries: 'inquiries',
  inventory: 'inventory',
  supportTickets: 'support_tickets',
  saved_itineraries: 'saved_itineraries',
  aiFaqs: 'ai_faqs',
  aiTips: 'ai_tips',
  whatsapp_chats: 'whatsapp_chats',
  whatsapp_messages: 'whatsapp_messages',
  email_logs: 'email_logs',
  analytics_pageviews: 'analytics_pageviews',
  uploads: 'uploads',
  paypal_orders: 'paypal_orders',
};

export const CONVEX_INDEXED_FIELDS = new Set([
  'slug',
  'status',
  'email',
  'role',
  'tourId',
  'userId',
  'supplierId',
  'customerData.email',
  'code',
  'chatId',
  'isPublished',
]);

export function resolveTableName(collectionName: string): string {
  return COLLECTION_TO_TABLE[collectionName] || collectionName.toLowerCase();
}
