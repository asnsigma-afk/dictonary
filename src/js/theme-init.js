'use strict';

/* Apply the saved theme before first paint so the window never flashes. */
(function applyInitialTheme() {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('lexicon.theme.v1');
    if (saved === 'dark' || saved === 'light') {
      theme = saved;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      theme = 'dark';
    }
  } catch (error) {
    // Storage can fail in locked-down environments; light stays the default.
  }
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1713' : '#12382f');
})();
