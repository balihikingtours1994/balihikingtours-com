# Balitrava Fresh Installation, Environment Dictionary & Integrations Guide

This manual complements [`DEPLOYMENT_GUIDE.md`](../DEPLOYMENT_GUIDE.md) and [`CONVEX_AND_R2_SETUP.md`](./CONVEX_AND_R2_SETUP.md) with:
- Full **Environment Variables Reference** (public build-time vs. private runtime secrets)
- **Local Development Setup** (Node.js preview server on port `3000`)
- **Optional Integrations** (Resend / Mailjet email, PayPal payments, AI providers, WhatsApp CRM)
- **Branding & Metadata Customization**

---

## 1. Fresh Installation Customization Checklist

Before deploying for your brand, review these two files:

1. **Application Identity (`metadata.json` & `index.html`)**
   - Update `name` and `description` in `metadata.json` and matching `<title>` / `<meta name="description">` tags in `index.html`.
2. **Cloudflare Worker Name & R2 Bucket (`wrangler.jsonc`)**
   - Change `"name": "balitrava-app"` if you want a custom Worker name (e.g., `"my-agency-web"`).
   - Change `"bucket_name": "balitrava-media"` if you created a differently named R2 bucket.

---

## 2. Complete Environment Variables Dictionary

> **Security Rule**: Only variables starting with `VITE_` are exposed to the browser bundle. **Never** prefix secrets (`CONVEX_SERVER_SECRET`, `R2_SECRET_ACCESS_KEY`, `RESEND_API_KEY`, `GEMINI_API_KEY`, `SUPERADMIN_SETUP_SECRET`, etc.) with `VITE_`.

### 2.1 Required Core Variables

| Variable | Scope | Where to Set | Description | Example |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_CONVEX_URL` | Public (Client Build) | `.env` / Cloudflare Build Env | Production Convex deployment URL used by the React app for WebSocket & HTTP queries. | `https://happy-otter-123.convex.cloud` |
| `CONVEX_URL` | Private (Server / Worker) | `wrangler secret put` & local `.env` | Same Convex deployment URL used by `cloudflare/worker.ts`, `server.ts`, and CLI scripts. | `https://happy-otter-123.convex.cloud` |
| `CONVEX_SERVER_SECRET` | Private (Server / Worker) | `npx convex env set --prod` + `wrangler secret put` | 32+ byte shared secret authorizing trusted server operations (SEO hydration, backups, CLI superadmin). | `9f86d081884c7d659a2feaa0c55ad015...` |

### 2.2 Cloudflare R2 Media Variables

| Variable | Scope | Where to Set | Description | Example |
| :--- | :--- | :--- | :--- | :--- |
| `MEDIA_BUCKET` | Worker Binding | `wrangler.jsonc` | Native Cloudflare R2 binding used automatically in production Workers (no API keys needed). | `balitrava-media` |
| `R2_PUBLIC_URL` | Optional (Server / Worker) | `wrangler secret put` & local `.env` | Custom public R2 domain. If empty, images are served via `/api/media/<key>`. | `https://media.yourdomain.com` |
| `R2_ACCOUNT_ID` | Private (Local Dev Only) | local `.env` | Cloudflare Account ID for Node.js SigV4 S3 uploads during `npm run dev`. | `0123456789abcdef0123456789abcdef` |
| `R2_ACCESS_KEY_ID` | Private (Local Dev Only) | local `.env` | Scoped R2 API token Access Key ID (Object Read & Write on `balitrava-media`). | `r2_access_key_...` |
| `R2_SECRET_ACCESS_KEY` | Private (Local Dev Only) | local `.env` | Scoped R2 API token Secret Access Key. | `r2_secret_key_...` |
| `R2_BUCKET_NAME` | Private (Local Dev Only) | local `.env` | R2 bucket name used by Node.js local server. | `balitrava-media` |

### 2.3 Security, Admin & App URL Variables

| Variable | Scope | Where to Set | Description | Example |
| :--- | :--- | :--- | :--- | :--- |
| `SUPERADMIN_SETUP_SECRET` | Private (Recommended) | `wrangler secret put` & local `.env` | Passphrase required on the one-time web Superadmin bootstrap form at `/login`. | `my-one-time-setup-passphrase` |
| `ADMIN_EMAIL` | Private (Optional) | `wrangler secret put` & local `.env` | Fallback admin email recognized by server verification helpers. | `admin@yourdomain.com` |
| `VITE_ADMIN_EMAIL` | Public (Optional) | `.env` / Cloudflare Build Env | Optional default admin contact email displayed in admin helpers. | `admin@yourdomain.com` |
| `VITE_APP_URL` | Public (Recommended) | `.env` / Cloudflare Build Env | Canonical production site URL used for SEO links and sitemap generation. | `https://yourdomain.com` |

### 2.4 Transactional Email Variables (Resend / Mailjet)

| Variable | Scope | Where to Set | Description | Example |
| :--- | :--- | :--- | :--- | :--- |
| `DEFAULT_EMAIL_PROVIDER` | Private | `wrangler secret put` & local `.env` | Preferred email provider (`resend` or `mailjet`). | `resend` |
| `RESEND_API_KEY` | Private | `wrangler secret put` & local `.env` | Resend API key for edge & Node email dispatch. | `re_xxxxxxxxx` |
| `MAILJET_API_KEY` | Private | `wrangler secret put` & local `.env` | Mailjet public API key (alternative to Resend). | `mj_pub_xxxx` |
| `MAILJET_API_SECRET` | Private | `wrangler secret put` & local `.env` | Mailjet private API secret. | `mj_priv_xxxx` |
| `SENDER_EMAIL` | Private | `wrangler secret put` & local `.env` | Verified sender email address on your domain. | `bookings@yourdomain.com` |
| `SENDER_NAME` | Private | `wrangler secret put` & local `.env` | Friendly sender display name. | `Balitrava Bookings` |

### 2.5 Optional AI, WhatsApp & Currency Variables

| Variable | Scope | Where to Set | Description |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Private | Server `.env` / Worker secret | Enables Gemini AI tour builder, blog generator, and AI concierge. |
| `OPENROUTER_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GROQ_API_KEY` / `DEEPSEEK_API_KEY` | Private | Server `.env` / Worker secret | Optional multi-provider AI fallback keys managed in Admin → Settings → Communication. |
| `OPENWA_API_KEY` & `OPENWA_BASE_URL` | Private | Server `.env` | Self-hosted OpenWA container credentials for WhatsApp CRM automation. |
| `WHAPI_TOKEN` | Private | Server `.env` | Alternative Whapi.cloud token for WhatsApp messaging. |
| `CURRENCY_API_KEY` | Private | Server `.env` / Worker secret | Optional [ExchangeRate-API](https://www.exchangerate-api.com/) key for live multi-currency rates (served via `/api/currency-rates`). |

---

## 3. Local Development Setup (Port 3000)

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start a Convex development deployment in Terminal 1:
   ```bash
   npm run convex:dev
   ```
   Copy the dev deployment URL (e.g. `https://dev-name-123.convex.cloud`) into both `CONVEX_URL` and `VITE_CONVEX_URL` in `.env`.
3. Set a dev server secret in Convex and copy the exact same value to `CONVEX_SERVER_SECRET` in `.env`:
   ```bash
   npx convex env set CONVEX_SERVER_SECRET "local-dev-secret-change-me"
   ```
4. *(Optional)* Add your scoped R2 S3 credentials (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) in `.env` so local uploads go straight to R2.
5. Start the Express + Vite development server in Terminal 2:
   ```bash
   npm run dev
   ```
6. Open `http://localhost:3000`.
7. Create your local Superadmin at `http://localhost:3000/login` (Initial Superadmin Setup) or via:
   ```bash
   npm run create-superadmin
   ```

---

## 4. Configuring Optional Services

### 4.1 Resend Transactional Emails
1. Create an account at [resend.com](https://resend.com/) and verify your domain under **Domains → Add Domain** (add the provided DKIM/SPF DNS records in Cloudflare DNS).
2. Create an API key with sending permissions and store it with `npx wrangler secret put RESEND_API_KEY`.
3. Set `SENDER_EMAIL` (e.g., `bookings@yourdomain.com`) and `SENDER_NAME`.
4. Note: `POST /api/send-email` on Cloudflare Workers requires an authenticated Convex session and restricts third-party recipients to admin/superadmin users.

### 4.2 PayPal Checkout (Configured in Admin UI)
PayPal credentials are managed dynamically inside your Admin portal rather than hardcoded in `.env`:
1. Create a REST app in the [PayPal Developer Portal](https://developer.paypal.com/) (Sandbox for testing, Live for production).
2. Sign in to `/admin`, open **Settings → Payment / General Settings**, enter your PayPal Client ID and mode (`sandbox` or `live`), and save.

### 4.3 Creating Additional Staff / Supplier / Agent Accounts
1. Sign in as **Superadmin** (or **Admin**) and go to **`/admin → Users`**.
2. Click **Add User**, fill in Name, Email, Role (`admin`, `supplier`, `agent`, `customer`, or `superadmin` if you are a Superadmin), and enter a password (minimum 8 characters) to immediately provision a live Convex Auth login.
3. For bulk or CLI Superadmin management, run:
   ```bash
   npm run create-superadmin -- --email "owner@yourdomain.com" --password "StrongPassword123!" --name "Owner"
   ```

---

## 5. Useful NPM Scripts Reference

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `tsx server.ts` | Starts local full-stack dev server on port 3000. |
| `npm run build` | Vite + esbuild | Builds production static bundle (`./dist`) and Node server bundle. |
| `npm run lint` | `tsc --noEmit` | Runs strict TypeScript check across the workspace. |
| `npm run convex:dev` | `npx convex dev` | Syncs `/convex` schema and functions to your dev Convex deployment. |
| `npm run convex:deploy` | `npx convex deploy` | Deploys `/convex` schema and functions to production Convex. |
| `npm run cf:deploy` | `npm run build && npx wrangler deploy` | Builds static assets and deploys the Cloudflare Worker + R2 binding. |
| `npm run create-superadmin` | `tsx scripts/create-superadmin.ts` | Creates or promotes a Superadmin user directly in Convex. |
