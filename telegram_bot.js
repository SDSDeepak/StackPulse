// Telegram channel broadcaster — posts newly published deals via the Bot API.
const config = require('./config');

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

function formatDeal(deal) {
  const net = Math.max(0, deal.price - (deal.bankOffer?.amount || 0) - (deal.scratchMatch || 0));
  const off = Math.round(((deal.mrp - net) / deal.mrp) * 100);
  const link = `${config.PUBLIC_BASE_URL}/go/${deal.slug}`;
  return [
    `🔥 <b>${esc(deal.title)}</b>`,
    `🏬 ${esc(deal.merchant.toUpperCase())} · ${esc(deal.category)}`,
    `💰 Sale: <b>${inr(deal.price)}</b> <s>${inr(deal.mrp)}</s>`,
    deal.bankOffer ? `🏦 ${esc(deal.bankOffer.label)}: −${inr(deal.bankOffer.amount)}` : null,
    deal.scratchMatch ? `🎟️ Scratch voucher: −${inr(deal.scratchMatch)}` : null,
    `✅ <b>Net Effective: ${inr(net)}</b> (${off}% OFF)`,
    deal.couponCode ? `🏷️ Code: <code>${esc(deal.couponCode)}</code>` : null,
    `👉 ${link}`,
  ].filter(Boolean).join('\n');
}

async function broadcastDeal(deal) {
  if (!config.TELEGRAM_BOT_TOKEN || !config.TELEGRAM_CHANNEL_ID) {
    return { ok: false, skipped: true, reason: 'Telegram not configured' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: config.TELEGRAM_CHANNEL_ID, text: formatDeal(deal), parse_mode: 'HTML', disable_web_page_preview: false }),
    });
    const data = await res.json();
    if (!data.ok) console.warn('[telegram] send failed:', data.description);
    return { ok: !!data.ok, error: data.description };
  } catch (e) {
    console.warn('[telegram] error:', e.message);
    return { ok: false, error: e.message };
  }
}

async function broadcastMany(deals, delayMs = 1200) {
  const results = [];
  for (const d of deals) {
    results.push(await broadcastDeal(d));
    await new Promise((r) => setTimeout(r, delayMs)); // stay under Telegram's per-chat rate limit
  }
  return results;
}

module.exports = { broadcastDeal, broadcastMany, formatDeal };
