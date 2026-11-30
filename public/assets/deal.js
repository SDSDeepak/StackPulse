// Interactions on a /deal/:slug page
(() => {
  'use strict';
  const { $, $$, ago, toast, copy, confetti, saved, vote, reveal } = SP;
  const main = $('#main[data-deal]');
  $$('[data-ago]').forEach((t) => (t.textContent = ago(t.dataset.ago)));
  if (!main) return;
  const id = main.dataset.deal;

  const vb = $('#voteBtn');
  vb && (vb.onclick = () => vote(vb, id).catch((e) => toast(e.message)));

  const cb = $('#couponBtn');
  cb && (cb.onclick = async () => {
    try {
      if (cb.classList.contains('revealed')) { await copy(cb.textContent); toast('Copied again'); }
      else await reveal(cb, id);
    } catch (e) { toast(e.message); }
  });

  const sb = $('#saveBtn');
  const paint = () => { const on = saved.has(id); sb.setAttribute('aria-pressed', on); sb.textContent = on ? '❤️ Saved' : '🤍 Save'; };
  if (sb) {
    paint();
    sb.onclick = () => { const on = saved.toggle(id); paint(); if (on) confetti(sb); toast(on ? 'Saved — find it under ❤️ Saved' : 'Removed from saved'); };
  }

  const sh = $('#shareBtn');
  sh && (sh.onclick = async () => {
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) { await navigator.share(data); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    toast((await copy(location.href)) ? 'Link copied — share it anywhere' : location.href);
  });

  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && img.closest('.pd-media,.d-media')) { img.closest('.pd-media,.d-media').classList.remove('hasimg'); img.replaceWith(document.createTextNode('🛍️')); }
  }, true);
})();
