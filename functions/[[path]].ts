/**
 * Cloudflare Pages Functions catch-all entry point (`functions/[[path]].ts`).
 * Delegates all incoming HTTP requests directly to the unified Cloudflare Worker + D1 handler,
 * so the exact same codebase deploys seamlessly to BOTH Cloudflare Workers and Cloudflare Pages.
 */

import worker, { type WorkerEnv } from '../cloudflare/worker';

interface PagesFunctionContext {
  request: Request;
  env: WorkerEnv & {
    ASSETS?: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    };
  };
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
  passThroughOnException?: () => void;
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const envWithAssets: WorkerEnv = {
    ...context.env,
    ASSETS: context.env.ASSETS || {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(String(input), init);
        return context.next(req);
      },
    },
  };

  return worker.fetch(context.request, envWithAssets, {
    waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
  });
}
