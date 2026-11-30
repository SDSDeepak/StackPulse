(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
  const ago = (iso) => {
    const s = Math.max(1, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' hr ago';
    return Math.floor(s / 86400) + ' d ago';
  };

  const CATS = ['All Hot Deals', 'Scratch-Card Exchange', 'Local Dining & Spa', '70%+ Loot Deals', 'Electronics', 'Fashion', 'Footwear', 'Watches', 'Beauty', 'Home', 'Grocery'];
  const MOODS = ['All', 'Foodie & Buffets', 'Party Mode', 'Relax & Spa', 'Fun & Games', 'Instant Gift Cards'];
  const S = { data: null, cat: 'All Hot Deals', store: null, sort: 'hot', q: '', mood: 'All', city: 'Delhi-NCR' };

  async function api(url, body) {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status });
    return data;
  }
  let tt;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(tt);
    tt = setTimeout(() => t.classList.remove('on'), 2600);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch {}
      ta.remove(); return ok;
    }
  }
  function setCredits(me) {
    $('#cr').textContent = me.credits + ' Credits';
    $('#pend').textContent = me.pendingCredits ? `(+${me.pendingCredits} pending)` : '';
  }

  // ---------- Theme & city persistence ----------
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  function applyTheme(t) { document.documentElement.dataset.theme = t; $('#theme').textContent = t === 'dark' ? '🌙' : '☀️'; }
  applyTheme(store.get('sp_theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  $('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; applyTheme(t); store.set('sp_theme', t); };
  S.city = store.get('sp_city') || 'Delhi-NCR';
  $('#city').value = S.city;
  $('#city').onchange = (e) => { S.city = e.target.value; store.set('sp_city', S.city); renderLocal(); };

  // ---------- Ribbon ----------
  function renderRibbon() {
    $('#ribbon').innerHTML = CATS.map((c) => `<button class="chip ${c === S.cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  }
  $('#ribbon').onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    S.cat = b.dataset.cat; S.store = null; renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ---------- Stores ----------
  function renderStores() {
    $('#stores').innerHTML = S.data.merchants.map((m) => `
      <button class="store ${S.store === m.id ? 'on' : ''}" data-store="${esc(m.id)}" aria-pressed="${S.store === m.id}">
        <div class="sl" style="background:${esc(m.color)}">${esc(m.name[0])}</div>
        <b>${esc(m.name)}</b><span class="cb">${esc(m.cashback)}</span><span class="oc">${m.offers} active offer${m.offers === 1 ? '' : 's'}</span>
      </button>`).join('');
  }
  $('#stores').onclick = (e) => {
    const b = e.target.closest('.store'); if (!b) return;
    S.store = S.store === b.dataset.store ? null : b.dataset.store;
    if (S.store && !['All Hot Deals', '70%+ Loot Deals'].includes(S.cat) && !CATS.slice(4).includes(S.cat)) S.cat = 'All Hot Deals';
    renderAll();
    $('#sec-deals').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ---------- Deals ----------
  const merchantOf = (id) => S.data.merchants.find((m) => m.id === id) || { name: id, color: '#555' };
  function filteredDeals() {
    let list = S.data.deals.slice();
    if (S.store) list = list.filter((d) => d.merchant === S.store);
    if (S.cat === '70%+ Loot Deals') list = list.filter((d) => d.pctOff >= 70);
    else if (CATS.slice(4).includes(S.cat)) list = list.filter((d) => d.category === S.cat);
    if (S.q) list = list.filter((d) => (d.title + ' ' + d.merchant + ' ' + d.category).toLowerCase().includes(S.q));
    const sorters = { hot: (a, b) => b.heat - a.heat, off: (a, b) => b.pctOff - a.pctOff, new: (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) };
    return list.sort(sorters[S.sort]);
  }
  function dealCard(d) {
    const m = merchantOf(d.merchant);
    return `
    <article class="deal" data-id="${esc(d.id)}">
      <div class="dtop"><span class="mtag" style="background:${esc(m.color)}">${esc(m.name)}</span><span>🕒 ${ago(d.createdAt)}</span></div>
      <div class="dimg ${d.image ? 'hasimg' : ''}">${d.image ? `<img src="${esc(d.image)}" alt="${esc(d.title)}" loading="lazy" referrerpolicy="no-referrer">` : esc(d.emoji || '🛍️')}<div class="badges"><span class="bd off">${d.pctOff}% OFF</span><span class="bd save">Save ${inr(d.save)}</span></div></div>
      <div class="dbody">
        <div class="dtitle">${esc(d.title)}</div>
        <div class="stack">
          <div class="r"><span class="k"><i class="n">1</i>Store sale price</span><span><s>${inr(d.mrp)}</s><b>${inr(d.price)}</b></span></div>
          <div class="r"><span class="k"><i class="n">2</i>${d.bankOffer ? esc(d.bankOffer.label) : 'Bank / card rebate'}</span><span class="${d.bankOffer ? 'neg' : ''}">${d.bankOffer ? '− ' + inr(d.bankOffer.amount) : '—'}</span></div>
          <div class="r"><span class="k"><i class="n">3</i>Matched scratch voucher</span><span class="${d.scratchMatch ? 'neg' : ''}">${d.scratchMatch ? '− ' + inr(d.scratchMatch) : '—'}</span></div>
          <div class="net"><span>Net Effective Price</span><b>${inr(d.netPrice)}</b></div>
        </div>
        <div class="proof">✅ <b>${d.successRate}% Success</b> · ${d.usedToday} People Used Today</div>
        <div class="dact">
          <button class="heat ${d.voted ? 'on' : ''}" data-act="vote" aria-pressed="${d.voted}">🔥 ${d.heat}° Hot</button>
          <button class="coupon" data-act="coupon" ${d.hasCoupon ? '' : 'disabled'}>${d.hasCoupon ? '🎟️ Show Coupon' : 'No code needed'}</button>
          <a class="grab" href="/go/${encodeURIComponent(d.slug)}" target="_blank" rel="noopener nofollow sponsored">Grab Deal ↗</a>
        </div>
      </div>
    </article>`;
  }
  function renderDeals() {
    const show = !['Scratch-Card Exchange', 'Local Dining & Spa'].includes(S.cat);
    $('#sec-deals').hidden = !show;
    if (!show) return;
    const list = filteredDeals();
    const store = S.store ? merchantOf(S.store).name + ' · ' : '';
    $('#dealsTitle').textContent = S.cat === 'All Hot Deals' ? `🔥 ${store}Live Smart-Stack Deals` : `🔥 ${store}${S.cat}`;
    $('#deals').innerHTML = list.length ? list.map(dealCard).join('') : `<div class="empty">No deals match right now. Try another store, category or search.</div>`;
  }
  $$('.tab').forEach((t) => (t.onclick = () => { $$('.tab').forEach((x) => x.classList.toggle('on', x === t)); S.sort = t.dataset.sort; renderDeals(); }));
  $('#deals').onclick = async (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const id = btn.closest('.deal').dataset.id;
    const deal = S.data.deals.find((d) => d.id === id);
    if (btn.dataset.act === 'vote') {
      try {
        const r = await api('/api/deals/upvote', { id });
        deal.heat = r.heat; deal.voted = r.voted;
        btn.textContent = `🔥 ${r.heat}° Hot`; btn.classList.toggle('on', r.voted); btn.setAttribute('aria-pressed', r.voted);
      } catch (err) { toast(err.message); }
    }
    if (btn.dataset.act === 'coupon') {
      try {
        const { code } = await api('/api/deals/coupon', { id });
        btn.textContent = code; btn.classList.add('revealed');
        toast((await copy(code)) ? `Coupon ${code} copied to clipboard` : `Coupon: ${code}`);
      } catch (err) { toast(err.message); }
    }
  };

  // ---------- Scratch vault ----------
  function renderVault() {
    const show = ['All Hot Deals', 'Scratch-Card Exchange'].includes(S.cat);
    $('#sec-vault').hidden = !show;
    if (!show) return;
    let v = S.data.vault;
    if (S.q) v = v.filter((x) => (x.app + ' ' + x.title).toLowerCase().includes(S.q));
    $('#vault').innerHTML = v.length ? v.map((x) => `
      <div class="scard" data-id="${esc(x.id)}">
        <button class="face gold" data-act="scratch" aria-label="Scratch ${esc(x.app)} voucher for 10 credits">
          <span class="app">${esc(x.app)}</span>
          <span><span class="val">${x.value ? inr(x.value) : 'Reward'}</span><br><span class="tt">${esc(x.title)}</span></span>
          <span class="cta">✨ Scratch · 10 Credits</span>
        </button>
        <div class="face back"><small>${esc(x.app)} · ${esc(x.title)}</small><code></code><small>Copied to clipboard</small></div>
      </div>`).join('') : `<div class="empty">The vault is empty right now. Deposit an unused scratch card to earn credits!</div>`;
  }
  $('#vault').onclick = async (e) => {
    const b = e.target.closest('[data-act=scratch]'); if (!b) return;
    const card = b.closest('.scard');
    if (card.classList.contains('busy') || card.classList.contains('open')) return;
    card.classList.add('busy');
    try {
      const r = await api('/api/vouchers/scratch', { id: card.dataset.id });
      $('code', card).textContent = r.code;
      card.classList.add('open');
      S.data.me.credits = r.credits; setCredits(S.data.me);
      S.data.vault = S.data.vault.filter((x) => x.id !== card.dataset.id);
      toast((await copy(r.code)) ? `Unlocked! ${r.code} copied` : `Unlocked: ${r.code}`);
    } catch (err) {
      toast(err.message);
      if (err.status === 410) { S.data.vault = S.data.vault.filter((x) => x.id !== card.dataset.id); renderVault(); }
    } finally { card.classList.remove('busy'); }
  };

  const modal = $('#depModal');
  const openModal = () => { modal.classList.add('on'); $('input[name=title]', modal).focus(); };
  const closeModal = () => modal.classList.remove('on');
  $('#openDeposit').onclick = openModal;
  $('#depCancel').onclick = closeModal;
  modal.onclick = (e) => { if (e.target === modal) closeModal(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  $('#depForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type=submit]', e.target);
    btn.disabled = true;
    try {
      const r = await api('/api/vouchers/verify', f);
      S.data.me.pendingCredits = r.pendingCredits; setCredits(S.data.me);
      e.target.reset(); closeModal(); toast(r.message);
    } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  };

  // ---------- Local ----------
  function renderMoods() {
    $('#moods').innerHTML = MOODS.map((m) => `<button class="mood ${m === S.mood ? 'on' : ''}" data-mood="${esc(m)}">${esc(m === 'All' ? '✨ All Moods' : m)}</button>`).join('');
  }
  $('#moods').onclick = (e) => { const b = e.target.closest('.mood'); if (!b) return; S.mood = b.dataset.mood; renderMoods(); renderLocal(); };
  function renderLocal() {
    const show = ['All Hot Deals', 'Local Dining & Spa'].includes(S.cat);
    $('#sec-local').hidden = !show;
    if (!show) return;
    $('#localSub').textContent = `Best-value experiences in ${S.city}.`;
    let list = S.data.localDeals.filter((l) => l.city === S.city || (l.mood === 'Instant Gift Cards' && S.mood === 'Instant Gift Cards'));
    if (S.mood !== 'All') list = list.filter((l) => l.mood === S.mood);
    if (S.q) list = list.filter((l) => (l.title + ' ' + l.venue + ' ' + l.neighbourhood).toLowerCase().includes(S.q));
    $('#local').innerHTML = list.length ? list.map((l) => `
      <article class="local">
        <div class="lim">${esc(l.emoji)}</div>
        <div class="lb">
          <h4>${esc(l.title)}</h4>
          <div class="venue">${esc(l.venue)} · 📍 ${esc(l.neighbourhood)}</div>
          <div class="meta"><span class="st">★ ${l.rating}</span><span>${l.bought.toLocaleString('en-IN')} bought</span></div>
          <div class="pr"><b>${inr(l.price)}</b><s>${inr(l.mrp)}</s><em>${Math.round(((l.mrp - l.price) / l.mrp) * 100)}% OFF</em></div>
          <button class="claim" data-title="${esc(l.title)}">Claim Voucher Instantly</button>
        </div>
      </article>`).join('') : `<div class="empty">No ${S.mood === 'All' ? '' : esc(S.mood) + ' '}vouchers in ${esc(S.city)} yet. Try another mood or city.</div>`;
  }
  $('#local').onclick = (e) => { const b = e.target.closest('.claim'); if (b) toast('Voucher checkout is coming soon in your city!'); };

  // ---------- Search ----------
  let qt;
  $('#q').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); renderDeals(); renderVault(); renderLocal(); }, 120); };

  function renderAll() {
    $('#hero').hidden = S.cat !== 'All Hot Deals' || !!S.store;
    $('#sec-stores').hidden = ['Scratch-Card Exchange', 'Local Dining & Spa'].includes(S.cat);
    renderRibbon(); renderStores(); renderDeals(); renderVault(); renderMoods(); renderLocal();
  }

  async function boot() {
    try {
      S.data = await api('/api/bootstrap');
      setCredits(S.data.me);
      renderAll();
    } catch (err) {
      $('#deals').innerHTML = `<div class="empty">Could not load deals. Please refresh.</div>`;
    }
  }
  // fall back to the emoji if an image link is broken
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && img.closest('.dimg')) { const box = img.closest('.dimg'); box.classList.remove('hasimg'); img.replaceWith(document.createTextNode('🛍️')); }
  }, true);
  boot();
  setInterval(() => { if (!document.hidden) $$('.deal').length && renderDeals(); }, 60000); // refresh "x min ago"
})();
