/**
 * Cloudflare Workers + D1 Authentication Client Adapter
 * Manages HttpOnly cookie sessions via same-origin `/api/auth/*` endpoints
 * and preserves the application's Auth interface (`auth`, `onAuthStateChanged`,
 * `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signOut`, `updateProfile`).
 */

export interface AppUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  role?: string;
  providerData: Array<{ providerId: string; email: string | null }>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

export type User = AppUser;

/**
 * Short-lived in-memory token (10-minute TTL, never persisted to localStorage).
 * The long-lived 14-day session stays strictly inside the HttpOnly cookie.
 */
let activeSessionToken: string | null = null;
let tokenRefreshTimer: ReturnType<typeof setInterval> | null = null;
let tokenMintBlockedUntil = 0;

const SHORT_LIVED_REFRESH_MS = 8 * 60 * 1000;
const TOKEN_MINT_RETRY_BACKOFF_MS = 60 * 1000;

export function getActiveSessionToken(): string {
  return activeSessionToken || '';
}

function stopTokenRefreshTimer(): void {
  if (tokenRefreshTimer) {
    clearInterval(tokenRefreshTimer);
    tokenRefreshTimer = null;
  }
}

async function requestShortLivedSessionToken(signal?: AbortSignal): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (Date.now() < tokenMintBlockedUntil) return null;
  try {
    const res = await fetch('/api/auth/convex-token', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: '{}',
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 503) {
        tokenMintBlockedUntil = Date.now() + TOKEN_MINT_RETRY_BACKOFF_MS;
      }
      return null;
    }
    tokenMintBlockedUntil = 0;
    const data: any = await res.json().catch(() => null);
    return typeof data?.token === 'string' && data.token ? data.token : null;
  } catch {
    return null;
  }
}

function startTokenRefreshTimer(): void {
  if (typeof window === 'undefined') return;
  stopTokenRefreshTimer();
  tokenRefreshTimer = setInterval(() => {
    if (!auth.currentUser) {
      stopTokenRefreshTimer();
      return;
    }
    void requestShortLivedSessionToken().then((fresh) => {
      if (fresh && auth.currentUser) {
        activeSessionToken = fresh;
      }
    });
  }, SHORT_LIVED_REFRESH_MS);
}

function mapAppUser(
  raw: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    photoURL?: string | null;
    role?: string;
    emailVerified?: boolean;
  } | null
): AppUser | null {
  if (!raw || !raw.uid) return null;
  return {
    uid: raw.uid,
    id: raw.uid,
    email: raw.email || null,
    displayName: raw.displayName || null,
    photoURL: raw.photoURL || null,
    emailVerified: Boolean(raw.emailVerified ?? false),
    isAnonymous: false,
    tenantId: null,
    role: raw.role,
    providerData: [{ providerId: 'password', email: raw.email || null }],
    getIdToken: async (forceRefresh?: boolean) => {
      if (forceRefresh || !activeSessionToken) {
        const fresh = await requestShortLivedSessionToken();
        if (fresh) {
          activeSessionToken = fresh;
        }
      }
      return activeSessionToken || '';
    },
  };
}

async function clearSessionCookie(token?: string | null): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(token ? { token } : {}),
    });
  } catch {
    // Non-fatal during sign-out cleanup
  }
}

class D1AuthAdapter {
  public currentUser: AppUser | null = null;
  private listeners = new Set<(user: AppUser | null) => void>();
  private initialized = false;
  private sessionManuallyMutated = false;

  constructor() {
    if (typeof window === 'undefined') {
      this.initialized = true;
      return;
    }
    void this.hydrateFromHttpOnlyCookie();
  }

  private async hydrateFromHttpOnlyCookie() {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const res = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (res.ok && !this.sessionManuallyMutated) {
        const data: any = await res.json().catch(() => null);
        if (data?.authenticated && data?.user?.uid) {
          const shortToken =
            typeof data?.token === 'string' && data.token
              ? data.token
              : await requestShortLivedSessionToken(controller?.signal);
          if (!this.sessionManuallyMutated) {
            activeSessionToken = shortToken;
            this.currentUser = mapAppUser(data.user);
            if (shortToken) {
              startTokenRefreshTimer();
            }
          }
        }
      }
    } catch {
      // Ignore network errors / timeout; proceed as signed-out guest
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (!this.initialized) {
        this.initialized = true;
        this.emit();
      }
    }
  }

  public setSession(
    token: string | null,
    userPayload: {
      uid: string;
      email?: string | null;
      displayName?: string | null;
      photoURL?: string | null;
      role?: string;
      emailVerified?: boolean;
    } | null
  ) {
    this.sessionManuallyMutated = true;
    activeSessionToken = token;
    this.currentUser = mapAppUser(userPayload);
    if (userPayload?.uid) {
      startTokenRefreshTimer();
    } else {
      stopTokenRefreshTimer();
    }
    this.initialized = true;
    this.emit();
  }

  private emit() {
    this.listeners.forEach((cb) => {
      try {
        cb(this.currentUser);
      } catch {
        // ignore listener errors
      }
    });
  }

  subscribe(cb: (user: AppUser | null) => void): () => void {
    this.listeners.add(cb);
    if (this.initialized) {
      cb(this.currentUser);
    }
    return () => {
      this.listeners.delete(cb);
    };
  }

  onAuthStateChanged(cb: (user: AppUser | null) => void): () => void {
    return this.subscribe(cb);
  }
}

export const auth = new D1AuthAdapter();

export class GoogleAuthProvider {
  public readonly providerId = 'google';
}

export function onAuthStateChanged(
  authInstance: D1AuthAdapter,
  callback: (user: AppUser | null) => void
): () => void {
  return authInstance.subscribe(callback);
}

export async function signInWithEmailAndPassword(
  _auth: D1AuthAdapter,
  email: string,
  password: string
): Promise<{ user: AppUser }> {
  const res = await fetch('/api/auth/signin', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      email: email.trim(),
      password,
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.user?.uid) {
    throw new Error(data?.error || 'Invalid email or password.');
  }

  const mapped = mapAppUser(data.user);
  if (!mapped) {
    throw new Error('Sign in failed: no user session returned.');
  }

  tokenMintBlockedUntil = 0;
  auth.setSession(typeof data.token === 'string' ? data.token : null, data.user);
  return { user: mapped };
}

export async function createUserWithEmailAndPassword(
  _auth: D1AuthAdapter,
  email: string,
  password: string,
  displayName?: string
): Promise<{ user: AppUser; needsEmailConfirmation?: boolean }> {
  const res = await fetch('/api/auth/signup', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      email: email.trim(),
      password,
      ...(displayName ? { displayName: displayName.trim() } : {}),
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.user?.uid) {
    throw new Error(data?.error || 'Account creation failed. Please try again.');
  }

  const mapped = mapAppUser(data.user);
  if (!mapped) {
    throw new Error('Account creation failed. Please try again.');
  }

  tokenMintBlockedUntil = 0;
  auth.setSession(typeof data.token === 'string' ? data.token : null, data.user);
  return {
    user: mapped,
    needsEmailConfirmation: false,
  };
}

export async function signInWithPopup(
  _auth: D1AuthAdapter,
  _provider: GoogleAuthProvider
): Promise<{ user: AppUser | null; redirected?: boolean }> {
  throw new Error('Use email & password sign-in.');
}

export async function signOut(_auth: D1AuthAdapter): Promise<void> {
  const token = activeSessionToken;
  stopTokenRefreshTimer();
  auth.setSession(null, null);
  if (typeof window !== 'undefined') {
    try {
      for (const storage of [window.localStorage, window.sessionStorage]) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith('balitrava_profile_')) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => storage.removeItem(k));
      }
    } catch {
      // ignore storage cleanup errors
    }
  }
  await clearSessionCookie(token);
}

export async function sendPasswordResetEmail(
  _auth: D1AuthAdapter,
  _email: string
): Promise<void> {
  throw new Error(
    'Password resets are handled by your Superadmin in the Admin Users panel or via the CLI tool.'
  );
}

export async function updateProfile(
  user: AppUser,
  profile: { displayName?: string | null; photoURL?: string | null }
): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (activeSessionToken) {
    headers.Authorization = `Bearer ${activeSessionToken}`;
  }

  const res = await fetch('/api/auth/update-profile', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      ...(profile.displayName !== undefined ? { displayName: profile.displayName || '' } : {}),
      ...(profile.photoURL !== undefined ? { photoURL: profile.photoURL || '' } : {}),
    }),
  });

  if (!res.ok) {
    const data: any = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Failed to update profile.');
  }

  if (profile.displayName !== undefined) user.displayName = profile.displayName;
  if (profile.photoURL !== undefined) user.photoURL = profile.photoURL;
  if (auth.currentUser && auth.currentUser.uid === user.uid) {
    auth.setSession(activeSessionToken, {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      photoURL: user.photoURL,
      role: user.role,
      emailVerified: user.emailVerified,
    });
  }
}
