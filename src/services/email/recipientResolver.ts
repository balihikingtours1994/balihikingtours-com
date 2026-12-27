import { getAdminDb, getDocViaRest, type ConvexServerEnv } from "../convexAdmin.ts";
import type { EmailConfig } from "./types.ts";

export type EmailResolverEnv = ConvexServerEnv & {
  DEFAULT_EMAIL_PROVIDER?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  ENGINEMAILER_API_KEY?: string;
  MAILJET_API_KEY?: string;
  MAILJET_API_SECRET?: string;
  MJ_APIKEY_PUBLIC?: string;
  MJ_APIKEY_PRIVATE?: string;
  SENDER_EMAIL?: string;
  SENDER_NAME?: string;
  ADMIN_EMAIL?: string;
  GMAIL_USER?: string;
  GMAIL_APP_PASSWORD?: string;
  VITE_APP_URL?: string;
  APP_URL?: string;
  requestHost?: string;
};

function readRuntimeEnv(overrideEnv?: EmailResolverEnv): EmailResolverEnv {
  const procEnv: EmailResolverEnv =
    typeof process !== "undefined" && process.env ? (process.env as EmailResolverEnv) : {};
  if (!overrideEnv) return procEnv;
  return {
    ...procEnv,
    ...overrideEnv,
  };
}

/**
 * Derives a fallback sender address on the active custom domain (e.g., bookings@baliadventours.com)
 * so Resend never receives the unverified placeholder domain "yourtoursite.com" on guest checkouts.
 */
function deriveCustomDomainSender(requestHost?: string, appUrl?: string): string {
  const candidates: string[] = [];
  if (requestHost) candidates.push(requestHost);
  if (appUrl) {
    try {
      candidates.push(new URL(appUrl).host);
    } catch {
      // ignore invalid URL
    }
  }

  for (const raw of candidates) {
    const hostOnly = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0]
      .split(':')[0]
      .replace(/^www\./, '');

    if (!hostOnly || !hostOnly.includes('.')) continue;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostOnly)) continue;
    if (
      hostOnly === 'localhost' ||
      hostOnly === 'yourtoursite.com' ||
      hostOnly.endsWith('.yourtoursite.com') ||
      hostOnly.endsWith('.workers.dev') ||
      hostOnly.endsWith('.pages.dev') ||
      hostOnly.endsWith('.run.app') ||
      hostOnly.endsWith('.vercel.app') ||
      hostOnly.endsWith('.netlify.app') ||
      hostOnly.endsWith('.convex.cloud') ||
      hostOnly.endsWith('.local')
    ) {
      continue;
    }
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hostOnly)) {
      return `bookings@${hostOnly}`;
    }
  }
  return '';
}

/**
 * Formats a safe RFC-5322 "From" header value without CR/LF injection or invalid unquoted specials.
 */
export function formatFromAddress(senderName: string | undefined, senderEmail: string): string {
  const rawEmail = String(senderEmail || "")
    .replace(/[\r\n]+/g, "")
    .trim();

  // If senderEmail already looks like "Name <user@domain.com>", extract the email cleanly
  const angleMatch = rawEmail.match(/<([^<>@\s]+@[^<>@\s]+)>/);
  const cleanEmail = (angleMatch ? angleMatch[1] : rawEmail).trim();

  const cleanName = String(senderName || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[<>]/g, "")
    .trim();

  if (!cleanName) return cleanEmail;

  // Quote display name if it contains RFC-5322 specials (commas, quotes, parentheses, etc.)
  if (/[",;:\\()[\]@.]/.test(cleanName)) {
    const escaped = cleanName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${escaped}" <${cleanEmail}>`;
  }
  return `${cleanName} <${cleanEmail}>`;
}

/**
 * Loads Email Configuration from Settings document and parses standard fallbacks.
 * Works across both Node.js (Express) and Cloudflare Workers runtimes.
 */
export async function resolveEmailConfig(overrideEnv?: EmailResolverEnv): Promise<EmailConfig> {
  const env = readRuntimeEnv(overrideEnv);
  const db = getAdminDb(overrideEnv);
  let globalSettings: any = null;
  let publicEmailSettings: any = null;

  try {
    try {
      const settingsDoc = await db.collection('communicationSettings').doc('global').get();
      if (settingsDoc.exists) {
        globalSettings = settingsDoc.data();
      }
    } catch (e: any) {
      console.warn("[Email Resolver] Fetching communicationSettings/global via Admin SDK failed, falling back to REST:", e.message || e);
      globalSettings = await getDocViaRest('communicationSettings', 'global');
    }

    // Secret-free public sender & template mirror (never stores API keys or passwords)
    // Allows guest checkout notifications to use the verified sender address & templates
    // even when CONVEX_SERVER_SECRET is not configured between Worker and Convex.
    try {
      const publicEmailDoc = await db.collection('settings').doc('email_public').get();
      if (publicEmailDoc.exists) {
        publicEmailSettings = publicEmailDoc.data();
      }
    } catch {
      // Optional mirror; ignore lookup errors
    }

    let siteData: any = null;
    try {
      const siteSettingsDoc = await db.collection('settings').doc('general').get();
      if (siteSettingsDoc.exists) {
        siteData = siteSettingsDoc.data();
      }
    } catch (e: any) {
      console.warn("[Email Resolver] Fetching settings/general via Admin SDK failed, falling back to REST:", e.message || e);
      siteData = await getDocViaRest('settings', 'general');
    }

    if (siteData) {
      const rawSiteLogo = String(siteData.logoURL || siteData.logoUrl || siteData.logo || '').trim();
      const rawSiteEmailLogo = String(siteData.emailLogoURL || '').trim();
      const rawPublicEmailLogo = String(publicEmailSettings?.emailLogoURL || '').trim();
      const sourceMatches =
        !siteData.emailLogoSourceURL ||
        !rawSiteLogo ||
        String(siteData.emailLogoSourceURL).trim() === rawSiteLogo;
      const preferredEmailLogo = (sourceMatches && rawSiteEmailLogo) || rawPublicEmailLogo || '';

      globalSettings = {
        ...globalSettings,
        siteName: siteData.siteName,
        logo: preferredEmailLogo || rawSiteLogo,
        emailLogoURL: preferredEmailLogo || undefined,
        officeAddress: siteData.officeAddress,
        supportEmail: siteData.supportEmail,
        supportPhone: siteData.supportPhone,
        primaryColor: siteData.primaryColor,
        secondaryColor: siteData.secondaryColor,
      };
    } else if (publicEmailSettings?.emailLogoURL) {
      globalSettings = {
        ...globalSettings,
        logo: String(publicEmailSettings.emailLogoURL).trim(),
        emailLogoURL: String(publicEmailSettings.emailLogoURL).trim(),
      };
    }

    let paymentData: any = null;
    try {
      const paymentSettingsDoc = await db.collection('settings').doc('payment').get();
      if (paymentSettingsDoc.exists) {
        paymentData = paymentSettingsDoc.data();
      }
    } catch (e: any) {
      console.warn("[Email Resolver] Fetching settings/payment via Admin SDK failed, falling back to REST:", e.message || e);
      paymentData = await getDocViaRest('settings', 'payment');
    }

    if (paymentData) {
      globalSettings = {
        ...globalSettings,
        bankName: paymentData?.bankName,
        accountNumber: paymentData?.accountNumber,
        accountHolder: paymentData?.accountHolder,
        swiftCode: paymentData?.swiftCode,
        bankInstructions: paymentData?.bankInstructions,
      };
    }
  } catch (dbError: any) {
    console.error("[Email Resolver] Database settings fetch FAILED:", dbError.message);
  }

  const configuredProvider = String(
    globalSettings?.emailProvider ||
      publicEmailSettings?.emailProvider ||
      env.DEFAULT_EMAIL_PROVIDER ||
      'none'
  )
    .trim()
    .toLowerCase();

  const settingsApiKey = String(globalSettings?.emailApiKey || '').trim();
  const settingsResendKey = String(globalSettings?.resendApiKey || '').trim();
  const settingsMailjetKey = String(globalSettings?.mailjetApiKey || '').trim();
  const settingsMailjetSecret = String(
    globalSettings?.mailjetSecretKey || globalSettings?.mailjetApiSecret || ''
  ).trim();

  const envResendKey = String(env.RESEND_API_KEY || '').trim();
  const envBrevoKey = String(env.BREVO_API_KEY || '').trim();
  const envSendgridKey = String(env.SENDGRID_API_KEY || '').trim();
  const envEnginemailerKey = String(env.ENGINEMAILER_API_KEY || '').trim();
  const envMailjetPublic = String(env.MJ_APIKEY_PUBLIC || env.MAILJET_API_KEY || '').trim();
  const envMailjetPrivate = String(env.MJ_APIKEY_PRIVATE || env.MAILJET_API_SECRET || '').trim();
  const envMailjetCombined =
    envMailjetPublic && envMailjetPrivate
      ? `${envMailjetPublic}:${envMailjetPrivate}`
      : envMailjetPublic;

  let activeProvider = configuredProvider || 'none';
  let resolvedApiKey = '';

  // If provider is unset or 'none', auto-detect from configured environment secrets
  // (preferring RESEND_API_KEY first so Cloudflare/Node secret-only setups work out of the box)
  if (activeProvider === 'none') {
    if (envResendKey || settingsResendKey) {
      activeProvider = 'resend';
    } else if (envBrevoKey) {
      activeProvider = 'brevo';
    } else if (envSendgridKey) {
      activeProvider = 'sendgrid';
    } else if (envEnginemailerKey) {
      activeProvider = 'enginemailer';
    } else if (envMailjetPublic || (settingsMailjetKey && settingsMailjetSecret)) {
      activeProvider = 'mailjet';
    } else if (env.GMAIL_APP_PASSWORD) {
      activeProvider = 'gmail';
    }
  }

  // Match the API key strictly to the active provider so unrelated env vars never hijack Resend
  switch (activeProvider) {
    case 'resend':
      resolvedApiKey = settingsApiKey || settingsResendKey || envResendKey;
      break;
    case 'brevo':
      resolvedApiKey = settingsApiKey || envBrevoKey;
      break;
    case 'sendgrid':
      resolvedApiKey = settingsApiKey || envSendgridKey;
      break;
    case 'enginemailer':
      resolvedApiKey = settingsApiKey || envEnginemailerKey;
      break;
    case 'mailjet':
      if (settingsApiKey) {
        resolvedApiKey = settingsApiKey;
      } else if (settingsMailjetKey && settingsMailjetSecret) {
        resolvedApiKey = `${settingsMailjetKey}:${settingsMailjetSecret}`;
      } else {
        resolvedApiKey = envMailjetCombined;
      }
      break;
    default:
      resolvedApiKey = settingsApiKey;
      break;
  }

  const cleanPlaceholder = (val: unknown): string => {
    const str = String(val || '').trim();
    if (!str) return '';
    const lower = str.toLowerCase();
    if (lower === 'hello@yourtoursite.com' || lower.endsWith('@yourtoursite.com')) return '';
    return str;
  };

  const commSettingsLoaded = Boolean(
    globalSettings &&
      (globalSettings.emailProvider !== undefined ||
        globalSettings.emailApiKey !== undefined ||
        globalSettings.senderEmail !== undefined ||
        globalSettings.adminNotificationEmail !== undefined)
  );

  const publicEmailSettingsLoaded = Boolean(
    publicEmailSettings &&
      (publicEmailSettings.senderEmail || publicEmailSettings.senderName || publicEmailSettings.emailProvider)
  );

  const customDomainSender = deriveCustomDomainSender(
    env.requestHost,
    env.APP_URL || env.VITE_APP_URL
  );

  const resolvedSenderEmail =
    cleanPlaceholder(globalSettings?.senderEmail) ||
    cleanPlaceholder(publicEmailSettings?.senderEmail) ||
    cleanPlaceholder(env.SENDER_EMAIL) ||
    cleanPlaceholder(globalSettings?.supportEmail) ||
    customDomainSender ||
    (activeProvider === 'resend' ? 'onboarding@resend.dev' : 'hello@yourtoursite.com');

  const resolvedAdminEmail =
    cleanPlaceholder(globalSettings?.adminNotificationEmail) ||
    cleanPlaceholder(env.ADMIN_EMAIL) ||
    cleanPlaceholder(globalSettings?.supportEmail) ||
    (resolvedSenderEmail && resolvedSenderEmail !== 'onboarding@resend.dev'
      ? cleanPlaceholder(resolvedSenderEmail)
      : '') ||
    'hello@yourtoursite.com';

  const resolvedTemplates =
    (globalSettings?.templates && typeof globalSettings.templates === 'object'
      ? globalSettings.templates
      : undefined) ||
    (publicEmailSettings?.templates && typeof publicEmailSettings.templates === 'object'
      ? publicEmailSettings.templates
      : undefined);

  const envValues = {
    emailProvider: activeProvider,
    emailApiKey: resolvedApiKey,
    senderEmail: resolvedSenderEmail,
    senderName: String(
      globalSettings?.senderName ||
        publicEmailSettings?.senderName ||
        env.SENDER_NAME ||
        globalSettings?.siteName ||
        'Your Tour Site'
    ).trim(),
    adminNotificationEmail: resolvedAdminEmail,
    gmailUser: String(globalSettings?.gmailUser || env.GMAIL_USER || '').trim(),
    gmailAppPassword: String(globalSettings?.gmailAppPassword || env.GMAIL_APP_PASSWORD || '')
      .trim()
      .replace(/\s+/g, ''),
    commSettingsLoaded,
    publicEmailSettingsLoaded,
    ...(resolvedTemplates ? { templates: resolvedTemplates } : {}),
  };

  return {
    ...globalSettings,
    ...envValues,
  };
}

/**
 * Normalizes inputs into numbers
 */
export function parseCurrency(val: any): number {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  return Number(val.toString().replace(/[^0-9.-]+/g, "")) || 0;
}

/**
 * Formats values into a neat USD currency string
 */
export function formatCurrency(amount: any): string {
  const num = parseCurrency(amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(num);
}

/**
 * Extracts and compiles complete supplier details for a booking
 */
export async function resolveSupplierForBooking(
  booking: any,
  config: EmailConfig,
  overrideEnv?: ConvexServerEnv
) {
  const db = getAdminDb(overrideEnv);
  let supplierName = booking?.supplierName || ""; 
  let supplierPhone = "N/A";
  let supplierEmail = booking?.supplierEmail || "N/A";
  let commissionRate = Number(booking?.commissionRate) || 10;
  
  if (booking && ((booking.supplierId && booking.supplierId !== 'admin') || booking.supplierEmail || booking.tourId)) {
    try {
      let supplierData: any = null;
      
      // Lookup by ID
      if (booking.supplierId && booking.supplierId !== 'admin') {
        const supplierDoc = await db.collection('users').doc(booking.supplierId).get();
        if (supplierDoc.exists) {
          supplierData = supplierDoc.data();
        }
      }
      
      // Lookup by email if ID skipped/failed
      if (!supplierData && booking.supplierEmail && booking.supplierEmail !== 'N/A') {
        const supplierQuery = await db.collection('users').where('email', '==', booking.supplierEmail).get();
        if (!supplierQuery.empty) {
          supplierData = supplierQuery.docs[0].data();
        }
      }

      // Clean placeholder names
      const siteName = config.siteName || "Your Tour Site";
      if (supplierName && (
          supplierName.toLowerCase() === 'supplier' || 
          supplierName.toLowerCase() === 'admin' || 
          supplierName === siteName ||
          supplierName === `${siteName} (Platform)` ||
          supplierName === "Balitrava.com (Platform)"
      )) {
        supplierName = "";
      }

      // Fallback: check Tour document fields
      if ((!supplierName || supplierName === "" || !supplierEmail || supplierEmail === "N/A") && booking.tourId) {
        const tourDoc = await db.collection('tours').doc(booking.tourId).get();
        if (tourDoc.exists) {
          const tourData = tourDoc.data();
          if (!supplierName || supplierName === "") {
            const tourVendor = tourData?.supplierName || tourData?.vendor || tourData?.businessName || tourData?.vendorName;
            if (tourVendor && tourVendor !== siteName && tourVendor !== `${siteName} (Platform)`) {
              supplierName = tourVendor;
            }
          }
          if (!supplierEmail || supplierEmail === "N/A") {
             const tourSupplierEmail = tourData?.supplierEmail || tourData?.vendorEmail;
             if (tourSupplierEmail) {
                supplierEmail = tourSupplierEmail;
             }
          }
        }
      }

      if (supplierData) {
        const foundName = supplierData.companyName || supplierData.businessName || supplierData.displayName || (supplierData.firstName ? `${supplierData.firstName} ${supplierData.lastName || ''}`.trim() : null);
        if (foundName && foundName !== siteName && foundName !== `${siteName} (Platform)`) {
          supplierName = foundName;
        }
        
        supplierPhone = supplierData.phoneNumber || 'N/A';
        
        if (supplierData.commissionRate !== undefined) {
          commissionRate = Number(supplierData.commissionRate);
        }
        
        if (supplierData.publicEmail) {
          supplierEmail = supplierData.publicEmail;
        } else if (supplierData.email) {
          supplierEmail = supplierData.email;
        }
      }
    } catch (err) {
      console.error("[Email Resolver] Error resolving supplier details:", err);
    }
  }

  // Safety fallback
  if (!supplierName || 
      supplierName.toLowerCase() === 'supplier' || 
      supplierName.toLowerCase() === 'admin' ||
      supplierName === "Balitrava.com (Platform)" ||
      supplierName === `${config.siteName || "Your Tour Site"} (Platform)` ||
      ((!supplierName || supplierName.trim() === "") && (!booking.supplierId || booking.supplierId === 'admin'))) {
     supplierName = config.siteName || "Your Tour Site";
  }

  return {
    supplierName,
    supplierPhone,
    supplierEmail,
    commissionRate
  };
}
