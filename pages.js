// Server-rendered SEO pages: /deal/:slug and /sitemap.xml
const config = require('./config');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const netOf = (d) => Math.max(0, d.price - (d.bankOffer?.amount || 0) - (d.scratchMatch || 0));
const pctOf = (d) => Math.round(((d.mrp - netOf(d)) / d.mrp) * 100);
const absUrl = (p) => (/^https?:\/\//.test(p) ? p : config.PUBLIC_BASE_URL.replace(/\/$/, '') + p);
// JSON inside <script type="application/ld+json"> must not be able to close the tag
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

function head({ title, desc, canonical, image }) {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#f4511e">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="product">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='24' fill='%23f4511e'/><text x='50' y='70' font-size='60' text-anchor='middle'>⚡</text></svg>">
<link rel="preload" href="/assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/store.css?v=2">
<script src="/assets/theme.js"></script>
</head>`;
}

function chrome(inner, { bodyClass = '' } = {}) {
  return `<body class="${bodyClass}">
<a class="skip" href="#main">Skip to content</a>
<header class="hdr" id="hdr"><div class="wrap"><div class="hdr-row">
  <a class="logo" href="/" aria-label="StackPulse home"><span class="logo-mark" aria-hidden="true">⚡</span><span>StackPulse<small>Stack every saving. Pay the least.</small></span></a>
  <a class="btn btn-sm hide-m" href="/" style="margin-left:auto">← All deals</a>
  <button class="icon-btn" id="theme" aria-label="Switch light or dark mode">🌙</button>
</div></div></header>
${inner}
<footer><div class="wrap"><div class="fl"><span>⚡ StackPulse</span><a href="/">All deals</a></div>
Prices and bank offers change often; confirm the final price on the store's checkout page. Some links are affiliate links: we may earn a commission at no extra cost to you.</div></footer>
<nav class="bnav" aria-label="Main">
  <a href="/" aria-current="true"><span class="i" aria-hidden="true">🏠</span>Home</a>
  <a href="/#loot"><span class="i" aria-hidden="true">⚡</span>Loot</a>
  <a href="/#scratch"><span class="i" aria-hidden="true">🎟️</span>Scratch</a>
  <a href="/#local"><span class="i" aria-hidden="true">📍</span>Local</a>
  <a href="/#saved"><span class="i" aria-hidden="true">❤️</span>Saved<span class="badge" id="savedBadge" hidden>0</span></a>
</nav>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script src="/assets/common.js?v=2"></script>
<script src="/assets/deal.js?v=2"></script>
</body></html>`;
}

function miniCard(d, m) {
  const net = netOf(d);
  const media = d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span aria-hidden="true">${esc(d.emoji || '🛍️')}</span>`;
  return `<article class="deal">
    <a class="d-media ${d.image ? 'hasimg' : ''}" href="/deal/${encodeURIComponent(d.slug)}" aria-hidden="true" tabindex="-1">${media}
      <div class="badges"><span class="bd bd-off">${pctOf(d)}% OFF</span></div></a>
    <div class="d-meta"><span class="mtag" style="--c:${esc(m?.color || '#555')}">${esc(m?.name || d.merchant)}</span></div>
    <div class="d-body">
      <h3 class="d-title" style="margin:0"><a href="/deal/${encodeURIComponent(d.slug)}">${esc(d.title)}</a></h3>
      <div class="stack"><div class="net" style="border:0;margin:0;padding:0"><span>Net price</span><b class="tnum">${inr(net)}</b></div></div>
    </div></article>`;
}

function dealPage(deal, state) {
  const m = state.merchants.find((x) => x.id === deal.merchant) || { name: deal.merchant, color: '#555' };
  const net = netOf(deal), pct = pctOf(deal), save = deal.mrp - net;
  const canonical = absUrl('/deal/' + deal.slug);
  const image = deal.image ? absUrl(deal.image) : '';
  const title = `${deal.title} at ${inr(net)} (${pct}% off) — ${m.name} deal | StackPulse`;
  const desc = `${deal.title}: ${inr(deal.price)} on ${m.name} (MRP ${inr(deal.mrp)})${deal.bankOffer ? `, ${deal.bankOffer.label} −${inr(deal.bankOffer.amount)}` : ''}${deal.scratchMatch ? `, scratch voucher −${inr(deal.scratchMatch)}` : ''}. Net effective price ${inr(net)} — save ${inr(save)}.`;
  const similar = state.deals.filter((d) => d.status === 'live' && d.id !== deal.id && (d.category === deal.category || d.merchant === deal.merchant))
    .sort((a, b) => b.heat - a.heat).slice(0, 4);
  const voteCount = (deal.voters || []).length;

  const ld = {
    '@context': 'https://schema.org', '@type': 'Product', name: deal.title, category: deal.category,
    ...(image ? { image } : {}), brand: { '@type': 'Brand', name: m.name },
    offers: { '@type': 'Offer', price: String(deal.price), priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: canonical, seller: { '@type': 'Organization', name: m.name } },
  };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Deals', item: absUrl('/') },
    { '@type': 'ListItem', position: 2, name: deal.category, item: absUrl('/') },
    { '@type': 'ListItem', position: 3, name: deal.title, item: canonical },
  ] };

  const steps = [
    `Tap <b>Grab Deal</b> — you'll go to ${esc(m.name)} with the deal already open.`,
    deal.couponCode ? `Apply coupon <b>${esc(deal.couponCode)}</b> at checkout (tap <b>Show code</b> to copy it).` : `No coupon needed — the sale price is already applied.`,
    deal.bankOffer ? `Pay with the right card: <b>${esc(deal.bankOffer.label)}</b> saves another ${inr(deal.bankOffer.amount)}.` : null,
    deal.scratchMatch ? `Use a matching scratch voucher from the <a href="/#scratch" style="color:var(--brand-text);font-weight:700;text-decoration:underline">StackPulse vault</a> for ${inr(deal.scratchMatch)} more off.` : null,
    `Your final price should be about <b>${inr(net)}</b>. Prices change fast — check the total before paying.`,
  ].filter(Boolean);

  const inner = `
<main class="wrap" id="main" data-deal="${esc(deal.id)}" data-slug="${esc(deal.slug)}">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Deals</a><span aria-hidden="true">›</span><a href="/">${esc(deal.category)}</a><span aria-hidden="true">›</span><span aria-current="page">${esc(deal.title.length > 48 ? deal.title.slice(0, 48) + '…' : deal.title)}</span></nav>
  <div class="pd">
    <div class="pd-media ${deal.image ? 'hasimg' : ''}">
      ${deal.image ? `<img src="${esc(deal.image)}" alt="${esc(deal.title)}" referrerpolicy="no-referrer">` : `<span aria-hidden="true">${esc(deal.emoji || '🛍️')}</span>`}
      <div class="badges"><span class="bd bd-off">${pct}% OFF</span><span class="bd bd-save">Save ${inr(save)}</span></div>
    </div>
    <div>
      <div class="pd-tags"><span class="mtag" style="--c:${esc(m.color)}">${esc(m.name)}</span><span>${esc(deal.category)}</span><span>· 🕒 <time datetime="${esc(deal.createdAt)}" data-ago="${esc(deal.createdAt)}">recently</time></span></div>
      <h1>${esc(deal.title)}</h1>
      <div class="proof"><span class="dot" aria-hidden="true"></span><b>${deal.successRate}% success</b> · ${deal.usedToday} people used today · ${voteCount} vote${voteCount === 1 ? '' : 's'}</div>
      <div class="pd-price tnum"><span class="big">${inr(net)}</span><s>${inr(deal.mrp)}</s><span class="bd bd-off" style="font-size:13px">${pct}% OFF</span></div>
      <div class="stack" aria-label="Price breakdown">
        <div class="r"><span class="k"><i class="n">1</i><span>Store sale price</span></span><span class="tnum"><s>${inr(deal.mrp)}</s><b>${inr(deal.price)}</b></span></div>
        <div class="r"><span class="k"><i class="n">2</i><span>${deal.bankOffer ? esc(deal.bankOffer.label) : 'Bank / card rebate'}</span></span><span class="tnum ${deal.bankOffer ? 'neg' : ''}">${deal.bankOffer ? '−' + inr(deal.bankOffer.amount) : '—'}</span></div>
        <div class="r"><span class="k"><i class="n">3</i><span>Matched scratch voucher</span></span><span class="tnum ${deal.scratchMatch ? 'neg' : ''}">${deal.scratchMatch ? '−' + inr(deal.scratchMatch) : '—'}</span></div>
        <div class="net"><span>Net effective price</span><b class="tnum">${inr(net)}</b></div>
      </div>
      <div class="pd-cta">
        <a class="grab" href="/go/${encodeURIComponent(deal.slug)}" target="_blank" rel="noopener nofollow sponsored">Grab Deal on ${esc(m.name)} ↗</a>
        <button class="coupon" id="couponBtn" ${deal.couponCode ? '' : 'disabled'}>${deal.couponCode ? '🎟️ Show coupon code' : 'No code needed'}</button>
      </div>
      <div class="pd-row">
        <button class="heat" id="voteBtn" aria-pressed="false">🔥 ${deal.heat}° Hot</button>
        <button class="btn" id="saveBtn" aria-pressed="false">🤍 Save</button>
        <button class="btn" id="shareBtn">📤 Share</button>
      </div>
      <div class="card-box"><h2>How to get this price</h2><ol class="steps">${steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>
        <p class="note">Bank offers usually need a minimum cart value and apply only on eligible cards. Scratch vouchers are single-use.</p></div>
    </div>
  </div>
  ${similar.length ? `<section class="blk" aria-labelledby="h-sim"><div class="sec-h"><div><h2 id="h-sim">Similar deals</h2><p>More from ${esc(deal.category)} and ${esc(m.name)}.</p></div></div>
    <div class="grid">${similar.map((d) => miniCard(d, state.merchants.find((x) => x.id === d.merchant))).join('')}</div></section>` : ''}
</main>
<div class="mobile-cta"><div><small style="color:var(--ink-3);font-size:11px">Net price</small><div class="mp tnum">${inr(net)}</div></div><a class="grab" href="/go/${encodeURIComponent(deal.slug)}" target="_blank" rel="noopener nofollow sponsored">Grab Deal ↗</a></div>
<script type="application/ld+json">${ldJson(ld)}</script>
<script type="application/ld+json">${ldJson(crumbs)}</script>`;
  return head({ title, desc, canonical, image }) + chrome(inner, { bodyClass: 'has-mcta' });
}

function notFound() {
  return head({ title: 'Deal not found | StackPulse', desc: 'This deal has expired or was removed.', canonical: absUrl('/') }) +
    chrome(`<main class="wrap" id="main"><div class="empty" style="margin:48px 0"><div class="em">⌛</div><h1 style="font-size:22px;margin:0 0 8px">This deal has ended</h1><p>It may have sold out or been removed. Here are today's live deals instead.</p><p><a class="btn btn-primary" href="/">See live deals</a></p></div></main>`);
}

function sitemap(state) {
  const urls = [{ loc: absUrl('/'), lastmod: new Date().toISOString() }]
    .concat(state.deals.filter((d) => d.status === 'live').map((d) => ({ loc: absUrl('/deal/' + d.slug), lastmod: d.createdAt })));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${esc(String(u.lastmod).slice(0, 10))}</lastmod></url>`).join('\n')}\n</urlset>\n`;
}

module.exports = { dealPage, notFound, sitemap };
