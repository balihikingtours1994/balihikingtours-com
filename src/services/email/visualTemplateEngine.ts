import type {
  EmailBookingDetailFields,
  EmailTemplate,
  EmailTemplateBlock,
  EmailTemplateVisualConfig,
} from '../../types';
import { EMAIL_TEMPLATES } from '../emailTemplates.ts';

export interface EmailTemplateMeta {
  key: string;
  label: string;
  audience: 'guest' | 'admin' | 'supplier';
  description: string;
}

export const EDITABLE_EMAIL_TEMPLATE_CATALOG: EmailTemplateMeta[] = [
  {
    key: 'booking_pending',
    label: 'Booking Confirmation (Pay on Arrival / Bank)',
    audience: 'guest',
    description: 'Sent to guests immediately after booking with Pay on Arrival or Bank Transfer.',
  },
  {
    key: 'booking_confirmed',
    label: 'Booking Confirmed (Paid)',
    audience: 'guest',
    description: 'Sent to guests when payment is completed online.',
  },
  {
    key: 'booking_status_confirmed',
    label: 'Booking Approved & Confirmed',
    audience: 'guest',
    description: 'Sent when an admin updates a pending booking to Confirmed.',
  },
  {
    key: 'guide_assigned',
    label: 'Guide Assigned',
    audience: 'guest',
    description: 'Sent when a tour guide and WhatsApp contact are assigned to the booking.',
  },
  {
    key: 'booking_changed',
    label: 'Booking Change Proposed',
    audience: 'guest',
    description: 'Sent when a guest requests a date, guest count, or package modification.',
  },
  {
    key: 'booking_change_approved',
    label: 'Booking Change Approved',
    audience: 'guest',
    description: 'Sent when requested itinerary changes are approved.',
  },
  {
    key: 'booking_cancelled',
    label: 'Booking Cancelled',
    audience: 'guest',
    description: 'Sent when a booking is cancelled.',
  },
  {
    key: 'tour_completed_review_request',
    label: 'Tour Completed & Review Request',
    audience: 'guest',
    description: 'Sent after tour completion inviting guests to share a review.',
  },
  {
    key: 'admin_new_booking',
    label: 'Admin: New Booking Alert',
    audience: 'admin',
    description: 'Sent to your admin inbox whenever a new reservation is placed.',
  },
  {
    key: 'admin_booking_confirmed',
    label: 'Admin: Booking Confirmed',
    audience: 'admin',
    description: 'Internal confirmation log sent when an admin confirms a booking.',
  },
  {
    key: 'admin_booking_change_request',
    label: 'Admin: Change Request Alert',
    audience: 'admin',
    description: 'Alerts your team when a guest proposes changes to a booking.',
  },
  {
    key: 'admin_booking_cancellation_request',
    label: 'Admin: Cancellation Request Alert',
    audience: 'admin',
    description: 'Alerts your team when a guest submits a cancellation request.',
  },
  {
    key: 'supplier_new_booking',
    label: 'Supplier: New Booking Notification',
    audience: 'supplier',
    description: 'Sent to tour partner / supplier with guest & payout summary.',
  },
  {
    key: 'supplier_booking_confirmed',
    label: 'Supplier: Booking Confirmed',
    audience: 'supplier',
    description: 'Notifies supplier that a booking is confirmed for dispatch.',
  },
  {
    key: 'supplier_booking_cancelled',
    label: 'Supplier: Booking Cancelled',
    audience: 'supplier',
    description: 'Notifies supplier that a reservation was cancelled.',
  },
];

export const EMAIL_MERGE_TAGS: Array<{ tag: string; label: string }> = [
  { tag: '{{customerName}}', label: 'Guest Name' },
  { tag: '{{tourTitle}}', label: 'Tour Title' },
  { tag: '{{packageName}}', label: 'Package' },
  { tag: '{{bookingId}}', label: 'Booking ID' },
  { tag: '{{date}}', label: 'Tour Date' },
  { tag: '{{time}}', label: 'Start Time' },
  { tag: '{{guests}}', label: 'Guests' },
  { tag: '{{totalAmount}}', label: 'Total Amount' },
  { tag: '{{paymentMethod}}', label: 'Payment Method' },
  { tag: '{{pickupAddress}}', label: 'Pickup / Meeting Point' },
  { tag: '{{siteName}}', label: 'Brand Name' },
  { tag: '{{supportPhone}}', label: 'Support Phone' },
  { tag: '{{guideName}}', label: 'Guide Name' },
  { tag: '{{guideWhatsapp}}', label: 'Guide WhatsApp' },
  { tag: '{{viewBookingUrl}}', label: 'View Booking Link' },
  { tag: '{{whatsappLink}}', label: 'WhatsApp Link' },
];

export const DEFAULT_BOOKING_DETAIL_FIELDS: Required<EmailBookingDetailFields> = {
  tour: true,
  package: true,
  bookingId: true,
  date: true,
  time: true,
  guests: true,
  customerName: true,
  email: true,
  phone: true,
  transport: true,
  pickupAddress: true,
  guide: true,
  supplier: false,
};

function normalizeHexColor(color: string | undefined, fallback: string): string {
  const raw = String(color || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return fallback;
}

export function sanitizeEmailUrl(url: string | undefined, fallback = '#'): string {
  const raw = String(url || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  ) {
    return raw.replace(/"/g, '&quot;');
  }
  return fallback;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Converts plain text (or light legacy HTML snippets containing <br>, <strong>, <b>)
 * into safe email HTML while stripping unsafe tags/scripts/event handlers.
 */
function formatSafeEmailRichText(input: string): string {
  if (!input) return '';
  let str = String(input);
  // Strip script/style/iframe/object/embed blocks linearly (no backtracking regex)
  for (const tag of ['script', 'style', 'iframe', 'object', 'embed']) {
    const lower = str.toLowerCase();
    const openNeedle = `<${tag}`;
    const closeNeedle = `</${tag}`;
    let out = '';
    let cursor = 0;
    while (cursor < str.length) {
      const start = lower.indexOf(openNeedle, cursor);
      if (start === -1) {
        out += str.slice(cursor);
        break;
      }
      out += str.slice(cursor, start);
      const closeStart = lower.indexOf(closeNeedle, start + openNeedle.length);
      if (closeStart === -1) {
        const openEnd = lower.indexOf('>', start + openNeedle.length);
        cursor = openEnd === -1 ? str.length : openEnd + 1;
        continue;
      }
      const closeEnd = lower.indexOf('>', closeStart + closeNeedle.length);
      cursor = closeEnd === -1 ? str.length : closeEnd + 1;
    }
    str = out;
  }
  // Convert safe legacy linebreaks & bold tags to tokens before escaping
  str = str
    .replace(/<br\s*\/?>/gi, '__BR__')
    .replace(/<\/p>\s*<p[^>]*>/gi, '__BR____BR__')
    .replace(/<\/?p[^>]*>/gi, '')
    .replace(/<strong>([^<]{0,2000})<\/strong>/gi, '__B_START__$1__B_END__')
    .replace(/<b>([^<]{0,2000})<\/b>/gi, '__B_START__$1__B_END__');

  // Escape any remaining HTML tags to prevent XSS/injection
  str = escapeHtml(str);

  // Restore safe formatting and newlines
  return str
    .replace(/\r?\n/g, '<br/>')
    .replace(/__BR__/g, '<br/>')
    .replace(/__B_START__/g, '<strong style="color:#0f172a;font-weight:700;">')
    .replace(/__B_END__/g, '</strong>');
}

function formatMoneyUsd(val: unknown): string {
  const num =
    typeof val === 'number'
      ? val
      : Number(String(val || '0').replace(/[^0-9.-]+/g, '')) || 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(num);
}

function getHeaderDefaultsForType(type: string): { title: string; subtitle: string; intro: string } {
  switch (type) {
    case 'booking_pending':
      return {
        title: 'Booking Confirmed',
        subtitle: 'Your reservation is received and secured.',
        intro:
          'Thank you for booking {{tourTitle}} with {{siteName}}! Your reservation is confirmed and we are getting everything ready for your day in Bali.',
      };
    case 'booking_confirmed':
      return {
        title: 'Booking Confirmed',
        subtitle: 'Payment received — your adventure is all set.',
        intro:
          'Great news! Your booking for {{tourTitle}} with {{siteName}} is fully confirmed and paid. Below are your itinerary details and ticket voucher.',
      };
    case 'booking_status_confirmed':
      return {
        title: 'Booking Approved & Confirmed',
        subtitle: 'Your reservation status is now Confirmed.',
        intro:
          'Great news! Your booking for {{tourTitle}} has been confirmed by our team. Please review your trip summary and voucher below.',
      };
    case 'guide_assigned':
      return {
        title: 'Your Guide Is Assigned',
        subtitle: 'Meet your local host for the day.',
        intro:
          'We have assigned your guide for {{tourTitle}} on {{date}}. You can find your guide details below and reach out anytime via WhatsApp.',
      };
    case 'booking_changed':
    case 'booking_change_request':
      return {
        title: 'Change Request Received',
        subtitle: 'Our team is reviewing your requested update.',
        intro:
          'We received your requested update for {{tourTitle}} (#{{bookingId}}). Our team is checking availability and will confirm shortly.',
      };
    case 'booking_change_approved':
      return {
        title: 'Booking Changes Approved',
        subtitle: 'Your updated itinerary is confirmed.',
        intro:
          'Good news! Your requested changes for {{tourTitle}} have been approved. Please review your updated schedule below.',
      };
    case 'booking_cancelled':
      return {
        title: 'Booking Cancelled',
        subtitle: 'Confirmation of your cancelled reservation.',
        intro:
          'Your booking #{{bookingId}} for {{tourTitle}} has been cancelled. If you made a payment, any eligible refund will be processed per our cancellation policy. Reach out anytime if you would like to reschedule.',
      };
    case 'tour_completed_review_request':
      return {
        title: 'Thank You for Exploring with Us',
        subtitle: 'We would love to hear how your trip went.',
        intro:
          'Thank you for joining {{tourTitle}} with {{siteName}}! We hope you made unforgettable memories. If you have a minute, we would be grateful for your feedback.',
      };
    case 'admin_new_booking':
      return {
        title: 'New Booking Received',
        subtitle: 'Lead guest: {{customerName}} · {{date}}',
        intro:
          'A new booking (#{{bookingId}}) has been submitted on {{siteName}}. Review the guest, transport, and payment summary below.',
      };
    case 'admin_booking_confirmed':
      return {
        title: 'Booking Marked Confirmed',
        subtitle: 'Reference #{{bookingId}} · {{tourTitle}}',
        intro:
          'Booking #{{bookingId}} for {{customerName}} has been updated to Confirmed and the guest has been notified.',
      };
    case 'admin_booking_change_request':
      return {
        title: 'Booking Change Requested',
        subtitle: 'Action needed for #{{bookingId}}',
        intro:
          '{{customerName}} proposed modifications to Booking #{{bookingId}} ({{tourTitle}}). Please review and approve in your Admin dashboard.',
      };
    case 'admin_booking_cancellation_request':
      return {
        title: 'Cancellation Requested',
        subtitle: 'Action needed for #{{bookingId}}',
        intro:
          '{{customerName}} requested a cancellation for Booking #{{bookingId}} ({{tourTitle}}). Please review in your Admin dashboard.',
      };
    case 'supplier_new_booking':
      return {
        title: 'New Partner Booking',
        subtitle: '{{tourTitle}} · {{date}}',
        intro:
          'Hello {{supplierName}}, you have a new booking for {{tourTitle}}. Please review the passenger count, pickup details, and payout summary below.',
      };
    case 'supplier_booking_confirmed':
      return {
        title: 'Partner Booking Confirmed',
        subtitle: 'Reference #{{bookingId}} · {{date}}',
        intro:
          'Hello {{supplierName}}, Booking #{{bookingId}} for {{tourTitle}} is confirmed. Please prepare logistics for {{guests}}.',
      };
    case 'supplier_booking_cancelled':
      return {
        title: 'Partner Booking Cancelled',
        subtitle: 'Reference #{{bookingId}}',
        intro:
          'Hello {{supplierName}}, please note that Booking #{{bookingId}} for {{tourTitle}} on {{date}} has been cancelled. Your slot is now released.',
      };
    default: {
      const legacy = EMAIL_TEMPLATES[type];
      return {
        title: type.startsWith('admin_')
          ? 'Admin Booking Update'
          : type.startsWith('supplier_')
          ? 'Partner Booking Update'
          : 'Booking Update',
        subtitle: 'Update regarding your reservation',
        intro: legacy?.body || 'Here is an update regarding your booking #{{bookingId}}.',
      };
    }
  }
}

export function getDefaultVisualTemplate(type: string, accentColor = '#163326'): EmailTemplate {
  const base = EMAIL_TEMPLATES[type];
  const meta = getHeaderDefaultsForType(type);
  const isAdmin = type.startsWith('admin_');
  const isSupplier = type.startsWith('supplier_');
  const isConfirmation =
    type === 'booking_pending' ||
    type === 'booking_confirmed' ||
    type === 'booking_status_confirmed' ||
    type === 'booking_change_approved';
  const showPaymentBlock = type === 'booking_pending';

  const blocks: EmailTemplateBlock[] = [
    {
      id: 'blk_greeting',
      type: 'greeting',
      enabled: true,
      text: isAdmin
        ? 'Hi Administrator,'
        : isSupplier
        ? 'Hello {{supplierName}},'
        : 'Hi {{customerName}},',
    },
    {
      id: 'blk_intro',
      type: 'intro_text',
      enabled: true,
      text: meta.intro,
    },
    {
      id: 'blk_details',
      type: 'booking_details',
      enabled: true,
      label: 'Booking Details',
      fields: {
        ...DEFAULT_BOOKING_DETAIL_FIELDS,
        guide: !isAdmin,
        supplier: isAdmin || isSupplier,
      },
    },
    {
      id: 'blk_price',
      type: 'price_breakdown',
      enabled: type !== 'booking_cancelled' && type !== 'tour_completed_review_request',
      label: 'Price Breakdown',
      showPaymentMeta: true,
    },
    {
      id: 'blk_cta',
      type: 'cta_button',
      enabled: true,
      buttonText: isAdmin
        ? 'Open in Admin Dashboard'
        : type === 'tour_completed_review_request'
        ? 'Leave a Review'
        : 'View Booking Details',
      buttonUrl: isAdmin ? '{{appUrl}}/admin' : '{{viewBookingUrl}}',
    },
  ];

  if (!isAdmin && !isSupplier && showPaymentBlock) {
    blocks.push({
      id: 'blk_payment_instructions',
      type: 'payment_instructions',
      enabled: true,
      label: 'Payment Instructions',
      text: '',
    });
  }

  if (!isAdmin && !isSupplier && isConfirmation) {
    blocks.push({
      id: 'blk_voucher',
      type: 'voucher_card',
      enabled: true,
      label: 'Digital Ticket Voucher',
    });
  }

  if (!isAdmin && !isSupplier && (isConfirmation || type === 'guide_assigned')) {
    blocks.push({
      id: 'blk_important_note',
      type: 'important_note',
      enabled: true,
      label: 'Before Your Trip',
      text: 'Our team will reach out via WhatsApp the evening before your tour to reconfirm your exact pickup time. Please keep your phone number active.',
      tone: 'warm',
    });
  }

  const defaultSubject =
    type === 'booking_pending'
      ? 'Booking Confirmed (#{{bookingId}}) — {{tourTitle}}'
      : type === 'booking_confirmed'
      ? 'Booking Confirmed (#{{bookingId}}) — {{tourTitle}}'
      : base?.subject || 'Booking Update (#{{bookingId}}) — {{tourTitle}}';

  return {
    subject: defaultSubject,
    body: meta.intro,
    enabled: base?.enabled ?? true,
    visual: {
      accentColor: normalizeHexColor(accentColor, '#163326'),
      headerTitle: meta.title,
      headerSubtitle: meta.subtitle,
      showLogo: true,
      showReferenceBadge: true,
      showFooterSupport: true,
      footerNote: 'Thank you for choosing {{siteName}}.',
      blocks,
    },
  };
}

/**
 * Merges a saved DB template record (which may only have legacy subject/body/enabled, or full visual blocks)
 * with the rich default visual template structure.
 */
export function resolveVisualTemplateForType(
  type: string,
  savedTemplates?: Record<string, EmailTemplate> | null,
  accentColor = '#163326'
): EmailTemplate {
  const defaults = getDefaultVisualTemplate(type, accentColor);
  const saved = savedTemplates?.[type];
  if (!saved) return defaults;

  const hasSavedVisual = Boolean(saved.visual && Array.isArray(saved.visual.blocks));
  if (hasSavedVisual && saved.visual) {
    return {
      subject: typeof saved.subject === 'string' && saved.subject.trim() ? saved.subject : defaults.subject,
      body: typeof saved.body === 'string' ? saved.body : defaults.body,
      enabled: typeof saved.enabled === 'boolean' ? saved.enabled : defaults.enabled,
      visual: {
        ...defaults.visual!,
        ...saved.visual,
        blocks: saved.visual.blocks,
      },
    };
  }

  // Legacy override with only subject/body/enabled: inject body into intro_text block
  const blocks = (defaults.visual?.blocks || []).map((b) =>
    b.type === 'intro_text' && typeof saved.body === 'string' && saved.body.trim()
      ? { ...b, text: saved.body }
      : b
  );
  return {
    subject: typeof saved.subject === 'string' && saved.subject.trim() ? saved.subject : defaults.subject,
    body: typeof saved.body === 'string' && saved.body.trim() ? saved.body : defaults.body,
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : defaults.enabled,
    visual: {
      ...defaults.visual!,
      blocks,
    },
  };
}

export function createNewVisualBlock(type: EmailTemplateBlock['type']): EmailTemplateBlock {
  const id = `blk_${type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case 'greeting':
      return { id, type, enabled: true, text: 'Hi {{customerName}},' };
    case 'intro_text':
      return { id, type, enabled: true, text: 'Thank you for booking {{tourTitle}} with {{siteName}}.' };
    case 'booking_details':
      return {
        id,
        type,
        enabled: true,
        label: 'Booking Details',
        fields: { ...DEFAULT_BOOKING_DETAIL_FIELDS },
      };
    case 'price_breakdown':
      return { id, type, enabled: true, label: 'Price Breakdown', showPaymentMeta: true };
    case 'cta_button':
      return { id, type, enabled: true, buttonText: 'View Booking Details', buttonUrl: '{{viewBookingUrl}}' };
    case 'payment_instructions':
      return { id, type, enabled: true, label: 'Payment Instructions', text: '' };
    case 'voucher_card':
      return { id, type, enabled: true, label: 'Digital Ticket Voucher' };
    case 'important_note':
      return {
        id,
        type,
        enabled: true,
        label: 'Important Information',
        text: 'Please be ready at your hotel lobby 10 minutes before the scheduled pickup time.',
        tone: 'warm',
      };
    case 'custom_text':
      return {
        id,
        type,
        enabled: true,
        label: 'What to Bring',
        text: 'Comfortable walking shoes, sunscreen, camera, and a light jacket for the morning breeze.',
      };
    case 'custom_callout':
      return {
        id,
        type,
        enabled: true,
        label: 'Need Help or Want to Adjust Pickup?',
        text: 'Message our Bali concierge team anytime on WhatsApp at {{supportPhone}} and we will take care of everything.',
        tone: 'accent',
      };
    case 'custom_button':
      return {
        id,
        type,
        enabled: true,
        buttonText: 'Chat on WhatsApp',
        buttonUrl: '{{whatsappLink}}',
      };
    case 'divider':
    default:
      return { id, type: 'divider', enabled: true };
  }
}

export interface VisualEmailRenderInput {
  type: string;
  template: EmailTemplate;
  booking: any;
  config: Record<string, any>;
  placeholders: Record<string, any>;
  appUrl: string;
  supplierName?: string;
  supplierPhone?: string;
  supplierEmail?: string;
}

function replacePlaceholders(text: string, placeholders: Record<string, any>): string {
  if (!text) return '';
  let out = String(text);
  for (let pass = 0; pass < 3; pass++) {
    for (const key of Object.keys(placeholders)) {
      const val = placeholders[key] !== undefined && placeholders[key] !== null ? String(placeholders[key]) : '';
      out = out.split(key).join(val);
    }
  }
  return out;
}

function resolveTransportLabel(booking: any): string {
  const snap = booking?.packageSnapshot;
  const t = booking?.selectedTransport;
  if (t && t.type !== 'meet') {
    if (t.isUpgrade) {
      return `Upgraded Vehicle: ${t.name || t.carType || 'Private Car'}`;
    }
    if (t.type === 'private') return `Private Transfer (${t.carType || t.name || 'Private Car'})`;
    if (t.type === 'shared') return `Shared Shuttle (${t.name || 'Shuttle'})`;
    return t.name || 'Standard Transport';
  }
  if (snap?.transferMode === 'private_transfer') {
    return `Private Hotel/Villa Pickup (${snap.baseVehicleLabel || 'Private AC Vehicle'})`;
  }
  if (snap?.transferMode === 'shared_transfer') {
    return `Shared Transfer (${snap.baseVehicleLabel || 'Shared Shuttle'})`;
  }
  if (snap?.transferMode === 'meet_on_location') {
    return 'Meet on Location (Own Transport)';
  }
  return 'Own Transport (Meet on location)';
}

function buildBookingDetailsBlockHtml(
  block: EmailTemplateBlock,
  input: VisualEmailRenderInput,
  accent: string
): string {
  const { booking, placeholders, supplierName, supplierPhone } = input;
  const f: EmailBookingDetailFields = { ...DEFAULT_BOOKING_DETAIL_FIELDS, ...(block.fields || {}) };
  const rows: Array<{ label: string; valueHtml: string }> = [];

  const tourTitle = escapeHtml(String(booking?.tourTitle || placeholders['{{tourTitle}}'] || 'Selected Tour'));
  const packageName = escapeHtml(String(booking?.packageName || placeholders['{{packageName}}'] || 'Selected Package'));
  const bookingIdShort = escapeHtml(String(placeholders['{{bookingId}}'] || 'N/A'));
  const dateText = escapeHtml(String(placeholders['{{date}}'] || booking?.date || 'N/A'));
  const timeText = escapeHtml(String(booking?.time || placeholders['{{time}}'] || 'TBA'));
  const guestsText = escapeHtml(String(placeholders['{{guests}}'] || 'N/A'));
  const customerName = escapeHtml(String(booking?.customerData?.fullName || 'Guest'));
  const email = escapeHtml(String(booking?.customerData?.email || 'N/A'));
  const phone = escapeHtml(String(booking?.customerData?.phone || 'N/A'));
  const transportText = escapeHtml(resolveTransportLabel(booking));
  const rawPickup = String(booking?.customerData?.pickupAddress || 'Meet at location');
  const snap = booking?.packageSnapshot;
  const upgradedToPrivate =
    Boolean(booking?.selectedTransport) &&
    snap?.transferMode === 'shared_transfer' &&
    booking?.selectedTransport?.upgradesToPrivate !== false;
  const isMeet =
    snap?.transferMode === 'private_transfer' || upgradedToPrivate
      ? false
      : snap?.transferMode === 'meet_on_location' || snap?.transferMode === 'shared_transfer'
      ? true
      : booking?.selectedTransport?.type === 'meet' ||
        rawPickup.toLowerCase().includes('meet directly') ||
        rawPickup.toLowerCase().includes('basecamp');

  if (f.tour) rows.push({ label: 'Experience', valueHtml: `<strong style="color:${accent};">${tourTitle}</strong>` });
  if (f.package) rows.push({ label: 'Package', valueHtml: packageName });
  if (f.bookingId) rows.push({ label: 'Reference', valueHtml: `<strong>#${bookingIdShort}</strong>` });
  if (f.date) rows.push({ label: 'Date', valueHtml: dateText });
  if (f.time) rows.push({ label: 'Start Time', valueHtml: timeText });
  if (f.guests) rows.push({ label: 'Travelers', valueHtml: `<strong>${guestsText}</strong>` });
  if (f.customerName) rows.push({ label: 'Lead Guest', valueHtml: `<strong>${customerName}</strong>` });
  if (f.email) {
    rows.push({
      label: 'Email',
      valueHtml: `<a href="mailto:${email}" style="color:${accent};text-decoration:none;">${email}</a>`,
    });
  }
  if (f.phone) rows.push({ label: 'WhatsApp / Phone', valueHtml: phone });
  if (f.transport) rows.push({ label: 'Transportation', valueHtml: transportText });
  if (f.pickupAddress) {
    rows.push({
      label: isMeet ? 'Meeting Point' : 'Pickup Address',
      valueHtml: escapeHtml(rawPickup),
    });
  }
  if (f.guide && (booking?.assignedGuideName || placeholders['{{guideName}}'])) {
    const gName = escapeHtml(String(placeholders['{{guideName}}'] || booking?.assignedGuideName || ''));
    const gWa = escapeHtml(String(placeholders['{{guideWhatsapp}}'] || booking?.assignedGuideWhatsapp || ''));
    rows.push({
      label: 'Assigned Guide',
      valueHtml: gWa ? `<strong>${gName}</strong><br/><span style="font-size:12px;color:#64748b;">${gWa}</span>` : `<strong>${gName}</strong>`,
    });
  }
  if (f.supplier && supplierName) {
    rows.push({
      label: 'Operator / Supplier',
      valueHtml:
        supplierPhone && supplierPhone !== 'N/A'
          ? `<strong>${escapeHtml(supplierName)}</strong><br/><span style="font-size:12px;color:#64748b;">${escapeHtml(supplierPhone)}</span>`
          : `<strong>${escapeHtml(supplierName)}</strong>`,
    });
  }

  if (rows.length === 0) return '';

  const sectionTitle = escapeHtml(replacePlaceholders(block.label || 'Booking Details', placeholders));
  const rowsHtml = rows
    .map(
      (r, idx) => `
      <tr>
        <td style="padding:10px 0;${idx < rows.length - 1 ? 'border-bottom:1px solid #f1f5f9;' : ''}color:#64748b;font-size:13px;font-weight:600;width:38%;vertical-align:top;">${r.label}</td>
        <td style="padding:10px 0;${idx < rows.length - 1 ? 'border-bottom:1px solid #f1f5f9;' : ''}color:#0f172a;font-size:13.5px;font-weight:500;text-align:right;vertical-align:top;">${r.valueHtml}</td>
      </tr>`
    )
    .join('');

  return `
    <div style="margin:24px 0;">
      <div style="font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1px;padding-bottom:8px;border-bottom:1px solid #e2e8f0;margin-bottom:4px;">
        ${sectionTitle}
      </div>
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
        ${rowsHtml}
      </table>
    </div>
  `;
}

function buildPriceBreakdownBlockHtml(
  block: EmailTemplateBlock,
  input: VisualEmailRenderInput,
  accent: string
): string {
  const { booking, placeholders } = input;
  if (!booking) return '';

  const pricing = booking.pricingBreakdown || { adultRate: 0, childRate: 0 };
  const participants = booking.participants || { adults: 0, children: 0 };
  const ro = booking.rideOptions;
  const isST =
    booking.bookingModel === 'single_tandem' ||
    Boolean(ro && ((ro.singleCount || 0) > 0 || (ro.tandemCount || 0) > 0));

  const lineItems: Array<{ label: string; amount: string; color?: string }> = [];

  if (isST && ro) {
    if ((ro.singleCount || 0) > 0) {
      const rate = Number(ro.singlePrice ?? pricing.singleRate) || 0;
      lineItems.push({
        label: `${ro.singleCount} × ${escapeHtml(String(ro.singleLabel || 'Single'))} (${formatMoneyUsd(rate)} each)`,
        amount: formatMoneyUsd(ro.singleCount * rate),
      });
    }
    if ((ro.tandemCount || 0) > 0) {
      const rate = Number(ro.tandemPrice ?? pricing.tandemRate) || 0;
      lineItems.push({
        label: `${ro.tandemCount} × ${escapeHtml(String(ro.tandemLabel || 'Tandem'))} (${formatMoneyUsd(rate)} each)`,
        amount: formatMoneyUsd(ro.tandemCount * rate),
      });
    }
  } else {
    if (participants.adults > 0) {
      const rate = Number(pricing.adultRate) || 0;
      lineItems.push({
        label: `${participants.adults} ${participants.adults === 1 ? 'Adult' : 'Adults'} (${formatMoneyUsd(rate)} each)`,
        amount: formatMoneyUsd(participants.adults * rate),
      });
    }
    if (participants.children > 0) {
      const rate = Number(pricing.childRate) || 0;
      lineItems.push({
        label: `${participants.children} ${participants.children === 1 ? 'Child' : 'Children'} (${formatMoneyUsd(rate)} each)`,
        amount: formatMoneyUsd(participants.children * rate),
      });
    }
  }

  const transportCost = Number(booking.transportTotal) || 0;
  if (transportCost > 0) {
    const label = booking.selectedTransport?.name
      ? `Vehicle Upgrade (${escapeHtml(String(booking.selectedTransport.name))})`
      : 'Transportation';
    lineItems.push({ label, amount: formatMoneyUsd(transportCost) });
  }

  const extendedStopsList = Array.isArray(booking.selectedExtendedStops)
    ? booking.selectedExtendedStops
    : [];
  for (const stop of extendedStopsList) {
    const stopPrice = Number(stop.subtotal) || Number(stop.lineTotal) || Number(stop.price) || 0;
    lineItems.push({
      label: `Extended Stop: ${escapeHtml(String(stop.title || 'Extra Stop'))}`,
      amount: formatMoneyUsd(stopPrice),
    });
  }

  const addOnsList = Array.isArray(booking.selectedAddOns)
    ? booking.selectedAddOns
    : Array.isArray(booking.addOns)
    ? booking.addOns
    : [];
  for (const addon of addOnsList) {
    const qty = Number(addon.quantity) || 1;
    const price = Number(addon.price) || 0;
    lineItems.push({
      label: `${escapeHtml(String(addon.name || 'Extra'))} × ${qty}`,
      amount: formatMoneyUsd(price * qty),
    });
  }

  const discountCost = Number(booking.discountAmount) || 0;
  if (discountCost > 0) {
    lineItems.push({
      label: `Discount (${escapeHtml(String(booking.couponCode || 'Promo'))})`,
      amount: `-${formatMoneyUsd(discountCost)}`,
      color: '#dc2626',
    });
  }

  const rawPaymentStatus = String(booking.paymentStatus || 'pending').toLowerCase();
  const paymentStatusLabel = rawPaymentStatus === 'paid' ? 'Paid' : 'Pending';
  const paymentStatusColor = rawPaymentStatus === 'paid' ? '#15803d' : '#b45309';

  const rawPaymentMethod = String(booking.paymentMethod || 'pay_on_arrival');
  const paymentMethodLabel =
    rawPaymentMethod === 'pay_on_arrival'
      ? 'Pay on Arrival'
      : rawPaymentMethod === 'bank_transfer'
      ? 'Bank Transfer'
      : rawPaymentMethod === 'credit_card' || rawPaymentMethod === 'cc'
      ? 'Credit Card'
      : rawPaymentMethod.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const sectionTitle = escapeHtml(replacePlaceholders(block.label || 'Price Breakdown', placeholders));

  const linesHtml = lineItems
    .map(
      (item) => `
      <tr>
        <td style="padding:7px 0;color:${item.color || '#475569'};font-size:13px;">${item.label}</td>
        <td style="padding:7px 0;color:${item.color || '#0f172a'};font-size:13px;font-weight:600;text-align:right;white-space:nowrap;">${item.amount}</td>
      </tr>`
    )
    .join('');

  return `
    <div style="margin:24px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:18px 20px;">
      <div style="font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;">
        ${sectionTitle}
      </div>
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
        ${linesHtml}
        <tr>
          <td style="padding:12px 0 4px;border-top:1px solid #cbd5e1;color:#0f172a;font-size:14px;font-weight:700;">Total</td>
          <td style="padding:12px 0 4px;border-top:1px solid #cbd5e1;color:${accent};font-size:18px;font-weight:800;text-align:right;white-space:nowrap;">${formatMoneyUsd(booking.totalAmount)}</td>
        </tr>
        ${
          block.showPaymentMeta !== false
            ? `
        <tr>
          <td style="padding:6px 0 2px;color:#64748b;font-size:12.5px;">Payment Status</td>
          <td style="padding:6px 0 2px;color:${paymentStatusColor};font-size:12.5px;font-weight:700;text-align:right;">${paymentStatusLabel}</td>
        </tr>
        <tr>
          <td style="padding:2px 0;color:#64748b;font-size:12.5px;">Payment Method</td>
          <td style="padding:2px 0;color:#334155;font-size:12.5px;font-weight:600;text-align:right;">${escapeHtml(paymentMethodLabel)}</td>
        </tr>`
            : ''
        }
      </table>
    </div>
  `;
}

function buildPaymentInstructionsBlockHtml(
  block: EmailTemplateBlock,
  input: VisualEmailRenderInput
): string {
  const { booking, config, placeholders } = input;
  if (!booking) return '';

  const customNote = block.text && block.text.trim()
    ? formatSafeEmailRichText(replacePlaceholders(block.text, placeholders))
    : '';
  const heading = escapeHtml(replacePlaceholders(block.label || 'Payment Instructions', placeholders));

  if (booking.paymentMethod === 'pay_on_arrival') {
    return `
      <div style="margin:24px 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        <div style="background-color:#f8fafc;padding:12px 18px;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;">
          ${heading} · Pay on Arrival
        </div>
        <div style="padding:18px;background-color:#ffffff;font-size:13.5px;line-height:1.6;color:#475569;">
          ${
            customNote ||
            `You selected <strong style="color:#0f172a;">Cash on Arrival</strong>. Please prepare <strong style="color:#0f172a;">${formatMoneyUsd(booking.totalAmount)}</strong> (IDR or equivalent USD/AUD) to pay directly to your guide or driver on the day of your tour.`
          }
        </div>
      </div>
    `;
  }

  return `
    <div style="margin:24px 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
      <div style="background-color:#f8fafc;padding:12px 18px;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;">
        ${heading} · Bank Transfer
      </div>
      <div style="padding:18px;background-color:#ffffff;font-size:13.5px;line-height:1.6;color:#475569;">
        <p style="margin:0 0 14px;">
          ${
            customNote ||
            `To complete your payment of <strong style="color:#0f172a;">${formatMoneyUsd(booking.totalAmount)}</strong>, please transfer to the bank account below:`
          }
        </p>
        <div style="background-color:#f8fafc;border-radius:6px;padding:14px 16px;border:1px solid #e2e8f0;">
          <table width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size:13px;color:#0f172a;border-collapse:collapse;">
            <tr>
              <td style="padding:5px 0;color:#64748b;">Bank</td>
              <td style="padding:5px 0;font-weight:700;text-align:right;">${escapeHtml(String(config.bankName || 'Contact Support'))}</td>
            </tr>
            <tr>
              <td style="padding:5px 0;color:#64748b;">Account No.</td>
              <td style="padding:5px 0;font-weight:700;text-align:right;">${escapeHtml(String(config.accountNumber || 'Available upon request'))}</td>
            </tr>
            <tr>
              <td style="padding:5px 0;color:#64748b;">Account Holder</td>
              <td style="padding:5px 0;font-weight:700;text-align:right;">${escapeHtml(String(config.accountHolder || config.siteName || 'Merchant Account'))}</td>
            </tr>
            ${
              config.swiftCode
                ? `<tr>
              <td style="padding:5px 0;color:#64748b;">SWIFT Code</td>
              <td style="padding:5px 0;font-weight:700;text-align:right;">${escapeHtml(String(config.swiftCode))}</td>
            </tr>`
                : ''
            }
          </table>
        </div>
        ${
          config.bankInstructions
            ? `<p style="margin:12px 0 0;font-size:12.5px;color:#64748b;">${escapeHtml(String(config.bankInstructions))}</p>`
            : ''
        }
      </div>
    </div>
  `;
}

function buildVoucherBlockHtml(
  block: EmailTemplateBlock,
  input: VisualEmailRenderInput,
  accent: string
): string {
  const { booking, placeholders } = input;
  if (!booking) return '';

  const bookingIdShort = escapeHtml(String(placeholders['{{bookingId}}'] || 'N/A'));
  const tourTitle = escapeHtml(String(booking.tourTitle || 'Selected Tour'));
  const packageName = escapeHtml(String(booking.packageName || 'Selected Package'));
  const dateText = escapeHtml(String(placeholders['{{date}}'] || booking.date || 'N/A'));
  const timeText = escapeHtml(String(booking.time || 'TBA'));
  const customerName = escapeHtml(String(booking.customerData?.fullName || 'Guest'));
  const label = escapeHtml(replacePlaceholders(block.label || 'Digital Ticket Voucher', placeholders));

  return `
    <div style="margin:26px 0;padding:22px;border:1.5px solid ${accent};border-radius:10px;background-color:#ffffff;">
      <div style="font-size:10px;font-weight:800;color:${accent};text-transform:uppercase;letter-spacing:1.2px;margin-bottom:10px;">
        ${label} · #${bookingIdShort}
      </div>
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
        <tr>
          <td valign="top" style="padding-right:16px;">
            <div style="font-size:18px;font-weight:800;color:#0f172a;line-height:1.25;margin-bottom:4px;">${tourTitle}</div>
            <div style="font-size:12px;font-weight:600;color:#64748b;margin-bottom:14px;">${packageName}</div>
            <div style="font-size:13px;color:#475569;line-height:1.7;">
              <div><span style="color:#64748b;">Date:</span> <strong style="color:#0f172a;">${dateText}</strong></div>
              <div><span style="color:#64748b;">Time:</span> <strong style="color:#0f172a;">${timeText}</strong></div>
              <div><span style="color:#64748b;">Lead Guest:</span> <strong style="color:#0f172a;">${customerName}</strong></div>
            </div>
          </td>
          <td width="110" align="right" valign="top">
            <div style="border:1.5px solid ${accent};border-radius:8px;padding:10px 8px;text-align:center;background-color:#f8fafc;">
              <div style="font-size:9px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:0.8px;">Check-in Ref</div>
              <div style="font-size:13px;font-weight:800;color:${accent};font-family:monospace;margin-top:4px;">#${bookingIdShort}</div>
              <div style="font-size:9px;font-weight:700;color:#15803d;text-transform:uppercase;margin-top:6px;">Confirmed</div>
            </div>
          </td>
        </tr>
      </table>
    </div>
  `;
}

/**
 * Renders a complete, email-client-compatible HTML email from a structured visual template.
 * Used identically in the Admin Live Preview, Cloudflare Workers, and Node.js Express.
 */
export function renderVisualEmailHtml(input: VisualEmailRenderInput): { subject: string; html: string } {
  const { template, config, placeholders, appUrl } = input;
  const visual: EmailTemplateVisualConfig =
    template.visual && Array.isArray(template.visual.blocks)
      ? template.visual
      : getDefaultVisualTemplate(input.type, config.primaryColor).visual!;

  const accent = normalizeHexColor(visual.accentColor || config.primaryColor, '#163326');
  const siteName = escapeHtml(String(config.siteName || config.senderName || 'Tour Operator'));
  const subject = replacePlaceholders(template.subject || 'Booking Notification', placeholders);
  const headerTitle = escapeHtml(replacePlaceholders(visual.headerTitle || 'Booking Notification', placeholders));
  const headerSubtitle = escapeHtml(replacePlaceholders(visual.headerSubtitle || '', placeholders));
  const bookingIdShort = escapeHtml(String(placeholders['{{bookingId}}'] || ''));

  let logo = String(config.emailLogoURL || config.logo || '').trim();
  if (
    !logo ||
    logo === '/logo.png' ||
    logo.startsWith('data:') ||
    logo.startsWith('convex://') ||
    logo.startsWith('supabase://') ||
    logo.startsWith('firestore://') ||
    logo.includes('/uploads') ||
    logo.includes('/api/uploads')
  ) {
    logo = '';
  } else if (logo.startsWith('/')) {
    logo = `${appUrl.replace(/\/$/, '')}${logo}`;
  }
  const safeLogo = logo ? sanitizeEmailUrl(logo, '') : '';

  const supportEmail = escapeHtml(String(config.supportEmail || config.senderEmail || ''));
  const supportPhone = escapeHtml(String(config.supportPhone || ''));
  const supportWaDigits = String(config.supportPhone || '').replace(/\D/g, '');
  const footerNote = visual.footerNote
    ? formatSafeEmailRichText(replacePlaceholders(visual.footerNote, placeholders))
    : '';

  const renderedBlocks = (visual.blocks || [])
    .filter((b) => b && b.enabled !== false)
    .map((block) => {
      switch (block.type) {
        case 'greeting': {
          const text = formatSafeEmailRichText(replacePlaceholders(block.text || 'Hi {{customerName}},', placeholders));
          return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#0f172a;font-weight:600;">${text}</p>`;
        }
        case 'intro_text': {
          const text = formatSafeEmailRichText(replacePlaceholders(block.text || '', placeholders));
          return `<p style="margin:0 0 20px;font-size:14.5px;line-height:1.7;color:#475569;">${text}</p>`;
        }
        case 'booking_details':
          return buildBookingDetailsBlockHtml(block, input, accent);
        case 'price_breakdown':
          return buildPriceBreakdownBlockHtml(block, input, accent);
        case 'cta_button':
        case 'custom_button': {
          const btnText = escapeHtml(replacePlaceholders(block.buttonText || 'View Details', placeholders));
          const btnUrl = sanitizeEmailUrl(replacePlaceholders(block.buttonUrl || '{{viewBookingUrl}}', placeholders), appUrl);
          const isSecondary = block.type === 'custom_button';
          return `
            <div style="text-align:center;margin:26px 0;">
              <a href="${btnUrl}" target="_blank" style="display:inline-block;${
                isSecondary
                  ? `background-color:#ffffff;color:${accent};border:1.5px solid ${accent};`
                  : `background-color:${accent};color:#ffffff;border:1.5px solid ${accent};`
              }padding:13px 28px;font-size:13.5px;font-weight:700;text-decoration:none;border-radius:8px;letter-spacing:0.2px;">
                ${btnText}
              </a>
            </div>
          `;
        }
        case 'payment_instructions':
          return buildPaymentInstructionsBlockHtml(block, input);
        case 'voucher_card':
          return buildVoucherBlockHtml(block, input, accent);
        case 'important_note':
        case 'custom_callout': {
          const title = escapeHtml(replacePlaceholders(block.label || 'Note', placeholders));
          const body = formatSafeEmailRichText(replacePlaceholders(block.text || '', placeholders));
          const toneStyles =
            block.tone === 'warm'
              ? { bg: '#fffbeb', border: '#fde68a', title: '#92400e', text: '#78350f' }
              : block.tone === 'accent'
              ? { bg: '#f0fdf4', border: '#bbf7d0', title: '#14532d', text: '#166534' }
              : { bg: '#f8fafc', border: '#e2e8f0', title: '#0f172a', text: '#475569' };
          return `
            <div style="margin:22px 0;padding:16px 18px;background-color:${toneStyles.bg};border:1px solid ${toneStyles.border};border-radius:8px;">
              ${title ? `<div style="font-size:13px;font-weight:700;color:${toneStyles.title};margin-bottom:5px;">${title}</div>` : ''}
              <div style="font-size:13px;line-height:1.6;color:${toneStyles.text};">${body}</div>
            </div>
          `;
        }
        case 'custom_text': {
          const title = escapeHtml(replacePlaceholders(block.label || '', placeholders));
          const body = formatSafeEmailRichText(replacePlaceholders(block.text || '', placeholders));
          return `
            <div style="margin:20px 0;">
              ${title ? `<div style="font-size:14px;font-weight:700;color:#0f172a;margin-bottom:6px;">${title}</div>` : ''}
              <div style="font-size:13.5px;line-height:1.65;color:#475569;">${body}</div>
            </div>
          `;
        }
        case 'divider':
          return `<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-container { width: 100% !important; border-radius: 0 !important; }
      .email-pad { padding: 24px 18px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f4f5f7;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table class="email-container" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
          ${
            visual.showLogo !== false
              ? `<!-- Clean White Brand Logo Bar -->
          <tr>
            <td align="center" style="padding:26px 36px 20px;background-color:#ffffff;border-bottom:1px solid #f1f5f9;text-align:center;">
              ${
                safeLogo
                  ? `<img src="${safeLogo}" alt="${siteName}" style="max-height:48px;max-width:220px;width:auto;height:auto;display:block;margin:0 auto;border:0;outline:none;background-color:transparent;" />`
                  : `<div style="font-size:20px;font-weight:800;color:${accent};letter-spacing:-0.4px;">${siteName}</div>`
              }
            </td>
          </tr>`
              : ''
          }
          <!-- Header -->
          <tr>
            <td class="email-pad" style="padding:28px 36px 24px;background-color:#ffffff;border-bottom:1px solid #f1f5f9;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td valign="top">
                    <div style="width:32px;height:3px;background-color:${accent};border-radius:2px;margin-bottom:12px;"></div>
                    <div style="font-size:22px;font-weight:800;color:#0f172a;line-height:1.2;letter-spacing:-0.3px;">${headerTitle}</div>
                    ${headerSubtitle ? `<div style="font-size:13.5px;color:#64748b;margin-top:5px;">${headerSubtitle}</div>` : ''}
                  </td>
                  ${
                    visual.showReferenceBadge !== false && bookingIdShort && bookingIdShort !== 'N/A'
                      ? `<td align="right" valign="top" style="white-space:nowrap;padding-left:16px;">
                    <div style="font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;">Reference</div>
                    <div style="font-size:15px;font-weight:800;color:${accent};margin-top:3px;">#${bookingIdShort}</div>
                  </td>`
                      : ''
                  }
                </tr>
              </table>
            </td>
          </tr>

          <!-- Visual Blocks Body -->
          <tr>
            <td class="email-pad" style="padding:30px 36px;">
              ${renderedBlocks}
            </td>
          </tr>

          <!-- Support Footer -->
          ${
            visual.showFooterSupport !== false
              ? `<tr>
            <td class="email-pad" style="padding:20px 36px 30px;">
              <div style="border-top:1px solid #f1f5f9;padding-top:20px;text-align:center;">
                <div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Need Assistance?</div>
                <div style="font-size:13px;color:#475569;line-height:1.6;">
                  ${supportEmail ? `<a href="mailto:${supportEmail}" style="color:${accent};font-weight:600;text-decoration:none;">${supportEmail}</a>` : ''}
                  ${supportEmail && supportPhone ? `<span style="color:#cbd5e1;margin:0 8px;">·</span>` : ''}
                  ${
                    supportPhone
                      ? `<a href="https://wa.me/${supportWaDigits}" style="color:${accent};font-weight:600;text-decoration:none;">${supportPhone}</a>`
                      : ''
                  }
                </div>
                ${footerNote ? `<p style="margin:12px 0 0;font-size:12px;color:#94a3b8;">${footerNote}</p>` : ''}
              </div>
            </td>
          </tr>`
              : ''
          }
        </table>

        <div style="padding:22px 16px 8px;text-align:center;font-size:11.5px;color:#94a3b8;">
          &copy; ${new Date().getFullYear()} ${siteName}. All rights reserved.
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html };
}
