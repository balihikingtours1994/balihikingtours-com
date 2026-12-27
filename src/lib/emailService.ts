import { Booking } from "../types";
import { auth } from "./convexAuth";
import { fetchWithRetry } from "./fetchWithRetry";

export interface SendBookingEmailResult {
  success: boolean;
  skipped?: boolean;
  reason?: string;
  provider?: string;
  id?: string;
  error?: string;
}

/**
 * Sends a booking email by delegating to the backend API with exponential backoff
 * retries (1s -> 2s -> 4s) on transient network, 429, or 5xx errors.
 */
export async function sendBookingEmail(
  type: string,
  booking: Booking,
  extraInfo?: any
): Promise<SendBookingEmailResult> {
  try {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken().catch(() => null) : null;

    const currentOrigin = typeof window !== "undefined" ? window.location.origin : "";
    const response = await fetchWithRetry("/api/send-email", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      retries: 3,
      baseDelayMs: 1000,
      timeoutMs: 15_000,
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        type,
        booking,
        extraInfo: {
          ...(extraInfo || {}),
          appUrl: currentOrigin || (extraInfo && extraInfo.appUrl),
        },
      }),
    });

    const data: any = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errMsg = data?.error || `Failed to send email (HTTP ${response.status})`;
      console.error(`[Email Service] ${type} failed:`, errMsg);
      return { success: false, error: errMsg };
    }

    if (data.skipped) {
      console.warn(
        `[Email Service] Email skipped (${type}): ${data.reason || "Template disabled or provider not configured"}`
      );
      return { success: true, skipped: true, reason: data.reason };
    }

    console.log(`[Email Service] Email ${type} processed successfully via ${data.provider || "provider"}`);
    return { success: true, provider: data.provider, id: data.id };
  } catch (error: any) {
    const errMsg = error?.message || "Unexpected error sending booking email";
    console.error(`[Email Service] Error sending booking email (${type}):`, errMsg);
    return { success: false, error: errMsg };
  }
}
