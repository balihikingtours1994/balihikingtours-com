# Balitrava — Travel Booking & Tour Operations Platform

Full-stack React + TypeScript travel booking platform running on:
- **Hosting & Edge API**: Cloudflare Workers with Static Assets (`wrangler.jsonc`, `cloudflare/worker.ts`)
- **Database & Authentication**: Convex (`convex/`)
- **Image Hosting & Delivery**: Cloudflare R2 (`MEDIA_BUCKET`)

## Deployment & Setup Guides

- **[`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md)** — Complete step-by-step production deployment walkthrough (Convex deploy, R2 bucket creation, Cloudflare Worker secrets, CLI & Git CI/CD deploy, custom domain, Superadmin setup, verification, and troubleshooting).
- **[`deployment/CONVEX_AND_R2_SETUP.md`](./deployment/CONVEX_AND_R2_SETUP.md)** — Deep-dive operations guide for Convex schema/functions, secret rotation, Cloudflare R2 custom domains, scoped S3 API tokens for local dev, inline media migration, and live logs.
- **[`deployment/INSTALLATION_GUIDE.md`](./deployment/INSTALLATION_GUIDE.md)** — Complete Environment Variables Dictionary, local development setup (port `3000`), and optional integrations (Resend/Mailjet email, PayPal, AI providers, WhatsApp).

## Quick Start (Local Development)

```bash
npm install
cp .env.example .env
# Terminal 1: sync Convex backend
npm run convex:dev
# Terminal 2: run local preview server on http://localhost:3000
npm run dev
```

## Production Deploy

```bash
npm run convex:deploy
npm run cf:deploy
```
