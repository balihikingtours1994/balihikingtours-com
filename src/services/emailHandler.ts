import { getAdminApp, getAdminDb, safeVerifyIdToken, getDocViaRest } from "./convexAdmin.ts";
import { emailBaseTemplate } from "./emailTemplates.ts";

// Import isolated modular components
import { resolveEmailConfig } from "./email/recipientResolver.ts";
import { renderBookingEmail } from "./email/bookingEmailRenderer.ts";
import { generateVoucherPdf } from "./email/voucherGenerator.ts";
import { sendEmailViaProvider } from "./email/transporter.ts";
import { logEmailAttempt } from "./email/dbLogger.ts";
import { buildSafeTripPlanEmail } from "./tripPlanEmailBuilder.ts";

/**
 * Main orchestration function called by server API endpoints to securely send booking, admin, or supplier notifications.
 */
export async function handleSendEmail(reqBody: any, authHeader?: string, requestHost?: string) {
    let { to: requestedTo, subject: requestedSubject, html: requestedHtml, type, booking, extraInfo } = reqBody;
    let to = requestedTo;
    let subject = requestedSubject;
    let html = requestedHtml;

    console.log(`[Email Handler] START: Processing ${type || 'custom email'} to: ${to}`);
    if (booking) {
      console.log(`[Email Handler] Info: BookingID: ${booking.id}, PaymentMethod: ${booking.paymentMethod}, Status: ${booking.status}`);
    }

    // --- 1. SECURITY CONTROL ---
    getAdminApp(); // Ensure backend client is ready

    // Authenticate client user
    const idToken = (authHeader && authHeader.startsWith('Bearer ') && authHeader !== 'Bearer undefined') 
      ? authHeader.split('Bearer ')[1].trim() 
      : null;
    const dbEnv = {
      ...(idToken && idToken !== 'null' ? { sessionToken: idToken } : {}),
      ...(requestHost ? { requestHost } : {}),
    };
    const db = getAdminDb(dbEnv);
    let decodedToken: any = null;

    if (idToken && idToken !== 'null') {
      try {
        decodedToken = await safeVerifyIdToken(idToken);
      } catch (e: any) {
        console.warn("[Email Handler] Auth token verification failed:", e.message || e);
      }
    }

    const configuredAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const userEmail = (decodedToken?.email || '').trim().toLowerCase();
    const isRoleAdmin =
      decodedToken?.role === 'admin' ||
      decodedToken?.role === 'superadmin' ||
      decodedToken?.admin === true ||
      decodedToken?.isSuperAdmin === true;

    let isAdmin = Boolean(
      decodedToken && (isRoleAdmin || (configuredAdminEmail && userEmail === configuredAdminEmail))
    );
    let hasSupplierRole = Boolean(decodedToken && decodedToken.role === 'supplier');

    // Fallback role check in database
    if (decodedToken) {
      try {
        let userData: any = null;
        try {
          const userDoc = await db.collection('users').doc(decodedToken.uid).get();
          if (userDoc.exists) {
            userData = userDoc.data();
          }
        } catch (dbErr: any) {
          console.warn("[Email Handler] Admin SDK user lookup failed, falling back to REST:", dbErr.message || dbErr);
          userData = await getDocViaRest('users', decodedToken.uid, idToken || undefined);
        }

        if (userData) {
          if (!isAdmin && (userData.role === 'admin' || userData.role === 'superadmin')) {
            isAdmin = true;
            console.log(`[Email Handler] Verified admin role from DB for UID: ${decodedToken.uid}`);
          }
          if (!hasSupplierRole && userData.role === 'supplier') {
            hasSupplierRole = true;
          }
        }
      } catch (err: any) {
        console.warn("[Email Handler] User role lookup skipped or failed:", err.message || err);
      }
    }

    const makeHttpError = (message: string, statusCode: number) => {
      const err: any = new Error(message);
      err.statusCode = statusCode;
      return err;
    };

    // Always verify and load authoritative booking from DB BEFORE evaluating ownership / supplier / guest authorization
    let verifiedBookingFromDb = false;
    if (booking && typeof booking === 'object') {
      const bookingId = typeof booking.id === 'string' ? booking.id.trim() : '';
      if (bookingId) {
        try {
          const bookingDoc = await db.collection('bookings').doc(bookingId).get();
          if (bookingDoc.exists) {
            verifiedBookingFromDb = true;
            const dbBooking = bookingDoc.data() || {};
            booking = {
              ...dbBooking,
              id: bookingId,
              customerData: {
                ...(dbBooking?.customerData || {}),
              },
            };
            console.log(`[Email Handler] Verified booking from DB. Total: ${booking.totalAmount}`);
          }
        } catch (err) {
          console.warn(`[Email Handler] Failed to verify booking ${bookingId} from DB:`, err);
        }
      }
      if (!verifiedBookingFromDb && !isAdmin) {
        throw makeHttpError("Forbidden: Booking could not be verified.", 403);
      }
    }

    const bookingSupplierEmail = String(booking?.supplierEmail || '').trim().toLowerCase();
    const isSupplier = Boolean(
      booking &&
        decodedToken &&
        hasSupplierRole &&
        (decodedToken.uid === booking.supplierId ||
          (userEmail && bookingSupplierEmail && userEmail === bookingSupplierEmail))
    );
    const isOwner = Boolean(booking && decodedToken && decodedToken.uid === booking.userId);
    const isSelf = Boolean(
      decodedToken && typeof to === 'string' && userEmail && userEmail === to.trim().toLowerCase()
    );

    const serverOrigin = (
      process.env.APP_URL ||
      process.env.VITE_APP_URL ||
      (requestHost ? `https://${requestHost}` : '') ||
      ''
    )
      .trim()
      .replace(/\/$/, '');

    // Enforce routing security policies
    if (!type) {
      if (!isAdmin && !isSelf) {
        throw makeHttpError("Unauthorized: Generic email sending restricted to admins or oneself.", 403);
      }
    } else if (type === 'trip_plan') {
      if (!decodedToken || (!isAdmin && !isSelf)) {
        throw makeHttpError(
          "Unauthorized: Please sign in to email a trip plan to your own email address.",
          decodedToken ? 403 : 401
        );
      }
      const hasStructuredTripPlan =
        reqBody?.tripPlan &&
        typeof reqBody.tripPlan === 'object' &&
        typeof reqBody.tripPlan.planTitle === 'string' &&
        Array.isArray(reqBody.tripPlan.dailyPlans);

      if (hasStructuredTripPlan) {
        if (typeof to !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) {
          throw makeHttpError("Valid single recipient email is required for trip plan delivery.", 400);
        }
        const rendered = buildSafeTripPlanEmail(reqBody.tripPlan, undefined, serverOrigin);
        subject = rendered.subject;
        html = rendered.html;
      } else if (!isAdmin) {
        throw makeHttpError("Structured trip plan data is required.", 400);
      }
    } else if (type === 'test') {
      if (!isAdmin) {
        let debugMsg = "Unauthorized: Only admins can send test emails.";
        if (!decodedToken) {
          debugMsg += " (No valid authentication session found.)";
        } else {
          debugMsg += ` (Authenticated account ${userEmail || 'unknown_email'} does not have admin privileges.)`;
        }
        throw makeHttpError(debugMsg, decodedToken ? 403 : 401);
      }
    } else if (booking) {
      const isAnonymousBooking = verifiedBookingFromDb && booking.userId === 'anonymous';
      const guestAllowedTypes = [
        'booking_pending', 'booking_confirmed', 'admin_new_booking', 'booking_changed',
        'supplier_new_booking', 'supplier_booking_cancelled', 'supplier_booking_updated',
        'booking_status_updated', 'booking_status_confirmed', 'booking_change_request',
        'booking_change_approved', 'booking_cancellation_request', 'tour_completed_review_request',
        'admin_booking_confirmed', 'admin_booking_change_request', 'admin_booking_change_approved',
        'admin_booking_cancellation_request', 'admin_booking_cancellation_approved', 'admin_booking_completed',
        'supplier_booking_confirmed', 'supplier_booking_change_request', 'supplier_booking_change_approved',
        'supplier_booking_cancellation_request', 'supplier_booking_cancellation_approved', 'supplier_booking_completed'
      ];
      
      if (!isAdmin && !isOwner && !isSupplier && !(isAnonymousBooking && guestAllowedTypes.includes(type))) {
        throw makeHttpError("Forbidden: You are not authorized to send emails for this booking.", 403);
      }
    } else if (!isAdmin) {
      throw makeHttpError("Unauthorized: Restricted email type.", 403);
    }

    const config = await resolveEmailConfig(dbEnv);
    // Never accept client-supplied extraInfo.appUrl or extraInfo.emailLogoUrl overrides
    console.log(`[Email Handler] Provider Config: ${config.emailProvider}, Sender: ${config.senderEmail}`);

    try {
      // Short-circuit cleanly when provider is disabled
      if (config.emailProvider === 'none') {
        const reason = 'Provider not configured (set to none)';
        console.log(`[Email Handler] SKIPPING: Provider=${config.emailProvider}`);
        await logEmailAttempt({
          to: Array.isArray(to) ? to.join(', ') : (to || "Unknown"),
          type: type || "custom",
          bookingId: booking?.id || null,
          subject: subject || requestedSubject || "No Subject",
          status: "skipped",
          reason,
          provider: config.emailProvider
        }, dbEnv);
        return { success: true, skipped: true, reason };
      }

      // Check templates and enable switches (trip_plan is pre-rendered by buildSafeTripPlanEmail)
      if (type && type !== 'trip_plan') {
        if (type === 'test') {
          subject = subject || `Test Email - ${config.siteName || config.senderName || 'Tour Operator'}`;
          const rawHtml = String(html || '');
          if (!rawHtml.trim().toLowerCase().startsWith('<!doctype html')) {
            html = emailBaseTemplate(
              'Test Notification',
              'System check completed successfully.',
              rawHtml || '<p>This is a test notification.</p>',
              config
            );
          }
        } else {
          if (booking && !isAdmin) {
            // Force authoritative DB recipient resolution for non-admin booking notifications
            to = "";
          }

          let appUrl = (
            (config as any).appUrl ||
            serverOrigin ||
            'https://yourtoursite.com'
          ).trim();
          if (!appUrl.startsWith('http')) appUrl = `https://${appUrl}`;
          appUrl = appUrl.replace(/\/$/, '');

          const rendered = await renderBookingEmail({
            type,
            booking,
            config,
            requestedTo: to,
            extraInfo,
            appUrl,
            adminFallbackEmail: process.env.ADMIN_EMAIL,
            overrideEnv: dbEnv,
          });

          if (rendered.skipped) {
            const reason = rendered.reason || 'Skipped';
            console.log(`[Email Handler] SKIPPING ${type}: ${reason}`);
            await logEmailAttempt({
              to: to || "Unknown",
              type,
              bookingId: booking?.id || null,
              subject: requestedSubject || subject || "No Subject",
              status: "skipped",
              reason,
              provider: config.emailProvider,
            }, dbEnv);
            return { success: true, skipped: true, reason };
          }

          to = rendered.to || to;
          subject = rendered.subject || subject;
          html = rendered.html || html;
          console.log(`[Email Handler] Final Recipient resolved: ${to}`);
        }
      }

      // Generate PDF Voucher
      let attachment: any = null;
      if (type === 'booking_confirmed' && booking) {
        try {
          const pdfBuffer = await generateVoucherPdf(booking, config);
          attachment = {
            content: pdfBuffer.toString('base64'),
            filename: `Voucher-${booking.id.substring(0, 8).toUpperCase()}.pdf`,
            type: 'application/pdf',
            disposition: 'attachment'
          };
        } catch (pdfError) {
          console.error("[Email Handler] PDF Generation FAILED:", pdfError);
        }
      }

      // Sanitize recipient list
      const recipientsArray = typeof to === 'string'
        ? to.split(',').map(e => e.trim()).filter(Boolean)
        : Array.isArray(to) ? to.map((e: any) => e?.toString()?.trim()).filter(Boolean) : [];

      if (recipientsArray.length === 0) {
         console.warn(`[Email Handler] FAILED: No valid recipients found for ${type || 'custom email'}`);
         await logEmailAttempt({
           to: "none",
           type: type || "custom",
           bookingId: booking?.id || null,
           subject: subject || "No Subject",
           status: "skipped",
           reason: "Email recipients array resolved to empty",
           provider: config.emailProvider
         }, dbEnv);
         return { success: true, skipped: true, reason: 'No valid recipient email' };
      }

      // Trigger standard send transporter
      const result = await sendEmailViaProvider(config, {
        to: recipientsArray,
        subject,
        html,
        attachment
      });

      // Record successful or skipped dispatch
      await logEmailAttempt({
        to: recipientsArray.join(', '),
        type: type || "custom",
        bookingId: booking?.id || null,
        subject,
        status: result.skipped ? "skipped" : "success",
        reason: result.reason || undefined,
        provider: config.emailProvider
      }, dbEnv);

      return result;

    } catch (error: any) {
      console.error("[Email Handler Error] Dispatch FAILED:", error);
      
      // Register precise error in Diagnostic Log for the Admin UI to read
      await logEmailAttempt({
        to: Array.isArray(to) ? to.join(', ') : (to || "Unknown"),
        type: type || "custom",
        bookingId: booking?.id || null,
        subject: subject || "No Subject",
        status: "failed",
        errorDetails: String(error?.message || "Email delivery failed").slice(0, 500),
        reason: String(error?.message || "Unknown transportation dispatch error").slice(0, 300),
        provider: config.emailProvider
      }, dbEnv);

      throw error;
    }
}
