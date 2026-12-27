# Convex & Cloudflare R2 Deep-Dive Operations Guide

This guide covers the database, authentication, and object storage architecture in detail, including local development S3 access, custom R2 domains, Convex environment management, backups, and secret rotation.

---

## 1. Convex Backend Architecture

All Convex backend code lives in `/convex` (configured by `/convex.json`):

| File | Responsibility |
| :--- | :--- |
| `convex/schema.ts` | Defines 3 tables: `documents` (with 13 composite indexes), `authAccounts` (PBKDF2 password hashes + roles), and `authSessions` (SHA-256 hashed Bearer tokens with expiration). |
| `convex/documents.ts` | Queries & mutations (`getDoc`, `queryDocs`, `upsertDoc`, `deleteDoc`) with role-based access control and `CONVEX_SERVER_SECRET` server bypass. |
| `convex/auth.ts` | Authentication mutations & queries (`bootstrapStatus`, `bootstrapSuperadmin`, `signUp`, `signIn`, `verifySession`, `signOut`, `updateProfile`, `adminProvisionUser`). |
| `convex/lib/security.ts` | Web Crypto PBKDF2-SHA256 password hashing (100,000 iterations, random 16-byte salt), SHA-256 token hashing, constant-time secret comparison, and session resolution. |

### 1.1 Indexed Fields in Convex
`convex/schema.ts` maintains composite indexes on `documents` for fast queries without table scans:
- `collection + docId` (`by_collection_docId`)
- `collection + slug` (`by_collection_slug`)
- `collection + status` (`by_collection_status`)
- `collection + email` (`by_collection_email`)
- `collection + role` (`by_collection_role`)
- `collection + tourId` (`by_collection_tourId`)
- `collection + userId` (`by_collection_userId`)
- `collection + supplierId` (`by_collection_supplierId`)
- `collection + customerEmail` (`by_collection_customerEmail`)
- `collection + code` (`by_collection_code`)
- `collection + chatId` (`by_collection_chatId`)
- `collection + published` (`by_collection_published`)

### 1.2 Managing Convex Environments (Dev vs. Production)

| Action | Development Deployment | Production Deployment |
| :--- | :--- | :--- |
| Start live watcher / push functions | `npm run convex:dev` (`npx convex dev`) | `npm run convex:deploy` (`npx convex deploy`) |
| Set server secret | `npx convex env set CONVEX_SERVER_SECRET "<secret>"` | `npx convex env set --prod CONVEX_SERVER_SECRET "<secret>"` |
| List env variables | `npx convex env list` | `npx convex env list --prod` |
| Open Convex Dashboard | `npx convex dashboard` | `npx convex dashboard --prod` |

> **Security Tip**: Use **separate** `CONVEX_SERVER_SECRET` values for development and production deployments.

### 1.3 How Convex Auth Sessions Work
- Passwords are never stored in plaintext. `convex/lib/security.ts` derives a 256-bit PBKDF2-SHA256 hash using a unique 16-byte random salt per user.
- On sign-in, Convex issues a random Bearer session token and stores **only its SHA-256 hash** in `authSessions` (valid for 30 days).
- On the client (`src/lib/convexAuth.ts`), the session token is held **in JavaScript memory** (never written to `localStorage` or `sessionStorage`) to minimize XSS token theft exposure.
- Server routes (`cloudflare/worker.ts` and `server.ts`) verify Bearer tokens directly via Convex `auth:verifySession`.

---

## 2. Cloudflare R2 Image Storage Setup

Images uploaded through the Admin panel or Tour Builder follow this pipeline:
1. Browser compresses the image to WebP (`src/lib/r2Media.ts`, `compressImageToWebP`).
2. Browser sends an authenticated `POST /api/upload` (`Authorization: Bearer <token>`) with the WebP blob.
3. Server validates the Convex session, verifies `image/*` MIME type and `<= 10MB` size limit, and sanitizes the object key (`balitrava/<folder>/<timestamp>_<rand>_<filename>`).
4. Storage write path:
   - **On Cloudflare Workers**: writes directly to `env.MEDIA_BUCKET` (zero extra network hops, no S3 API keys required).
   - **On Node.js (`npm run dev`)**: signs a `PUT` request using built-in Web Crypto AWS Signature V4 (`src/services/r2Storage.ts`) to `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com/<R2_BUCKET_NAME>/<key>`.
   - **Fallback**: if R2 is not yet configured and the compressed image is `< 750 KB`, it falls back to the Convex `uploads` collection (`/api/uploads/:id`).
5. Metadata is also recorded in Convex `uploads` so the Media Library stays browsable across sessions.

### 2.1 Creating the Bucket via Wrangler
```bash
npx wrangler r2 bucket create balitrava-media
```
Verify the bucket exists:
```bash
npx wrangler r2 bucket list
```

### 2.2 Setting Up a Custom Public R2 Domain (Optional)
Using a custom domain lets browsers load images directly from Cloudflare's edge cache without invoking your Worker for `GET /api/media/*`:

1. Open **Cloudflare Dashboard → R2 Object Storage → `balitrava-media` → Settings**.
2. Under **Public Access → Custom Domains**, click **Connect Domain**.
3. Enter a subdomain on your Cloudflare zone, e.g. `media.balitrava.com`, and confirm.
4. Set the public base URL on Cloudflare Workers:
   ```bash
   npx wrangler secret put R2_PUBLIC_URL
   # Enter: https://media.balitrava.com
   ```
5. *(Optional)* Add a CORS policy on the bucket if you ever load images into `<canvas>` for PDF vouchers:
   ```json
   [
     {
       "AllowedOrigins": ["https://balitrava.com", "https://www.balitrava.com"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```

### 2.3 Creating R2 S3 API Credentials (for Local Node.js Development Only)
You do **not** need S3 keys for Cloudflare Workers production (the native `MEDIA_BUCKET` binding handles everything). Only create S3 keys if you want `npm run dev` on your local machine to upload directly to R2:

1. Open **Cloudflare Dashboard → R2 Object Storage → Overview → Manage R2 API Tokens**.
2. Click **Create API token**.
3. Set:
   - **Token name**: `balitrava-local-dev`
   - **Permissions**: **Object Read & Write**
   - **Specify bucket(s)**: select **only** `balitrava-media` (least privilege).
4. Copy the generated credentials into your local `.env` (never commit `.env`):
   ```env
   R2_ACCOUNT_ID=<your-cloudflare-account-id>
   R2_ACCESS_KEY_ID=<token-access-key-id>
   R2_SECRET_ACCESS_KEY=<token-secret-access-key>
   R2_BUCKET_NAME=balitrava-media
   R2_PUBLIC_URL=https://media.balitrava.com
   ```

---

## 3. Migrating Inline Base64 Tour Images to R2

If you imported legacy tour records containing embedded `data:image/...` strings:
1. Sign in as an Admin and open **`/admin → Settings → Sync & Diagnostics`**.
2. The diagnostics panel automatically detects tours with inline base64 images and displays total KB.
3. Click **Offload Inline Media** — the app compresses and uploads every inline image to Cloudflare R2 and rewrites each tour document in Convex with lightweight R2 URLs.

---

## 4. Backups, Restores & Secret Rotation

### 4.1 Full JSON Backups
- **From Admin UI**: Sign in as Admin and use the Backup/Restore panel, which calls `GET /api/admin/backup` and `POST /api/admin/restore`.
- **From Convex Dashboard**: Convex also provides automated point-in-time snapshots and export downloads in **Convex Dashboard → Settings → Backup & Restore**.

### 4.2 Rotating `CONVEX_SERVER_SECRET`
If you ever need to rotate your shared server secret:
1. Generate a new 32-byte secret (`openssl rand -hex 32`).
2. Update Convex first:
   ```bash
   npx convex env set --prod CONVEX_SERVER_SECRET "<new-secret>"
   ```
3. Immediately update Cloudflare Workers:
   ```bash
   npx wrangler secret put CONVEX_SERVER_SECRET
   # Paste <new-secret>
   ```
4. Update your local `.env` if you run CLI scripts locally.

### 4.3 Monitoring & Live Logs
- **Cloudflare Worker live logs**:
  ```bash
  npx wrangler tail
  ```
- **Convex function logs**:
  ```bash
  npx convex logs --prod
  ```
