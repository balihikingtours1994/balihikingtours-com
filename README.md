# Balitrava — Bali Tours & Travel Booking Platform

A full-stack travel booking, tour management, and AI itinerary platform built for **Cloudflare Workers** (with Static Assets), **Cloudflare D1 (SQLite)**, and **Cloudinary** image hosting (with a built-in Account-to-Account Cloudinary Image Importer).

## Deployment & Getting Started

### 1. One-Click Cloudflare Deploy

Click the button below to deploy your instance directly into your Cloudflare account (replace `YOUR_GITHUB_USERNAME/YOUR_REPO_NAME` with your repository URL after pushing to GitHub):

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/YOUR_GITHUB_USERNAME/YOUR_REPO_NAME)

The deploy button reads `wrangler.jsonc` and automatically:

- Provisions your **D1 SQLite database** (`balihikingtours-db`) and applies schema migrations (`migrations/0001_init.sql`)
- Prompts you to configure your **Cloudinary** credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) and optional AI / email / PayPal secrets
- Connects your Git repository so every push to `main` redeploys automatically via Cloudflare Workers Builds

For detailed step-by-step instructions, Cloudflare Workers Builds auto-deploy, and GitHub Actions CI setup, see [CLOUDFLARE_DEPLOY.md](./CLOUDFLARE_DEPLOY.md).

### 2. Local Development

**Prerequisites:** Node.js 22+ (uses built-in `node:sqlite` for automatic local D1 emulation at `.local-d1/balitrava.sqlite`).

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Run local development server on http://localhost:3000
npm run dev
```

### 3. Manual CLI Deploy

```bash
# Build frontend & deploy Worker (auto-provisions D1 on first deploy)
npm run cf:deploy

# Apply D1 schema migrations remotely (also runs automatically at runtime)
npm run d1:migrate:remote
```

### 4. Migrating Photos to Your New Cloudinary Account

1. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in Cloudflare Workers **Settings → Variables and Secrets** (or via `npx wrangler secret put`).
2. Sign in to `/admin` and open **Tools → Cloudinary Importer**.
3. Click **Test Cloudinary Connection**, then **Scan D1 Database** to detect all URLs from your previous Cloudinary account and transfer them into your new Cloudinary account in one workflow.
