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

## SQL Server (Microsoft SQL Server 2016+)

StackPulse can store everything in SQL Server instead of the JSON file.

**Windows, one click:** double-click **`SETUP-SQL.bat`**. It:
1. finds your SQL Server instance (default or named, e.g. `SQLEXPRESS`) and the ODBC driver,
2. writes `DB_DRIVER=mssql` + `MSSQL_*` settings into `.env`,
3. creates the **`StackPulse`** database and its `sp_*` tables,
4. imports your existing `data/db.json` on the first run,
5. saves a log to `sql_setup_log.txt`.

Then start the site with `START-StackPulse.bat` as usual.

**Settings (`.env`):**
```
DB_DRIVER=mssql
MSSQL_SERVER=localhost
MSSQL_INSTANCE=            # blank = default instance, or e.g. SQLEXPRESS
MSSQL_DATABASE=StackPulse
MSSQL_USER=                # blank = Windows Authentication (uses ODBC Driver 18 + msnodesqlv8)
MSSQL_PASSWORD=            # only for SQL logins
MSSQL_ODBC_DRIVER=ODBC Driver 18 for SQL Server
```

Tables created: `sp_merchants`, `sp_deals`, `sp_scratch_vouchers` (SHA-256 hash unique index + AES-256 code), `sp_local_deals`, `sp_crm_brand_leads`, `sp_users`, `sp_click_telemetry`, `sp_settings`. You can browse them in SSMS. The app keeps a fast in-memory copy and writes every change to SQL Server within half a second (in a transaction).

To go back to the JSON file, set `DB_DRIVER=json`.

## Project layout

| File | Purpose |
|---|---|
| `config.js` | **One-file master config**: brand name, Amazon tag, Cuelinks ID, founder UPI, admin password, Telegram token/channel, AES key. Every value can be overridden by an env var of the same name. |
| `server.js` | Unified backend: public API, `/go/:slug` redirector, voucher vault, admin auth and admin API, security headers, rate limits. |
| `deal_pipeline.js` | Ingestion: dedupe by ASIN/SKU → drop deals under 25% off → rank by discount → publish → Telegram broadcast. CLI: `node deal_pipeline.js sample_feed.json` |
| `telegram_bot.js` | Telegram Bot API broadcaster (HTML-formatted deal posts, rate-limit friendly). |
| `crypto_util.js` | `SHA-256(UPPERCASE(TRIM(code)))` dedupe hash and AES-256-GCM encryption of voucher codes. |
| `db.js` | Data layer: JSON file (`data/db.json`) by default, or SQL Server when `DB_DRIVER=mssql`. Seeds demo data on first run. |
| `db_mssql.js` | SQL Server persistence: creates the database/tables and syncs data with MERGE + OPENJSON. |
| `SETUP-SQL.bat` / `scripts/sql-check.js` | One-click SQL Server detection, configuration and connection test. |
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
