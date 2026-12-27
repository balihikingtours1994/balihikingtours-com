---
name: vibe-code-cleanup
source: https://github.com/sickn33/agentic-awesome-skills/blob/main/skills/vibe-code-cleanup/SKILL.md
description: >-
  Production cleanup and hardening workflow for AI-generated ("vibe-coded")
  full-stack web applications. Enforces "Surgery, not demolition"—removing dead
  code, hardcoded prototype artifacts, and duplicated logic while preserving
  working routes, APIs, database schemas, and user sessions.
---

# Vibe Code Cleanup Skill

## Core Philosophy: "Surgery, Not Demolition"

### Never
- Rewrite working systems for purely cosmetic reasons.
- Rename indexed/cached routes, URLs, slugs, session cookie names, or R2 object key prefixes that live production data depends on.
- Alter API contracts, Convex/Firestore database schemas, or authentication flows without explicit migration paths.
- Delete files without verifying zero static and dynamic imports across the entire workspace.
- Make sweeping, unverified multi-subsystem refactors in a single pass.

### Always
- Make small, targeted, reversible changes.
- Validate TypeScript (`tsc --noEmit`) and production build (`npm run build`) after every meaningful batch.
- Extract repeated logic or hardcoded brand/config strings into centralized modules (such as `src/lib/brandDefaults.ts` and `SettingsContext`).
- Maintain backward compatibility for existing production records.

---

## 7-Phase Cleanup Workflow

### Phase 1: Reconnaissance (Read Before Touching)
1. Map the entry points: `index.html`, `src/main.tsx`, `src/App.tsx`, `server.ts`, and `cloudflare/worker.ts`.
2. Catalog active routes vs. orphaned components.
3. Locate prototype leftovers: hardcoded brand names, demo emails, dead fallback adapters, and unused state.

### Phase 2: Fix Broken Imports & Type Drift First
1. Resolve any dangling imports, missing types, or mismatched function signatures.
2. Ensure `npm run lint` (`tsc --noEmit`) passes with zero errors before structural cleanup.

### Phase 3: Identify & Remove Provably Dead Code
1. Search across `.` (excluding `node_modules`, `dist`, `.git`) using `grep -rnIE` before removing any export or file.
2. Remove unused imports, dead state variables, and unreachable branches.

### Phase 4: Consolidate Duplicated Logic & White-Label Defaults
1. Replace scattered magic strings (brand names, support emails, domain fallbacks) with centralized constants from `src/lib/brandDefaults.ts` and live values from `SettingsContext`.
2. Consolidate duplicated helpers (image URL normalization, price formatting, meeting point parsing, SEO title formatting) into `src/lib/`.

### Phase 5: Environment & Configuration Hygiene
1. Audit `.env.example` so every required server and client variable is documented with safe placeholders (never real secrets).
2. Ensure private keys (`RESEND_API_KEY`, `CONVEX_ADMIN_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET`) remain strictly server/Worker-side and are never exposed via `VITE_` prefixes.

### Phase 6: Route, API & Error Boundary Regression Check
1. Verify all `/api/*` endpoints in both `server.ts` and `cloudflare/worker.ts` return consistent JSON structures and proper HTTP status codes.
2. Ensure React error boundaries and API fallbacks degrade gracefully without exposing raw stack traces.

### Phase 7: Final Build & Production Verification
1. Run `tsc --noEmit` and `npm run build` together to confirm zero type errors and a clean production bundle.
