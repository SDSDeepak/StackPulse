# ⚡ StackPulse

India's all-in-one Smart-Stack deal engine: cashback stores, 3-layer stacked deal cards, a P2P UPI scratch-reward exchange, and hyperlocal city vouchers, with a private founder admin and B2B CRM console.

## Quick start

**Windows (easiest):** install Node.js LTS from https://nodejs.org, then double-click **`START-StackPulse.bat`**. It installs dependencies, creates `.env`, starts the server and opens your browser.

**Windows (PowerShell, manual):**
```powershell
npm install
copy .env.example .env      # then edit ADMIN_PASSWORD etc. in .env
npm start
```

**Mac / Linux:**
```bash
npm install
cp .env.example .env          # then edit the values
npm start
```

- Storefront: http://localhost:3000/
- Admin console: http://localhost:3000/admin

Requires Node.js 18 or newer (uses the built-in `fetch`). The only dependency is Express.

## Project layout

| File | Purpose |
|---|---|
| `config.js` | **One-file master config**: brand name, Amazon tag, Cuelinks ID, founder UPI, admin password, Telegram token/channel, AES key. Every value can be overridden by an env var of the same name. |
| `server.js` | Unified backend: public API, `/go/:slug` redirector, voucher vault, admin auth and admin API, security headers, rate limits. |
| `deal_pipeline.js` | Ingestion: dedupe by ASIN/SKU → drop deals under 25% off → rank by discount → publish → Telegram broadcast. CLI: `node deal_pipeline.js sample_feed.json` |
| `telegram_bot.js` | Telegram Bot API broadcaster (HTML-formatted deal posts, rate-limit friendly). |
| `crypto_util.js` | `SHA-256(UPPERCASE(TRIM(code)))` dedupe hash and AES-256-GCM encryption of voucher codes. |
| `db.js` | Zero-setup JSON data store with seed data (`data/db.json`). |
| `schema.sql` | Production PostgreSQL DDL: `users`, `merchants`, `deals`, `scratch_vouchers`, `crm_brand_leads`, `click_telemetry`, plus votes and a credit ledger. |
| `public/index.html` + `assets/app.js` + `assets/store.css` | Public storefront. Contains no admin/CRM links. |
| `public/admin.html` + `assets/admin.js` | Password-gated admin and CRM console. |
| `PLAYBOOK.md` | B2B monetization and GTM playbook. |

## API reference

**Public**
| Method | Route | Notes |
|---|---|---|
| GET | `/api/bootstrap` | Stores, live deals (merchant URLs stripped), vault cards (no codes), local deals, your credits |
| POST | `/api/deals/upvote` | `{id}` toggles your vote (one per shopper) |
| POST | `/api/deals/coupon` | `{id}` returns the promo code |
| GET | `/go/:slug` | Logs telemetry, increments counters, attaches `?tag=` (Amazon) or wraps in `linksredirect.com/?pub_id=…&url=…` (others), returns **302** |
| POST | `/api/vouchers/scratch` | `{id}` costs 10 credits, returns the decrypted code once |
| POST | `/api/vouchers/verify` | `{app,title,value,code}` deposits a card. Duplicate code → **409 Conflict**. +25 credits after admin approval. |

**Admin** (requires the `sp_admin` session cookie from `POST /api/admin/login`)
`GET /api/admin/overview` · `POST /api/admin/deals` · `DELETE /api/admin/deals/:id` · `POST /api/admin/ingest` · `POST /api/admin/vouchers/:id/approve|reject` · `DELETE /api/admin/vouchers/:id` · `POST/PATCH/DELETE /api/admin/crm[/:id]` · `POST /api/admin/logout`

## Security built in
- Raw merchant URLs never reach the browser; every outbound click goes through `/go/:slug`.
- Admin: constant-time password check, 5 login attempts per 15 minutes per IP, random 256-bit session token in an HttpOnly + SameSite cookie, 8-hour expiry, `noindex` and `robots.txt` exclusion.
- Strict CSP (`script-src 'self'`), `X-Frame-Options: DENY`, `nosniff`, and all user content HTML-escaped.
- Voucher codes: AES-256-GCM at rest plus a SHA-256 uniqueness hash; each card unlocks once; you can't scratch your own card.
- Rate limits on upvotes, coupon reveals, scratching, deposits and redirects.

## Going to production — checklist
1. Set `ADMIN_PASSWORD` (long, random), `VOUCHER_AES_KEY_HEX` (64 hex chars), `AMAZON_AFFILIATE_TAG`, `CUELINKS_PUBLISHER_ID`, `PUBLIC_BASE_URL`, and the Telegram token and channel. Add the bot as an admin of the channel.
2. Run behind HTTPS (Nginx/Caddy, Render, Railway or a VPS). Cookies become `Secure` automatically when the request is HTTPS (`trust proxy` is on).
3. **Database:** the JSON store is fine for launch and testing on a single server. Before scaling, load `schema.sql` into PostgreSQL (`psql $DATABASE_URL -f schema.sql`) and swap `db.js` for a `pg`-backed module. The record shapes already map 1:1 to the tables.
4. Admin sessions and rate limits live in memory, so move them to Redis if you run more than one instance.
5. Read the compliance notes at the end of `PLAYBOOK.md` (affiliate disclosure, UPI reward terms, DPDP).
