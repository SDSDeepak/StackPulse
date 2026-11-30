(() => {
  'use strict';
  const { $, $$, esc, inr, ago, store, api, toast, copy, confetti, saved, modal, vote, reveal, setCredits } = SP;

  const CATS = ['All Hot Deals', 'Saved', 'Scratch-Card Exchange', 'Local Dining & Spa', '70%+ Loot Deals', 'Electronics', 'Fashion', 'Footwear', 'Watches', 'Beauty', 'Home', 'Grocery'];
  const PRODUCT_CATS = CATS.slice(5);
  const MOODS = ['All', 'Foodie & Buffets', 'Party Mode', 'Relax & Spa', 'Fun & Games', 'Instant Gift Cards'];
  const NAV = { home: 'All Hot Deals', loot: '70%+ Loot Deals', scratch: 'Scratch-Card Exchange', local: 'Local Dining & Spa', saved: 'Saved' };
  const PAGE = 12;
  const S = { data: null, cat: 'All Hot Deals', store: null, sort: 'hot', q: '', mood: 'All', city: store.get('sp_city', 'Delhi-NCR'), price: '', off: 0, bank: false, coupon: false, shown: PAGE };

  // ---------- skeletons ----------
  $('#deals').innerHTML = Array.from({ length: 8 }, () => `
    <div class="deal skel" aria-hidden="true"><div class="d-media"><div class="sk"></div></div>
      <div class="d-body"><div class="sk" style="height:14px;width:40%;margin-top:8px"></div><div class="sk" style="height:16px"></div><div class="sk" style="height:16px;width:70%"></div>
      <div class="sk" style="height:88px"></div><div class="sk" style="height:44px"></div></div></div>`).join('');

  // ---------- city ----------
  $('#city').value = S.city;
  $('#city').onchange = (e) => { S.city = e.target.value; store.set('sp_city', S.city); renderLocal(); toast(`Showing vouchers in ${S.city}`); };

  // ---------- ribbon ----------
  function renderRibbon() {
    $('#ribbon').innerHTML = CATS.map((c) => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${c === S.cat}">${c === 'Saved' ? '❤️ ' : ''}${esc(c)}${c === 'Saved' && saved.list().length ? ` (${saved.list().length})` : ''}</button>`).join('');
  }
  function setCat(cat, scroll = true) {
    S.cat = cat; S.store = null; S.shown = PAGE;
    renderAll();
    $$('.bnav button').forEach((b) => b.setAttribute('aria-current', NAV[b.dataset.nav] === cat));
    if (scroll) {
      const target = cat === 'Scratch-Card Exchange' ? '#sec-vault' : cat === 'Local Dining & Spa' ? '#sec-local' : cat === 'All Hot Deals' ? null : '#sec-deals';
      if (target) $(target).scrollIntoView({ behavior: 'smooth', block: 'start' }); else window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
  $('#ribbon').onclick = (e) => { const b = e.target.closest('.chip'); if (b) setCat(b.dataset.cat); };
  $$('.bnav button').forEach((b) => (b.onclick = () => setCat(NAV[b.dataset.nav])));

  // ---------- stores ----------
  function renderStores() {
    $('#stores').innerHTML = S.data.merchants.map((m) => `
      <button class="store" data-store="${esc(m.id)}" aria-pressed="${S.store === m.id}">
        <div class="sl" style="background:${esc(m.color)}" aria-hidden="true">${esc(m.name[0])}</div>
        <b>${esc(m.name)}</b><span class="cb">${esc(m.cashback)}</span><span class="oc">${m.offers} active offer${m.offers === 1 ? '' : 's'}</span>
      </button>`).join('');
  }
  $('#stores').onclick = (e) => {
    const b = e.target.closest('.store'); if (!b) return;
    S.store = S.store === b.dataset.store ? null : b.dataset.store; S.shown = PAGE;
    if (!['All Hot Deals', '70%+ Loot Deals', ...PRODUCT_CATS].includes(S.cat)) S.cat = 'All Hot Deals';
    renderAll();
    $('#sec-deals').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ---------- filters / sort ----------
  const merchantOf = (id) => S.data.merchants.find((m) => m.id === id) || { name: id, color: '#555' };
  function filtered() {
    let l = S.data.deals.slice();
    if (S.cat === 'Saved') { const ids = saved.list(); return ids.map((id) => l.find((d) => d.id === id)).filter(Boolean); }
    if (S.store) l = l.filter((d) => d.merchant === S.store);
    if (S.cat === '70%+ Loot Deals') l = l.filter((d) => d.pctOff >= 70);
    else if (PRODUCT_CATS.includes(S.cat)) l = l.filter((d) => d.category === S.cat);
    if (S.q) l = l.filter((d) => (d.title + ' ' + merchantOf(d.merchant).name + ' ' + d.category).toLowerCase().includes(S.q));
    if (S.price) { const [a, b] = S.price.split('-').map((x) => (x === '' ? Infinity : Number(x))); l = l.filter((d) => d.netPrice >= a && d.netPrice <= b); }
    if (S.off) l = l.filter((d) => d.pctOff >= S.off);
    if (S.bank) l = l.filter((d) => d.bankOffer);
    if (S.coupon) l = l.filter((d) => d.hasCoupon);
    const sorters = { hot: (a, b) => b.heat - a.heat, off: (a, b) => b.pctOff - a.pctOff, new: (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt), low: (a, b) => a.netPrice - b.netPrice };
    if (S.cat !== 'Saved' || S.sort !== 'hot') l.sort(sorters[S.sort]);
    return l;
  }
  $$('.seg button').forEach((b) => (b.onclick = () => { $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', x === b)); S.sort = b.dataset.sort; S.shown = PAGE; renderDeals(); }));
  $('#fPrice').onchange = (e) => { S.price = e.target.value; S.shown = PAGE; renderDeals(); };
  $('#fOff').onchange = (e) => { S.off = Number(e.target.value); S.shown = PAGE; renderDeals(); };
  $('#fBank').onchange = (e) => { S.bank = e.target.checked; S.shown = PAGE; renderDeals(); };
  $('#fCoupon').onchange = (e) => { S.coupon = e.target.checked; S.shown = PAGE; renderDeals(); };
  $('#activeF').onclick = (e) => {
    const b = e.target.closest('[data-clear]'); if (!b) return;
    const k = b.dataset.clear;
    if (k === 'store') S.store = null;
    if (k === 'price') { S.price = ''; $('#fPrice').value = ''; }
    if (k === 'off') { S.off = 0; $('#fOff').value = '0'; }
    if (k === 'bank') { S.bank = false; $('#fBank').checked = false; }
    if (k === 'coupon') { S.coupon = false; $('#fCoupon').checked = false; }
    if (k === 'q') { S.q = ''; $('#q').value = ''; }
    renderAll();
  };
  function renderActive() {
    const f = [];
    if (S.store) f.push(['store', merchantOf(S.store).name]);
    if (S.price) f.push(['price', $('#fPrice').selectedOptions[0].text]);
    if (S.off) f.push(['off', S.off + '%+ off']);
    if (S.bank) f.push(['bank', 'Bank offer']);
    if (S.coupon) f.push(['coupon', 'Has coupon']);
    if (S.q) f.push(['q', `“${S.q}”`]);
    $('#activeF').innerHTML = f.map(([k, t]) => `<button class="af" data-clear="${k}" aria-label="Remove filter ${esc(t)}">${esc(t)} ✕</button>`).join('');
  }

  // ---------- deal cards ----------
  function card(d) {
    const m = merchantOf(d.merchant);
    const isSaved = saved.has(d.id);
    const media = d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span aria-hidden="true">${esc(d.emoji || '🛍️')}</span>`;
    return `
    <article class="deal" data-id="${esc(d.id)}">
      <div class="d-media ${d.image ? 'hasimg' : ''}">
        <a href="/deal/${encodeURIComponent(d.slug)}" tabindex="-1" aria-hidden="true" style="position:absolute;inset:0;display:grid;place-items:center">${media}</a>
        <div class="badges"><span class="bd bd-off">${d.pctOff}% OFF</span><span class="bd bd-save">Save ${inr(d.save)}</span></div>
        <button class="save-btn" data-act="save" aria-pressed="${isSaved}" aria-label="${isSaved ? 'Remove from saved' : 'Save deal'}">${isSaved ? '❤️' : '🤍'}</button>
      </div>
      <div class="d-meta"><span class="mtag" style="--c:${esc(m.color)}">${esc(m.name)}</span><span>🕒 ${ago(d.createdAt)}</span></div>
      <div class="d-body">
        <h3 class="d-title" style="margin:0"><a href="/deal/${encodeURIComponent(d.slug)}">${esc(d.title)}</a></h3>
        <div class="stack">
          <div class="r"><span class="k"><i class="n">1</i><span>Sale price</span></span><span class="tnum"><s>${inr(d.mrp)}</s><b>${inr(d.price)}</b></span></div>
          <div class="r"><span class="k"><i class="n">2</i><span>${d.bankOffer ? esc(d.bankOffer.label) : 'Bank / card rebate'}</span></span><span class="tnum ${d.bankOffer ? 'neg' : ''}">${d.bankOffer ? '−' + inr(d.bankOffer.amount) : '—'}</span></div>
          <div class="r"><span class="k"><i class="n">3</i><span>Scratch voucher</span></span><span class="tnum ${d.scratchMatch ? 'neg' : ''}">${d.scratchMatch ? '−' + inr(d.scratchMatch) : '—'}</span></div>
          <div class="net"><span>Net price</span><b class="tnum">${inr(d.netPrice)}</b></div>
        </div>
        <div class="proof"><span class="dot" aria-hidden="true"></span><span><b>${d.successRate}% success</b><span class="hide-xs"> · ${d.usedToday} used today</span></span></div>
        <div class="d-act">
          <button class="heat" data-act="vote" aria-pressed="${d.voted}">🔥 ${d.heat}° Hot</button>
          <button class="coupon" data-act="coupon" ${d.hasCoupon ? '' : 'disabled'}>${d.hasCoupon ? '🎟️ <span class="hide-m">Show </span>code' : 'No code<span class="hide-m"> needed</span>'}</button>
          <a class="grab" href="/go/${encodeURIComponent(d.slug)}" target="_blank" rel="noopener nofollow sponsored">Grab Deal ↗</a>
        </div>
      </div>
    </article>`;
  }
  function renderDeals() {
    const show = !['Scratch-Card Exchange', 'Local Dining & Spa'].includes(S.cat);
    $('#sec-deals').hidden = !show;
    renderActive();
    if (!show) return;
    const list = filtered();
    const storeName = S.store ? merchantOf(S.store).name + ' · ' : '';
    $('#dealsTitle').textContent = S.cat === 'All Hot Deals' ? `🔥 ${storeName}Live Smart-Stack deals` : S.cat === 'Saved' ? '❤️ Your saved deals' : `🔥 ${storeName}${S.cat}`;
    $('#count').textContent = `${list.length} deal${list.length === 1 ? '' : 's'}`;
    const empty = S.cat === 'Saved'
      ? `<div class="empty"><div class="em">🤍</div><b>No saved deals yet</b><p>Tap the heart on any deal to keep it here.</p></div>`
      : `<div class="empty"><div class="em">🔍</div><b>No deals match these filters</b><p>Try another store, price range or search.</p></div>`;
    $('#deals').innerHTML = list.length ? list.slice(0, S.shown).map(card).join('') : empty;
    $('#deals').setAttribute('aria-busy', 'false');
    const more = $('#more');
    more.hidden = list.length <= S.shown;
    more.textContent = `Show more deals (${list.length - S.shown} left)`;
  }
  $('#more').onclick = () => { S.shown += PAGE; renderDeals(); };
  $('#deals').onclick = async (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const id = btn.closest('.deal').dataset.id;
    const deal = S.data.deals.find((d) => d.id === id);
    try {
      if (btn.dataset.act === 'vote') await vote(btn, id, deal);
      if (btn.dataset.act === 'coupon' && !btn.classList.contains('revealed')) await reveal(btn, id);
      else if (btn.dataset.act === 'coupon') { await copy(btn.textContent); toast('Copied again'); }
      if (btn.dataset.act === 'save') {
        const on = saved.toggle(id);
        btn.setAttribute('aria-pressed', on); btn.textContent = on ? '❤️' : '🤍';
        btn.setAttribute('aria-label', on ? 'Remove from saved' : 'Save deal');
        if (on) confetti(btn);
        toast(on ? 'Saved — find it under ❤️ Saved' : 'Removed from saved');
        renderRibbon();
        if (S.cat === 'Saved') renderDeals();
      }
    } catch (err) { toast(err.message); }
  };

  // ---------- vault ----------
  function renderVault() {
    const show = ['All Hot Deals', 'Scratch-Card Exchange'].includes(S.cat);
    $('#sec-vault').hidden = !show;
    if (!show) return;
    let v = S.data.vault;
    if (S.q) v = v.filter((x) => (x.app + ' ' + x.title).toLowerCase().includes(S.q));
    $('#vault').innerHTML = v.length ? v.map((x) => `
      <div class="scard" data-id="${esc(x.id)}">
        <button class="face gold" data-act="scratch" aria-label="Scratch ${esc(x.app)} voucher, ${esc(x.title)}, for 10 credits">
          <span class="app">${esc(x.app)}</span>
          <span><span class="val tnum">${x.value ? inr(x.value) : 'Reward'}</span><br><span class="tt">${esc(x.title)}</span></span>
          <span class="cta">✨ Scratch · 10 credits</span>
        </button>
        <div class="face back" aria-live="polite"><small>${esc(x.app)} · ${esc(x.title)}</small><code></code><small>Copied to clipboard</small></div>
      </div>`).join('') : `<div class="empty"><div class="em">🎟️</div><b>The vault is empty right now</b><p>Deposit an unused scratch card to earn credits.</p></div>`;
  }
  $('#vault').onclick = async (e) => {
    const b = e.target.closest('[data-act=scratch]'); if (!b) return;
    const c = b.closest('.scard');
    if (c.classList.contains('busy') || c.classList.contains('open')) return;
    c.classList.add('busy');
    try {
      const r = await api('/api/vouchers/scratch', { id: c.dataset.id });
      $('code', c).textContent = r.code;
      c.classList.add('open');
      S.data.me.credits = r.credits; setCredits(S.data.me);
      S.data.vault = S.data.vault.filter((x) => x.id !== c.dataset.id);
      const ok = await copy(r.code); confetti(c);
      toast(ok ? `Unlocked! ${r.code} copied` : `Unlocked: ${r.code}`);
    } catch (err) {
      toast(err.message);
      if (err.status === 402) modal('meModal', true);
      if (err.status === 410) { S.data.vault = S.data.vault.filter((x) => x.id !== c.dataset.id); renderVault(); }
    } finally { c.classList.remove('busy'); }
  };

  // ---------- deposit + me ----------
  $('#openDeposit').onclick = () => modal('depModal', true);
  $('#credBtn').onclick = () => modal('meModal', true);
  $('#meDeposit').onclick = () => { modal('meModal', false); modal('depModal', true); };
  $('#depForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type=submit]', e.target); btn.disabled = true;
    try {
      const r = await api('/api/vouchers/verify', f);
      S.data.me.pendingCredits = r.pendingCredits; setCredits(S.data.me);
      e.target.reset(); modal('depModal', false); toast(r.message);
    } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  };

  // ---------- local ----------
  function renderMoods() {
    $('#moods').innerHTML = MOODS.map((m) => `<button class="mood" data-mood="${esc(m)}" aria-pressed="${m === S.mood}">${esc(m === 'All' ? '✨ All moods' : m)}</button>`).join('');
  }
  $('#moods').onclick = (e) => { const b = e.target.closest('.mood'); if (!b) return; S.mood = b.dataset.mood; renderMoods(); renderLocal(); };
  function renderLocal() {
    const show = ['All Hot Deals', 'Local Dining & Spa'].includes(S.cat);
    $('#sec-local').hidden = !show;
    if (!show) return;
    $('#localSub').textContent = `Best-value experiences in ${S.city}.`;
    let l = S.data.localDeals.filter((x) => x.city === S.city || x.mood === 'Instant Gift Cards');
    if (S.mood !== 'All') l = l.filter((x) => x.mood === S.mood);
    if (S.q) l = l.filter((x) => (x.title + ' ' + x.venue + ' ' + x.neighbourhood).toLowerCase().includes(S.q));
    $('#local').innerHTML = l.length ? l.map((x) => `
      <article class="local">
        <div class="lim" aria-hidden="true">${esc(x.emoji)}</div>
        <div class="lb">
          <h3>${esc(x.title)}</h3>
          <div class="venue">${esc(x.venue)} · 📍 ${esc(x.neighbourhood)}</div>
          <div class="meta"><span class="rating">★ ${x.rating}</span><span>${Number(x.bought).toLocaleString('en-IN')} bought</span></div>
          <div class="pr tnum"><b>${inr(x.price)}</b><s>${inr(x.mrp)}</s><em>${Math.round(((x.mrp - x.price) / x.mrp) * 100)}% OFF</em></div>
          <button class="claim">Claim voucher</button>
        </div>
      </article>`).join('') : `<div class="empty"><div class="em">📍</div><b>No ${S.mood === 'All' ? '' : esc(S.mood) + ' '}vouchers in ${esc(S.city)} yet</b><p>Try another mood or city.</p></div>`;
  }
  $('#local').onclick = (e) => { if (e.target.closest('.claim')) toast('Voucher checkout is coming soon in your city!'); };

  // ---------- search ----------
  let qt;
  $('#q').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); S.shown = PAGE; renderDeals(); renderVault(); renderLocal(); }, 120); };

  function renderStats() {
    const d = S.data.deals;
    $('#stDeals').textContent = d.length;
    $('#stSaved').textContent = d.length ? inr(Math.max(...d.map((x) => x.save))) : '—';
    $('#stVault').textContent = S.data.vault.length;
  }
  function renderAll() {
    $('#hero').hidden = S.cat !== 'All Hot Deals' || !!S.store;
    $('#sec-stores').hidden = !['All Hot Deals', '70%+ Loot Deals', ...PRODUCT_CATS].includes(S.cat);
    renderRibbon(); renderStores(); renderDeals(); renderVault(); renderMoods(); renderLocal();
  }

  async function boot() {
    try {
      S.data = await api('/api/bootstrap');
      setCredits(S.data.me); renderStats();
      const hash = location.hash.replace('#', '');
      if (NAV[hash]) setCat(NAV[hash], false); else renderAll();
    } catch {
      $('#deals').innerHTML = `<div class="empty"><div class="em">⚠️</div><b>Couldn't load deals</b><p>Check your connection and refresh.</p></div>`;
    }
  }
  // broken image links fall back to an emoji
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && img.closest('.d-media')) { img.closest('.d-media').classList.remove('hasimg'); img.replaceWith(document.createTextNode('🛍️')); }
  }, true);
  boot();
  setInterval(() => { if (!document.hidden && S.data) renderDeals(); }, 60000);
})();
