export const BUILTIN_SUPERADMIN_EMAILS = new Set<string>();

export function getEnvAdminEmail(): string {
  try {
    return normalizeEmail(process.env.ADMIN_EMAIL || "");
  } catch {
    return "";
  }
}

export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export function normalizeEmail(raw: string): string {
  return String(raw || "").trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ""));
  const bb = enc.encode(String(b || ""));
  if (ab.length !== bb.length || ab.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export function generateRandomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function generateUid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `usr_${generateRandomHex(16)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPassword(password: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const salt = existingSalt || generateRandomHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: hexToBytes(salt),
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return { hash: bytesToHex(new Uint8Array(derived)), salt };
}

export async function verifyPassword(password: string, storedHash: string, storedSalt: string): Promise<boolean> {
  if (!password || !storedHash || !storedSalt) return false;
  const { hash } = await hashPassword(password, storedSalt);
  return timingSafeEqualStr(hash, storedHash);
}

export function verifyServerSecret(provided?: string): boolean {
  const expected = (process.env.CONVEX_SERVER_SECRET || "").trim();
  if (!expected) return false;
  return timingSafeEqualStr((provided || "").trim(), expected);
}

export function extractIndexedFields(collection: string, data: Record<string, any> | null | undefined) {
  const d = data && typeof data === "object" ? data : {};
  const emailRaw = typeof d.email === "string" ? d.email.trim().toLowerCase() : undefined;
  const customerEmailRaw =
    d.customerData && typeof d.customerData.email === "string"
      ? d.customerData.email.trim().toLowerCase()
      : undefined;
  const codeRaw = typeof d.code === "string" ? d.code.trim().toUpperCase() : undefined;

  return {
    email: emailRaw || undefined,
    role: typeof d.role === "string" ? d.role : collection === "users" ? "customer" : undefined,
    status: typeof d.status === "string" ? d.status : undefined,
    slug: typeof d.slug === "string" ? d.slug : undefined,
    tourId: typeof d.tourId === "string" ? d.tourId : undefined,
    userId: typeof d.userId === "string" ? d.userId : undefined,
    supplierId: typeof d.supplierId === "string" ? d.supplierId : undefined,
    category: typeof d.category === "string" ? d.category : undefined,
    location: typeof d.location === "string" ? d.location : undefined,
    customerEmail: customerEmailRaw || undefined,
    code: codeRaw || undefined,
    chatId: typeof d.chatId === "string" ? d.chatId : undefined,
    isPublished: typeof d.isPublished === "boolean" ? d.isPublished : undefined,
  };
}

export interface VerifiedSessionInfo {
  userId: string;
  email: string;
  role: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isSupplier: boolean;
  emailVerified: boolean;
}

export async function resolveSessionUser(ctx: any, sessionToken?: string): Promise<VerifiedSessionInfo | null> {
  const token = (sessionToken || "").trim();
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const session = await ctx.db
    .query("authSessions")
    .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", tokenHash))
    .first();

  if (!session || session.expiresAt < Date.now()) {
    return null;
  }

  const account = await ctx.db
    .query("authAccounts")
    .withIndex("by_userId", (q: any) => q.eq("userId", session.userId))
    .first();

  if (!account) {
    return null;
  }

  const userDoc = await ctx.db
    .query("documents")
    .withIndex("by_collection_docId", (q: any) => q.eq("collection", "users").eq("docId", session.userId))
    .first();

  const status = String(account.status || userDoc?.data?.status || "active").toLowerCase();
  if (status === "suspended" || String(userDoc?.data?.status || "").toLowerCase() === "suspended") {
    return null;
  }

  const emailLower = normalizeEmail(account.email || session.email);
  // Authoritative role comes from authAccounts (writable only by server/auth mutations), never self-editable user docs
  const accountRole = String(account.role || session.role || "customer").toLowerCase();
  const envAdminEmail = getEnvAdminEmail();

  const isVerifiedAccount = account.emailVerified === true;

  let isSuperAdmin =
    accountRole === "superadmin" ||
    Boolean(account.isSuperAdmin) ||
    (isVerifiedAccount && emailLower !== "" && envAdminEmail !== "" && emailLower === envAdminEmail);
  let isAdmin = isSuperAdmin || accountRole === "admin";

  if (!isAdmin && isVerifiedAccount && emailLower) {
    const accessDoc = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) => q.eq("collection", "settings").eq("docId", "access"))
      .first();
    if (accessDoc?.data) {
      const superList: string[] = Array.isArray(accessDoc.data.superadminEmails)
        ? accessDoc.data.superadminEmails.map((e: any) => normalizeEmail(String(e)))
        : [];
      const adminList: string[] = Array.isArray(accessDoc.data.adminEmails)
        ? accessDoc.data.adminEmails.map((e: any) => normalizeEmail(String(e)))
        : [];
      if (superList.includes(emailLower)) {
        isSuperAdmin = true;
        isAdmin = true;
      } else if (adminList.includes(emailLower)) {
        isAdmin = true;
      }
    }
  }

  const effectiveRole = isSuperAdmin ? "superadmin" : isAdmin ? "admin" : accountRole;
  const isSupplier = effectiveRole === "supplier";

  return {
    userId: session.userId,
    email: emailLower,
    role: effectiveRole,
    isAdmin,
    isSuperAdmin,
    isSupplier,
    emailVerified: isVerifiedAccount,
  };
}
