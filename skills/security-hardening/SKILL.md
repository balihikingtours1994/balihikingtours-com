---
name: security-hardening
source: https://github.com/rohitg00/awesome-claude-code-toolkit
description: >-
  Production security hardening, authentication patterns, input validation,
  SSRF/XSS prevention, and HTTP security header enforcement derived from
  awesome-claude-code-toolkit and OWASP best practices.
---

# Security Hardening & Authentication Patterns Skill

## 1. Input Validation & System Boundaries
- Validate all untrusted inputs (`req.body`, query params, webhook payloads, URL parameters, uploaded file metadata) at the API boundary before passing to database or storage layers.
- Restrict file uploads by MIME type (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `image/svg+xml`, `application/pdf`), enforce size limits, and sanitize filenames before writing to Cloudflare R2.
- Escape HTML attributes (`escapeHtmlAttr`) and XML nodes (`escapeXml`) whenever injecting dynamic SEO metadata or generating sitemaps at the edge.
- Block `javascript:` and `data:` URL schemes in user-supplied links.

## 2. Authentication, Session & Access Control (`authentication-patterns`)
- **Server-Side Verification**: Verify session tokens on every protected `/api/*` route using HMAC-SHA256 / Ed25519 token verification (`safeVerifyIdToken`) and check role claims (`admin`, `superadmin`, `supplier`, `agent`) on the server/Worker.
- **Cookie Hardening**: Issue session cookies with `HttpOnly; Secure; SameSite=Lax` (or `SameSite=None; Partitioned` when embedded in cross-origin preview frames).
- **CSRF & Origin Protection**: On state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`), verify that the `Origin` header matches the expected host (`isAllowedOrigin`).
- **Password Security**: Hash passwords with PBKDF2/scrypt/bcrypt using per-user random salts and constant-time comparison.

## 3. SSRF & Outbound Request Protection
- When server or Worker routes fetch external URLs (e.g., R2 image migration or remote media proxy):
  - Parse URLs with `new URL()` and allow only `http:` and `https:` protocols.
  - Block loopback, link-local, cloud metadata (`169.254.169.254`), and private RFC1918 IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `localhost`).

## 4. HTTP Security Headers & Transport Security
Apply defensive HTTP response headers on HTML and API responses:
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (on HTTPS responses)

## 5. Secrets & Error Handling Hygiene
- Never hardcode API keys, service account JSONs, or private tokens in source files.
- Never return raw stack traces, database internal URLs, or credential fragments in HTTP error responses.
- Scrub sensitive fields (`password`, `token`, `private_key`, `apiKey`) from server logs.
