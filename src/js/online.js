'use strict';

/* ---------- Online extras: opt-in free APIs and optional free API key ---------- */

const ONLINE_STORE_KEY = 'lexicon.online.v1';
const OPEN_DICT_ENDPOINT = 'https://api.opendictionary.dev/api/v3/entries/en/';
const DATAMUSE_ENDPOINT = 'https://api.datamuse.com/words';
const ONLINE_TIMEOUT_MS = 9000;
const ETYMOLOGY_MAX_LENGTH = 520;

function loadOnlineSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(ONLINE_STORE_KEY) || '{}');
    const key = saved && typeof saved.datamuseKey === 'string' ? saved.datamuseKey.trim().slice(0, 200) : '';
    state.online.datamuseKey = key;
  } catch {
    state.online.datamuseKey = '';
  }
}

function saveOnlineSettings(key) {
  const clean = String(key || '').replace(/\s+/g, '').slice(0, 200);
  state.online.datamuseKey = clean;
  try {
    if (clean) localStorage.setItem(ONLINE_STORE_KEY, JSON.stringify({ datamuseKey: clean }));
    else localStorage.removeItem(ONLINE_STORE_KEY);
  } catch {
    // Storage can fail in locked-down environments; the key still works for this session.
  }
  if (typeof stopOnlineAudio === 'function') stopOnlineAudio();
  state.online.cache.clear();
  if (state.online.controller || state.online.status === 'loading') cancelOnlineRequest();
  state.online.status = 'idle';
  state.online.data = null;
  state.online.error = '';
  state.online.visible = true;
  if (state.current && state.route.name === 'entry') refreshView(true);
}

function updateOnlineDialog() {
  const input = $('#datamuse-key');
  const status = $('#datamuse-key-status');
  const remove = $('[data-online="remove-key"]');
  if (!input) return;
  const key = state.online.datamuseKey;
  input.type = 'password';
  input.value = key;
  if (remove) remove.disabled = !key;
  if (status) {
    status.textContent = key
      ? 'A free Datamuse key is saved on this computer.'
      : 'No key saved. Datamuse works without a key until 1 February 2027.';
  }
}

function openOnlineSettings(trigger) {
  const backdrop = $('#online-dialog');
  if (!backdrop || !backdrop.hidden) return;
  state.online.dialogTrigger = trigger || document.activeElement;
  updateOnlineDialog();
  backdrop.hidden = false;
  document.body.classList.add('has-modal');
  if (el.app) el.app.inert = true;
  requestAnimationFrame(() => {
    const input = $('#datamuse-key');
    if (input) input.focus();
  });
}

function closeOnlineSettings() {
  const backdrop = $('#online-dialog');
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  document.body.classList.remove('has-modal');
  if (el.app) el.app.inert = false;
  const trigger = state.online.dialogTrigger;
  state.online.dialogTrigger = null;
  if (trigger && typeof trigger.focus === 'function' && trigger.isConnected) {
    trigger.focus({ preventScroll: true });
  }
}

function handleOnlineKeydown(event) {
  const backdrop = $('#online-dialog');
  if (!backdrop || backdrop.hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeOnlineSettings();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [...backdrop.querySelectorAll('button:not([disabled]), input:not([disabled])')]
    .filter((node) => node.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function handleOnlineClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const audioBtn = target.closest('[data-online-audio]');
  if (audioBtn) {
    event.preventDefault();
    toggleOnlineAudio(Number(audioBtn.dataset.onlineAudio));
    return;
  }

  const backdrop = $('#online-dialog');
  if (backdrop && !backdrop.hidden && target === backdrop) {
    closeOnlineSettings();
    return;
  }

  const control = target.closest('[data-online]');
  if (!control) return;
  const action = control.dataset.online;
  if (action === 'close') {
    closeOnlineSettings();
  } else if (action === 'remove-key') {
    saveOnlineSettings('');
    updateOnlineDialog();
    const status = $('#datamuse-key-status');
    if (status) status.textContent = 'Key removed. Datamuse works without a key until 1 February 2027.';
    const input = $('#datamuse-key');
    if (input) input.focus();
  }
}

function initOnline() {
  loadOnlineSettings();
  document.addEventListener('click', handleOnlineClick);
  document.addEventListener('keydown', handleOnlineKeydown);
  const form = $('#online-key-form');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = $('#datamuse-key');
      saveOnlineSettings(input ? input.value : '');
      updateOnlineDialog();
      const status = $('#datamuse-key-status');
      if (status) {
        status.textContent = state.online.datamuseKey
          ? 'Key saved on this computer. The next online lookup will use it.'
          : 'Key removed. Datamuse works without a key until 1 February 2027.';
      }
      const newInput = $('#datamuse-key');
      if (newInput) newInput.focus();
    });
  }
  updateOnlineDialog();
}

/* ---------- Fetching and parsing ---------- */

async function fetchOnlineJson(url, signal) {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (response.status === 404) return null;
  if (!response.ok) {
    const error = new Error(`Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function cleanOnlineText(value, maxLength = 1000) {
  let text = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, first, second) => second || first)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])(?=\s|$)/g, '$1')
    .trim();
  if (text.length > maxLength) {
    const cut = text.slice(0, maxLength);
    const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    if (sentenceEnd > maxLength * 0.45) {
      text = `${cut.slice(0, sentenceEnd + 1).trim()} …`;
    } else {
      const boundary = cut.lastIndexOf(' ');
      text = `${cut.slice(0, boundary > maxLength * 0.6 ? boundary : maxLength).trim()}…`;
    }
  }
  return text;
}

function cleanEtymology(raw) {
  const blocks = String(raw ?? '')
    .split(/\n+/)
    .map((block) => block.trim())
    .filter(Boolean)
    .filter((block) => !/^(?:cognates?\b|cognate with\b|etymology\b|alternative forms?\b|related terms?\b|references?\b|further reading\b|see also\b|derived terms?\b|descendants?\b|pronunciation\b|noun\b|verb\b|adjective\b|adverb\b)/i.test(block))
    .filter((block) => block.length >= 70 || /[.!?]$/.test(block));
  let text = cleanOnlineText(blocks.join(' '), 4000);
  text = text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
  if (text.length <= ETYMOLOGY_MAX_LENGTH) return text;
  const cut = text.slice(0, ETYMOLOGY_MAX_LENGTH);
  const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentenceEnd >= 140) return `${cut.slice(0, sentenceEnd + 1).trim()} …`;
  const separator = Math.max(cut.lastIndexOf('; '), cut.lastIndexOf(', '), cut.lastIndexOf(' — '));
  if (separator >= ETYMOLOGY_MAX_LENGTH * 0.45) {
    return `${cut.slice(0, separator).replace(/[\s,;—–-]+$/, '').trim()} …`;
  }
  const boundary = cut.lastIndexOf(' ');
  return `${cut.slice(0, boundary > ETYMOLOGY_MAX_LENGTH * 0.6 ? boundary : ETYMOLOGY_MAX_LENGTH).trim()}…`;
}

function normalizeExample(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isCleanOnlineExample(raw, type) {
  if (typeof raw !== 'string') return false;
  const source = raw.trim();
  if (!source || source.length > 300) return false;
  if (/[[\]{}<>]|\.\.\.|…|ſ/.test(source)) return false;
  if (/see Citations:|^For (?:more )?quotations?\b/i.test(source)) return false;
  if (/^(?:\d{1,4}\s*,|\d{3,4}\s+[A-Z])/.test(source)) return false;
  if (/^(?:Me|My)\b/.test(source)) return false;
  const text = cleanOnlineText(source, 1000);
  const limit = type === 'quotation' ? 200 : 220;
  if (text.length < 15 || text.length > limit) return false;
  if (/\b(?:fuck|fucked|fucking|shit|bitch|asshole|cunt|damn)\b/i.test(text)) return false;
  if (!/^[A-Z0-9"“'‘]/.test(text)) return false;
  if (!/[.!?]["'”’)]?$/.test(text)) return false;
  return true;
}

function cleanAudioAuthor(raw) {
  const text = cleanOnlineText(raw, 80);
  if (!text || /no machine-readable author|assumed \(based on copyright|unknown author/i.test(text)) {
    return 'Wiktionary contributor';
  }
  const speaker = /^Speaker:\s*(.+?)(?:,\s*Recorder:.*|\s+Recorder:.*)?$/i.exec(text);
  if (speaker) return speaker[1].trim();
  return text;
}

function audioLabel(accents) {
  const list = Array.isArray(accents) ? accents.map((item) => String(item).toUpperCase()) : [];
  for (const code of ['US', 'UK', 'AU', 'CA']) {
    if (list.includes(code)) return code;
  }
  return list[0] && list[0].length <= 6 ? list[0] : 'EN';
}

function audioRank(accents) {
  const order = ['US', 'UK', 'AU', 'CA'];
  const list = Array.isArray(accents) ? accents.map((item) => String(item).toUpperCase()) : [];
  const index = order.findIndex((code) => list.includes(code));
  return index === -1 ? order.length : index;
}

function extractOnlineAudio(dictEntry) {
  const rawAudio = [];
  const seenAudio = new Set();
  if (dictEntry && Array.isArray(dictEntry.audio)) {
    for (const item of dictEntry.audio) {
      const url = item && typeof item.mp3Url === 'string' ? item.mp3Url : '';
      if (!/^https:\/\/upload\.wikimedia\.org\//.test(url) || seenAudio.has(url)) continue;
      seenAudio.add(url);
      rawAudio.push({
        url,
        accent: audioLabel(item.accents),
        rank: audioRank(item.accents),
        author: cleanAudioAuthor(item.author),
        license: cleanOnlineText(item.license && item.license.name ? item.license.name : '', 40),
      });
    }
  }
  rawAudio.sort((a, b) => a.rank - b.rank);
  return rawAudio.slice(0, 3).map(({ rank, ...item }) => item);
}

function extractOnlineHomophones(dictEntry) {
  return dictEntry && Array.isArray(dictEntry.homophones)
    ? dictEntry.homophones.map((item) => cleanOnlineText(item, 40)).filter(Boolean).slice(0, 8)
    : [];
}

function extractOnlineRhymes(rhymePayload, wordLower) {
  const rhymes = [];
  const seenRhymes = new Set();
  if (Array.isArray(rhymePayload)) {
    for (const item of rhymePayload) {
      const word = cleanOnlineText(item && item.word, 32).toLowerCase();
      if (!word || word === wordLower || seenRhymes.has(word)) continue;
      if (!/^[a-z][a-z' -]*$/.test(word)) continue;
      seenRhymes.add(word);
      rhymes.push(word);
      if (rhymes.length >= 12) break;
    }
  }
  return rhymes;
}

function extractOnlineData(dictPayload, rhymePayload, entry) {
  const dictEntry = dictPayload && Array.isArray(dictPayload.entries) && dictPayload.entries[0]
    ? dictPayload.entries[0]
    : null;

  const audio = extractOnlineAudio(dictEntry);

  const localExamples = new Set();
  for (const group of entry.groups || []) {
    for (const sense of group.senses || []) {
      for (const ex of sense.ex || []) localExamples.add(normalizeExample(ex));
    }
  }

  const candidateExamples = [];
  const seenExamples = new Set();
  for (const part of (dictEntry && Array.isArray(dictEntry.partsOfSpeech)) ? dictEntry.partsOfSpeech : []) {
    for (const sense of (part && Array.isArray(part.senses)) ? part.senses : []) {
      for (const example of (sense && Array.isArray(sense.examples)) ? sense.examples : []) {
        if (!example || typeof example.text !== 'string') continue;
        if (!isCleanOnlineExample(example.text, example.type)) continue;
        const text = cleanOnlineText(example.text, 1000);
        const normalized = normalizeExample(text);
        if (!normalized || localExamples.has(normalized) || seenExamples.has(normalized)) continue;
        seenExamples.add(normalized);
        candidateExamples.push({ text, quotation: example.type === 'quotation' });
      }
    }
  }
  candidateExamples.sort((a, b) => Number(a.quotation) - Number(b.quotation));
  const examples = candidateExamples.slice(0, 3).map((item) => item.text);

  const homophones = extractOnlineHomophones(dictEntry);
  const wordLower = String(entry.w || '').toLowerCase();
  const rhymes = extractOnlineRhymes(rhymePayload, wordLower);

  return {
    etymology: cleanEtymology(dictEntry && dictEntry.etymology),
    audio,
    examples,
    rhymes,
    rhymesChecked: Array.isArray(rhymePayload),
    homophones,
    notes: [],
  };
}

const ONLINE_POS = {
  n: 'noun', v: 'verb', adj: 'adjective', a: 'adjective', s: 'adjective',
  adv: 'adverb', r: 'adverb', interj: 'interjection', prep: 'preposition',
  conj: 'conjunction', pron: 'pronoun', det: 'determiner', num: 'numeral',
  phr: 'phrase', phrase: 'phrase',
};

function normalizeOnlinePos(raw) {
  const key = String(raw || '').toLowerCase().trim();
  if (!key) return '';
  return ONLINE_POS[key] || key.slice(0, 24);
}

/* Build a compact entry from the online dictionary for words that are not in
   the offline bundle. It uses the same shape as offline entries so the shared
   sense renderer can draw it. */
function extractOnlineLookupData(dictPayload, rhymePayload, query) {
  const entries = dictPayload && Array.isArray(dictPayload.entries)
    ? dictPayload.entries.filter((item) => item && typeof item === 'object')
    : [];
  const word = (dictPayload && typeof dictPayload.word === 'string' && dictPayload.word.trim())
    || String(query || '').trim();
  const groups = [];
  const groupByPos = new Map();
  const ipas = [];
  let totalSenses = 0;
  let etymology = '';
  let audio = [];
  let homophones = [];

  for (const dictEntry of entries) {
    if (!etymology && dictEntry.etymology) etymology = cleanEtymology(dictEntry.etymology);
    if (!audio.length) audio = extractOnlineAudio(dictEntry);
    if (!homophones.length) homophones = extractOnlineHomophones(dictEntry);
    for (const pron of Array.isArray(dictEntry.pronunciations) ? dictEntry.pronunciations : []) {
      const ipa = pron && typeof pron.ipa === 'string' ? cleanOnlineText(pron.ipa, 40) : '';
      if (!ipa || ipa.length > 32 || ipas.includes(ipa)) continue;
      ipas.push(ipa);
      if (ipas.length >= 2) break;
    }
    for (const part of Array.isArray(dictEntry.partsOfSpeech) ? dictEntry.partsOfSpeech : []) {
      const pos = normalizeOnlinePos(part && part.partOfSpeech);
      if (!pos) continue;
      let group = groupByPos.get(pos);
      if (!group) {
        group = { pos, senses: [] };
        groupByPos.set(pos, group);
        groups.push(group);
      }
      if (group.senses.length >= 6 || totalSenses >= 18) continue;
      for (const sense of (part && Array.isArray(part.senses)) ? part.senses : []) {
        if (group.senses.length >= 6 || totalSenses >= 18) break;
        const rawDef = sense && typeof sense.definition === 'string' ? sense.definition : '';
        const def = cleanOnlineText(rawDef, 360);
        if (!def || def.length < 2) continue;
        if (group.senses.some((item) => item.def.toLowerCase() === def.toLowerCase())) continue;
        const ex = [];
        const seenEx = new Set();
        for (const example of (sense && Array.isArray(sense.examples)) ? sense.examples : []) {
          if (ex.length >= 2) break;
          if (!example || typeof example.text !== 'string') continue;
          if (!isCleanOnlineExample(example.text, example.type)) continue;
          const text = cleanOnlineText(example.text, 1000);
          const norm = normalizeExample(text);
          if (!norm || seenEx.has(norm)) continue;
          seenEx.add(norm);
          ex.push(text);
        }
        group.senses.push({ def, ex });
        totalSenses += 1;
      }
    }
  }

  return {
    word: word || String(query || '').trim(),
    ipas: ipas.slice(0, 2),
    groups: groups.filter((group) => group.senses.length),
    etymology,
    audio,
    homophones,
    rhymes: extractOnlineRhymes(rhymePayload, word.toLowerCase()),
    rhymesChecked: Array.isArray(rhymePayload),
    notes: [],
  };
}

/* ---------- Online lookup for words outside the offline bundle ---------- */

function cancelOnlineLookup() {
  const lookup = state.onlineLookup;
  if (lookup.controller) {
    try { lookup.controller.abort(); } catch { /* ignore */ }
    lookup.controller = null;
  }
  lookup.token += 1;
  stopOnlineAudio();
}

function leaveOnlineLookup() {
  const lookup = state.onlineLookup;
  if (lookup.status === 'idle' && !lookup.controller && !state.online.audioPlaying) return;
  cancelOnlineLookup();
  lookup.status = 'idle';
  lookup.data = null;
  lookup.error = '';
}

function onlineLookupFailureMessage(dictError, rhymeError) {
  if ((dictError && dictError.name === 'AbortError') || (rhymeError && rhymeError.name === 'AbortError')) {
    return 'The online lookup took too long. Check your internet connection and try again.';
  }
  if (!dictError && rhymeError && (rhymeError.status === 401 || rhymeError.status === 403 || rhymeError.status === 429)) {
    return rhymeProblemText(rhymeError);
  }
  return 'Could not reach the online dictionary. Check your internet connection and try again.';
}

function focusOnlineLookup() {
  if (state.route.name !== 'online') return;
  refreshView(false);
  announceView();
  const heading = document.getElementById('online-lookup-title');
  if (heading) heading.focus({ preventScroll: true });
  else el.view.focus({ preventScroll: true });
}

async function lookupOnline(rawQuery) {
  const query = String(rawQuery ?? '').trim();
  if (!query) return;
  cancelOnlineLookup();
  const lookup = state.onlineLookup;
  lookup.query = query;
  lookup.status = 'loading';
  lookup.data = null;
  lookup.error = '';
  const token = ++lookup.token;
  const controller = new AbortController();
  lookup.controller = controller;
  const timeout = setTimeout(() => controller.abort(), ONLINE_TIMEOUT_MS);
  setRoute({ name: 'online' }, { focusView: true });

  const word = query;
  const datamuseUrl = `${DATAMUSE_ENDPOINT}?rel_rhy=${encodeURIComponent(word)}&max=12`
    + (state.online.datamuseKey ? `&key=${encodeURIComponent(state.online.datamuseKey)}` : '');
  const dictUrl = `${OPEN_DICT_ENDPOINT}${encodeURIComponent(word.toLowerCase())}`;

  let results;
  try {
    results = await Promise.allSettled([
      fetchOnlineJson(dictUrl, controller.signal),
      fetchOnlineJson(datamuseUrl, controller.signal),
    ]);
  } finally {
    clearTimeout(timeout);
  }

  if (token !== lookup.token || lookup.controller !== controller) return;
  lookup.controller = null;
  if (state.route.name !== 'online') return;

  const dictOk = results[0].status === 'fulfilled';
  const rhymeOk = results[1].status === 'fulfilled';
  if (!dictOk && !rhymeOk) {
    lookup.status = 'error';
    lookup.error = onlineLookupFailureMessage(results[0].reason, results[1].reason);
    focusOnlineLookup();
    return;
  }

  const dictPayload = dictOk ? results[0].value : null;
  const data = extractOnlineLookupData(dictPayload, rhymeOk ? results[1].value : null, query);
  if (!dictOk) data.notes.push('The online dictionary could not be reached right now. Only rhymes are shown.');
  if (!rhymeOk) data.notes.push(rhymeProblemText(results[1].reason));
  data.notes = data.notes.filter(Boolean);

  const hasAny = data.groups.length || data.rhymes.length || data.homophones.length || data.etymology || data.audio.length;
  if (!hasAny) {
    if (!dictOk) {
      lookup.status = 'error';
      lookup.error = onlineLookupFailureMessage(results[0].reason, null);
    } else {
      lookup.status = 'empty';
      lookup.error = `No online entry was found for “${query}”. Check the spelling, or try another word.`;
    }
    focusOnlineLookup();
    return;
  }

  lookup.status = 'ready';
  lookup.data = data;
  focusOnlineLookup();
}

function rhymeProblemText(error) {
  if (error && (error.status === 401 || error.status === 403 || error.status === 429)) {
    return state.online.datamuseKey
      ? 'Datamuse rejected the saved API key. Check it in Online & API key.'
      : 'Rhymes need a free Datamuse API key. Add one in Online & API key.';
  }
  return 'Rhymes are not available right now.';
}

function onlineFailureMessage(rhymeError) {
  if (rhymeError && (rhymeError.status === 401 || rhymeError.status === 403 || rhymeError.status === 429)) {
    return state.online.datamuseKey
      ? 'Datamuse rejected the saved API key. Check it in Online & API key.'
      : 'Datamuse now asks for a free API key. Add one in Online & API key, then try again.';
  }
  if (rhymeError && rhymeError.name === 'AbortError') {
    return 'The online lookup took too long. Check your internet connection and try again.';
  }
  return 'Could not reach the online sources. Check your internet connection and try again.';
}

/* ---------- State changes ---------- */

function stopOnlineAudio() {
  const online = state.online;
  if (online.audioEl) {
    try { online.audioEl.pause(); } catch { /* ignore */ }
  }
  online.audioPlaying = false;
  online.audioIndex = -1;
  updateOnlineAudioButtons();
}

function cancelOnlineRequest() {
  const online = state.online;
  if (online.controller) {
    try { online.controller.abort(); } catch { /* ignore */ }
    online.controller = null;
  }
  online.token += 1;
  stopOnlineAudio();
}

function leaveOnlineEntry() {
  const online = state.online;
  if (online.key === null && online.status === 'idle' && !online.controller && !online.audioPlaying) return;
  if (online.controller) cancelOnlineRequest();
  else {
    stopOnlineAudio();
    online.token += 1;
  }
  online.key = null;
  online.status = 'idle';
  online.data = null;
  online.error = '';
  online.visible = true;
}

function syncOnlineForEntry(key) {
  const online = state.online;
  if (online.key === key) return;
  cancelOnlineRequest();
  online.key = key;
  online.error = '';
  online.audioIndex = -1;
  online.audioPlaying = false;
  const cached = online.cache.get(key);
  if (cached) {
    online.status = 'ready';
    online.data = cached;
    online.visible = true;
  } else {
    online.status = 'idle';
    online.data = null;
    online.visible = true;
  }
}

function focusOnlineControl() {
  requestAnimationFrame(() => {
    const button = document.getElementById('online-toggle');
    if (button) button.focus({ preventScroll: true });
  });
}

function toggleOnlineExtras() {
  const online = state.online;
  if (online.status !== 'ready') return;
  if (online.visible) stopOnlineAudio();
  online.visible = !online.visible;
  refreshView(true);
  focusOnlineControl();
}

async function loadOnlineExtras() {
  const current = state.current;
  if (!current || state.route.name !== 'entry') return;
  const online = state.online;
  if (online.status === 'loading') return;

  cancelOnlineRequest();
  const token = ++online.token;
  const controller = new AbortController();
  online.controller = controller;
  const timeout = setTimeout(() => controller.abort(), ONLINE_TIMEOUT_MS);

  online.status = 'loading';
  online.error = '';
  online.visible = true;
  online.data = null;
  refreshView(true);

  const word = current.entry.w;
  const entryKey = current.key;
  const datamuseUrl = `${DATAMUSE_ENDPOINT}?rel_rhy=${encodeURIComponent(word)}&max=12`
    + (online.datamuseKey ? `&key=${encodeURIComponent(online.datamuseKey)}` : '');
  const dictUrl = `${OPEN_DICT_ENDPOINT}${encodeURIComponent(word.toLowerCase())}`;

  let results;
  try {
    results = await Promise.allSettled([
      fetchOnlineJson(dictUrl, controller.signal),
      fetchOnlineJson(datamuseUrl, controller.signal),
    ]);
  } finally {
    clearTimeout(timeout);
  }

  if (token !== online.token || online.controller !== controller) return;
  online.controller = null;
  if (!state.current || state.current.key !== entryKey || state.route.name !== 'entry') return;

  const dictOk = results[0].status === 'fulfilled';
  const rhymeOk = results[1].status === 'fulfilled';
  if (!dictOk && !rhymeOk) {
    online.status = 'error';
    online.error = onlineFailureMessage(results[1].reason);
    refreshView(true);
    focusOnlineControl();
    return;
  }

  const data = extractOnlineData(
    dictOk ? results[0].value : null,
    rhymeOk ? results[1].value : null,
    current.entry,
  );
  if (!dictOk) data.notes.push('Word origin, recordings, and extra examples are not available right now.');
  if (!rhymeOk) data.notes.push(rhymeProblemText(results[1].reason));

  online.data = data;
  online.status = 'ready';
  online.visible = true;
  online.cache.set(entryKey, data);
  refreshView(true);
  focusOnlineControl();
}

function toggleOnlineAudio(index) {
  const online = state.online;
  const data = state.route.name === 'online' ? state.onlineLookup.data : online.data;
  const track = data && Array.isArray(data.audio) ? data.audio[index] : null;
  if (!track) return;

  if (!online.audioEl) {
    const audio = new Audio();
    audio.preload = 'none';
    online.audioEl = audio;
    audio.addEventListener('ended', () => {
      online.audioPlaying = false;
      online.audioIndex = -1;
      updateOnlineAudioButtons();
    });
    audio.addEventListener('error', () => {
      online.audioPlaying = false;
      online.audioIndex = -1;
      updateOnlineAudioButtons();
      toast('The online recording could not play. Try Say it for the computer voice.');
    });
  }

  const audio = online.audioEl;
  if (online.audioPlaying && online.audioIndex === index) {
    audio.pause();
    online.audioPlaying = false;
    online.audioIndex = -1;
    updateOnlineAudioButtons();
    return;
  }

  audio.pause();
  online.audioIndex = index;
  online.audioPlaying = true;
  updateOnlineAudioButtons();
  audio.src = track.url;
  const playResult = audio.play();
  if (playResult && typeof playResult.catch === 'function') {
    playResult.catch(() => {
      if (online.audioIndex === index) {
        online.audioPlaying = false;
        online.audioIndex = -1;
        updateOnlineAudioButtons();
        toast('The online recording could not play. Check your connection, or use Say it.');
      }
    });
  }
}

function updateOnlineAudioButtons() {
  const online = state.online;
  document.querySelectorAll('[data-online-audio]').forEach((button) => {
    const index = Number(button.dataset.onlineAudio);
    const active = online.audioPlaying && online.audioIndex === index;
    button.classList.toggle('is-playing', active);
    button.setAttribute('aria-pressed', String(active));
    const label = button.querySelector('.audio-action');
    if (label) label.textContent = active ? 'Stop' : 'Play';
  });
}

/* ---------- Rendering ---------- */

function renderOnlineRail(entry, key) {
  const online = state.online;
  const current = online.key === key;
  const status = current ? online.status : 'idle';
  let message = '';
  let action = '';

  if (!current || status === 'idle') {
    message = '<p class="online-note">Word origins, recorded voices, rhymes, and extra examples from free online sources.</p>';
    action = `<button class="rail-btn online-start" id="online-toggle" type="button" data-action="online-extras">${icon('globe')}<span>Explore online extras</span></button>`;
  } else if (status === 'loading') {
    message = `<p class="online-note online-loading" role="status">${icon('globe')} Searching free online sources…</p>
      <div class="online-skeleton" aria-hidden="true"><span></span><span></span></div>`;
  } else if (status === 'error') {
    message = `<p class="online-error" role="status">${esc(online.error)}</p>`;
    action = `<button class="rail-btn online-start" id="online-toggle" type="button" data-action="online-extras">${icon('globe')}<span>Try again</span></button>`;
  } else {
    message = `<p class="online-note">${online.visible ? 'Online extras are shown below.' : 'Online extras are hidden.'}</p>`;
    action = `<button class="rail-btn online-toggle" id="online-toggle" type="button" data-action="toggle-online" aria-expanded="${online.visible}">${icon(online.visible ? 'chevron-down' : 'globe')}<span>${online.visible ? 'Hide online extras' : 'Show online extras'}</span></button>`;
  }

  return `
    <section class="rail-card rail-card--online" aria-label="Online extras" aria-busy="${status === 'loading'}">
      <h3 class="rail-title">${icon('globe')}Beyond the page<span class="online-tag">Online</span></h3>
      <div class="online-rail-body">
        <div class="online-rail-copy">${message}</div>
        <div class="online-rail-actions">
          ${action}
          <button class="online-settings-link" type="button" data-action="online-settings">${icon('settings')}<span>Online &amp; API key</span></button>
        </div>
      </div>
    </section>`;
}

function renderOnlineAudio(audio) {
  if (!audio.length) return '';
  const rows = audio.map((item, index) => `
    <div class="online-audio-row">
      <button class="online-audio-btn" type="button" data-online-audio="${index}" aria-pressed="false" aria-label="Play ${esc(item.accent)} recording${item.author ? ` by ${esc(item.author)}` : ''}">
        ${icon('volume')}<span class="audio-action">Play</span><span class="audio-accent">${esc(item.accent)}</span>
      </button>
      <span class="audio-meta">${esc(item.author || 'Wiktionary contributor')}${item.license ? ` · ${esc(item.license)}` : ''}</span>
    </div>`).join('');
  return `
    <section class="online-block" aria-label="Recorded pronunciation">
      <h3 class="online-block-title">${icon('volume')}Recorded voice</h3>
      <div class="online-audio-list">${rows}</div>
      <p class="online-block-source">Recordings from Wiktionary contributors</p>
    </section>`;
}

function renderOnlineOrigin(data) {
  if (!data.etymology) return '';
  return `
    <section class="online-block online-block--wide" aria-label="Word origin">
      <h3 class="online-block-title">${icon('book')}Word origin</h3>
      <p class="online-origin">${esc(data.etymology)}</p>
      <p class="online-block-source">From Wiktionary via Open Dictionary API</p>
    </section>`;
}

function renderOnlineRhymes(data) {
  if (!(data.rhymesChecked || data.homophones.length)) return '';
  const homophones = data.homophones.length
    ? `<p class="online-homophones"><span>Sounds like</span> ${data.homophones.map((item) => esc(item)).join(', ')}</p>`
    : '';
  return `
    <section class="online-block online-block--wide" aria-label="Rhymes and homophones">
      <h3 class="online-block-title">${icon('sparkle')}Rhymes</h3>
      ${data.rhymes.length
        ? `<div class="chip-list online-rhymes">${data.rhymes.map((word) => `<button class="chip" type="button" data-word="${esc(word)}">${esc(word)}</button>`).join('')}</div>`
        : '<p class="online-empty">No perfect rhymes found.</p>'}
      ${homophones}
      <p class="online-block-source">Rhymes from Datamuse. Homophones from Wiktionary.</p>
    </section>`;
}

function renderOnlineSection(entry, key) {
  const online = state.online;
  if (!online || online.key !== key || online.status !== 'ready' || !online.visible || !online.data) return '';
  const data = online.data;
  const hasContent = Boolean(data.etymology || data.audio.length || data.examples.length || data.rhymes.length || data.homophones.length);

  const origin = renderOnlineOrigin(data);

  const examples = data.examples.length ? `
    <section class="online-block" aria-label="More examples">
      <h3 class="online-block-title">${icon('sparkle')}More examples</h3>
      <div class="online-examples">${data.examples.map((text) => `<p class="online-example">“${esc(text)}”</p>`).join('')}</div>
      <p class="online-block-source">From Wiktionary via Open Dictionary API</p>
    </section>` : '';

  const rhymesBlock = renderOnlineRhymes(data);

  const notes = (data.notes || []).map((note) => `<p class="online-note-line">${esc(note)}</p>`).join('');
  const empty = hasContent
    ? ''
    : '<p class="online-empty">No extra notes were found for this word online. Try another word.</p>';

  return `
    <section class="online-section" id="online-section" aria-labelledby="online-heading">
      <header class="online-head">
        <div>
          <p class="online-kicker">${icon('globe')} From free online sources</p>
          <h2 class="online-heading" id="online-heading" tabindex="-1">Beyond the page</h2>
        </div>
        <button class="online-hide-btn" type="button" data-action="toggle-online">${icon('x')}<span>Hide</span></button>
      </header>
      ${notes}${empty}
      <div class="online-grid">
        ${origin}
        ${renderOnlineAudio(data.audio)}
        ${examples}
        ${rhymesBlock}
      </div>
      <p class="online-credit">Open Dictionary API (Wiktionary, CC BY-SA 4.0) and Datamuse. Online extras are optional and never change your offline entry.</p>
    </section>`;
}

function renderOnlineLookup() {
  const lookup = state.onlineLookup;
  const query = lookup.query || '';
  const back = `<button class="btn-secondary online-back-btn" type="button" data-action="back-to-search">${icon('arrow-left')}<span>Back to search</span></button>`;

  if (lookup.status === 'loading' || lookup.status === 'idle') {
    return `
      <div class="view-inner online-lookup-view">
        <div class="online-lookup-top">${back}</div>
        <div class="empty-state online-lookup-state" role="status" aria-live="polite">
          <div class="empty-icon">${icon('globe')}</div>
          <h1 class="empty-title">Looking up “${esc(query)}” online…</h1>
          <p class="empty-text">Checking the free online dictionary and Datamuse. This can take a moment.</p>
          <div class="online-skeleton online-skeleton--lookup" aria-hidden="true"><span></span><span></span><span></span></div>
        </div>
      </div>`;
  }

  if (lookup.status === 'empty' || lookup.status === 'error') {
    const isError = lookup.status === 'error';
    const suggestions = state.searchState && Array.isArray(state.searchState.suggestions)
      ? state.searchState.suggestions
      : [];
    const chips = suggestions.length
      ? `<div class="suggestion-block">
          <p class="suggestion-block-label">Did you mean</p>
          <div class="suggestion-chips">${suggestions.map((item) => `<button class="chip" type="button" data-key="${esc(item.key)}">${esc(item.w)}</button>`).join('')}</div>
        </div>`
      : '';
    return `
      <div class="view-inner online-lookup-view">
        <div class="online-lookup-top">${back}</div>
        <div class="empty-state online-lookup-state">
          <div class="empty-icon empty-icon--warm">${icon(isError ? 'wifi-off' : 'globe')}</div>
          <h1 class="empty-title">${isError ? 'Online lookup did not work' : 'No online entry found'}</h1>
          <p class="empty-text">${esc(lookup.error || 'Try again in a moment.')}</p>
          ${chips}
          <div class="empty-actions">
            <button class="btn-primary" type="button" data-action="retry-online-lookup">${icon('globe')}<span>Try again</span></button>
            <button class="btn-secondary" type="button" data-action="back-to-search">${icon('search')}<span>Back to search</span></button>
          </div>
        </div>
      </div>`;
  }

  const data = lookup.data;
  if (!data) return '';
  const notes = (data.notes || []).map((note) => `<p class="online-note-line">${esc(note)}</p>`).join('');
  const groupsHtml = data.groups.map((group) => renderGroup(group)).join('');
  const noDefs = groupsHtml
    ? ''
    : '<p class="online-empty online-no-defs">No definition was found in the online dictionary, but the extras below are available.</p>';
  const ipaHtml = data.ipas.length ? `<span class="entry-ipa">${esc(data.ipas.join(' · '))}</span>` : '';
  const blocks = [renderOnlineOrigin(data), renderOnlineAudio(data.audio), renderOnlineRhymes(data)].filter(Boolean);
  const extras = blocks.length ? `
    <section class="online-section online-section--lookup" aria-labelledby="online-lookup-extras-title">
      <header class="online-head">
        <div>
          <p class="online-kicker">${icon('globe')} From free online sources</p>
          <h2 class="online-heading" id="online-lookup-extras-title">Beyond the page</h2>
        </div>
      </header>
      <div class="online-grid">${blocks.join('')}</div>
    </section>` : '';
  const wordClass = data.word.length > 40 ? ' is-xlong' : data.word.length > 18 ? ' is-long' : '';

  return `
    <article class="entry online-lookup">
      <header class="entry-head">
        <div class="entry-head-main">
          <div class="entry-kicker"><span>Online lookup</span><span class="kicker-dot" aria-hidden="true"></span><span class="kicker-badge">${icon('globe')}Online only</span></div>
          <h1 class="entry-word${wordClass}" id="online-lookup-title" tabindex="-1">${esc(data.word)}</h1>
          <div class="entry-pron-row">
            ${ipaHtml}
            <button class="say-btn" type="button" data-action="speak" data-word="${esc(data.word)}" aria-label="Hear how to say ${esc(data.word)}">${icon('volume')}<span>Say it</span></button>
          </div>
        </div>
        ${back}
      </header>
      <div class="online-lookup-note">${icon('info')}<span>“<strong>${esc(data.word)}</strong>” is not in the offline dictionary. These definitions come from Wiktionary via Open Dictionary API, with rhymes from Datamuse. They are not saved offline.</span></div>
      ${notes}
      <div class="online-lookup-body">
        ${noDefs}
        ${groupsHtml}
        ${extras}
      </div>
      <p class="online-credit">Open Dictionary API (Wiktionary, CC BY-SA 4.0) and Datamuse. Online results are optional and never change your offline dictionary.</p>
    </article>`;
}
