# Cloudflare Workers + D1 SQLite Auto-Deploy Guide

This project is pre-configured for **zero-friction Cloudflare Workers + D1 SQLite deployment** using Wrangler v4 automatic resource provisioning (`wrangler.jsonc`). No manual `database_id` editing is required before your first deploy.

---

## Option 1: One-Click Deploy to Cloudflare (Recommended)

1. Push this repository to your GitHub account.
2. Open your repository's `README.md` (update `YOUR_GITHUB_USERNAME/YOUR_REPO_NAME` in the button link) and click **Deploy to Cloudflare**, or visit:
   ```text
   https://deploy.workers.cloudflare.com/?url=https://github.com/YOUR_GITHUB_USERNAME/YOUR_REPO_NAME
   ```
3. In the Cloudflare setup wizard:
   - Cloudflare reads `wrangler.jsonc` and automatically creates and binds your **D1 SQLite database (`balihikingtours-db`)**.
   - Cloudflare runs `migrations/0001_init.sql` automatically (and the Worker also ensures the schema exists idempotently on startup).
   - Enter your new Cloudinary credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) plus any optional AI/email/PayPal keys prompted from `.dev.vars.example`.
4. Cloudflare connects your GitHub repository so **every push to `main` automatically builds and redeploys**.

---

## Option 2: Cloudflare Workers Builds (Already Connected Repo)

If you already connected your GitHub repository directly in **Cloudflare Dashboard → Workers & Pages → Create → Import a repository**:

- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`
- **Worker name:** `balihikingtours-com` (matches `wrangler.jsonc`)

Because `wrangler.jsonc` omits any hardcoded placeholder `database_id`, Wrangler v4 (`4.45+`) automatically provisions and links `balihikingtours-db` on your Cloudflare account during `npx wrangler deploy` — no more `[code: 10021] binding DB of type d1 must have a valid database_id specified` error.

> **Tip (Pinning Your D1 Database ID Later):** After your first successful deploy, you can optionally copy the generated `database_id` from **Cloudflare Dashboard → Storage & Databases → D1 SQLite → `balihikingtours-db`** and add `"database_id": "<your-uuid>"` to `wrangler.jsonc` so all future environments always target that exact database ID.

---

## Option 3: GitHub Actions Auto-Deploy CI

A ready-to-use workflow is included at `.github/workflows/deploy-cloudflare.yml`. To enable GitHub Actions auto-deploy on every push to `main`:

1. Create a Cloudflare API Token in **Cloudflare Dashboard → My Profile → API Tokens → Create Token** using the **Edit Cloudflare Workers** template (add **D1: Edit** permission).
2. Copy your **Account ID** from the Cloudflare Dashboard sidebar.
3. In your GitHub repository, go to **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
4. Push to `main` — GitHub Actions will automatically install dependencies, build, deploy the Worker, and apply D1 migrations.

*(If you use Cloudflare's native Workers Builds instead of GitHub Actions, leave those two GitHub secrets unset and the GitHub Action will skip itself cleanly.)*

---

## Setting Production Secrets

Add your secrets in **Cloudflare Dashboard → Workers & Pages → `balihikingtours-com` → Settings → Variables and Secrets** (mark them as **Secret**), or run via CLI:

```bash
npx wrangler secret put CLOUDINARY_CLOUD_NAME
npx wrangler secret put CLOUDINARY_API_KEY
npx wrangler secret put CLOUDINARY_API_SECRET
npx wrangler secret put SUPERADMIN_SETUP_SECRET
npx wrangler secret put VOUCHER_SIGNING_SECRET
```

Never prefix private secrets with `VITE_`.

---

## Migrating Images from Your Old Cloudinary Account

1. Log in to `/admin` on your deployed site (or create your first superadmin via `/admin` bootstrap).
2. Open **Tools → Cloudinary Importer**.
3. Click **Test Cloudinary Connection** to verify your new Cloudinary account credentials.
4. Click **Scan D1 Database** to detect all URLs from your old Cloudinary account(s), select them, and click **Import to New Cloudinary & Update D1**.
5. You can also use **Bulk Paste URLs / Tour JSON** or **Upload JSON Export** to import images from backups.
