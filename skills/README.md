# Project Engineering & Security Skills

This directory contains production engineering skills learned and enforced across this codebase:

1. **[Vibe Code Cleanup](./vibe-code-cleanup/SKILL.md)** (`sickn33/agentic-awesome-skills`)
   - *"Surgery, not demolition"* — 7-phase workflow for removing dead code, prototype artifacts, and duplicated logic while protecting working routes, APIs, R2 storage keys, and Convex data models.
2. **[Security Hardening & Authentication Patterns](./security-hardening/SKILL.md)** (`rohitg00/awesome-claude-code-toolkit`)
   - Input boundary validation, server-verified session/RBAC checks, SSRF protection on remote media fetches, safe HTML/XML escaping, and defensive HTTP security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `Referrer-Policy`).
3. **[Clean Architecture & Production Readiness](./clean-architecture-production/SKILL.md)**
   - Layered separation of concerns (`src/lib`, `src/services`, `src/components`, `cloudflare/worker.ts`, `server.ts`), white-label configuration discipline (`Your Tour Site` / `hello@yourtoursite.com` defaults), and edge performance safeguards.
