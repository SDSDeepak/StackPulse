// ============================================================
//  StackPulse — One-File Master Configuration
//  Every value can be overridden by an environment variable of
//  the same name. NEVER commit real secrets — use a .env / host
//  secret manager in production.
// ============================================================
// Load .env (simple KEY=VALUE parser, no dependency). Real env vars take precedence.
try {
  require('fs').readFileSync(require('path').join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  });
} catch {}

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);

module.exports = {
  BRAND_NAME: env('BRAND_NAME', 'StackPulse'),
  PORT: Number(env('PORT', 3000)),
  PUBLIC_BASE_URL: env('PUBLIC_BASE_URL', 'http://localhost:3000'),

  // ---- Affiliate monetisation ----
  AMAZON_AFFILIATE_TAG: env('AMAZON_AFFILIATE_TAG', 'stackpulse-21'),
  CUELINKS_PUBLISHER_ID: env('CUELINKS_PUBLISHER_ID', '000000'),
  FOUNDER_UPI_ID: env('FOUNDER_UPI_ID', 'founder@upi'),

  // ---- Admin console ----
  ADMIN_PASSWORD: env('ADMIN_PASSWORD', 'change-me-now'),
  ADMIN_SESSION_HOURS: Number(env('ADMIN_SESSION_HOURS', 8)),

  // ---- Telegram broadcaster ----
  TELEGRAM_BOT_TOKEN: env('TELEGRAM_BOT_TOKEN', ''),
  TELEGRAM_CHANNEL_ID: env('TELEGRAM_CHANNEL_ID', ''), // e.g. @stackpulse_deals

  // ---- Voucher vault crypto ----
  // 32-byte key, hex (64 chars). Generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  VOUCHER_AES_KEY_HEX: env('VOUCHER_AES_KEY_HEX', ''),

  // ---- PulseCredits economy ----
  CREDITS_SIGNUP_BONUS: 30,
  CREDITS_SCRATCH_COST: 10,
  CREDITS_DEPOSIT_REWARD: 25,

  // ---- Deal pipeline rules ----
  MIN_DISCOUNT_PCT: 25,

  // ---- Storage ----
  DATA_FILE: env('DATA_FILE', __dirname + '/data/db.json'),
  DATABASE_URL: env('DATABASE_URL', ''), // PostgreSQL (see schema.sql)

  // ---- Microsoft SQL Server (set DB_DRIVER=mssql) ----
  DB_DRIVER: env('DB_DRIVER', 'json'),            // 'json' (file) or 'mssql'
  MSSQL_SERVER: env('MSSQL_SERVER', 'localhost'),
  MSSQL_INSTANCE: env('MSSQL_INSTANCE', ''),       // e.g. SQLEXPRESS (blank = default instance)
  MSSQL_PORT: Number(env('MSSQL_PORT', 0)),
  MSSQL_DATABASE: env('MSSQL_DATABASE', 'StackPulse'),
  MSSQL_USER: env('MSSQL_USER', ''),               // blank = Windows Authentication
  MSSQL_PASSWORD: env('MSSQL_PASSWORD', ''),
  MSSQL_ODBC_DRIVER: env('MSSQL_ODBC_DRIVER', 'ODBC Driver 18 for SQL Server'),
  MSSQL_ENCRYPT: env('MSSQL_ENCRYPT', 'false') === 'true',
};
