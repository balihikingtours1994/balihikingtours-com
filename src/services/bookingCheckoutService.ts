import {
  getAdminDb,
  getConvexServerSecret,
  isD1ServerConfigured,
  type ConvexServerEnv,
  type VerifiedSessionDetails,
} from './convexAdmin';
import {
  d1ClaimPayPalOrderAtomic,
  d1FinalizeBookingAtomic,
} from './d1Engine';
import {
  calculateSingleTandemBreakdown,
  normalizeSingleTandemPricing,
  resolvePackageBookingModel,
} from '../lib/pricingUtils';
import {
  calculateExtendedStopTotal,
  calculateVehicleUpgradeTotal,
  getPackageLogisticsInfo,
  resolveTourExtendedStops,
  resolveTourVehicleUpgrades,
} from '../lib/packageLogistics';
import { isValidEmail } from './productionGuards';
import type {
  AddOn,
  Booking,
  Coupon,
  Tour,
  TourPackage,
  TransportOption,
  UserProfile,
} from '../types';

type SelectedAddOn = Booking['selectedAddOns'][number];
type SelectedExtendedStop = NonNullable<Booking['selectedExtendedStops']>[number];

const ALLOWED_PAYMENT_METHODS = new Set([
  'paypal',
  'card',
  'bank_transfer',
  'pay_on_arrival',
]);

export interface CheckoutServerEnv extends ConvexServerEnv {
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_SANDBOX_CLIENT_SECRET?: string;
  PAYPAL_CLIENT_ID?: string;
  VOUCHER_SIGNING_SECRET?: string;
  PAYPAL_SANDBOX_CLIENT_ID?: string;
}

export interface BookingCheckoutInput {
  tourId: string;
  packageName: string;
  date: string;
  time?: string;
  bookingModel?: 'tiered' | 'single_tandem';
  adults?: number;
  children?: number;
  singleCount?: number;
  tandemCount?: number;
  selectedTransportId?: string | null;
  selectedExtendedStopIds?: string[];
  selectedAddOns?: Array<{ id: string; quantity: number }>;
  couponCode?: string;
  paymentMethod: 'paypal' | 'card' | 'bank_transfer' | 'pay_on_arrival';
  existingBookingId?: string;
  existingBookingToken?: string;
  customerData: {
    fullName: string;
    email: string;
    phone: string;
    nationality?: string;
    pickupAddress?: string;
    specialRequirements?: string;
  };
}

export interface AuthoritativeBookingQuote {
  tour: Tour;
  selectedPackage: TourPackage;
  activeBookingModel: 'tiered' | 'single_tandem';
  adults: number;
  children: number;
  singleTandemCalc: ReturnType<typeof calculateSingleTandemBreakdown>;
  effectiveTotalTravelers: number;
  previousTravelers: number;
  packageLogistics: ReturnType<typeof getPackageLogisticsInfo>;
  selectedTransport: TransportOption | null;
  selectedExtendedStops: SelectedExtendedStop[];
  selectedAddOns: SelectedAddOn[];
  appliedCoupon: Coupon | null;
  appliedCouponId: string | null;
  packageTotal: number;
  transportTotal: number;
  extendedItineraryTotal: number;
  addonsTotal: number;
  discount: number;
  agentDiscount: number;
  grandTotal: number;
  amountPaid: number;
  amountToPay: number;
  merchantFee: number;
  supplierEarnings: number;
  supplierEmail: string;
  adultRate: number;
  childRate: number;
  existingBooking: (Booking & { id: string }) | null;
  callerProfile: (UserProfile & { uid: string }) | null;
  selectedTime: string;
}

export class CheckoutServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function generateSecureBookingId(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function getEnvValue(key: keyof CheckoutServerEnv, override?: CheckoutServerEnv): string {
  const fromOverride = override?.[key];
  if (typeof fromOverride === 'string' && fromOverride.trim()) return fromOverride.trim();
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return (process.env[key] || '').trim();
  }
  return '';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Base64Url(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToBase64Url(new Uint8Array(sig));
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generates an HMAC-SHA256 capability token scoped to a single booking ID
 * so guests can view their confirmation voucher or authorize anonymous upgrades
 * without opening booking documents to public reads.
 */
async function getVoucherSigningSecret(env?: CheckoutServerEnv): Promise<string> {
  const dedicated = getEnvValue('VOUCHER_SIGNING_SECRET', env);
  if (dedicated) return dedicated;
  const serverSecret = getConvexServerSecret(env);
  if (serverSecret) {
    // Derive a domain-separated subkey rather than signing directly with the raw server secret
    return sha256Hex(`balitrava:voucher-key:v1:${serverSecret}`);
  }
  // Auto-provision a cryptographically random signing secret stored server-only in D1 settings
  try {
    const db = getAdminDb(env);
    const snap = await db.collection('settings').doc('_internal_voucher_secret').get();
    const existing = snap.exists ? String(snap.data()?.secret || '').trim() : '';
    if (existing.length >= 32) {
      return existing;
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const generated = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await db.collection('settings').doc('_internal_voucher_secret').set({
      secret: generated,
      createdAt: new Date().toISOString(),
    });
    return generated;
  } catch {
    return '';
  }
}

export async function createBookingVoucherToken(
  bookingId: string,
  env?: CheckoutServerEnv
): Promise<string> {
  const cleanId = String(bookingId || '').trim();
  if (!cleanId) return '';
  const secret = await getVoucherSigningSecret(env);
  if (!secret) {
    throw new CheckoutServiceError('Server voucher signing secret is not configured.', 503);
  }
  return hmacSha256Base64Url(secret, `voucher:v1:${cleanId}`);
}

export async function verifyBookingVoucherToken(
  bookingId: string,
  token: string | undefined | null,
  env?: CheckoutServerEnv
): Promise<boolean> {
  const cleanId = String(bookingId || '').trim();
  const cleanToken = String(token || '').trim();
  if (!cleanId || !cleanToken || cleanToken.length < 32 || cleanToken.length > 128) {
    return false;
  }
  const secret = await getVoucherSigningSecret(env);
  if (!secret) return false;
  const expected = await hmacSha256Base64Url(secret, `voucher:v1:${cleanId}`);
  return timingSafeStringEqual(expected, cleanToken);
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isDateInPast(dateStr: string): boolean {
  // Use UTC-12 boundary so guests in any timezone can still book "today"
  const earliestToday = new Date(Date.now() - 12 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return dateStr < earliestToday;
}

function isCouponExpired(coupon: Record<string, any>): boolean {
  const rawExpiry = coupon.expiryDate || coupon.expiresAt || coupon.validUntil;
  if (!rawExpiry) return false;
  const parsed = new Date(rawExpiry);
  // Fail closed when an expiry date is configured but cannot be parsed
  if (Number.isNaN(parsed.getTime())) return true;
  if (typeof rawExpiry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawExpiry.trim())) {
    parsed.setUTCHours(23, 59, 59, 999);
  }
  return parsed.getTime() < Date.now();
}

async function getPaymentSettings(env?: CheckoutServerEnv): Promise<Record<string, any>> {
  const db = getAdminDb(env);
  const snap = await db.collection('settings').doc('payment').get();
  return snap.exists ? snap.data() || {} : {};
}

function assertPaymentMethodAllowed(
  method: unknown,
  paymentSettings: Record<string, any>,
  isZeroDue = false
): BookingCheckoutInput['paymentMethod'] {
  const normalized = String(method || '').trim() as BookingCheckoutInput['paymentMethod'];
  if (!ALLOWED_PAYMENT_METHODS.has(normalized)) {
    throw new CheckoutServiceError('Selected payment method is invalid.', 400);
  }
  if (isZeroDue) {
    return normalized;
  }
  if (normalized === 'paypal' && paymentSettings.isPaypalEnabled === false) {
    throw new CheckoutServiceError('PayPal checkout is currently disabled.', 400);
  }
  if (
    normalized === 'card' &&
    (paymentSettings.isPaypalEnabled === false || paymentSettings.creditCardEnabled === false)
  ) {
    throw new CheckoutServiceError('Credit card checkout is currently disabled.', 400);
  }
  if (normalized === 'bank_transfer' && paymentSettings.isBankTransferEnabled === false) {
    throw new CheckoutServiceError('Manual bank transfer is currently disabled.', 400);
  }
  if (normalized === 'pay_on_arrival' && paymentSettings.isPayOnArrivalEnabled === false) {
    throw new CheckoutServiceError('Pay on arrival is currently disabled.', 400);
  }
  return normalized;
}

function buildInventoryUpdate(
  quote: AuthoritativeBookingQuote,
  date: string,
  selectedTime: string
):
  | {
      inventoryId: string;
      tourId: string;
      date: string;
      timeSlot: string;
      deltaTravelers: number;
      maxCapacity: number;
    }
  | undefined {
  const { tour, effectiveTotalTravelers, existingBooking, previousTravelers } = quote;
  const hasCapacityLimit = Boolean(tour.maxCapacity || tour.slotCapacity);
  if (!hasCapacityLimit) return undefined;

  const hasConfiguredSlots = Array.isArray(tour.timeSlots) && tour.timeSlots.length > 0;
  const effectiveMaxCapacity =
    hasConfiguredSlots && tour.slotCapacity && selectedTime
      ? Number(tour.slotCapacity)
      : Number(tour.maxCapacity || 999);
  if (!Number.isFinite(effectiveMaxCapacity) || effectiveMaxCapacity <= 0) {
    return undefined;
  }

  const slotKey = hasConfiguredSlots && selectedTime ? selectedTime : 'daily';
  const inventoryId = `${tour.id}_${date}_${slotKey}`;

  let deltaTravelers = effectiveTotalTravelers;
  if (existingBooking) {
    const prevDate = String(existingBooking.date || '').trim();
    const prevSlot = hasConfiguredSlots
      ? String(existingBooking.time || '').trim() || 'daily'
      : 'daily';
    if (prevDate === date && prevSlot === slotKey) {
      deltaTravelers = effectiveTotalTravelers - previousTravelers;
    }
  }

  if (deltaTravelers === 0) return undefined;

  return {
    inventoryId,
    tourId: tour.id,
    date,
    timeSlot: slotKey,
    deltaTravelers,
    maxCapacity: Math.floor(effectiveMaxCapacity),
  };
}

function buildReleaseInventoryUpdate(
  quote: AuthoritativeBookingQuote,
  date: string,
  selectedTime: string
): { inventoryId: string; deltaTravelers: number } | undefined {
  const { tour, existingBooking, previousTravelers } = quote;
  if (!existingBooking || previousTravelers <= 0) return undefined;
  const hasCapacityLimit = Boolean(tour.maxCapacity || tour.slotCapacity);
  if (!hasCapacityLimit) return undefined;

  const hasConfiguredSlots = Array.isArray(tour.timeSlots) && tour.timeSlots.length > 0;
  const slotKey = hasConfiguredSlots && selectedTime ? selectedTime : 'daily';
  const prevDate = String(existingBooking.date || '').trim();
  const prevSlot = hasConfiguredSlots
    ? String(existingBooking.time || '').trim() || 'daily'
    : 'daily';
  if (!prevDate || (prevDate === date && prevSlot === slotKey)) {
    return undefined;
  }

  return {
    inventoryId: `${tour.id}_${prevDate}_${prevSlot}`,
    deltaTravelers: previousTravelers,
  };
}

async function computeCheckoutQuoteHash(
  quote: AuthoritativeBookingQuote,
  input: BookingCheckoutInput,
  callerUid: string | null
): Promise<string> {
  const canonical = JSON.stringify({
    tourId: quote.tour.id,
    packageName: quote.selectedPackage.name,
    date: String(input.date || '').trim(),
    time: quote.selectedTime,
    bookingModel: quote.activeBookingModel,
    adults: quote.adults,
    children: quote.children,
    singleCount: quote.singleTandemCalc.singleCount,
    tandemCount: quote.singleTandemCalc.tandemCount,
    transportId: quote.selectedTransport?.id || null,
    extendedStopIds: quote.selectedExtendedStops.map((s) => s.id).sort(),
    addOns: quote.selectedAddOns
      .map((a) => ({ id: a.id, quantity: a.quantity }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    couponId: quote.appliedCouponId || null,
    existingBookingId: quote.existingBooking?.id || null,
    grandTotal: quote.grandTotal.toFixed(2),
    amountPaid: quote.amountPaid.toFixed(2),
    amountToPay: quote.amountToPay.toFixed(2),
    email: String(input.customerData?.email || '').trim().toLowerCase(),
    callerUid: callerUid || 'anonymous',
  });
  return sha256Hex(canonical);
}

export async function validateCouponServer(
  rawCode: string,
  packageTotal: number,
  env?: CheckoutServerEnv
): Promise<{
  valid: boolean;
  error?: string;
  coupon?: {
    id: string;
    code: string;
    discountType: 'percentage' | 'fixed';
    discountValue: number;
    minBookingValue: number;
  };
}> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code || code.length > 48 || !/^[A-Z0-9_-]+$/.test(code)) {
    return { valid: false, error: 'Invalid or expired coupon code.' };
  }

  const db = getAdminDb(env);
  const snap = await db.collection('coupons').where('code', '==', code).get();
  if (snap.empty) {
    return { valid: false, error: 'Invalid or expired coupon code.' };
  }

  const docSnap = snap.docs.find((d: any) => d.data()?.isActive === true) || snap.docs[0];
  const data = docSnap.data() || {};

  if (data.isActive !== true) {
    return { valid: false, error: 'Invalid or expired coupon code.' };
  }
  if (isCouponExpired(data)) {
    return { valid: false, error: 'This coupon code has expired.' };
  }
  const maxUses = Number(data.maxUses ?? 0);
  const usedCount = Number(data.usedCount ?? 0);
  if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) {
    return { valid: false, error: 'This coupon code has reached its redemption limit.' };
  }

  const minBookingValue = Math.max(0, Number(data.minBookingValue ?? 0) || 0);
  if (minBookingValue > 0 && (!Number.isFinite(packageTotal) || packageTotal < minBookingValue)) {
    return {
      valid: false,
      error: `Minimum booking value for this coupon is $${minBookingValue.toFixed(2)}.`,
    };
  }

  const discountType: 'percentage' | 'fixed' =
    data.discountType === 'fixed' ? 'fixed' : 'percentage';
  const rawVal = Math.max(0, Number(data.discountValue ?? 0) || 0);
  const discountValue = discountType === 'percentage' ? Math.min(100, rawVal) : rawVal;

  return {
    valid: true,
    coupon: {
      id: docSnap.id,
      code,
      discountType,
      discountValue,
      minBookingValue,
    },
  };
}

function collectAvailableAddOnsForTour(
  tour: Tour,
  globalAddOnPool: AddOn[]
): AddOn[] {
  const normalize = (item: AddOn): AddOn => ({
    ...item,
    id: item.id || item.name,
    price: Math.max(0, Number(item.price) || 0),
    unit:
      item.unit === 'per booking' ||
      item.unit === 'per car' ||
      item.unit === 'per item'
        ? item.unit
        : 'per person',
    category: item.category || 'other',
  });

  const byId = new Map<string, AddOn>();

  for (const item of tour.customAddOns || []) {
    if (!item || !item.name) continue;
    const norm = normalize({ ...item, scope: 'tour' });
    byId.set(norm.id, norm);
  }

  for (const item of tour.addOns || []) {
    if (!item || !item.name) continue;
    const norm = normalize(item);
    if (!byId.has(norm.id)) {
      byId.set(norm.id, norm);
    }
  }

  const allowedGlobalIds = new Set(tour.addOnIds || []);
  for (const globalItem of globalAddOnPool) {
    if (!globalItem || !globalItem.id) continue;
    if (!allowedGlobalIds.has(globalItem.id)) continue;
    if ((globalItem as any).isActive === false) continue;
    const norm = normalize({ ...globalItem, scope: 'global' });
    byId.set(norm.id, norm);
  }

  return Array.from(byId.values());
}

export async function computeAuthoritativeBookingQuote(
  input: BookingCheckoutInput,
  caller: VerifiedSessionDetails | null,
  env?: CheckoutServerEnv
): Promise<AuthoritativeBookingQuote> {
  if (!input || typeof input !== 'object') {
    throw new CheckoutServiceError('Invalid checkout payload.', 400);
  }
  const tourId = String(input.tourId || '').trim();
  const packageName = String(input.packageName || '').trim();
  const date = String(input.date || '').trim();
  const selectedTime = String(input.time || '').trim();

  if (!tourId) throw new CheckoutServiceError('Missing tour ID.', 400);
  if (!packageName) throw new CheckoutServiceError('Please select a tour package.', 400);
  if (!isValidCalendarDate(date)) {
    throw new CheckoutServiceError('Please choose a valid calendar date (YYYY-MM-DD).', 400);
  }
  if (isDateInPast(date)) {
    throw new CheckoutServiceError('Booking date cannot be in the past.', 400);
  }

  const fullName = String(input.customerData?.fullName || '').trim();
  const email = String(input.customerData?.email || '').trim().toLowerCase();
  const phone = String(input.customerData?.phone || '').trim();
  if (!fullName || fullName.length > 160) {
    throw new CheckoutServiceError('A valid guest full name is required.', 400);
  }
  if (!isValidEmail(email)) {
    throw new CheckoutServiceError('A valid guest email address is required.', 400);
  }
  if (!phone || phone.length > 40) {
    throw new CheckoutServiceError('A valid phone number is required.', 400);
  }

  const db = getAdminDb(env);

  // Fetch tour document and verify it is publicly bookable
  const tourSnap = await db.collection('tours').doc(tourId).get();
  if (!tourSnap.exists) {
    throw new CheckoutServiceError('Selected tour was not found.', 404);
  }
  const tour = { id: tourSnap.id, ...(tourSnap.data() || {}) } as Tour;
  const tourStatus = String((tour as any).status || 'published').trim().toLowerCase();
  if (tourStatus !== 'published' && tourStatus !== 'active') {
    throw new CheckoutServiceError('Selected tour is currently unavailable for booking.', 400);
  }

  // Validate selected time slot: enforce strict allowlist when tour.timeSlots is configured,
  // or accept a safely formatted start time (e.g. "08:00", "09:30 AM") when flexible departures apply.
  let effectiveSelectedTime = '';
  const allowedSlots = Array.isArray(tour.timeSlots)
    ? tour.timeSlots
        .map((slot: any) =>
          typeof slot === 'string'
            ? slot.trim()
            : String(slot?.time || slot?.label || '').trim()
        )
        .filter(Boolean)
    : [];

  if (allowedSlots.length > 0) {
    if (!selectedTime || !allowedSlots.includes(selectedTime)) {
      throw new CheckoutServiceError('Please select a valid available time slot for this tour.', 400);
    }
    effectiveSelectedTime = selectedTime;
  } else if (selectedTime) {
    if (selectedTime.length > 16 || !/^[0-9]{1,2}:[0-9]{2}(\s?(AM|PM))?$/i.test(selectedTime)) {
      throw new CheckoutServiceError('Please select a valid start time.', 400);
    }
    effectiveSelectedTime = selectedTime;
  }

  const selectedPackage = (tour.packages || []).find((p) => p?.name === packageName);
  if (!selectedPackage) {
    throw new CheckoutServiceError('Selected tour package is no longer available.', 400);
  }

  // Optional existing booking (upgrade flow) — strict ownership & state verification
  let existingBooking: (Booking & { id: string }) | null = null;
  let previousTravelers = 0;
  if (input.existingBookingId) {
    const existingId = String(input.existingBookingId).trim();
    const existingSnap = await db.collection('bookings').doc(existingId).get();
    if (!existingSnap.exists) {
      throw new CheckoutServiceError('Referenced booking for upgrade was not found.', 404);
    }
    const existingData = {
      id: existingSnap.id,
      ...(existingSnap.data() || {}),
    } as Booking & { id: string };

    if (existingData.status === 'cancelled' || (existingData.status as string) === 'refunded') {
      throw new CheckoutServiceError('Cancelled or refunded bookings cannot be upgraded.', 400);
    }
    if (existingData.tourId !== tour.id) {
      throw new CheckoutServiceError('Upgrades must stay on the same tour reservation.', 400);
    }

    const existingEmail = String(existingData.customerData?.email || '').trim().toLowerCase();
    const isAdmin = caller?.role === 'admin' || caller?.role === 'superadmin';
    const isAuthenticatedOwner = Boolean(
      caller &&
        (existingData.userId === caller.uid ||
          (caller.emailVerified === true &&
            existingEmail &&
            existingEmail === caller.email.toLowerCase()))
    );
    const isAccountBoundBooking = Boolean(
      existingData.userId && existingData.userId !== 'anonymous'
    );

    if (!isAdmin && !isAuthenticatedOwner) {
      // Never allow email-only bypass on account-owned bookings; for anonymous bookings require signed voucher token + email
      const validGuestToken =
        !isAccountBoundBooking &&
        existingEmail !== '' &&
        existingEmail === email &&
        (await verifyBookingVoucherToken(existingId, input.existingBookingToken, env));

      if (!validGuestToken) {
        throw new CheckoutServiceError('Unauthorized to modify the referenced booking.', 403);
      }
    }

    existingBooking = existingData;
    const prevAdults = Math.max(0, Number(existingData.participants?.adults || 0));
    const prevChildren = Math.max(0, Number(existingData.participants?.children || 0));
    previousTravelers = prevAdults + prevChildren;
  }

  // Fetch caller profile (for verified agent discountRate)
  let callerProfile: (UserProfile & { uid: string }) | null = null;
  if (caller?.uid) {
    const userSnap = await db.collection('users').doc(caller.uid).get();
    if (userSnap.exists) {
      callerProfile = { uid: caller.uid, ...(userSnap.data() || {}) } as UserProfile & {
        uid: string;
      };
    }
  }

  // Resolve booking model & compute package total
  const pkgModel = resolvePackageBookingModel(selectedPackage, tour);
  const requestedModel = input.bookingModel === 'single_tandem' ? 'single_tandem' : 'tiered';
  const activeBookingModel: 'tiered' | 'single_tandem' =
    pkgModel === 'single_tandem'
      ? 'single_tandem'
      : pkgModel === 'both'
        ? requestedModel
        : 'tiered';

  const adults = clampInt(input.adults, 1, 50, 1);
  const children = clampInt(input.children, 0, 50, 0);
  const rawSingle = clampInt(input.singleCount, 0, 50, 0);
  const rawTandem = clampInt(input.tandemCount, 0, 50, 0);

  const stCfg = normalizeSingleTandemPricing(selectedPackage.singleTandem);
  const effSingle =
    activeBookingModel === 'single_tandem' &&
    rawSingle === 0 &&
    rawTandem === 0 &&
    stCfg.singleEnabled
      ? 1
      : rawSingle;
  const effTandem =
    activeBookingModel === 'single_tandem' &&
    rawSingle === 0 &&
    rawTandem === 0 &&
    !stCfg.singleEnabled &&
    stCfg.tandemEnabled
      ? 1
      : rawTandem;

  const singleTandemCalc = calculateSingleTandemBreakdown(
    selectedPackage.singleTandem,
    effSingle,
    effTandem
  );

  let packageTotal = 0;
  let adultRate = 0;
  let childRate = 0;
  let effectiveTotalTravelers = adults + children;

  if (activeBookingModel === 'single_tandem') {
    if (singleTandemCalc.totalTravelers <= 0) {
      throw new CheckoutServiceError('Please select at least 1 ride unit.', 400);
    }
    packageTotal = roundMoney(singleTandemCalc.total);
    effectiveTotalTravelers = singleTandemCalc.totalTravelers;
  } else {
    const sortedTiers = [...(selectedPackage.tiers || [])]
      .filter((t) => t && Number.isFinite(Number(t.minParticipants)))
      .sort((a, b) => Number(a.minParticipants) - Number(b.minParticipants));

    if (sortedTiers.length === 0) {
      throw new CheckoutServiceError('Selected package has no valid pricing tiers configured.', 400);
    }

    const lowestMinParticipants = Math.max(1, Number(sortedTiers[0].minParticipants) || 1);
    if (adults + children < lowestMinParticipants) {
      throw new CheckoutServiceError(
        `This package requires at least ${lowestMinParticipants} participant${
          lowestMinParticipants === 1 ? '' : 's'
        }.`,
        400
      );
    }

    const adultTier =
      sortedTiers.find(
        (t) => adults >= Number(t.minParticipants) && adults <= Number(t.maxParticipants)
      ) ||
      (adults < Number(sortedTiers[0].minParticipants)
        ? sortedTiers[0]
        : sortedTiers[sortedTiers.length - 1]);
    const childTier =
      children > 0
        ? sortedTiers.find(
            (t) => children >= Number(t.minParticipants) && children <= Number(t.maxParticipants)
          ) ||
          (children < Number(sortedTiers[0].minParticipants)
            ? sortedTiers[0]
            : sortedTiers[sortedTiers.length - 1])
        : adultTier;

    adultRate = Math.max(0, Number(adultTier?.adultPrice) || 0);
    childRate = Math.max(0, Number(childTier?.childPrice) || 0);
    packageTotal = roundMoney(adultRate * adults + childRate * children);
    effectiveTotalTravelers = adults + children;
  }

  // Load global transports & global addons pools if needed
  const [globalTransportsSnap, globalAddOnsSnap] = await Promise.all([
    Array.isArray(tour.transportIds) && tour.transportIds.length > 0
      ? db.collection('globalTransports').get()
      : Promise.resolve({ docs: [] as any[] }),
    Array.isArray(tour.addOnIds) && tour.addOnIds.length > 0
      ? db.collection('globalAddOns').get()
      : Promise.resolve({ docs: [] as any[] }),
  ]);

  const globalTransportPool: TransportOption[] = globalTransportsSnap.docs.map((d: any) => ({
    id: d.id,
    ...(d.data() || {}),
  }));
  const globalAddOnPool: AddOn[] = globalAddOnsSnap.docs.map((d: any) => ({
    id: d.id,
    ...(d.data() || {}),
  }));

  const packageLogistics = getPackageLogisticsInfo(selectedPackage, tour);

  // Authoritative Transport Upgrade
  let selectedTransport: TransportOption | null = null;
  let transportTotal = 0;
  if (input.selectedTransportId) {
    if (!packageLogistics.allowTransportUpgrade) {
      throw new CheckoutServiceError(
        'Vehicle upgrade is not available for the selected package.',
        400
      );
    }
    const availableVehicles = resolveTourVehicleUpgrades(tour, globalTransportPool);
    const matched = availableVehicles.find((v) => v.id === input.selectedTransportId);
    if (!matched) {
      throw new CheckoutServiceError('Selected transport upgrade option is invalid.', 400);
    }
    if (
      matched.maxCapacity !== undefined &&
      matched.maxCapacity !== null &&
      effectiveTotalTravelers > matched.maxCapacity
    ) {
      throw new CheckoutServiceError(
        `Selected vehicle supports up to ${matched.maxCapacity} travelers.`,
        400
      );
    }
    selectedTransport = matched;
    transportTotal = roundMoney(calculateVehicleUpgradeTotal(matched, effectiveTotalTravelers));
  }

  // Authoritative Extended Itinerary Stops
  const availableStops = resolveTourExtendedStops(tour);
  const requestedStopIds = Array.from(
    new Set(
      Array.isArray(input.selectedExtendedStopIds)
        ? input.selectedExtendedStopIds.map((id) => String(id || '').trim()).filter(Boolean)
        : []
    )
  );
  if (requestedStopIds.length > 0 && !packageLogistics.allowExtendedItinerary) {
    throw new CheckoutServiceError(
      'Extended itinerary upgrades are not available for the selected package.',
      400
    );
  }
  if (
    typeof tour.maxExtendedStops === 'number' &&
    tour.maxExtendedStops > 0 &&
    requestedStopIds.length > tour.maxExtendedStops
  ) {
    throw new CheckoutServiceError(
      `You can add up to ${tour.maxExtendedStops} extra itinerary stops for this tour.`,
      400
    );
  }

  const selectedExtendedStops: SelectedExtendedStop[] = [];
  for (const stopId of requestedStopIds) {
    const matchedStop = availableStops.find((s) => s.id === stopId);
    if (!matchedStop) {
      throw new CheckoutServiceError(
        'One of the selected extended itinerary stops is invalid.',
        400
      );
    }
    const subtotal = roundMoney(calculateExtendedStopTotal(matchedStop, effectiveTotalTravelers));
    selectedExtendedStops.push({
      id: matchedStop.id,
      title: matchedStop.title,
      extraDuration: matchedStop.extraDuration,
      price: matchedStop.price,
      unit: matchedStop.unit,
      quantity: matchedStop.unit === 'per_person' ? effectiveTotalTravelers : 1,
      subtotal,
      image: matchedStop.image || '',
    });
  }
  const extendedItineraryTotal = roundMoney(
    selectedExtendedStops.reduce((sum, s) => sum + s.subtotal, 0)
  );

  // Authoritative Add-Ons / Extras
  const availableAddOns = collectAvailableAddOnsForTour(tour, globalAddOnPool);
  const addOnMap = new Map(availableAddOns.map((a) => [a.id, a]));
  const selectedAddOns: SelectedAddOn[] = [];
  const seenAddOnIds = new Set<string>();

  const requestedAddOnItems = Array.isArray(input.selectedAddOns) ? input.selectedAddOns : [];
  if (
    requestedAddOnItems.some((item) => String(item?.id || '').trim() !== '') &&
    !packageLogistics.allowAddOns
  ) {
    throw new CheckoutServiceError(
      'Add-ons and extras are not available for the selected package.',
      400
    );
  }

  for (const item of requestedAddOnItems) {
    const addonId = String(item?.id || '').trim();
    if (!addonId || seenAddOnIds.has(addonId)) continue;
    const serverAddon = addOnMap.get(addonId);
    if (!serverAddon) {
      throw new CheckoutServiceError('One of the selected extras is no longer available.', 400);
    }
    const qty = clampInt(item.quantity, 1, 99, 1);
    seenAddOnIds.add(addonId);
    selectedAddOns.push({
      id: serverAddon.id,
      name: serverAddon.name,
      price: roundMoney(serverAddon.price),
      quantity: qty,
      unit: serverAddon.unit,
      image: serverAddon.image || '',
    });
  }
  const addonsTotal = roundMoney(
    selectedAddOns.reduce((sum, a) => sum + a.price * a.quantity, 0)
  );

  // Authoritative Discounts (verified DB agent role OR validated coupon)
  let discount = 0;
  let agentDiscount = 0;
  let appliedCoupon: Coupon | null = null;
  let appliedCouponId: string | null = null;

  const requestedCouponCode = String(input.couponCode || '').trim().toUpperCase();
  const existingCouponCode = String(existingBooking?.couponCode || '').trim().toUpperCase();

  if (callerProfile?.role === 'agent' && Number(callerProfile.discountRate) > 0) {
    const safeRate = Math.max(0, Math.min(100, Number(callerProfile.discountRate) || 0));
    agentDiscount = roundMoney((packageTotal * safeRate) / 100);
    discount = agentDiscount;
  } else if (requestedCouponCode && requestedCouponCode !== existingCouponCode) {
    const couponCheck = await validateCouponServer(requestedCouponCode, packageTotal, env);
    if (!couponCheck.valid || !couponCheck.coupon) {
      throw new CheckoutServiceError(couponCheck.error || 'Invalid or expired coupon code.', 400);
    }
    appliedCouponId = couponCheck.coupon.id;
    appliedCoupon = {
      id: couponCheck.coupon.id,
      code: couponCheck.coupon.code,
      discountType: couponCheck.coupon.discountType,
      discountValue: couponCheck.coupon.discountValue,
      minBookingValue: couponCheck.coupon.minBookingValue,
      isActive: true,
    } as Coupon;
    if (couponCheck.coupon.discountType === 'percentage') {
      discount = roundMoney((packageTotal * couponCheck.coupon.discountValue) / 100);
    } else {
      discount = roundMoney(Math.min(packageTotal, couponCheck.coupon.discountValue));
    }
  } else if (existingBooking?.discountAmount && existingBooking.discountAmount > 0) {
    discount = roundMoney(Math.min(packageTotal, Number(existingBooking.discountAmount) || 0));
  }

  const grandTotal = roundMoney(
    Math.max(0, packageTotal + addonsTotal + extendedItineraryTotal + transportTotal - discount)
  );

  // Authoritative verified paid amount ONLY — never credit unpaid bookings or client-writable proposedUpdate!
  let amountPaid = 0;
  if (existingBooking) {
    const rawVerifiedPaid = (existingBooking as any).verifiedPaidAmount;
    if (typeof rawVerifiedPaid === 'number' && Number.isFinite(rawVerifiedPaid) && rawVerifiedPaid >= 0) {
      amountPaid = roundMoney(rawVerifiedPaid);
    } else if (
      existingBooking.paymentStatus === 'paid' &&
      existingBooking.status !== 'cancelled' &&
      (existingBooking.status as string) !== 'refunded'
    ) {
      amountPaid = roundMoney(Math.max(0, Number(existingBooking.totalAmount) || 0));
    }
  }
  const amountToPay = existingBooking
    ? roundMoney(Math.max(0, grandTotal - amountPaid))
    : grandTotal;

  // Supplier Commission & Earnings
  let merchantFee = 0;
  let supplierEarnings = 0;
  let supplierEmail = '';

  if (tour.supplierId) {
    try {
      const supplierSnap = await db.collection('users').doc(tour.supplierId).get();
      if (supplierSnap.exists) {
        const sData = (supplierSnap.data() || {}) as UserProfile;
        const rate = Math.max(0, Math.min(100, Number(sData.commissionRate ?? 10) || 10));
        merchantFee = roundMoney((grandTotal * rate) / 100);
        supplierEarnings = roundMoney(grandTotal - merchantFee);
        supplierEmail = sData.email || sData.publicEmail || '';
      } else {
        merchantFee = roundMoney((grandTotal * 10) / 100);
        supplierEarnings = roundMoney(grandTotal - merchantFee);
      }
    } catch {
      merchantFee = roundMoney((grandTotal * 10) / 100);
      supplierEarnings = roundMoney(grandTotal - merchantFee);
    }
  }
  if (!supplierEmail) {
    supplierEmail = (tour as any).supplierEmail || (tour as any).vendorEmail || '';
  }

  return {
    tour,
    selectedPackage,
    activeBookingModel,
    adults,
    children,
    singleTandemCalc,
    effectiveTotalTravelers,
    previousTravelers,
    packageLogistics,
    selectedTransport,
    selectedExtendedStops,
    selectedAddOns,
    appliedCoupon,
    appliedCouponId,
    packageTotal,
    transportTotal,
    extendedItineraryTotal,
    addonsTotal,
    discount,
    agentDiscount,
    grandTotal,
    amountPaid,
    amountToPay,
    merchantFee,
    supplierEarnings,
    supplierEmail,
    adultRate,
    childRate,
    existingBooking,
    callerProfile,
    selectedTime: effectiveSelectedTime,
  };
}

function buildBookingRecord(
  quote: AuthoritativeBookingQuote,
  input: BookingCheckoutInput,
  caller: VerifiedSessionDetails | null,
  paymentState: {
    paymentMethod: BookingCheckoutInput['paymentMethod'];
    paymentStatus: 'paid' | 'pending';
    status: 'confirmed' | 'pending';
    paymentId: string | null;
    verifiedPaidAmount: number;
  }
): Record<string, any> {
  const {
    tour,
    selectedPackage,
    activeBookingModel,
    adults,
    children,
    singleTandemCalc,
    packageLogistics,
    selectedTransport,
    selectedExtendedStops,
    selectedAddOns,
    appliedCoupon,
    packageTotal,
    transportTotal,
    extendedItineraryTotal,
    addonsTotal,
    discount,
    agentDiscount,
    grandTotal,
    merchantFee,
    supplierEarnings,
    supplierEmail,
    adultRate,
    childRate,
    existingBooking,
    callerProfile,
  } = quote;

  const needsPickupAddress =
    packageLogistics.transferMode === 'private_transfer' ||
    Boolean(selectedTransport?.upgradesToPrivate);

  const rawPickup = String(input.customerData.pickupAddress || '').trim().slice(0, 500);
  const resolvedPickupOrMeeting = needsPickupAddress
    ? rawPickup
    : rawPickup ||
      (packageLogistics.meetingPointMapUrl
        ? `${packageLogistics.meetingPointTitle} (${packageLogistics.meetingPointMapUrl})`
        : packageLogistics.meetingPointTitle);

  const nowIso = new Date().toISOString();

  // Never overwrite a non-anonymous owner's userId during an upgrade (e.g., admin-assisted upgrade)
  const preservedUserId =
    existingBooking?.userId && existingBooking.userId !== 'anonymous'
      ? existingBooking.userId
      : caller?.uid || 'anonymous';

  const existingPaymentIds: string[] = Array.isArray((existingBooking as any)?.paymentIds)
    ? (existingBooking as any).paymentIds.filter((p: any) => typeof p === 'string' && p.trim())
    : existingBooking?.paymentId
      ? [String(existingBooking.paymentId)]
      : [];
  const nextPaymentIds = Array.from(
    new Set(
      paymentState.paymentId
        ? [...existingPaymentIds, paymentState.paymentId]
        : existingPaymentIds
    )
  );

  return {
    tourId: tour.id,
    tourTitle: String(tour.title || ''),
    userId: preservedUserId,
    supplierId: tour.supplierId || null,
    supplierName: tour.supplierName || (tour as any).vendor || (tour as any).businessName || '',
    supplierEmail,
    customerData: {
      fullName: String(input.customerData.fullName || '').trim().slice(0, 160),
      email: String(input.customerData.email || '').trim().toLowerCase(),
      phone: String(input.customerData.phone || '').trim().slice(0, 40),
      nationality: String(input.customerData.nationality || '').trim().slice(0, 80),
      pickupAddress: resolvedPickupOrMeeting,
      specialRequirements: String(input.customerData.specialRequirements || '').trim().slice(0, 1500),
    },
    date: String(input.date).trim(),
    participants:
      activeBookingModel === 'single_tandem'
        ? { adults: singleTandemCalc.totalTravelers, children: 0 }
        : { adults, children },
    bookingModel: activeBookingModel,
    ...(activeBookingModel === 'single_tandem'
      ? {
          rideOptions: {
            singleCount: singleTandemCalc.singleCount,
            tandemCount: singleTandemCalc.tandemCount,
            singlePrice: singleTandemCalc.appliedSingleRate,
            tandemPrice: singleTandemCalc.appliedTandemRate,
            singleLabel: singleTandemCalc.config.singleLabel,
            tandemLabel: singleTandemCalc.config.tandemLabel,
            ...(singleTandemCalc.matchedTierLabel
              ? { tierLabel: singleTandemCalc.matchedTierLabel }
              : {}),
          },
        }
      : {}),
    time: quote.selectedTime,
    packageName: selectedPackage.name,
    packageSnapshot: {
      name: selectedPackage.name,
      transferMode: packageLogistics.transferMode,
      ...(typeof packageLogistics.ticketsIncluded === 'boolean'
        ? { ticketsIncluded: packageLogistics.ticketsIncluded }
        : {}),
      ...(packageLogistics.transferMode !== 'private_transfer'
        ? {
            meetingPoint: packageLogistics.meetingPointTitle,
            meetingPointMapUrl: packageLogistics.meetingPointMapUrl,
          }
        : {
            pickupCoverage: packageLogistics.pickupCoverage,
          }),
      ...(packageLogistics.transferMode !== 'meet_on_location'
        ? { baseVehicleLabel: packageLogistics.baseVehicleLabel }
        : {}),
    },
    selectedTransport: selectedTransport
      ? {
          id: selectedTransport.id,
          name: selectedTransport.name,
          type: selectedTransport.type || 'private',
          price: selectedTransport.price,
          ...(selectedTransport.priceType !== undefined
            ? { priceType: selectedTransport.priceType }
            : {}),
          ...(selectedTransport.maxCapacity !== undefined
            ? { maxCapacity: selectedTransport.maxCapacity }
            : {}),
          carType: selectedTransport.carType || selectedTransport.name,
          ...(selectedTransport.upgradesToPrivate !== undefined
            ? { upgradesToPrivate: selectedTransport.upgradesToPrivate }
            : {}),
          isUpgrade: true,
        }
      : null,
    transportTotal,
    selectedExtendedStops,
    extendedItineraryTotal,
    selectedAddOns,
    totalAmount: grandTotal,
    verifiedPaidAmount: roundMoney(Math.max(0, paymentState.verifiedPaidAmount)),
    proposedUpdate: null,
    couponCode: appliedCoupon?.code || existingBooking?.couponCode || '',
    discountAmount: discount,
    agentDiscount,
    merchantFee,
    supplierEarnings,
    bookedBy:
      existingBooking?.bookedBy ||
      (callerProfile
        ? {
            uid: callerProfile.uid,
            name:
              callerProfile.displayName || caller?.displayName || input.customerData.fullName,
            email: callerProfile.email || caller?.email || '',
            role: callerProfile.role || 'customer',
          }
        : {
            uid: 'anonymous',
            name: String(input.customerData.fullName || '').trim().slice(0, 160),
            email: String(input.customerData.email || '').trim().toLowerCase(),
            role: 'customer',
          }),
    status: paymentState.status,
    updatedAt: nowIso,
    paymentId: paymentState.paymentId || existingBooking?.paymentId || null,
    paymentIds: nextPaymentIds,
    paymentMethod: paymentState.paymentMethod,
    paymentStatus: paymentState.paymentStatus,
    payoutStatus: existingBooking?.payoutStatus || 'pending',
    pricingBreakdown:
      activeBookingModel === 'single_tandem'
        ? {
            adultRate: 0,
            childRate: 0,
            singleRate: singleTandemCalc.appliedSingleRate,
            tandemRate: singleTandemCalc.appliedTandemRate,
            singleCount: singleTandemCalc.singleCount,
            tandemCount: singleTandemCalc.tandemCount,
            packageTotal,
            transportTotal,
            extendedItineraryTotal,
            extrasTotal: addonsTotal,
          }
        : {
            adultRate,
            childRate,
            packageTotal,
            transportTotal,
            extendedItineraryTotal,
            extrasTotal: addonsTotal,
          },
  };
}

function sanitizeForD1(value: any): any {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForD1(item));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = sanitizeForD1(v);
      }
    }
    return out;
  }
  return String(value);
}

async function finalizeBookingWithAtomicOrFallback(params: {
  bookingId: string;
  isUpgrade: boolean;
  bookingData: Record<string, any>;
  inventoryUpdate?: {
    inventoryId: string;
    tourId: string;
    date: string;
    timeSlot: string;
    deltaTravelers: number;
    maxCapacity: number;
  };
  releaseInventoryUpdate?: {
    inventoryId: string;
    deltaTravelers: number;
  };
  couponId?: string | null;
  paypalOrderId?: string;
  paypalCaptureId?: string;
  env?: CheckoutServerEnv;
}): Promise<{ ok: boolean; bookingId?: string; bookingData?: Record<string, any>; error?: string; errorCode?: string; code?: number }> {
  const cleanBookingData = sanitizeForD1(params.bookingData);
  return d1FinalizeBookingAtomic(
    {
      bookingId: params.bookingId,
      isUpgrade: params.isUpgrade,
      bookingData: cleanBookingData,
      ...(params.inventoryUpdate ? { inventoryUpdate: params.inventoryUpdate } : {}),
      ...(params.releaseInventoryUpdate
        ? { releaseInventoryUpdate: params.releaseInventoryUpdate }
        : {}),
      ...(params.couponId ? { couponId: params.couponId } : {}),
      ...(params.paypalOrderId ? { paypalOrderId: params.paypalOrderId } : {}),
      ...(params.paypalCaptureId ? { paypalCaptureId: params.paypalCaptureId } : {}),
    },
    params.env
  );
}

async function claimPayPalOrderWithAtomicOrFallback(params: {
  orderId: string;
  expectedQuoteHash: string;
  inventoryCheck?: {
    inventoryId: string;
    deltaTravelers: number;
    maxCapacity: number;
  };
  couponId?: string | null;
  env?: CheckoutServerEnv;
}): Promise<{ ok: boolean; error?: string; code?: number }> {
  return d1ClaimPayPalOrderAtomic(
    {
      orderId: params.orderId,
      expectedQuoteHash: params.expectedQuoteHash,
      ...(params.inventoryCheck ? { inventoryCheck: params.inventoryCheck } : {}),
      ...(params.couponId ? { couponId: params.couponId } : {}),
    },
    params.env
  );
}

/**
 * Persists a booking for non-PayPal methods (bank_transfer / pay_on_arrival)
 * or a genuinely $0-balance booking (100% coupon/agent discount or already fully paid upgrade).
 * Never marks an unpaid booking as "paid".
 */
export async function createVerifiedBookingServer(
  input: BookingCheckoutInput,
  caller: VerifiedSessionDetails | null,
  env?: CheckoutServerEnv
): Promise<{ booking: Record<string, any>; isUpgrade: boolean; voucherToken: string }> {
  const quote = await computeAuthoritativeBookingQuote(input, caller, env);
  const paymentSettings = await getPaymentSettings(env);
  const isZeroDue = quote.amountToPay <= 0;
  const method = assertPaymentMethodAllowed(input.paymentMethod, paymentSettings, isZeroDue);

  if (method !== 'bank_transfer' && method !== 'pay_on_arrival' && !isZeroDue) {
    throw new CheckoutServiceError(
      'Online payments must be verified through the PayPal checkout flow.',
      400
    );
  }

  // Only mark as paid if grandTotal is $0 or verifiedPaidAmount genuinely covers the full grandTotal
  const isFullyPaid = quote.grandTotal <= 0 || quote.amountPaid >= quote.grandTotal;
  const paymentStatus: 'paid' | 'pending' = isFullyPaid ? 'paid' : 'pending';
  const bookingRecord = buildBookingRecord(quote, input, caller, {
    paymentMethod: method,
    paymentStatus,
    status: 'confirmed',
    paymentId: quote.existingBooking?.paymentId || null,
    verifiedPaidAmount: quote.amountPaid,
  });

  const isUpgrade = Boolean(quote.existingBooking);
  const bookingId = quote.existingBooking?.id || generateSecureBookingId(12);
  const bookingDate = String(input.date).trim();
  const inventoryUpdate = buildInventoryUpdate(quote, bookingDate, quote.selectedTime);
  const releaseInventoryUpdate = buildReleaseInventoryUpdate(quote, bookingDate, quote.selectedTime);

  if (!isD1ServerConfigured(env)) {
    throw new CheckoutServiceError('Checkout service is temporarily unavailable.', 503);
  }
  const result = await finalizeBookingWithAtomicOrFallback({
    bookingId,
    isUpgrade,
    bookingData: bookingRecord,
    inventoryUpdate,
    releaseInventoryUpdate,
    couponId: quote.appliedCouponId,
    env,
  });

  if (!result?.ok) {
    throw new CheckoutServiceError(
      result?.error || 'Could not finalize booking. Please try again.',
      Number(result?.code) || 400
    );
  }

  const voucherToken = await createBookingVoucherToken(bookingId, env);
  return {
    booking: sanitizeBookingForGuest(bookingId, result.bookingData || bookingRecord),
    isUpgrade,
    voucherToken,
  };
}

// --- PayPal REST API v2 Server Verification ---

async function resolvePayPalConfig(env?: CheckoutServerEnv): Promise<{
  mode: 'live' | 'sandbox';
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  paymentSettings: Record<string, any>;
}> {
  const data = await getPaymentSettings(env);
  const mode: 'live' | 'sandbox' = data.paypalMode === 'live' ? 'live' : 'sandbox';

  const clientId =
    mode === 'live'
      ? String(data.paypalClientId || getEnvValue('PAYPAL_CLIENT_ID', env) || '').trim()
      : String(
          data.paypalSandboxClientId || getEnvValue('PAYPAL_SANDBOX_CLIENT_ID', env) || ''
        ).trim();

  // Strictly separate sandbox and live secrets — never fall back to live secret in sandbox mode
  const clientSecret =
    mode === 'live'
      ? getEnvValue('PAYPAL_CLIENT_SECRET', env)
      : getEnvValue('PAYPAL_SANDBOX_CLIENT_SECRET', env);

  if (!clientId || !clientSecret) {
    throw new CheckoutServiceError(
      'PayPal checkout is temporarily unavailable. Please choose another payment method or contact support.',
      503
    );
  }

  return {
    mode,
    baseUrl:
      mode === 'live'
        ? 'https://api-m.paypal.com'
        : 'https://api-m.sandbox.paypal.com',
    clientId,
    clientSecret,
    paymentSettings: data,
  };
}

async function getPayPalAccessToken(
  cfg: {
    baseUrl: string;
    clientId: string;
    clientSecret: string;
  },
  isAdminDiagnostics = false
): Promise<string> {
  const basic = btoa(`${cfg.clientId}:${cfg.clientSecret}`);
  const res = await fetch(`${cfg.baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || !body?.access_token) {
    console.error('[PayPal OAuth Error]', res.status, body?.error, body?.error_description);
    if (isAdminDiagnostics && body?.error === 'invalid_client') {
      throw new CheckoutServiceError(
        'PayPal rejected the Client ID or Server Secret (invalid_client). Confirm that your Client ID in Admin Settings and server secret match the same REST API App and mode (Live vs Sandbox).',
        502
      );
    }
    throw new CheckoutServiceError(
      'Unable to authenticate with PayPal payment gateway. Please try another payment method.',
      502
    );
  }
  return String(body.access_token);
}

export async function testPayPalConnectionServer(env?: CheckoutServerEnv): Promise<{
  ok: boolean;
  mode: 'live' | 'sandbox';
  clientIdConfigured: boolean;
  secretConfigured: boolean;
  message: string;
}> {
  const data = await getPaymentSettings(env);
  const mode: 'live' | 'sandbox' = data.paypalMode === 'live' ? 'live' : 'sandbox';

  const clientId =
    mode === 'live'
      ? String(data.paypalClientId || getEnvValue('PAYPAL_CLIENT_ID', env) || '').trim()
      : String(
          data.paypalSandboxClientId || getEnvValue('PAYPAL_SANDBOX_CLIENT_ID', env) || ''
        ).trim();

  const clientSecret =
    mode === 'live'
      ? getEnvValue('PAYPAL_CLIENT_SECRET', env)
      : getEnvValue('PAYPAL_SANDBOX_CLIENT_SECRET', env);

  if (!clientId) {
    return {
      ok: false,
      mode,
      clientIdConfigured: false,
      secretConfigured: Boolean(clientSecret),
      message: `No ${mode} PayPal Client ID is saved in Admin Settings.`,
    };
  }
  if (!clientSecret) {
    return {
      ok: false,
      mode,
      clientIdConfigured: true,
      secretConfigured: false,
      message: `Server secret ${
        mode === 'live' ? 'PAYPAL_CLIENT_SECRET' : 'PAYPAL_SANDBOX_CLIENT_SECRET'
      } is not set in your server / Cloudflare Worker environment variables.`,
    };
  }

  try {
    await getPayPalAccessToken(
      {
        baseUrl:
          mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com',
        clientId,
        clientSecret,
      },
      true
    );
    return {
      ok: true,
      mode,
      clientIdConfigured: true,
      secretConfigured: true,
      message: `Connected to PayPal ${mode.toUpperCase()} Orders v2 API successfully.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      mode,
      clientIdConfigured: true,
      secretConfigured: true,
      message: err?.message || 'PayPal OAuth verification failed.',
    };
  }
}

export async function createPayPalOrderServer(
  input: BookingCheckoutInput,
  caller: VerifiedSessionDetails | null,
  env?: CheckoutServerEnv
): Promise<{ orderId: string; amount: string; currency: 'USD' }> {
  const quote = await computeAuthoritativeBookingQuote(input, caller, env);
  if (quote.amountToPay <= 0) {
    throw new CheckoutServiceError(
      'No balance is due for this booking. Complete booking without PayPal.',
      400
    );
  }

  const cfg = await resolvePayPalConfig(env);
  const requestedMethod = input.paymentMethod === 'card' ? 'card' : 'paypal';
  assertPaymentMethodAllowed(requestedMethod, cfg.paymentSettings, false);

  // Pre-check inventory capacity before creating a PayPal order
  const bookingDate = String(input.date).trim();
  const invCheck = buildInventoryUpdate(quote, bookingDate, quote.selectedTime);
  if (invCheck && invCheck.deltaTravelers > 0) {
    const db = getAdminDb(env);
    const invSnap = await db.collection('inventory').doc(invCheck.inventoryId).get();
    const currentBooked = invSnap.exists ? Number(invSnap.data()?.bookedCount || 0) : 0;
    if (currentBooked + invCheck.deltaTravelers > invCheck.maxCapacity) {
      const spotsLeft = Math.max(0, invCheck.maxCapacity - currentBooked);
      throw new CheckoutServiceError(
        `Insufficient capacity. Only ${spotsLeft} spot${spotsLeft === 1 ? '' : 's'} left for this selection.`,
        409
      );
    }
  }

  const accessToken = await getPayPalAccessToken(cfg);
  const amountStr = quote.amountToPay.toFixed(2);
  const description = `${quote.tour.title} - ${quote.selectedPackage.name}`.slice(0, 127);
  const quoteHash = await computeCheckoutQuoteHash(quote, input, caller?.uid || null);
  const idempotencyKey = `ord-${generateSecureBookingId(16)}`;

  const res = await fetch(`${cfg.baseUrl}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': idempotencyKey,
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          description,
          custom_id: quoteHash.slice(0, 32),
          amount: {
            currency_code: 'USD',
            value: amountStr,
          },
        },
      ],
    }),
  });

  const orderData: any = await res.json().catch(() => ({}));
  if (!res.ok || !orderData?.id) {
    console.error('[PayPal Create Order Error]', res.status, orderData);
    throw new CheckoutServiceError(
      'Failed to initialize PayPal order. Please try again.',
      502
    );
  }

  const orderId = String(orderData.id);
  const db = getAdminDb(env);
  try {
    await db.collection('paypal_orders').doc(orderId).set({
      orderId,
      quoteHash,
      tourId: quote.tour.id,
      date: bookingDate,
      time: quote.selectedTime,
      amountToPay: quote.amountToPay,
      grandTotal: quote.grandTotal,
      existingBookingId: quote.existingBooking?.id || null,
      callerUid: caller?.uid || 'anonymous',
      status: 'created',
      createdAt: new Date().toISOString(),
    });
  } catch (err: any) {
    throw err;
  }

  return {
    orderId,
    amount: amountStr,
    currency: 'USD',
  };
}

export async function capturePayPalOrderServer(
  orderId: string,
  input: BookingCheckoutInput,
  caller: VerifiedSessionDetails | null,
  env?: CheckoutServerEnv
): Promise<{
  booking: Record<string, any>;
  isUpgrade: boolean;
  captureId: string;
  voucherToken: string;
}> {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId || !/^[A-Za-z0-9_-]{8,64}$/.test(cleanOrderId)) {
    throw new CheckoutServiceError('Invalid PayPal order ID.', 400);
  }

  const quote = await computeAuthoritativeBookingQuote(input, caller, env);
  const cfg = await resolvePayPalConfig(env);
  const requestedMethod = input.paymentMethod === 'card' ? 'card' : 'paypal';
  assertPaymentMethodAllowed(requestedMethod, cfg.paymentSettings, false);

  const bookingDate = String(input.date).trim();
  const quoteHash = await computeCheckoutQuoteHash(quote, input, caller?.uid || null);
  const inventoryUpdate = buildInventoryUpdate(quote, bookingDate, quote.selectedTime);
  const releaseInventoryUpdate = buildReleaseInventoryUpdate(quote, bookingDate, quote.selectedTime);

  if (!isD1ServerConfigured(env)) {
    throw new CheckoutServiceError('Checkout service is temporarily unavailable.', 503);
  }

  // Atomically claim the server-created PayPal order BEFORE calling PayPal /capture
  const claimResult = await claimPayPalOrderWithAtomicOrFallback({
    orderId: cleanOrderId,
    expectedQuoteHash: quoteHash,
    ...(inventoryUpdate && inventoryUpdate.deltaTravelers > 0
      ? {
          inventoryCheck: {
            inventoryId: inventoryUpdate.inventoryId,
            deltaTravelers: inventoryUpdate.deltaTravelers,
            maxCapacity: inventoryUpdate.maxCapacity,
          },
        }
      : {}),
    couponId: quote.appliedCouponId,
    env,
  });

  if (!claimResult?.ok) {
    throw new CheckoutServiceError(
      claimResult?.error || 'This PayPal checkout session is no longer valid.',
      Number(claimResult?.code) || 400
    );
  }

  const markOrderStatus = async (status: string, extra?: Record<string, any>) => {
    const db = getAdminDb(env);
    await db
      .collection('paypal_orders')
      .doc(cleanOrderId)
      .update({ status, ...(extra || {}), updatedAt: new Date().toISOString() })
      .catch(() => {});
  };

  let captureData: any = {};
  let res: Response;
  try {
    const accessToken = await getPayPalAccessToken(cfg);
    res = await fetch(
      `${cfg.baseUrl}/v2/checkout/orders/${encodeURIComponent(cleanOrderId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
          'PayPal-Request-Id': `cap-${cleanOrderId}`,
        },
        body: '{}',
      }
    );
    captureData = await res.json().catch(() => ({}));
  } catch (err) {
    await markOrderStatus('failed');
    throw err;
  }

  if (!res.ok || captureData?.status !== 'COMPLETED') {
    console.error('[PayPal Capture Order Error]', res.status, captureData);
    await markOrderStatus('failed');
    throw new CheckoutServiceError(
      'PayPal payment could not be verified as completed. No booking was finalized.',
      402
    );
  }

  const purchaseUnit = Array.isArray(captureData.purchase_units)
    ? captureData.purchase_units[0]
    : null;
  const capture = Array.isArray(purchaseUnit?.payments?.captures)
    ? purchaseUnit.payments.captures[0]
    : null;

  if (!capture || capture.status !== 'COMPLETED') {
    await markOrderStatus('failed');
    throw new CheckoutServiceError('PayPal payment capture did not complete.', 402);
  }

  const paidCurrency = String(capture.amount?.currency_code || '').toUpperCase();
  const paidValue = Number(capture.amount?.value || 0);
  if (
    paidCurrency !== 'USD' ||
    !Number.isFinite(paidValue) ||
    Math.abs(paidValue - quote.amountToPay) > 0.005
  ) {
    await markOrderStatus('capture_mismatch', { paidCurrency, paidValue });
    throw new CheckoutServiceError(
      'Captured PayPal payment amount does not match the authoritative booking total.',
      402
    );
  }

  // Verify custom_id binding if PayPal returned it
  const returnedCustomId = String(capture.custom_id || purchaseUnit?.custom_id || '').trim();
  if (returnedCustomId && returnedCustomId !== quoteHash.slice(0, 32)) {
    await markOrderStatus('capture_mismatch', { returnedCustomId });
    throw new CheckoutServiceError(
      'PayPal payment reference does not match the active checkout quote.',
      400
    );
  }

  const captureId = String(capture.id || cleanOrderId);
  const newVerifiedPaidAmount = roundMoney(quote.amountPaid + paidValue);
  const isUpgrade = Boolean(quote.existingBooking);
  const bookingId = quote.existingBooking?.id || generateSecureBookingId(12);

  const bookingRecord = buildBookingRecord(quote, input, caller, {
    paymentMethod: requestedMethod,
    paymentStatus: newVerifiedPaidAmount >= quote.grandTotal ? 'paid' : 'pending',
    status: 'confirmed',
    paymentId: captureId,
    verifiedPaidAmount: newVerifiedPaidAmount,
  });

  let finalResult: any;
  try {
    finalResult = await finalizeBookingWithAtomicOrFallback({
      bookingId,
      isUpgrade,
      bookingData: bookingRecord,
      inventoryUpdate,
      releaseInventoryUpdate,
      couponId: quote.appliedCouponId,
      paypalOrderId: cleanOrderId,
      paypalCaptureId: captureId,
      env,
    });
  } catch (err) {
    await markOrderStatus('captured_finalization_error', { captureId, bookingId });
    throw err;
  }

  if (!finalResult?.ok) {
    await markOrderStatus('captured_finalization_failed', {
      captureId,
      bookingId,
      reason: finalResult?.error || 'unknown',
    });
    throw new CheckoutServiceError(
      finalResult?.error || 'Failed to finalize booking after payment capture.',
      Number(finalResult?.code) || 409
    );
  }

  const voucherToken = await createBookingVoucherToken(bookingId, env);
  return {
    booking: sanitizeBookingForGuest(bookingId, finalResult.bookingData || bookingRecord),
    isUpgrade,
    captureId,
    voucherToken,
  };
}

// --- Guest Booking Tracker & Signed Voucher Lookup ---

export function sanitizeBookingForGuest(
  id: string,
  data: Record<string, any>
): Record<string, any> {
  return {
    id,
    tourId: data.tourId || '',
    tourTitle: data.tourTitle || '',
    date: data.date || '',
    time: data.time || '',
    packageName: data.packageName || '',
    packageSnapshot: data.packageSnapshot || null,
    participants: data.participants || { adults: 1, children: 0 },
    bookingModel: data.bookingModel || 'tiered',
    rideOptions: data.rideOptions || undefined,
    selectedTransport: data.selectedTransport || null,
    transportTotal: Number(data.transportTotal || 0),
    selectedExtendedStops: Array.isArray(data.selectedExtendedStops)
      ? data.selectedExtendedStops
      : [],
    extendedItineraryTotal: Number(data.extendedItineraryTotal || 0),
    selectedAddOns: Array.isArray(data.selectedAddOns) ? data.selectedAddOns : [],
    totalAmount: Number(data.totalAmount || 0),
    discountAmount: Number(data.discountAmount || 0),
    couponCode: data.couponCode || '',
    status: data.status || 'pending',
    paymentStatus: data.paymentStatus || 'pending',
    paymentMethod: data.paymentMethod || '',
    pricingBreakdown: data.pricingBreakdown || undefined,
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null,
    hasSupplier: Boolean(
      (data.supplierId && data.supplierId !== 'admin') ||
        (typeof data.supplierEmail === 'string' && data.supplierEmail.trim() !== '')
    ),
    customerData: {
      fullName: data.customerData?.fullName || '',
      email: data.customerData?.email || '',
      phone: data.customerData?.phone || '',
      nationality: data.customerData?.nationality || '',
      pickupAddress: data.customerData?.pickupAddress || '',
      specialRequirements: data.customerData?.specialRequirements || '',
    },
  };
}

export async function trackBookingServer(
  rawBookingId: string,
  rawEmail: string,
  env?: CheckoutServerEnv
): Promise<{ booking: Record<string, any>; voucherToken: string }> {
  const bookingId = String(rawBookingId || '').trim().toUpperCase();
  const email = String(rawEmail || '').trim().toLowerCase();

  const uniformError =
    'No reservation matched that booking reference and email address. Please verify both and try again.';

  if (!bookingId || bookingId.length < 6 || bookingId.length > 48 || !isValidEmail(email)) {
    throw new CheckoutServiceError(uniformError, 404);
  }

  const db = getAdminDb(env);
  const snap = await db.collection('bookings').doc(bookingId).get();
  if (!snap.exists) {
    throw new CheckoutServiceError(uniformError, 404);
  }

  const data = snap.data() || {};
  const storedEmail = String(data.customerData?.email || '').trim().toLowerCase();
  if (!storedEmail || storedEmail !== email) {
    throw new CheckoutServiceError(uniformError, 404);
  }

  const voucherToken = await createBookingVoucherToken(snap.id, env);
  return {
    booking: sanitizeBookingForGuest(snap.id, data),
    voucherToken,
  };
}

export async function getBookingVoucherServer(
  rawBookingId: string,
  rawToken: string | undefined | null,
  caller: VerifiedSessionDetails | null,
  env?: CheckoutServerEnv
): Promise<{ booking: Record<string, any> }> {
  const bookingId = String(rawBookingId || '').trim();
  if (!bookingId || bookingId.length < 4 || bookingId.length > 64) {
    throw new CheckoutServiceError('Booking not found.', 404);
  }

  const db = getAdminDb(env);
  const snap = await db.collection('bookings').doc(bookingId).get();
  if (!snap.exists) {
    throw new CheckoutServiceError('Booking not found.', 404);
  }

  const data = snap.data() || {};
  const isAdmin = caller?.role === 'admin' || caller?.role === 'superadmin';
  const isOwningSupplier = Boolean(
    caller && caller.role === 'supplier' && data.supplierId === caller.uid
  );
  const storedEmail = String(data.customerData?.email || '').trim().toLowerCase();
  const isOwner = Boolean(
    caller &&
      (data.userId === caller.uid ||
        (caller.emailVerified === true &&
          storedEmail &&
          storedEmail === caller.email.toLowerCase()))
  );

  let authorized = isAdmin || isOwningSupplier || isOwner;
  if (!authorized && rawToken) {
    authorized = await verifyBookingVoucherToken(snap.id, rawToken, env);
  }

  if (!authorized) {
    throw new CheckoutServiceError('Booking not found.', 404);
  }

  return {
    booking: sanitizeBookingForGuest(snap.id, data),
  };
}
