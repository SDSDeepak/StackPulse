(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
  const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });
  let D = null;

  async function api(method, url, body) {
    const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== '/api/admin/login') { showGate(); throw new Error('Session expired'); }
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  let tt;
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };

  const showGate = () => { $('#gate').style.display = ''; $('#shell').classList.remove('on'); };
  const showShell = () => { $('#gate').style.display = 'none'; $('#shell').classList.add('on'); load(); };

  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    $('#loginErr').textContent = '';
    try { await api('POST', '/api/admin/login', { password: e.target.password.value }); e.target.reset(); showShell(); }
    catch (err) { $('#loginErr').textContent = err.message; }
  };
  $('#logout').onclick = async () => { await api('POST', '/api/admin/logout').catch(() => {}); showGate(); };

  $('#tabs').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $$('main section').forEach((s) => (s.hidden = s.dataset.p !== b.dataset.t));
  };

  async function load() {
    try { D = await api('GET', '/api/admin/overview'); render(); } catch {}
  }
  const bars = (obj) => {
    const e = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...e.map((x) => x[1]));
    return e.length ? e.map(([k, v]) => `<div class="barrow"><span>${esc(k)}</span><i style="width:${(v / max) * 70}%"></i><b>${v}</b></div>`).join('') : '<p style="color:var(--m)">No clicks yet.</p>';
  };

  function render() {
    const k = D.kpis;
    $('#kpis').innerHTML = [
      ['Total outbound clicks', k.outboundClicks], ['Clicks (24h)', k.clicks24h], ['Live deals', k.liveDeals], ['Vouchers pending', k.pendingVouchers],
      ['Vault live', k.vaultLive], ['Vouchers claimed', k.vouchersClaimed], ['Shoppers', k.shoppers], ['Open pipeline', inr(k.pipelineValue)], ['Won MRR', inr(k.wonMRR)],
    ].map(([l, v]) => `<div class="kpi"><small>${l}</small><div>${v}</div></div>`).join('');
    $('#byM').innerHTML = bars(D.telemetry.byMerchant);
    $('#byC').innerHTML = bars(D.telemetry.byCategory);
    $('#recent').innerHTML = D.telemetry.recent.map((c) => `<tr><td>${when(c.ts)}</td><td><code>${esc(c.slug)}</code></td><td>${esc(c.merchant)}</td><td>${esc(c.referer || '—')}</td><td style="color:var(--m)">${esc(c.ua)}</td></tr>`).join('') || '<tr><td colspan=5 style="color:var(--m)">No clicks yet.</td></tr>';

    $('#mSel').innerHTML = D.merchants.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    $('#dealRows').innerHTML = D.deals.map((d) => `<tr>
      <td>${d.image ? `<img class="thumb" src="${esc(d.image)}" alt="">` : esc(d.emoji || '')} ${esc(d.title)}<br><small style="color:var(--m)">${esc(d.asin || d.sku || '')} · ${esc(d.category)}</small></td>
      <td>${esc(d.merchant)}</td><td>${inr(d.mrp)} → ${inr(d.price)} → <b style="color:var(--g)">${inr(d.netPrice)}</b></td>
      <td>${d.heat}°</td><td>${d.clicks || 0}</td><td><a href="/go/${encodeURIComponent(d.slug)}" target="_blank" rel="noopener"><code>/go/${esc(d.slug)}</code></a></td>
      <td style="white-space:nowrap"><button class="btn sm" data-img="${esc(d.id)}">🖼️ Image</button> <button class="btn sm no" data-del="${esc(d.id)}">Delete</button></td></tr>`).join('');

    $('#vRows').innerHTML = D.vouchers.map((v) => {
      const st = v.claimed ? 'claimed' : v.status;
      return `<tr><td>${esc(v.app)}</td><td>${esc(v.title)}</td><td>${inr(v.value)}</td><td><code>${esc(v.code)}</code></td><td><code style="color:var(--m)">${esc(v.codeHash)}</code></td>
        <td><span class="pill ${st}">${st}</span></td><td>${when(v.createdAt)}</td>
        <td style="white-space:nowrap">${v.status === 'pending' ? `<button class="btn sm ok" data-v="approve" data-id="${esc(v.id)}">Approve</button> <button class="btn sm no" data-v="reject" data-id="${esc(v.id)}">Reject</button>` : `<button class="btn sm" data-v="delete" data-id="${esc(v.id)}">Remove</button>`}</td></tr>`;
    }).join('');

    const { stages, leads } = D.crm;
    $('#kanban').innerHTML = stages.map((s) => {
      const ls = leads.filter((l) => l.stage === s);
      return `<div class="col"><h4><span>${esc(s)}</span><span>${ls.length} · ${inr(ls.reduce((a, l) => a + (Number(l.value) || 0), 0))}</span></h4>${ls.map((l) => `
        <div class="lead"><b>${esc(l.brand)}</b><div class="mut">${esc(l.tier)} · ${inr(l.value)}/mo</div>
        <div class="mut">${esc(l.contact)} ${l.email ? '· ' + esc(l.email) : ''}</div>
        ${l.notes ? `<div style="margin-top:4px">${esc(l.notes)}</div>` : ''}
        <div class="mut" style="margin-top:4px">🖱️ ${l.clicks || 0} tracked clicks${l.merchantMatch ? ' (“' + esc(l.merchantMatch) + '”)' : ''}</div>
        <select data-lead="${esc(l.id)}">${stages.map((x) => `<option ${x === l.stage ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
        <button class="btn sm no" style="margin-top:6px" data-dl="${esc(l.id)}">Delete</button></div>`).join('')}</div>`;
    }).join('');
  }

  async function uploadImage(file) {
    if (!file) return null;
    if (file.size > 3 * 1024 * 1024) throw new Error('Image is larger than 3 MB');
    const res = await fetch('/api/admin/upload', { method: 'POST', headers: { 'Content-Type': file.type }, body: file, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data.url;
  }
  const showPrev = (url) => { $('#imgPrev').innerHTML = url ? `<img src="${esc(url)}" alt=""><span>Image ready</span>` : '<span>No image yet</span>'; };
  $('#imgFile').onchange = async (e) => {
    try { const url = await uploadImage(e.target.files[0]); $('#imgUrl').value = url; showPrev(url); toast('Image uploaded'); }
    catch (err) { toast(err.message); e.target.value = ''; }
  };
  $('#imgUrl').oninput = (e) => showPrev(/^https:\/\/|^\/uploads\//.test(e.target.value.trim()) ? e.target.value.trim() : '');
  let rowImgDeal = null;
  $('#rowImgFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || !rowImgDeal) return;
    try { const url = await uploadImage(file); await api('PATCH', '/api/admin/deals/' + rowImgDeal, { image: url }); toast('Image added to deal'); load(); }
    catch (err) { toast(err.message); }
  };
  $('#dealRows').onclick = async (e) => {
    const imgId = e.target.closest('[data-img]')?.dataset.img;
    if (imgId) { rowImgDeal = imgId; $('#rowImgFile').click(); return; }
    const id = e.target.dataset.del; if (!id || !confirm('Delete this deal from the live feed?')) return;
    try { await api('DELETE', '/api/admin/deals/' + id); toast('Deal deleted'); load(); } catch (err) { toast(err.message); }
  };
  $('#dealForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const body = {
      title: f.title, merchant: f.merchant, category: f.category, url: f.url, mrp: +f.mrp, price: +f.price, couponCode: f.couponCode,
      scratchMatch: +f.scratchMatch || 0, asin: f.asin || undefined, sku: f.sku || undefined, emoji: f.emoji || undefined,
      bankOffer: +f.bankAmount > 0 ? { label: f.bankLabel || 'Bank offer', amount: +f.bankAmount } : null, broadcast: !!f.broadcast, image: f.image || '',
    };
    try {
      const r = await api('POST', '/api/admin/deals', body);
      toast('Published' + (r.telegram?.ok ? ' + broadcast to Telegram' : r.telegram?.skipped ? '' : ' (Telegram failed: ' + (r.telegram?.error || r.telegram?.reason) + ')'));
      e.target.reset(); showPrev(''); load();
    } catch (err) { toast(err.message); }
  };
  $('#ingestBtn').onclick = async () => {
    let list;
    try { list = JSON.parse($('#ingestBox').value); } catch { return toast('Invalid JSON'); }
    try {
      const r = await api('POST', '/api/admin/ingest', list);
      $('#ingestOut').textContent = `received ${r.received} · published ${r.published.length} · duplicates ${r.duplicates} · <25% ${r.belowThreshold} · invalid ${r.invalid}`;
      load();
    } catch (err) { toast(err.message); }
  };
  $('#vRows').onclick = async (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const { v, id } = b.dataset;
    try {
      if (v === 'delete') { if (!confirm('Remove this voucher permanently?')) return; await api('DELETE', '/api/admin/vouchers/' + id); }
      else await api('POST', `/api/admin/vouchers/${id}/${v}`);
      toast('Voucher ' + (v === 'delete' ? 'removed' : v + 'd')); load();
    } catch (err) { toast(err.message); }
  };
  $('#leadForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/admin/crm', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('Lead added'); load(); } catch (err) { toast(err.message); }
  };
  $('#kanban').onchange = async (e) => {
    const id = e.target.dataset.lead; if (!id) return;
    try { await api('PATCH', '/api/admin/crm/' + id, { stage: e.target.value }); toast('Moved to ' + e.target.value); load(); } catch (err) { toast(err.message); }
  };
  $('#kanban').onclick = async (e) => {
    const id = e.target.dataset.dl; if (!id || !confirm('Delete this lead?')) return;
    try { await api('DELETE', '/api/admin/crm/' + id); load(); } catch (err) { toast(err.message); }
  };

  fetch('/api/admin/session', { credentials: 'same-origin' }).then((r) => (r.ok ? showShell() : showGate())).catch(showGate);
})();
