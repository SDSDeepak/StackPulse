// ============================================================
//  StackPulse — Microsoft SQL Server persistence
//  Keeps the app's fast in-memory model and mirrors it into real
//  SQL Server tables (MERGE via OPENJSON). Loads everything back on start.
//  Enable with DB_DRIVER=mssql in .env  (see README → "SQL Server").
// ============================================================
const config = require('./config');

// ---- Table definitions: js field → [sql column, sql type] ----
const T = {
  merchants: { table: 'sp_merchants', key: 'id', cols: {
    id: ['id', 'NVARCHAR(32)'], name: ['name', 'NVARCHAR(80)'], cashback: ['cashback', 'NVARCHAR(60)'],
    color: ['color', 'NVARCHAR(9)'], network: ['network', 'NVARCHAR(20)'], domain: ['domain', 'NVARCHAR(120)'] } },
  deals: { table: 'sp_deals', key: 'id', cols: {
    id: ['id', 'NVARCHAR(32)'], slug: ['slug', 'NVARCHAR(100)'], title: ['title', 'NVARCHAR(200)'], merchant: ['merchant', 'NVARCHAR(32)'],
    category: ['category', 'NVARCHAR(30)'], mrp: ['mrp', 'DECIMAL(12,2)'], price: ['price', 'DECIMAL(12,2)'],
    bankLabel: ['bank_label', 'NVARCHAR(80)'], bankAmount: ['bank_amount', 'DECIMAL(12,2)'], scratchMatch: ['scratch_match', 'DECIMAL(12,2)'],
    couponCode: ['coupon_code', 'NVARCHAR(40)'], emoji: ['emoji', 'NVARCHAR(16)'], asin: ['asin', 'NVARCHAR(20)'], sku: ['sku', 'NVARCHAR(60)'],
    url: ['url', 'NVARCHAR(2000)'], heat: ['heat', 'INT'], successRate: ['success_rate', 'INT'], usedToday: ['used_today', 'INT'],
    clicks: ['clicks', 'INT'], status: ['status', 'NVARCHAR(12)'], image: ['image_url', 'NVARCHAR(1000)'], createdAt: ['created_at', 'DATETIMEOFFSET'], voters: ['voters_json', 'NVARCHAR(MAX)'] } },
  vouchers: { table: 'sp_scratch_vouchers', key: 'id', cols: {
    id: ['id', 'NVARCHAR(32)'], app: ['issuer_app', 'NVARCHAR(20)'], title: ['offer_title', 'NVARCHAR(100)'], value: ['value_inr', 'DECIMAL(12,2)'],
    codeHash: ['code_sha256', 'CHAR(64)'], codeEnc: ['code_aes256_enc', 'NVARCHAR(400)'], status: ['status', 'NVARCHAR(12)'],
    depositorId: ['depositor_id', 'NVARCHAR(64)'], claimedBy: ['claimed_by', 'NVARCHAR(64)'], claimedAt: ['claimed_at', 'DATETIMEOFFSET'],
    createdAt: ['created_at', 'DATETIMEOFFSET'] } },
  localDeals: { table: 'sp_local_deals', key: 'id', cols: {
    id: ['id', 'NVARCHAR(32)'], city: ['city', 'NVARCHAR(30)'], mood: ['mood', 'NVARCHAR(30)'], title: ['title', 'NVARCHAR(150)'],
    venue: ['venue', 'NVARCHAR(120)'], neighbourhood: ['neighbourhood', 'NVARCHAR(80)'], rating: ['rating', 'DECIMAL(3,1)'],
    bought: ['bought_count', 'INT'], mrp: ['mrp', 'DECIMAL(12,2)'], price: ['price', 'DECIMAL(12,2)'], emoji: ['emoji', 'NVARCHAR(16)'] } },
  crmLeads: { table: 'sp_crm_brand_leads', key: 'id', cols: {
    id: ['id', 'NVARCHAR(32)'], brand: ['brand_name', 'NVARCHAR(80)'], contact: ['contact_name', 'NVARCHAR(80)'], email: ['contact_email', 'NVARCHAR(120)'],
    tier: ['tier', 'NVARCHAR(30)'], stage: ['stage', 'NVARCHAR(20)'], value: ['monthly_value_inr', 'INT'], clicks: ['attributed_clicks', 'INT'],
    merchantMatch: ['click_match_keyword', 'NVARCHAR(40)'], notes: ['notes', 'NVARCHAR(500)'], createdAt: ['created_at', 'DATETIMEOFFSET'] } },
  users: { table: 'sp_users', key: 'id', cols: {
    id: ['id', 'NVARCHAR(64)'], credits: ['pulse_credits', 'INT'], pendingCredits: ['pending_credits', 'INT'], createdAt: ['created_at', 'DATETIMEOFFSET'] } },
};

let sql = null;
let pool = null;

function buildConfig(database) {
  const trusted = !config.MSSQL_USER;
  if (trusted) {
    // Windows Authentication through the ODBC driver (needs the msnodesqlv8 package)
    const server = config.MSSQL_INSTANCE ? `${config.MSSQL_SERVER}\\${config.MSSQL_INSTANCE}` : config.MSSQL_SERVER;
    return {
      connectionString: `Driver={${config.MSSQL_ODBC_DRIVER}};Server=${server};Database=${database};Trusted_Connection=yes;TrustServerCertificate=yes;Encrypt=${config.MSSQL_ENCRYPT ? 'yes' : 'no'};`,
    };
  }
  return {
    server: config.MSSQL_SERVER, database, user: config.MSSQL_USER, password: config.MSSQL_PASSWORD,
    port: config.MSSQL_PORT || undefined,
    options: { instanceName: config.MSSQL_INSTANCE || undefined, encrypt: config.MSSQL_ENCRYPT, trustServerCertificate: true },
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
  };
}

async function connect() {
  sql = config.MSSQL_USER ? require('mssql') : require('mssql/msnodesqlv8');
  // 1) make sure the database exists
  const master = await new sql.ConnectionPool(buildConfig('master')).connect();
  const db = config.MSSQL_DATABASE.replace(/[^\w]/g, '');
  await master.request().query(`IF DB_ID(N'${db}') IS NULL CREATE DATABASE [${db}]`);
  await master.close();
  // 2) connect to it and create tables
  pool = await new sql.ConnectionPool(buildConfig(db)).connect();
  for (const def of Object.values(T)) {
    const colsSql = Object.values(def.cols).map(([c, t]) => `[${c}] ${t}${c === def.key ? ' NOT NULL PRIMARY KEY' : ' NULL'}`).join(', ');
    await pool.request().query(`IF OBJECT_ID(N'dbo.${def.table}', N'U') IS NULL CREATE TABLE dbo.${def.table} (${colsSql})`);
    // add any columns introduced by newer versions (e.g. image_url)
    for (const [c, t] of Object.values(def.cols)) {
      await pool.request().query(`IF COL_LENGTH(N'dbo.${def.table}', N'${c}') IS NULL ALTER TABLE dbo.${def.table} ADD [${c}] ${t} NULL`);
    }
  }
  await pool.request().query(`
    IF OBJECT_ID(N'dbo.sp_click_telemetry', N'U') IS NULL CREATE TABLE dbo.sp_click_telemetry (
      id BIGINT IDENTITY(1,1) PRIMARY KEY, ts DATETIMEOFFSET NOT NULL, deal_id NVARCHAR(32), slug NVARCHAR(100), merchant NVARCHAR(32),
      category NVARCHAR(30), uid NVARCHAR(64), referer NVARCHAR(200), user_agent NVARCHAR(160));
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_sp_clicks_ts') CREATE INDEX ix_sp_clicks_ts ON dbo.sp_click_telemetry(ts DESC);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ux_sp_voucher_hash') CREATE UNIQUE INDEX ux_sp_voucher_hash ON dbo.sp_scratch_vouchers(code_sha256);
    IF OBJECT_ID(N'dbo.sp_settings', N'U') IS NULL CREATE TABLE dbo.sp_settings (k NVARCHAR(50) PRIMARY KEY, v NVARCHAR(MAX));`);
  return pool;
}

// ---- JS record <-> row ----
function toRow(name, rec) {
  const out = {};
  for (const [f, [c]] of Object.entries(T[name].cols)) {
    let v;
    if (f === 'bankLabel') v = rec.bankOffer ? rec.bankOffer.label : null;
    else if (f === 'bankAmount') v = rec.bankOffer ? rec.bankOffer.amount : null;
    else if (f === 'voters') v = JSON.stringify(rec.voters || []);
    else v = rec[f];
    out[c] = v === undefined ? null : v;
  }
  return out;
}
function fromRow(name, row) {
  const rec = {};
  for (const [f, [c, t]] of Object.entries(T[name].cols)) {
    let v = row[c];
    if (v instanceof Date) v = v.toISOString();
    else if (/DECIMAL/.test(t) && v !== null) v = Number(v);
    if (f === 'bankLabel' || f === 'bankAmount') continue;
    if (f === 'voters') { try { v = JSON.parse(v || '[]'); } catch { v = []; } }
    if (v === null && ['asin', 'sku', 'claimedBy', 'claimedAt'].includes(f)) { if (f === 'claimedBy') rec[f] = null; continue; }
    rec[f] = v === null ? (/INT|DECIMAL/.test(t) ? 0 : '') : v;
  }
  if (name === 'deals') rec.bankOffer = row.bank_amount != null && Number(row.bank_amount) > 0 ? { label: row.bank_label || 'Bank offer', amount: Number(row.bank_amount) } : null;
  return rec;
}

async function loadAll() {
  const state = { users: {}, clicks: [], totals: { outboundClicks: 0 } };
  for (const name of ['merchants', 'deals', 'vouchers', 'localDeals', 'crmLeads']) {
    const order = T[name].cols.createdAt ? ' ORDER BY created_at DESC' : '';
    const r = await pool.request().query(`SELECT * FROM dbo.${T[name].table}${order}`);
    state[name] = r.recordset.map((row) => fromRow(name, row));
  }
  const u = await pool.request().query('SELECT * FROM dbo.sp_users');
  u.recordset.forEach((row) => { const rec = fromRow('users', row); state.users[rec.id] = rec; });
  const c = await pool.request().query('SELECT TOP 20000 * FROM dbo.sp_click_telemetry ORDER BY id DESC');
  state.clicks = c.recordset.reverse().map((r) => ({ ts: r.ts.toISOString(), dealId: r.deal_id, slug: r.slug, merchant: r.merchant, category: r.category, uid: r.uid, referer: r.referer, ua: r.user_agent, _saved: true }));
  const s = await pool.request().query("SELECT v FROM dbo.sp_settings WHERE k = 'totals'");
  if (s.recordset[0]) { try { state.totals = JSON.parse(s.recordset[0].v); } catch {} }
  return state;
}
async function isEmpty() {
  const r = await pool.request().query('SELECT (SELECT COUNT(*) FROM dbo.sp_merchants) + (SELECT COUNT(*) FROM dbo.sp_deals) AS n');
  return r.recordset[0].n === 0;
}

// MERGE one whole collection: insert new, update changed, delete removed
async function syncTable(req, name, records) {
  const def = T[name];
  const cols = Object.values(def.cols);
  const json = JSON.stringify(records.map((r) => toRow(name, r)));
  const withClause = cols.map(([c, t]) => `[${c}] ${t} '$.${c}'`).join(', ');
  const setClause = cols.filter(([c]) => c !== def.key).map(([c]) => `T.[${c}] = S.[${c}]`).join(', ');
  const colList = cols.map(([c]) => `[${c}]`).join(', ');
  const srcList = cols.map(([c]) => `S.[${c}]`).join(', ');
  await req().input('j', sql.NVarChar(sql.MAX), json).query(`
    MERGE dbo.${def.table} AS T
    USING (SELECT * FROM OPENJSON(@j) WITH (${withClause})) AS S ON T.[${def.key}] = S.[${def.key}]
    WHEN MATCHED THEN UPDATE SET ${setClause}
    WHEN NOT MATCHED BY TARGET THEN INSERT (${colList}) VALUES (${srcList})
    WHEN NOT MATCHED BY SOURCE THEN DELETE;`);
}

async function saveAll(state) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  const req = () => new sql.Request(tx);
  try {
    for (const name of ['merchants', 'deals', 'vouchers', 'localDeals', 'crmLeads']) await syncTable(req, name, state[name]);
    await syncTable(req, 'users', Object.values(state.users));
    const fresh = state.clicks.filter((c) => !c._saved);
    if (fresh.length) {
      const rows = fresh.map((c) => ({ ts: c.ts, deal_id: c.dealId, slug: c.slug, merchant: c.merchant, category: c.category, uid: c.uid, referer: c.referer, user_agent: c.ua }));
      await req().input('j', sql.NVarChar(sql.MAX), JSON.stringify(rows)).query(`
        INSERT INTO dbo.sp_click_telemetry (ts, deal_id, slug, merchant, category, uid, referer, user_agent)
        SELECT ts, deal_id, slug, merchant, category, uid, referer, user_agent FROM OPENJSON(@j) WITH (
          ts DATETIMEOFFSET '$.ts', deal_id NVARCHAR(32) '$.deal_id', slug NVARCHAR(100) '$.slug', merchant NVARCHAR(32) '$.merchant',
          category NVARCHAR(30) '$.category', uid NVARCHAR(64) '$.uid', referer NVARCHAR(200) '$.referer', user_agent NVARCHAR(160) '$.user_agent')`);
      fresh.forEach((c) => { c._saved = true; });
    }
    await req().input('v', sql.NVarChar(sql.MAX), JSON.stringify(state.totals)).query(`
      MERGE dbo.sp_settings AS T USING (SELECT 'totals' AS k, @v AS v) AS S ON T.k = S.k
      WHEN MATCHED THEN UPDATE SET v = S.v WHEN NOT MATCHED THEN INSERT (k, v) VALUES (S.k, S.v);`);
    await tx.commit();
  } catch (e) {
    try { await tx.rollback(); } catch {}
    throw e;
  }
}

module.exports = { connect, loadAll, saveAll, isEmpty, close: () => pool && pool.close() };
