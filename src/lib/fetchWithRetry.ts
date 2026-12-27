export interface FetchRetryOptions extends RequestInit {
  /** Number of retry attempts after the initial request (default: 3 -> 1s, 2s, 4s). */
  retries?: number;
  /** Base delay in ms for exponential backoff (default: 1000ms). */
  baseDelayMs?: number;
  /** Per-attempt timeout in ms (default: 12000ms). */
  timeoutMs?: number;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch wrapper with per-attempt timeout and exponential backoff (1s -> 2s -> 4s + jitter)
 * on transient network failures, 429 Too Many Requests, and 5xx server errors.
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const { retries = 3, baseDelayMs = 1000, timeoutMs = 12_000, signal, ...init } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(input, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);

      if (!isRetryableStatus(response.status) || attempt === retries) {
        return response;
      }

      const retryAfterHeader = response.headers.get('retry-after');
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 15_000)
        : baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 250);

      await sleep(delayMs);
    } catch (err) {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
      lastError = err;

      if (signal?.aborted || attempt === retries) {
        throw err;
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await sleep(delayMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Request failed after retries.');
}
