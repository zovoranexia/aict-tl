/* Runs in <head> before first paint: enables JS-only styles, restores theme, arms a loader safety timeout. */
(function () {
  var d = document.documentElement;
  d.classList.add('js', 'loading');
  try {
    var t = localStorage.getItem('theme');
    if (t === 'dark' || t === 'light') d.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked — keep default light */ }
  setTimeout(function () {
    d.classList.remove('loading');
    var l = document.getElementById('loader');
    if (l) l.classList.add('done');
  }, 7000);
})();
