// Automated deal ingestion: dedupe by ASIN/SKU → filter <25% off → rank by discount → publish → broadcast.
// Usage: node deal_pipeline.js feed.json   (or POST /api/admin/ingest from the admin console)
const config = require('./config');
const db = require('./db');
const { randomId } = require('./crypto_util');
const telegram = require('./telegram_bot');

const CATEGORIES = ['Electronics', 'Fashion', 'Footwear', 'Watches', 'Beauty', 'Home', 'Grocery'];
const discountPct = (mrp, price) => (mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0);
// Accept https:// image links or files uploaded through the admin (/uploads/...)
function cleanImage(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^\/uploads\/[\w-]+\.(jpg|png|webp|gif)$/.test(s)) return s;
  try { const u = new URL(s); return u.protocol === 'https:' ? u.toString().slice(0, 1000) : ''; } catch { return ''; }
}
const keyOf = (d) => (d.asin ? 'ASIN:' + String(d.asin).trim().toUpperCase() : d.sku ? 'SKU:' + String(d.sku).trim().toUpperCase() : null);

function normalize(raw) {
  const mrp = Number(raw.mrp), price = Number(raw.price);
  if (!raw.title || !raw.url || !raw.merchant || !(mrp > 0) || !(price > 0) || price > mrp) return null;
  let url;
  try { url = new URL(raw.url); if (!/^https?:$/.test(url.protocol)) return null; } catch { return null; }
  return {
    title: String(raw.title).slice(0, 160),
    merchant: String(raw.merchant).toLowerCase(),
    category: CATEGORIES.includes(raw.category) ? raw.category : 'Electronics',
    mrp, price,
    asin: raw.asin ? String(raw.asin).trim().toUpperCase() : undefined,
    sku: raw.sku ? String(raw.sku).trim().toUpperCase() : undefined,
    url: url.toString(),
    couponCode: raw.couponCode ? String(raw.couponCode).slice(0, 40) : '',
    bankOffer: raw.bankOffer && Number(raw.bankOffer.amount) > 0 ? { label: String(raw.bankOffer.label || 'Bank offer').slice(0, 60), amount: Number(raw.bankOffer.amount) } : null,
    scratchMatch: Number(raw.scratchMatch) > 0 ? Number(raw.scratchMatch) : 0,
    emoji: raw.emoji || '🛍️',
    image: cleanImage(raw.image),
  };
}

async function ingest(rawDeals, { broadcast = true } = {}) {
  const state = db.load();
  const existing = new Set(state.deals.filter((d) => d.status === 'live').map(keyOf).filter(Boolean));
  const seenInBatch = new Set();
  const report = { received: rawDeals.length, invalid: 0, duplicates: 0, belowThreshold: 0, published: [] };

  const candidates = [];
  for (const raw of rawDeals) {
    const d = normalize(raw);
    if (!d) { report.invalid++; continue; }
    const k = keyOf(d);
    if (k && (existing.has(k) || seenInBatch.has(k))) { report.duplicates++; continue; }
    if (k) seenInBatch.add(k);
    const pct = discountPct(d.mrp, d.price);
    if (pct < config.MIN_DISCOUNT_PCT) { report.belowThreshold++; continue; }
    candidates.push({ ...d, _pct: pct });
  }

  candidates.sort((a, b) => b._pct - a._pct);
  for (const c of [...candidates].reverse()) { // unshift lowest first → highest discount ends on top
    delete c._pct;
    const deal = {
      id: randomId(6), slug: db.slugify(c.title), clicks: 0, heat: 1, successRate: 100, usedToday: 0,
      status: 'live', voters: [], createdAt: new Date().toISOString(), ...c,
    };
    state.deals.unshift(deal);
    report.published.push(deal);
  }
  report.published.reverse();
  db.save();

  if (broadcast && report.published.length) {
    report.telegram = await telegram.broadcastMany(report.published);
  }
  report.published = report.published.map((d) => ({ id: d.id, slug: d.slug, title: d.title }));
  return report;
}

module.exports = { ingest, discountPct, normalize, cleanImage };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error('Usage: node deal_pipeline.js feed.json'); process.exit(1); }
  const feed = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  db.init()
    .then(() => ingest(Array.isArray(feed) ? feed : feed.deals || []))
    .then(async (r) => { await db.shutdown(); console.log(JSON.stringify(r, null, 2)); })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
