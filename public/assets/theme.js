// Applies the saved/system theme before first paint (prevents a light/dark flash).
(function () {
  var t = null;
  try { t = localStorage.getItem('sp_theme'); } catch (e) {}
  if (!t) t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
