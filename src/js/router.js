'use strict';

/* ---------- Routing, actions, and events ---------- */

/* ---------- Routing and rendering ---------- */

function renderRoute({ preserveScroll = false, animate = true } = {}) {
  if (state.route.name !== 'entry') leaveOnlineEntry();
  if (state.route.name !== 'online') leaveOnlineLookup();
  const scroll = preserveScroll ? el.view.scrollTop : 0;
  el.view.classList.toggle('is-refreshing', !animate);
  updateDocumentTitle();
  switch (state.route.name) {
    case 'wotd':
      el.view.innerHTML = renderWotdView();
      ensureWeekWords();
      break;
    case 'browse':
      el.view.innerHTML = renderBrowse();
      break;
    case 'slang':
      el.view.innerHTML = renderSlang();
      break;
    case 'saved':
      el.view.innerHTML = renderSaved();
      break;
    case 'recent':
      el.view.innerHTML = renderRecent();
      break;
    case 'entry':
      el.view.innerHTML = renderEntry();
      break;
    case 'search':
      el.view.innerHTML = renderResults();
      break;
    case 'online':
      el.view.innerHTML = renderOnlineLookup();
      break;
    case 'discover':
    default:
      el.view.innerHTML = renderDiscover();
      break;
  }
  updateActiveNav();
  el.view.scrollTop = scroll;
}

function refreshView(preserveScroll = false) {
  renderRoute({ preserveScroll, animate: false });
}

function announceView() {
  if (!el.viewAnnouncer) return;
  const labels = {
    discover: 'Discover',
    wotd: 'Word of the Day',
    browse: 'Browse A–Z',
    slang: 'Slang & abbreviations',
    saved: 'Saved words',
    recent: 'Recently viewed',
  };
  let label = labels[state.route.name] || 'Lexicon';
  if (state.route.name === 'entry' && state.current) label = `${state.current.entry.w} entry`;
  else if (state.route.name === 'search' && state.searchState) label = `Search results for ${state.searchState.query}`;
  else if (state.route.name === 'online' && state.onlineLookup.query) label = `Online lookup for ${state.onlineLookup.query}`;
  el.viewAnnouncer.textContent = '';
  setTimeout(() => { el.viewAnnouncer.textContent = `${label} view`; }, 30);
}

function setRoute(route, options = {}) {
  state.route = route;
  renderRoute();
  if (options.focusView) {
    el.view.focus({ preventScroll: true });
    announceView();
  }
}

function navigateToRoute(name) {
  if (!['discover', 'wotd', 'browse', 'slang', 'saved', 'recent'].includes(name)) return;
  closeSuggestions();
  clearTimeout(state.suggestTimer);
  state.suggestToken += 1;
  setSearchValue('');
  setClearConfirm(false);

  if (name === 'browse') {
    const b = state.browse;
    if (!b.loaded && !b.loading && !b.error) {
      b.loading = true;
      setRoute({ name: 'browse' }, { focusView: true });
      browseFetch(b.letter || 'a', 0);
    } else {
      setRoute({ name: 'browse' }, { focusView: true });
    }
    return;
  }
  setRoute({ name }, { focusView: true });
  if (name === 'wotd') ensureWeekWords();
  if (name === 'slang') ensureSlang();
}

async function ensureWeekWords() {
  const today = state.wotd && state.wotd.date;
  if (!today) return;
  const cached = state.wotdWeek;
  if (cached && cached.date === today && (cached.loading || (cached.loaded && !cached.error))) return;

  state.wotdWeek = { date: today, loading: true, loaded: false, items: [], error: false };
  const dates = Array.from({ length: 6 }, (_, i) => addDaysKey(today, -(i + 1)));
  try {
    const items = await Promise.all(dates.map((d) => api.wotd(d)));
    if (!state.wotd || state.wotd.date !== today) return;
    state.wotdWeek = { date: today, loading: false, loaded: true, items: items.filter((x) => x && x.entry), error: false };
  } catch {
    if (!state.wotd || state.wotd.date !== today) return;
    state.wotdWeek = { date: today, loading: false, loaded: true, items: [], error: true };
  }
  const container = document.getElementById('week-container');
  if (container && state.route.name === 'wotd') container.innerHTML = renderWeekGrid(state.wotdWeek);
}

function toggleGroup(pos) {
  if (!pos) return;
  if (state.expandedGroups.has(pos)) state.expandedGroups.delete(pos);
  else state.expandedGroups.add(pos);
  refreshView(true);
}

function toggleRel(rel) {
  if (!rel) return;
  if (state.expandedRels.has(rel)) state.expandedRels.delete(rel);
  else state.expandedRels.add(rel);
  refreshView(true);
}

async function handleAction(action, target) {
  switch (action) {
    case 'random':
      surpriseMe(target);
      break;
    case 'speak':
      speak(target.dataset.word || (state.current && state.current.entry.w), target);
      break;
    case 'favorite': {
      if (!state.current) break;
      const added = toggleFavorite(state.current.key, state.current.entry);
      refreshSaveButton();
      toast(added ? 'Saved to your list' : 'Removed from saved words');
      break;
    }
    case 'copy-definition': {
      if (!state.current) break;
      const entry = state.current.entry;
      const firstDef = entry.groups[0] && entry.groups[0].senses[0] ? entry.groups[0].senses[0].def : '';
      const ok = await copyText(`${entry.w} — ${polishDef(firstDef)}`);
      toast(ok ? 'Definition copied' : 'Could not copy the definition');
      break;
    }
    case 'toggle-group':
      toggleGroup(target.dataset.pos);
      break;
    case 'toggle-rel':
      toggleRel(target.dataset.rel);
      break;
    case 'online-extras':
      loadOnlineExtras();
      break;
    case 'toggle-online':
      toggleOnlineExtras();
      break;
    case 'online-settings':
      openOnlineSettings(target);
      break;
    case 'donate':
      openDonatePage();
      break;
    case 'lookup-online':
      lookupOnline(target.dataset.query || (state.searchState && state.searchState.query));
      break;
    case 'retry-online-lookup':
      lookupOnline(state.onlineLookup.query);
      break;
    case 'back-to-search':
      if (state.searchState) setRoute({ name: 'search' }, { focusView: true });
      else navigateToRoute('discover');
      break;
    case 'remove-favorite':
      removeFavorite(target.dataset.key);
      toast('Removed from saved words');
      break;
    case 'remove-recent':
      removeRecent(target.dataset.key);
      break;
    case 'clear-recents':
      if (state.clearConfirm) {
        clearRecents();
      } else {
        setClearConfirm(true);
        refreshView(true);
      }
      break;
    case 'load-more-search':
      loadMoreSearch(target);
      break;
    case 'load-more-browse':
      loadMoreBrowse(target);
      break;
    case 'focus-search':
      el.searchInput.focus();
      el.searchInput.select();
      break;
    case 'retry-boot':
      window.location.reload();
      break;
    default:
      break;
  }
}

function handleDocumentClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  if (!target.closest('.search')) closeSuggestions();

  const routeEl = target.closest('[data-route]');
  if (routeEl) {
    navigateToRoute(routeEl.dataset.route);
    return;
  }

  const slangFilterEl = target.closest('[data-slang-filter]');
  if (slangFilterEl) {
    setSlangFilter(slangFilterEl.dataset.slangFilter);
    return;
  }

  const actionEl = target.closest('[data-action]');
  if (actionEl) {
    handleAction(actionEl.dataset.action, actionEl);
    return;
  }

  const letterEl = target.closest('[data-letter]');
  if (letterEl) {
    selectLetter(letterEl.dataset.letter);
    return;
  }

  const keyEl = target.closest('[data-key]');
  if (keyEl) {
    openKey(keyEl.dataset.key);
    return;
  }

  const wordEl = target.closest('[data-word]');
  if (wordEl) {
    openKey(wordEl.dataset.word);
  }
}

function isEditableTarget(target) {
  return target instanceof HTMLElement
    && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
}

function bindEvents() {
  document.addEventListener('click', handleDocumentClick);

  el.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!el.suggestions.hidden && state.suggestionIndex >= 0) {
      const item = state.suggestions[state.suggestionIndex];
      if (item) {
        openKey(item.key);
        return;
      }
    }
    submitSearch(el.searchInput.value);
  });

  el.searchInput.addEventListener('input', () => {
    syncSearchClear();
    state.suggestionIndex = -1;
    queueSuggestions(el.searchInput.value);
  });

  el.searchInput.addEventListener('focus', () => {
    if (!el.searchInput.value.trim()) return;
    if (state.suggestions.length) renderSuggestions();
    else queueSuggestions(el.searchInput.value, true);
  });

  el.searchInput.addEventListener('keydown', (event) => {
    const open = !el.suggestions.hidden && state.suggestions.length > 0;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        queueSuggestions(el.searchInput.value, true);
        return;
      }
      const next = state.suggestionIndex < state.suggestions.length - 1 ? state.suggestionIndex + 1 : 0;
      setSuggestionIndex(next);
    } else if (event.key === 'ArrowUp') {
      if (!open) return;
      event.preventDefault();
      const next = state.suggestionIndex > 0 ? state.suggestionIndex - 1 : state.suggestions.length - 1;
      setSuggestionIndex(next);
    } else if (event.key === 'Enter') {
      if (open && state.suggestionIndex >= 0) {
        event.preventDefault();
        const item = state.suggestions[state.suggestionIndex];
        if (item) openKey(item.key);
      }
    } else if (event.key === 'Escape') {
      if (!el.suggestions.hidden) {
        event.preventDefault();
        closeSuggestions();
      } else if (el.searchInput.value) {
        event.preventDefault();
        setSearchValue('');
        state.suggestions = [];
        state.suggestToken += 1;
        clearTimeout(state.suggestTimer);
      }
    } else if (event.key === 'Tab') {
      if (!el.suggestions.hidden) closeSuggestions();
    }
  });

  el.searchClear.addEventListener('click', () => {
    setSearchValue('');
    state.suggestions = [];
    state.suggestToken += 1;
    clearTimeout(state.suggestTimer);
    closeSuggestions();
    el.searchInput.focus();
  });

  document.addEventListener('keydown', (event) => {
    if (document.body.classList.contains('has-modal')) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      el.searchInput.focus();
      el.searchInput.select();
      return;
    }
    if (event.key === '/' && !isEditableTarget(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      el.searchInput.focus();
      el.searchInput.select();
      return;
    }
    if (event.key === 'Escape' && !el.suggestions.hidden) closeSuggestions();
  });
}

