import { getAdminDb, type ConvexServerEnv } from "../convexAdmin.ts";
import type { EmailLogEntry } from "./types.ts";

/**
 * Logs an email event under 'email_logs' with error handling
 * so that any issues in logging do not disrupt the actual email flow.
 */
export async function logEmailAttempt(
  entry: {
    to: string;
    type: string;
    bookingId: string | null;
    subject: string;
    status: "success" | "skipped" | "failed";
    reason?: string;
    provider: string;
    errorDetails?: string;
  },
  overrideEnv?: ConvexServerEnv
) {
  try {
    const db = getAdminDb(overrideEnv);
    const logData: EmailLogEntry = {
      ...entry,
      createdAt: new Date().toISOString(),
    };

    console.log(`[Email Logger] Logging attempt for ${entry.type} to ${entry.to} [Status: ${entry.status}]`);
    await db.collection("email_logs").add(logData);
  } catch (err: any) {
    console.warn("[Email Logger] Email log write failed:", err?.message || err);
  }
}
