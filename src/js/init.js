'use strict';

/* ---------- Boot and startup ---------- */

function showBootError(error) {
  el.bootNote.hidden = true;
  const box = document.createElement('div');
  box.className = 'boot-error';
  box.innerHTML = `<p>Lexicon could not open its dictionary data. Try again, or reinstall the app if the problem continues.</p>`
    + `<button class="boot-retry" type="button" data-action="retry-boot">Try again</button>`
    + `<p style="margin:12px 0 0;font-size:11px;opacity:.6">${esc(error && error.message ? error.message : 'Unknown error')}</p>`;
  el.boot.querySelector('.boot-inner').appendChild(box);
}

async function init() {
  state.favorites = loadStore('lexicon.favorites.v1', []).filter((x) => x && typeof x.key === 'string' && typeof x.w === 'string');
  state.recents = loadStore('lexicon.recents.v1', []).filter((x) => x && typeof x.key === 'string' && typeof x.w === 'string');
  preloadVoices();
  if (window.speechSynthesis && 'onvoiceschanged' in window.speechSynthesis) {
    try { window.speechSynthesis.onvoiceschanged = preloadVoices; } catch { /* ignore */ }
  }
  el.searchKbd.textContent = /Mac|iPhone|iPad/i.test(navigator.platform || '') ? '⌘ K' : 'Ctrl K';
  initTheme();
  initOnline();
  bindEvents();
  syncSearchClear();

  try {
    const boot = await api.boot();
    state.meta = boot.meta || { wordCount: 0 };
    state.featured = Array.isArray(boot.featured) ? boot.featured : [];
    state.wotd = boot.wotd || null;
    updateSidebar();
    el.app.hidden = false;
    document.body.classList.remove('is-booting');
    renderRoute();
    el.boot.classList.add('is-done');
    setTimeout(() => { el.boot.hidden = true; }, 380);
  } catch (error) {
    showBootError(error);
  }
}

init();
