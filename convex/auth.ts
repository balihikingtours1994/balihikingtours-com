import { mutationGeneric, queryGeneric } from "convex/server";
import { v } from "convex/values";
import {
  BUILTIN_SUPERADMIN_EMAILS,
  SESSION_TTL_MS,
  extractIndexedFields,
  generateRandomHex,
  generateUid,
  getEnvAdminEmail,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  resolveSessionUser,
  sha256Hex,
  verifyPassword,
  verifyServerSecret,
} from "./lib/security";

const ALLOWED_ROLES = new Set(["superadmin", "admin", "supplier", "agent", "customer"]);
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

async function syncAccessRegistry(ctx: any, emailLower: string, role: string) {
  if (role !== "superadmin" && role !== "admin") return;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const existing = await ctx.db
    .query("documents")
    .withIndex("by_collection_docId", (q: any) => q.eq("collection", "settings").eq("docId", "access"))
    .first();

  const existingData = existing?.data || {};
  const superSet = new Set<string>(
    [
      ...BUILTIN_SUPERADMIN_EMAILS,
      ...(Array.isArray(existingData.superadminEmails) ? existingData.superadminEmails : []),
    ]
      .map((e) => normalizeEmail(String(e)))
      .filter(Boolean)
  );
  const adminSet = new Set<string>(
    (Array.isArray(existingData.adminEmails) ? existingData.adminEmails : [])
      .map((e: any) => normalizeEmail(String(e)))
      .filter(Boolean)
  );

  if (role === "superadmin") {
    superSet.add(emailLower);
    adminSet.delete(emailLower);
  } else {
    adminSet.add(emailLower);
  }

  const nextData = {
    ...existingData,
    superadminEmails: Array.from(superSet),
    adminEmails: Array.from(adminSet),
    updatedAt: nowIso,
  };

  if (existing) {
    await ctx.db.patch(existing._id, {
      data: nextData,
      updatedAt: now,
    });
  } else {
    await ctx.db.insert("documents", {
      collection: "settings",
      docId: "access",
      data: nextData,
      createdAt: now,
      updatedAt: now,
    });
  }
}

async function createSessionForAccount(ctx: any, userId: string, email: string, role: string) {
  const rawToken = generateRandomHex(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  await ctx.db.insert("authSessions", {
    tokenHash,
    userId,
    email,
    role,
    expiresAt: now + SESSION_TTL_MS,
    createdAt: now,
  });
  return rawToken;
}

async function hasAnySuperadmin(ctx: any): Promise<boolean> {
  const authSuper = await ctx.db
    .query("authAccounts")
    .withIndex("by_role", (q: any) => q.eq("role", "superadmin"))
    .first();
  if (authSuper) return true;

  const docSuper = await ctx.db
    .query("documents")
    .withIndex("by_collection_role", (q: any) => q.eq("collection", "users").eq("role", "superadmin"))
    .first();
  return Boolean(docSuper);
}

/**
 * Checks whether first-time superadmin bootstrap is still open.
 */
export const bootstrapStatus = queryGeneric({
  args: {},
  handler: async (ctx) => {
    const exists = await hasAnySuperadmin(ctx);
    return {
      needsBootstrap: !exists,
    };
  },
});

/**
 * One-time initial Superadmin bootstrap. Permanently locks as soon as any superadmin exists.
 */
export const bootstrapSuperadmin = mutationGeneric({
  args: {
    email: v.string(),
    password: v.string(),
    displayName: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!verifyServerSecret(args.serverSecret)) {
      throw new Error("Unauthorized: Server secret is required to bootstrap a superadmin account.");
    }

    const exists = await hasAnySuperadmin(ctx);
    if (exists) {
      throw new Error("Initial superadmin setup is locked because a superadmin account already exists.");
    }

    const emailLower = normalizeEmail(args.email);
    if (!isValidEmail(emailLower)) {
      throw new Error("Please provide a valid email address.");
    }
    if (!args.password || args.password.length < 8 || args.password.length > 128) {
      throw new Error("Password must be between 8 and 128 characters.");
    }

    const displayName = (args.displayName || "").trim().slice(0, 120) || "Super Admin";
    const { hash, salt } = await hashPassword(args.password);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    const existingAccount = await ctx.db
      .query("authAccounts")
      .withIndex("by_email", (q: any) => q.eq("email", emailLower))
      .first();

    let userId: string;
    if (existingAccount) {
      userId = existingAccount.userId;
      await ctx.db.patch(existingAccount._id, {
        passwordHash: hash,
        passwordSalt: salt,
        displayName,
        role: "superadmin",
        isSuperAdmin: true,
        status: "active",
        emailVerified: true,
        updatedAt: now,
      });
    } else {
      userId = generateUid();
      await ctx.db.insert("authAccounts", {
        userId,
        email: emailLower,
        passwordHash: hash,
        passwordSalt: salt,
        displayName,
        photoURL: "",
        role: "superadmin",
        isSuperAdmin: true,
        status: "active",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    const userPayload = {
      uid: userId,
      email: emailLower,
      displayName,
      photoURL: "",
      role: "superadmin",
      isSuperAdmin: true,
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const existingDoc = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) => q.eq("collection", "users").eq("docId", userId))
      .first();
    if (existingDoc) {
      await ctx.db.patch(existingDoc._id, {
        data: { ...existingDoc.data, ...userPayload },
        ...extractIndexedFields("users", userPayload),
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("documents", {
        collection: "users",
        docId: userId,
        data: userPayload,
        ...extractIndexedFields("users", userPayload),
        createdAt: now,
        updatedAt: now,
      });
    }

    await syncAccessRegistry(ctx, emailLower, "superadmin");
    const token = await createSessionForAccount(ctx, userId, emailLower, "superadmin");

    return {
      token,
      user: {
        uid: userId,
        email: emailLower,
        displayName,
        photoURL: null,
        role: "superadmin",
        emailVerified: true,
      },
    };
  },
});

/**
 * Email + Password Sign Up (creates customer or merges pre-assigned partner/admin email).
 */
export const signUp = mutationGeneric({
  args: {
    email: v.string(),
    password: v.string(),
    displayName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const emailLower = normalizeEmail(args.email);
    if (!isValidEmail(emailLower)) {
      throw new Error("Please enter a valid email address.");
    }
    if (!args.password || args.password.length < 8 || args.password.length > 128) {
      throw new Error("Password must be between 8 and 128 characters.");
    }

    const existingAccount = await ctx.db
      .query("authAccounts")
      .withIndex("by_email", (q: any) => q.eq("email", emailLower))
      .first();
    if (existingAccount) {
      throw new Error("An account with this email already exists. Please sign in instead.");
    }

    const displayName = (args.displayName || "").trim().slice(0, 120) || emailLower.split("@")[0];
    const { hash, salt } = await hashPassword(args.password);
    const userId = generateUid();
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    // Public self-registration ALWAYS creates a standard customer account.
    // Elevated roles (admin, superadmin, supplier, agent) must be provisioned explicitly via adminProvisionUser.
    const assignedRole = "customer";
    const isSuperAdmin = false;

    await ctx.db.insert("authAccounts", {
      userId,
      email: emailLower,
      passwordHash: hash,
      passwordSalt: salt,
      displayName,
      photoURL: "",
      role: assignedRole,
      isSuperAdmin,
      status: "active",
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    });

    const userPayload = {
      uid: userId,
      email: emailLower,
      displayName,
      photoURL: "",
      role: assignedRole,
      isSuperAdmin,
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await ctx.db.insert("documents", {
      collection: "users",
      docId: userId,
      data: userPayload,
      ...extractIndexedFields("users", userPayload),
      createdAt: now,
      updatedAt: now,
    });

    const token = await createSessionForAccount(ctx, userId, emailLower, assignedRole);

    return {
      token,
      user: {
        uid: userId,
        email: emailLower,
        displayName,
        photoURL: userPayload.photoURL || null,
        role: assignedRole,
        emailVerified: false,
      },
    };
  },
});

/**
 * Email + Password Sign In with brute-force lockout protection.
 */
export const signIn = mutationGeneric({
  args: {
    email: v.string(),
    password: v.string(),
  },
  handler: async (ctx, args) => {
    const emailLower = normalizeEmail(args.email);
    if (!isValidEmail(emailLower)) {
      throw new Error("Invalid email or password.");
    }

    const now = Date.now();
    const attemptRow = await ctx.db
      .query("authLoginAttempts")
      .withIndex("by_email", (q: any) => q.eq("email", emailLower))
      .first();

    if (attemptRow?.lockedUntil && attemptRow.lockedUntil > now) {
      const remainingMins = Math.max(1, Math.ceil((attemptRow.lockedUntil - now) / 60_000));
      throw new Error(
        `Too many failed sign-in attempts. Please wait ${remainingMins} minute${remainingMins === 1 ? "" : "s"} and try again.`
      );
    }

    const recordFailure = async () => {
      if (!attemptRow) {
        await ctx.db.insert("authLoginAttempts", {
          email: emailLower,
          failedCount: 1,
          windowStart: now,
          updatedAt: now,
        });
        return;
      }
      const withinWindow = now - attemptRow.windowStart <= LOGIN_WINDOW_MS;
      const nextCount = withinWindow ? attemptRow.failedCount + 1 : 1;
      const nextWindowStart = withinWindow ? attemptRow.windowStart : now;
      const lockedUntil = nextCount >= LOGIN_MAX_FAILED_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : undefined;
      await ctx.db.patch(attemptRow._id, {
        failedCount: nextCount,
        windowStart: nextWindowStart,
        lockedUntil,
        updatedAt: now,
      });
    };

    const account = await ctx.db
      .query("authAccounts")
      .withIndex("by_email", (q: any) => q.eq("email", emailLower))
      .first();

    if (!account) {
      // Constant-time PBKDF2 dummy work to prevent account-existence timing oracle
      await hashPassword(args.password || "dummy-password", "00000000000000000000000000000000");
      await recordFailure();
      throw new Error("Invalid email or password.");
    }

    const valid = await verifyPassword(args.password, account.passwordHash, account.passwordSalt);
    if (!valid) {
      await recordFailure();
      throw new Error("Invalid email or password.");
    }

    if (account.status === "suspended") {
      throw new Error("This account has been suspended. Please contact support.");
    }

    // Clear failed login counter after successful sign-in
    if (attemptRow) {
      await ctx.db.delete(attemptRow._id);
    }

    const userDoc = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) => q.eq("collection", "users").eq("docId", account.userId))
      .first();

    const effectiveRole = userDoc?.data?.role || account.role || "customer";
    const token = await createSessionForAccount(ctx, account.userId, emailLower, effectiveRole);

    return {
      token,
      user: {
        uid: account.userId,
        email: emailLower,
        displayName: userDoc?.data?.displayName || account.displayName || null,
        photoURL: userDoc?.data?.photoURL || account.photoURL || null,
        role: effectiveRole,
        emailVerified: account.emailVerified,
      },
    };
  },
});

/**
 * Verifies a bearer session token and returns the current user identity and resolved role.
 */
export const verifySession = queryGeneric({
  args: {
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveSessionUser(ctx, args.sessionToken);
    if (!resolved) return null;

    const account = await ctx.db
      .query("authAccounts")
      .withIndex("by_userId", (q: any) => q.eq("userId", resolved.userId))
      .first();

    const userDoc = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) => q.eq("collection", "users").eq("docId", resolved.userId))
      .first();

    return {
      uid: resolved.userId,
      email: resolved.email,
      displayName: userDoc?.data?.displayName || account?.displayName || null,
      photoURL: userDoc?.data?.photoURL || account?.photoURL || null,
      role: resolved.role,
      isAdmin: resolved.isAdmin,
      isSuperAdmin: resolved.isSuperAdmin,
      emailVerified: Boolean(account?.emailVerified ?? true),
    };
  },
});

/**
 * Signs out a session by deleting its hashed session token.
 */
export const signOut = mutationGeneric({
  args: {
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const token = (args.sessionToken || "").trim();
    if (!token) return { ok: true };
    const tokenHash = await sha256Hex(token);
    const session = await ctx.db
      .query("authSessions")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", tokenHash))
      .first();
    if (session) {
      const uid = session.userId;
      await ctx.db.delete(session._id);
      // Also revoke any short-lived browser access tokens issued for this user
      const userSessions = await ctx.db
        .query("authSessions")
        .withIndex("by_userId", (q: any) => q.eq("userId", uid))
        .collect();
      for (const s of userSessions) {
        if (s.expiresAt - s.createdAt <= 15 * 60 * 1000) {
          await ctx.db.delete(s._id);
        }
      }
    }
    return { ok: true };
  },
});

/**
 * Mints a short-lived (10-minute) scoped browser token for direct Convex queries/subscriptions
 * from a server-verified HttpOnly session cookie, keeping the 14-day session cookie strictly HttpOnly.
 */
export const mintShortLivedToken = mutationGeneric({
  args: {
    sessionToken: v.string(),
    serverSecret: v.string(),
  },
  handler: async (ctx, args) => {
    if (!verifyServerSecret(args.serverSecret)) {
      return {
        ok: false,
        errorCode: "SERVER_SECRET_MISMATCH",
      };
    }
    const resolved = await resolveSessionUser(ctx, args.sessionToken);
    if (!resolved) {
      return {
        ok: false,
        errorCode: "INVALID_SESSION",
      };
    }

    const now = Date.now();
    const shortTtlMs = 10 * 60 * 1000; // 10 minutes

    // Prune expired short-lived sessions for this user to keep authSessions compact
    const userSessions = await ctx.db
      .query("authSessions")
      .withIndex("by_userId", (q: any) => q.eq("userId", resolved.userId))
      .collect();
    for (const s of userSessions) {
      if (s.expiresAt < now) {
        await ctx.db.delete(s._id);
      }
    }

    const rawToken = generateRandomHex(32);
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = now + shortTtlMs;
    await ctx.db.insert("authSessions", {
      tokenHash,
      userId: resolved.userId,
      email: resolved.email,
      role: resolved.role,
      expiresAt,
      createdAt: now,
    });

    return {
      ok: true,
      token: rawToken,
      expiresAt,
    };
  },
});

/**
 * Updates the currently signed-in user's display name or avatar URL.
 */
export const updateProfile = mutationGeneric({
  args: {
    sessionToken: v.string(),
    displayName: v.optional(v.string()),
    photoURL: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const resolved = await resolveSessionUser(ctx, args.sessionToken);
    if (!resolved) {
      throw new Error("Authentication required.");
    }

    const now = Date.now();
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("by_userId", (q: any) => q.eq("userId", resolved.userId))
      .first();

    if (account) {
      await ctx.db.patch(account._id, {
        ...(args.displayName !== undefined ? { displayName: args.displayName.trim().slice(0, 120) } : {}),
        ...(args.photoURL !== undefined ? { photoURL: args.photoURL.trim().slice(0, 2000) } : {}),
        updatedAt: now,
      });
    }

    const userDoc = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) => q.eq("collection", "users").eq("docId", resolved.userId))
      .first();

    if (userDoc) {
      const nextData = {
        ...userDoc.data,
        ...(args.displayName !== undefined ? { displayName: args.displayName.trim().slice(0, 120) } : {}),
        ...(args.photoURL !== undefined ? { photoURL: args.photoURL.trim().slice(0, 2000) } : {}),
        updatedAt: new Date(now).toISOString(),
      };
      await ctx.db.patch(userDoc._id, {
        data: nextData,
        ...extractIndexedFields("users", nextData),
        updatedAt: now,
      });
    }

    return { ok: true };
  },
});

/**
 * Admin/Superadmin or trusted Server/CLI user provisioning.
 */
export const adminProvisionUser = mutationGeneric({
  args: {
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
    email: v.string(),
    password: v.optional(v.string()),
    displayName: v.string(),
    role: v.string(),
    status: v.optional(v.string()),
    companyName: v.optional(v.string()),
    phoneNumber: v.optional(v.string()),
    country: v.optional(v.string()),
    commissionRate: v.optional(v.number()),
    discountRate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const role = args.role.trim().toLowerCase();
    if (!ALLOWED_ROLES.has(role)) {
      throw new Error(`Invalid role "${role}".`);
    }

    const isServer = verifyServerSecret(args.serverSecret);
    let caller: Awaited<ReturnType<typeof resolveSessionUser>> = null;
    if (!isServer) {
      caller = await resolveSessionUser(ctx, args.sessionToken);
      if (!caller || !caller.isAdmin) {
        throw new Error("Unauthorized: Admin access required.");
      }
      if (role === "superadmin" && !caller.isSuperAdmin) {
        throw new Error("Unauthorized: Only a Superadmin can create or promote Superadmin accounts.");
      }
    }

    const emailLower = normalizeEmail(args.email);
    if (!isValidEmail(emailLower)) {
      throw new Error("Please provide a valid email address.");
    }

    const displayName = args.displayName.trim().slice(0, 120) || emailLower.split("@")[0];
    const status = args.status === "pending" || args.status === "suspended" ? args.status : "active";
    const password = (args.password || "").trim();
    if (password && (password.length < 8 || password.length > 128)) {
      throw new Error("Password must be between 8 and 128 characters.");
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    const existingAccount = await ctx.db
      .query("authAccounts")
      .withIndex("by_email", (q: any) => q.eq("email", emailLower))
      .first();

    // Prevent regular admins from demoting, suspending, or resetting the password of a Superadmin account
    if (
      !isServer &&
      existingAccount &&
      (existingAccount.role === "superadmin" || existingAccount.isSuperAdmin === true) &&
      !caller?.isSuperAdmin
    ) {
      throw new Error("Unauthorized: Only a Superadmin can modify an existing Superadmin account.");
    }

    let userId: string;
    let createdAuthUser = false;
    let updatedExistingAuthUser = false;

    if (existingAccount) {
      userId = existingAccount.userId;
      const shouldRevokeSessions =
        Boolean(password) ||
        existingAccount.role !== role ||
        existingAccount.status !== status;

      const patch: Record<string, any> = {
        displayName,
        role,
        isSuperAdmin: role === "superadmin",
        status,
        emailVerified: true,
        updatedAt: now,
      };
      if (password) {
        const { hash, salt } = await hashPassword(password);
        patch.passwordHash = hash;
        patch.passwordSalt = salt;
      }
      await ctx.db.patch(existingAccount._id, patch);

      if (shouldRevokeSessions) {
        const activeSessions = await ctx.db
          .query("authSessions")
          .withIndex("by_userId", (q: any) => q.eq("userId", userId))
          .collect();
        for (const sess of activeSessions) {
          await ctx.db.delete(sess._id);
        }
      }
      updatedExistingAuthUser = true;
    } else {
      if (!password) {
        throw new Error("A password (minimum 8 characters) is required when creating a new Convex user account.");
      }
      const { hash, salt } = await hashPassword(password);
      userId = generateUid();
      await ctx.db.insert("authAccounts", {
        userId,
        email: emailLower,
        passwordHash: hash,
        passwordSalt: salt,
        displayName,
        photoURL: "",
        role,
        isSuperAdmin: role === "superadmin",
        status,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      createdAuthUser = true;
    }

    const existingDoc = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) => q.eq("collection", "users").eq("docId", userId))
      .first();

    const existingProfile = existingDoc?.data || {};
    const nextProfile = {
      ...existingProfile,
      uid: userId,
      email: emailLower,
      displayName,
      role,
      isSuperAdmin: role === "superadmin",
      status,
      companyName: args.companyName !== undefined ? args.companyName.trim().slice(0, 120) : existingProfile.companyName || "",
      phoneNumber: args.phoneNumber !== undefined ? args.phoneNumber.trim().slice(0, 40) : existingProfile.phoneNumber || "",
      country: args.country !== undefined ? args.country.trim().slice(0, 80) : existingProfile.country || "",
      commissionRate: role === "supplier" ? Number(args.commissionRate ?? existingProfile.commissionRate ?? 15) : Number(existingProfile.commissionRate ?? 0),
      discountRate: role === "agent" ? Number(args.discountRate ?? existingProfile.discountRate ?? 10) : Number(existingProfile.discountRate ?? 0),
      photoURL: existingProfile.photoURL || "",
      createdAt: existingProfile.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (existingDoc) {
      await ctx.db.patch(existingDoc._id, {
        data: nextProfile,
        ...extractIndexedFields("users", nextProfile),
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("documents", {
        collection: "users",
        docId: userId,
        data: nextProfile,
        ...extractIndexedFields("users", nextProfile),
        createdAt: now,
        updatedAt: now,
      });
    }

    // Remove temporary placeholder profiles for the same email
    const dupRows = await ctx.db
      .query("documents")
      .withIndex("by_collection_email", (q: any) => q.eq("collection", "users").eq("email", emailLower))
      .collect();
    for (const dup of dupRows) {
      if (dup.docId !== userId && (dup.docId.startsWith("u_") || dup.docId.startsWith("user_"))) {
        await ctx.db.delete(dup._id);
      }
    }

    if (role === "superadmin" || role === "admin") {
      await syncAccessRegistry(ctx, emailLower, role);
    }

    return {
      uid: userId,
      email: emailLower,
      displayName,
      role,
      status,
      createdAuthUser,
      updatedExistingAuthUser,
    };
  },
});
