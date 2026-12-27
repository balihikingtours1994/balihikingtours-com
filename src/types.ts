export interface PricingTier {
  minParticipants: number;
  maxParticipants: number;
  adultPrice: number;
  childPrice: number;
}

export interface PackageItineraryStep {
  id?: string;
  day?: number;
  stepNumber?: number;
  time?: string;
  title: string;
  description: string;
  locationNote?: string;
  image?: string;
}

export type BookingModelType = 'tiered' | 'single_tandem' | 'both';

export interface SingleTandemTier {
  minParticipants: number;
  maxParticipants: number;
  singlePrice: number | null; // price per person for Single; null = unavailable ("-")
  tandemPrice: number | null; // price per person for Tandem; null = unavailable ("-", e.g. 1 person)
}

export interface SingleTandemPricing {
  singleEnabled: boolean;
  singleLabel?: string;
  singleDescription?: string;
  singlePrice: number; // Lowest/fallback Single price per person
  singleMaxQty?: number;
  tandemEnabled: boolean;
  tandemLabel?: string;
  tandemDescription?: string;
  tandemPrice: number; // Lowest/fallback Tandem price per person
  tandemMaxQty?: number;
  tiers?: SingleTandemTier[]; // Person-count tiers with Single & Tandem price/person
}

export type TransferMode = 'meet_on_location' | 'shared_transfer' | 'private_transfer';

export interface TourPackage {
  id?: string;
  name: string;
  description?: string;
  details?: string; // Legacy alias for description
  bookingModel?: BookingModelType;
  singleTandem?: SingleTandemPricing;
  transferMode?: TransferMode;
  ticketsIncluded?: boolean;
  meetingPoint?: string; // Venue name / address (or legacy combined text + map URL)
  meetingPointMapUrl?: string; // Explicit Google Maps link
  meetingPointType?: 'Meeting Point' | 'Pick up Location';
  pickupCoverage?: string; // Pickup area coverage for private_transfer
  baseVehicleLabel?: string; // Included base vehicle description (e.g. "Standard AC MPV")
  allowTransportUpgrade?: boolean; // Whether optional vehicle upgrades are offered in checkout
  allowExtendedItinerary?: boolean; // Whether optional extended itinerary stops are offered in checkout
  allowAddOns?: boolean; // Whether optional tour add-ons / extras are offered in checkout
  inclusions: string[];
  exclusions: string[];
  itinerary?: PackageItineraryStep[];
  importantInfo?: string;
  importantInfoSections?: ImportantInfoSection[];
  tiers: PricingTier[];
}

export type AddOnUnit = 'per person' | 'per booking' | 'per car' | 'per item';
export type AddOnCategory = 'food' | 'photo' | 'equipment' | 'experience' | 'other';

export interface AddOn {
  id: string;
  name: string;
  category?: AddOnCategory;
  description?: string;
  image?: string;
  price: number;
  unit: AddOnUnit;
  scope?: 'global' | 'tour';
}

export interface ExtendedItineraryStop {
  id: string;
  title: string;
  description?: string;
  extraDuration?: string; // e.g. "+1.5 hrs"
  price: number;
  unit: 'per_person' | 'per_booking';
  image?: string;
}

export interface TransportOption {
  id: string;
  name: string;
  type: 'meet' | 'shared' | 'private';
  carType?: string;
  price: number;
  priceType: 'per_car' | 'per_person';
  description?: string;
  maxCapacity?: number;
  image?: string;
  upgradesToPrivate?: boolean; // When selected on a shared package, upgrades pickup to guest address
  isUpgrade?: boolean;
}

export interface Category {
  id: string;
  name: string;
  icon?: string; // New: image URL or icon identifier
}

export interface TourType {
  id: string;
  name: string;
}

export interface LocationMeta {
  id: string;
  name: string;
}

export interface ImportantInfoSection {
  title: string;
  content: string[];
}

export interface TourLabel {
  id: string;
  name: string;
  color?: string; // Optional: background color for the badge
}

export interface WhatToExpectItem {
  id?: string;
  image: string;
  title?: string;
  description: string;
}

export interface Tour {
  id: string;
  slug: string; // Added slug field
  title: string;
  description: string;
  whatToExpect?: WhatToExpectItem[];
  seo?: {
    title: string;
    description: string;
    keywords?: string;
    ogImage?: string;
  };
  categoryId?: string;
  tourTypeId?: string;
  tourFormat?: 'private' | 'group'; // Private | Group Tour
  locationId?: string;
  locationZone?: string; // Destination / Location Zone display name
  labelIds?: string[]; // Selection from global labels
  imageLabelId?: string; // New field for placement
  belowTitleLabelId?: string; // New field for placement
  priceLabelId?: string; // New field for placement
  highlights: string[];
  inclusions: string[]; // Global inclusions
  exclusions: string[]; // Global exclusions
  itinerary: {
    day: number;
    title: string;
    description: string;
    pickup?: {
      description: string;
      image?: string;
    };
    image?: string;
  }[];
  importantInfo?: string;
  infoSections?: ImportantInfoSection[]; // Dynamic sections: What to Bring, Before you go, etc.
  languages: string[];
  location: string; // Keep as backup or display string
  locationMapUrl: string;
  duration: string;
  gallery: string[];
  featuredImage?: string; // New field
  regularPrice: number; // For display on cards/grid
  discountPrice?: number;
  bookingModel?: BookingModelType; // Default tour-level booking model switcher
  destinationMode?: 'single' | 'multi'; // Optional quick-preset hint
  packages: TourPackage[];
  addOnIds?: string[]; // Selection from global add-ons
  customAddOns?: AddOn[]; // Extras / add-ons specific to this single tour
  addOns?: AddOn[]; // Combined snapshot (tour-specific + selected global add-ons) for frontend
  extendedItinerary?: ExtendedItineraryStop[]; // Optional extra itinerary stops bookable at checkout
  maxExtendedStops?: number; // Optional limit on how many extra stops a guest may select
  transportIds?: string[]; // Selection from global transport upgrades
  customTransports?: TransportOption[]; // Optional tour-specific transport upgrades
  meetingPoint?: string; // Tour level default meeting point
  faqs: {
    question: string;
    answer: string;
  }[];
  timeSlots?: string[]; // Available times e.g. ["08:00", "08:30"]
  maxCapacity?: number; // Maximum participants per day/tour
  slotCapacity?: number; // Optional: Maximum participants per specific time slot if different from daily
  urgencyPointIds?: string[]; // Global urgency points
  rating?: number; // New field for aggregated rating
  reviewsCount?: number; // New field for review count
  isPopular?: boolean; // New field for display badges
  supplierId?: string; // ID of the supplier who owns this tour
  supplierName?: string; // Cache supplier name
  supplierEmail?: string; // Cache supplier email
  vendorEmail?: string; // Legacy field for vendor email
  vendor?: string; // Legacy field for vendor name
  businessName?: string; // Legacy field for business name
  status: 'published' | 'pending' | 'draft' | 'rejected'; // Status for supplier submission
  createdAt: any;
  updatedAt: any;
}

export interface UrgencyPoint {
  id: string;
  title: string;
  description: string;
  icon: string; // Lucide icon name
}

export interface PageContent {
  id: string;
  title: string;
  slug: string;
  content: string;
  seo?: {
    title: string;
    description: string;
    keywords?: string;
    ogImage?: string;
  };
  updatedAt: any;
}

export interface Review {
  id: string;
  tourId?: string; // New: reference back to tour
  tourTitle?: string; // New: cache for display
  userId: string;
  userName: string;
  userPhoto?: string;
  nationality?: string;
  tourDate?: string;
  rating: number;
  title?: string;
  comment: string;
  image?: string;
  images?: string[]; // New: support for multiple images
  status: 'pending' | 'approved' | 'rejected'; // New moderation status
  createdAt: any;
}

export interface PaymentSettings {
  paypalClientId: string;
  paypalSecret?: string; // Cache for backend use if needed
  paypalSandboxClientId?: string;
  paypalSandboxSecret?: string;
  paypalMode: 'live' | 'sandbox';
  isPaypalEnabled: boolean;
  creditCardEnabled: boolean;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  swiftCode?: string;
  bankInstructions: string;
}

export interface BookingLog {
  timestamp: string;
  message: string;
  type: 'status_change' | 'note' | 'system' | 'assignment';
  userName?: string;
}

export interface Booking {
  id: string;
  tourId: string;
  tourTitle: string;
  userId: string;
  supplierId?: string; // Reference to the product owner
  supplierName?: string; // Cache supplier name for easy display
  supplierEmail?: string; // Cache supplier email for reliable notifications
  customerData: {
    fullName: string;
    email: string;
    phone: string;
    country?: string; // New field
    nationality?: string;
    pickupAddress?: string; // New field
    specialRequirements?: string;
  };
  date: string;
  time?: string;
  timeSlot?: string; // New field for selected time slot
  participants: {
    adults: number;
    children: number;
  };
  packageName: string;
  selectedAddOns: {
    id: string;
    name: string;
    price: number;
    quantity: number;
    unit?: AddOnUnit;
    image?: string;
  }[];
  addOns?: { name: string; price: number }[]; // Snapshot fields
  couponCode?: string;
  discountAmount?: number;
  agentDiscount?: number; // Discount applied for agents
  merchantFee?: number; // Fee deducted for the platform from supplier
  supplierEarnings?: number; // Final payout to supplier
  totalAmount: number;
  status: 'pending' | 'confirmed' | 'cancelled' | 'review_required' | 'completed';
  cancellationRequested?: boolean;
  paymentMethod: string;
  paymentStatus: 'pending' | 'paid' | 'failed'; // New field
  paymentId: string | null;
  paymentToken?: string; // New field for manual tokens
  bookingSource: 'Direct' | 'Klook' | 'Viator' | 'GetYourGuide' | 'Manual' | 'Agent' | string; // Source of the booking
  selectedTransport?: TransportOption | null; // Transport upgrade selection for booking
  transportTotal?: number; // Total price calculated for transport upgrade
  packageSnapshot?: {
    name: string;
    transferMode: TransferMode;
    ticketsIncluded?: boolean;
    meetingPoint?: string;
    meetingPointMapUrl?: string;
    pickupCoverage?: string;
    baseVehicleLabel?: string;
    appliedTierLabel?: string;
  };
  selectedExtendedStops?: {
    id: string;
    title: string;
    extraDuration?: string;
    price: number;
    unit: 'per_person' | 'per_booking';
    quantity: number;
    subtotal: number;
    image?: string;
  }[];
  extendedItineraryTotal?: number;
  internalNotes?: string; // New field for admin notes
  logs?: BookingLog[]; // New: activity logs
  assignedGuideId?: string; // New field for guide assignment
  assignedGuideName?: string; // Cache name for easy display
  assignedGuideWhatsapp?: string; // New: cache whatsapp for easy contact
  bookedBy?: {
    uid: string;
    name: string;
    email: string;
    role: string;
  };
  bookingModel?: 'tiered' | 'single_tandem';
  rideOptions?: {
    singleCount: number;
    tandemCount: number;
    singlePrice: number;
    tandemPrice: number;
    singleLabel?: string;
    tandemLabel?: string;
    tierLabel?: string;
  };
  pricingBreakdown?: {
    adultRate: number;
    childRate: number;
    singleRate?: number;
    tandemRate?: number;
    singleCount?: number;
    tandemCount?: number;
    packageTotal: number;
    transportTotal?: number;
    extendedItineraryTotal?: number;
    extrasTotal?: number;
  };
  proposedUpdate?: any;
  payoutId?: string | null; // ID of the payout document this booking is linked to
  payoutStatus?: 'pending' | 'queued' | 'paid'; // Status in the payout lifecycle
  createdAt: any;
  updatedAt?: any;
}

export type UserRole = 'superadmin' | 'admin' | 'customer' | 'supplier' | 'agent';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  isSuperAdmin?: boolean;
  status: 'active' | 'pending' | 'suspended';
  commissionRate?: number; // For suppliers (percentage 0-100)
  discountRate?: number; // For agents (percentage 0-100)
  companyName?: string;
  publicEmail?: string;
  taxId?: string;
  phoneNumber?: string;
  website?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  twitterUrl?: string;
  tiktokUrl?: string;
  country?: string;
  dateOfBirth?: string;
  bio?: string;
  wishlist?: string[];
  payoutMethod?: PayoutMethod;
  createdAt: any;
  updatedAt?: any;
}

export interface Coupon {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minBookingValue: number;
  expiryDate?: string;
  isActive: boolean;
}

export interface Guide {
  id: string;
  name: string;
  whatsapp: string;
  isActive: boolean;
  supplierId?: string;
}

export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  content: string; // Markdown supported
  excerpt: string;
  featuredImage: string;
  category: string;
  tags: string[];
  author: string;
  seo?: {
    title: string;
    description: string;
    keywords?: string;
    ogImage?: string;
  };
  status: 'draft' | 'published';
  publishedAt: any;
  createdAt: any;
  updatedAt: any;
}

export type EmailBlockType =
  | 'greeting'
  | 'intro_text'
  | 'booking_details'
  | 'price_breakdown'
  | 'cta_button'
  | 'payment_instructions'
  | 'voucher_card'
  | 'important_note'
  | 'custom_text'
  | 'custom_callout'
  | 'custom_button'
  | 'divider';

export interface EmailBookingDetailFields {
  tour?: boolean;
  package?: boolean;
  bookingId?: boolean;
  date?: boolean;
  time?: boolean;
  guests?: boolean;
  customerName?: boolean;
  email?: boolean;
  phone?: boolean;
  transport?: boolean;
  pickupAddress?: boolean;
  guide?: boolean;
  supplier?: boolean;
}

export interface EmailTemplateBlock {
  id: string;
  type: EmailBlockType;
  enabled: boolean;
  label?: string;
  text?: string;
  buttonText?: string;
  buttonUrl?: string;
  tone?: 'neutral' | 'warm' | 'accent';
  fields?: EmailBookingDetailFields;
  showPaymentMeta?: boolean;
}

export interface EmailTemplateVisualConfig {
  accentColor?: string;
  headerTitle?: string;
  headerSubtitle?: string;
  showLogo?: boolean;
  showReferenceBadge?: boolean;
  showFooterSupport?: boolean;
  footerNote?: string;
  blocks: EmailTemplateBlock[];
}

export interface EmailTemplate {
  subject: string;
  body: string; // HTML/text supported with placeholders like {{customerName}}, {{bookingId}}, etc.
  enabled: boolean;
  visual?: EmailTemplateVisualConfig;
}

export interface WhatsAppTemplate {
  message: string; // Placeholders supported like {{customerName}}, {{bookingId}}, etc.
  enabled: boolean;
}

export interface CommunicationSettings {
  id: 'settings';
  emailProvider: 'resend' | 'sendgrid' | 'brevo' | 'smtp' | 'gmail' | 'none' | 'enginemailer' | 'mailjet';
  emailApiKey?: string;
  gmailUser?: string;
  gmailAppPassword?: string;
  smtpSettings?: {
    host: string;
    port: number;
    user: string;
    pass: string;
    secure: boolean;
  };
  senderEmail: string;
  senderName: string;
  adminNotificationEmail: string; // Where admin receives alerts
  adminNotificationPhone?: string; // Where admin receives WA alerts
  openwaApiKey?: string; // New: OpenWA API Key
  openwaBaseUrl?: string; // New: OpenWA Dashboard URL
  openwaSessionId?: string; // New: OpenWA Session Name
  whatsappProvider?: 'openwa' | 'waba'; // Provider select option
  wabaAccessToken?: string; // WABA Access Token
  wabaPhoneNumberId?: string; // WABA Phone Number ID
  wabaTemplateName?: string; // Default template name for confirmations
  wabaLanguageCode?: string; // Default language code (e.g., en, id)
  wabaVerifyToken?: string; // Verification token for Meta Webhook
  geminiApiKey?: string;
  aiAutoFallback?: boolean;
  aiProviders?: {
    id: 'gemini' | 'openrouter' | 'openai' | 'anthropic' | 'groq' | 'deepseek' | 'mistral' | 'xai';
    enabled: boolean;
    priority: number;
    model: string;
  }[];
  whatsappEnabled: boolean;
  whatsappTemplates: {
    booking_confirmation: WhatsAppTemplate;
    booking_status_updated: WhatsAppTemplate;
    admin_notification: WhatsAppTemplate;
    guide_assigned?: WhatsAppTemplate;
    payment_link?: WhatsAppTemplate;
  };
  templates: Record<string, EmailTemplate>;
}

export interface HeroSlide {
  id: string;
  image?: string;
  imageUrl?: string;
  badge?: string;
  subtitle?: string;
  title: string;
  description?: string;
  ctaText?: string;
  ctaLink?: string;
}

export interface CompanyStat {
  label: string;
  value: string;
}

export interface CompanyValue {
  title: string;
  description: string;
}

export interface CompanyProfile {
  tagline: string;
  legalName: string;
  licenseNumber?: string;
  foundedYear?: string;
  shortBio: string;
  heroHeadline: string;
  heroSubheadline: string;
  storyTitle: string;
  storyContent: string;
  aboutStoryTitle?: string;
  aboutStory?: string;
  aboutHeroImage?: string;
  mission: string;
  vision: string;
  operatingHours: string;
  mapEmbedUrl?: string;
  stats: CompanyStat[];
  values: CompanyValue[];
}

export interface FrontPageSectionCopy {
  eyebrow?: string;
  heading?: string;
  subheading?: string;
  ctaLabel?: string;
}

export interface HomePageHeadings {
  featuredTours: FrontPageSectionCopy;
  guestFavorites: FrontPageSectionCopy;
  values: FrontPageSectionCopy;
  reviews: FrontPageSectionCopy;
  journal: FrontPageSectionCopy;
  spotlight?: FrontPageSectionCopy;
}

export interface MenuLinkItem {
  id: string;
  label: string;
  url: string;
  openInNewTab?: boolean;
  highlight?: boolean;
}

export interface FooterMenuColumn {
  id: string;
  title: string;
  links: MenuLinkItem[];
}

export interface SiteMenuConfig {
  useCustomHeader: boolean;
  headerLinks: MenuLinkItem[];
  useCustomFooter: boolean;
  footerColumns: FooterMenuColumn[];
}

export interface SiteSettings {
  siteName: string;
  siteDescription: string;
  siteKeywords: string;
  supportEmail: string;
  supportPhone: string;
  whatsappNumber: string;
  logoURL: string;
  emailLogoURL?: string;
  emailLogoSourceURL?: string;
  faviconURL: string;
  officeAddress: string;
  primaryColor: string;
  secondaryColor: string;
  bodyFont: string;
  headingFont: string;
  currency: string;
  heroYoutubeUrl?: string;
  heroImage?: string;
  heroImages?: string[];
  heroSlides?: HeroSlide[];
  companyProfile?: CompanyProfile;
  homePageHeadings?: HomePageHeadings;
  homeFilterMode?: 'category' | 'locationZone';
  menuConfig?: SiteMenuConfig;
  instagramUrl?: string;
  facebookUrl?: string;
  twitterUrl?: string;
  tiktokUrl?: string;
  // SEO & AI Crawler Settings
  metaTitle?: string;
  homeTitleFormat?: string; // e.g. "{{siteName}} - Curated Bali Journeys"
  pageTitleFormat?: string; // e.g. "{{title}} | {{siteName}}"
  tourTitleFormat?: string; // e.g. "{{title}} | {{siteName}}"
  blogTitleFormat?: string; // e.g. "{{title}} - {{siteName}}"
  ogImage?: string;
  allowAICrawlers?: boolean;
  sitemapUrl?: string;
  // Theme Settings (Desktop & Global Default)
  themeMode?: 'default' | 'custom';
  designPreset?:
    | 'default'
    | 'airbnb'
    | 'getyourguide'
    | 'klook'
    | 'apple-cupertino'
    | 'apple-glass'
    | 'apple-titanium'
    | 'apple-minimal'
    | 'aman-resort'
    | 'nordic-coast'
    | 'sunset-bali'
    | 'joyful-sunrise'
    | 'joyful-sky'
    | 'joyful-tropic'
    | 'voyager-app';
  backgroundColor?: string;
  surfaceColor?: string;
  textColor?: string;
  navBgColor?: string;
  navTextColor?: string;
  buttonRadius?: 'default' | 'pill' | 'rounded' | 'sharp';
  cardRadius?: 'default' | 'soft' | 'modern' | 'crisp';
  heroStyle?:
    | 'preset'
    | 'original-slider'
    | 'klook-overlap'
    | 'airbnb-spotlight'
    | 'gyg-maritime'
    | 'apple-keynote'
    | 'editorial-split'
    | 'bento-mosaic'
    | 'story-cards'
    | 'joyful-canvas';
  searchBarStyle?:
    | 'preset'
    | 'classic-pill'
    | 'airbnb-multi'
    | 'klook-floating'
    | 'apple-glass'
    | 'editorial-line'
    | 'destination-chips'
    | 'compact-inline'
    | 'joyful-soft';
  // Mobile-Specific Theme Settings (< 768px)
  mobileDesignPreset?:
    | 'same-as-desktop'
    | 'default'
    | 'airbnb'
    | 'getyourguide'
    | 'klook'
    | 'apple-cupertino'
    | 'apple-glass'
    | 'apple-titanium'
    | 'apple-minimal'
    | 'aman-resort'
    | 'nordic-coast'
    | 'sunset-bali'
    | 'joyful-sunrise'
    | 'joyful-sky'
    | 'joyful-tropic'
    | 'voyager-app';
  mobilePrimaryColor?: string;
  mobileSecondaryColor?: string;
  mobileBackgroundColor?: string;
  mobileSurfaceColor?: string;
  mobileTextColor?: string;
  mobileNavBgColor?: string;
  mobileNavTextColor?: string;
  mobileHeadingFont?: string;
  mobileBodyFont?: string;
  mobileButtonRadius?: 'default' | 'pill' | 'rounded' | 'sharp';
  mobileCardRadius?: 'default' | 'soft' | 'modern' | 'crisp';
  mobileHeroStyle?:
    | 'preset'
    | 'original-slider'
    | 'klook-overlap'
    | 'airbnb-spotlight'
    | 'gyg-maritime'
    | 'apple-keynote'
    | 'editorial-split'
    | 'bento-mosaic'
    | 'story-cards'
    | 'joyful-canvas';
  mobileSearchBarStyle?:
    | 'preset'
    | 'classic-pill'
    | 'airbnb-multi'
    | 'klook-floating'
    | 'apple-glass'
    | 'editorial-line'
    | 'destination-chips'
    | 'compact-inline'
    | 'joyful-soft';
  sectionStyles?: {
    topNav?: string;
    mainNav?: string;
    hero?: string;
    featuredTours?: string;
    guestFavorites?: string;
    reviews?: string;
    inspiration?: string;
    footer?: string;
    aboutPage?: string;
    contactPage?: string;
    blogPage?: string;
  };
}

export interface Popup {
  id: string;
  title: string;
  content: string;
  imageURL?: string;
  ctaText?: string;
  ctaLink?: string;
  isActive: boolean;
  displayDelay: number;
  type: 'newsletter' | 'promotion' | 'info';
  updatedAt: any;
}

export interface Inventory {
  id: string; // tourId_date_timeSlot
  tourId: string;
  date: string; // YYYY-MM-DD
  timeSlot: string; // "daily" or specific time
  bookedCount: number;
  maxCapacity: number;
  updatedAt: any;
}

export interface Inquiry {
  id: string;
  userId?: string | null;
  userName: string;
  userEmail: string;
  userPhone?: string;
  planTitle: string;
  summary: string;
  itinerary: any;
  formData: any;
  status: 'new' | 'followed_up' | 'converted' | 'cancelled';
  createdAt: any;
}

export interface PayoutMethod {
  type: 'bank_transfer' | 'paypal' | 'other';
  bankName?: string;
  accountNumber?: string;
  accountHolder?: string;
  paypalEmail?: string;
  details?: string;
}

export interface Payout {
  id: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  currency: string;
  status: 'pending' | 'completed' | 'cancelled';
  payoutMethod: PayoutMethod;
  bookingIds: string[];
  referenceNumber?: string;
  notes?: string;
  processedAt?: any;
  createdAt: any;
  updatedAt: any;
}

export interface TicketMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole?: 'customer' | 'admin';
  text: string;
  timestamp: any;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  subject: string;
  category: 'Booking' | 'Tour Details' | 'Payment' | 'Feedback' | 'General Inquiry';
  status: 'open' | 'replied' | 'pending' | 'closed';
  messages: TicketMessage[];
  createdAt: any;
  updatedAt: any;
  type: 'web';
}

