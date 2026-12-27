import express from "express";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import compression from "compression";
import axios from "axios";
import multer from "multer";
import {
  getAdminDb,
  verifyAdmin,
  verifyUser,
  safeVerifyIdToken,
  verifySessionDetails,
  mintShortLivedSessionToken,
  mintShortLivedSessionTokenDetailed,
  signOutSessionInConvex,
  isConvexServerConfigured,
  isD1ServerConfigured,
} from "./src/services/convexAdmin.ts";
import {
  d1DeleteDoc,
  d1GetDoc,
  d1QueryDocs,
  d1SignIn,
  d1SignUp,
  d1UpdateProfile,
  d1UpsertDoc,
  D1AuthError,
} from "./src/services/d1Engine.ts";
import {
  hasConvexAdminAccess,
  hasAnySuperadminInConvex,
  bootstrapInitialSuperadminInConvex,
  provisionConvexUser,
  verifySuperAdmin,
  timingSafeSecretMatch,
  type ManagedUserRole,
} from "./src/services/convexSuperadmin.ts";
import {
  getFromR2,
  isR2Configured,
  uploadToR2,
} from "./src/services/r2Storage.ts";
import {
  getCloudinaryCloudName,
  getCloudinaryDefaultFolder,
  isCloudinaryConfigured,
  uploadBytesToCloudinary,
} from "./src/services/cloudinaryStorage.ts";
import {
  getCloudinaryMigrationStatus,
  importJsonBatchToCloudinary,
  rewriteD1ImageUrls,
  scanImagesForCloudinaryMigration,
  testCloudinaryMigrationConnection,
  transferUrlsToNewCloudinary,
} from "./src/services/cloudinaryMigrationService.ts";
import { handleSendEmail } from "./src/services/emailHandler.ts";
import { sendWhatsAppMessage, formatWhatsAppMessage, sendWhatsAppTemplateMessage } from "./src/services/whatsappHandler.ts";
import { generateVoucherPdf } from "./src/services/email/voucherGenerator.ts";
import { generateManifestPdf } from "./src/services/email/manifestGenerator.ts";
import { sanitizeRichHtmlServerSafe } from "./src/lib/htmlSanitizer.ts";
import { resolveEmailConfig } from "./src/services/email/recipientResolver.ts";
import { handleChatbotRequest } from "./src/services/chatbotHandler.ts";
import {
  normalizeItineraryRequest,
  buildItineraryPrompt,
  normalizeItineraryResponse,
} from "./src/services/itineraryGeneratorHelper.ts";
import {
  generateEnhancedTourJson,
  generateTourJsonFromDocument,
  generateTourJsonFromUrl,
  getAiProviderStatus,
  suggestTourDraft,
} from "./src/services/tourJsonGeneratorHandler.ts";
import { generateBulkReviews } from "./src/services/bulkReviewGeneratorHandler.ts";
import {
  detectRasterImageMime,
  isPrivateOrBlockedHost,
  MAX_IMAGE_PROXY_BYTES,
  normalizeSafeImageMime,
  SAFE_UPLOAD_ID_REGEX,
  SANDBOX_MEDIA_CSP,
  verifyPublicHostViaDoh,
} from "./src/lib/mediaSecurity.ts";
import {
  generateBulkBlogs,
  loadExistingBlogSummaries,
  suggestFreshBlogTopics,
} from "./src/services/bulkBlogGeneratorHandler.ts";
import {
  callAiText,
  callStructuredAiJson,
  getAiProvidersStatus,
  getGeminiServerClient,
  sanitizeGeminiModel,
  testAiProviderConnection,
} from "./src/services/aiProviderEngine.ts";
import { isAiProviderId } from "./src/lib/aiProviders.ts";
import { fallbackHtmlTemplate } from "./src/indexHtmlFallback.ts";
import {
  buildCorsHeaders,
  checkRateLimit,
  createRequestId,
  fetchCachedCurrencyRates,
  getSystemHealthSnapshot,
  hasUnsafeKeys,
  isValidEmail,
  logStructured,
  rateLimitHeaders,
  recordMonitoredError,
  resolveCorsOrigin,
  shouldSkipRateLimit,
  validateBackupPayload,
} from "./src/services/productionGuards.ts";
import {
  HOME_BOOTSTRAP_CACHE,
  injectBootstrapIntoHtml,
  pruneTourForBootstrap,
} from "./src/services/ssrBootstrap.ts";
import {
  AGENT_CATALOG_CACHE,
  buildArdManifest,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublicAiCatalogJson,
  buildRobotsTxt,
  loadAgentCatalogSnapshot,
} from "./src/services/agentDiscovery.ts";
import { resolveRouteSeo } from "./src/services/seoResolver.ts";
import {
  capturePayPalOrderServer,
  CheckoutServiceError,
  createPayPalOrderServer,
  createVerifiedBookingServer,
  getBookingVoucherServer,
  testPayPalConnectionServer,
  trackBookingServer,
  validateCouponServer,
} from "./src/services/bookingCheckoutService.ts";

dotenv.config();

// Test environment variables
console.log("[Server] Checking environment variables...");
console.log(`[Server] CONVEX_URL: ${process.env.CONVEX_URL || process.env.VITE_CONVEX_URL ? "CONFIGURED" : "MISSING"}`);
console.log(`[Server] CONVEX_SERVER_SECRET: ${process.env.CONVEX_SERVER_SECRET ? "CONFIGURED" : "MISSING"}`);
console.log(`[Server] CLOUDFLARE_R2: ${isR2Configured() ? "CONFIGURED" : "MISSING (using Convex fallback)"}`);
console.log(`[Server] GEMINI_API_KEY: ${process.env.GEMINI_API_KEY ? "CONFIGURED" : "MISSING"}`);
console.log(`[Server] OPENWA_API_KEY: ${process.env.OPENWA_API_KEY || process.env.WHAPI_TOKEN ? "CONFIGURED" : "MISSING"}`);
console.log(`[Server] RESEND_API_KEY: ${process.env.RESEND_API_KEY ? "CONFIGURED" : "MISSING"}`);
console.log(`[Server] SENDER_EMAIL: ${process.env.SENDER_EMAIL || "NOT SET (will use fallback)"}`);

// Robust Gemini API helper that falls back to stable alternative models if the primary model is unavailable.
export async function generateContentWithFallback(ai: any, params: any) {
  const modelsToTry = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];
  const initialModel = params.model || "gemini-4-hydrogen";
  const uniqueModels = Array.from(new Set([initialModel, ...modelsToTry]));

  let lastError: any = null;
  for (const model of uniqueModels) {
    try {
      console.log(`[Gemini Fallback Router] Attempting generation with model: ${model}`);
      const response = await ai.models.generateContent({
        ...params,
        model: model
      });
      console.log(`[Gemini Fallback Router] Successfully generated content using model: ${model}`);
      return response;
    } catch (err: any) {
      lastError = err;
      console.warn(`[Gemini Fallback Router] Failed with model ${model}:`, err.message || err);

      // If we failed and there are tools configured, try one more time for this model without tools (in case of tool support issues)
      if (params.config?.tools || params.tools) {
        try {
          console.log(`[Gemini Fallback Router] Retrying model ${model} without tools...`);
          const cleanParams = { ...params };
          if (cleanParams.config) {
            cleanParams.config = { ...cleanParams.config };
            delete cleanParams.config.tools;
          }
          delete cleanParams.tools;
          
          const response = await ai.models.generateContent({
            ...cleanParams,
            model: model
          });
          console.log(`[Gemini Fallback Router] Successfully generated content (sans tools) using model: ${model}`);
          return response;
        } catch (retryErr: any) {
          console.warn(`[Gemini Fallback Router] Retry without tools also failed for ${model}:`, retryErr.message || retryErr);
        }
      }
    }
  }
  throw lastError;
}

// Start of server logic
export async function createServer() {
  const db = getAdminDb();
  const app = express();
  app.disable("x-powered-by");
  const isDevServer =
    process.env.NODE_ENV === "development" ||
    process.env.npm_lifecycle_event === "dev";
  if (!isDevServer) {
    app.set("trust proxy", 1);
  }
  const PORT = isDevServer ? 3000 : Number(process.env.PORT) || 3000;
  const canonicalAppHost = (() => {
    const raw = (process.env.APP_URL || process.env.VITE_APP_URL || process.env.PUBLIC_HOST || "").trim();
    if (!raw) return "";
    try {
      return new URL(raw.startsWith("http") ? raw : `https://${raw}`).host.toLowerCase();
    } catch {
      return "";
    }
  })();

  const SESSION_COOKIE_NAME = "balitrava_session";
  const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 14;
  const SERVER_CSP = [
    "default-src 'self'",
    isDevServer
      ? "script-src 'self' 'unsafe-inline' https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://www.googletagmanager.com"
      : "script-src 'self' 'sha256-n8SeBQJ44hfg74Tld0Kj4U20RkgMfIj5ms8CC25yEBk=' https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://www.googletagmanager.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    isDevServer
      ? "connect-src 'self' ws: wss: https://res.cloudinary.com https://*.paypal.com https://*.paypalobjects.com https://api.resend.com https://api.mailjet.com https://cloudflareinsights.com https://static.cloudflareinsights.com https://www.google-analytics.com https://region1.google-analytics.com"
      : "connect-src 'self' https://res.cloudinary.com https://*.paypal.com https://*.paypalobjects.com https://api.resend.com https://api.mailjet.com https://cloudflareinsights.com https://static.cloudflareinsights.com https://www.google-analytics.com https://region1.google-analytics.com",
    "frame-src 'self' https://*.paypal.com https://*.paypalobjects.com https://*.cardinalcommerce.com https://www.google.com https://maps.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://*.paypal.com",
    ...(isDevServer ? [] : ["frame-ancestors 'none'"]),
  ].join("; ");

  const isHttpsRequest = (req: express.Request): boolean => {
    const xfProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    return req.secure || xfProto === "https";
  };

  const getCookieFromReq = (req: express.Request, name: string): string => {
    const rawCookie = req.headers.cookie || "";
    if (!rawCookie) return "";
    for (const part of rawCookie.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
        const val = part.slice(idx + 1).trim();
        try {
          return decodeURIComponent(val);
        } catch {
          return val;
        }
      }
    }
    return "";
  };

  const buildSessionCookie = (token: string, isHttps: boolean): string => {
    const encoded = encodeURIComponent(token);
    if (isDevServer) {
      if (isHttps) {
        return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${SESSION_COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=None; Partitioned`;
      }
      return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${SESSION_COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax`;
    }
    const secureFlag = isHttps || process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${SESSION_COOKIE_MAX_AGE}; HttpOnly${secureFlag}; SameSite=Lax`;
  };

  const buildClearCookie = (isHttps: boolean): string => {
    if (isDevServer) {
      if (isHttps) {
        return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`;
      }
      return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
    }
    const secureFlag = isHttps || process.env.NODE_ENV === "production" ? "; Secure" : "";
    return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly${secureFlag}; SameSite=Lax`;
  };

  const getRequestBearer = (req: express.Request): string => {
    const header = req.headers.authorization || "";
    return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  };

  const getRequestToken = (req: express.Request): string => {
    return getRequestBearer(req) || getCookieFromReq(req, SESSION_COOKIE_NAME);
  };

  const isCsrfSafe = (req: express.Request): boolean => {
    if (getRequestBearer(req)) return true;
    if (req.headers["x-requested-with"]) return true;

    const expectedHosts = new Set<string>(
      [canonicalAppHost, String(req.headers.host || "")]
        .filter((h) => Boolean(h.trim()))
        .map((h) => h.split(",")[0].trim().toLowerCase())
    );

    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    if (origin) {
      try {
        return expectedHosts.has(new URL(origin).host.toLowerCase());
      } catch {
        return false;
      }
    }

    const referer = typeof req.headers.referer === "string" ? req.headers.referer : "";
    if (referer) {
      try {
        return expectedHosts.has(new URL(referer).host.toLowerCase());
      } catch {
        return false;
      }
    }
    return false;
  };

  const BACKUP_COLLECTIONS = [
    "tours",
    "bookings",
    "users",
    "coupons",
    "generalSettings",
    "communicationSettings",
    "inventory",
    "reviews",
    "partnerSettings",
    "payouts",
    "posts",
    "locationMeta",
    "categories",
    "pages",
    "urgencyPoints",
    "tourLabels",
    "tourTypes",
    "popups",
    "guides",
    "globalAddOns",
  ];

  // Global HTTP security headers, request ID, strict CORS allowlist & per-IP rate limiting
  app.use((req, res, next) => {
    const incomingReqId = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"].trim().slice(0, 64) : "";
    const requestId = incomingReqId || createRequestId();
    (req as any).requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (!isDevServer) {
      res.setHeader("X-Frame-Options", "DENY");
    }
    if (isHttpsRequest(req)) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    res.setHeader("Content-Security-Policy", SERVER_CSP);

    if (req.path.startsWith("/api/")) {
      const expectedHosts = new Set<string>(
        [canonicalAppHost, String(req.headers.host || "")]
          .filter((h) => Boolean(h.trim()))
          .map((h) => h.split(",")[0].trim().toLowerCase())
      );
      const originHeader = typeof req.headers.origin === "string" ? req.headers.origin : null;
      const cors = resolveCorsOrigin(originHeader, expectedHosts, process.env.ALLOWED_ORIGINS);
      const corsHeaders = buildCorsHeaders(cors.origin);
      for (const [k, v] of Object.entries(corsHeaders)) {
        res.setHeader(k, v);
      }

      if (req.method === "OPTIONS") {
        if (!cors.allowed) {
          return res.status(403).json({ error: "Forbidden: Origin not allowed by CORS policy." });
        }
        return res.status(204).end();
      }
      if (originHeader && !cors.allowed) {
        return res.status(403).json({ error: "Forbidden: Origin not allowed by CORS policy." });
      }

      if (!shouldSkipRateLimit(req.path)) {
        const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
        const rl = checkRateLimit(clientIp, req.path);
        for (const [k, v] of Object.entries(rateLimitHeaders(rl))) {
          res.setHeader(k, v);
        }
        if (!rl.allowed) {
          logStructured("warn", "rate_limit_exceeded", {
            requestId,
            pathname: req.path,
            ruleId: rl.ruleId,
            limit: rl.limit,
            retryAfterSec: rl.retryAfterSec,
          });
          return res.status(429).json({
            error: "Too many requests. Please slow down and try again shortly.",
            retryAfterSec: rl.retryAfterSec,
          });
        }
      }
    }

    next();
  });

  app.use(compression());
  app.use(
    express.json({
      limit: "10mb",
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  // Global CSRF & prototype-pollution guard for mutating /api/* routes
  // (exempts /api/whatsapp/webhook which verifies cryptographic webhook signatures instead of browser Origin)
  app.use("/api", (req, res, next) => {
    const isMutating =
      req.method === "POST" ||
      req.method === "PUT" ||
      req.method === "PATCH" ||
      req.method === "DELETE";
    if (!isMutating) return next();

    if (req.path !== "/whatsapp/webhook" && !isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    if (req.body && typeof req.body === "object" && hasUnsafeKeys(req.body)) {
      return res.status(400).json({ error: "Invalid request payload." });
    }
    return next();
  });

  // Public health check, cached server-side currency rates, and admin system diagnostics
  app.get("/api/health", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      status: "ok",
      runtime: "node-express",
      timestamp: new Date().toISOString(),
      requestId: (req as any).requestId,
    });
  });

  app.get("/api/currency-rates", async (_req, res) => {
    try {
      const { payload, cacheHit } = await fetchCachedCurrencyRates(process.env.CURRENCY_API_KEY);
      res.setHeader("Cache-Control", "public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400");
      res.setHeader("X-Cache", cacheHit ? "HIT" : "MISS");
      return res.status(200).json(payload);
    } catch (err: any) {
      recordMonitoredError("api", "/api/currency-rates", 502, err?.message || "Failed to fetch currency rates");
      return res.status(502).json({ error: "Failed to load currency rates." });
    }
  });

  app.get("/api/admin/system-health", async (req, res) => {
    const token = getRequestToken(req) || undefined;
    const adminAuth = await verifyAdmin(token);
    if (!adminAuth.isAdmin) {
      return res.status(403).json({ error: "Unauthorized: Admin access required." });
    }
    return res.status(200).json({
      ...getSystemHealthSnapshot("node-express"),
      d1Configured: isD1ServerConfigured(),
      convexConfigured: isD1ServerConfigured(),
      cloudinaryConfigured: isCloudinaryConfigured(),
      cloudinaryCloudName: getCloudinaryCloudName() || null,
      r2Configured: isR2Configured(),
    });
  });

  // Cloudflare D1 / Local SQLite Document Store API (RBAC-enforced)
  app.post("/api/db/get", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const col = typeof req.body?.collection === "string" ? req.body.collection.trim() : "";
    const docId = typeof req.body?.docId === "string" ? req.body.docId.trim() : "";
    if (!col || !docId) {
      return res.status(400).json({ error: "collection and docId are required." });
    }
    try {
      const row = await d1GetDoc({
        collection: col,
        docId,
        sessionToken: getRequestToken(req) || undefined,
      });
      return res.status(200).json({ doc: row });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 400;
      return res.status(status).json({ error: err?.message || "Database read failed." });
    }
  });

  app.post("/api/db/query", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const col = typeof req.body?.collection === "string" ? req.body.collection.trim() : "";
    if (!col) {
      return res.status(400).json({ error: "collection is required." });
    }
    try {
      const rows = await d1QueryDocs({
        collection: col,
        ...(typeof req.body?.indexField === "string"
          ? { indexField: req.body.indexField, indexValue: req.body.indexValue }
          : {}),
        sessionToken: getRequestToken(req) || undefined,
      });
      return res.status(200).json({ docs: rows });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 400;
      return res.status(status).json({ error: err?.message || "Database query failed." });
    }
  });

  app.post("/api/db/upsert", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const col = typeof req.body?.collection === "string" ? req.body.collection.trim() : "";
    const docId = typeof req.body?.docId === "string" ? req.body.docId.trim() : "";
    if (!col || !docId || !req.body?.data || typeof req.body.data !== "object") {
      return res.status(400).json({ error: "collection, docId, and data object are required." });
    }
    try {
      const result = await d1UpsertDoc({
        collection: col,
        docId,
        data: req.body.data,
        merge: Boolean(req.body.merge),
        sessionToken: getRequestToken(req) || undefined,
      });
      return res.status(200).json({ ok: true, id: result.id });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 403;
      return res.status(status).json({ error: err?.message || "Database write rejected." });
    }
  });

  app.post("/api/db/delete", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const col = typeof req.body?.collection === "string" ? req.body.collection.trim() : "";
    const docId = typeof req.body?.docId === "string" ? req.body.docId.trim() : "";
    if (!col || !docId) {
      return res.status(400).json({ error: "collection and docId are required." });
    }
    try {
      await d1DeleteDoc({
        collection: col,
        docId,
        sessionToken: getRequestToken(req) || undefined,
      });
      return res.status(200).json({ ok: true });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 403;
      return res.status(status).json({ error: err?.message || "Database delete rejected." });
    }
  });

  // D1 Auth Sign-In / Sign-Up / Profile Update & HttpOnly Session Cookie Hydration
  app.post("/api/auth/signin", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    try {
      const result = await d1SignIn({
        email: typeof req.body?.email === "string" ? req.body.email : "",
        password: typeof req.body?.password === "string" ? req.body.password : "",
      });
      res.setHeader("Set-Cookie", buildSessionCookie(result.token, isHttpsRequest(req)));
      const minted = await mintShortLivedSessionToken(result.token);
      return res.status(200).json({
        success: true,
        user: result.user,
        token: minted?.token || undefined,
        expiresAt: minted?.expiresAt,
      });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 401;
      return res.status(status).json({ error: err?.message || "Invalid email or password." });
    }
  });

  app.post("/api/auth/signup", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    try {
      const result = await d1SignUp({
        email: typeof req.body?.email === "string" ? req.body.email : "",
        password: typeof req.body?.password === "string" ? req.body.password : "",
        displayName: typeof req.body?.displayName === "string" ? req.body.displayName : undefined,
      });
      res.setHeader("Set-Cookie", buildSessionCookie(result.token, isHttpsRequest(req)));
      const minted = await mintShortLivedSessionToken(result.token);
      return res.status(201).json({
        success: true,
        user: result.user,
        token: minted?.token || undefined,
        expiresAt: minted?.expiresAt,
      });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 400;
      return res.status(status).json({ error: err?.message || "Account creation failed." });
    }
  });

  app.post("/api/auth/update-profile", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const token = getRequestToken(req);
    if (!token) {
      return res.status(401).json({ error: "Authentication required." });
    }
    try {
      await d1UpdateProfile(token, {
        ...(typeof req.body?.displayName === "string" ? { displayName: req.body.displayName } : {}),
        ...(typeof req.body?.photoURL === "string" ? { photoURL: req.body.photoURL } : {}),
      });
      return res.status(200).json({ success: true });
    } catch (err: any) {
      const status = err instanceof D1AuthError ? err.status : 400;
      return res.status(status).json({ error: err?.message || "Failed to update profile." });
    }
  });

  app.get("/api/auth/session", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const token = getRequestToken(req);
    if (!token) {
      return res.status(200).json({ authenticated: false, user: null });
    }
    const user = await verifySessionDetails(token);
    if (!user) {
      res.setHeader("Set-Cookie", buildClearCookie(isHttpsRequest(req)));
      return res.status(200).json({ authenticated: false, user: null });
    }
    return res.status(200).json({ authenticated: true, user });
  });

  app.post("/api/auth/convex-token", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const cookieToken = getCookieFromReq(req, SESSION_COOKIE_NAME);
    if (!cookieToken) {
      return res.status(401).json({ error: "Not authenticated." });
    }
    const minted = await mintShortLivedSessionTokenDetailed(cookieToken);
    if (minted.status === "server_misconfigured") {
      return res.status(503).json({ error: "Authentication token service is temporarily misconfigured." });
    }
    if (minted.status !== "ok") {
      res.setHeader("Set-Cookie", buildClearCookie(isHttpsRequest(req)));
      return res.status(401).json({ error: "Session expired." });
    }
    return res.status(200).json({ token: minted.token, expiresAt: minted.expiresAt });
  });

  app.post("/api/auth/session", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    if (!token) {
      return res.status(400).json({ error: "Session token is required." });
    }
    const user = await verifySessionDetails(token);
    if (!user) {
      return res.status(401).json({ error: "Invalid or expired session token." });
    }
    res.setHeader("Set-Cookie", buildSessionCookie(token, isHttpsRequest(req)));
    const minted = await mintShortLivedSessionToken(token);
    return res.status(200).json({
      success: true,
      user,
      ...(minted ? { convexToken: minted.token, expiresAt: minted.expiresAt } : {}),
    });
  });

  app.post("/api/auth/logout", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const bodyToken = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    const cookieToken = getCookieFromReq(req, SESSION_COOKIE_NAME);
    const headerToken = getRequestToken(req);
    const tokensToRevoke = Array.from(new Set([cookieToken, bodyToken, headerToken].filter(Boolean)));
    await Promise.all(tokensToRevoke.map((t) => signOutSessionInConvex(t)));
    res.setHeader("Set-Cookie", buildClearCookie(isHttpsRequest(req)));
    return res.status(200).json({ success: true });
  });

  // Configure multer for in-memory file uploads (max 10MB)
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 10 * 1024 * 1024,
    },
  });

  // API Route: Serve images directly from Cloudflare R2
  app.get(/^\/api\/media\/(.+)$/, async (req: any, res: any) => {
    try {
      const rawKey = decodeURIComponent(String(req.params[0] || ""));
      const obj = await getFromR2(rawKey);
      if (!obj) {
        return res.status(404).send("Media not found");
      }
      const bytes = new Uint8Array(obj.bytes);
      const safeMime = normalizeSafeImageMime(obj.contentType) || detectRasterImageMime(bytes);
      res.setHeader("Content-Type", safeMime || "application/octet-stream");
      if (!safeMime) {
        res.setHeader("Content-Disposition", 'attachment; filename="download.bin"');
      }
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", SANDBOX_MEDIA_CSP);
      if (obj.etag) {
        res.setHeader("ETag", obj.etag);
      }
      return res.end(Buffer.from(bytes));
    } catch (error: any) {
      console.error("[Server R2 Media Error]:", error?.message || error);
      return res.status(500).send("Failed to serve media");
    }
  });

  // Pre-multer authentication & CSRF guard so unauthenticated callers cannot buffer 10MB into RAM
  const requireAuthenticatedUpload = async (req: any, res: any, next: any) => {
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const token = getRequestToken(req);
    if (!token) {
      return res.status(401).json({ error: "Authentication required to upload images." });
    }
    try {
      await safeVerifyIdToken(token);
      return next();
    } catch {
      return res.status(401).json({ error: "Invalid or expired session token." });
    }
  };

  // API Route: Authenticated Image Upload (Cloudflare R2 Primary -> Convex DB Fallback)
  app.post("/api/upload", requireAuthenticatedUpload, upload.single("image"), async (req: any, res: any) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const file = req.file;
      const declaredMime = normalizeSafeImageMime(file.mimetype);
      if (!declaredMime) {
        return res.status(400).json({ error: "Only raster image files (JPEG, PNG, WebP, GIF, AVIF) are allowed." });
      }

      const bytes = new Uint8Array(file.buffer);
      const detectedMime = detectRasterImageMime(bytes);
      if (!detectedMime) {
        return res.status(400).json({ error: "Invalid or unsupported image file signature. SVG and HTML uploads are not allowed." });
      }

      const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9_.-]/g, "_");
      const folder = typeof req.body?.folder === "string" && req.body.folder.trim() ? req.body.folder.trim() : "uploads";

      // 1. Primary: Cloudinary signed upload
      if (isCloudinaryConfigured()) {
        try {
          const baseFolder = getCloudinaryDefaultFolder();
          const targetFolder = folder && folder !== "uploads" ? `${baseFolder}/${folder}` : baseFolder;
          const uploaded = await uploadBytesToCloudinary({
            bytes,
            fileName: sanitizedName,
            contentType: detectedMime,
            folder: targetFolder,
            uniqueFilename: true,
            overwrite: false,
          });
          return res.json({
            success: true,
            url: uploaded.secureUrl,
            publicId: uploaded.publicId,
            cloudName: uploaded.cloudName,
            backend: "cloudinary",
          });
        } catch (cloudErr: any) {
          console.warn("[Server Upload] Cloudinary upload failed, trying fallback:", cloudErr?.message || cloudErr);
        }
      }

      // 2. Optional legacy R2 fallback if configured
      if (isR2Configured()) {
        try {
          const uploaded = await uploadToR2({
            bytes,
            fileName: sanitizedName,
            contentType: detectedMime,
            folder,
          });
          return res.json({ success: true, url: uploaded.url, key: uploaded.key, backend: "cloudflare-r2" });
        } catch (r2Err: any) {
          console.warn("[Server Upload] Cloudflare R2 upload failed, trying D1 fallback:", r2Err?.message || r2Err);
        }
      }

      // 3. Fallback: D1 `uploads` table for small compressed images
      if (file.buffer.length < 750_000 && isD1ServerConfigured()) {
        try {
          const adminDb = getAdminDb();
          const docRef = await adminDb.collection("uploads").add({
            name: sanitizedName,
            mimetype: detectedMime,
            contentType: detectedMime,
            base64: file.buffer.toString("base64"),
            createdAt: new Date().toISOString(),
          });

          const downloadUrl = `/api/uploads/${docRef.id}`;
          return res.json({ success: true, url: downloadUrl, backend: "d1-db" });
        } catch (dbErr: any) {
          console.warn("[Server Upload] D1 uploads fallback failed:", dbErr?.message || dbErr);
        }
      }

      return res.status(503).json({
        error:
          "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your environment variables.",
      });
    } catch (error: any) {
      console.error("[Server Upload] Critical error:", error);
      res.status(500).json({ error: "Failed to upload image." });
    }
  });

  // API Route: Serve fallback files from Convex uploads collection
  app.get("/api/uploads/:id", async (req: any, res: any) => {
    try {
      const id = String(req.params.id || "");
      if (!SAFE_UPLOAD_ID_REGEX.test(id)) {
        return res.status(400).send("Invalid upload ID");
      }
      const adminDb = getAdminDb();
      const docSnap = await adminDb.collection("uploads").doc(id).get();
      if (!docSnap.exists) {
        return res.status(404).send("File not found");
      }
      const data = docSnap.data();
      if (!data) {
        return res.status(404).send("File not found");
      }

      const sendSafeBuffer = (buffer: Buffer, rawMime?: string) => {
        const safeMime = detectRasterImageMime(new Uint8Array(buffer)) || normalizeSafeImageMime(rawMime);
        res.setHeader("Content-Type", safeMime || "application/octet-stream");
        if (!safeMime) {
          res.setHeader("Content-Disposition", 'attachment; filename="download.bin"');
        }
        res.setHeader("Cache-Control", "public, max-age=31536000");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Security-Policy", SANDBOX_MEDIA_CSP);
        return res.end(buffer);
      };

      if (data.base64) {
        const buffer = Buffer.from(data.base64, "base64");
        return sendSafeBuffer(buffer, data.mimetype || data.contentType);
      }
      if (typeof data.dataUrl === "string" && data.dataUrl.startsWith("data:")) {
        const match = data.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          const buffer = Buffer.from(match[2], "base64");
          return sendSafeBuffer(buffer, match[1] || data.contentType);
        }
      }
      return res.status(404).send("File data not found");
    } catch (error: any) {
      console.error("[Serve File Error]:", error);
      return res.status(500).send("Error serving file");
    }
  });

  // API Route: Send Email (Always authenticate & verify booking before returning)
  app.post("/api/send-email", async (req, res) => {
    const requestId = (req as any).requestId as string | undefined;
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }
      const resolvedToken = getRequestToken(req);
      const authHeader = req.headers.authorization || (resolvedToken ? `Bearer ${resolvedToken}` : undefined);
      const requestHost = canonicalAppHost || req.get("host") || undefined;

      const result = await handleSendEmail(req.body, authHeader, requestHost);
      res.json(result);
    } catch (error: any) {
      const status = typeof error?.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;
      recordMonitoredError("email", "/api/send-email", status, error?.message || "Email proxy error", requestId);
      res.status(status).json({
        error: status < 500 ? (error?.message || "Email request rejected.") : "Internal server error"
      });
    }
  });

  // API Route: Server-side Coupon Validation (prevents enumerating all coupons)
  app.post("/api/coupons/validate", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }
      const code = String(req.body?.code || "");
      const packageTotal = Number(req.body?.packageTotal || 0);
      const result = await validateCouponServer(code, packageTotal);
      if (!result.valid) {
        return res.status(400).json({ valid: false, error: result.error || "Invalid or expired coupon code." });
      }
      return res.status(200).json(result);
    } catch (error: any) {
      const isControlled = error instanceof CheckoutServiceError;
      const status = isControlled ? error.status : 500;
      return res.status(status).json({ valid: false, error: isControlled ? error.message : "Failed to validate coupon." });
    }
  });

  // API Route: Authoritative Server-Side Booking Creation (bank_transfer, pay_on_arrival, or $0 balance)
  app.post("/api/bookings/create", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }
      const token = getRequestToken(req);
      const caller = token ? await verifySessionDetails(token) : null;
      const result = await createVerifiedBookingServer(req.body, caller);
      return res.status(200).json(result);
    } catch (error: any) {
      const isControlled = error instanceof CheckoutServiceError;
      const status = isControlled ? error.status : 500;
      if (!isControlled) console.error("[Bookings Create Error]:", error?.message || error);
      return res.status(status).json({ error: isControlled ? error.message : "Failed to finalize booking." });
    }
  });

  // API Route: Authenticated Guest Booking Tracker (requires BOTH exact bookingId + matching email)
  app.post("/api/bookings/track", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }
      const bookingId = String(req.body?.bookingId || "");
      const email = String(req.body?.email || "");
      const result = await trackBookingServer(bookingId, email);
      return res.status(200).json(result);
    } catch (error: any) {
      const isControlled = error instanceof CheckoutServiceError;
      const status = isControlled ? error.status : 500;
      if (!isControlled) console.error("[Bookings Track Error]:", error?.message || error);
      return res.status(status).json({ error: isControlled ? error.message : "Booking lookup failed." });
    }
  });

  // API Route: Verified Voucher Retrieval (requires signed voucher token OR authenticated owner/admin/supplier)
  app.get("/api/bookings/voucher/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const bookingId = String(req.params.id || "");
      const voucherToken = typeof req.query.token === "string" ? req.query.token : "";
      const sessionToken = getRequestToken(req);
      const caller = sessionToken ? await verifySessionDetails(sessionToken) : null;
      const result = await getBookingVoucherServer(bookingId, voucherToken, caller);
      return res.status(200).json(result);
    } catch (error: any) {
      const isControlled = error instanceof CheckoutServiceError;
      const status = isControlled ? error.status : 500;
      if (!isControlled) console.error("[Booking Voucher Error]:", error?.message || error);
      return res.status(status).json({ error: isControlled ? error.message : "Unable to load booking voucher." });
    }
  });

  // API Route: PayPal v2 Create Order (server-computed authoritative USD total)
  app.post("/api/paypal/create-order", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }
      const token = getRequestToken(req);
      const caller = token ? await verifySessionDetails(token) : null;
      const result = await createPayPalOrderServer(req.body, caller);
      return res.status(200).json(result);
    } catch (error: any) {
      const isControlled = error instanceof CheckoutServiceError;
      const status = isControlled ? error.status : 500;
      if (!isControlled) console.error("[PayPal Create Order Route Error]:", error?.message || error);
      return res.status(status).json({ error: isControlled ? error.message : "Failed to create PayPal order." });
    }
  });

  // API Route: PayPal v2 Capture Order & Persist Verified Paid Booking
  app.post("/api/paypal/capture-order", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }
      const token = getRequestToken(req);
      const caller = token ? await verifySessionDetails(token) : null;
      const orderId = String(req.body?.orderId || "");
      const checkout = req.body?.checkout;
      const result = await capturePayPalOrderServer(orderId, checkout, caller);
      return res.status(200).json(result);
    } catch (error: any) {
      const isControlled = error instanceof CheckoutServiceError;
      const status = isControlled ? error.status : 500;
      if (!isControlled) console.error("[PayPal Capture Order Route Error]:", error?.message || error);
      return res.status(status).json({ error: isControlled ? error.message : "Failed to verify PayPal payment." });
    }
  });

  // API Route: Admin PayPal Connection Diagnostic (verifies Client ID + Server Secret OAuth)
  app.post("/api/admin/paypal/test", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const token = getRequestToken(req) || undefined;
      const adminAuth = await verifyAdmin(token);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const result = await testPayPalConnectionServer();
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ ok: false, message: error?.message || "PayPal diagnostic failed." });
    }
  });

  // API Route: Image Proxy to bypass Hotlinking/Referer protections on external CDNs (SSRF-hardened)
  app.get("/api/image-proxy", async (req, res) => {
    try {
      const imageUrl = req.query.url as string;
      if (!imageUrl) {
        return res.status(400).send("url query parameter is required");
      }

      const parsedUrl = new URL(imageUrl);
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        return res.status(400).send("Only http/https URLs are supported");
      }
      if (isPrivateOrBlockedHost(parsedUrl.hostname)) {
        return res.status(403).send("Blocked destination host");
      }
      const isPublicDest = await verifyPublicHostViaDoh(parsedUrl.hostname);
      if (!isPublicDest) {
        return res.status(403).send("Blocked destination host");
      }

      const response = await axios.get(parsedUrl.toString(), {
        responseType: "arraybuffer",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Referer": `${parsedUrl.protocol}//${parsedUrl.host}/`,
          "Accept": "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9",
        },
        timeout: 10000,
        maxRedirects: 0,
        maxContentLength: MAX_IMAGE_PROXY_BYTES,
        maxBodyLength: MAX_IMAGE_PROXY_BYTES,
        validateStatus: (status) => status >= 200 && status < 400,
      });

      if (response.status >= 300 && response.status < 400) {
        return res.status(403).send("Upstream redirects are not allowed");
      }

      const rawContentType = response.headers["content-type"];
      const declaredMime = normalizeSafeImageMime(
        Array.isArray(rawContentType) ? rawContentType[0] : String(rawContentType || "")
      );
      if (!declaredMime) {
        return res.status(400).send("Upstream resource is not an allowed raster image");
      }

      const buf = Buffer.from(response.data);
      if (buf.byteLength > MAX_IMAGE_PROXY_BYTES) {
        return res.status(413).send("Upstream image exceeds maximum allowed size");
      }
      const detectedMime = detectRasterImageMime(new Uint8Array(buf));
      if (!detectedMime) {
        return res.status(400).send("Upstream image failed signature validation");
      }

      res.setHeader("Content-Type", detectedMime);
      res.setHeader("Cache-Control", "public, max-age=2592000");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", SANDBOX_MEDIA_CSP);

      res.send(buf);
    } catch (error: any) {
      console.error("[Image Proxy Error]:", error.message || error);
      res.status(502).send("Error proxying image");
    }
  });

  // API Route: Email Diagnostic (Admin Only)
  app.get("/api/admin/email-diagnostic", async (req, res) => {
    try {
      const sessionToken = getRequestToken(req) || undefined;
      const adminAuth = await verifyAdmin(sessionToken);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const requestHost = canonicalAppHost || req.get("host") || undefined;
      const dbEnv = {
        ...(sessionToken ? { sessionToken } : {}),
        ...(requestHost ? { requestHost } : {}),
      };
      const resolvedConfig = await resolveEmailConfig(dbEnv);

      let logs: any[] = [];
      const convexConfigFound = isConvexServerConfigured();

      try {
        const db = getAdminDb(dbEnv);
        const logsSnap = await db.collection("email_logs").orderBy("createdAt", "desc").limit(30).get();
        if (!logsSnap.empty) {
          logs = logsSnap.docs.map((doc: any) => {
            const data = doc.data() || {};
            return {
              id: doc.id,
              ...data,
              createdAt: data.createdAt
            };
          });
        }
      } catch (dbErr: any) {
        console.warn("[Diagnostic Convex logs fetch failed]:", dbErr.message);
      }

      const describeSecretPresence = (val: string) => {
        return val && val.trim() ? "Configured" : "Not configured";
      };

      const guestConfigCheck = await resolveEmailConfig(requestHost ? { requestHost } : undefined);
      const warnings: string[] = [];
      if (!guestConfigCheck.commSettingsLoaded && !process.env.RESEND_API_KEY) {
        warnings.push(
          "Guest/customer bookings cannot read Admin Communication Settings because CONVEX_SERVER_SECRET is missing or mismatched, and RESEND_API_KEY is not set on the server."
        );
      }
      const guestSenderDomain = (guestConfigCheck.senderEmail.split("@")[1] || "").toLowerCase();
      if (
        guestConfigCheck.emailProvider === "resend" &&
        ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "yourtoursite.com", "resend.dev"].includes(guestSenderDomain)
      ) {
        warnings.push(
          `Guest checkout sender email is currently "${guestConfigCheck.senderEmail}". Click "Save Communication Settings" (or set SENDER_EMAIL / CONVEX_SERVER_SECRET) so guest bookings send from your verified Resend domain.`
        );
      }
      const senderDomain = (resolvedConfig.senderEmail.split("@")[1] || "").toLowerCase();
      if (
        resolvedConfig.emailProvider === "resend" &&
        ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "yourtoursite.com"].includes(senderDomain)
      ) {
        warnings.push(
          `Sender email "${resolvedConfig.senderEmail}" uses an unverified/public domain (${senderDomain}). Resend requires a verified custom domain.`
        );
      }

      res.json({
        success: true,
        d1Configured: isD1ServerConfigured(),
        convexConfigFound,
        cloudinaryConfigured: isCloudinaryConfigured(),
        cloudinaryCloudName: getCloudinaryCloudName() || null,
        r2Configured: isR2Configured(),
        supabaseConfigFound: convexConfigFound,
        firestoreConfigFound: convexConfigFound,
        guestBookingReady: Boolean(
          guestConfigCheck.emailProvider !== "none" &&
            guestConfigCheck.emailApiKey &&
            !["yourtoursite.com", "resend.dev"].includes(guestSenderDomain)
        ),
        warnings,
        activeEnvironment: {
          NODE_ENV: process.env.NODE_ENV,
          D1_LOCAL_SQLITE_READY: isD1ServerConfigured(),
          CLOUDINARY_CONFIGURED: isCloudinaryConfigured(),
          CLOUDINARY_CLOUD_NAME: getCloudinaryCloudName() || undefined,
          R2_CONFIGURED: isR2Configured(),
          DEFAULT_EMAIL_PROVIDER: process.env.DEFAULT_EMAIL_PROVIDER,
          MAILJET_API_KEY_ENV_EXISTS: !!process.env.MAILJET_API_KEY,
          MAILJET_API_SECRET_ENV_EXISTS: !!process.env.MAILJET_API_SECRET,
          RESEND_API_KEY_ENV_EXISTS: !!process.env.RESEND_API_KEY,
          SENDER_EMAIL_ENV_EXISTS: !!process.env.SENDER_EMAIL,
          ADMIN_EMAIL_ENV_EXISTS: !!process.env.ADMIN_EMAIL,
        },
        resolvedConfiguration: {
          emailProvider: resolvedConfig.emailProvider,
          senderEmail: resolvedConfig.senderEmail,
          guestSenderEmail: guestConfigCheck.senderEmail,
          senderName: resolvedConfig.senderName,
          adminNotificationEmail: resolvedConfig.adminNotificationEmail,
          guestAdminNotificationEmail: guestConfigCheck.adminNotificationEmail,
          commSettingsLoadedAsAdmin: Boolean(resolvedConfig.commSettingsLoaded),
          commSettingsLoadedAsServer: Boolean(guestConfigCheck.commSettingsLoaded),
          publicEmailSettingsLoaded: Boolean(guestConfigCheck.publicEmailSettingsLoaded),
          emailApiKey_configured: Boolean(resolvedConfig.emailApiKey && resolvedConfig.emailApiKey.trim()),
          emailApiKey_masked: describeSecretPresence(resolvedConfig.emailApiKey)
        },
        recentLogs: logs
      });
    } catch (err: any) {
      recordMonitoredError("api", "/api/admin/email-diagnostic", 500, err?.message || "Diagnostic error", (req as any).requestId);
      res.status(500).json({ error: "Failed to run email diagnostics.", requestId: (req as any).requestId });
    }
  });

  // API Route: Full Site Backup (Superadmin Only)
  app.get("/api/admin/backup", async (req, res) => {
    try {
      const idToken = getRequestToken(req) || undefined;

      // SECURITY: Verify user is superadmin
      const authResult = await verifySuperAdmin(idToken);
      if (!authResult.isSuperAdmin) {
        return res.status(403).json({ error: "Unauthorized: Superadmin access required for backups." });
      }

      const db = getAdminDb(idToken ? { sessionToken: idToken } : undefined);
      
      // Diagnostic: List collections
      console.log(`[Backup] Starting backup...`);
      
      const collections = [
        'tours', 
        'bookings', 
        'users', 
        'coupons', 
        'generalSettings', 
        'communicationSettings', 
        'inventory', 
        'reviews',
        'partnerSettings',
        'payouts',
        'posts',
        'locationMeta',
        'categories',
        'pages',
        'urgencyPoints',
        'tourLabels',
        'tourTypes',
        'popups',
        'guides',
        'globalAddOns'
      ];

      let collectionsToBackup = collections;
      const collectionsParam = req.query.collections as string;
      if (collectionsParam) {
        const requested = collectionsParam.split(',').map(c => c.trim()).filter(Boolean);
        collectionsToBackup = collections.filter(c => requested.includes(c));
        console.log(`[Backup] Performing partial backup for: ${collectionsToBackup.join(', ')}`);
      } else {
        console.log(`[Backup] Performing full system backup...`);
      }

      const backup: Record<string, any[]> = {};
      let totalDocs = 0;

      // Fetch all collections sequentially to avoid timeouts and resource exhaustion
      for (const colName of collectionsToBackup) {
        try {
          const snapshot = await db.collection(colName).limit(5000).get();
          totalDocs += snapshot.size;
          backup[colName] = snapshot.docs.map((doc: any) => ({
            id: doc.id,
            ...doc.data()
          }));
          console.log(`[Server Backup] Collection ${colName}: found ${snapshot.size} docs.`);
        } catch (colErr: any) {
          console.warn(`[Backup] Warning: Could not backup collection ${colName}:`, colErr.message);
          backup[colName] = [];
        }
      }

      const timestamp = new Date().toISOString();
      const metadata = {
        version: "2.1",
        timestamp,
        source: "Bali Adventours CMS",
        totalCollections: collectionsToBackup.length,
        totalDocumentsFound: totalDocs,
        databaseId: db.databaseId || '(default)',
        userId: authResult.decodedToken?.uid || 'unknown',
        isPartial: !!collectionsParam
      };

      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename=bali_adventours_backup_${timestamp.split('T')[0]}.json`);
      res.status(200).json({ metadata, data: backup });

    } catch (error: any) {
      console.error("[Backup Error]:", error);
      res.status(500).json({ error: "Failed to generate backup." });
    }
  });

  // API Route: Verify Backup Integrity (Dry-Run Restore Check — Superadmin Only)
  app.post("/api/admin/restore/verify", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const superAuth = await verifySuperAdmin(idToken);
      if (!superAuth.isSuperAdmin) {
        return res.status(403).json({ error: "Unauthorized: Superadmin access required for restore verification." });
      }
      const report = validateBackupPayload(req.body, BACKUP_COLLECTIONS);
      return res.status(report.valid ? 200 : 400).json({ dryRun: true, ...report });
    } catch (error: any) {
      recordMonitoredError("api", "/api/admin/restore/verify", 500, error?.message || "Backup verify failed", (req as any).requestId);
      return res.status(500).json({ error: "Failed to verify backup payload." });
    }
  });

  // API Route: Restore Site (Superadmin Only, collection-allowlisted + optional dryRun)
  app.post("/api/admin/restore", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;

      const superAuth = await verifySuperAdmin(idToken);
      if (!superAuth.isSuperAdmin) {
        return res.status(403).json({ error: "Unauthorized: Superadmin access required for restore." });
      }

      const report = validateBackupPayload(req.body, BACKUP_COLLECTIONS);
      if (!report.valid) {
        return res.status(400).json({ error: "Invalid backup data provided.", report });
      }

      if (req.body?.dryRun === true) {
        return res.status(200).json({
          message: "Dry-run restore verification passed. No records were modified.",
          dryRun: true,
          report,
        });
      }

      const db = getAdminDb(idToken ? { sessionToken: idToken } : undefined);
      const allowedSet = new Set<string>(BACKUP_COLLECTIONS);
      const sourceCollections = (req.body.data || req.body.collections) as Record<string, any[]>;
      const results: Record<string, number> = {};

      for (const [colName, docs] of Object.entries(sourceCollections)) {
        if (!allowedSet.has(colName) || !Array.isArray(docs)) continue;

        let count = 0;
        const colRef = db.collection(colName);

        for (const docData of docs) {
          const { id, ...cleanData } = docData || {};
          if (typeof id === "string" && id.trim()) {
            await colRef.doc(id.trim()).set(cleanData, { merge: true });
            count++;
          }
        }
        results[colName] = count;
      }

      res.json({
        message: "Restore completed successfully",
        stats: results,
        warnings: report.warnings,
      });

    } catch (error: any) {
      recordMonitoredError("api", "/api/admin/restore", 500, error?.message || "Restore failed", (req as any).requestId);
      res.status(500).json({ error: "Failed to restore backup." });
    }
  });

  // API Routes: Cloudinary Account-to-Account & Legacy Storage Image Importer (Admin Only)
  app.get(["/api/admin/cloudinary-migration/status", "/api/admin/r2-migration/status"], async (req, res) => {
    try {
      const sessionToken = getRequestToken(req) || undefined;
      const adminAuth = await verifyAdmin(sessionToken);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const status = await getCloudinaryMigrationStatus(sessionToken ? { sessionToken } : undefined);
      return res.status(200).json(status);
    } catch (error: any) {
      console.error("[Cloudinary Importer Status Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to read Cloudinary importer status." });
    }
  });

  app.post(["/api/admin/cloudinary-migration/test", "/api/admin/r2-migration/test"], async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const adminAuth = await verifyAdmin(getRequestToken(req) || undefined);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const result = await testCloudinaryMigrationConnection();
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (error: any) {
      console.error("[Cloudinary Connection Test Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to test Cloudinary connection." });
    }
  });

  app.get(["/api/admin/cloudinary-migration/scan", "/api/admin/r2-migration/scan"], async (req, res) => {
    try {
      const sessionToken = getRequestToken(req) || undefined;
      const adminAuth = await verifyAdmin(sessionToken);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const colsParam = typeof req.query.collections === "string" ? req.query.collections : "";
      const collections = colsParam
        ? colsParam.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
      const result = await scanImagesForCloudinaryMigration(
        collections,
        sessionToken ? { sessionToken } : undefined
      );
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Cloudinary Importer Scan Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to scan D1 images." });
    }
  });

  app.post(["/api/admin/cloudinary-migration/transfer", "/api/admin/r2-migration/transfer"], async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const adminAuth = await verifyAdmin(getRequestToken(req) || undefined);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
      const folder =
        typeof req.body?.folder === "string" && req.body.folder.trim() ? req.body.folder.trim() : undefined;
      const oldSiteOrigin =
        typeof req.body?.oldSiteOrigin === "string"
          ? req.body.oldSiteOrigin.trim()
          : typeof req.body?.legacySiteOrigin === "string"
          ? req.body.legacySiteOrigin.trim()
          : undefined;
      const result = await transferUrlsToNewCloudinary({
        urls,
        folder,
        oldSiteOrigin,
      });
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Cloudinary Importer Transfer Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to import images into Cloudinary." });
    }
  });

  app.post(
    ["/api/admin/cloudinary-migration/import-json-batch", "/api/admin/r2-migration/import-json-batch"],
    async (req, res) => {
      try {
        if (!isCsrfSafe(req)) {
          return res.status(403).json({ error: "Forbidden: Invalid request origin." });
        }
        const adminAuth = await verifyAdmin(getRequestToken(req) || undefined);
        if (!adminAuth.isAdmin) {
          return res.status(403).json({ error: "Unauthorized: Admin access required." });
        }
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const folder =
          typeof req.body?.folder === "string" && req.body.folder.trim() ? req.body.folder.trim() : undefined;
        const result = await importJsonBatchToCloudinary({ items, folder });
        return res.status(200).json(result);
      } catch (error: any) {
        console.error("[Cloudinary Importer JSON Batch Error]:", error);
        return res.status(500).json({ error: error?.message || "Failed to import JSON batch into Cloudinary." });
      }
    }
  );

  app.post(["/api/admin/cloudinary-migration/rewrite", "/api/admin/r2-migration/rewrite"], async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const sessionToken = getRequestToken(req) || undefined;
      const adminAuth = await verifyAdmin(sessionToken);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const urlMap =
        req.body?.urlMap && typeof req.body.urlMap === "object"
          ? req.body.urlMap
          : req.body?.mapping && typeof req.body.mapping === "object"
          ? req.body.mapping
          : {};
      const collections = Array.isArray(req.body?.collections)
        ? req.body.collections.filter((c: unknown) => typeof c === "string")
        : undefined;
      const result = await rewriteD1ImageUrls({
        urlMap,
        collections,
        dryRun: Boolean(req.body?.dryRun),
        env: sessionToken ? { sessionToken } : undefined,
      });
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Cloudinary Importer Rewrite Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to rewrite URLs in D1." });
    }
  });

  // In-flight guard so concurrent requests cannot race the one-time superadmin bootstrap
  let bootstrapInFlight = false;

  // API Route: Check whether first-time Convex superadmin bootstrap is available
  app.get("/api/auth/bootstrap-status", async (_req, res) => {
    try {
      const convexConfigured = isConvexServerConfigured();
      const adminAccessConfigured = hasConvexAdminAccess();
      const requiresSetupSecret = Boolean((process.env.SUPERADMIN_SETUP_SECRET || "").trim());

      if (!convexConfigured || !adminAccessConfigured) {
        return res.status(200).json({
          convexConfigured,
          supabaseConfigured: convexConfigured,
          serviceRoleConfigured: adminAccessConfigured,
          needsBootstrap: false,
          requiresSetupSecret,
        });
      }

      const superadminExists = await hasAnySuperadminInConvex();
      return res.status(200).json({
        convexConfigured,
        supabaseConfigured: convexConfigured,
        serviceRoleConfigured: adminAccessConfigured,
        needsBootstrap: !superadminExists,
        requiresSetupSecret,
      });
    } catch (error: any) {
      console.error("[Bootstrap Status Error]:", error?.message || error);
      return res.status(200).json({
        convexConfigured: isConvexServerConfigured(),
        supabaseConfigured: isConvexServerConfigured(),
        serviceRoleConfigured: hasConvexAdminAccess(),
        needsBootstrap: false,
        requiresSetupSecret: Boolean((process.env.SUPERADMIN_SETUP_SECRET || "").trim()),
      });
    }
  });

  // API Route: One-time First-Run Superadmin Bootstrap on Convex (locks permanently once claimed)
  app.post("/api/auth/bootstrap-superadmin", async (req, res) => {
    if (bootstrapInFlight) {
      return res.status(409).json({ error: "Superadmin setup is already in progress. Please wait." });
    }
    bootstrapInFlight = true;
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (!hasConvexAdminAccess()) {
        return res.status(503).json({
          error: "Cloudflare D1 / SQLite database must be configured before creating a superadmin.",
        });
      }

      const configuredSecret = (process.env.SUPERADMIN_SETUP_SECRET || "").trim();
      if (!configuredSecret && !isDevServer) {
        return res.status(503).json({
          error: "Initial superadmin bootstrap is disabled in production until SUPERADMIN_SETUP_SECRET is configured.",
        });
      }
      if (configuredSecret) {
        const providedSecret = typeof req.body?.setupSecret === "string" ? req.body.setupSecret.trim() : "";
        if (!timingSafeSecretMatch(providedSecret, configuredSecret)) {
          return res.status(403).json({ error: "Invalid setup secret." });
        }
      }

      const superadminExists = await hasAnySuperadminInConvex();
      if (superadminExists) {
        return res.status(403).json({
          error: "Initial superadmin setup is locked because a superadmin account already exists in D1.",
        });
      }

      const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "Super Admin";

      if (!isValidEmail(email) || !password || password.length < 8) {
        return res.status(400).json({ error: "A valid email address and password (8+ characters) are required." });
      }

      const result: any = await bootstrapInitialSuperadminInConvex({
        email,
        password,
        displayName: displayName || "Super Admin",
      });

      let shortLivedToken: string | undefined;
      if (result?.token) {
        res.setHeader("Set-Cookie", buildSessionCookie(String(result.token), isHttpsRequest(req)));
        const minted = await mintShortLivedSessionToken(String(result.token));
        shortLivedToken = minted?.token;
      }
      return res.status(201).json({
        success: true,
        token: shortLivedToken || result?.token,
        user: result?.user,
      });
    } catch (error: any) {
      console.error("[Bootstrap Superadmin Error]:", error?.message || error);
      return res.status(400).json({ error: error?.message || "Failed to create initial superadmin." });
    } finally {
      bootstrapInFlight = false;
    }
  });

  // API Route: Provision or Promote a Convex Auth User (Admin / Superadmin Only)
  app.post("/api/admin/users/create", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;

      const requestedRole = String(req.body?.role || "customer").trim().toLowerCase() as ManagedUserRole;
      const validRoles: ManagedUserRole[] = ["superadmin", "admin", "supplier", "agent", "customer"];
      if (!validRoles.includes(requestedRole)) {
        return res.status(400).json({ error: "Invalid user role specified." });
      }

      if (requestedRole === "superadmin") {
        const superAuth = await verifySuperAdmin(idToken);
        if (!superAuth.isSuperAdmin) {
          return res.status(403).json({
            error: superAuth.error || "Unauthorized: Only a Superadmin can create or promote Superadmin accounts.",
          });
        }
      } else {
        const adminAuth = await verifyAdmin(idToken);
        if (!adminAuth.isAdmin) {
          return res.status(403).json({
            error: adminAuth.error || "Unauthorized: Admin access required.",
          });
        }
      }

      if (!hasConvexAdminAccess()) {
        return res.status(503).json({
          error: "CONVEX_URL is not configured on the server.",
        });
      }

      const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : undefined;
      const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
      const status = (req.body?.status === "pending" || req.body?.status === "suspended") ? req.body.status : "active";
      const companyName = typeof req.body?.companyName === "string" ? req.body.companyName : undefined;
      const phoneNumber = typeof req.body?.phoneNumber === "string" ? req.body.phoneNumber : undefined;
      const country = typeof req.body?.country === "string" ? req.body.country : undefined;
      const commissionRate = typeof req.body?.commissionRate === "number" ? req.body.commissionRate : undefined;
      const discountRate = typeof req.body?.discountRate === "number" ? req.body.discountRate : undefined;

      if (!isValidEmail(email) || !displayName || displayName.length > 120) {
        return res.status(400).json({ error: "A valid email address and full name are required." });
      }

      const result = await provisionConvexUser({
        sessionToken: idToken,
        email,
        password: password && password.length > 0 ? password : undefined,
        displayName,
        role: requestedRole,
        status,
        companyName,
        phoneNumber,
        country,
        commissionRate,
        discountRate,
      });

      return res.status(200).json({
        success: true,
        user: result,
      });
    } catch (error: any) {
      console.error("[Admin Create Convex User Error]:", error?.message || error);
      return res.status(400).json({ error: error?.message || "Failed to provision Convex user." });
    }
  });

  // API Route: AI Hub Content Generator (Admin Only)
  app.post("/api/admin/generate-ai-hub", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;

      const adminAuth = await verifyAdmin(idToken);
      if (!adminAuth.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required for content generation." });
      }

      const { type, prompt, category, aiProvider } = req.body;
      if (!type || !prompt || !category) {
        return res.status(400).json({ error: "Missing required fields: type, prompt, category." });
      }

      const { Type } = await import("@google/genai");

      if (type === 'faq') {
        const result = await callStructuredAiJson({
          prompt: `Create exactly 3 relevant, highly human questions and highly detailed, expert answers about: "${prompt}" in the category: "${category}".
For Bali Tourism SEO, provide informative responses containing specific Balinese words (like "Kulkul", "Warung", "Santi", "Sari", "Pura") with exact explanations. Keep the language natural, helpful, and highly detailed.`,
          systemInstruction:
            "You are an expert Bali SEO content generator for Bali Hiking Tours. You generate helpful travel FAQs that search engines love. Return strictly valid JSON.",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              faqs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    answer: { type: Type.STRING },
                  },
                  required: ["question", "answer"],
                },
              },
            },
            required: ["faqs"],
          },
          schemaHint: '{"faqs":[{"question":"...","answer":"..."}]}',
          providerPreference: aiProvider || "auto",
        });

        const faqList = Array.isArray(result.parsed)
          ? result.parsed
          : Array.isArray(result.parsed?.faqs)
          ? result.parsed.faqs
          : [];
        res.status(200).json({
          data: faqList,
          providerUsed: result.providerUsed,
          providerName: result.providerName,
          modelUsed: result.modelUsed,
        });
      } else {
        const result = await callStructuredAiJson({
          prompt: `Create a single highly actionable, incredibly detailed, specific Travel Tip about: "${prompt}" under the category: "${category}".
Write a short title and paragraph-length content containing local Balinese terms or culture insights. Avoid generic ideas.`,
          systemInstruction:
            "You are an expert Bali Travel Advisor for Bali Hiking Tours. You generate premium travel tips and insights. Return strictly valid JSON.",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              content: { type: Type.STRING },
            },
            required: ["title", "content"],
          },
          schemaHint: '{"title":"...","content":"..."}',
          providerPreference: aiProvider || "auto",
        });

        res.status(200).json({
          data: result.parsed,
          providerUsed: result.providerUsed,
          providerName: result.providerName,
          modelUsed: result.modelUsed,
        });
      }

    } catch (error: any) {
      console.error("[AI Content Gen Error]:", error);
      const status = Number(error?.statusCode);
      const safeStatus = status >= 400 && status < 500 ? status : 500;
      res.status(safeStatus).json({ error: safeStatus < 500 && error?.message ? String(error.message) : "Failed to generate AI contents." });
    }
  });

  // API Route: AI Grounded Concierge Search & Chat (Public — uses Communication Settings AI providers)
  app.post("/api/gemini/ask-concierge", async (req, res) => {
    try {
      const rawQuery = req.body?.query;
      if (!rawQuery || typeof rawQuery !== 'string') {
        return res.status(400).json({ error: "Missing query or invalid input." });
      }
      const query = rawQuery.trim();
      if (!query || query.length > 1000) {
        return res.status(400).json({ error: "Query must be between 1 and 1000 characters." });
      }

      const conciergeSystemPrompt = `You are the AI Travel Concierge for "Bali Hiking Tours", a premium tour operator, private driver service, and local adventure curator in Bali, Indonesia.
Your goal is to answer tourist questions with accuracy and helpful local detail.

STYLE & GUIDELINES:
- Use a warm, authentic, local-expert Balinese-friendly tone (e.g. "Suksma!", "Selamat Siang!").
- Avoid generic or vague advice. Quote prices in Indonesian Rupiah (IDR) where appropriate.
- Structure your answer cleanly with paragraphs. Do not use complex tables.
- Keep your response friendly and highly informative.`;

      const status = await getAiProvidersStatus();
      const prefersGeminiFirst = status.activeChain[0] === "gemini";

      // When Gemini is the primary active provider, attempt Google Search grounding first for live citations
      if (prefersGeminiFirst) {
        const geminiClient = getGeminiServerClient();
        if (geminiClient) {
          const geminiProviderCfg = status.providers.find((p) => p.id === "gemini");
          const candidateModels = Array.from(
            new Set([
              sanitizeGeminiModel(geminiProviderCfg?.model || "gemini-4-hydrogen"),
              "gemini-4-hydrogen",
              "gemini-3.5-flash-lite",
            ])
          );
          for (const model of candidateModels) {
            try {
              const response = await geminiClient.models.generateContent({
                model,
                contents: query,
                config: {
                  systemInstruction: conciergeSystemPrompt,
                  tools: [{ googleSearch: {} }],
                },
              });

              const answer = response.text || "";
              if (answer.trim()) {
                const sources: { title: string; url: string }[] = [];
                const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
                if (Array.isArray(groundingChunks)) {
                  groundingChunks.forEach((chunk: any) => {
                    const web = chunk?.web;
                    if (web?.uri) {
                      sources.push({ title: web.title || "Reference Source", url: web.uri });
                    }
                  });
                }
                const uniqueSources = Array.from(new Map(sources.map((item) => [item.url, item])).values());
                return res.status(200).json({
                  answer,
                  sources: uniqueSources,
                  fellBack: false,
                  providerUsed: "gemini",
                  modelUsed: model,
                });
              }
            } catch (groundedErr: any) {
              console.warn(
                `[Grounded Concierge Warning] Gemini (${model}) Search Grounding failed:`,
                groundedErr?.message || groundedErr
              );
            }
          }
        }
      }

      // Route through all active Communication Settings AI providers (OpenRouter, OpenAI, Claude, Groq, DeepSeek, Gemini, etc.)
      const textResult = await callAiText({
        prompt: query,
        systemInstruction: conciergeSystemPrompt,
        providerPreference: "auto",
      });

      res.status(200).json({
        answer: textResult.text,
        sources: [],
        fellBack: true,
        providerUsed: textResult.providerUsed,
        providerName: textResult.providerName,
        modelUsed: textResult.modelUsed,
      });

    } catch (error: any) {
      console.error("[Grounded Concierge Error]:", error);
      const status = Number(error?.statusCode);
      const safeStatus = status >= 400 && status < 500 ? status : 500;
      res.status(safeStatus).json({ error: safeStatus < 500 && error?.message ? String(error.message) : "Failed to process chat consultation." });
    }
  });

  // API Route: Multi-provider AI status (Admin Only — booleans & routing only, never API keys)
  app.get("/api/ai/providers", async (req, res) => {
    try {
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: authResult.error || "Unauthorized: Admin access required." });
      }
      const status = await getAiProvidersStatus(idToken ? { sessionToken: idToken } : undefined);
      return res.status(200).json(status);
    } catch (error: any) {
      console.error("[AI Providers Status Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to read AI provider status." });
    }
  });

  // API Route: Test a specific AI provider connection server-side (Admin Only)
  app.post("/api/ai/test-provider", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: authResult.error || "Unauthorized: Admin access required." });
      }

      const providerId = req.body?.providerId;
      const model = typeof req.body?.model === "string" ? req.body.model.trim() : undefined;
      if (!isAiProviderId(providerId)) {
        return res.status(400).json({ error: "Invalid AI provider ID." });
      }

      const result = await testAiProviderConnection({
        providerId,
        model,
        env: idToken ? { sessionToken: idToken } : undefined,
      });
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (error: any) {
      console.error("[AI Provider Test Error]:", error);
      return res.status(500).json({ error: error?.message || "Failed to test AI provider." });
    }
  });

  // API Route: Check configured server-side AI providers (booleans only, never keys)
  app.get("/api/gemini/generate-tour-json", async (req, res) => {
    try {
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }
      const status = await getAiProvidersStatus(idToken ? { sessionToken: idToken } : undefined);
      return res.status(200).json(status);
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || "Failed to read provider status." });
    }
  });

  // API Route: Generate / Polish Default Tour JSON (Admin Tool)
  app.post("/api/gemini/generate-tour-json", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const result = await generateEnhancedTourJson(req.body || {});
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Generate Tour JSON Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to generate enhanced Tour JSON.",
      });
    }
  });

  // API Route: Generate Default Tour JSON from External Website URL (Admin Tool)
  app.post("/api/gemini/tour-from-url", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      if (!req.body?.url || !String(req.body.url).trim()) {
        return res.status(400).json({ error: "Website URL is required." });
      }

      const result = await generateTourJsonFromUrl(
        req.body || {},
        idToken ? { sessionToken: idToken } : undefined
      );
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Tour From URL Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to generate Tour JSON from URL.",
      });
    }
  });

  // API Route: Generate Default Tour JSON from Raw Document Text (Admin Tool)
  app.post("/api/gemini/tour-from-document", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      if (!req.body?.documentText || !String(req.body.documentText).trim()) {
        return res.status(400).json({ error: "Document text is required." });
      }

      const result = await generateTourJsonFromDocument(req.body || {});
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Tour From Document Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to generate Tour JSON from document.",
      });
    }
  });

  // API Route: Unified AI Tour Suggestion & Draft Refinement (Text / Document / URL / Screenshots)
  app.post("/api/gemini/suggest-tour-draft", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const result = await suggestTourDraft(
        req.body || {},
        idToken ? { sessionToken: idToken } : undefined
      );
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Suggest Tour Draft Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to generate AI tour suggestion.",
      });
    }
  });

  // API Route: Bulk AI Review Generator (Admin Tool)
  app.post("/api/gemini/generate-bulk-reviews", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const result = await generateBulkReviews(req.body || {});
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Bulk Review Generator Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to generate bulk AI reviews.",
      });
    }
  });

  // API Route: Bulk AI Blog Creator (Admin Tool)
  app.post("/api/gemini/generate-bulk-blogs", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const result = await generateBulkBlogs(
        req.body || {},
        idToken ? { sessionToken: idToken } : undefined
      );
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Bulk Blog Generator Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to generate bulk AI blog posts.",
      });
    }
  });

  // API Route: Suggest Fresh Non-Existent Blog Topics (checks existing posts)
  app.post("/api/gemini/suggest-blog-topics", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const result = await suggestFreshBlogTopics(
        req.body || {},
        idToken ? { sessionToken: idToken } : undefined
      );
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[Suggest Blog Topics Error]:", error);
      return res.status(error?.statusCode || 500).json({
        error: error?.message || "Failed to suggest fresh blog topics.",
      });
    }
  });

  // API Route: Generate Tour Data (Admin Only — Uses Communication Settings multi-provider AI router)
  app.post("/api/gemini/generate-tour", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const { prompt, aiProvider } = req.body;
      if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
        return res.status(400).json({ error: "Missing required field: prompt" });
      }

      const { Type } = await import("@google/genai");
      const result = await callStructuredAiJson({
        prompt: prompt.slice(0, 25_000),
        env: idToken ? { sessionToken: idToken } : undefined,
        systemInstruction: `You are a professional travel tour designer for a luxury tour company in Bali called "Bali Hiking Tours".
Your task is to take a rough prompt or itinerary list and transform it into a highly detailed, professional tour description.

VOICE & STYLE:
- Avoid "corporate" or overly polished "marketing" speak.
- Use a storytelling, authentic, and conversational tone, as if a local friend is explaining the experience.
- Focus on the sensory details—the sounds, sights, and feelings—of the experience.
- Keep the language inviting and warm, not just a list of facts.

ITINERARY RULES:
- The first item in the itinerary MUST ALWAYS be "Pick up from the hotel" with a professional description of the meeting and transport.
- The last item in the itinerary MUST ALWAYS be "Back to hotel" with a description of the return journey and drop-off.
- Ensure the middle items flow logically like a real day's adventure.

The output MUST be in valid JSON format according to the schema provided.`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING, description: "Catchy and professional tour title" },
            description: { type: Type.STRING, description: "Detailed and engaging tour description" },
            duration: { type: Type.STRING, description: "Estimated duration e.g. '8 Hours' or 'Full Day'" },
            highlights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "Top 4-6 key features or highlights of the tour",
            },
            inclusions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "What's included (e.g. Private transport, Entrance fees, Mineral water)",
            },
            exclusions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "What's NOT included (e.g. Personal expenses, Tips, Lunch)",
            },
            itinerary: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  day: { type: Type.NUMBER },
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ["day", "title", "description"],
              },
              description: "Chronological list of activities",
            },
            importantInfo: { type: Type.STRING, description: "Brief important notes for the traveler" },
          },
          required: ["title", "description", "duration", "highlights", "inclusions", "exclusions", "itinerary"],
        },
        schemaHint: `{
  "title": "string",
  "description": "string",
  "duration": "string",
  "highlights": ["string"],
  "inclusions": ["string"],
  "exclusions": ["string"],
  "itinerary": [{ "day": 1, "title": "string", "description": "string" }],
  "importantInfo": "string"
}`,
        providerPreference: aiProvider || "auto",
      });

      res.json({
        ...result.parsed,
        providerUsed: result.providerUsed,
        providerName: result.providerName,
        modelUsed: result.modelUsed,
      });
    } catch (error: any) {
      console.error("[Generate Tour Server Error]:", error);
      const status = Number(error?.statusCode);
      const safeStatus = status >= 400 && status < 500 ? status : 500;
      res.status(safeStatus).json({ error: safeStatus < 500 && error?.message ? String(error.message) : "Failed to generate tour." });
    }
  });

  // API Route: Generate Blog Post Data (Uses Communication Settings multi-provider AI router)
  app.post("/api/gemini/generate-blog", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const { prompt, aiProvider } = req.body;
      if (!prompt) {
        return res.status(400).json({ error: "Missing required field: prompt" });
      }

      const existingPosts = await loadExistingBlogSummaries(
        idToken ? { sessionToken: idToken } : undefined
      );
      const existingContext =
        existingPosts.length > 0
          ? `\n\nExisting blog posts already on this site (make sure your title and angle are original and do not repeat any of these):\n${existingPosts
              .slice(0, 60)
              .map((p) => `- ${p.title.slice(0, 120)}`)
              .join("\n")}`
          : "";

      const { Type } = await import("@google/genai");
      const result = await callStructuredAiJson({
        prompt: `${prompt}${existingContext}`,
        systemInstruction: `You are a professional travel blogger and SEO expert writing for "Bali Hiking Tours".
Your task is to write high-quality, engaging, and SEO-optimized blog posts about Bali and travel.

VOICE & STYLE:
- Use an inspiring, adventurous, yet helpful tone.
- Write in English but feel free to use local Balinese/Indonesian terms with brief explanations where appropriate (e.g., "Canang Sari").
- The content should be informative, providing real value to travelers (tips, hidden gems, cultural etiquette).
- Use proper HTML formatting inside the 'content' field (h2, h3, p, ul, li) for readability.
- The content should be at least 600-800 words long.

The output MUST be in valid JSON format including title, excerpt, full HTML content, category, and tags.`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING, description: "Captivating SEO-friendly blog title" },
            excerpt: { type: Type.STRING, description: "A short, intriguing 2-sentence summary to encourage clicks" },
            content: { type: Type.STRING, description: "Full blog post content with HTML tags (h2, h3, p, ul, li)" },
            category: { type: Type.STRING, description: "Best matching category (e.g., Adventure, Culture, Food, Guide, News)" },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "4-6 relevant SEO tags",
            },
          },
          required: ["title", "excerpt", "content", "category", "tags"],
        },
        schemaHint: `{
  "title": "string",
  "excerpt": "string",
  "content": "<h2>...</h2><p>...</p>",
  "category": "Travel Guide",
  "tags": ["Bali", "Hiking"]
}`,
        providerPreference: aiProvider || "auto",
        env: idToken ? { sessionToken: idToken } : undefined,
      });

      const parsed = result.parsed || {};
      const cleanHtml = sanitizeRichHtmlServerSafe(String(parsed.content || "")).trim();
      res.json({
        title: String(parsed.title || "").trim(),
        excerpt: String(parsed.excerpt || "").trim(),
        content: cleanHtml,
        category: String(parsed.category || "Travel Guide").trim(),
        tags: Array.isArray(parsed.tags) ? parsed.tags.map((t: any) => String(t).trim()).filter(Boolean) : [],
        providerUsed: result.providerUsed,
        providerName: result.providerName,
        modelUsed: result.modelUsed,
      });
    } catch (error: any) {
      console.error("[Generate Blog Server Error]:", error);
      const status = Number(error?.statusCode);
      const safeStatus = status >= 400 && status < 500 ? status : 500;
      res.status(safeStatus).json({
        error: safeStatus < 500 && error?.message ? String(error.message) : "Failed to generate blog post",
      });
    }
  });

  // API Route: Generate Itinerary (Uses Communication Settings multi-provider AI router)
  app.post("/api/gemini/generate-itinerary", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const { userData } = req.body || {};
      if (!userData || typeof userData !== "object" || Array.isArray(userData)) {
        return res.status(400).json({ error: "Missing required field: userData" });
      }
      if (JSON.stringify(userData).length > 4000) {
        return res.status(400).json({ error: "Itinerary preferences payload is too large." });
      }

      const idToken = getRequestToken(req);
      const normalizedReq = normalizeItineraryRequest(userData);

      // Fetch active tours context
      let availableTours: any[] = [];
      try {
        const toursSnap = await db.collection('tours').where('status', 'in', ['active', 'published']).limit(15).get();
        if (!toursSnap.empty) {
          availableTours = toursSnap.docs.map((doc: any) => ({
            id: doc.id,
            title: doc.data().title,
            slug: doc.data().slug,
            category: doc.data().category,
            highlights: Array.isArray(doc.data().highlights) ? doc.data().highlights.join(', ') : ''
          }));
        }
      } catch (dbErr: any) {
        console.warn("[Itinerary Fetch tours failed]:", dbErr.message);
      }

      const { Type } = await import("@google/genai");
      const { systemInstruction, prompt, schemaHint } = buildItineraryPrompt(normalizedReq, availableTours);

      const result = await callStructuredAiJson({
        prompt,
        systemInstruction,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            planTitle: { type: Type.STRING },
            summary: { type: Type.STRING },
            dailyPlans: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  day: { type: Type.NUMBER },
                  title: { type: Type.STRING },
                  activities: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        time: { type: Type.STRING },
                        title: { type: Type.STRING },
                        description: { type: Type.STRING },
                        type: { type: Type.STRING, enum: ['activity', 'hotel', 'meal', 'transport'] },
                      },
                      required: ["time", "title", "description", "type"],
                    },
                  },
                  accommodationRecommendation: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      estimatedPrice: { type: Type.STRING },
                    },
                    required: ["name", "reason"],
                  },
                },
                required: ["day", "title", "activities", "accommodationRecommendation"],
              },
            },
            recommendedTours: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tourId: { type: Type.STRING },
                  title: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  slug: { type: Type.STRING },
                },
              },
            },
            estimatedTotalBudget: {
              type: Type.OBJECT,
              properties: {
                amount: { type: Type.STRING },
                breakdown: { type: Type.STRING },
              },
            },
            travelTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ["planTitle", "summary", "dailyPlans", "recommendedTours", "estimatedTotalBudget", "travelTips"],
        },
        schemaHint,
        providerPreference: "auto",
        env: idToken ? { sessionToken: idToken } : undefined,
      });

      const normalized = normalizeItineraryResponse(result.parsed, normalizedReq, availableTours);
      res.json({
        ...normalized,
        providerUsed: result.providerUsed,
        providerName: result.providerName,
        modelUsed: result.modelUsed,
      });
    } catch (error: any) {
      console.error("[Generate Itinerary Server Error]:", error);
      const status = Number(error?.statusCode);
      const safeStatus = status >= 400 && status < 500 ? status : 500;
      res.status(safeStatus).json({ error: safeStatus < 500 && error?.message ? String(error.message) : "Failed to generate itinerary." });
    }
  });

  // API Route: Extract Booking From Email (Admin Only — Uses Communication Settings multi-provider AI router)
  app.post("/api/gemini/extract-booking", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      const idToken = getRequestToken(req) || undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Unauthorized: Admin access required." });
      }

      const { emailText, aiProvider } = req.body;
      if (!emailText || typeof emailText !== "string" || !emailText.trim()) {
        return res.status(400).json({ error: "Missing required field: emailText" });
      }

      const { Type } = await import("@google/genai");
      const result = await callStructuredAiJson({
        env: idToken ? { sessionToken: idToken } : undefined,
        prompt: `EXTRACT BOOKING DATA FROM THE FOLLOWING EMAIL TEXT.

EMAIL TEXT:
"""
${emailText.slice(0, 25_000)}
"""

INSTRUCTIONS:
- Identify the customer name, email, and phone.
- Identify the tour title / activity name.
- Identify the booking date (format: YYYY-MM-DD). Use today's year if not specified but the month/day is.
- Identify the number of adults and children.
- Identify the total amount paid and currency.
- Identify the booking platform (Klook, Viator, GetYourGuide, etc.).
- If any field is missing, leave it as null or 0.

Output MUST be valid JSON matching the schema provided.`,
        systemInstruction: `You are a specialized booking data extractor for Bali Hiking Tours.
You handle emails from Klook, Viator, GetYourGuide, and other OTAs.
Extract every detail accurately. If a phone number is present with a country code, preserve the full number.`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            customerName: { type: Type.STRING },
            customerEmail: { type: Type.STRING },
            customerPhone: { type: Type.STRING },
            tourTitle: { type: Type.STRING },
            date: { type: Type.STRING, description: "Format: YYYY-MM-DD" },
            time: { type: Type.STRING },
            adults: { type: Type.NUMBER },
            children: { type: Type.NUMBER },
            totalAmount: { type: Type.NUMBER },
            currency: { type: Type.STRING },
            packageName: { type: Type.STRING },
            specialRequirements: { type: Type.STRING },
            bookingReference: { type: Type.STRING },
            source: { type: Type.STRING, description: "The platform name (e.g., Klook, Viator)" },
          },
          required: ["customerName", "tourTitle", "date", "adults", "totalAmount", "source"],
        },
        schemaHint: `{
  "customerName": "string",
  "customerEmail": "string",
  "customerPhone": "string",
  "tourTitle": "string",
  "date": "YYYY-MM-DD",
  "time": "string",
  "adults": 2,
  "children": 0,
  "totalAmount": 100,
  "currency": "USD",
  "packageName": "string",
  "specialRequirements": "string",
  "bookingReference": "string",
  "source": "Klook"
}`,
        providerPreference: aiProvider || "auto",
      });

      res.json({
        ...result.parsed,
        providerUsed: result.providerUsed,
        providerName: result.providerName,
        modelUsed: result.modelUsed,
      });
    } catch (error: any) {
      console.error("[Extract Booking Server Error]:", error);
      const status = Number(error?.statusCode);
      const safeStatus = status >= 400 && status < 500 ? status : 500;
      res.status(safeStatus).json({ error: safeStatus < 500 && error?.message ? String(error.message) : "Failed to extract booking from email." });
    }
  });

  // API Route: Chatbot Endpoint
  app.post("/api/chatbot", async (req, res) => {
    try {
      const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const configuredOrigin = (process.env.APP_URL || process.env.VITE_APP_URL || "").trim().replace(/\/+$/, "");
      const origin = configuredOrigin || resolveRequestOrigin(req);
      const result = await handleChatbotRequest(messages, origin);
      res.json(result);
    } catch (error: any) {
      console.error("[Server Chatbot API Error]:", error?.message || error);
      res.status(500).json({ error: "Failed to process chatbot request." });
    }
  });

  // API Route: Send WhatsApp (CSRF-protected, DB-verified booking, admin-only overrides)
  app.post("/api/send-whatsapp", async (req, res) => {
    try {
      if (!isCsrfSafe(req)) {
        return res.status(403).json({ error: "Forbidden: Invalid request origin." });
      }
      if (hasUnsafeKeys(req.body)) {
        return res.status(400).json({ error: "Invalid request payload." });
      }

      const idToken = getRequestToken(req) || undefined;
      const { 
        type, 
        booking: rawBooking, 
        customMessage, 
        message: fallbackMessage, 
        receiver, 
        sessionId, 
        token, 
        baseUrl, 
        provider, 
        file, 
        filename, 
        attachManifest, 
        attachVoucher,
        wabaAccessToken,
        wabaPhoneNumberId,
        wabaTemplateName,
        wabaLanguageCode
      } = req.body || {};
      const finalMessageContent = customMessage || fallbackMessage;

      // SECURITY: Verify caller role first
      const authResult = await verifyAdmin(idToken);
      const isAdmin = authResult.isAdmin;

      // Verify booking against Convex DB BEFORE evaluating ownership or guest allowance
      let booking = rawBooking && typeof rawBooking === "object" ? rawBooking : null;
      let verifiedBookingFromDb = false;
      if (booking) {
        const bookingId = typeof booking.id === "string" ? booking.id.trim() : "";
        if (bookingId) {
          try {
            const bookingDoc = await db.collection("bookings").doc(bookingId).get();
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
            }
          } catch (bookingErr) {
            console.warn("[API /api/send-whatsapp] Booking DB verification failed:", bookingErr);
          }
        }
        if (!verifiedBookingFromDb && !isAdmin) {
          return res.status(403).json({ error: "Forbidden: Booking could not be verified." });
        }
      }

      const isOwner = Boolean(booking && (await verifyUser(idToken, booking?.userId)));
      const isAnonymousBooking = Boolean(verifiedBookingFromDb && booking && booking.userId === "anonymous");
      const guestAllowedTypes = ["booking_confirmation", "admin_notification", "booking_status_updated"];

      const isCustomAllowed = Boolean((finalMessageContent || file || attachManifest || attachVoucher) && isAdmin);
      const isBookingNotificationAllowed = Boolean(
        !finalMessageContent &&
          !file &&
          !attachManifest &&
          !attachVoucher &&
          booking &&
          (isAdmin || isOwner || (isAnonymousBooking && guestAllowedTypes.includes(type)))
      );

      if (!isCustomAllowed && !isBookingNotificationAllowed) {
        return res.status(403).json({ error: "Forbidden: You are not authorized to send messages or notifications." });
      }

      // Fetch communication settings from DB
      let settings: any = {};
      try {
        const settingsDoc = await db.collection("communicationSettings").doc("global").get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data() || {};
        }
      } catch (dbErr) {
        console.error("[WhatsApp Proxy Error] DB Fetch failed:", dbErr);
      }
      
      const isEnabled = Object.prototype.hasOwnProperty.call(settings, "whatsappEnabled") ? settings.whatsappEnabled : true;
      if (!isEnabled && !finalMessageContent && !file && !attachManifest && !attachVoucher) {
        return res.json({ success: false, error: "WhatsApp is disabled in settings" });
      }

      let message = "";
      // Non-admins can NEVER override receiver number — must come from verified DB booking or admin notification setting
      let targetNumber = isAdmin ? (receiver || booking?.customerData?.phone) : booking?.customerData?.phone;

      if (finalMessageContent && isAdmin) {
        message = finalMessageContent;
      } else if (type === "booking_confirmation") {
        const template = settings.whatsappTemplates?.booking_confirmation?.message || 
          "Halo {{customerName}}, booking anda untuk {{tourTitle}} pada tanggal {{date}} telah dikonfirmasi. Booking ID: {{bookingId}}";
        message = formatWhatsAppMessage(template, booking);
      } else if (type === "admin_notification") {
        const template = settings.whatsappTemplates?.admin_notification?.message || 
          "New Booking Alert! {{customerName}} booked {{tourTitle}} for {{date}}. Total: {{totalAmount}}";
        message = formatWhatsAppMessage(template, booking);
        targetNumber = settings.adminNotificationPhone;
      } else if (type === "booking_status_updated") {
        const template = settings.whatsappTemplates?.booking_status_updated?.message || 
          "Halo {{customerName}}, status booking anda {{bookingId}} telah diperbarui menjadi: {{status}}";
        message = formatWhatsAppMessage(template, booking);
      }

      if (!targetNumber) {
        return res.status(400).json({ success: false, error: "No receiver number provided" });
      }

      let fileToSend = isAdmin ? file : undefined;
      let filenameToSend = isAdmin ? filename : undefined;

      if (!fileToSend && booking && isAdmin) {
        if (attachManifest) {
          try {
            const config = await resolveEmailConfig();
            const pdfBuffer = await generateManifestPdf(booking, config);
            fileToSend = `data:application/pdf;base64,${pdfBuffer.toString("base64")}`;
            filenameToSend = filename || `Tour-Manifest-${booking.id.substring(0, 8).toUpperCase()}.pdf`;
          } catch (manifestErr: any) {
            console.error("[API /api/send-whatsapp] Failed to auto-generate Manifest PDF:", manifestErr);
          }
        } else if (attachVoucher) {
          try {
            const config = await resolveEmailConfig();
            const pdfBuffer = await generateVoucherPdf(booking, config);
            fileToSend = `data:application/pdf;base64,${pdfBuffer.toString("base64")}`;
            filenameToSend = filename || `Tour-Voucher-${booking.id.substring(0, 8).toUpperCase()}.pdf`;
          } catch (voucherErr: any) {
            console.error("[API /api/send-whatsapp] Failed to auto-generate Tour Voucher PDF:", voucherErr);
          }
        }
      }

      // Only admins may supply inline test/override provider parameters, and even those are SSRF/format validated
      const finalProvider = (isAdmin && provider ? provider : settings.whatsappProvider) || "openwa";

      let finalBaseUrl = settings.openwaBaseUrl;
      if (isAdmin && typeof baseUrl === "string" && baseUrl.trim()) {
        try {
          const parsedBase = new URL(baseUrl.trim());
          if (
            (parsedBase.protocol !== "https:" && parsedBase.protocol !== "http:") ||
            isPrivateOrBlockedHost(parsedBase.hostname)
          ) {
            return res.status(400).json({ error: "Invalid or blocked WhatsApp base URL." });
          }
          finalBaseUrl = parsedBase.toString().replace(/\/$/, "");
        } catch {
          return res.status(400).json({ error: "Invalid WhatsApp base URL format." });
        }
      }

      const rawPhoneNumberId = isAdmin && wabaPhoneNumberId ? String(wabaPhoneNumberId).trim() : String(settings.wabaPhoneNumberId || "").trim();
      if (finalProvider === "waba" && rawPhoneNumberId && !/^\d{5,30}$/.test(rawPhoneNumberId)) {
        return res.status(400).json({ error: "Invalid WhatsApp Business phone number ID." });
      }

      const finalWabaConfig = {
        accessToken: isAdmin && wabaAccessToken ? wabaAccessToken : settings.wabaAccessToken,
        phoneNumberId: rawPhoneNumberId,
        templateName: isAdmin && wabaTemplateName ? wabaTemplateName : settings.wabaTemplateName,
        languageCode: (isAdmin && wabaLanguageCode ? wabaLanguageCode : settings.wabaLanguageCode) || "en",
        booking: booking,
        type: type,
      };

      const finalToken = isAdmin && token ? token : settings.openwaApiKey;
      const finalSessionId = isAdmin && sessionId ? sessionId : settings.openwaSessionId;
      
      const result = await sendWhatsAppMessage({
        number: targetNumber,
        message: message,
        file: fileToSend,
        filename: filenameToSend,
      }, finalToken, finalBaseUrl, finalSessionId, finalProvider, finalWabaConfig);

      res.json(result);
    } catch (error: any) {
      console.error("[WhatsApp Proxy Error]:", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  // Helper to log all incoming and outgoing WhatsApp messages recursively into Firestore for robust CRM syncing
  const logMessageToFirestore = async (msg: {
    id: string;
    chatId: string;
    from: string;
    to: string;
    body: string;
    direction: 'incoming' | 'outgoing';
    timestamp: any;
    fromMe?: boolean;
    senderName?: string;
    session?: string;
  }) => {
    try {
      const chatId = msg.chatId;
      if (!chatId) return;

      const msgDocId = msg.id || `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const messageRef = db.collection('whatsapp_messages').doc(msgDocId);

      // Declare epoch seconds timestamp standard
      let ts = typeof msg.timestamp === 'number' ? msg.timestamp : Math.floor(Date.now() / 1000);
      if (ts > 9999999999) { // convert millisecond epoch to second epoch
        ts = Math.floor(ts / 1000);
      }

      const payload = {
        id: msgDocId,
        chatId: chatId,
        from: msg.from,
        to: msg.to,
        body: msg.body || '',
        direction: msg.direction,
        fromMe: msg.fromMe ?? (msg.direction === 'outgoing'),
        timestamp: ts,
        createdAt: new Date().toISOString(),
        session: msg.session || 'baliadventours'
      };

      await messageRef.set(payload, { merge: true });

      // Update or Create the Chat/Contact record in Firestore so the chat list shows it
      const chatRef = db.collection('whatsapp_chats').doc(chatId);
      const chatSnap = await chatRef.get();
      
      const chatName = msg.senderName || chatId.split('@')[0];

      const chatPayload = {
        chatId: chatId,
        name: chatName,
        updatedAt: new Date().toISOString(),
        session: msg.session || 'baliadventours',
        lastMessage: {
          id: payload.id,
          body: payload.body,
          fromMe: payload.fromMe,
          timestamp: payload.timestamp,
          direction: payload.direction,
          createdAt: payload.createdAt
        }
      };

      if (!chatSnap.exists) {
        await chatRef.set(chatPayload);
      } else {
        const currentData = chatSnap.data();
        const currentTS = currentData?.lastMessage?.timestamp || 0;
        if (payload.timestamp >= currentTS) {
          await chatRef.update({
            updatedAt: chatPayload.updatedAt,
            lastMessage: chatPayload.lastMessage,
            session: msg.session || 'baliadventours'
          });
        }
      }
    } catch (err) {
      console.error("[logMessageToFirestore Error]:", err);
    }
  };

  // Helper to find session key case-insensitively in any JSON object hierarchy
  const findSessionIdCaseInsensitive = (obj: any): string | undefined => {
    if (!obj || typeof obj !== 'object') return undefined;
    
    // Check keys of the current object level
    const keys = Object.keys(obj);
    for (const key of keys) {
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'session' || 
          lowerKey === 'sessionid' || 
          lowerKey === 'sessionname' || 
          lowerKey === 'session_id') {
        const val = obj[key];
        if (val && typeof val === 'string') return val.trim();
        if (val && typeof val === 'number') return String(val).trim();
      }
    }

    // Recursively check common sub-structures (avoid infinite loops by choosing specific keys)
    const candidates = ['data', 'payload', 'message', 'object'];
    for (const cand of candidates) {
      if (obj[cand]) {
        const result = findSessionIdCaseInsensitive(obj[cand]);
        if (result) return result;
      }
    }

    return undefined;
  };

  // API Route: Webhook verification handshake for Meta WABA (WhatsApp Cloud API)
  app.get("/api/whatsapp/webhook", async (req, res) => {
    try {
      const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
      const token = typeof req.query["hub.verify_token"] === "string" ? req.query["hub.verify_token"] : "";
      const challenge = typeof req.query["hub.challenge"] === "string" ? req.query["hub.challenge"] : "";

      if (mode !== "subscribe" || !token) {
        return res.status(400).type("text/plain").send("Bad Request: Missing hub.mode or hub.verify_token");
      }
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(challenge)) {
        return res.status(400).type("text/plain").send("Bad Request: Invalid hub.challenge");
      }

      let settings: any = {};
      try {
        const settingsDoc = await db.collection("communicationSettings").doc("global").get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data() || {};
        }
      } catch (dbErr) {
        console.error("[WhatsApp Webhook GET] Settings DB Fetch failed:", dbErr);
      }

      const expectedVerifyToken = String(process.env.WABA_VERIFY_TOKEN || settings.wabaVerifyToken || "").trim();
      if (!expectedVerifyToken) {
        console.warn("[WhatsApp Webhook GET] Rejected: WABA_VERIFY_TOKEN is not configured.");
        return res.status(503).type("text/plain").send("Webhook verification token is not configured");
      }

      if (timingSafeSecretMatch(token, expectedVerifyToken)) {
        return res.status(200).type("text/plain").send(challenge);
      }
      console.warn("[WhatsApp Webhook GET] Handshake rejected: verify token mismatch.");
      return res.status(403).type("text/plain").send("Forbidden: Verification token mismatch");
    } catch (error: any) {
      console.error("[WhatsApp Webhook GET Error]:", error?.message || error);
      return res.status(500).type("text/plain").send("Internal Server Error");
    }
  });

  // API Route: Webhook receiver for Meta WABA & OpenWA gateway events (cryptographically verified)
  app.post("/api/whatsapp/webhook", async (req: any, res) => {
    try {
      let settings: any = {};
      try {
        const settingsDoc = await db.collection("communicationSettings").doc("global").get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data() || {};
        }
      } catch (dbErr) {
        console.error("[WhatsApp Webhook] Settings DB Fetch failed:", dbErr);
      }

      if (req.body?.object === "whatsapp_business_account" && req.body?.entry) {
        const wabaAppSecret = String(process.env.WABA_APP_SECRET || settings.wabaAppSecret || "").trim();
        const sigHeader = String(req.headers["x-hub-signature-256"] || "").trim();
        if (!wabaAppSecret) {
          console.warn("[WhatsApp Webhook] Rejected WABA event: WABA_APP_SECRET is not configured.");
          return res.status(503).json({ error: "Webhook signature verification not configured." });
        }
        if (!sigHeader.startsWith("sha256=") || !Buffer.isBuffer(req.rawBody)) {
          return res.status(401).json({ error: "Missing or invalid webhook signature." });
        }
        const providedHex = sigHeader.slice("sha256=".length);
        const expectedHex = crypto.createHmac("sha256", wabaAppSecret).update(req.rawBody).digest("hex");
        const providedBuf = Buffer.from(providedHex, "utf8");
        const expectedBuf = Buffer.from(expectedHex, "utf8");
        if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
          return res.status(401).json({ error: "Invalid webhook signature." });
        }

        const entries = Array.isArray(req.body.entry) ? req.body.entry : [];
        for (const entry of entries) {
          const changes = entry.changes;
          if (!changes) continue;
          for (const change of changes) {
            if (change.field === "messages") {
              const value = change.value;
              if (value && value.messages && value.messages.length > 0) {
                const message = value.messages[0];
                const fromPhone = String(message.from || "").replace(/[^\d+]/g, "").slice(0, 24);
                const msgId = String(message.id || "").slice(0, 128);
                const contact = value.contacts?.[0];
                const senderName = String(contact?.profile?.name || "Customer").slice(0, 80);
                let textBody = "";

                if (message.type === "text" && message.text) {
                  textBody = String(message.text.body || "").slice(0, 1000);
                } else if (message.type === "interactive") {
                  const interactive = message.interactive;
                  if (interactive.type === "button_reply") {
                    textBody = String(interactive.button_reply?.title || "").slice(0, 200);
                  } else if (interactive.type === "list_reply") {
                    textBody = String(interactive.list_reply?.title || "").slice(0, 200);
                  }
                } else {
                  textBody = `[Received ${String(message.type || "unknown").slice(0, 32)} message]`;
                }

                try {
                  await db.collection("email_logs").add({
                    type: "WABA Message Received",
                    to: `+${fromPhone} (${senderName})`,
                    provider: "waba",
                    status: "success",
                    createdAt: new Date(),
                    errorMessage: `Incoming WhatsApp: "${textBody}" (Message ID: ${msgId})`,
                  });
                } catch (logErr: any) {
                  console.error("[WhatsApp Webhook] Logging received message to DB failed:", logErr.message);
                }
              } else if (value && value.statuses && value.statuses.length > 0) {
                const status = value.statuses[0];
                const recipient = String(status.recipient_id || "").replace(/[^\d+]/g, "").slice(0, 24);
                const statusStr = String(status.status || "unknown").slice(0, 32);
                const statusId = String(status.id || "").slice(0, 128);

                try {
                  await db.collection("email_logs").add({
                    type: `WABA Delivery Status: ${statusStr.toUpperCase()}`,
                    to: `+${recipient}`,
                    provider: "waba",
                    status: statusStr === "failed" ? "skipped" : "success",
                    createdAt: new Date(),
                    errorMessage: `Status ID: ${statusId}`,
                  });
                } catch (logErr: any) {
                  console.error("[WhatsApp Webhook] Logging status update to DB failed:", logErr.message);
                }
              }
            }
          }
        }
        return res.status(200).json({ success: true, message: "WABA webhook processed successfully" });
      }

      // OpenWA / generic webhook authentication: require configured shared secret
      const openwaWebhookSecret = String(
        process.env.OPENWA_WEBHOOK_SECRET || settings.openwaWebhookSecret || ""
      ).trim();
      const providedOpenwaSecret = String(
        req.headers["x-webhook-secret"] || req.headers["x-openwa-secret"] || ""
      ).trim();
      if (!openwaWebhookSecret) {
        return res.status(503).json({ error: "Webhook secret verification not configured." });
      }
      if (!providedOpenwaSecret || !timingSafeSecretMatch(providedOpenwaSecret, openwaWebhookSecret)) {
        return res.status(401).json({ error: "Invalid webhook secret." });
      }

      const activeSession = settings.openwaSessionId || "";

      // Load active session metadata to get its UUID on the gateway for webhook validation
      let activeSessionId = settings.resolvedSessionId || '';
      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const token = settings.openwaApiKey;
      if (!activeSessionId && token) {
        try {
          const resolved = await resolveOpenWaSession(baseUrl, token, activeSession);
          if (resolved && resolved.id) {
            activeSessionId = String(resolved.id).trim();
          }
        } catch (resolveErr: any) {
          console.log(`[WhatsApp Webhook] Active session UUID resolve failed: ${resolveErr.message}`);
        }
      }

      // Extract incoming session ID case-insensitively and defensively
      let incomingSession = findSessionIdCaseInsensitive(req.body) || '';
      
      // Fallback searches in query or headers
      if (!incomingSession) {
        incomingSession = String(
          req.query?.session || 
          req.query?.sessionId || 
          req.headers?.['x-session-id'] || 
          req.headers?.['session'] || 
          ''
        ).trim();
      }

      const cleanIncoming = incomingSession.trim().toLowerCase();
      const cleanActiveName = activeSession.trim().toLowerCase();
      const cleanActiveId = activeSessionId.trim().toLowerCase();

      // Verify the incoming session to filter out noise from other instances on the shared gateway url
      if (cleanIncoming && cleanActiveName) {
        const matchesName = cleanIncoming === cleanActiveName;
        const matchesId = cleanActiveId ? (cleanIncoming === cleanActiveId) : false;
        
        if (!matchesName && !matchesId) {
          console.log(`[WhatsApp Webhook] Ignored event for session "${incomingSession}". Configured: name="${activeSession}", id="${activeSessionId}".`);
          return res.status(200).json({ success: true, message: `Ignored message from foreign session: ${incomingSession}` });
        }
      }

      let msgData = req.body;
      if (req.body?.data) {
        msgData = req.body.data;
      } else if (req.body?.payload) {
        msgData = req.body.payload;
      } else if (req.body?.message) {
        msgData = req.body.message;
      }

      const from = msgData.from || msgData.senderId || msgData.chatId || msgData.from_jid || 'unknown';
      const to = msgData.to || msgData.receiverId || msgData.to_jid || 'unknown';
      const body = msgData.body || msgData.text || msgData.message || msgData.payload || '';
      const id = msgData.id || msgData.messageId || msgData.msg_id || `msg-${Date.now()}`;
      const fromMe = msgData.fromMe ?? msgData.from_me ?? (msgData.direction === 'outgoing') ?? false;
      const senderName = msgData.sender?.name || msgData.sender?.formattedName || msgData.sender?.pushname || msgData.contact?.name || msgData.pushname;

      let chatId = msgData.chatId || msgData.chat?.id || (fromMe ? to : from);
      if (chatId) {
        chatId = String(chatId);
        if (!chatId.includes('@') && /^\d+$/.test(chatId)) {
          chatId = `${chatId}@c.us`;
        }
      }

      if (chatId && chatId !== 'unknown' && body) {
        // WhatsApp CRM is disabled at user's request. Bypass storing to Firestore entirely to conserve quota.
        console.log(`[WhatsApp Webhook] CRM is disabled. Bypassing Firestore writes for JID: ${chatId}`);
        return res.status(200).json({ success: true, message: "CRM is disabled, database write bypassed." });
      }

      res.status(200).json({ success: true, message: "Webhook payload processed securely" });
    } catch (err: any) {
      console.error("[WhatsApp Webhook Router Error]:", err?.message || err);
      res.status(500).json({ success: false, error: "Webhook processing error" });
    }
  });

  // Helper for resolving friendly session names to UUIDs on OpenWA
  const resolveOpenWaSession = async (baseUrl: string, token: string, sessionNameOrId: string) => {
    const cleanToken = token.replace('Bearer ', '').trim();
    const headers = {
      'Authorization': `Bearer ${cleanToken}`,
      'X-API-Key': cleanToken,
      'X-Api-Key': cleanToken,
      'api-key': cleanToken,
      'Content-Type': 'application/json'
    };

    // 1. Get List of all active sessions
    const response = await axios.get(`${baseUrl.replace(/\/$/, '')}/api/sessions`, {
      headers,
      timeout: 5000
    });

    if (Array.isArray(response.data)) {
      // 2. Locate by name or database UUID id case-insensitively
      const match = response.data.find((s: any) => {
        const sName = String(s.name || '').trim().toLowerCase();
        const sId = String(s.id || '').trim().toLowerCase();
        const searchVal = String(sessionNameOrId || '').trim().toLowerCase();
        return sName === searchVal || sId === searchVal;
      });
      if (match) {
        console.log(`[WhatsApp Server Resolve] Resolved "${sessionNameOrId}" to UUID "${match.id}" with status "${match.status}"`);
        // Silently persist the resolved UUID for hot-path webhook checks
        db.collection('communicationSettings').doc('global').get().then(doc => {
          if (doc.exists) {
            const data = doc.data();
            if (data && data.openwaSessionId === sessionNameOrId && data.resolvedSessionId !== match.id) {
              db.collection('communicationSettings').doc('global').update({
                resolvedSessionId: match.id,
                resolvedSessionStatus: match.status || 'unknown'
              }).catch(dbErr => console.error("[resolveOpenWaSession Cache Save Error]:", dbErr));
            }
          }
        }).catch(() => {});
        return match;
      }
    }
    
    // Fallback to direct GET call if not found in list
    const fallbackRes = await axios.get(`${baseUrl.replace(/\/$/, '')}/api/sessions/${sessionNameOrId}`, {
      headers,
      timeout: 5000
    });
    const fallbackData = fallbackRes.data;
    if (fallbackData && fallbackData.id) {
      // Silently persist session in fallback case too
      db.collection('communicationSettings').doc('global').get().then(doc => {
        if (doc.exists) {
          const data = doc.data();
          if (data && data.openwaSessionId === sessionNameOrId && data.resolvedSessionId !== fallbackData.id) {
            db.collection('communicationSettings').doc('global').update({
              resolvedSessionId: fallbackData.id,
              resolvedSessionStatus: fallbackData.status || 'unknown'
            }).catch(dbErr => console.error("[resolveOpenWaSession Fallback Cache Save Error]:", dbErr));
          }
        }
      }).catch(() => {});
    }
    return fallbackData;
  };

  // Helper to dynamically align OpenWA Webhook to our canonical APP_URL (never untrusted Host header)
  const registerWebhookOnGateway = async (baseUrl: string, token: string, sessionNameOrId: string) => {
    try {
      const configuredAppUrl = String(process.env.APP_URL || process.env.VITE_APP_URL || "").trim().replace(/\/+$/, "");
      if (!configuredAppUrl) {
        return;
      }
      let currentWebhookUrl = "";
      try {
        const parsed = new URL(configuredAppUrl);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
        currentWebhookUrl = `${parsed.origin}/api/whatsapp/webhook`;
      } catch {
        return;
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      const headers = {
        'Authorization': `Bearer ${cleanToken}`,
        'X-API-Key': cleanToken,
        'X-Api-Key': cleanToken,
        'api-key': cleanToken,
        'Content-Type': 'application/json'
      };

      let uuid = sessionNameOrId;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, sessionNameOrId);
        uuid = resolved.id || sessionNameOrId;
      } catch (err: any) {
        console.log(`[WhatsApp Webhook Register] Session resolve warning during registration: ${err.message}`);
      }

      const encodedUuid = encodeURIComponent(String(uuid));
      const methodPath = `${baseUrl.replace(/\/$/, '')}/api/sessions/${encodedUuid}`;
      let setSuccess = false;

      // Pathway 1: setWebhook RPC invocation
      try {
        const resRPC = await axios.post(methodPath, {
          method: "setWebhook",
          args: [currentWebhookUrl]
        }, { headers, timeout: 5000 });
        console.log(`[WhatsApp Webhook Register] Pathway 1 (setWebhook RPC) response status: ${resRPC.status}`);
        setSuccess = true;
      } catch (err1: any) {
        console.log(`[WhatsApp Webhook Register] Pathway 1 failed: ${err1.message}`);
      }

      // Pathway 2: Configure route
      if (!setSuccess) {
        try {
          const resConfig = await axios.post(`${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/configure`, {
            webhookUrl: currentWebhookUrl
          }, { headers, timeout: 5000 });
          console.log(`[WhatsApp Webhook Register] Pathway 2 (/configure) response status: ${resConfig.status}`);
          setSuccess = true;
        } catch (err2: any) {
          console.log(`[WhatsApp Webhook Register] Pathway 2 failed: ${err2.message}`);
        }
      }

      // Pathway 3: Webhooks list
      if (!setSuccess) {
        try {
          const resWebhooks = await axios.post(`${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/webhooks`, {
            url: currentWebhookUrl
          }, { headers, timeout: 5000 });
          console.log(`[WhatsApp Webhook Register] Pathway 3 (/webhooks) response status: ${resWebhooks.status}`);
          setSuccess = true;
        } catch (err3: any) {
          console.log(`[WhatsApp Webhook Register] Pathway 3 failed: ${err3.message}`);
        }
      }

      if (setSuccess) {
        console.log(`[WhatsApp Webhook Register] Successfully synchronized webhook alignment on Gateway to point to: "${currentWebhookUrl}"`);
      } else {
        console.warn(`[WhatsApp Webhook Register] Alignment warning: Webhook registration could not be fully reconciled.`);
      }
    } catch (gErr: any) {
      console.error("[WhatsApp Webhook Register Global Error]:", gErr.message);
    }
  };

  // API Route: Get WhatsApp Session Status
  app.get("/api/whatsapp-status", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // Fetch settings
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp Status Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const resolved = await resolveOpenWaSession(baseUrl, token, session);

      // Register / Align webhook dynamically using server-configured APP_URL only
      registerWebhookOnGateway(baseUrl, token, session).catch(autoErr => {
        console.error("[WhatsApp Status] Auto register webhook error:", autoErr.message);
      });

      res.json({ success: true, data: resolved });
    } catch (error: any) {
      console.error("[WhatsApp Status Proxy Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to fetch status" 
      });
    }
  });

  // API Route: Get WhatsApp Messages
  app.get("/api/whatsapp-messages", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // Fetch settings
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp Messages Proxy Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      const headers = {
        'Authorization': `Bearer ${cleanToken}`,
        'X-API-Key': cleanToken,
        'X-Api-Key': cleanToken,
        'api-key': cleanToken,
        'Content-Type': 'application/json'
      };

      let uuid = session;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, session);
        uuid = resolved.id || session;
      } catch (err: any) {
        console.log(`[WhatsApp Messages] Session resolve failed for "${session}": ${err.message}`);
      }

      const { chatId, limit, offset } = req.query;
      const queryLimit = limit ? Number(limit) : 100;
      let liveMessages: any[] = [];

      if (chatId) {
        const rawChatId = String(chatId).trim();
        if (!/^[0-9a-zA-Z._@-]{3,64}$/.test(rawChatId)) {
          return res.status(400).json({ success: false, error: "Invalid chatId format." });
        }
        let formattedChatId = rawChatId;
        if (!formattedChatId.includes('@') && /^\d+$/.test(formattedChatId)) {
          formattedChatId = `${formattedChatId}@c.us`;
        }

        const encodedUuid = encodeURIComponent(String(uuid));
        const encodedChatId = encodeURIComponent(formattedChatId);
        const methodPath = `${baseUrl.replace(/\/$/, '')}/api/sessions/${encodedUuid}`;
        
        let response;
        try {
          response = await axios.post(methodPath, {
            method: "getMessages",
            args: [formattedChatId, { limit: queryLimit }]
          }, { headers, timeout: 6000 });
        } catch (err1: any) {
          try {
            response = await axios.post(methodPath, {
              method: "getAllMessagesInChat",
              args: [formattedChatId, true, true]
            }, { headers, timeout: 6000 });
          } catch (err2: any) {
            try {
              const pathFallback1 = `${baseUrl.replace(/\/$/, '')}/api/sessions/${encodedUuid}/chats/${encodedChatId}/messages`;
              response = await axios.get(pathFallback1, { headers, timeout: 6000 });
            } catch (err3: any) {
              try {
                const pathGlobal = `${baseUrl.replace(/\/$/, '')}/api/sessions/${encodedUuid}/messages`;
                response = await axios.get(pathGlobal, {
                  headers,
                  params: { chatId: formattedChatId, limit: queryLimit },
                  timeout: 6000
                });
              } catch (err4: any) {
                console.log(`[WhatsApp Messages] Live gateway fetch warning: ${err4.message}`);
              }
            }
          }
        }

        if (response && response.data) {
          const dataNode = response.data;
          let messagesArray = Array.isArray(dataNode) ? dataNode : (dataNode?.response || dataNode?.data || dataNode?.messages || dataNode?.result);
          if (!messagesArray && dataNode && typeof dataNode === 'object') {
            const arrayProp = Object.values(dataNode).find(Array.isArray);
            if (arrayProp) {
              messagesArray = arrayProp;
            }
          }
          if (messagesArray && Array.isArray(messagesArray)) {
            liveMessages = messagesArray;
            // Persist newly retrieved live messages to Firestore cache
            for (const m of liveMessages) {
              const msgId = m.id || m.messageId || `sync-msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
              const fromStr = getJidString(m.from);
              const toStr = getJidString(m.to);
              
              const isSelf = m.fromMe === true || 
                             String(m.fromMe) === 'true' || 
                             m.from_me === true || 
                             String(m.from_me) === 'true' || 
                             m.direction === 'outgoing' ||
                             m.isSelf === true ||
                             String(m.isSelf) === 'true' ||
                             m.sender?.isMe === true ||
                             String(m.sender?.isMe) === 'true';

              const direction = isSelf ? 'outgoing' : 'incoming';
              const bodyText = m.body || m.text || m.message || '';

              if (bodyText) {
                await logMessageToFirestore({
                  id: String(msgId),
                  chatId: formattedChatId,
                  from: fromStr || (isSelf ? 'user' : formattedChatId),
                  to: toStr || (isSelf ? formattedChatId : 'user'),
                  body: bodyText,
                  direction,
                  timestamp: m.timestamp || m.time || Math.floor(Date.now() / 1000),
                  fromMe: isSelf,
                  senderName: m.sender?.name || m.contact?.name || formattedChatId.split('@')[0],
                  session: session
                }).catch(err => console.error("[WhatsApp Messages] Firestore cache log failed:", err));
              }
            }
          }
        }

        // Fetch local archived messages from Firestore
        let localMessages: any[] = [];
        try {
          const snap = await db.collection('whatsapp_messages')
            .where('chatId', '==', formattedChatId)
            .limit(queryLimit)
            .get();
          snap.forEach(docSnap => {
            localMessages.push(docSnap.data());
          });
          // Filter local messages in memory per session and exclude the foreign spam number
          localMessages = localMessages.filter((msg: any) => {
            const mSess = String(msg.session || '').trim().toLowerCase();
            const configSess = String(session || '').trim().toLowerCase();
            const resolvedSess = String(uuid || '').trim().toLowerCase();
            const matchesSession = !msg.session || mSess === configSess || mSess === resolvedSess;
            return matchesSession;
          });
          console.log(`[WhatsApp Messages] Retrieved ${localMessages.length} archived messages from Firestore for session "${session}".`);
        } catch (dbErr) {
          console.error(`[WhatsApp Messages] Firestore query failed:`, dbErr);
        }

        // Merge messages smoothly by unique ID
        const mergedMap = new Map<string, any>();

        // 1. Put Firestore messages
        localMessages.forEach((msg) => {
          const msgId = msg.id || msg.messageId;
          if (msgId) {
            mergedMap.set(String(msgId), msg);
          }
        });

        // 2. Put Gateway messages
        liveMessages.forEach((msg) => {
          const msgId = msg.id || msg.messageId;
          if (msgId) {
            const currentObj = mergedMap.get(String(msgId)) || {};
            mergedMap.set(String(msgId), {
              ...currentObj,
              ...msg,
              id: msgId,
              chatId: formattedChatId
            });
          }
        });

        const mergedList = Array.from(mergedMap.values())
          .filter((msg: any) => {
            const jid = String(msg.chatId || msg.from || '').toLowerCase();
            const isGroup = jid.endsWith('@g.us') || jid.endsWith('@g.id') || jid.endsWith('@temp');
            const isBroadcast = jid.includes('broadcast') || jid.includes('status');
            return !isGroup && !isBroadcast;
          })
          .sort((a, b) => {
            const timeA = new Date(a.createdAt || (a.timestamp ? a.timestamp * 1000 : 0)).getTime();
            const timeB = new Date(b.createdAt || (b.timestamp ? b.timestamp * 1000 : 0)).getTime();
            return timeA - timeB; // ascending chronological order
          });

        return res.json({ success: true, data: mergedList });
      } else {
        // Global timeline sequence requested
        let limitNum = limit ? Number(limit) : 100;
        let response;
        try {
          let path = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/messages`;
          response = await axios.get(path, {
            headers,
            params: { limit: limitNum, offset: offset ? Number(offset) : 0 },
            timeout: 6000
          });
        } catch (err: any) {
          console.log(`[WhatsApp Messages] Global fetch failed: ${err.message}. Trying get-all-messages...`);
          try {
            const pathFallbackAll = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/get-all-messages`;
            response = await axios.get(pathFallbackAll, { headers, timeout: 6000 });
          } catch (errAll: any) {
            console.log(`[WhatsApp Messages] Live global timeline failed: ${errAll.message}`);
          }
        }

        if (response && response.data) {
          const dataNode = response.data;
          let messagesArray = Array.isArray(dataNode) ? dataNode : (dataNode?.response || dataNode?.data || dataNode?.messages || dataNode?.result);
          if (!messagesArray && dataNode && typeof dataNode === 'object') {
            const arrayProp = Object.values(dataNode).find(Array.isArray);
            if (arrayProp) {
              messagesArray = arrayProp;
            }
          }
          if (messagesArray && Array.isArray(messagesArray)) {
            liveMessages = messagesArray;
            // Persist global timeline messages to Firestore cache
            for (const m of liveMessages) {
              const msgId = m.id || m.messageId || `sync-msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
              const fromStr = getJidString(m.from);
              const toStr = getJidString(m.to);
              const msgChatId = getJidString(m.chatId || m.chat?.id || fromStr);
              if (!msgChatId) continue;

              const isSelf = m.fromMe === true || 
                             String(m.fromMe) === 'true' || 
                             m.from_me === true || 
                             String(m.from_me) === 'true' || 
                             m.direction === 'outgoing' ||
                             m.isSelf === true ||
                             String(m.isSelf) === 'true' ||
                             m.sender?.isMe === true ||
                             String(m.sender?.isMe) === 'true';

              const direction = isSelf ? 'outgoing' : 'incoming';
              const bodyText = m.body || m.text || m.message || '';

              if (bodyText) {
                await logMessageToFirestore({
                  id: String(msgId),
                  chatId: msgChatId,
                  from: fromStr || (isSelf ? 'user' : msgChatId),
                  to: toStr || (isSelf ? msgChatId : 'user'),
                  body: bodyText,
                  direction,
                  timestamp: m.timestamp || m.time || Math.floor(Date.now() / 1000),
                  fromMe: isSelf,
                  senderName: m.sender?.name || m.contact?.name || msgChatId.split('@')[0],
                  session: session
                }).catch(err => console.error("[WhatsApp Global] Firestore cache log failed:", err));
              }
            }
          }
        }

        // Fetch latest messages from Firestore
        let localMessages: any[] = [];
        try {
          const dbSnap = await db.collection('whatsapp_messages')
            .orderBy('createdAt', 'desc')
            .limit(limitNum)
            .get();
          dbSnap.forEach(docSnap => {
            localMessages.push(docSnap.data());
          });
          // Filter local messages in memory per session and exclude the foreign spam number
          localMessages = localMessages.filter((msg: any) => {
            const mSess = String(msg.session || '').trim().toLowerCase();
            const configSess = String(session || '').trim().toLowerCase();
            const resolvedSess = String(uuid || '').trim().toLowerCase();
            const matchesSession = !msg.session || mSess === configSess || mSess === resolvedSess;
            return matchesSession;
          });
        } catch (dbErr) {
          console.error(`[WhatsApp Global Messages] Firestore fetch failed:`, dbErr);
        }

        // Merge global history
        const mergedMap = new Map<string, any>();
        localMessages.forEach((msg) => {
          const msgId = msg.id || msg.messageId;
          if (msgId) {
            mergedMap.set(String(msgId), msg);
          }
        });
        liveMessages.forEach((msg) => {
          const msgId = msg.id || msg.messageId;
          if (msgId) {
            const currentObj = mergedMap.get(String(msgId)) || {};
            mergedMap.set(String(msgId), {
              ...currentObj,
              ...msg,
              id: msgId
            });
          }
        });

        const mergedList = Array.from(mergedMap.values())
          .filter((msg: any) => {
            const jid = String(msg.chatId || msg.from || '').toLowerCase();
            const isGroup = jid.endsWith('@g.us') || jid.endsWith('@g.id') || jid.endsWith('@temp');
            const isBroadcast = jid.includes('broadcast') || jid.includes('status');
            return !isGroup && !isBroadcast;
          })
          .sort((a, b) => {
            const timeA = new Date(a.createdAt || (a.timestamp ? a.timestamp * 1000 : 0)).getTime();
            const timeB = new Date(b.createdAt || (b.timestamp ? b.timestamp * 1000 : 0)).getTime();
            return timeB - timeA; // descending chronological order for timeline feeds
          });

        return res.json({ success: true, data: mergedList });
      }
    } catch (error: any) {
      console.error("[WhatsApp Messages Proxy Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to fetch messages" 
      });
    }
  });

  // API Route: Get WhatsApp Chats (Live from gateway merged with Firestore archives)
  app.get("/api/whatsapp-chats", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // WhatsApp CRM is disabled at user's request to prioritize Firestore quota
      return res.json({ success: true, data: [] });
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp Chats Proxy Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      const headers = {
        'Authorization': `Bearer ${cleanToken}`,
        'X-API-Key': cleanToken,
        'X-Api-Key': cleanToken,
        'api-key': cleanToken,
        'Content-Type': 'application/json'
      };

      let uuid = session;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, session);
        uuid = resolved.id || session;
      } catch (err: any) {
        console.log(`[WhatsApp Chats] Session resolve failed for "${session}": ${err.message}`);
      }

      const path1 = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/chats`;
      const path2 = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/get-chats`;

      let response;
      let liveChats: any[] = [];
      try {
        response = await axios.get(path1, { headers, timeout: 6000 });
      } catch (err: any) {
        console.log(`[WhatsApp Chats] Path ${path1} failed: ${err.message}. Trying Strategy 2...`);
        try {
          response = await axios.get(path2, { headers, timeout: 6000 });
        } catch (fallbackErr: any) {
          console.log(`[WhatsApp Chats] Strategy 2 failed: ${fallbackErr.message}. Trying Strategy 3...`);
          try {
            const fallbackPath = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}`;
            response = await axios.post(fallbackPath, { method: "getChats" }, { headers, timeout: 6000 });
          } catch (errAll) {
            console.log(`[WhatsApp Chats] Live fetch from gateway warning:`, errAll);
          }
        }
      }

      if (response && response.data) {
        const dataNode = response.data;
        let arr = Array.isArray(dataNode) ? dataNode : (dataNode?.response || dataNode?.data || dataNode?.chats || dataNode?.result);
        if (!arr && dataNode && typeof dataNode === 'object') {
          const arrayProp = Object.values(dataNode).find(Array.isArray);
          if (arrayProp) arr = arrayProp;
        }
        if (arr && Array.isArray(arr)) {
          liveChats = arr;
        }
      }

      // Fetch cached chats
      let localChats: any[] = [];
      try {
        const dbSnap = await db.collection('whatsapp_chats').get();
        dbSnap.forEach(docSnap => {
          localChats.push(docSnap.data());
        });
        // Filter local chats in memory per session
        localChats = localChats.filter((chat: any) => {
          const cSess = String(chat.session || '').trim().toLowerCase();
          const configSess = String(session || '').trim().toLowerCase();
          const resolvedSess = String(uuid || '').trim().toLowerCase();
          return !chat.session || cSess === configSess || cSess === resolvedSess;
        });
        console.log(`[WhatsApp Chats] Loaded ${localChats.length} cached chats from Firestore for session "${session}".`);
      } catch (dbErr) {
        console.error(`[WhatsApp Chats] Firestore fetch failed:`, dbErr);
      }

      // Merge chats cleanly by JID (chatId)
      const chatsMap = new Map<string, any>();

      // 1. Add Firestore cached chats
      localChats.forEach((chat) => {
        const jid = chat.chatId || chat.id;
        if (jid) {
          chatsMap.set(String(jid), {
            id: jid,
            chatId: jid,
            name: chat.name,
            lastMessage: chat.lastMessage,
            updatedAt: chat.updatedAt
          });
        }
      });

      // 2. Add Live Gateway chats
      liveChats.forEach((chat) => {
        const jid = chat.id || chat.chatId || chat.jid;
        if (jid) {
          const jidStr = String(jid);
          const currentRecord = chatsMap.get(jidStr) || {};
          
          let lastMsg = chat.lastMessage || chat.last_message;
          if (!lastMsg && chat.messages && chat.messages.length > 0) {
            lastMsg = chat.messages[chat.messages.length - 1];
          }

          const chatName = chat.name || chat.formattedTitle || chat.contact?.name || currentRecord.name || jidStr.split('@')[0];

          chatsMap.set(jidStr, {
            ...currentRecord,
            ...chat,
            id: jidStr,
            chatId: jidStr,
            name: chatName,
            lastMessage: lastMsg || currentRecord.lastMessage
          });

          // Background persist to Firestore cache to ensure real-time CRM updates
          if (lastMsg) {
            const bodyText = lastMsg.body || lastMsg.text || 'Media / Info message';
            const isSelf = lastMsg.fromMe === true || 
                           String(lastMsg.fromMe) === 'true' || 
                           lastMsg.from_me === true || 
                           String(lastMsg.from_me) === 'true' || 
                           lastMsg.direction === 'outgoing' ||
                           lastMsg.isSelf === true ||
                           String(lastMsg.isSelf) === 'true' ||
                           lastMsg.sender?.isMe === true ||
                           String(lastMsg.sender?.isMe) === 'true';

            const direction = isSelf ? 'outgoing' : 'incoming';
            const msgId = lastMsg.id || lastMsg.messageId || `sync-msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

            logMessageToFirestore({
              id: String(msgId),
              chatId: jidStr,
              from: getJidString(lastMsg.from) || (isSelf ? 'user' : jidStr),
              to: getJidString(lastMsg.to) || (isSelf ? jidStr : 'user'),
              body: bodyText,
              direction,
              timestamp: lastMsg.timestamp || lastMsg.time || Math.floor(Date.now() / 1000),
              fromMe: isSelf,
              senderName: chatName,
              session: session
            }).catch(extErr => console.error("[whatsapp-chats-bg] Sync warning:", extErr.message));
          }
        }
      });

      const mergedChats = Array.from(chatsMap.values())
        .filter((chat: any) => {
          const jid = String(chat.chatId || chat.id || '').toLowerCase();
          const isGroup = jid.endsWith('@g.us') || jid.endsWith('@g.id') || jid.endsWith('@temp');
          const isBroadcast = jid.includes('broadcast') || jid.includes('status');
          return !isGroup && !isBroadcast;
        })
        .sort((a, b) => {
          const timeA = new Date(a.updatedAt || (a.lastMessage?.createdAt) || (a.lastMessage?.timestamp ? a.lastMessage.timestamp * 1000 : 0)).getTime();
          const timeB = new Date(b.updatedAt || (b.lastMessage?.createdAt) || (b.lastMessage?.timestamp ? b.lastMessage.timestamp * 1000 : 0)).getTime();
          return timeB - timeA; // Descending order (newest chat activity at top)
        });

      res.json({ success: true, data: mergedChats });
    } catch (error: any) {
      console.error("[WhatsApp Chats Proxy Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to fetch chats" 
      });
    }
  });

  const getJidString = (val: any): string => {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (typeof val === 'object') {
      return val._serialized || val.id || val.jid || val.user || '';
    }
    return String(val);
  };

  // API Route: Deep sync WhatsApp Inbox (pull chats and recent messages from gateway into Firestore)
  app.post("/api/whatsapp-sync", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // WhatsApp CRM is disabled at user's request to prioritize Firestore quota
      return res.json({ success: true, chatsSynced: 0, messagesSynced: 0, message: "WhatsApp CRM is disabled" });
      // Fetch communication settings
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp Sync Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      const headers = {
        'Authorization': `Bearer ${cleanToken}`,
        'X-API-Key': cleanToken,
        'X-Api-Key': cleanToken,
        'api-key': cleanToken,
        'Content-Type': 'application/json'
      };

      let uuid = session;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, session);
        uuid = resolved.id || session;
      } catch (err: any) {
        console.log(`[WhatsApp Sync] Session resolve failed for "${session}": ${err.message}`);
      }

      console.log(`[WhatsApp Sync] Starting Deep Inbox Sync on session: ${uuid}`);

      // Automatically register/align the webhook using server-configured APP_URL only
      await registerWebhookOnGateway(baseUrl, token, session);

      // 1. Fetch live chats from physical device
      const path1 = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/chats`;
      const path2 = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/get-chats`;

      let response;
      let liveChats: any[] = [];
      try {
        response = await axios.get(path1, { headers, timeout: 8000 });
      } catch (err: any) {
        console.log(`[WhatsApp Sync] Path ${path1} failed: ${err.message}. Trying Strategy 2...`);
        try {
          response = await axios.get(path2, { headers, timeout: 8000 });
        } catch (fallbackErr: any) {
          console.log(`[WhatsApp Sync] Strategy 2 failed: ${fallbackErr.message}. Trying Strategy 3...`);
          try {
            const fallbackPath = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}`;
            response = await axios.post(fallbackPath, { method: "getChats" }, { headers, timeout: 8000 });
          } catch (errAll) {
            console.log(`[WhatsApp Sync] Live chats query failed:`, errAll);
          }
        }
      }

      if (response && response.data) {
        const dataNode = response.data;
        let arr = Array.isArray(dataNode) ? dataNode : (dataNode?.response || dataNode?.data || dataNode?.chats || dataNode?.result);
        if (!arr && dataNode && typeof dataNode === 'object') {
          const arrayProp = Object.values(dataNode).find(Array.isArray);
          if (arrayProp) arr = arrayProp;
        }
        if (arr && Array.isArray(arr)) {
          liveChats = arr;
        }
      }

      // Filter and pick the top active chats
      const filteredChats = liveChats.filter((chat: any) => {
        const jid = String(chat.id || chat.chatId || chat.jid || '').toLowerCase();
        const isGroup = jid.endsWith('@g.us') || jid.endsWith('@g.id') || jid.endsWith('@temp');
        const isBroadcast = jid.includes('broadcast') || jid.includes('status');
        return !isGroup && !isBroadcast;
      });

      console.log(`[WhatsApp Sync] Found ${filteredChats.length} active chats to sync. Syncing recent messages for top 12 active ones...`);

      // Sync top 12 active chats (with limited concurrency to prevent rate limit blocks)
      const topChats = filteredChats.slice(0, 12);
      let totalChatsSynced = 0;
      let totalMessagesSynced = 0;

      for (const chat of topChats) {
        const chatId = chat.id || chat.chatId || chat.jid;
        if (!chatId) continue;

        const formattedChatId = String(chatId);
        let lastMsg = chat.lastMessage || chat.last_message;
        if (!lastMsg && chat.messages && chat.messages.length > 0) {
          lastMsg = chat.messages[chat.messages.length - 1];
        }

        const chatName = chat.name || chat.formattedTitle || chat.contact?.name || chat.contact?.formattedName || formattedChatId.split('@')[0];

        // Ensure chat metadata itself is saved to Firestore
        try {
          const chatRef = db.collection('whatsapp_chats').doc(formattedChatId);
          await chatRef.set({
            chatId: formattedChatId,
            name: chatName,
            updatedAt: new Date().toISOString(),
            session: session,
            lastMessage: lastMsg ? {
              id: lastMsg.id || `msg-${Date.now()}`,
              body: lastMsg.body || lastMsg.text || 'Media / Info message',
              fromMe: lastMsg.fromMe ?? (lastMsg.direction === 'outgoing'),
              timestamp: lastMsg.timestamp || Math.floor(Date.now() / 1000),
              direction: lastMsg.direction || (lastMsg.fromMe ? 'outgoing' : 'incoming'),
              createdAt: new Date().toISOString()
            } : null
          }, { merge: true });
          totalChatsSynced++;
        } catch (chatSaveErr) {
          console.warn(`[WhatsApp Sync] Failed to save chat entry for ${formattedChatId}:`, chatSaveErr);
        }

        // Now, fetch last 20 messages for this contact from physical phone
        const methodPath = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}`;
        let msgResponse;
        try {
          msgResponse = await axios.post(methodPath, {
            method: "getMessages",
            args: [formattedChatId, { limit: 20 }]
          }, { headers, timeout: 6000 });
        } catch (errFetchMsg) {
          console.log(`[WhatsApp Sync] getMessages for ${formattedChatId} failed, trying getAllMessagesInChat...`);
          try {
            msgResponse = await axios.post(methodPath, {
              method: "getAllMessagesInChat",
              args: [formattedChatId, true, true]
            }, { headers, timeout: 6000 });
          } catch (errFallbackMsg) {
            console.log(`[WhatsApp Sync] Message fetching failed for chat ${formattedChatId}:`, errFallbackMsg.message);
          }
        }

        if (msgResponse && msgResponse.data) {
          const mNode = msgResponse.data;
          let msgsArr = Array.isArray(mNode) ? mNode : (mNode?.response || mNode?.data || mNode?.messages || mNode?.result);
          if (!msgsArr && mNode && typeof mNode === 'object') {
            const arrayProp = Object.values(mNode).find(Array.isArray);
            if (arrayProp) msgsArr = arrayProp;
          }

          if (msgsArr && Array.isArray(msgsArr)) {
            // Log each retrieved message to Firestore cache
            for (const m of msgsArr) {
              const msgId = m.id || m.messageId || `sync-msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
              const fromStr = getJidString(m.from);
              const toStr = getJidString(m.to);
              const isSelf = m.fromMe === true || 
                             String(m.fromMe) === 'true' || 
                             m.from_me === true || 
                             String(m.from_me) === 'true' || 
                             m.direction === 'outgoing' ||
                             m.isSelf === true ||
                             String(m.isSelf) === 'true' ||
                             m.sender?.isMe === true ||
                             String(m.sender?.isMe) === 'true';

              const direction = isSelf ? 'outgoing' : 'incoming';
              const bodyText = m.body || m.text || m.message || '';

              if (bodyText) {
                await logMessageToFirestore({
                  id: String(msgId),
                  chatId: formattedChatId,
                  from: fromStr || (isSelf ? 'me' : formattedChatId),
                  to: toStr || (isSelf ? formattedChatId : 'me'),
                  body: bodyText,
                  direction,
                  timestamp: m.timestamp || m.time || Math.floor(Date.now() / 1000),
                  fromMe: isSelf,
                  senderName: m.sender?.name || m.contact?.name || chatName,
                  session: session
                });
                totalMessagesSynced++;
              }
            }
          }
        }
      }

      console.log(`[WhatsApp Sync] Successfully completed inbox sync! Saved ${totalChatsSynced} conversations & ${totalMessagesSynced} messages.`);
      res.json({
        success: true,
        message: "Successfully synchronized live inbox with local CRM.",
        chatsSynced: totalChatsSynced,
        messagesSynced: totalMessagesSynced
      });
    } catch (error: any) {
      console.error("[WhatsApp CRM Sync Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to fully synchronize WhatsApp Inbox." 
      });
    }
  });

  // API Route: Send Direct WhatsApp Message
  app.post("/api/whatsapp-send", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // Fetch settings
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp Send Proxy Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      const headers = {
        'Authorization': `Bearer ${cleanToken}`,
        'X-API-Key': cleanToken,
        'X-Api-Key': cleanToken,
        'api-key': cleanToken,
        'Content-Type': 'application/json'
      };

      let uuid = session;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, session);
        uuid = resolved.id || session;
      } catch (err: any) {
        console.log(`[WhatsApp Send] Session resolve failed for "${session}": ${err.message}`);
      }

      const { chatId, text } = req.body;
      if (!chatId || !text) {
        return res.status(400).json({ error: "chatId and text are required fields." });
      }

      let path = `${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/messages/send-text`;

      const response = await axios.post(path, { chatId, text }, {
        headers,
        timeout: 10000
      });

      // Log sent message to Firestore to guarantee immediate display on CRM reload/sync
      try {
        let sentId = response?.data?.id || response?.data?.response?.id || response?.data?.result?.id || `msg-${Date.now()}`;
        if (typeof sentId === 'object') {
          sentId = sentId._serialized || sentId.id || `msg-${Date.now()}`;
        }
        await logMessageToFirestore({
          id: String(sentId),
          chatId: chatId,
          from: 'me',
          to: chatId,
          body: text,
          direction: 'outgoing',
          timestamp: Math.floor(Date.now() / 1000),
          fromMe: true,
          session: session
        });
      } catch (logErr: any) {
        console.error("[WhatsApp Send] Firestore logging warning:", logErr.message);
      }

      res.json({ success: true, data: response.data });
    } catch (error: any) {
      console.error("[WhatsApp Send Proxy Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to send message" 
      });
    }
  });

  // API Route: Start WhatsApp Session
  app.post("/api/whatsapp-start", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // Fetch settings
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp Start Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      const headers = {
        'Authorization': `Bearer ${cleanToken}`,
        'X-API-Key': cleanToken,
        'X-Api-Key': cleanToken,
        'api-key': cleanToken,
        'Content-Type': 'application/json'
      };

      let uuid = session;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, session);
        uuid = resolved.id || session;
      } catch (err: any) {
        console.log(`[WhatsApp Start] Direct metadata lookup failed for "${session}". Will try inline start/create.`);
      }
      
      try {
        console.log(`[WhatsApp Start] Attempting start using UUID: "${uuid}"...`);
        const response = await axios.post(`${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/start`, {}, {
          headers: headers,
          timeout: 10000
        });

        registerWebhookOnGateway(baseUrl, token, session).catch(() => {});

        return res.json({ success: true, data: response.data });
      } catch (startErr: any) {
        const status = startErr.response?.status;
        const msg = startErr.response?.data?.message || startErr.message || "";
        console.log(`[WhatsApp Start] Direct start failed for UUID "${uuid}". Status: ${status}, Msg: ${msg}`);

        // If not found, attempt to create it
        if (status === 404 || msg.toLowerCase().includes("not found")) {
          console.log(`[WhatsApp Start] Session "${session}" not found. Attempting auto-creation...`);
          try {
            const createRes = await axios.post(`${baseUrl.replace(/\/$/, '')}/api/sessions`, { name: session }, {
              headers: headers,
              timeout: 10000
            });
            uuid = createRes.data?.id || uuid;
            console.log(`[WhatsApp Start] Session created. New UUID: "${uuid}". Booting...`);
          } catch (createErr: any) {
            const createStatus = createErr.response?.status;
            // 409 Conflict means the session/name already exists, which is safe to proceed
            if (createStatus !== 409) {
              throw createErr;
            }
          }

          // Try starting again
          const response = await axios.post(`${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/start`, {}, {
            headers: headers,
            timeout: 10000
          });

          registerWebhookOnGateway(baseUrl, token, session).catch(() => {});

          return res.json({ success: true, data: response.data });
        } else {
          // If already started, it might return 400 "session already started"
          if (status === 400 && msg.toLowerCase().includes("already")) {
            registerWebhookOnGateway(baseUrl, token, session).catch(() => {});
            return res.json({ success: true, message: "Session already active/started", status: "ready" });
          }
          throw startErr;
        }
      }
    } catch (error: any) {
      console.error("[WhatsApp Start Proxy Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to start session" 
      });
    }
  });

  // API Route: Get WhatsApp Session QR Code
  app.get("/api/whatsapp-qr", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : undefined;
      const authResult = await verifyAdmin(idToken);
      if (!authResult.isAdmin) {
        return res.status(403).json({ error: "Forbidden: Admin access required." });
      }

      // Fetch settings
      let settings: any = {};
      try {
        const settingsDoc = await db.collection('communicationSettings').doc('global').get();
        if (settingsDoc.exists) {
          settings = settingsDoc.data();
        }
      } catch (dbErr) {
        console.error("[WhatsApp QR Error] DB Fetch failed:", dbErr);
      }

      const baseUrl = settings.openwaBaseUrl || process.env.OPENWA_BASE_URL || '';
      const session = settings.openwaSessionId || 'baliadventours';
      const token = settings.openwaApiKey;

      if (!token) {
        return res.json({ success: false, error: "OpenWA API Token is not configured in settings." });
      }

      const cleanToken = token.replace('Bearer ', '').trim();
      let uuid = session;
      try {
        const resolved = await resolveOpenWaSession(baseUrl, token, session);
        uuid = resolved.id || session;
      } catch (err: any) {
        console.log(`[WhatsApp QR] Direct metadata lookup failed for "${session}". Trying fallback QR fetch.`);
      }
      
      const response = await axios.get(`${baseUrl.replace(/\/$/, '')}/api/sessions/${uuid}/qr`, {
        headers: {
          'Authorization': `Bearer ${cleanToken}`,
          'X-API-Key': cleanToken,
          'X-Api-Key': cleanToken,
          'api-key': cleanToken
        },
        timeout: 5000
      });

      res.json({ success: true, data: response.data });
    } catch (error: any) {
      console.error("[WhatsApp QR Proxy Error]:", error.response?.data || error.message);
      res.json({ 
        success: false, 
        error: error.response?.data?.message || error.message || "Failed to fetch QR code" 
      });
    }
  });

  // Helper to prevent hanging gRPC calls during cold-start health checks
  const withFastTimeout = <T>(promise: Promise<T>, ms = 2000): Promise<T> => {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) => setTimeout(() => reject(new Error('SSR DB Timeout')), ms))
    ]);
  };

  // --- ROBUST SEO ENGINE (PERMISSION-PROOF) ---
  const getSEOContent = async (reqPath: string, type?: 'tour' | 'blog') => {
    // 1. Core Defaults (The "Zero-Failure" Layer)
    let siteName = 'Your Tour Site';
    let siteDescription = 'Discover curated private tours, cultural journeys, and authentic local experiences with transparent pricing and trusted local hosts.';

    // 2. Database Fetch (Fast cached settings lookup with 1200ms ceiling so HTML never stalls)
    let settings: any = (globalThis as any).__BALITRAVA_SETTINGS_CACHE__?.data || null;
    const cacheTs = (globalThis as any).__BALITRAVA_SETTINGS_CACHE__?.ts || 0;
    const isCacheFresh = settings && Date.now() - cacheTs < 60_000;

    if (!isCacheFresh && isConvexServerConfigured()) {
      try {
        const settingsSnap = await withFastTimeout(db.collection('settings').doc('general').get(), 1200) as any;
        if (settingsSnap?.exists) {
          const freshSettings = settingsSnap.data() || {};
          settings = freshSettings;
          (globalThis as any).__BALITRAVA_SETTINGS_CACHE__ = { data: freshSettings, ts: Date.now() };
        }
      } catch {
        // Fallback silently to cached or defaults
      }
    }

    if (settings) {
      const validSiteName =
        typeof settings.siteName === 'string' && settings.siteName.trim()
          ? settings.siteName.trim()
          : siteName;
      siteName = validSiteName;
      if (settings.siteDescription || settings.metaDescription) {
        siteDescription = settings.siteDescription || settings.metaDescription;
      }
    }

    const seo = {
      title: siteName,
      description: siteDescription,
      image: settings?.ogImage || '',
      siteName: siteName,
      isProduct: false,
      isArticle: false,
      status: 'default',
      settings: settings || null,
      preloadedData: null as any,
      keywords: settings?.siteKeywords || ''
    };

    // 3. Specialized Logic (The "Known Pages" Layer)
    const segments = reqPath.split('/').filter(Boolean);
    const slug = segments.length > 0 ? segments[segments.length - 1] : '';
    
    // Explicit mappings for main dynamic-static pages
    const pageMappings: Record<string, { title: string; desc: string }> = {
      'tours': { 
        title: `Experience Tours with ${siteName}`, 
        desc: `Explore our curated collection of private tours and authentic local experiences with ${siteName}.`
      },
      'blog': { 
        title: `Travel Stories & Guides | ${siteName}`, 
        desc: `Read our latest travel guides, tips, and local stories from ${siteName}.`
      },
      'about': { 
        title: `About Us | ${siteName}`, 
        desc: `Learn about ${siteName} and our mission to provide authentic, reliable local travel experiences.`
      },
      'contact': { 
        title: `Contact Us | ${siteName}`, 
        desc: `Have questions? Reach out to ${siteName} to help plan your next trip.`
      },
      'destinations': { 
        title: `Explore Destinations | ${siteName}`, 
        desc: `Discover top destinations and curated local experiences with ${siteName}.`
      },
      'planner': { 
        title: `Custom Trip Planner | ${siteName}`, 
        desc: `Create your personalized travel itinerary in seconds with ${siteName}.`
      },
      'ai-hub': { 
        title: `Travel Hub & FAQs | ${siteName}`, 
        desc: `Browse travel FAQs, local concierge guidance, and curated travel tips from ${siteName}.`
      }
    };

    if (pageMappings[slug]) {
        seo.title = pageMappings[slug].title;
        seo.description = pageMappings[slug].desc;
        seo.status = 'static-page-mapped';
    } else if (slug && (type || segments.length > 0)) {
       const pretty = slug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
       seo.title = `${pretty} | ${siteName}`;
       seo.description = `Experience ${pretty} with ${siteName}. Special offers and easy booking available.`;
       seo.status = 'slug-parsed';
    }

    if (reqPath === '/') {
       const tagline = settings?.companyProfile?.tagline || 'Curated Private Tours & Local Experiences';
       let derivedTitle = settings?.metaTitle;
       if (!derivedTitle && settings?.homeTitleFormat) {
         derivedTitle = settings.homeTitleFormat.replace(/\{\{siteName\}\}/gi, seo.siteName);
       }
       seo.title = derivedTitle || `${siteName} — ${tagline}`;
       seo.description = settings?.siteDescription || settings?.metaDescription || siteDescription;
       seo.status = 'home-default';
    }

    try {
      // Determine content type and collection
      let collection = '';
      let isSingleDoc = false;

      if (reqPath.startsWith('/tour/') || reqPath.startsWith('/tours/')) {
        collection = 'tours';
        isSingleDoc = true;
      } else if (reqPath.startsWith('/blog/')) {
        collection = 'posts';
        isSingleDoc = true;
      } else if (reqPath === '/') {
        // PRELOAD HOME CONTENT (60s in-memory cache so repeat visits take ~0ms)
        const cachedHome = HOME_BOOTSTRAP_CACHE.get('home');
        if (cachedHome) {
          seo.preloadedData = cachedHome;
          seo.status = 'db-home-cached';
        } else {
          let featured: any[] = [];
          let categories: any[] = [];
          try {
            if (isConvexServerConfigured()) {
              const [featuredToursSnap, categoriesSnap] = await withFastTimeout(Promise.all([
                db.collection('tours')
                  .where('status', 'in', ['published', 'active'])
                  .orderBy('createdAt', 'desc')
                  .limit(24)
                  .get(),
                db.collection('categories').orderBy('name', 'asc').get()
              ]), 2000) as any;

              featured = featuredToursSnap.docs
                .map((doc: any) => pruneTourForBootstrap({ id: doc.id, ...doc.data() }))
                .filter(Boolean);
              categories = categoriesSnap.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
              HOME_BOOTSTRAP_CACHE.set('home', { featuredTours: featured, categories }, 60_000);
            }
          } catch {
            // Silently fallback to empty arrays
          }

          seo.preloadedData = {
            featuredTours: featured,
            categories: categories
          };
          seo.status = 'db-home-hydrated';
        }
      }

      if (isSingleDoc && slug) {
        let docData: any = null;
        try {
          if (isConvexServerConfigured()) {
            const querySnap = await withFastTimeout(db.collection(collection).where('slug', '==', slug).limit(1).get(), 1800) as any;
            if (!querySnap.empty) {
              docData = { id: querySnap.docs[0].id, ...querySnap.docs[0].data() };
            }
          }
        } catch {
          // Silently fallback
        }

        if (docData) {
          seo.preloadedData = docData;

          // 3a. Use Explicit SEO fields if they exist
          if (docData.seo) {
            seo.title = docData.seo.title || (docData.title + ' | ' + seo.siteName);
            seo.description = docData.seo.description || docData.excerpt || docData.description || seo.description;
            seo.image = docData.seo.ogImage || docData.featuredImage || (docData.gallery && docData.gallery[0]) || seo.image;
          } else {
            // Fallback to basic fields
            seo.title = docData.title + ' | ' + seo.siteName;
            seo.description = docData.excerpt || docData.description || seo.description;
            seo.image = docData.featuredImage || (docData.gallery && docData.gallery[0]) || seo.image;
          }

          seo.isProduct = collection === 'tours';
          seo.isArticle = collection === 'posts';
          seo.status = 'db-verified-hydrated';
        }
      }
    } catch (dbErr: any) {
      // Quiet fallback
    }

    return seo;
  };

  const resolveRequestOrigin = (req: express.Request): string => {
    const configuredAppUrl = (process.env.APP_URL || process.env.VITE_APP_URL || "").trim().replace(/\/+$/, "");
    if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
      return configuredAppUrl;
    }
    const proto = req.secure ? "https" : req.protocol || "http";
    const host = canonicalAppHost || String(req.headers.host || "").trim() || `localhost:${PORT}`;
    return `${proto}://${host}`;
  };

  // AI Agent Discoverability endpoints (ARD v0.91, llms.txt, llms-full.txt, catalog JSON, dynamic robots.txt)
  app.get("/robots.txt", (req, res) => {
    const origin = resolveRequestOrigin(req);
    res
      .status(200)
      .set({
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=3600",
      })
      .send(buildRobotsTxt(origin));
  });

  app.get("/manifest.json", async (_req, res) => {
    const seo = await getSEOContent("/");
    const s = seo.settings || {};
    const manifestSiteName =
      (typeof s.siteName === "string" && s.siteName.trim()) || "Private Tours";
    const manifestDesc =
      (typeof s.siteDescription === "string" && s.siteDescription.trim()) ||
      `${manifestSiteName} — Curated Private Tours & Local Experiences`;
    res
      .status(200)
      .set({
        "Content-Type": "application/manifest+json; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=600",
      })
      .send(
        JSON.stringify(
          {
            name: manifestSiteName,
            short_name: manifestSiteName,
            description: manifestDesc,
            start_url: "/",
            display: "standalone",
            background_color: s.backgroundColor || "#FAF7F2",
            theme_color: s.secondaryColor || "#163326",
            orientation: "portrait-primary",
          },
          null,
          2
        )
      );
  });

  app.get(["/.well-known/ard.json", "/llms.txt", "/llms-full.txt", "/api/ai/catalog.json"], async (req, res) => {
    try {
      const origin = resolveRequestOrigin(req);
      const urlObj = new URL(req.originalUrl || req.path, origin);
      const activeDb = isConvexServerConfigured() ? db : null;
      const snapshot = await loadAgentCatalogSnapshot(activeDb, origin);

      if (req.path === "/.well-known/ard.json") {
        return res
          .status(200)
          .set({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300, s-maxage=600",
            "Access-Control-Allow-Origin": "*",
          })
          .send(JSON.stringify(buildArdManifest(urlObj, snapshot), null, 2));
      }

      if (req.path === "/api/ai/catalog.json") {
        return res
          .status(200)
          .set({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300, s-maxage=600",
            "Access-Control-Allow-Origin": "*",
          })
          .send(JSON.stringify(buildPublicAiCatalogJson(origin, snapshot), null, 2));
      }

      const markdown =
        req.path === "/llms-full.txt"
          ? buildLlmsFullTxt(origin, snapshot)
          : buildLlmsTxt(origin, snapshot);
      return res
        .status(200)
        .set({
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "public, max-age=300, s-maxage=600",
          "Access-Control-Allow-Origin": "*",
        })
        .send(markdown);
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to generate AI discovery resource." });
    }
  });

  app.post("/api/admin/invalidate-seo-cache", async (req, res) => {
    if (!isCsrfSafe(req)) {
      return res.status(403).json({ error: "Forbidden: Invalid request origin." });
    }
    const authCheck = await verifyAdmin(getRequestToken(req));
    if (!authCheck.isAdmin) {
      return res.status(403).json({ error: authCheck.error || "Unauthorized" });
    }
    delete (globalThis as any).__BALITRAVA_SETTINGS_CACHE__;
    HOME_BOOTSTRAP_CACHE.clear();
    AGENT_CATALOG_CACHE.clear();
    return res.status(200).json({ ok: true, invalidatedAt: new Date().toISOString() });
  });

  const applySEO = (html: string, seo: any, req?: express.Request) => {
    const origin = req ? resolveRequestOrigin(req) : '';
    const pathname = req ? req.path : '/';
    const routeKind: 'home' | 'tour' | 'post' | 'page' = seo.isProduct
      ? 'tour'
      : seo.isArticle
        ? 'post'
        : pathname === '/'
          ? 'home'
          : 'page';

    const resolvedSeo = resolveRouteSeo({
      origin,
      pathname,
      settings: seo.settings,
      routeKind,
      routeDoc: seo.isProduct || seo.isArticle ? seo.preloadedData : null,
    });

    const escapeVal = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const safeTitle = escapeVal(resolvedSeo.title || seo.title || seo.siteName);
    const safeDesc = escapeVal(resolvedSeo.description || seo.description || '');
    const safeKeywords = escapeVal(resolvedSeo.keywords || seo.keywords || '');
    const safeImg = escapeVal(resolvedSeo.image || '');
    const safeSiteName = escapeVal(resolvedSeo.siteName || seo.siteName);
    const safeUrl = escapeVal(resolvedSeo.canonicalUrl);
    const safeOgType = escapeVal(resolvedSeo.ogType || 'website');

    let modified = html;

    // Remove pre-existing duplicate/fallback open graph, twitter, and keywords tags in template
    modified = modified.replace(/<meta\s+[^>]*property="og:[^"]*"[^>]*\/?>/gi, '');
    modified = modified.replace(/<meta\s+[^>]*property="twitter:[^"]*"[^>]*\/?>/gi, '');
    modified = modified.replace(/<meta\s+[^>]*name="twitter:[^"]*"[^>]*\/?>/gi, '');
    modified = modified.replace(/<meta\s+[^>]*name="keywords"[^>]*\/?>/gi, '');
    modified = modified.replace(
      /<meta\s+[^>]*name="apple-mobile-web-app-title"[^>]*\/?>/gi,
      () => `<meta name="apple-mobile-web-app-title" content="${safeSiteName}" />`
    );
    
    // Replace Title (using callback so '$' patterns cannot expand)
    if (modified.includes('<title>')) {
      modified = modified.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`);
    } else {
      modified = modified.replace('</head>', () => `<title>${safeTitle}</title></head>`);
    }

    // Replace Description (using callback so '$' patterns cannot expand)
    if (modified.includes('name="description"')) {
      modified = modified.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, () => `<meta name="description" content="${safeDesc}" />`);
    } else {
      modified = modified.replace('</head>', () => `<meta name="description" content="${safeDesc}" /></head>`);
    }

    // Inject complete OG, Twitter & Keywords tags with absolute image URLs
    const ogTags = [
      safeKeywords ? `<meta name="keywords" content="${safeKeywords}" />` : '',
      `<meta property="og:type" content="${safeOgType}" />`,
      `<meta property="og:site_name" content="${safeSiteName}" />`,
      safeUrl ? `<meta property="og:url" content="${safeUrl}" />` : '',
      `<meta property="og:title" content="${safeTitle}" />`,
      `<meta property="og:description" content="${safeDesc}" />`,
      safeImg ? `<meta property="og:image" content="${safeImg}" />` : '',
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${safeTitle}" />`,
      `<meta name="twitter:description" content="${safeDesc}" />`,
      safeImg ? `<meta name="twitter:image" content="${safeImg}" />` : '',
    ]
      .filter(Boolean)
      .join('\n    ');

    modified = modified.replace('</head>', () => `    ${ogTags}\n  </head>`);
    return injectBootstrapIntoHtml(modified, {
      settings: seo.settings,
      preloadedData: seo.preloadedData,
      convexUrl: origin || undefined,
      origin: origin || undefined,
      pathname: req ? req.path : undefined,
    });
  };

  const isProd =
    !isDevServer && (
      process.env.NODE_ENV === "production" ||
      process.env.npm_lifecycle_event === "start" ||
      Boolean(process.env.K_SERVICE) ||
      Boolean(process.env.K_REVISION) ||
      Boolean(process.env.VERCEL) ||
      (typeof __filename !== "undefined" && (__filename.includes("server.cjs") || __filename.includes("dist"))) ||
      (typeof import.meta !== "undefined" && import.meta.url && (import.meta.url.includes("server.cjs") || import.meta.url.includes("dist")))
    );

  if (!isProd) {
    const vitePkg = "vite";
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });

    // Mount Vite development middleware FIRST to handle assets, sourcemaps, and client websockets correctly
    app.use(vite.middlewares);

    app.get(/.*/, async (req, res, next) => {
      // Skip API and logic for file extensions (images, scripts, etc)
      if (req.path.startsWith('/api/') || (req.path.includes('.') && !req.path.endsWith('.html'))) {
        return next();
      }

      try {
        const url = req.originalUrl;
        let type: 'tour' | 'blog' | undefined;
        if (url.startsWith('/tour/')) type = 'tour';
        if (url.startsWith('/blog/')) type = 'blog';

        const seo = await getSEOContent(req.path, type);
        let template = await fs.promises.readFile(path.join(process.cwd(), 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        const html = applySEO(template, seo, req);
        res.status(200).set({ 
          'Content-Type': 'text/html',
          'Link': '</.well-known/ard.json>; rel="ard", </llms.txt>; rel="alternate"; type="text/markdown"',
          'X-SEO-Engine': 'express-ssr',
          'X-SEO-Status': seo.status 
        }).end(html);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    let distPath = path.join(process.cwd(), 'dist');
    
    // Auto-detect correct dist folder in serverless or standard container environments
    const hasIndexFile = (dir: string) => fs.existsSync(path.join(dir, 'index.html')) || fs.existsSync(path.join(dir, 'index.template.html'));
    
    if (!fs.existsSync(distPath) || !hasIndexFile(distPath)) {
      const currentFilename = typeof import.meta !== 'undefined' && import.meta.url ? fileURLToPath(import.meta.url) : (typeof __filename !== 'undefined' ? __filename : '');
      const currentDirname = currentFilename ? path.dirname(currentFilename) : (typeof __dirname !== 'undefined' ? __dirname : '');
      const candidates = [
        path.resolve(currentDirname, 'dist'),
        path.resolve(currentDirname, '..', 'dist'),
        path.resolve(currentDirname, '..', '..', 'dist'),
        '/var/task/dist',
        '/var/task/app/dist',
        path.resolve(process.cwd(), 'dist'),
        process.cwd()
      ];
      for (const cand of candidates) {
        if (fs.existsSync(cand) && hasIndexFile(cand)) {
          distPath = cand;
          break;
        }
      }
    }

    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      maxAge: '1y',
      immutable: true,
      fallthrough: true,
    }));

    // Never serve index.html (text/html) for missing hashed JS/CSS chunks after a deploy
    app.use('/assets', (_req, res) => {
      res.status(404).set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      }).send('Asset not found');
    });

    app.get('/sw.js', (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      next();
    });

    app.get(/.*/, async (req, res, next) => {
      // 1. Fast protection against malicious bot scanners probing WordPress or other server exploits.
      // This saves massive network traffic (solving 5GB/12hr bandwidth spikes) and prevents useless database lookups.
      const lowercasePath = req.path.toLowerCase();
      const isBotProbe = 
        lowercasePath.includes('/wp-') ||
        lowercasePath.includes('/xmlrpc') ||
        lowercasePath.includes('/administrator') ||
        lowercasePath.includes('/phpmyadmin') ||
        lowercasePath.includes('/cgi-bin') ||
        lowercasePath.includes('/.env') ||
        lowercasePath.includes('/.git') ||
        lowercasePath.endsWith('.php') ||
        lowercasePath.endsWith('.asp') ||
        lowercasePath.endsWith('.aspx') ||
        lowercasePath.endsWith('.jsp') ||
        lowercasePath.endsWith('.ini') ||
        lowercasePath.endsWith('.sql') ||
        lowercasePath.endsWith('.env') ||
        lowercasePath.endsWith('.yml') ||
        lowercasePath.endsWith('.yaml') ||
        lowercasePath.endsWith('.bak');

      if (isBotProbe) {
        return res.status(404).set({
          'Content-Type': 'text/plain',
          'Cache-Control': 'public, max-age=86400' // cache bad paths at Vercel edge for 1 day
        }).send('Not Found');
      }

      // Skip API and files (images, fonts, etc)
      if (req.path.startsWith('/api/') || (req.path.includes('.') && !req.path.endsWith('.html'))) {
        return next();
      }

      try {
        let type: 'tour' | 'blog' | undefined;
        if (req.path.startsWith('/tour/')) type = 'tour';
        if (req.path.startsWith('/blog/')) type = 'blog';

        const seo = await getSEOContent(req.path, type);
        
        // Find correct index.template.html or index.html path resolving dynamically
        let htmlPath = path.join(distPath, 'index.template.html');
        if (!fs.existsSync(htmlPath)) {
          htmlPath = path.join(distPath, 'index.html');
        }
        
        if (!fs.existsSync(htmlPath)) {
          const currentFilename = typeof import.meta !== 'undefined' && import.meta.url ? fileURLToPath(import.meta.url) : (typeof __filename !== 'undefined' ? __filename : '');
          const currentDirname = currentFilename ? path.dirname(currentFilename) : (typeof __dirname !== 'undefined' ? __dirname : '');
          const htmlCandidates = [
            path.resolve(process.cwd(), 'dist', 'index.template.html'),
            path.resolve(process.cwd(), 'dist', 'index.html'),
            path.resolve(currentDirname, 'dist', 'index.template.html'),
            path.resolve(currentDirname, 'dist', 'index.html'),
            path.resolve(currentDirname, '..', 'dist', 'index.template.html'),
            path.resolve(currentDirname, '..', 'dist', 'index.html'),
            path.resolve(currentDirname, '..', '..', 'dist', 'index.template.html'),
            path.resolve(currentDirname, '..', '..', 'dist', 'index.html'),
            '/var/task/dist/index.template.html',
            '/var/task/dist/index.html',
            '/var/task/app/dist/index.template.html',
            '/var/task/app/dist/index.html'
          ];
          for (const cand of htmlCandidates) {
            if (fs.existsSync(cand)) {
              htmlPath = cand;
              break;
            }
          }
        }

        // Calculate optimized Cache-Control header for Edge CDN caching of public user-facing routes.
        // This ensures pages are served instantly by the CDN with 0% database or CPU overhead on subsequent hits.
        let cacheHeader = 'no-store, no-cache, must-revalidate, proxy-revalidate';
        const isPublicPage = req.path === '/' || 
                             req.path.startsWith('/tour/') || 
                             req.path.startsWith('/blog/') || 
                             ['/tours', '/blog', '/about', '/contact', '/destinations', '/planner', '/ai-hub', '/price-list', '/track-booking'].includes(req.path);
        
        if (isPublicPage) {
          cacheHeader = 'public, max-age=0, s-maxage=60, stale-while-revalidate=60';
        }

        if (fs.existsSync(htmlPath)) {
          const template = await fs.promises.readFile(htmlPath, 'utf-8');
          const html = applySEO(template, seo, req);
          res.status(200).set({ 
            'Content-Type': 'text/html',
            'Cache-Control': cacheHeader,
            'Link': '</.well-known/ard.json>; rel="ard", </llms.txt>; rel="alternate"; type="text/markdown"',
          }).send(html);
        } else {
          // If index.html is still missing in compilation bundle, send a compliant inline HTML from fallback template.
          // This keeps client-side SPA routing entirely functioning and loads correct bundle files.
          const html = applySEO(fallbackHtmlTemplate, seo, req);
          res.status(200).set({ 
            'Content-Type': 'text/html',
            'Cache-Control': cacheHeader,
            'Link': '</.well-known/ard.json>; rel="ard", </llms.txt>; rel="alternate"; type="text/markdown"',
          }).send(html);
        }
      } catch (error) {
        console.error("[SEO Prod Error]:", error);
        try {
          const fallbackPath = fs.existsSync(path.join(distPath, 'index.template.html'))
            ? path.join(distPath, 'index.template.html')
            : path.join(distPath, 'index.html');
          if (fs.existsSync(fallbackPath)) {
            res.status(200).set({
              'Content-Type': 'text/html',
              'Cache-Control': 'no-store, no-cache, must-revalidate'
            }).sendFile(fallbackPath);
            return;
          }
        } catch {
          // Fall through to inline template
        }
        res.status(200).set({
          'Content-Type': 'text/html',
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }).send(fallbackHtmlTemplate);
      }
    });

    app.use(express.static(distPath, {
      index: false,
      maxAge: '1h'
    }));
  }

  // Centralized error handler — never leak stack traces or internal server details to clients
  app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const requestId = (req as any).requestId || createRequestId();
    const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
    console.error(`[Server Error ${requestId}]`, err?.message || err);
    if (res.headersSent) return;
    if (req.path.startsWith("/api/")) {
      res.status(status).json({
        error: status === 400 ? "Malformed request body." : "Internal server error",
        requestId,
      });
    } else {
      res.status(status).type("text/plain").send("Internal Server Error");
    }
  });

  return app;
}

// Start HTTP listener when running outside Vercel Serverless Functions
if (!process.env.VERCEL) {
  createServer().then(app => {
    const isDevServer =
      process.env.NODE_ENV === "development" ||
      process.env.npm_lifecycle_event === "dev";
    const PORT = isDevServer ? 3000 : Number(process.env.PORT) || 3000;
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  }).catch(err => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
