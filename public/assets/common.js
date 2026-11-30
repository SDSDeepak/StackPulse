// Shared helpers for the storefront and deal pages.
window.SP = (() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
  const ago = (iso) => {
    const s = Math.max(1, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' hr ago';
    return Math.floor(s / 86400) + 'd ago';
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  async function api(url, body) {
    const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin' };
    const res = await fetch(url, opt);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status });
    return data;
  }

  let tt;
  function toast(msg) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch {}
      ta.remove(); return ok;
    }
  }
  function confetti(el) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    const colors = ['#f4511e', '#ff8f1f', '#fbbf24', '#16a34a', '#2563eb', '#e11d48'];
    for (let i = 0; i < 22; i++) {
      const c = document.createElement('i');
      c.className = 'confetti';
      c.style.left = r.left + r.width / 2 + 'px';
      c.style.top = r.top + r.height / 2 + 'px';
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--dx', (Math.random() * 220 - 110).toFixed(0) + 'px');
      c.style.setProperty('--dy', (Math.random() * -160 - 30).toFixed(0) + 'px');
      c.style.setProperty('--rot', (Math.random() * 720 - 360).toFixed(0) + 'deg');
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 950);
    }
  }

  // ---- saved deals (per browser) ----
  const saved = {
    list: () => store.get('sp_saved', []),
    has: (id) => saved.list().includes(id),
    toggle(id) {
      const l = saved.list(); const i = l.indexOf(id);
      if (i >= 0) l.splice(i, 1); else l.unshift(id);
      store.set('sp_saved', l.slice(0, 200)); saved.badge(); return i < 0;
    },
    badge() { const b = $('#savedBadge'); if (!b) return; const n = saved.list().length; b.textContent = n; b.hidden = !n; },
  };

  // ---- theme ----
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    const b = $('#theme'); if (b) { b.textContent = t === 'dark' ? '☀️' : '🌙'; b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); }
  }
  function initTheme() {
    applyTheme(document.documentElement.dataset.theme || 'light');
    const b = $('#theme');
    if (b) b.onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; applyTheme(t); try { localStorage.setItem('sp_theme', t); } catch {} };
  }

  // ---- header height → CSS var for sticky offsets ----
  function trackHeader() {
    const h = $('#hdr'); if (!h) return;
    const set = () => document.documentElement.style.setProperty('--hdr-total', h.offsetHeight + 'px');
    set();
    if (window.ResizeObserver) new ResizeObserver(set).observe(h); else addEventListener('resize', set);
  }

  // ---- modals ----
  function modal(id, open) {
    const m = document.getElementById(id); if (!m) return;
    m.classList.toggle('on', open);
    if (open) { m.dataset.ret = document.activeElement?.id || ''; setTimeout(() => m.querySelector('input,select,button')?.focus(), 30); }
    else { const r = m.dataset.ret && document.getElementById(m.dataset.ret); r && r.focus(); }
  }
  document.addEventListener('click', (e) => {
    if (e.target.matches('.overlay')) modal(e.target.id, false);
    const c = e.target.closest('[data-close]'); if (c) modal(c.closest('.overlay').id, false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') $$('.overlay.on').forEach((m) => modal(m.id, false));
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { const q = $('#q'); if (q) { e.preventDefault(); q.focus(); } }
  });

  // ---- shared card actions ----
  async function vote(btn, id, deal) {
    const r = await api('/api/deals/upvote', { id });
    if (deal) { deal.heat = r.heat; deal.voted = r.voted; }
    btn.textContent = `🔥 ${r.heat}° Hot`; btn.setAttribute('aria-pressed', r.voted);
    btn.classList.remove('bump'); void btn.offsetWidth; if (r.voted) btn.classList.add('bump');
  }
  async function reveal(btn, id) {
    const { code } = await api('/api/deals/coupon', { id });
    btn.textContent = code; btn.classList.add('revealed');
    const ok = await copy(code);
    if (ok) confetti(btn);
    toast(ok ? `Coupon ${code} copied — paste it at checkout` : `Coupon: ${code}`);
  }
  function setCredits(me) {
    const c = $('#cr'); if (c) c.innerHTML = `${Number(me.credits)}<span class="hide-m"> Credits</span>`;
    const p = $('#pend'); if (p) p.textContent = me.pendingCredits ? `(+${me.pendingCredits} pending)` : '';
    const a = $('#meCr'); if (a) a.textContent = me.credits;
    const b = $('#mePend'); if (b) b.textContent = me.pendingCredits || 0;
  }

  initTheme(); trackHeader(); saved.badge();
  return { $, $$, esc, inr, ago, store, api, toast, copy, confetti, saved, modal, vote, reveal, setCredits };
})();
