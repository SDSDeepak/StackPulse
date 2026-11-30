// Lightweight JSON data store (zero-setup dev mode).
// Production: migrate to PostgreSQL using schema.sql — the record shapes mirror those tables.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { hashCode, encrypt, randomId } = require('./crypto_util');

let state = null;
let saveTimer = null;
let mssql = null;          // set when DB_DRIVER=mssql
let saving = null, pending = false;

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + '-' + randomId(3);
const minsAgo = (m) => new Date(Date.now() - m * 60000).toISOString();

function seed() {
  const merchants = [
    { id: 'amazon', name: 'Amazon', cashback: 'Up to 13% Cashback', color: '#ff9900', network: 'amazon', domain: 'amazon.in' },
    { id: 'flipkart', name: 'Flipkart', cashback: 'Up to 9% Cashback', color: '#2874f0', network: 'cuelinks', domain: 'flipkart.com' },
    { id: 'myntra', name: 'Myntra', cashback: 'Up to 11% Cashback', color: '#ff3f6c', network: 'cuelinks', domain: 'myntra.com' },
    { id: 'ajio', name: 'AJIO', cashback: 'Up to 10% Cashback', color: '#2c4152', network: 'cuelinks', domain: 'ajio.com' },
    { id: 'nykaa', name: 'Nykaa', cashback: 'Up to 8% Cashback', color: '#fc2779', network: 'cuelinks', domain: 'nykaa.com' },
    { id: 'croma', name: 'Croma', cashback: 'Up to 5% Cashback', color: '#00a19a', network: 'cuelinks', domain: 'croma.com' },
    { id: 'bigbasket', name: 'BigBasket', cashback: 'Up to 6% Cashback', color: '#84c225', network: 'cuelinks', domain: 'bigbasket.com' },
  ];
  const d = (o) => ({
    id: randomId(6), slug: slugify(o.title), clicks: 0, heat: 50, successRate: 95, usedToday: 10,
    couponCode: '', bankOffer: null, scratchMatch: 0, status: 'live', voters: [], ...o,
  });
  const deals = [
    d({ title: 'boAt Airdopes 141 TWS Earbuds, 42H Playback', merchant: 'amazon', category: 'Electronics', mrp: 4490, price: 1099, bankOffer: { label: 'HDFC Card 10% instant', amount: 110 }, scratchMatch: 50, couponCode: 'BOAT50', heat: 215, successRate: 98, usedToday: 64, emoji: '🎧', asin: 'B09N3ZNHTY', url: 'https://www.amazon.in/dp/B09N3ZNHTY', createdAt: minsAgo(1) }),
    d({ title: 'Samsung Galaxy M35 5G (8GB/128GB)', merchant: 'amazon', category: 'Electronics', mrp: 24499, price: 14999, bankOffer: { label: 'ICICI Card ₹1,500 off', amount: 1500 }, scratchMatch: 100, heat: 342, successRate: 96, usedToday: 121, emoji: '📱', asin: 'B0D3HTXYZ1', url: 'https://www.amazon.in/dp/B0D3HTXYZ1', createdAt: minsAgo(6) }),
    d({ title: 'Puma Men Running Shoes — Softride', merchant: 'myntra', category: 'Footwear', mrp: 5999, price: 1679, bankOffer: { label: 'Myntra Kotak 10%', amount: 168 }, scratchMatch: 75, couponCode: 'MYNTRA200', heat: 188, successRate: 92, usedToday: 47, emoji: '👟', sku: 'MYN-PUMA-SR1', url: 'https://www.myntra.com/sports-shoes/puma/1234567', createdAt: minsAgo(12) }),
    d({ title: 'Fastrack Analog Watch — Minimalist Black', merchant: 'ajio', category: 'Watches', mrp: 2995, price: 749, bankOffer: { label: 'AJIO Wallet 5% back', amount: 37 }, scratchMatch: 40, heat: 96, successRate: 90, usedToday: 22, emoji: '⌚', sku: 'AJIO-FTR-38051', url: 'https://www.ajio.com/fastrack/p/38051', createdAt: minsAgo(25) }),
    d({ title: 'Minimalist 10% Niacinamide Serum 30ml', merchant: 'nykaa', category: 'Beauty', mrp: 599, price: 389, bankOffer: { label: 'Nykaa Cashback 5%', amount: 19 }, scratchMatch: 30, couponCode: 'GLOW15', heat: 77, successRate: 97, usedToday: 88, emoji: '🧴', sku: 'NYK-MIN-NIA30', url: 'https://www.nykaa.com/minimalist-niacinamide/p/111', createdAt: minsAgo(40) }),
    d({ title: 'Philips HL7756 750W Mixer Grinder', merchant: 'flipkart', category: 'Home', mrp: 6795, price: 3299, bankOffer: { label: 'Axis Flipkart 5% back', amount: 165 }, scratchMatch: 60, heat: 151, successRate: 94, usedToday: 35, emoji: '🍹', sku: 'FK-PHL-HL7756', url: 'https://www.flipkart.com/philips-hl7756/p/itm123', createdAt: minsAgo(55) }),
    d({ title: 'LG 1.5 Ton 5 Star Inverter Split AC', merchant: 'croma', category: 'Electronics', mrp: 78990, price: 39990, bankOffer: { label: 'SBI Card ₹3,000 off', amount: 3000 }, scratchMatch: 200, heat: 289, successRate: 91, usedToday: 18, emoji: '❄️', sku: 'CRM-LG-AC15', url: 'https://www.croma.com/lg-ac/p/250000', createdAt: minsAgo(80) }),
    d({ title: 'Levi\'s Men Slim Fit Jeans 511', merchant: 'myntra', category: 'Fashion', mrp: 3999, price: 1199, bankOffer: null, scratchMatch: 50, couponCode: 'LEVI300', heat: 130, successRate: 89, usedToday: 51, emoji: '👖', sku: 'MYN-LEV-511', url: 'https://www.myntra.com/jeans/levis/7654321', createdAt: minsAgo(120) }),
    d({ title: 'Tata Sampann Toor Dal 1kg (Pack of 2)', merchant: 'bigbasket', category: 'Grocery', mrp: 480, price: 329, bankOffer: { label: 'BB Paytm UPI ₹25', amount: 25 }, scratchMatch: 20, heat: 44, successRate: 99, usedToday: 140, emoji: '🛒', sku: 'BB-TATA-TOOR2', url: 'https://www.bigbasket.com/pd/40000/', createdAt: minsAgo(150) }),
    d({ title: 'Wakefit Orthopedic Memory Foam Pillow', merchant: 'amazon', category: 'Home', mrp: 2499, price: 599, bankOffer: { label: 'Amazon Pay ICICI 5%', amount: 30 }, scratchMatch: 25, heat: 63, successRate: 95, usedToday: 29, emoji: '🛏️', asin: 'B07WPILLOW', url: 'https://www.amazon.in/dp/B07WPILLOW', createdAt: minsAgo(200) }),
  ];
  const v = (app, title, code, value, status = 'approved') => ({
    id: randomId(6), app, title, value, codeHash: hashCode(code), codeEnc: encrypt(code), status,
    depositorId: 'seed', claimedBy: null, createdAt: minsAgo(Math.floor(Math.random() * 300)),
  });
  const vouchers = [
    v('Google Pay', '₹150 off on Myntra (min ₹999)', 'GPAYMYN150X', 150),
    v('PhonePe', 'Flat ₹100 off Swiggy Instamart', 'PPSWG100Q7', 100),
    v('CRED', '20% off Nykaa up to ₹300', 'CREDNYK20Z', 300),
    v('Paytm', '₹75 cashback on BigBasket', 'PTMBB75LK', 75),
    v('Google Pay', '₹200 off on Ajio (min ₹1,499)', 'GPAJIO200M', 200),
    v('PhonePe', '₹50 off on Zomato Gold', 'PPZOM50G3', 50),
    v('CRED', '₹500 off boAt.com (min ₹2,999)', 'CREDBOAT5H', 500),
    v('Paytm', '₹120 off on Flipkart Fashion', 'PTMFKF120', 120),
  ];
  const L = (city, mood, title, venue, hood, rating, bought, mrp, price, emoji) => ({ id: randomId(6), city, mood, title, venue, neighbourhood: hood, rating, bought, mrp, price, emoji });
  const localDeals = [
    L('Delhi-NCR', 'Foodie & Buffets', 'Unlimited Lunch Buffet + Mocktail', 'Barbeque Nation', 'Connaught Place', 4.4, 3120, 1199, 799, '🍢'),
    L('Delhi-NCR', 'Relax & Spa', '60-min Swedish Full Body Massage', 'O2 Spa', 'Saket', 4.3, 1840, 3500, 1899, '💆'),
    L('Delhi-NCR', 'Fun & Games', '10 Games Bowling + Arcade Pass', 'Smaaash', 'Gurugram Cyber Hub', 4.2, 960, 1500, 749, '🎳'),
    L('Delhi-NCR', 'Party Mode', 'Couple Entry + 2 Drinks', 'Lord of the Drinks', 'Rajouri Garden', 4.1, 720, 2500, 1499, '🎉'),
    L('Mumbai', 'Foodie & Buffets', 'Weekend Sunday Brunch', 'Jamjar Diner', 'Bandra West', 4.5, 1410, 1800, 1199, '🥞'),
    L('Mumbai', 'Relax & Spa', 'Aroma Therapy 75-min', 'Four Fountains Spa', 'Andheri West', 4.4, 2210, 3900, 2299, '🕯️'),
    L('Mumbai', 'Fun & Games', 'Trampoline Park 1-hr', 'Bounce', 'Lower Parel', 4.3, 880, 900, 549, '🤸'),
    L('Bengaluru', 'Foodie & Buffets', 'Unlimited Dinner Buffet', 'AB\'s Absolute Barbecues', 'Koramangala', 4.6, 4020, 1299, 899, '🍖'),
    L('Bengaluru', 'Party Mode', 'Pint Pitcher + Starter Combo', 'Toit', 'Indiranagar', 4.5, 1980, 1600, 999, '🍻'),
    L('Bengaluru', 'Relax & Spa', 'Deep Tissue Massage 60-min', 'Tattva Spa', 'Whitefield', 4.4, 1300, 3200, 1799, '🌿'),
    L('Hyderabad', 'Foodie & Buffets', 'Hyderabadi Biryani Feast for 2', 'Paradise', 'Secunderabad', 4.3, 5100, 900, 599, '🍛'),
    L('Hyderabad', 'Fun & Games', 'Go-Karting 8 Laps', 'Kart Attack', 'Gachibowli', 4.2, 640, 1000, 650, '🏎️'),
    L('Pune', 'Foodie & Buffets', 'Seafood Thali Unlimited', 'Malaka Spice', 'Koregaon Park', 4.4, 1220, 1100, 749, '🦐'),
    L('Pune', 'Party Mode', 'Friday Night DJ Entry + Drink', 'High Spirits', 'Koregaon Park', 4.2, 830, 1200, 699, '🪩'),
    L('Mumbai', 'Instant Gift Cards', 'Amazon Pay Gift Card ₹1,000', 'Amazon', 'Online · All Cities', 4.8, 9800, 1000, 960, '🎁'),
    L('Delhi-NCR', 'Instant Gift Cards', 'Myntra Gift Card ₹2,000', 'Myntra', 'Online · All Cities', 4.7, 6400, 2000, 1900, '🎁'),
  ];
  const crmLeads = [
    { id: randomId(6), brand: 'The Whole Truth', contact: 'Growth Lead', email: 'growth@example.com', tier: 'Launchpad Boost', stage: 'Contacted', value: 14999, clicks: 0, merchantMatch: '', notes: 'Protein bars — D2C', createdAt: minsAgo(3000) },
    { id: randomId(6), brand: 'boAt', contact: 'Brand Partnerships', email: 'partners@example.com', tier: 'Enterprise Hybrid', stage: 'Proposal Sent', value: 19999, clicks: 0, merchantMatch: 'boAt', notes: 'Wants CPS on earbuds', createdAt: minsAgo(6000) },
    { id: randomId(6), brand: 'Minimalist', contact: 'Performance Mktg', email: 'pm@example.com', tier: 'Growth Scratch Scale', stage: 'Negotiation', value: 29999, clicks: 0, merchantMatch: 'Minimalist', notes: 'Scratch vault sampling', createdAt: minsAgo(9000) },
  ];
  return { merchants, deals, vouchers, localDeals, crmLeads, users: {}, clicks: [], totals: { outboundClicks: 0 } };
}

// Async start-up: connect to SQL Server (if enabled) and load data into memory.
async function init() {
  if (config.DB_DRIVER !== 'mssql') { load(); return 'json'; }
  mssql = require('./db_mssql');
  await mssql.connect();
  if (await mssql.isEmpty()) {
    // First run on SQL Server: import existing JSON data (if any), else seed demo data
    let fromFile = null;
    try { fromFile = JSON.parse(fs.readFileSync(config.DATA_FILE, 'utf8')); } catch {}
    state = fromFile || seed();
    await mssql.saveAll(state);
    console.log(`[db] SQL Server initialised (${fromFile ? 'imported ' + config.DATA_FILE : 'demo data'}).`);
  } else {
    state = await mssql.loadAll();
  }
  return 'mssql';
}

function load() {
  if (state) return state;
  try {
    state = JSON.parse(fs.readFileSync(config.DATA_FILE, 'utf8'));
  } catch {
    state = seed();
    flush();
  }
  return state;
}
function flush() {
  if (mssql) return flushSql();
  fs.mkdirSync(path.dirname(config.DATA_FILE), { recursive: true });
  const tmp = config.DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  fs.renameSync(tmp, config.DATA_FILE);
}
async function flushSql() {
  if (saving) { pending = true; return saving; }
  saving = mssql.saveAll(state).catch((e) => console.error('[db] SQL save failed:', e.message)).finally(() => {
    saving = null;
    if (pending) { pending = false; flushSql(); }
  });
  return saving;
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, mssql ? 400 : 150);
}
async function shutdown() {
  clearTimeout(saveTimer);
  if (mssql) { await flushSql(); while (saving) await saving; await mssql.close(); } else if (state) flush();
}
module.exports = { init, load, save, flush, shutdown, slugify };
