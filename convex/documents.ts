import { mutationGeneric, queryGeneric } from "convex/server";
import { ConvexError, v } from "convex/values";
import {
  extractIndexedFields,
  resolveSessionUser,
  verifyServerSecret,
  type VerifiedSessionInfo,
} from "./lib/security";

// Explicit default-deny public read allowlist (never fall through to `return true`)
const PUBLIC_READ_COLLECTIONS = new Set([
  "tours",
  "reviews",
  "categories",
  "tour_types",
  "tour_labels",
  "location_meta",
  "guides",
  "global_addons",
  "global_transports",
  "urgency_points",
  "pages",
  "popups",
  "inventory",
  "general_settings",
  "partner_settings",
]);

const PUBLIC_READ_SETTINGS_DOCS = new Set([
  "general",
  "analytics",
  "timeslots",
  "email_public",
  "payment",
]);

const ADMIN_ONLY_READ_COLLECTIONS = new Set([
  "communication_settings",
  "whatsapp_chats",
  "whatsapp_messages",
  "email_logs",
  "inquiries",
  "analytics_pageviews",
  "uploads",
  "paypal_orders",
]);

const ALLOWED_GUEST_BOOKING_STATUSES = new Set([
  "pending",
  "unpaid",
  "confirmed",
  "awaiting_payment",
  "pending_payment",
]);

const ALLOWED_RASTER_UPLOAD_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const PAYMENT_SECRET_FIELDS = [
  "paypalSecret",
  "paypalSandboxSecret",
  "stripeSecretKey",
  "webhookSecret",
];

const USER_SELF_EDITABLE_FIELDS = new Set([
  "displayName",
  "phoneNumber",
  "country",
  "photoURL",
  "companyName",
  "bio",
  "address",
  "publicEmail",
  "whatsapp",
  "payoutMethod",
  "wishlist",
  "savedTours",
  "preferences",
  "updatedAt",
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmailSafe(val: unknown): string {
  return typeof val === "string" ? val.trim().toLowerCase() : "";
}

function isValidEmailSafe(val: unknown): boolean {
  const normalized = normalizeEmailSafe(val);
  return normalized.length >= 5 && normalized.length <= 254 && EMAIL_REGEX.test(normalized);
}

function isOptionalNonNegativeNumber(val: unknown, max = 1_000_000_000): boolean {
  return val === undefined || val === null || (typeof val === "number" && Number.isFinite(val) && val >= 0 && val <= max);
}

function stripPaymentSecrets(data: Record<string, any> | null | undefined): Record<string, any> {
  if (!data || typeof data !== "object") return {};
  const clone = { ...data };
  for (const key of PAYMENT_SECRET_FIELDS) {
    delete clone[key];
  }
  return clone;
}

function projectPublicUserDoc(data: Record<string, any> | null | undefined, docId: string): Record<string, any> {
  const d = data && typeof data === "object" ? data : {};
  return {
    uid: d.uid || docId,
    displayName: typeof d.displayName === "string" ? d.displayName : "",
    companyName: typeof d.companyName === "string" ? d.companyName : "",
    photoURL: typeof d.photoURL === "string" ? d.photoURL : "",
    role: d.role === "supplier" || d.role === "agent" ? d.role : "customer",
    ...(typeof d.publicEmail === "string" && d.publicEmail ? { publicEmail: d.publicEmail } : {}),
  };
}

function sanitizeReadableDocData(
  collection: string,
  doc: { docId: string; data: any },
  caller: VerifiedSessionInfo | null,
  isServer: boolean
): any {
  if (isServer) return doc.data;

  // Never expose PayPal or payment API secrets to ANY browser client (even admins — keep strictly in server env)
  if (collection === "settings" && doc.docId === "payment") {
    return stripPaymentSecrets(doc.data);
  }

  // Never expose supplier/agent private bank accounts, payout methods, tax IDs, emails, phones, or rates publicly
  if (collection === "users") {
    const isSelf = Boolean(
      caller &&
        (doc.docId === caller.userId ||
          (doc.data?.email && normalizeEmailSafe(doc.data.email) === caller.email))
    );
    if (!caller?.isAdmin && !isSelf) {
      return projectPublicUserDoc(doc.data, doc.docId);
    }
  }

  if (collection === "bookings" && !caller?.isAdmin) {
    const isOwningSupplier = Boolean(caller?.isSupplier && doc.data?.supplierId === caller.userId);
    if (!isOwningSupplier) {
      const cleaned = { ...(doc.data || {}) };
      delete cleaned.merchantFee;
      delete cleaned.supplierEarnings;
      delete cleaned.supplierEmail;
      delete cleaned.payoutStatus;
      delete cleaned.adminNotes;
      delete cleaned.internalNotes;
      return cleaned;
    }
  }

  return doc.data;
}

function assertValidBookingPayload(nextData: Record<string, any>) {
  const customerEmail = normalizeEmailSafe(nextData.customerData?.email);
  if (!isValidEmailSafe(customerEmail)) {
    throw new Error("A valid customer email address is required for bookings.");
  }
  const fullName = nextData.customerData?.fullName;
  if (fullName !== undefined && (typeof fullName !== "string" || fullName.trim().length > 200)) {
    throw new Error("Customer full name must be under 200 characters.");
  }
  const phone = nextData.customerData?.phone;
  if (phone !== undefined && (typeof phone !== "string" || phone.length > 60)) {
    throw new Error("Customer phone number is too long.");
  }
  if (
    !isOptionalNonNegativeNumber(nextData.totalAmount) ||
    !isOptionalNonNegativeNumber(nextData.subtotal) ||
    !isOptionalNonNegativeNumber(nextData.transportTotal) ||
    !isOptionalNonNegativeNumber(nextData.discountAmount)
  ) {
    throw new Error("Booking monetary amounts must be valid non-negative numbers.");
  }
  if (nextData.participants && typeof nextData.participants === "object") {
    const { adults, children, infants } = nextData.participants;
    if (
      !isOptionalNonNegativeNumber(adults, 500) ||
      !isOptionalNonNegativeNumber(children, 500) ||
      !isOptionalNonNegativeNumber(infants, 500)
    ) {
      throw new Error("Participant counts must be valid non-negative numbers.");
    }
  }
}

function canReadDocument(
  collection: string,
  doc: { docId: string; data: any },
  caller: VerifiedSessionInfo | null
): boolean {
  if (caller?.isAdmin) return true;
  if (ADMIN_ONLY_READ_COLLECTIONS.has(collection)) return false;

  if (collection === "settings") {
    // Strictly allowlist public settings docs; block settings/access and any private docs
    return PUBLIC_READ_SETTINGS_DOCS.has(doc.docId);
  }

  if (collection === "coupons") {
    // Coupons are validated server-side via /api/coupons/validate; direct DB reads are admin-only
    return false;
  }

  if (collection === "bookings") {
    // Unauthenticated guest vouchers are served via HMAC-signed GET /api/bookings/voucher/:id or POST /api/bookings/track
    if (!caller) return false;
    const customerEmail = normalizeEmailSafe(doc.data?.customerData?.email);
    return (
      doc.data?.userId === caller.userId ||
      (caller.isSupplier && doc.data?.supplierId === caller.userId) ||
      (caller.emailVerified === true && customerEmail !== "" && customerEmail === caller.email)
    );
  }

  if (collection === "support_tickets" || collection === "saved_itineraries") {
    return Boolean(caller && doc.data?.userId === caller.userId);
  }
  if (collection === "payouts") {
    return Boolean(caller && doc.data?.supplierId === caller.userId);
  }
  if (collection === "posts") {
    const st = doc.data?.status || "draft";
    return st === "published" || st === "active";
  }
  if (collection === "ai_faqs" || collection === "ai_tips") {
    return Boolean(doc.data?.isPublished === true);
  }
  if (collection === "users") {
    if (!caller) {
      return doc.data?.role === "supplier" || doc.data?.role === "agent";
    }
    return (
      doc.docId === caller.userId ||
      doc.data?.role === "supplier" ||
      doc.data?.role === "agent" ||
      (caller.emailVerified === true &&
        doc.data?.email &&
        normalizeEmailSafe(doc.data.email) === caller.email)
    );
  }

  // Default-deny for any unlisted or unknown collection
  return PUBLIC_READ_COLLECTIONS.has(collection);
}

async function assertCanWriteDocument(
  ctx: any,
  collection: string,
  docId: string,
  existingData: Record<string, any> | null,
  nextData: Record<string, any>,
  caller: VerifiedSessionInfo | null
) {
  // Superadmin-only boundaries: settings/access, settings/payment, and superadmin role mutations
  if (collection === "settings" && (docId === "access" || docId === "payment")) {
    if (!caller?.isSuperAdmin) {
      throw new Error(`Unauthorized: Superadmin privileges required to modify settings/${docId}.`);
    }
    return;
  }

  if (collection === "users" && caller?.isAdmin) {
    // Prevent regular admins from promoting themselves/others to superadmin or tampering with existing superadmins
    const existingIsSuper =
      existingData?.role === "superadmin" || existingData?.isSuperAdmin === true;
    const nextIsSuper =
      nextData?.role === "superadmin" || nextData?.isSuperAdmin === true;
    if ((existingIsSuper || nextIsSuper) && !caller.isSuperAdmin) {
      throw new Error("Unauthorized: Only a Superadmin can manage Superadmin profiles.");
    }
    return;
  }

  if (caller?.isAdmin) return;

  // email_logs are strictly written by server (with serverSecret) or Admins
  if (collection === "email_logs") {
    throw new Error("Unauthorized: Only server or admin workflows can write email logs.");
  }

  // inquiries & analytics_pageviews: public visitors may only CREATE new records, never overwrite existing ones
  if (collection === "inquiries" || collection === "analytics_pageviews") {
    if (existingData) {
      throw new Error(`Unauthorized: Admin privileges required to modify existing ${collection}.`);
    }
    if (!nextData || typeof nextData !== "object" || Object.keys(nextData).length === 0) {
      throw new Error(`Invalid ${collection} payload.`);
    }
    if (collection === "inquiries") {
      const msg = String(nextData.message || nextData.subject || "").trim();
      const email = normalizeEmailSafe(nextData.email);
      if (!isValidEmailSafe(email) || !msg || msg.length > 5000) {
        throw new Error("A valid email address and message (up to 5,000 characters) are required for inquiries.");
      }
      if (nextData.name !== undefined && String(nextData.name).length > 160) {
        throw new Error("Inquiry name must be under 160 characters.");
      }
    }
    return;
  }

  // bookings: creation & financial/payment mutations MUST go through verified server endpoints (/api/bookings/create, /api/paypal/capture-order)
  if (collection === "bookings") {
    if (!existingData) {
      throw new Error("Unauthorized: New bookings must be created through the verified checkout API.");
    }
    if (!caller) {
      throw new Error("Authentication required to update an existing booking.");
    }

    const PROTECTED_FINANCIAL_FIELDS = [
      "totalAmount",
      "verifiedPaidAmount",
      "discountAmount",
      "agentDiscount",
      "merchantFee",
      "supplierEarnings",
      "paymentId",
      "paymentIds",
      "paymentMethod",
      "payoutStatus",
      "supplierId",
      "userId",
      "pricingBreakdown",
      "proposedUpdate",
    ];

    // Owning supplier operational updates (cannot tamper with financials or ownership)
    if (caller.isSupplier && existingData.supplierId === caller.userId) {
      for (const field of PROTECTED_FINANCIAL_FIELDS) {
        if (
          nextData[field] !== undefined &&
          JSON.stringify(nextData[field]) !== JSON.stringify(existingData[field])
        ) {
          throw new Error(`Unauthorized: Suppliers cannot modify booking "${field}".`);
        }
      }
      return;
    }

    // Authenticated booking owner: strict allowlist of non-financial/non-itinerary fields only
    const existingCustomerEmail = normalizeEmailSafe(existingData.customerData?.email);
    const isOwner = Boolean(
      existingData.userId === caller.userId ||
        (caller.emailVerified === true &&
          existingCustomerEmail !== "" &&
          existingCustomerEmail === caller.email)
    );
    if (isOwner) {
      const OWNER_ALLOWED_FIELDS = new Set([
        "customerData",
        "changeRequest",
        "cancellationRequest",
        "specialRequirements",
        "updatedAt",
      ]);
      for (const key of Object.keys(nextData)) {
        if (
          !OWNER_ALLOWED_FIELDS.has(key) &&
          JSON.stringify(nextData[key]) !== JSON.stringify(existingData[key])
        ) {
          throw new Error(`Unauthorized: Customers cannot directly modify booking "${key}".`);
        }
      }
      // Prevent changing customerData.email to hijack ownership or bypass tracking
      const nextEmail = normalizeEmailSafe(nextData.customerData?.email);
      if (existingCustomerEmail && nextEmail && nextEmail !== existingCustomerEmail) {
        throw new Error("Unauthorized: Customer email on an existing booking cannot be changed directly.");
      }
      return;
    }

    throw new Error("Unauthorized: Cannot modify an existing booking.");
  }

  // inventory: strictly admins, owning tour suppliers (with non-negative integer counts), or server atomic mutations
  if (collection === "inventory") {
    if (caller?.isSupplier) {
      const targetTourId = String(existingData?.tourId || nextData?.tourId || "").trim();
      if (!targetTourId) {
        throw new Error("Unauthorized: Inventory record must reference a valid tourId.");
      }
      if (existingData?.tourId && nextData?.tourId && existingData.tourId !== nextData.tourId) {
        throw new Error("Unauthorized: Cannot reassign inventory to a different tour.");
      }
      const tourRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "tours").eq("docId", targetTourId)
        )
        .first();
      if (!tourRow || tourRow.data?.supplierId !== caller.userId) {
        throw new Error("Unauthorized: Suppliers can only manage inventory for their own tours.");
      }
      if (
        nextData.bookedCount !== undefined &&
        (!Number.isInteger(nextData.bookedCount) || nextData.bookedCount < 0 || nextData.bookedCount > 10_000)
      ) {
        throw new Error("Invalid inventory bookedCount.");
      }
      if (
        nextData.maxCapacity !== undefined &&
        (!Number.isInteger(nextData.maxCapacity) || nextData.maxCapacity < 0 || nextData.maxCapacity > 10_000)
      ) {
        throw new Error("Invalid inventory maxCapacity.");
      }
      return;
    }
    throw new Error("Unauthorized: Admin or owning supplier privileges required to modify inventory.");
  }

  // ai_faqs: public visitors may ONLY increment integer views/helpful counters by +1 on published FAQs
  if (collection === "ai_faqs" && existingData?.isPublished === true) {
    const allowedCounterKeys = new Set(["views", "viewCount", "helpful", "helpfulCount", "notHelpful"]);
    for (const key of Object.keys(nextData)) {
      if (key === "updatedAt") continue;
      if (allowedCounterKeys.has(key)) {
        const prevVal = Number(existingData[key] ?? 0);
        const nextVal = nextData[key];
        if (JSON.stringify(nextVal) === JSON.stringify(existingData[key])) continue;
        if (
          typeof nextVal !== "number" ||
          !Number.isInteger(nextVal) ||
          nextVal < 0 ||
          nextVal !== (Number.isFinite(prevVal) ? prevVal + 1 : 1)
        ) {
          throw new Error(`Invalid FAQ counter update for "${key}".`);
        }
        continue;
      }
      if (JSON.stringify(nextData[key]) !== JSON.stringify(existingData[key])) {
        throw new Error("Unauthorized: Only admins can edit FAQ content.");
      }
    }
    return;
  }

  if (!caller) {
    throw new Error(`Authentication required to modify "${collection}".`);
  }

  if (collection === "users") {
    if (docId !== caller.userId) {
      throw new Error("Unauthorized: You can only update your own profile.");
    }
    // Strictly block self-modification of role, status, commission/discount rates, email, or superadmin flags
    const protectedFields = [
      "role",
      "isSuperAdmin",
      "status",
      "commissionRate",
      "discountRate",
      "email",
      "uid",
    ];
    for (const field of protectedFields) {
      if (
        nextData[field] !== undefined &&
        JSON.stringify(nextData[field]) !== JSON.stringify(existingData?.[field])
      ) {
        throw new Error(`Unauthorized: You cannot modify "${field}" on your own account.`);
      }
    }
    for (const key of Object.keys(nextData)) {
      if (
        !USER_SELF_EDITABLE_FIELDS.has(key) &&
        JSON.stringify(nextData[key]) !== JSON.stringify(existingData?.[key])
      ) {
        throw new Error(`Unauthorized: Field "${key}" cannot be modified directly.`);
      }
    }
    return;
  }

  if (collection === "reviews") {
    if ((existingData && existingData.userId !== caller.userId) || nextData.userId !== caller.userId) {
      throw new Error("Unauthorized: You can only manage your own reviews.");
    }
    if (
      nextData.rating !== undefined &&
      (typeof nextData.rating !== "number" || !Number.isFinite(nextData.rating) || nextData.rating < 1 || nextData.rating > 5)
    ) {
      throw new Error("Review rating must be a number between 1 and 5.");
    }
    if (nextData.comment !== undefined && String(nextData.comment).length > 5000) {
      throw new Error("Review comment must be under 5,000 characters.");
    }
    return;
  }

  if (collection === "support_tickets" || collection === "saved_itineraries") {
    if ((existingData && existingData.userId !== caller.userId) || nextData.userId !== caller.userId) {
      throw new Error(`Unauthorized: You can only manage your own ${collection}.`);
    }
    return;
  }

  if (collection === "tours" || collection === "guides") {
    if (caller.isSupplier && nextData.supplierId === caller.userId) {
      if (!existingData || existingData.supplierId === caller.userId) {
        return;
      }
    }
    throw new Error(`Unauthorized: Only admins or the owning supplier can modify ${collection}.`);
  }

  if (collection === "uploads") {
    // Only allow creating new safe raster image upload metadata; never overwrite existing uploads or store HTML/SVG
    if (existingData) {
      throw new Error("Unauthorized: Existing upload records cannot be overwritten.");
    }
    const mime = String(nextData.mimetype || nextData.contentType || "").trim().toLowerCase();
    if (!ALLOWED_RASTER_UPLOAD_MIMES.has(mime)) {
      throw new Error("Unauthorized: Only raster image MIME types are permitted in uploads.");
    }
    if (typeof nextData.dataUrl === "string") {
      const m = nextData.dataUrl.match(/^data:([^;]+);base64,/i);
      if (!m || !ALLOWED_RASTER_UPLOAD_MIMES.has(m[1].trim().toLowerCase())) {
        throw new Error("Unauthorized: Invalid image data URL MIME type.");
      }
    }
    return;
  }

  throw new Error(`Unauthorized: Admin privileges required to modify "${collection}".`);
}

function assertCanDeleteDocument(
  collection: string,
  docId: string,
  existingData: Record<string, any> | null,
  caller: VerifiedSessionInfo | null
) {
  if (collection === "users" && (existingData?.role === "superadmin" || existingData?.isSuperAdmin === true)) {
    if (!caller?.isSuperAdmin) {
      throw new Error("Unauthorized: Only a Superadmin can delete a Superadmin account.");
    }
    return;
  }
  if (collection === "settings" && (docId === "access" || docId === "payment")) {
    if (!caller?.isSuperAdmin) {
      throw new Error(`Unauthorized: Only a Superadmin can delete settings/${docId}.`);
    }
    return;
  }
  if (caller?.isAdmin) return;
  if (!caller) {
    throw new Error(`Authentication required to delete from "${collection}".`);
  }

  if (collection === "users") {
    if (
      docId === caller.userId ||
      (existingData?.email && normalizeEmailSafe(existingData.email) === caller.email)
    ) {
      return;
    }
  }
  if (collection === "reviews" && existingData?.userId === caller.userId) return;
  if (collection === "saved_itineraries" && existingData?.userId === caller.userId) return;
  if ((collection === "tours" || collection === "guides") && caller.isSupplier && existingData?.supplierId === caller.userId) {
    return;
  }

  throw new Error(`Unauthorized: Admin privileges required to delete from "${collection}".`);
}

async function fetchCollectionRows(
  ctx: any,
  collection: string,
  indexFilter?: { field: string; value: any }
) {
  if (indexFilter) {
    const { field, value } = indexFilter;
    if (field === "slug" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_slug", (q: any) => q.eq("collection", collection).eq("slug", value))
        .collect();
    }
    if (field === "status" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_status", (q: any) => q.eq("collection", collection).eq("status", value))
        .collect();
    }
    if (field === "email" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_email", (q: any) =>
          q.eq("collection", collection).eq("email", value.trim().toLowerCase())
        )
        .collect();
    }
    if (field === "role" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_role", (q: any) => q.eq("collection", collection).eq("role", value))
        .collect();
    }
    if (field === "tourId" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_tourId", (q: any) => q.eq("collection", collection).eq("tourId", value))
        .collect();
    }
    if (field === "userId" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_userId", (q: any) => q.eq("collection", collection).eq("userId", value))
        .collect();
    }
    if (field === "supplierId" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_supplierId", (q: any) => q.eq("collection", collection).eq("supplierId", value))
        .collect();
    }
    if (field === "customerData.email" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_customerEmail", (q: any) =>
          q.eq("collection", collection).eq("customerEmail", value.trim().toLowerCase())
        )
        .collect();
    }
    if (field === "code" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_code", (q: any) =>
          q.eq("collection", collection).eq("code", value.trim().toUpperCase())
        )
        .collect();
    }
    if (field === "chatId" && typeof value === "string") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_chatId", (q: any) => q.eq("collection", collection).eq("chatId", value))
        .collect();
    }
    if (field === "isPublished" && typeof value === "boolean") {
      return ctx.db
        .query("documents")
        .withIndex("by_collection_published", (q: any) => q.eq("collection", collection).eq("isPublished", value))
        .collect();
    }
  }

  return ctx.db
    .query("documents")
    .withIndex("by_collection", (q: any) => q.eq("collection", collection))
    .order("desc")
    .collect();
}

export const getDoc = queryGeneric({
  args: {
    collection: v.string(),
    docId: v.string(),
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isServer = verifyServerSecret(args.serverSecret);
    const caller = isServer ? null : await resolveSessionUser(ctx, args.sessionToken);

    const row = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", args.collection).eq("docId", args.docId)
      )
      .first();

    if (!row) return null;
    if (!isServer && !canReadDocument(args.collection, row, caller)) {
      return null;
    }

    return {
      id: row.docId,
      data: sanitizeReadableDocData(args.collection, row, caller, isServer),
      created_at: new Date(row.createdAt).toISOString(),
      updated_at: new Date(row.updatedAt).toISOString(),
    };
  },
});

export const queryDocs = queryGeneric({
  args: {
    collection: v.string(),
    indexField: v.optional(v.string()),
    indexValue: v.optional(v.any()),
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isServer = verifyServerSecret(args.serverSecret);
    const caller = isServer ? null : await resolveSessionUser(ctx, args.sessionToken);

    if (!isServer && ADMIN_ONLY_READ_COLLECTIONS.has(args.collection) && !caller?.isAdmin) {
      return [];
    }

    // Coupons are validated exclusively server-side via POST /api/coupons/validate
    if (!isServer && !caller?.isAdmin && args.collection === "coupons") {
      return [];
    }

    // Guests cannot query/enumerate bookings; guest lookup goes through rate-limited POST /api/bookings/track
    if (!isServer && !caller && args.collection === "bookings") {
      return [];
    }

    const rows = await fetchCollectionRows(
      ctx,
      args.collection,
      args.indexField !== undefined ? { field: args.indexField, value: args.indexValue } : undefined
    );

    const filtered = isServer
      ? rows
      : rows.filter((row: any) => canReadDocument(args.collection, row, caller));

    return filtered.map((row: any) => ({
      id: row.docId,
      data: sanitizeReadableDocData(args.collection, row, caller, isServer),
      created_at: new Date(row.createdAt).toISOString(),
      updated_at: new Date(row.updatedAt).toISOString(),
    }));
  },
});

export const upsertDoc = mutationGeneric({
  args: {
    collection: v.string(),
    docId: v.string(),
    data: v.any(),
    merge: v.optional(v.boolean()),
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isServer = verifyServerSecret(args.serverSecret);
    const caller = isServer ? null : await resolveSessionUser(ctx, args.sessionToken);

    const existing = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", args.collection).eq("docId", args.docId)
      )
      .first();

    let nextData =
      args.merge && existing?.data && typeof existing.data === "object"
        ? { ...existing.data, ...(args.data || {}) }
        : args.data || {};

    // Never persist PayPal/payment API secrets into the Convex settings/payment document
    if (args.collection === "settings" && args.docId === "payment") {
      nextData = stripPaymentSecrets(nextData);
    }

    if (!isServer) {
      if (typeof args.serverSecret === "string" && args.serverSecret.trim() !== "" && !caller) {
        throw new ConvexError({
          code: "SERVER_SECRET_MISMATCH",
          message: "Unauthorized: CONVEX_SERVER_SECRET does not match Convex environment configuration.",
        });
      }
      await assertCanWriteDocument(ctx, args.collection, args.docId, existing?.data || null, nextData, caller);
    }

    const now = Date.now();
    const indexed = extractIndexedFields(args.collection, nextData);

    if (existing) {
      await ctx.db.patch(existing._id, {
        data: nextData,
        ...indexed,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("documents", {
        collection: args.collection,
        docId: args.docId,
        data: nextData,
        ...indexed,
        createdAt: now,
        updatedAt: now,
      });
    }

    return { id: args.docId };
  },
});

export const deleteDoc = mutationGeneric({
  args: {
    collection: v.string(),
    docId: v.string(),
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isServer = verifyServerSecret(args.serverSecret);
    const caller = isServer ? null : await resolveSessionUser(ctx, args.sessionToken);

    const existing = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", args.collection).eq("docId", args.docId)
      )
      .first();

    if (!existing) return { deleted: false };

    if (!isServer) {
      assertCanDeleteDocument(args.collection, args.docId, existing.data || null, caller);
    }

    await ctx.db.delete(existing._id);
    return { deleted: true };
  },
});

/**
 * Atomically claims a server-created PayPal order intent BEFORE calling PayPal /capture,
 * verifying quoteHash binding, idempotency (preventing concurrent double-capture/replay),
 * and pre-capture inventory availability.
 */
export const claimPayPalOrderAtomic = mutationGeneric({
  args: {
    serverSecret: v.string(),
    orderId: v.string(),
    expectedQuoteHash: v.string(),
    inventoryCheck: v.optional(
      v.object({
        inventoryId: v.string(),
        deltaTravelers: v.number(),
        maxCapacity: v.number(),
      })
    ),
    couponId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!verifyServerSecret(args.serverSecret)) {
      return {
        ok: false,
        code: 503,
        errorCode: "SERVER_SECRET_MISMATCH",
        error: "Checkout service authentication is temporarily misconfigured. Please contact support or try again shortly.",
      };
    }

    const orderRow = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", "paypal_orders").eq("docId", args.orderId)
      )
      .first();

    if (!orderRow || !orderRow.data) {
      return { ok: false, code: 404, error: "PayPal order session was not found or has expired. Please start checkout again." };
    }

    const orderData = orderRow.data;
    if (orderData.status === "captured") {
      return { ok: false, code: 409, error: "This PayPal payment has already been finalized." };
    }
    if (orderData.status === "capturing") {
      const startedAt = Number(orderData.capturingAt || 0);
      if (Date.now() - startedAt < 60_000) {
        return { ok: false, code: 409, error: "This PayPal payment is already being processed." };
      }
    }
    if (orderData.quoteHash !== args.expectedQuoteHash) {
      return {
        ok: false,
        code: 400,
        error: "Checkout details changed after PayPal approval. Please restart PayPal checkout.",
      };
    }

    if (args.inventoryCheck && args.inventoryCheck.deltaTravelers > 0) {
      const invRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "inventory").eq("docId", args.inventoryCheck!.inventoryId)
        )
        .first();
      const currentBooked = invRow ? Number(invRow.data?.bookedCount || 0) : 0;
      if (currentBooked + args.inventoryCheck.deltaTravelers > args.inventoryCheck.maxCapacity) {
        const spotsLeft = Math.max(0, args.inventoryCheck.maxCapacity - currentBooked);
        return {
          ok: false,
          code: 409,
          error: `Insufficient capacity. Only ${spotsLeft} spot${spotsLeft === 1 ? "" : "s"} left for this selection.`,
        };
      }
    }

    if (args.couponId) {
      const couponRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "coupons").eq("docId", args.couponId!)
        )
        .first();
      if (!couponRow || couponRow.data?.isActive !== true) {
        return { ok: false, code: 400, error: "Selected coupon is no longer active." };
      }
      const maxUses = Number(couponRow.data?.maxUses ?? 0);
      const usedCount = Number(couponRow.data?.usedCount ?? 0);
      if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) {
        return { ok: false, code: 409, error: "This coupon code has reached its redemption limit." };
      }
    }

    const now = Date.now();
    await ctx.db.patch(orderRow._id, {
      data: { ...orderData, status: "capturing", capturingAt: now, updatedAt: new Date(now).toISOString() },
      status: "capturing",
      updatedAt: now,
    });

    return {
      ok: true,
      order: orderData,
    };
  },
});

/**
 * Single ACID transaction for booking creation/upgrade, inventory delta reservation,
 * coupon redemption enforcement, and PayPal order finalization.
 */
export const finalizeBookingAtomic = mutationGeneric({
  args: {
    serverSecret: v.string(),
    bookingId: v.string(),
    isUpgrade: v.boolean(),
    bookingData: v.any(),
    inventoryUpdate: v.optional(
      v.object({
        inventoryId: v.string(),
        tourId: v.string(),
        date: v.string(),
        timeSlot: v.string(),
        deltaTravelers: v.number(),
        maxCapacity: v.number(),
      })
    ),
    releaseInventoryUpdate: v.optional(
      v.object({
        inventoryId: v.string(),
        deltaTravelers: v.number(),
      })
    ),
    couponId: v.optional(v.string()),
    paypalOrderId: v.optional(v.string()),
    paypalCaptureId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!verifyServerSecret(args.serverSecret)) {
      return {
        ok: false,
        code: 503,
        errorCode: "SERVER_SECRET_MISMATCH",
        error: "Checkout service authentication is temporarily misconfigured. Please contact support or try again shortly.",
      };
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    // 1. Verify PayPal order lock if present (prevents double-capture replay)
    let orderRow: any = null;
    if (args.paypalOrderId) {
      orderRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "paypal_orders").eq("docId", args.paypalOrderId!)
        )
        .first();
      if (!orderRow || orderRow.data?.status === "captured") {
        return { ok: false, code: 409, error: "This PayPal order has already been finalized." };
      }
    }

    // 2. Atomic inventory capacity check & reservation (supports both new bookings and upgrade deltas)
    if (args.inventoryUpdate && args.inventoryUpdate.deltaTravelers !== 0) {
      const inv = args.inventoryUpdate;
      const invRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "inventory").eq("docId", inv.inventoryId)
        )
        .first();
      const currentBooked = invRow ? Number(invRow.data?.bookedCount || 0) : 0;
      const nextBooked = Math.max(0, currentBooked + inv.deltaTravelers);
      if (inv.deltaTravelers > 0 && nextBooked > inv.maxCapacity) {
        const spotsLeft = Math.max(0, inv.maxCapacity - currentBooked);
        return {
          ok: false,
          code: 409,
          error: `Insufficient capacity. Only ${spotsLeft} spot${spotsLeft === 1 ? "" : "s"} left for this selection.`,
        };
      }
      if (invRow) {
        const nextInvData = { ...invRow.data, bookedCount: nextBooked, updatedAt: nowIso };
        await ctx.db.patch(invRow._id, {
          data: nextInvData,
          ...extractIndexedFields("inventory", nextInvData),
          updatedAt: now,
        });
      } else if (nextBooked > 0) {
        const newInvData = {
          tourId: inv.tourId,
          date: inv.date,
          timeSlot: inv.timeSlot,
          bookedCount: nextBooked,
          maxCapacity: inv.maxCapacity,
          updatedAt: nowIso,
        };
        await ctx.db.insert("documents", {
          collection: "inventory",
          docId: inv.inventoryId,
          data: newInvData,
          ...extractIndexedFields("inventory", newInvData),
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    // 2b. Release capacity on the previous date/time slot when an upgrade moves schedules
    if (args.releaseInventoryUpdate && args.releaseInventoryUpdate.deltaTravelers > 0) {
      const rel = args.releaseInventoryUpdate;
      const oldInvRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "inventory").eq("docId", rel.inventoryId)
        )
        .first();
      if (oldInvRow) {
        const currentBooked = Number(oldInvRow.data?.bookedCount || 0);
        const nextBooked = Math.max(0, currentBooked - rel.deltaTravelers);
        const nextInvData = { ...oldInvRow.data, bookedCount: nextBooked, updatedAt: nowIso };
        await ctx.db.patch(oldInvRow._id, {
          data: nextInvData,
          ...extractIndexedFields("inventory", nextInvData),
          updatedAt: now,
        });
      }
    }

    // 3. Atomic coupon redemption check & increment (works on both new bookings & upgrades)
    if (args.couponId) {
      const couponRow = await ctx.db
        .query("documents")
        .withIndex("by_collection_docId", (q: any) =>
          q.eq("collection", "coupons").eq("docId", args.couponId!)
        )
        .first();
      if (!couponRow || couponRow.data?.isActive !== true) {
        return { ok: false, code: 400, error: "Selected coupon is no longer active." };
      }
      const maxUses = Number(couponRow.data?.maxUses ?? 0);
      const usedCount = Number(couponRow.data?.usedCount ?? 0);
      if (Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) {
        return { ok: false, code: 409, error: "This coupon code has reached its redemption limit." };
      }
      const nextCouponData = {
        ...couponRow.data,
        usedCount: usedCount + 1,
        updatedAt: nowIso,
      };
      await ctx.db.patch(couponRow._id, {
        data: nextCouponData,
        ...extractIndexedFields("coupons", nextCouponData),
        updatedAt: now,
      });
    }

    // 4. Write or update the booking document atomically
    const existingBookingRow = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", "bookings").eq("docId", args.bookingId)
      )
      .first();

    if (args.isUpgrade && !existingBookingRow) {
      return { ok: false, code: 404, error: "Referenced booking for upgrade was not found." };
    }

    const nextBookingData = existingBookingRow
      ? { ...existingBookingRow.data, ...(args.bookingData || {}), proposedUpdate: null, updatedAt: nowIso }
      : { ...(args.bookingData || {}), createdAt: nowIso, updatedAt: nowIso };

    const indexed = extractIndexedFields("bookings", nextBookingData);
    if (existingBookingRow) {
      await ctx.db.patch(existingBookingRow._id, {
        data: nextBookingData,
        ...indexed,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("documents", {
        collection: "bookings",
        docId: args.bookingId,
        data: nextBookingData,
        ...indexed,
        createdAt: now,
        updatedAt: now,
      });
    }

    // 5. Mark PayPal order intent as captured atomically
    if (orderRow) {
      const nextOrderData = {
        ...orderRow.data,
        status: "captured",
        captureId: args.paypalCaptureId || args.paypalOrderId,
        bookingId: args.bookingId,
        capturedAt: nowIso,
        updatedAt: nowIso,
      };
      await ctx.db.patch(orderRow._id, {
        data: nextOrderData,
        status: "captured",
        updatedAt: now,
      });
    }

    return {
      ok: true,
      bookingId: args.bookingId,
      bookingData: nextBookingData,
    };
  },
});
