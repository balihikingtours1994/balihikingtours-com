import { EMAIL_TEMPLATES, emailBaseTemplate } from "../emailTemplates.ts";
import { formatCurrency, parseCurrency, resolveSupplierForBooking } from "./recipientResolver.ts";
import { renderVisualEmailHtml, resolveVisualTemplateForType } from "./visualTemplateEngine.ts";
import type { EmailConfig } from "./types.ts";
import type { ConvexServerEnv } from "../convexAdmin.ts";

export interface RenderedBookingEmail {
  skipped?: boolean;
  reason?: string;
  to?: string;
  subject?: string;
  html?: string;
  booking?: any;
}

function escHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function performReplacement(text: string, data: Record<string, any>): string {
  if (!text) return "";
  // Single-pass token replacement prevents recursive / double-placeholder injection
  return text.replace(/\{\{[a-zA-Z0-9_]+\}\}/g, (token) => {
    if (Object.prototype.hasOwnProperty.call(data, token)) {
      const val = data[token];
      return val !== undefined && val !== null ? String(val) : "";
    }
    return token;
  });
}

/**
 * Runtime-agnostic booking email builder shared by both Node.js (Express)
 * and Cloudflare Workers edge runtime. Zero Node-only dependencies.
 */
export async function renderBookingEmail(params: {
  type: string;
  booking: any;
  config: EmailConfig;
  requestedTo?: string;
  extraInfo?: Record<string, any>;
  appUrl: string;
  adminFallbackEmail?: string;
  overrideEnv?: ConvexServerEnv;
}): Promise<RenderedBookingEmail> {
  const { type, booking, config, extraInfo, overrideEnv } = params;
  const baseTemplate = EMAIL_TEMPLATES[type];
  const customTemplate = config.templates?.[type];

  if (!baseTemplate && !customTemplate) {
    return {
      skipped: true,
      reason: "Template not found",
      booking,
    };
  }

  const resolvedTemplate = resolveVisualTemplateForType(type, config.templates, config.primaryColor);
  if (!resolvedTemplate.enabled) {
    return {
      skipped: true,
      reason: "Template disabled",
      booking,
    };
  }

  let subject = resolvedTemplate.subject || "Booking Notification";
  let body = resolvedTemplate.body || "";

  const { supplierName, supplierPhone, supplierEmail, commissionRate: resolvedCommissionRate } =
    await resolveSupplierForBooking(booking, config, overrideEnv);

  let commissionRate = resolvedCommissionRate;
  let supplierCommissionVal = 0;
  let supplierEarningsVal = 0;
  let supplierInfo = "";
  let supplierRow = "";
  let supplierContactConfirmed = "";

  if (booking) {
    const showSupplierContact =
      (!type.startsWith("admin_") && !type.startsWith("supplier_")) ||
      booking.status === "confirmed" ||
      booking.status === "pending";

    supplierRow = `
      <tr>
        <td style="padding: 12px 0; color: #64748b; border-bottom: 1px solid #f1f5f9;">Supplier</td>
        <td align="right" style="padding: 12px 0; font-weight: 700; color: #0f172a; border-bottom: 1px solid #f1f5f9;">
          ${escHtml(supplierName)}${showSupplierContact && supplierPhone !== "N/A" ? `<br/><span style="font-size: 11px; color: #64748b; font-weight: 500;">${escHtml(supplierPhone)}</span>` : ""}
        </td>
      </tr>
    `;

    if (booking.status === "confirmed") {
      const waLink =
        supplierPhone !== "N/A" && supplierPhone !== null
          ? `https://wa.me/${supplierPhone.toString().replace(/\D/g, "")}`
          : null;
      supplierContactConfirmed = `
        <div style="margin-top: 30px; padding: 25px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px;">
          <div style="font-weight: 800; font-size: 11px; color: #94a3b8; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.5px;">Operator Contact</div>
          <p style="font-size: 13px; color: #475569; margin-bottom: 15px; font-weight: 500;">Direct contact for your tour operator:</p>
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            ${waLink ? `<a href="${escHtml(waLink)}" style="display: inline-block; background-color: #0f172a; color: white; padding: 10px 18px; border-radius: 2px; text-decoration: none; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;">WhatsApp Contact</a>` : ""}
            <a href="mailto:${escHtml(supplierEmail)}" style="display: inline-block; border: 1px solid #0f172a; color: #0f172a; padding: 10px 18px; border-radius: 2px; text-decoration: none; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;">Email Operator</a>
          </div>
        </div>
      `;
    }

    const amount = parseCurrency(booking.totalAmount);
    if (booking.merchantFee !== undefined && Number(booking.merchantFee) > 0) {
      supplierCommissionVal = Number(booking.merchantFee);
    } else if (booking.commissionAmount !== undefined && Number(booking.commissionAmount) > 0) {
      supplierCommissionVal = Number(booking.commissionAmount);
    } else {
      supplierCommissionVal = (amount * commissionRate) / 100;
    }

    if (booking.supplierEarnings !== undefined && Number(booking.supplierEarnings) > 0) {
      supplierEarningsVal = Number(booking.supplierEarnings);
    } else {
      supplierEarningsVal = amount - supplierCommissionVal;
    }

    if (amount > 0 && supplierCommissionVal > 0) {
      const rawRate = (supplierCommissionVal / amount) * 100;
      commissionRate = Math.round(rawRate * 10) / 10;
    }
  }

  const supplierCommission = formatCurrency(supplierCommissionVal);
  const supplierEarnings = formatCurrency(supplierEarningsVal);

  // Resolve recipient according to notification audience (ignoring unverified placeholder emails)
  const cleanRecipient = (val?: string) => {
    const trimmed = String(val || "").trim();
    if (!trimmed) return "";
    const lower = trimmed.toLowerCase();
    if (lower === "hello@yourtoursite.com" || lower.endsWith("@yourtoursite.com")) return "";
    return trimmed;
  };
  const adminFallback =
    cleanRecipient(config.adminNotificationEmail) ||
    cleanRecipient(params.adminFallbackEmail) ||
    cleanRecipient(config.supportEmail) ||
    (config.senderEmail && config.senderEmail !== "onboarding@resend.dev"
      ? cleanRecipient(config.senderEmail)
      : "") ||
    "";

  let to = "";
  if (type.startsWith("admin_")) {
    to = adminFallback.trim();
  } else if (type.startsWith("supplier_")) {
    let recipientEmail = "";
    if (supplierEmail && supplierEmail !== "N/A" && supplierEmail.trim() !== "") {
      recipientEmail = supplierEmail.trim();
    } else if (booking?.supplierEmail && String(booking.supplierEmail).trim() !== "") {
      recipientEmail = String(booking.supplierEmail).trim();
    }
    to = recipientEmail || (booking ? adminFallback.trim() : "");
    if (!to) {
      return { skipped: true, reason: "Supplier email not found", booking };
    }
  } else {
    to = String(params.requestedTo || booking?.customerData?.email || "").trim();
  }

  if (!to) {
    return { skipped: true, reason: "No recipient email", booking };
  }

  const ro = booking?.rideOptions;
  const isSingleTandem =
    booking?.bookingModel === "single_tandem" ||
    Boolean(ro && ((ro.singleCount || 0) > 0 || (ro.tandemCount || 0) > 0));

  const guestsText =
    isSingleTandem && ro
      ? (() => {
          const parts: string[] = [];
          if (ro.singleCount > 0) parts.push(`${ro.singleCount} ${ro.singleLabel || "Single"}`);
          if (ro.tandemCount > 0) parts.push(`${ro.tandemCount} ${ro.tandemLabel || "Tandem"}`);
          const totalPax = (ro.singleCount || 0) + (ro.tandemCount || 0) * 2;
          return parts.length > 0 ? `${parts.join(" + ")} (${totalPax} Guests)` : `${totalPax} Guests`;
        })()
      : booking?.participants
      ? `${booking.participants.adults || 0} Adults${booking.participants.children > 0 ? `, ${booking.participants.children} Children` : ""}`
      : "N/A";

  let displayDate = booking?.date || "";
  if (displayDate) {
    try {
      const dateObj = new Date(displayDate);
      if (!isNaN(dateObj.getTime())) {
        displayDate = dateObj.toLocaleDateString("en-US", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        });
      }
    } catch {
      // keep raw date
    }
  }

  let priceBreakdownHtml = "";
  if (booking) {
    const pricing = booking.pricingBreakdown || { adultRate: 0, childRate: 0, packageTotal: 0 };
    const participants = booking.participants || { adults: 0, children: 0 };

    priceBreakdownHtml = `
      <tr>
        <td colspan="2" style="padding: 0 0 10px; font-weight: 700; color: #1a1a1a; border-bottom: 1px solid #f1f5f9;">
          Package: ${escHtml(booking.packageName)}
        </td>
      </tr>
      ${
        isSingleTandem && ro
          ? `
        ${
          (ro.singleCount || 0) > 0
            ? `
        <tr>
          <td style="padding: 10px 0; color: #666;">${escHtml(ro.singleLabel || "Single")} x${ro.singleCount} @${formatCurrency(Number(ro.singlePrice ?? pricing.singleRate) || 0)}</td>
          <td align="right" style="padding: 10px 0; font-weight: 700; color: #1a1a1a;">${formatCurrency(ro.singleCount * (Number(ro.singlePrice ?? pricing.singleRate) || 0))}</td>
        </tr>
        `
            : ""
        }
        ${
          (ro.tandemCount || 0) > 0
            ? `
        <tr>
          <td style="padding: 10px 0; color: #666;">${escHtml(ro.tandemLabel || "Tandem")} x${ro.tandemCount} @${formatCurrency(Number(ro.tandemPrice ?? pricing.tandemRate) || 0)}</td>
          <td align="right" style="padding: 10px 0; font-weight: 700; color: #1a1a1a;">${formatCurrency(ro.tandemCount * (Number(ro.tandemPrice ?? pricing.tandemRate) || 0))}</td>
        </tr>
        `
            : ""
        }
      `
          : `
        ${
          participants.adults > 0
            ? `
        <tr>
          <td style="padding: 10px 0; color: #666;">Adults x${participants.adults} @${formatCurrency(pricing.adultRate)}</td>
          <td align="right" style="padding: 10px 0; font-weight: 700; color: #1a1a1a;">${formatCurrency(participants.adults * pricing.adultRate)}</td>
        </tr>
        `
            : ""
        }
        ${
          participants.children > 0
            ? `
        <tr>
          <td style="padding: 10px 0; color: #666;">Children x${participants.children} @${formatCurrency(pricing.childRate)}</td>
          <td align="right" style="padding: 10px 0; font-weight: 700; color: #1a1a1a;">${formatCurrency(participants.children * pricing.childRate)}</td>
        </tr>
        `
            : ""
        }
      `
      }
    `;

    if (Number(booking.transportTotal) > 0) {
      priceBreakdownHtml += `
        <tr>
          <td style="padding: 8px 0; color: #666;">Vehicle Upgrade${booking.selectedTransport?.name ? ` (${escHtml(booking.selectedTransport.name)})` : ''}</td>
          <td align="right" style="padding: 8px 0; font-weight: 700; color: #1a1a1a;">${formatCurrency(booking.transportTotal)}</td>
        </tr>
      `;
    }

    if (Array.isArray(booking.selectedExtendedStops) && booking.selectedExtendedStops.length > 0) {
      priceBreakdownHtml += `
        <tr>
          <td colspan="2" style="padding: 15px 0 5px; font-size: 10px; font-weight: 900; color: #1a1a1a; text-transform: uppercase; letter-spacing: 1px;">Extended Itinerary</td>
        </tr>
      `;
      booking.selectedExtendedStops.forEach((stop: any) => {
        priceBreakdownHtml += `
          <tr>
            <td style="padding: 5px 0 10px;">
              <div style="color: #666;">${escHtml(stop.title)}${stop.extraDuration ? ` (${escHtml(stop.extraDuration)})` : ''}</div>
            </td>
            <td align="right" style="padding: 5px 0 10px; font-weight: 700; color: #1a1a1a;">
              ${formatCurrency(Number(stop.subtotal) || Number(stop.lineTotal) || Number(stop.price) || 0)}
            </td>
          </tr>
        `;
      });
    }

    if (Array.isArray(booking.selectedAddOns) && booking.selectedAddOns.length > 0) {
      priceBreakdownHtml += `
        <tr>
          <td colspan="2" style="padding: 15px 0 5px; font-size: 10px; font-weight: 900; color: #1a1a1a; text-transform: uppercase; letter-spacing: 1px;">Tour Extras</td>
        </tr>
      `;
      booking.selectedAddOns.forEach((addon: any) => {
        priceBreakdownHtml += `
          <tr>
            <td style="padding: 5px 0 10px;">
              <div style="color: #666;">${escHtml(addon.name)} x${addon.quantity || 1}</div>
            </td>
            <td align="right" style="padding: 5px 0 10px; font-weight: 700; color: #1a1a1a;">
              ${formatCurrency((Number(addon.price) || 0) * (Number(addon.quantity) || 1))}
            </td>
          </tr>
        `;
      });
    }

    if (Number(booking.discountAmount) > 0) {
      priceBreakdownHtml += `
        <tr style="border-top: 1px solid #f1f5f9;">
          <td style="padding: 10px 0;">
            <div style="font-weight: 700; color: #ef4444;">Discount</div>
            <div style="font-size: 11px; color: #ef4444;">${escHtml(booking.couponCode || "Promo Code")}</div>
          </td>
          <td align="right" style="padding: 10px 0; font-weight: 700; color: #ef4444;">
            -${formatCurrency(booking.discountAmount)}
          </td>
        </tr>
      `;
    }
  }

  let normalizedAppUrl = (params.appUrl || "https://yourtoursite.com").trim();
  if (!normalizedAppUrl.startsWith("http")) normalizedAppUrl = `https://${normalizedAppUrl}`;
  normalizedAppUrl = normalizedAppUrl.replace(/\/$/, "");

  const bookingIdShort = booking?.id ? String(booking.id).substring(0, 8).toUpperCase() : "N/A";
  const safeCustomerName = escHtml(booking?.customerData?.fullName || "Guest");
  const placeholders: Record<string, any> = {
    "{{customerName}}": safeCustomerName,
    "{{bookingId}}": escHtml(bookingIdShort),
    "{{tourTitle}}": escHtml(booking?.tourTitle || "Selected Tour"),
    "{{packageName}}": escHtml(booking?.packageName || "Selected Package"),
    "{{date}}": escHtml(displayDate),
    "{{time}}": escHtml(booking?.time || "TBA"),
    "{{guests}}": escHtml(guestsText),
    "{{totalAmount}}": booking ? formatCurrency(booking.totalAmount) : "N/A",
    "{{priceBreakdown}}": priceBreakdownHtml,
    "{{commissionRate}}": commissionRate,
    "{{supplierCommission}}": supplierCommission,
    "{{supplierEarnings}}": supplierEarnings,
    "{{supplierName}}": escHtml(supplierName),
    "{{supplierInfo}}": escHtml(supplierInfo),
    "{{supplierEmail}}": escHtml(supplierEmail),
    "{{status}}": escHtml(booking?.status || "N/A"),
    "{{phone}}": escHtml(booking?.customerData?.phone || "N/A"),
    "{{email}}": escHtml(booking?.customerData?.email || "N/A"),
    "{{nationality}}": escHtml(booking?.customerData?.nationality || booking?.customerData?.country || "N/A"),
    "{{paymentMethod}}": escHtml(booking?.paymentMethod || "Bank Transfer"),
    "{{supplierRow}}": supplierRow,
    "{{greeting}}": type.startsWith("admin_")
      ? "Hi <strong>Administrator</strong>,"
      : type.startsWith("supplier_")
      ? ""
      : `Hi <strong>${safeCustomerName}</strong>,`,
    "{{greeting_section}}": type.startsWith("admin_")
      ? `<p style="font-size: 15px; color: #1e293b; margin-bottom: 25px; line-height: 1.6;">Hi <strong>Administrator</strong>,</p>`
      : type.startsWith("supplier_")
      ? ""
      : `<p style="font-size: 15px; color: #1e293b; margin-bottom: 25px; line-height: 1.6;">Hi <strong>${safeCustomerName}</strong>,</p>`,
    "{{paymentInstructions}}":
      booking && type === "booking_pending" && !type.startsWith("admin_")
        ? booking.paymentMethod === "pay_on_arrival"
          ? `
      <div style="margin-bottom: 40px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background-color: #f8fafc; padding: 15px 20px; border-bottom: 1px solid #e2e8f0;">
              <div style="font-size: 13px; font-weight: 800; color: #1a1a1a;">
                  Payment Instructions (Pay on Arrival)
              </div>
          </div>
          <div style="padding: 25px; background-color: #ffffff;">
              <p style="margin: 0 0 15px; font-size: 14px; line-height: 1.5; color: #444444;">
                  You have selected <strong>Cash on Arrival</strong>. Please prepare the cash payment of <strong>${formatCurrency(booking.totalAmount)}</strong> (in Indonesian Rupiah IDR or equivalent USD/AUD) to be paid directly to our guide or driver on the day of your activity.
              </p>
              <p style="margin: 0; font-size: 13px; font-style: italic; color: #64748b; line-height: 1.5;">
                  * Your booking is confirmed and secured. No advance online payment is required.
              </p>
          </div>
      </div>
      `
          : `
      <div style="margin-bottom: 40px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background-color: #f8fafc; padding: 15px 20px; border-bottom: 1px solid #e2e8f0;">
              <div style="font-size: 13px; font-weight: 800; color: #1a1a1a;">
                  Payment Instructions (Bank Transfer)
              </div>
          </div>
          <div style="padding: 25px; background-color: #ffffff;">
              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; color: #444444;">
                  To secure your booking, please complete your payment of <strong>${formatCurrency(booking.totalAmount)}</strong>. You can pay via Bank Transfer to:
              </p>
              <div style="background-color: #f1f5f9; border-radius: 8px; padding: 20px;">
                  <table width="100%" style="font-size: 14px; color: #1a1a1a;">
                      <tr>
                          <td style="padding: 6px 0; color: #64748b;">Bank</td>
                          <td align="right" style="padding: 6px 0; font-weight: 700;">${escHtml(config.bankName || "Contact Support")}</td>
                      </tr>
                      <tr>
                          <td style="padding: 6px 0; color: #64748b;">Account No.</td>
                          <td align="right" style="padding: 6px 0; font-weight: 700;">${escHtml(config.accountNumber || "Available upon request")}</td>
                      </tr>
                      <tr>
                          <td style="padding: 6px 0; color: #64748b;">Account Holder</td>
                          <td align="right" style="padding: 6px 0; font-weight: 700;">${escHtml(config.accountHolder || config.siteName || "Merchant Account")}</td>
                      </tr>
                      ${
                        config.swiftCode
                          ? `
                      <tr>
                          <td style="padding: 6px 0; color: #64748b;">SWIFT CODE</td>
                          <td align="right" style="padding: 6px 0; font-weight: 700;">${escHtml(config.swiftCode)}</td>
                      </tr>`
                          : ""
                      }
                  </table>
              </div>
              <p style="margin: 20px 0 0; font-size: 13px; font-style: italic; color: #64748b; line-height: 1.5;">
                  * ${escHtml(config.bankInstructions || "After transfer, please send your transfer receipt. Once your receipt is validated your Booking Status will be confirmed.")}
              </p>
          </div>
      </div>
      `
        : "",
    "{{supplierContactConfirmed}}": supplierContactConfirmed,
    "{{pickupAddress}}": escHtml(booking?.customerData?.pickupAddress || "Meet at location"),
    "{{whatsappLink}}": `https://wa.me/${(config.supportPhone || "").replace(/\D/g, "")}`,
    "{{siteName}}": escHtml(config.siteName || "Your Tour Site"),
    "{{supportPhone}}": escHtml(config.supportPhone || ""),
    "{{appUrl}}": escHtml(normalizedAppUrl),
    "{{viewBookingUrl}}": escHtml(`${normalizedAppUrl}/booking-confirmation/${encodeURIComponent(String(booking?.id || ""))}`),
    "{{guideRow}}": (() => {
      const guideName = extraInfo?.["{{guideName}}"] || booking?.assignedGuideName;
      const guideWhatsapp = extraInfo?.["{{guideWhatsapp}}"] || booking?.assignedGuideWhatsapp;
      if (!guideName) return "";
      return `
      <tr>
          <td style="padding: 8px 0; color: #888888;">Guide</td>
          <td align="right" style="padding: 8px 0; font-weight: 700; color: #1a1a1a;">${escHtml(guideName)}</td>
      </tr>
      ${
        guideWhatsapp
          ? `
      <tr>
          <td style="padding: 8px 0; color: #888888;">Guide WhatsApp</td>
          <td align="right" style="padding: 8px 0; font-weight: 700; color: #0055ff;">${escHtml(guideWhatsapp)}</td>
      </tr>
      `
          : ""
      }
    `;
    })(),
    ...(() => {
      // Strictly allowlist safe non-structural placeholders from extraInfo so callers
      // cannot overwrite {{viewBookingUrl}}, {{appUrl}}, or inject raw HTML/phishing links.
      const SAFE_EXTRA_KEYS = new Set([
        "{{guideName}}",
        "{{guideWhatsapp}}",
        "{{changeReason}}",
        "{{cancellationReason}}",
        "{{adminNote}}",
        "{{customMessage}}",
        "{{newDate}}",
        "{{newTime}}",
        "{{oldDate}}",
        "{{oldTime}}",
      ]);
      const safeExtras: Record<string, string> = {};
      if (extraInfo && typeof extraInfo === "object") {
        for (const [k, v] of Object.entries(extraInfo)) {
          if (SAFE_EXTRA_KEYS.has(k) && v !== undefined && v !== null) {
            safeExtras[k] = String(v)
              .slice(0, 1000)
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;")
              .replace(/'/g, "&#39;");
          }
        }
      }
      return safeExtras;
    })(),
  };

  body = performReplacement(body, placeholders);
  subject = performReplacement(subject, placeholders);
  placeholders["{{body}}"] = body;

  let html = "";
  if (booking || resolvedTemplate.visual) {
    const renderedVisual = renderVisualEmailHtml({
      type,
      template: resolvedTemplate,
      booking,
      config,
      placeholders,
      appUrl: normalizedAppUrl,
      supplierName,
      supplierPhone,
      supplierEmail,
    });
    subject = renderedVisual.subject;
    html = renderedVisual.html;
  } else {
    html = emailBaseTemplate(subject, "New Notification", body, config);
  }

  return { to, subject, html, booking };
}
