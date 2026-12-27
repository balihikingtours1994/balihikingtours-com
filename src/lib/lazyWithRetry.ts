import React, { ComponentType } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'balitrava_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CHUNK_RELOAD_PARAM = '_r';

let activeReloadStartedAt = 0;

/**
 * Returns true if a chunk-recovery navigation is actively underway in this window,
 * so Suspense / ErrorBoundary can hold quietly instead of flashing an error card.
 */
export function isReloadInProgress(): boolean {
  return activeReloadStartedAt > 0 && Date.now() - activeReloadStartedAt < 8_000;
}

/**
 * Removes our one-time cache-busting `_r` query parameter after a recovery reload
 * so the browser address bar stays completely clean.
 */
export function cleanupChunkReloadParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has(CHUNK_RELOAD_PARAM)) {
      url.searchParams.delete(CHUNK_RELOAD_PARAM);
      const clean = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, '', clean);
    }
  } catch {
    // Ignore history API restrictions
  }
}

/**
 * Returns true if an error was caused by a failed dynamic JS/CSS chunk import
 * (e.g. after a new deployment invalidates old hashed filenames, a CDN serves HTML
 * for a removed chunk, or a transient network drop leaves an empty lazy module).
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name = typeof (error as any)?.name === 'string' ? (error as any).name : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof (error as any)?.message === 'string'
        ? (error as any).message
        : String(error);

  const combined = `${name} ${message}`.toLowerCase();
  return (
    combined.includes('chunkloaderror') ||
    combined.includes('loading chunk') ||
    combined.includes('loading css chunk') ||
    combined.includes('failed to fetch dynamically imported module') ||
    combined.includes('importing a module script failed') ||
    combined.includes('error loading dynamically imported module') ||
    combined.includes('dynamically imported module') ||
    combined.includes('failed to load module script') ||
    combined.includes('expected a javascript-or-wasm module script') ||
    combined.includes('strict mime type checking') ||
    combined.includes('unable to preload css') ||
    combined.includes('mime type of "text/html"') ||
    combined.includes("unexpected token '<'") ||
    combined.includes('dynamic module resolved empty') ||
    combined.includes("reading 'default'") ||
    combined.includes('reading "default"')
  );
}

/**
 * Forces a cache-busting navigation to the current URL so neither browser HTTP cache,
 * service worker cache, nor edge CDN can serve a stale index.html with old chunk hashes.
 */
export function forceFreshReload(): void {
  if (typeof window === 'undefined') return;
  activeReloadStartedAt = Date.now();

  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
        .catch(() => {});
    }
  } catch {
    // Ignore Cache Storage restrictions
  }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set(CHUNK_RELOAD_PARAM, String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

/**
 * Attempts a single safe cache-busting reload (with a cooldown guard so it can never loop)
 * so the browser fetches the latest index.html and matching asset hashes.
 * Returns true if a reload was initiated (or is already actively underway).
 */
export function triggerChunkRecoveryReload(): boolean {
  if (typeof window === 'undefined') return false;
  if (isReloadInProgress()) return true;

  try {
    const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastReload = lastReloadRaw ? Number(lastReloadRaw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastReload) && now - lastReload < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // sessionStorage unavailable (e.g. restricted iframe/private mode) — still allow one reload
  }

  forceFreshReload();
  return true;
}

/**
 * Drop-in replacement for React.lazy() that:
 * 1. Validates the resolved module actually contains a `default` export (preventing React's
 *    `Cannot read properties of undefined (reading 'default')` crash).
 * 2. Retries transient network import failures with short backoff.
 * 3. Automatically triggers a cache-busting reload once (loop-protected) when a deployment
 *    replaces old chunk hashes, preventing the "Couldn't load this page" screen.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const mod = await factory();
        if (!mod || typeof mod !== 'object' || !('default' in mod) || !mod.default) {
          throw new Error('ChunkLoadError: Dynamic module resolved empty');
        }
        return mod;
      } catch (err) {
        lastError = err;
        // If a reload was already kicked off (e.g. by vite:preloadError), don't burn retries
        if (isReloadInProgress()) {
          return await new Promise<{ default: T }>(() => {});
        }
        const isLastAttempt = attempt >= retries;
        if (!isLastAttempt) {
          const delayMs = 300 * Math.pow(2, attempt);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }

    if (isChunkLoadError(lastError) && triggerChunkRecoveryReload()) {
      // Hold suspense while the browser navigates/reloads so ErrorBoundary doesn't flash
      return await new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}
