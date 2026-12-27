# Balitrava Production Deployment Guide
## Cloudflare Workers + Convex + Cloudflare R2

This is the complete, step-by-step production deployment guide for **Balitrava** on its serverless edge stack:

- **Application Hosting & Edge API**: [Cloudflare Workers](https://developers.cloudflare.com/workers/) with Static Assets (`wrangler.jsonc` + `cloudflare/worker.ts`)
- **Real-Time Database & Authentication**: [Convex](https://www.convex.dev/) (`convex/schema.ts`, `convex/documents.ts`, `convex/auth.ts`)
- **Image Hosting & Global Delivery**: [Cloudflare R2](https://developers.cloudflare.com/r2/) (`MEDIA_BUCKET` native binding + `/api/media/*` edge route or custom R2 public domain)

> **Additional Detailed Guides**
> - [`deployment/CONVEX_AND_R2_SETUP.md`](./deployment/CONVEX_AND_R2_SETUP.md) — Deep dive into Convex schema/functions, secret rotation, Cloudflare R2 custom domains, S3 API keys for local dev, and data backup/restore.
> - [`deployment/INSTALLATION_GUIDE.md`](./deployment/INSTALLATION_GUIDE.md) — Complete Environment Variables Dictionary, local development setup, and optional integrations (Resend/Mailjet email, PayPal checkout, AI providers, WhatsApp).

---

## Architecture Overview

```text
Browser / Mobile Client
  ├── Static React SPA (dist/) ───────────────▶ Cloudflare Workers Static Assets
  ├── Live Data & Auth (WebSocket / HTTP) ────▶ Convex Cloud (*.convex.cloud)
  ├── Image Uploads (POST /api/upload) ───────▶ Cloudflare Worker ─▶ R2 Bucket (MEDIA_BUCKET)
  ├── Image Delivery (GET /api/media/*) ──────▶ Cloudflare Worker ─▶ R2 Bucket (immutable CDN cache)
  └── SEO & Sitemap (/tour/*, /blog/*, /) ────▶ Cloudflare Worker ─▶ Convex Cloud + HTML meta injection
```

Key project files involved in deployment:
- `wrangler.jsonc` — Cloudflare Workers entry point, static assets directory (`./dist`), SPA fallback rules, and `MEDIA_BUCKET` R2 binding.
- `cloudflare/worker.ts` — Production edge API handler (`/api/media/*`, `/api/upload`, `/api/auth/*`, `/api/admin/*`, `/api/image-proxy`, `/api/send-email`, `/sitemap.xml`, and edge SEO meta injection).
- `convex/` — Convex schema (`schema.ts`), real-time document CRUD (`documents.ts`), PBKDF2 + session authentication (`auth.ts`), and security helpers (`lib/security.ts`).
- `scripts/create-superadmin.ts` — CLI tool to create or promote a Superadmin account on Convex.
- `server.ts` — Node.js development server used for local preview on port `3000` (`npm run dev`).

---

## Prerequisites

Before you start, ensure you have:

1. **Node.js 20+** and **npm 10+** installed (`node -v`).
2. A **Cloudflare account** (Free or Paid plan) with **R2 enabled** in the Cloudflare Dashboard (*Storage & Databases → R2 Object Storage*).
3. A **Convex account** (sign up free at [dashboard.convex.dev](https://dashboard.convex.dev)).
4. *(Optional)* A custom domain managed in Cloudflare DNS (e.g., `balitrava.com`).
5. *(Optional)* A **Resend** or **Mailjet** account for transactional booking emails.

---

## Step 1: Prepare the Project Locally

1. Clone or extract your repository and install dependencies:
   ```bash
   git clone <your-repo-url>
   cd <your-repo-folder>
   npm install
   ```
2. Verify the project type-checks and builds cleanly:
   ```bash
   npm run lint
   npm run build
   ```
   A successful build outputs the compiled frontend bundle to `./dist`.

---

## Step 2: Deploy the Convex Database & Auth Backend

### 2.1 Initialize & Deploy to Convex Production
1. Log in to Convex from your terminal:
   ```bash
   npx convex login
   ```
2. If this is a brand-new Convex project, run `npx convex dev` once to create and link the project, wait for `Convex functions ready!`, then press `Ctrl+C`.
3. Deploy the schema (`documents`, `authAccounts`, `authSessions` + all 13 indexes) and functions to your **production** Convex deployment:
   ```bash
   npm run convex:deploy
   ```
   *(This runs `npx convex deploy`.)*
4. Copy the **Production Deployment URL** printed in your terminal or shown in **Convex Dashboard → Settings → URL & Deploy Key**. It looks like:
   ```text
   https://happy-otter-123.convex.cloud
   ```

### 2.2 Set the Shared Server Secret in Convex
`CONVEX_SERVER_SECRET` authorizes your Cloudflare Worker and CLI scripts to perform trusted server-side reads/writes (such as SEO hydration, admin backups, and superadmin CLI provisioning).

1. Generate a strong 32-byte random secret:
   ```bash
   openssl rand -hex 32
   ```
   *(On Windows PowerShell: `[Convert]::ToHexString((1..32 | ForEach-Object { Get-Random -Maximum 256 }))`)*
2. Save that secret into your **production** Convex environment:
   ```bash
   npx convex env set --prod CONVEX_SERVER_SECRET "<paste-your-generated-secret>"
   ```
3. Keep this exact secret handy — you will store the same value in Cloudflare Workers in Step 4.

> **Important**: Never commit `CONVEX_SERVER_SECRET` to Git and never prefix it with `VITE_`.

---

## Step 3: Create & Configure the Cloudflare R2 Bucket

### 3.1 Authenticate Wrangler
```bash
npx wrangler login
```
This opens a browser tab to authorize the Wrangler CLI with your Cloudflare account.

### 3.2 Create the Production R2 Bucket
`wrangler.jsonc` is pre-configured to bind the bucket named `balitrava-media` to `env.MEDIA_BUCKET`:
```bash
npx wrangler r2 bucket create balitrava-media
```
*(If you prefer a different bucket name, update `"bucket_name"` in `wrangler.jsonc` to match.)*

### 3.3 Choose How Images Are Served (Two Options)

| Option | How it works | When to choose |
| :--- | :--- | :--- |
| **Option A — Built-in Worker Delivery (Default, Zero Extra Setup)** | Leave `R2_PUBLIC_URL` unset. Uploads return `/api/media/balitrava/...` and `cloudflare/worker.ts` streams images directly from `env.MEDIA_BUCKET` with `Cache-Control: public, max-age=31536000, immutable` and `ETag`. | Fastest way to launch; works immediately on both `*.workers.dev` and custom domains. |
| **Option B — Custom Public R2 Domain** | In Cloudflare Dashboard → **R2 → `balitrava-media` → Settings → Custom Domains**, connect `media.yourdomain.com`. Then set `R2_PUBLIC_URL=https://media.yourdomain.com` in Wrangler secrets. | Offloads image bandwidth completely from Worker invocations and serves direct CDN URLs. |

---

## Step 4: Configure Frontend Env & Cloudflare Worker Secrets

### 4.1 Frontend Build Variables (`.env`)
Vite embeds `VITE_*` variables into the static client bundle at build time. Create a `.env` file in the project root (`.env` is gitignored):

```env
# Public client variables (embedded in Vite build)
VITE_CONVEX_URL=https://happy-otter-123.convex.cloud
VITE_APP_URL=https://yourdomain.com
VITE_ADMIN_EMAIL=admin@yourdomain.com

# Note: Set optional CURRENCY_API_KEY as a private server/Worker secret (never VITE_*)
```

### 4.2 Private Cloudflare Worker Secrets
Set all private runtime secrets directly in Cloudflare Workers using `wrangler secret put` (encrypted at rest by Cloudflare):

```bash
# Required: Convex production URL and shared server secret
npx wrangler secret put CONVEX_URL
# Paste: https://happy-otter-123.convex.cloud

npx wrangler secret put CONVEX_SERVER_SECRET
# Paste: <same 64-char hex secret set in Convex Step 2.2>

# Recommended: Protects the one-time web Superadmin bootstrap screen
npx wrangler secret put SUPERADMIN_SETUP_SECRET
# Paste: <another strong random string>

# Optional: Custom public R2 domain (leave unset to use built-in /api/media/*)
npx wrangler secret put R2_PUBLIC_URL
# Paste: https://media.yourdomain.com

# Optional: Edge transactional email (Resend or Mailjet)
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put SENDER_EMAIL
npx wrangler secret put SENDER_NAME
```

Verify your configured Worker secrets anytime with:
```bash
npx wrangler secret list
```

---

## Step 5: Deploy to Cloudflare Workers

### Option A — Deploy Directly from CLI (Recommended First Deploy)
Run the combined build + deploy script:
```bash
npm run cf:deploy
```
This runs `npm run build` (building `./dist` with your `VITE_CONVEX_URL`) followed by `npx wrangler deploy` (uploading static assets and `cloudflare/worker.ts` with the `MEDIA_BUCKET` binding).

When complete, Wrangler prints your live Worker URL:
```text
Published balitrava-app
  https://balitrava-app.<your-subdomain>.workers.dev
```

### Option B — Automated Git CI/CD via Cloudflare Workers Builds
To deploy automatically on every `git push` to `main`:
1. Push your repository to GitHub or GitLab.
2. In **Cloudflare Dashboard → Compute (Workers) → Workers & Pages → Create → Workers → Connect to Git**.
3. Select your repository and configure:
   - **Build command**: `npm run build`
   - **Deploy command**: `npx wrangler deploy`
   - **Root directory**: `/`
4. Under **Build → Variables and Secrets**, add your Vite build-time variables:
   - `VITE_CONVEX_URL` = `https://happy-otter-123.convex.cloud`
   - `VITE_APP_URL` = `https://yourdomain.com`
5. Under **Settings → Variables and Secrets** (Worker runtime), ensure `CONVEX_URL`, `CONVEX_SERVER_SECRET`, `SUPERADMIN_SETUP_SECRET`, and email secrets are added as **Secret** entries.
6. Confirm **Settings → Bindings** lists `MEDIA_BUCKET` linked to `balitrava-media` (imported automatically from `wrangler.jsonc`).

---

## Step 6: Attach Your Custom Domain

1. In **Cloudflare Dashboard → Workers & Pages → `balitrava-app` → Settings → Domains & Routes**.
2. Click **Add → Custom Domain**.
3. Enter your domain (e.g., `balitrava.com` and optionally `www.balitrava.com`).
4. Cloudflare automatically provisions SSL/TLS certificates and DNS records.
5. *(Optional)* To enable on-the-fly image resizing through `SmartImage`, enable **Cloudflare Images → Transformations** on your zone.

---

## Step 7: Create Your Initial Superadmin Account

Once both Convex and Cloudflare Workers are deployed, create your root Superadmin account using either method below.

### Option A — One-Time Web Bootstrap (Easiest)
1. Open `https://yourdomain.com/login` in your browser.
2. Because zero superadmins exist in Convex yet, the page automatically displays **Initial Superadmin Setup**.
3. Enter:
   - **Full name** (e.g., `Super Admin`)
   - **Email address**
   - **Password** (minimum 8 characters)
   - **Setup secret** (the `SUPERADMIN_SETUP_SECRET` you set in Step 4.2, if configured)
4. Click **Create Superadmin Account**. You are signed in immediately and redirected to `/admin`.
5. Once created, the bootstrap endpoint **permanently locks** so nobody else can claim it.

### Option B — CLI Provisioning Script
Ensure `CONVEX_URL` and `CONVEX_SERVER_SECRET` are present in your local `.env`, then run:
```bash
npm run create-superadmin -- \
  --email "admin@yourdomain.com" \
  --password "YourStrongPassword123!" \
  --name "Super Admin"
```
You can also run `npm run create-superadmin` without flags for interactive prompts, or re-run it later to promote an existing email to `superadmin` or reset their password.

---

## Step 8: Post-Deployment Verification Checklist

Run through these checks right after deploying:

1. **Bootstrap Lock Verification**:
   Visit `https://yourdomain.com/api/auth/bootstrap-status`.
   Confirm `"convexConfigured": true` and `"needsBootstrap": false` (after Step 7).
2. **Admin Login & Real-Time Sync**:
   Sign in at `/login` and open `/admin → Settings → Sync & Diagnostics`.
   Confirm:
   - **Convex Deployment Host** shows your `*.convex.cloud` host.
   - **Sync & Media Layer** shows `Convex WebSockets + Cloudflare R2`.
   - Clicking **Force Server Fetch** returns a live round-trip latency in milliseconds.
3. **Cloudflare R2 Image Upload & Delivery**:
   In `/admin`, upload a test image (e.g., site logo or a tour cover photo).
   - Confirm the returned URL is either `/api/media/balitrava/...` or `https://media.yourdomain.com/balitrava/...`.
   - Open the image URL in a new tab and verify HTTP `200` and `Cache-Control: public, max-age=31536000, immutable`.
4. **Edge SEO & Sitemap**:
   - Open `https://yourdomain.com/sitemap.xml` and confirm valid XML containing your routes and published tours.
   - View page source on `/` or `/tour/<slug>` and confirm `<title>` and `og:title` reflect your live Convex data.
5. **Backup Test**:
   In `/admin`, trigger a backup download (`GET /api/admin/backup`) and verify a valid JSON export downloads.

---

## Step 9: Troubleshooting

| Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| `/login` shows "Convex is not configured" | `VITE_CONVEX_URL` was missing during `npm run build` | Set `VITE_CONVEX_URL` in `.env` (or Cloudflare Build env) and re-run `npm run cf:deploy`. |
| `bootstrap-status` shows `needsBootstrap: false` on a brand new deployment | `CONVEX_URL` secret is missing on the Worker | Run `npx wrangler secret put CONVEX_URL` with your `https://...convex.cloud` URL. |
| `401 Invalid or expired session token` on `/api/upload` or `/api/admin/*` | Worker `CONVEX_URL` points to a different Convex deployment than `VITE_CONVEX_URL` | Ensure `VITE_CONVEX_URL` (build-time) and `CONVEX_URL` (Worker secret) match the exact same Convex deployment URL. |
| `503 Cloudflare R2 is not configured` on `/api/upload` | `balitrava-media` bucket not created or `MEDIA_BUCKET` binding missing | Run `npx wrangler r2 bucket create balitrava-media` and redeploy with `wrangler.jsonc`. |
| `Invalid server secret` in CLI or Worker logs | `CONVEX_SERVER_SECRET` differs between Convex and Cloudflare/local `.env` | Re-run `npx convex env set --prod CONVEX_SERVER_SECRET "..."` and `npx wrangler secret put CONVEX_SERVER_SECRET` with the identical value. |
| Images upload locally (`npm run dev`) into Convex fallback instead of R2 | Local Node server lacks R2 S3 API keys | Add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` to `.env` (see [`deployment/CONVEX_AND_R2_SETUP.md`](./deployment/CONVEX_AND_R2_SETUP.md)). |
