// ============================================================
//  StackPulse — Unified Node.js Backend
//  Public storefront (/) + private Admin & B2B CRM console (/admin)
// ============================================================
const path = require('path');
const express = require('express');
const config = require('./config');
const db = require('./db');
const { hashCode, normalizeCode, encrypt, decrypt, safeEqual, randomId } = require('./crypto_util');
const pipeline = require('./deal_pipeline');
const telegram = require('./telegram_bot');
const pages = require('./pages');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(path.dirname(config.DATA_FILE), 'uploads');
const fs = require('fs');
const CRM_STAGES = ['Prospect', 'Contacted', 'Demo Booked', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'];
const TIERS = { 'Launchpad Boost': 14999, 'Growth Scratch Scale': 29999, 'Enterprise Hybrid': 19999 };

// ---------- Security headers ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  next();
});

// ---------- Cookies ----------
const parseCookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=').map(decodeURIComponent)).filter((p) => p[0]));
function setCookie(req, res, name, value, maxAgeSec, extra = '') {
  const secure = req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}${extra}`);
}

// ---------- Anonymous shopper identity + PulseCredits ----------
function getUser(req, res) {
  const s = db.load();
  let uid = parseCookies(req).sp_uid;
  if (!uid || !/^[a-f0-9]{32}$/.test(uid) || !s.users[uid]) {
    uid = randomId(16);
    s.users[uid] = { id: uid, credits: config.CREDITS_SIGNUP_BONUS, pendingCredits: 0, createdAt: new Date().toISOString() };
    setCookie(req, res, 'sp_uid', uid, 60 * 60 * 24 * 365);
    db.save();
  }
  return s.users[uid];
}

// ---------- Simple in-memory rate limiter ----------
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key) || { n: 0, reset: now + windowMs };
  if (now > b.reset) { b.n = 0; b.reset = now + windowMs; }
  b.n++;
  buckets.set(key, b);
  return b.n <= max;
}
const limiter = (name, max, windowMs) => (req, res, next) =>
  rateLimit(`${name}:${req.ip}`, max, windowMs) ? next() : res.status(429).json({ error: 'Too many requests. Please slow down.' });

// ---------- Public data shaping (never leak raw merchant URLs) ----------
const netPrice = (d) => Math.max(0, d.price - (d.bankOffer?.amount || 0) - (d.scratchMatch || 0));
function publicDeal(d, uid) {
  const net = netPrice(d);
  return {
    id: d.id, slug: d.slug, title: d.title, merchant: d.merchant, category: d.category, emoji: d.emoji, image: d.image || '',
    mrp: d.mrp, price: d.price, bankOffer: d.bankOffer, scratchMatch: d.scratchMatch,
    netPrice: net, save: d.mrp - net, pctOff: Math.round(((d.mrp - net) / d.mrp) * 100),
    hasCoupon: !!d.couponCode, heat: d.heat, voted: (d.voters || []).includes(uid),
    successRate: d.successRate, usedToday: d.usedToday, createdAt: d.createdAt,
  };
}
const publicVoucher = (v) => ({ id: v.id, app: v.app, title: v.title, value: v.value, createdAt: v.createdAt });

// ============================================================
//  PUBLIC API
// ============================================================
app.get('/api/bootstrap', (req, res) => {
  const s = db.load();
  const user = getUser(req, res);
  const live = s.deals.filter((d) => d.status === 'live');
  res.json({
    brand: config.BRAND_NAME,
    me: { credits: user.credits, pendingCredits: user.pendingCredits },
    economy: { scratchCost: config.CREDITS_SCRATCH_COST, depositReward: config.CREDITS_DEPOSIT_REWARD },
    merchants: s.merchants.map((m) => ({ id: m.id, name: m.name, cashback: m.cashback, color: m.color, offers: live.filter((d) => d.merchant === m.id).length })),
    deals: live.map((d) => publicDeal(d, user.id)),
    vault: s.vouchers.filter((v) => v.status === 'approved' && !v.claimedBy).map(publicVoucher),
    localDeals: s.localDeals,
  });
});

app.get('/api/me', (req, res) => {
  const u = getUser(req, res);
  res.json({ credits: u.credits, pendingCredits: u.pendingCredits });
});

app.post('/api/deals/upvote', limiter('upvote', 60, 60000), (req, res) => {
  const s = db.load();
  const user = getUser(req, res);
  const deal = s.deals.find((d) => d.id === req.body?.id && d.status === 'live');
  if (!deal) return res.status(404).json({ error: 'Deal not found' });
  deal.voters = deal.voters || [];
  if (deal.voters.includes(user.id)) {
    deal.voters = deal.voters.filter((v) => v !== user.id);
    deal.heat = Math.max(0, deal.heat - 1);
  } else {
    deal.voters.push(user.id);
    deal.heat += 1;
  }
  db.save();
  res.json({ heat: deal.heat, voted: deal.voters.includes(user.id) });
});

app.post('/api/deals/coupon', limiter('coupon', 60, 60000), (req, res) => {
  const deal = db.load().deals.find((d) => d.id === req.body?.id && d.status === 'live');
  if (!deal || !deal.couponCode) return res.status(404).json({ error: 'No coupon for this deal' });
  res.json({ code: deal.couponCode });
});

// ---------- Outbound affiliate redirector + telemetry ----------
function affiliateUrl(deal, merchant) {
  const u = new URL(deal.url);
  if (merchant?.network === 'amazon' || /(^|\.)amazon\.in$/.test(u.hostname)) {
    u.searchParams.set('tag', config.AMAZON_AFFILIATE_TAG);
    return u.toString();
  }
  return `https://linksredirect.com/?pub_id=${encodeURIComponent(config.CUELINKS_PUBLISHER_ID)}&url=${encodeURIComponent(u.toString())}`;
}

app.get('/go/:slug', limiter('go', 120, 60000), (req, res) => {
  const s = db.load();
  const deal = s.deals.find((d) => d.slug === req.params.slug && d.status === 'live');
  if (!deal) return res.redirect(302, '/');
  const merchant = s.merchants.find((m) => m.id === deal.merchant);
  const uid = parseCookies(req).sp_uid || null;

  deal.clicks = (deal.clicks || 0) + 1;
  s.totals.outboundClicks = (s.totals.outboundClicks || 0) + 1;
  const hay = (deal.title + ' ' + deal.merchant).toLowerCase();
  s.crmLeads.forEach((l) => { if (l.merchantMatch && hay.includes(l.merchantMatch.toLowerCase())) l.clicks = (l.clicks || 0) + 1; });
  s.clicks.push({ ts: new Date().toISOString(), dealId: deal.id, slug: deal.slug, merchant: deal.merchant, category: deal.category, uid, referer: (req.get('referer') || '').slice(0, 200), ua: (req.get('user-agent') || '').slice(0, 120) });
  if (s.clicks.length > 20000) s.clicks.splice(0, s.clicks.length - 20000);
  db.save();

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
  res.redirect(302, affiliateUrl(deal, merchant));
});

// ---------- Scratch-Reward Exchange ----------
app.post('/api/vouchers/scratch', limiter('scratch', 20, 60000), (req, res) => {
  const s = db.load();
  const user = getUser(req, res);
  const v = s.vouchers.find((x) => x.id === req.body?.id);
  if (!v || v.status !== 'approved' || v.claimedBy) return res.status(410).json({ error: 'This card was already scratched by someone else.' });
  if (v.depositorId === user.id) return res.status(400).json({ error: 'You cannot scratch your own deposited card.' });
  if (user.credits < config.CREDITS_SCRATCH_COST) return res.status(402).json({ error: `You need ${config.CREDITS_SCRATCH_COST} PulseCredits. Deposit a scratch card to earn more.` });
  user.credits -= config.CREDITS_SCRATCH_COST;
  v.claimedBy = user.id;
  v.claimedAt = new Date().toISOString();
  db.save();
  res.json({ code: decrypt(v.codeEnc), credits: user.credits });
});

app.post('/api/vouchers/verify', limiter('deposit', 10, 60 * 60000), (req, res) => {
  const s = db.load();
  const user = getUser(req, res);
  const { app: appName, title, value, code } = req.body || {};
  const APPS = ['Google Pay', 'PhonePe', 'CRED', 'Paytm'];
  const clean = normalizeCode(code);
  if (!APPS.includes(appName)) return res.status(400).json({ error: 'Choose Google Pay, PhonePe, CRED or Paytm.' });
  if (!/^[A-Z0-9\-]{4,40}$/.test(clean)) return res.status(400).json({ error: 'Promo code must be 4–40 letters, digits or dashes.' });
  if (!title || String(title).trim().length < 4) return res.status(400).json({ error: 'Describe the offer (e.g. "₹100 off Swiggy").' });
  const h = hashCode(clean);
  if (s.vouchers.some((v) => v.codeHash === h)) return res.status(409).json({ error: 'Duplicate: this code has already been submitted.' });
  s.vouchers.unshift({
    id: randomId(6), app: appName, title: String(title).trim().slice(0, 80), value: Math.max(0, Math.min(5000, Number(value) || 0)),
    codeHash: h, codeEnc: encrypt(clean), status: 'pending', depositorId: user.id, claimedBy: null, createdAt: new Date().toISOString(),
  });
  user.pendingCredits += config.CREDITS_DEPOSIT_REWARD;
  db.save();
  res.status(201).json({ ok: true, message: `Submitted! +${config.CREDITS_DEPOSIT_REWARD} PulseCredits will be credited after verification.`, pendingCredits: user.pendingCredits });
});

// ============================================================
//  ADMIN AUTH
// ============================================================
const adminSessions = new Map(); // token -> expiresAt
function requireAdmin(req, res, next) {
  const t = parseCookies(req).sp_admin;
  const exp = t && adminSessions.get(t);
  if (!exp || exp < Date.now()) { if (t) adminSessions.delete(t); return res.status(401).json({ error: 'Admin login required' }); }
  next();
}

app.post('/api/admin/login', limiter('login', 5, 15 * 60000), (req, res) => {
  const pw = String(req.body?.password || '');
  if (!pw || !safeEqual(pw, config.ADMIN_PASSWORD)) return res.status(401).json({ error: 'Invalid password' });
  const token = randomId(32);
  adminSessions.set(token, Date.now() + config.ADMIN_SESSION_HOURS * 3600000);
  setCookie(req, res, 'sp_admin', token, config.ADMIN_SESSION_HOURS * 3600);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  adminSessions.delete(parseCookies(req).sp_admin);
  setCookie(req, res, 'sp_admin', '', 0);
  res.json({ ok: true });
});
app.get('/api/admin/session', requireAdmin, (req, res) => res.json({ ok: true }));

// ============================================================
//  ADMIN API
// ============================================================
app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const s = db.load();
  const since = Date.now() - 24 * 3600000;
  const clicks24 = s.clicks.filter((c) => Date.parse(c.ts) > since);
  const by = (arr, k) => arr.reduce((m, c) => ((m[c[k]] = (m[c[k]] || 0) + 1), m), {});
  res.json({
    kpis: {
      outboundClicks: s.totals.outboundClicks || 0, clicks24h: clicks24.length, liveDeals: s.deals.filter((d) => d.status === 'live').length,
      pendingVouchers: s.vouchers.filter((v) => v.status === 'pending').length, vaultLive: s.vouchers.filter((v) => v.status === 'approved' && !v.claimedBy).length,
      vouchersClaimed: s.vouchers.filter((v) => v.claimedBy).length, shoppers: Object.keys(s.users).length,
      pipelineValue: s.crmLeads.filter((l) => !['Lost'].includes(l.stage)).reduce((a, l) => a + (Number(l.value) || 0), 0),
      wonMRR: s.crmLeads.filter((l) => l.stage === 'Won').reduce((a, l) => a + (Number(l.value) || 0), 0),
    },
    deals: s.deals.map((d) => ({ ...d, voters: undefined, netPrice: netPrice(d) })),
    vouchers: s.vouchers.map((v) => ({ id: v.id, app: v.app, title: v.title, value: v.value, status: v.status, claimed: !!v.claimedBy, createdAt: v.createdAt, code: decrypt(v.codeEnc), codeHash: v.codeHash.slice(0, 16) + '…' })),
    telemetry: { byMerchant: by(s.clicks, 'merchant'), byCategory: by(s.clicks, 'category'), recent: s.clicks.slice(-50).reverse() },
    crm: { stages: CRM_STAGES, tiers: TIERS, leads: s.crmLeads },
    merchants: s.merchants.map((m) => ({ id: m.id, name: m.name })),
  });
});

app.post('/api/admin/deals', requireAdmin, async (req, res) => {
  const d = pipeline.normalize(req.body || {});
  if (!d) return res.status(400).json({ error: 'Title, merchant, valid http(s) URL, MRP and sale price (≤ MRP) are required.' });
  const s = db.load();
  const deal = { id: randomId(6), slug: db.slugify(d.title), clicks: 0, heat: 1, successRate: 100, usedToday: 0, status: 'live', voters: [], createdAt: new Date().toISOString(), ...d };
  s.deals.unshift(deal);
  db.save();
  const tg = req.body.broadcast === false ? { skipped: true } : await telegram.broadcastDeal(deal);
  res.status(201).json({ ok: true, deal: { id: deal.id, slug: deal.slug }, telegram: tg });
});
// ---------- Deal images: upload (raw body) + attach to a deal ----------
const IMG_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  if (buf.slice(0, 3).toString() === 'GIF') return 'gif';
  return null;
}
app.post('/api/admin/upload', requireAdmin, express.raw({ type: Object.keys(IMG_TYPES), limit: '3mb' }), (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'Choose a JPG, PNG, WEBP or GIF image (max 3 MB).' });
  const ext = sniffImage(buf);
  if (!ext) return res.status(400).json({ error: 'That file is not a valid image.' });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const name = `${Date.now().toString(36)}-${randomId(4)}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  res.status(201).json({ url: '/uploads/' + name });
});
app.patch('/api/admin/deals/:id', requireAdmin, (req, res) => {
  const deal = db.load().deals.find((d) => d.id === req.params.id);
  if (!deal) return res.status(404).json({ error: 'Not found' });
  if (req.body?.image !== undefined) {
    const img = pipeline.cleanImage(req.body.image);
    if (req.body.image && !img) return res.status(400).json({ error: 'Image must be an https:// link or an uploaded image.' });
    deal.image = img;
  }
  db.save();
  res.json({ ok: true, image: deal.image });
});
app.delete('/api/admin/deals/:id', requireAdmin, (req, res) => {
  const s = db.load();
  const i = s.deals.findIndex((d) => d.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Not found' });
  s.deals.splice(i, 1);
  db.save();
  res.json({ ok: true });
});
app.post('/api/admin/ingest', requireAdmin, async (req, res) => {
  const list = Array.isArray(req.body) ? req.body : req.body?.deals;
  if (!Array.isArray(list)) return res.status(400).json({ error: 'Send a JSON array of deals' });
  res.json(await pipeline.ingest(list, { broadcast: req.query.broadcast !== 'false' }));
});

app.post('/api/admin/vouchers/:id/:action(approve|reject)', requireAdmin, (req, res) => {
  const s = db.load();
  const v = s.vouchers.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  if (v.status !== 'pending') return res.status(400).json({ error: 'Already moderated' });
  const depositor = s.users[v.depositorId];
  if (depositor) depositor.pendingCredits = Math.max(0, depositor.pendingCredits - config.CREDITS_DEPOSIT_REWARD);
  if (req.params.action === 'approve') {
    v.status = 'approved';
    if (depositor) depositor.credits += config.CREDITS_DEPOSIT_REWARD;
  } else v.status = 'rejected';
  db.save();
  res.json({ ok: true, status: v.status });
});
app.delete('/api/admin/vouchers/:id', requireAdmin, (req, res) => {
  const s = db.load();
  s.vouchers = s.vouchers.filter((v) => v.id !== req.params.id);
  db.save();
  res.json({ ok: true });
});

app.post('/api/admin/crm', requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.brand) return res.status(400).json({ error: 'Brand is required' });
  const lead = {
    id: randomId(6), brand: String(b.brand).slice(0, 80), contact: String(b.contact || '').slice(0, 80), email: String(b.email || '').slice(0, 120),
    tier: TIERS[b.tier] ? b.tier : 'Launchpad Boost', stage: CRM_STAGES.includes(b.stage) ? b.stage : 'Prospect',
    value: Number(b.value) || TIERS[b.tier] || 14999, clicks: 0, merchantMatch: String(b.merchantMatch || '').slice(0, 40), notes: String(b.notes || '').slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  db.load().crmLeads.unshift(lead);
  db.save();
  res.status(201).json(lead);
});
app.patch('/api/admin/crm/:id', requireAdmin, (req, res) => {
  const lead = db.load().crmLeads.find((l) => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (b.stage && CRM_STAGES.includes(b.stage)) lead.stage = b.stage;
  if (b.tier && TIERS[b.tier]) lead.tier = b.tier;
  if (b.value !== undefined) lead.value = Number(b.value) || 0;
  if (b.notes !== undefined) lead.notes = String(b.notes).slice(0, 500);
  if (b.merchantMatch !== undefined) lead.merchantMatch = String(b.merchantMatch).slice(0, 40);
  db.save();
  res.json(lead);
});
app.delete('/api/admin/crm/:id', requireAdmin, (req, res) => {
  const s = db.load();
  s.crmLeads = s.crmLeads.filter((l) => l.id !== req.params.id);
  db.save();
  res.json({ ok: true });
});

// ============================================================
//  PAGES — strict route separation
// ============================================================
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/admin', (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});
app.get('/deal/:slug', (req, res) => {
  const s = db.load();
  const deal = s.deals.find((d) => d.slug === req.params.slug && d.status === 'live');
  res.setHeader('Cache-Control', 'public, max-age=60');
  if (!deal) return res.status(404).type('html').send(pages.notFound());
  res.type('html').send(pages.dealPage(deal, s));
});
app.get('/sitemap.xml', (req, res) => res.type('application/xml').send(pages.sitemap(db.load())));
app.get(['/index.html', '/admin.html'], (req, res) => res.redirect(301, req.path === '/admin.html' ? '/admin' : '/'));
app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '1h', index: false }));
app.use('/uploads', (req, res, next) => (/^\/[\w-]+\.(jpg|png|webp|gif)$/.test(req.path) ? next() : res.status(404).end()),
  express.static(UPLOAD_DIR, { maxAge: '7d', index: false, dotfiles: 'deny' }));
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /deal/\nDisallow: /admin\nDisallow: /api/\nDisallow: /go/\n\nSitemap: ${config.PUBLIC_BASE_URL.replace(/\/$/, '')}/sitemap.xml\n`));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.type === 'entity.parse.failed' ? 'Invalid JSON' : 'Server error' });
});

const stop = () => db.shutdown().finally(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

if (require.main === module) {
  db.init().then((driver) => {
    app.listen(config.PORT, () => {
      console.log(`${config.BRAND_NAME} running → storefront http://localhost:${config.PORT}/  ·  admin http://localhost:${config.PORT}/admin`);
      console.log(`Database: ${driver === 'mssql' ? `SQL Server → ${config.MSSQL_SERVER}${config.MSSQL_INSTANCE ? '\\' + config.MSSQL_INSTANCE : ''} / ${config.MSSQL_DATABASE}` : 'JSON file ' + config.DATA_FILE}`);
      if (config.ADMIN_PASSWORD === 'change-me-now') console.warn('⚠  Set ADMIN_PASSWORD before going live.');
    });
  }).catch((e) => {
    console.error('\n[db] Could not connect to the database:', e.message);
    console.error('    Check the MSSQL_* settings in .env (see README → SQL Server).');
    process.exit(1);
  });
} else {
  db.load();
}
module.exports = app;
