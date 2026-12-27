---
name: clean-architecture-production
description: >-
  Clean code, modular full-stack architecture, white-label multi-tenant
  configuration, and Cloudflare Worker + Convex + R2 production readiness
  guidelines.
---

# Clean Architecture & Production Readiness Skill

## 1. Modular Layered Architecture
Keep clear separation of concerns across the stack:
- **`src/lib/` (Core Domain & Contexts)**:
  - `brandDefaults.ts`: Single source of truth for white-label fallback constants (`DEFAULT_BRAND_NAME`, `DEFAULT_BRAND_EMAIL`, `DEFAULT_BRAND_DOMAIN`).
  - `SettingsContext.tsx`: Reactive site configuration and company profile state synced with Convex `settings/general`.
  - `convexDb.ts` & `convexAuth.ts`: Isomorphic database and authentication client adapters.
  - `r2Media.ts`: Media URL normalization and client-side upload helper.
- **`src/services/` (Server & Edge Business Logic)**:
  - `convexAdmin.ts` & `convexSuperadmin.ts`: Server/Worker-verified database and RBAC operations.
  - `r2Storage.ts` & `r2MigrationService.ts`: Cloudflare R2 object storage and batch image migration/URL rewrite engine.
  - `emailHandler.ts` & `emailTemplates.ts`: Transactional email rendering and multi-provider dispatch.
- **`src/components/` & `src/pages/` (Presentation Layer)**:
  - Keep UI components declarative and brand-agnostic—always read `settings?.siteName || DEFAULT_BRAND_NAME` and `settings?.supportEmail || DEFAULT_BRAND_EMAIL`.
- **`cloudflare/worker.ts` & `server.ts` (Edge & Node Runtime Entry Points)**:
  - Mirror critical `/api/*` routes across both Cloudflare Workers (production edge) and Express (`server.ts` local preview) so behavior is identical in dev and production.

## 2. White-Label & Multi-Install Discipline
- Never hardcode tenant-specific brand names, emails, phone numbers, or domains inside UI components, PDF generators, or email templates.
- Every new installation must work out of the box by editing only **Admin → Settings → General** and **Admin → Settings → Communication**.
- Preserve backward-compatible storage keys (such as R2 bucket object keys and session cookie names) so existing deployments never lose media or active sessions during upgrades.

## 3. Edge Performance & Resilience
- **Bounded Timeouts**: Wrap SSR/edge SEO database lookups in fast timeouts so HTML delivery never blocks if a backend query is slow.
- **Immutable Media Caching**: Serve R2 media under `/api/media/*` with `Cache-Control: public, max-age=31536000, immutable` and `ETag` support.
- **Batched Mutations**: When migrating or rewriting large datasets (such as R2 image imports), process items in bounded batches and scope database rewrites to affected collections.

## 4. Pre-Release Production Checklist
1. `tsc --noEmit` (`npm run lint`) passes with zero TypeScript errors.
2. `npm run build` succeeds and bundles cleanly.
3. No secrets or private keys are exposed in client-bundled `VITE_*` variables or committed files.
4. All state-changing `/api/admin/*` routes enforce `verifyAdmin` / `verifySuperAdmin` and origin validation.
