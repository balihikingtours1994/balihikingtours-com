# Cloudflare Workers / Pages + D1 SQLite & Cloudinary Setup Guide

This application runs on **Cloudflare Workers** (or **Cloudflare Pages Functions** via `functions/[[path]].ts`), uses **Cloudflare D1 SQLite** as its primary database & authentication store, and keeps all photos on **Cloudinary** with a built-in **Account-to-Account Cloudinary Image Importer**.

---

## 1. Automatic Cloudflare D1 Provisioning

`wrangler.jsonc` is configured for **Wrangler v4 automatic resource provisioning** (and the **One-Click Deploy to Cloudflare** button). When you click **Deploy to Cloudflare** or run `npx wrangler deploy`, Cloudflare automatically creates and binds `balihikingtours-db` without needing a manual `database_id` beforehand, and the Worker also initializes the schema automatically on first request.

If you prefer to create or migrate D1 manually via CLI:

```bash
# Optional manual creation (skipped when using auto-provisioning)
npx wrangler d1 create balihikingtours-db

# Remote (Production Cloudflare D1)
npm run d1:migrate:remote

# Local Wrangler D1 dev
npm run d1:migrate:local
```

> **Note:** When running locally with `npm run dev`, the server automatically creates and initializes `.local-d1/balitrava.sqlite` using Node's built-in `node:sqlite`.

---

## 2. Configure Your New Cloudinary Account Secrets

Keep your Cloudinary credentials strictly server-side (never prefix them with `VITE_`):

```bash
npx wrangler secret put CLOUDINARY_CLOUD_NAME
npx wrangler secret put CLOUDINARY_API_KEY
npx wrangler secret put CLOUDINARY_API_SECRET
npx wrangler secret put SUPERADMIN_SETUP_SECRET
npx wrangler secret put VOUCHER_SIGNING_SECRET
```

For Cloudflare Pages Dashboard deployments, bind your D1 database as **`DB`** under **Settings → Functions → D1 database bindings**, and add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `CLOUDINARY_UPLOAD_FOLDER` under **Settings → Environment Variables**.

---

## 3. Deploy to Cloudflare Workers or Cloudflare Pages

- **Cloudflare Workers (with Static Assets):**
  ```bash
  npm run cf:deploy
  ```
- **Cloudflare Pages (with `functions/[[path]].ts`):**
  ```bash
  npm run cf:pages:deploy
  ```

---

## 4. Migrate Photos from Your Old Cloudinary Account

1. Sign in to `/admin` and open **Tools → Cloudinary Importer**.
2. Click **Test Cloudinary Connection** to confirm your new Cloudinary account credentials are active.
3. Click **Scan D1 Database** — the tool automatically detects every image URL pointing to your old Cloudinary cloud name(s) (as well as any legacy R2 or Firebase URLs).
4. Filter by your old Cloudinary account (or choose **All Migratable**) and click **Import to New Cloudinary & Update D1**.
5. You can also import images by pasting URLs / Tour JSON (**Bulk Paste** tab) or uploading a Cloudinary / site backup `.json` export (**Upload JSON Export** tab).
