export interface TripPlanEmailPayload {
  travelerName?: string;
  startDate?: string;
  duration?: number;
  companion?: string;
  partySize?: number;
  travelStyle?: string;
  budget?: string;
  regions?: string[];
  planTitle: string;
  summary?: string;
  estimatedTotalBudget?: {
    amount?: string;
    breakdown?: string;
  };
  dailyPlans: Array<{
    day: number;
    title: string;
    activities?: Array<{
      time?: string;
      title: string;
      description?: string;
      type?: string;
    }>;
    accommodationRecommendation?: {
      name?: string;
      reason?: string;
      estimatedPrice?: string;
    };
  }>;
  travelTips?: string[];
  siteName?: string;
  appUrl?: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpUrl(raw?: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

/**
 * Renders a strictly HTML-escaped trip itinerary email on the server from structured JSON data.
 * This prevents unauthenticated callers from injecting arbitrary HTML into outgoing emails.
 */
export function buildSafeTripPlanEmail(
  plan: TripPlanEmailPayload,
  brandNameFallback = 'Your Tour Site',
  serverOrigin?: string
): { subject: string; html: string } {
  const siteName = escapeHtml((plan.siteName || brandNameFallback).slice(0, 100));
  const travelerName = escapeHtml((plan.travelerName || 'Traveler').slice(0, 80));
  const planTitle = escapeHtml((plan.planTitle || 'Your Custom Bali Itinerary').slice(0, 180));
  const summary = escapeHtml((plan.summary || '').slice(0, 800));
  const duration = Math.max(1, Math.min(21, Number(plan.duration || plan.dailyPlans?.length || 5)));
  const partySize = Math.max(1, Math.min(30, Number(plan.partySize || 2)));
  const startDate = escapeHtml((plan.startDate || '').slice(0, 60));
  const companion = escapeHtml((plan.companion || '').slice(0, 80));
  const travelStyle = escapeHtml((plan.travelStyle || '').slice(0, 120));
  const budget = escapeHtml((plan.budget || '').slice(0, 100));
  const regions = Array.isArray(plan.regions)
    ? plan.regions.slice(0, 10).map((r) => escapeHtml(String(r).slice(0, 60))).join(', ')
    : '';
  // Never trust client-supplied plan.appUrl for outbound CTA links
  const appUrl = safeHttpUrl(serverOrigin).replace(/\/$/, '');

  const days = Array.isArray(plan.dailyPlans) ? plan.dailyPlans.slice(0, 21) : [];
  const daysHtml = days
    .map((day, idx) => {
      const dayNum = Number(day?.day) || idx + 1;
      const dayTitle = escapeHtml((day?.title || `Day ${dayNum}`).slice(0, 160));
      const activities = Array.isArray(day?.activities) ? day.activities.slice(0, 8) : [];
      const activitiesHtml = activities
        .map((act) => {
          const time = escapeHtml((act?.time || '').slice(0, 32));
          const title = escapeHtml((act?.title || '').slice(0, 160));
          const desc = escapeHtml((act?.description || '').slice(0, 420));
          return `
            <tr>
              <td style="padding: 8px 12px 8px 0; vertical-align: top; width: 88px; font-size: 12px; font-weight: 700; color: #B86B1E; white-space: nowrap;">${time}</td>
              <td style="padding: 8px 0; vertical-align: top; border-bottom: 1px solid #EFE8DC;">
                <div style="font-size: 14px; font-weight: 700; color: #163326; margin-bottom: 3px;">${title}</div>
                ${desc ? `<div style="font-size: 13px; color: #525B55; line-height: 1.55;">${desc}</div>` : ''}
              </td>
            </tr>`;
        })
        .join('');

      const stay = day?.accommodationRecommendation;
      const stayHtml = stay?.name
        ? `<div style="margin-top: 12px; padding: 12px 14px; background-color: #F3EDE2; border-radius: 10px; font-size: 12px; color: #163326;">
            <strong>Recommended Stay:</strong> ${escapeHtml(stay.name.slice(0, 140))}
            ${stay.estimatedPrice ? ` &middot; <span style="color: #B86B1E; font-weight: 700;">${escapeHtml(stay.estimatedPrice.slice(0, 60))}</span>` : ''}
            ${stay.reason ? `<div style="margin-top: 4px; color: #525B55;">${escapeHtml(stay.reason.slice(0, 260))}</div>` : ''}
          </div>`
        : '';

      return `
        <div style="margin-bottom: 22px; padding: 20px; background-color: #FFFFFF; border: 1px solid #E6DDD0; border-radius: 14px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; color: #B86B1E; margin-bottom: 4px;">Day ${dayNum}</div>
          <h3 style="margin: 0 0 12px; font-size: 18px; color: #163326; font-family: Georgia, serif;">${dayTitle}</h3>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
            ${activitiesHtml}
          </table>
          ${stayHtml}
        </div>`;
    })
    .join('');

  const tips = Array.isArray(plan.travelTips) ? plan.travelTips.slice(0, 8) : [];
  const tipsHtml =
    tips.length > 0
      ? `<div style="margin-top: 24px; padding: 20px; background-color: #163326; color: #FAF7F2; border-radius: 14px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; color: #E2A96B; margin-bottom: 10px;">Local Travel Tips</div>
          <ul style="margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.65; color: #EDE6DA;">
            ${tips.map((t) => `<li style="margin-bottom: 6px;">${escapeHtml(String(t).slice(0, 260))}</li>`).join('')}
          </ul>
        </div>`
      : '';

  const metaParts = [
    `${duration} ${duration === 1 ? 'Day' : 'Days'}`,
    startDate ? `Starting ${startDate}` : '',
    companion ? `${companion} (${partySize} ${partySize === 1 ? 'Guest' : 'Guests'})` : `${partySize} ${partySize === 1 ? 'Guest' : 'Guests'}`,
    travelStyle,
    budget,
  ].filter(Boolean);

  const budgetHtml = plan.estimatedTotalBudget?.amount
    ? `<div style="margin-bottom: 22px; padding: 16px 20px; background-color: #F3EDE2; border: 1px solid #E6DDD0; border-radius: 12px;">
        <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #6B746C;">Estimated Total Budget</div>
        <div style="font-size: 20px; font-weight: 700; color: #163326; margin-top: 4px;">${escapeHtml(plan.estimatedTotalBudget.amount.slice(0, 120))}</div>
        ${plan.estimatedTotalBudget.breakdown ? `<div style="font-size: 13px; color: #525B55; margin-top: 4px;">${escapeHtml(plan.estimatedTotalBudget.breakdown.slice(0, 320))}</div>` : ''}
      </div>`
    : '';

  const subject = `Your Bali Trip Plan: ${(plan.planTitle || 'Custom Itinerary').replace(/[\r\n]+/g, ' ').slice(0, 110)}`;

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin: 0; padding: 0; background-color: #FAF7F2; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #163326;">
  <div style="max-width: 660px; margin: 0 auto; padding: 32px 18px;">
    <div style="background-color: #163326; color: #FAF7F2; padding: 30px 28px; border-radius: 18px 18px 0 0;">
      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.18em; color: #E2A96B; margin-bottom: 10px;">${siteName} &middot; Custom Bali Itinerary</div>
      <h1 style="margin: 0 0 10px; font-size: 26px; line-height: 1.25; font-family: Georgia, serif; font-weight: 600;">${planTitle}</h1>
      <p style="margin: 0; font-size: 14px; color: #E5DED1; line-height: 1.6;">Prepared especially for ${travelerName} &mdash; ${metaParts.join(' &middot; ')}</p>
    </div>

    <div style="background-color: #FAF7F2; border: 1px solid #E6DDD0; border-top: none; border-radius: 0 0 18px 18px; padding: 26px 24px;">
      ${summary ? `<p style="margin: 0 0 20px; font-size: 15px; line-height: 1.65; color: #2D3B32;">${summary}</p>` : ''}
      ${regions ? `<p style="margin: 0 0 20px; font-size: 13px; color: #6B746C;"><strong>Regions Covered:</strong> ${regions}</p>` : ''}
      ${budgetHtml}
      ${daysHtml}
      ${tipsHtml}
      ${appUrl ? `<div style="margin-top: 26px; text-align: center;"><a href="${escapeHtml(appUrl)}/tours" style="display: inline-block; background-color: #B86B1E; color: #FFFFFF; text-decoration: none; font-weight: 700; font-size: 13px; padding: 13px 26px; border-radius: 999px;">Explore Guided Bali Tours</a></div>` : ''}
      <p style="margin: 26px 0 0; font-size: 12px; color: #6B746C; text-align: center;">Sent by ${siteName}. Reply anytime if you would like a local specialist to refine this plan.</p>
    </div>
  </div>
</body>
</html>`;

  return { subject, html };
}
