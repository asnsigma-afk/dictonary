'use strict';

/* ---------- Search, opening words, and Browse A–Z actions ---------- */

/* ---------- Search input and suggestions ---------- */

function syncSearchClear() {
  const hasValue = el.searchInput.value.length > 0;
  el.searchClear.hidden = !hasValue;
  el.searchKbd.hidden = hasValue;
}

function setSearchValue(value) {
  el.searchInput.value = value;
  syncSearchClear();
}

function closeSuggestions() {
  if (!el.suggestions) return;
  // Cancel any pending or in-flight suggestion request so it cannot reopen
  // the panel after the user has already submitted a search.
  clearTimeout(state.suggestTimer);
  state.suggestTimer = null;
  state.suggestToken += 1;
  el.suggestions.hidden = true;
  el.searchInput.setAttribute('aria-expanded', 'false');
  el.searchInput.removeAttribute('aria-activedescendant');
  state.suggestionIndex = -1;
}

function renderSuggestions() {
  const items = state.suggestions;
  const query = el.searchInput.value.trim();
  if (!items.length) {
    el.suggestions.innerHTML = `<div class="suggestion-note">No matches for “${esc(query)}”. Press Enter to search.</div>`;
  } else {
    const rows = items.map((item, index) => {
      const active = index === state.suggestionIndex;
      return `<button class="suggestion${active ? ' is-active' : ''}" type="button" role="option" id="suggestion-${index}" data-key="${esc(item.key)}" aria-selected="${active}">`
        + `<span class="suggestion-word">${esc(item.w)}</span>`
        + `<span class="suggestion-pos">${esc(item.pos)}</span>`
        + `<span class="suggestion-arrow">${icon('arrow-right')}</span>`
        + '</button>';
    }).join('');
    el.suggestions.innerHTML = `<div class="suggestion-head"><span>Dictionary</span><span>${items.length} ${items.length === 1 ? 'match' : 'matches'}</span></div>${rows}`;
  }
  el.suggestions.hidden = false;
  el.searchInput.setAttribute('aria-expanded', 'true');
  if (state.suggestionIndex >= 0) setSuggestionIndex(state.suggestionIndex);
  else el.searchInput.removeAttribute('aria-activedescendant');
}

function setSuggestionIndex(index) {
  const nodes = [...el.suggestions.querySelectorAll('.suggestion')];
  state.suggestionIndex = index;
  nodes.forEach((node, idx) => {
    const active = idx === index;
    node.classList.toggle('is-active', active);
    node.setAttribute('aria-selected', String(active));
  });
  const activeNode = nodes[index];
  if (activeNode) {
    el.searchInput.setAttribute('aria-activedescendant', activeNode.id);
    activeNode.scrollIntoView({ block: 'nearest' });
  } else {
    el.searchInput.removeAttribute('aria-activedescendant');
  }
}

function queueSuggestions(rawQuery, immediate = false) {
  clearTimeout(state.suggestTimer);
  const token = ++state.suggestToken;
  const query = String(rawQuery || '').trim();
  if (!query) {
    state.suggestions = [];
    closeSuggestions();
    return;
  }
  state.suggestTimer = setTimeout(() => fetchSuggestions(query, token), immediate ? 0 : 70);
}

async function fetchSuggestions(query, token) {
  try {
    const items = await api.suggest(query, 8);
    if (token !== state.suggestToken) return;
    if (!el.searchInput.value.trim() || document.activeElement !== el.searchInput) return;
    state.suggestions = Array.isArray(items) ? items : [];
    state.suggestionIndex = -1;
    renderSuggestions();
  } catch {
    if (token === state.suggestToken) {
      state.suggestions = [];
      closeSuggestions();
    }
  }
}

/* ---------- Opening words and running searches ---------- */

function showEntry(result) {
  if (!result || !result.entry || !result.key) return;
  state.current = {
    key: result.key,
    entry: result.entry,
    exact: result.exact !== false,
    baseWord: result.baseWord || null,
    formMerged: Boolean(result.formMerged),
    query: result.query || result.entry.w,
  };
  state.expandedGroups = new Set();
  state.expandedRels = new Set();
  syncOnlineForEntry(result.key);
  recordRecent(result.key, result.entry);
  clearTimeout(state.suggestTimer);
  state.suggestToken += 1;
  setSearchValue(result.entry.w);
  closeSuggestions();
  setRoute({ name: 'entry' }, { focusView: true });
}

async function openKey(key) {
  if (!key) return;
  closeSuggestions();
  const token = ++state.openToken;
  try {
    const result = await api.lookup(key);
    if (token !== state.openToken) return;
    if (result && result.entry) {
      showEntry(result);
    } else {
      await runSearchResults(String(key));
    }
  } catch {
    if (token === state.openToken) toast('Could not open that word. Please try again.');
  }
}

async function submitSearch(raw) {
  const query = String(raw || '').trim();
  if (!query) {
    el.searchInput.focus();
    return;
  }
  closeSuggestions();
  const token = ++state.openToken;
  try {
    const result = await api.lookup(query);
    if (token !== state.openToken) return;
    if (result && result.entry) {
      showEntry(result);
      return;
    }
    await runSearchResults(query, token);
  } catch {
    if (token === state.openToken) toast('Search is not available right now. Please try again.');
  }
}

async function runSearchResults(query, existingToken = null) {
  const token = existingToken ?? ++state.openToken;
  try {
    const result = await api.search(query, 0, 60);
    if (token !== state.openToken) return;
    state.searchState = {
      query: result.query || query,
      normalized: result.normalized || query,
      total: result.total || 0,
      items: result.items || [],
      suggestions: result.suggestions || [],
      loadingMore: false,
    };
    closeSuggestions();
    setRoute({ name: 'search' }, { focusView: true });
  } catch {
    if (token === state.openToken) toast('Search is not available right now. Please try again.');
  }
}

async function loadMoreSearch(button) {
  const s = state.searchState;
  if (!s || s.loadingMore || s.items.length >= s.total) return;
  s.loadingMore = true;
  button.disabled = true;
  const label = button.querySelector('span');
  const previous = label ? label.textContent : '';
  if (label) label.textContent = 'Loading…';
  try {
    const result = await api.search(s.query, s.items.length, 60);
    if (state.route.name !== 'search' || state.searchState !== s) return;
    s.items = s.items.concat(result.items || []);
    s.total = result.total || s.total;
    s.loadingMore = false;
    refreshView(true);
  } catch {
    s.loadingMore = false;
    if (button.isConnected) {
      button.disabled = false;
      if (label) label.textContent = previous;
    }
    toast('Could not load more words. Please try again.');
  }
}

async function surpriseMe(button) {
  if (button.disabled) return;
  button.disabled = true;
  button.classList.add('is-spinning');
  try {
    const result = await api.random(state.current ? state.current.key : null);
    if (result && result.entry) {
      showEntry({ key: result.key, entry: result.entry, exact: true, baseWord: null, query: result.entry.w });
    }
  } catch {
    toast('Could not pick a word right now. Please try again.');
  } finally {
    button.classList.remove('is-spinning');
    button.disabled = false;
  }
}

/* ---------- Browse A–Z ---------- */

async function browseFetch(letter, offset = 0) {
  const b = state.browse;
  const token = ++b.token;
  b.loading = true;
  b.error = false;
  if (offset === 0) {
    b.letter = letter;
    b.items = [];
    b.total = 0;
    b.loaded = false;
    if (state.route.name === 'browse') refreshView(false);
  }
  try {
    const result = await api.browse(letter, offset, 60);
    if (token !== b.token) return;
    if (offset === 0) {
      b.items = result.items || [];
      b.total = result.total || 0;
    } else {
      b.items = b.items.concat(result.items || []);
      b.total = result.total || b.total;
    }
    b.loaded = true;
    b.loading = false;
    if (state.route.name === 'browse') refreshView(offset > 0);
  } catch {
    if (token !== b.token) return;
    b.loading = false;
    if (offset === 0) {
      b.error = true;
      if (state.route.name === 'browse') refreshView(false);
    } else {
      if (state.route.name === 'browse') refreshView(true);
      toast('Could not load more words. Please try again.');
    }
  }
}

function selectLetter(letter) {
  const l = String(letter || '').toLowerCase();
  if (!/^[a-z]$/.test(l)) return;
  browseFetch(l, 0);
  if (state.route.name === 'browse') {
    el.view.focus({ preventScroll: true });
    announceView();
  }
}

async function loadMoreBrowse(button) {
  const b = state.browse;
  if (b.loading || b.items.length >= b.total) return;
  button.disabled = true;
  const label = button.querySelector('span');
  if (label) label.textContent = 'Loading…';
  await browseFetch(b.letter, b.items.length);
}

/* ---------- Slang and abbreviations ---------- */

async function ensureSlang() {
  const s = state.slang;
  if (s.loading || s.loaded) return;
  const token = ++s.token;
  s.loading = true;
  s.error = false;
  if (state.route.name === 'slang') refreshView(false);
  try {
    const result = await api.slang(0, 500);
    if (token !== s.token) return;
    s.items = Array.isArray(result.items) ? result.items : [];
    s.total = Number(result.total) || s.items.length;
    s.loaded = true;
    s.loading = false;
  } catch {
    if (token !== s.token) return;
    s.loading = false;
    s.error = true;
  }
  if (state.route.name === 'slang') refreshView(true);
}

function setSlangFilter(filter) {
  const value = ['all', 'abbreviation', 'slang'].includes(filter) ? filter : 'all';
  if (state.slang.filter === value) return;
  state.slang.filter = value;
  if (state.route.name === 'slang') refreshView(true);
}

