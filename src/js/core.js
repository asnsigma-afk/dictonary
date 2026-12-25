'use strict';

/* ==========================================================================
   Lexicon renderer: API client, shared state, utilities, library, chrome
   ========================================================================== */

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

const LexiconAPI = window.LexiconAPI;
if (!LexiconAPI) throw new Error('Lexicon API definition failed to load.');
const bridge = window.lexicon && typeof window.lexicon.call === 'function' ? window.lexicon : null;
const api = bridge
  ? Object.fromEntries(Object.keys(LexiconAPI.METHODS).map((name) => [name, (...args) => bridge.call(name, ...args)]))
  : LexiconAPI.createHttpClient(fetchJson);

const $ = (selector, root = document) => root.querySelector(selector);

const el = {
  boot: $('#boot'),
  bootNote: $('#boot-note'),
  app: $('#app'),
  view: $('#view'),
  searchForm: $('#search-form'),
  searchInput: $('#search-input'),
  searchClear: $('#search-clear'),
  searchKbd: $('#search-kbd'),
  suggestions: $('#search-suggestions'),
  randomBtn: $('#random-btn'),
  savedBadge: $('#saved-badge'),
  sidebarCount: $('#sidebar-count'),
  toast: $('#toast'),
  viewAnnouncer: $('#view-announcer'),
};

const SENSE_PREVIEW_LIMIT = 4;
const REL_PREVIEW_LIMITS = { broader: 6, narrower: 8, similar: 6, related: 8 };
const REL_PANEL_LIMITS = { syn: 14, ant: 10 };
const REL_LABELS = [
  ['broader', 'More general'],
  ['narrower', 'More specific'],
  ['similar', 'Similar words'],
  ['related', 'Related words'],
];
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'.split('');
const THEME_STORE_KEY = 'lexicon.theme.v1';

const state = {
  meta: null,
  featured: [],
  wotd: null,
  wotdWeek: null,
  route: { name: 'discover' },
  current: null,
  favorites: [],
  recents: [],
  suggestions: [],
  suggestionIndex: -1,
  suggestToken: 0,
  suggestTimer: null,
  openToken: 0,
  expandedGroups: new Set(),
  expandedRels: new Set(),
  searchState: null,
  browse: { letter: 'a', items: [], total: 0, loading: false, loaded: false, error: false, token: 0 },
  slang: { items: [], total: 0, loading: false, loaded: false, error: false, filter: 'all', token: 0 },
  clearConfirm: false,
  clearConfirmTimer: null,
  toastTimer: null,
  speechTimer: null,
  online: {
    key: null,
    status: 'idle',
    data: null,
    error: '',
    visible: true,
    cache: new Map(),
    datamuseKey: '',
    token: 0,
    controller: null,
    audioEl: null,
    audioIndex: -1,
    audioPlaying: false,
    dialogTrigger: null,
  },
  onlineLookup: {
    query: '',
    status: 'idle',
    data: null,
    error: '',
    controller: null,
    token: 0,
  },
};

/* ---------- Small utilities ---------- */

const numberFormat = new Intl.NumberFormat('en-US');

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name, extraClass = '') {
  return `<svg class="icon${extraClass ? ` ${extraClass}` : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function num(value) {
  return numberFormat.format(Number(value) || 0);
}

function plural(count, one, many) {
  const value = Number(count) || 0;
  if (value === 1) return `1 ${one}`;
  return `${num(value)} ${many || `${one}s`}`;
}


/** Sentence-case a definition and finish it with punctuation. */
/** Convert WordNet's backtick quotes (`word') and double hyphens to typography. */
function tidyQuotes(text) {
  return text.replace(/`([^`']+)'/g, '‘$1’').replace(/--+/g, '—');
}

/** Sentence-case a definition, tidy quotes, and finish it with punctuation. */
function polishDef(text) {
  let s = tidyQuotes(String(text ?? '').replace(/\s+/g, ' ').trim());
  if (!s) return '';
  s = s.replace(/^([^A-Za-z]*)([a-z])/, (_, prefix, ch) => prefix + ch.toUpperCase());
  if (!/[.!?…]["'”’)\]]?$/.test(s)) s += '.';
  return s;
}

/** Capitalize and punctuate an example sentence. */
function polishExample(text) {
  let s = tidyQuotes(String(text ?? '').replace(/\s+/g, ' ').trim());
  if (!s) return '';
  s = s.replace(/^([^A-Za-z]*)([a-z])/, (_, prefix, ch) => prefix + ch.toUpperCase());
  if (!/[.!?…]["'”’)\]]?$/.test(s)) s += '.';
  return s;
}

function loadStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function saveStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can fail in private or locked-down environments; the app still works.
  }
}

function parseDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysKey(dateKey, delta) {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + delta);
  return localDateKey(d);
}

function formatDateLong(dateKey) {
  return parseDateKey(dateKey).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function formatDateCompact(dateKey) {
  return parseDateKey(dateKey).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function timeAgo(timestamp) {
  const then = Number(timestamp) || 0;
  const diff = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  if (hours < 48) return 'yesterday';
  return new Date(then).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function totalSenses(entry) {
  return entry.groups.reduce((sum, group) => sum + group.senses.length, 0);
}

function entryPreview(key, entry) {
  const group = entry.groups[0];
  const sense = group && group.senses[0];
  return {
    key,
    w: entry.w,
    pos: group ? group.pos : '',
    d: sense ? sense.def : '',
  };
}

function primarySense(entry) {
  // Prefer a sense with an example for the daily hero card.
  for (const group of entry.groups) {
    for (const sense of group.senses) {
      if (sense.ex && sense.ex.length) return { pos: group.pos, sense };
    }
  }
  const group = entry.groups[0];
  return { pos: group ? group.pos : '', sense: group ? group.senses[0] : { def: '' } };
}

/* ---------- Toast, speech, clipboard ---------- */

function toast(message) {
  el.toast.textContent = message;
  el.toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.toast.classList.remove('is-visible'), 2600);
}

/* ---------- Theme (light / dark) ---------- */

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function syncThemeToggle() {
  const dark = currentTheme() === 'dark';
  const button = document.getElementById('theme-toggle');
  if (button) button.setAttribute('aria-pressed', String(dark));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0f1713' : '#12382f');
}

function applyTheme(theme, persist = false) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  if (persist) {
    try {
      localStorage.setItem(THEME_STORE_KEY, next);
    } catch {
      // Storage can fail in locked-down environments; the theme still applies.
    }
  }
  syncThemeToggle();
}

function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next, true);
  toast(next === 'dark' ? 'Dark theme on' : 'Light theme on');
}

function initTheme() {
  syncThemeToggle();
  const button = document.getElementById('theme-toggle');
  if (button) button.addEventListener('click', toggleTheme);
  // Follow the system only while the reader has not saved a choice.
  try {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event) => {
      let saved = null;
      try { saved = localStorage.getItem(THEME_STORE_KEY); } catch { /* ignore */ }
      if (saved !== 'dark' && saved !== 'light') applyTheme(event.matches ? 'dark' : 'light');
    };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange);
  } catch {
    // System theme listening is optional.
  }
}

function preloadVoices() {
  if (!('speechSynthesis' in window)) return;
  try { window.speechSynthesis.getVoices(); } catch { /* ignore */ }
}

function speak(text, button = null) {
  const word = String(text || '').trim();
  if (!word) return;
  if (!('speechSynthesis' in window)) {
    toast('Pronunciation audio is not available here.');
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US';
    utterance.rate = 0.82;
    utterance.pitch = 1;
    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const english = voices.filter((v) => /^en[-_]/i.test(v.lang || ''));
    const preferred = english.find((v) => /natural|premium|enhanced/i.test(v.name || ''))
      || english.find((v) => /google|samantha|aria|jenny|zira|david/i.test(v.name || ''))
      || english.find((v) => /en[-_]US/i.test(v.lang || ''))
      || english[0];
    if (preferred) utterance.voice = preferred;

    let started = false;
    const clear = () => {
      if (button) button.classList.remove('is-speaking');
      clearTimeout(state.speechTimer);
    };
    utterance.onstart = () => { started = true; };
    utterance.onend = clear;
    utterance.onerror = (event) => {
      clear();
      const reason = event && event.error;
      if (reason !== 'canceled' && reason !== 'interrupted') {
        toast('Pronunciation audio could not play on this device.');
      }
    };
    if (button) {
      button.classList.add('is-speaking');
      clearTimeout(state.speechTimer);
      state.speechTimer = setTimeout(clear, 4500);
    }
    window.speechSynthesis.speak(utterance);
    // Some systems have no installed English voice and fail silently.
    if (button) {
      setTimeout(() => {
        if (!started && button.classList.contains('is-speaking')) {
          clear();
          toast('Pronunciation audio is not available on this device.');
        }
      }, 1500);
    }
  } catch {
    toast('Pronunciation audio could not play.');
  }
}

function openDonatePage() {
  const config = window.LEXICON_PAYMENTS || {};
  const url = typeof config.donateUrl === 'string' ? config.donateUrl.trim() : '';
  if (!url) {
    toast('Donations are not connected yet. Add a donate link in src/config/payments.js.');
    return;
  }
  if (window.lexicon && typeof window.lexicon.openExternal === 'function') {
    Promise.resolve(window.lexicon.openExternal(url)).catch(() => {
      toast('Could not open the donation page.');
    });
    return;
  }
  window.open(url, '_blank', 'noopener');
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ---------- Library (favorites and recents) ---------- */

function isFavorite(key) {
  return state.favorites.some((item) => item.key === key);
}


function recordRecent(key, entry) {
  const preview = entryPreview(key, entry);
  const item = { ...preview, at: Date.now() };
  state.recents = [item, ...state.recents.filter((x) => x.key !== key)].slice(0, 40);
  saveStore('lexicon.recents.v1', state.recents);
  updateSidebar();
}

function toggleFavorite(key, entry) {
  const exists = isFavorite(key);
  if (exists) {
    state.favorites = state.favorites.filter((item) => item.key !== key);
  } else {
    state.favorites = [{ ...entryPreview(key, entry), at: Date.now() }, ...state.favorites];
  }
  saveStore('lexicon.favorites.v1', state.favorites);
  updateSidebar();
  return !exists;
}

function removeFavorite(key) {
  state.favorites = state.favorites.filter((item) => item.key !== key);
  saveStore('lexicon.favorites.v1', state.favorites);
  updateSidebar();
  refreshSaveButton();
  if (state.route.name === 'saved') refreshView(true);
}

function removeRecent(key) {
  state.recents = state.recents.filter((item) => item.key !== key);
  saveStore('lexicon.recents.v1', state.recents);
  updateSidebar();
  if (state.route.name === 'recent') refreshView(true);
}

function setClearConfirm(value) {
  state.clearConfirm = value;
  clearTimeout(state.clearConfirmTimer);
  if (value) {
    state.clearConfirmTimer = setTimeout(() => {
      state.clearConfirm = false;
      if (state.route.name === 'recent') refreshView(true);
    }, 3800);
  }
}

function clearRecents() {
  state.recents = [];
  saveStore('lexicon.recents.v1', state.recents);
  setClearConfirm(false);
  updateSidebar();
  refreshView(true);
  toast('History cleared');
}

/* ---------- Sidebar and document chrome ---------- */

function updateSidebar() {
  const count = state.favorites.length;
  el.savedBadge.hidden = count === 0;
  el.savedBadge.textContent = count > 99 ? '99+' : String(count);
  if (state.meta) {
    el.sidebarCount.textContent = `${num(state.meta.wordCount)} words`;
  }
}

function updateActiveNav() {
  const map = {
    discover: 'discover',
    wotd: 'wotd',
    browse: 'browse',
    slang: 'slang',
    saved: 'saved',
    recent: 'recent',
  };
  const active = map[state.route.name] || null;
  document.querySelectorAll('.nav-item[data-route]').forEach((button) => {
    const isActive = button.dataset.route === active;
    button.classList.toggle('is-active', isActive);
    if (isActive) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function updateDocumentTitle() {
  const names = {
    discover: 'Lexicon 1.1 — English Dictionary',
    wotd: 'Word of the Day — Lexicon',
    browse: 'Browse A–Z — Lexicon',
    slang: 'Slang & abbreviations — Lexicon',
    saved: 'Saved words — Lexicon',
    recent: 'Recently viewed — Lexicon',
    search: 'Search — Lexicon',
    online: 'Online lookup — Lexicon',
  };
  if (state.route.name === 'online') {
    document.title = `${state.onlineLookup.query || 'Online lookup'} — Online lookup — Lexicon`;
  } else if (state.route.name === 'entry' && state.current) {
    document.title = `${state.current.entry.w} — Lexicon`;
  } else {
    document.title = names[state.route.name] || 'Lexicon — English Dictionary';
  }
}

function refreshSaveButton() {
  const button = el.view.querySelector('[data-action="favorite"]');
  if (!button || !state.current) return;
  const saved = isFavorite(state.current.key);
  button.classList.toggle('is-saved', saved);
  button.setAttribute('aria-pressed', String(saved));
  button.innerHTML = `${icon('bookmark')}<span>${saved ? 'Saved' : 'Save word'}</span>`;
}

