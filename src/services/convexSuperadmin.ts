import {
  isD1ServerConfigured,
  safeVerifyIdToken,
  type ConvexServerEnv,
} from './convexAdmin.ts';
import {
  d1AdminProvisionUser,
  d1BootstrapSuperadmin,
  d1HasAnySuperadmin,
} from './d1Engine.ts';

export type ManagedUserRole = 'superadmin' | 'admin' | 'supplier' | 'agent' | 'customer';

const ALLOWED_ROLES = new Set<ManagedUserRole>([
  'superadmin',
  'admin',
  'supplier',
  'agent',
  'customer',
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function hasConvexAdminAccess(overrideEnv?: ConvexServerEnv): boolean {
  return isD1ServerConfigured(overrideEnv);
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function validateEmail(email: string): boolean {
  return email.length > 3 && email.length <= 254 && EMAIL_REGEX.test(email);
}

export function validatePassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

export function timingSafeSecretMatch(provided: string, expected: string): boolean {
  const enc = new TextEncoder();
  const a = enc.encode(String(provided || ''));
  const b = enc.encode(String(expected || ''));
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hasAnySuperadminInConvex(overrideEnv?: ConvexServerEnv): Promise<boolean> {
  if (!isD1ServerConfigured(overrideEnv)) return false;
  return d1HasAnySuperadmin(overrideEnv);
}

export async function verifySuperAdmin(
  idToken?: string,
  overrideEnv?: ConvexServerEnv
): Promise<{
  isSuperAdmin: boolean;
  error?: string;
  decodedToken?: { uid: string; email: string; role?: string; admin?: boolean; isSuperAdmin?: boolean };
}> {
  if (!idToken) {
    return { isSuperAdmin: false, error: 'No authentication token provided.' };
  }
  try {
    const decoded = await safeVerifyIdToken(idToken, overrideEnv);
    if (decoded.isSuperAdmin || decoded.role === 'superadmin') {
      return { isSuperAdmin: true, decodedToken: decoded };
    }
    return {
      isSuperAdmin: false,
      error: 'Superadmin privileges are required for this action.',
    };
  } catch (err: any) {
    return {
      isSuperAdmin: false,
      error: `Token verification failed: ${err?.message || 'Invalid token'}`,
    };
  }
}

export interface ProvisionConvexUserInput {
  email: string;
  password?: string;
  displayName?: string;
  role: ManagedUserRole;
  status?: 'active' | 'pending' | 'suspended';
  companyName?: string;
  phoneNumber?: string;
  country?: string;
  commissionRate?: number;
  discountRate?: number;
  sessionToken?: string;
}

export async function bootstrapInitialSuperadminInConvex(
  input: { email: string; password: string; displayName?: string },
  overrideEnv?: ConvexServerEnv
) {
  if (!isD1ServerConfigured(overrideEnv)) {
    throw new Error('Cloudflare D1 database must be configured before creating a superadmin.');
  }

  const emailLower = normalizeEmail(input.email);
  if (!validateEmail(emailLower)) {
    throw new Error('Please provide a valid email address.');
  }
  const pwErr = validatePassword(input.password);
  if (pwErr) throw new Error(pwErr);

  return d1BootstrapSuperadmin(
    {
      email: emailLower,
      password: input.password,
      displayName: (input.displayName || '').trim() || 'Super Admin',
    },
    overrideEnv
  );
}

export async function provisionConvexUser(
  input: ProvisionConvexUserInput,
  overrideEnv?: ConvexServerEnv
) {
  if (!isD1ServerConfigured(overrideEnv)) {
    throw new Error('Cloudflare D1 database must be configured on the server.');
  }

  const emailLower = normalizeEmail(input.email);
  if (!validateEmail(emailLower)) {
    throw new Error('Please provide a valid email address.');
  }

  if (!ALLOWED_ROLES.has(input.role)) {
    throw new Error(`Invalid role "${String(input.role)}".`);
  }

  if (input.password) {
    const pwErr = validatePassword(input.password);
    if (pwErr) throw new Error(pwErr);
  }

  return d1AdminProvisionUser(
    {
      sessionToken: input.sessionToken,
      isServer: !input.sessionToken,
      email: emailLower,
      ...(input.password ? { password: input.password } : {}),
      displayName: (input.displayName || '').trim() || emailLower.split('@')[0],
      role: input.role,
      status: input.status || 'active',
      ...(input.companyName !== undefined ? { companyName: input.companyName } : {}),
      ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
      ...(input.country !== undefined ? { country: input.country } : {}),
      ...(input.commissionRate !== undefined ? { commissionRate: input.commissionRate } : {}),
      ...(input.discountRate !== undefined ? { discountRate: input.discountRate } : {}),
    },
    overrideEnv
  );
}
