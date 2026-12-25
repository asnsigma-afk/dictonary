'use strict';

/**
 * Offline dictionary engine shared by the Electron main process, the local
 * preview server, and the tests. It keeps the 50 MB bundle in memory and
 * answers queries with binary-search prefix lookups plus an inflection
 * fallback (for example "children" -> "child").
 */

const fs = require('fs');

const IRREGULAR = {
  // nouns
  children: ['child'], men: ['man'], women: ['woman'], people: ['person'],
  mice: ['mouse'], geese: ['goose'], feet: ['foot'], teeth: ['tooth'],
  oxen: ['ox'], lice: ['louse'], dice: ['die'], indices: ['index'],
  matrices: ['matrix'], vertices: ['vertex'], appendices: ['appendix'],
  analyses: ['analysis'], crises: ['crisis'], theses: ['thesis'],
  hypotheses: ['hypothesis'], phenomena: ['phenomenon'], criteria: ['criterion'],
  bacteria: ['bacterium'], curricula: ['curriculum'], memoranda: ['memorandum'],
  alumni: ['alumnus'], cacti: ['cactus'], fungi: ['fungus'], nuclei: ['nucleus'],
  radii: ['radius'], stimuli: ['stimulus'], syllabi: ['syllabus'], foci: ['focus'],
  // verbs
  am: ['be'], is: ['be'], are: ['be'], was: ['be'], were: ['be'], been: ['be'],
  has: ['have'], had: ['have'], does: ['do'], did: ['do'], done: ['do'], goes: ['go'],
  went: ['go'], gone: ['go'], saw: ['see'], seen: ['see'], came: ['come'],
  ran: ['run'], ate: ['eat'], eaten: ['eat'], took: ['take'], taken: ['take'],
  gave: ['give'], given: ['give'], made: ['make'], said: ['say'], told: ['tell'],
  thought: ['think'], brought: ['bring'], bought: ['buy'], caught: ['catch'],
  taught: ['teach'], found: ['find'], left: ['leave'], felt: ['feel'],
  kept: ['keep'], slept: ['sleep'], met: ['meet'], paid: ['pay'], sent: ['send'],
  spent: ['spend'], built: ['build'], heard: ['hear'], held: ['hold'],
  stood: ['stand'], understood: ['understand'], wrote: ['write'], written: ['write'],
  spoke: ['speak'], spoken: ['speak'], broke: ['break'], broken: ['break'],
  chose: ['choose'], chosen: ['choose'], drove: ['drive'], driven: ['drive'],
  knew: ['know'], known: ['know'], grew: ['grow'], grown: ['grow'],
  flew: ['fly'], flown: ['fly'], drew: ['draw'], drawn: ['draw'],
  threw: ['throw'], thrown: ['throw'], wore: ['wear'], worn: ['wear'],
  began: ['begin'], begun: ['begin'], drank: ['drink'], drunk: ['drink'],
  sang: ['sing'], sung: ['sing'], swam: ['swim'], swum: ['swim'],
  rang: ['ring'], rung: ['ring'], rose: ['rise'], risen: ['rise'],
  fell: ['fall'], fallen: ['fall'], blew: ['blow'], blown: ['blow'],
  hid: ['hide'], hidden: ['hide'],   shook: ['shake'], shaken: ['shake'],
  stole: ['steal'], stolen: ['steal'], froze: ['freeze'], frozen: ['freeze'],
  woke: ['wake'], woken: ['wake'], rode: ['ride'], ridden: ['ride'],
  forgot: ['forget'], forgotten: ['forget'],
  dying: ['die'], lying: ['lie'], tying: ['tie'], vying: ['vie'],
  fled: ['flee'], bled: ['bleed'], bred: ['breed'], fed: ['feed'], led: ['lead'],
  meant: ['mean'], became: ['become'], hung: ['hang'], gotten: ['get'], bitten: ['bite'],
  clung: ['cling'], crept: ['creep'], dealt: ['deal'], dwelt: ['dwell'],
  arose: ['arise'], arisen: ['arise'], awoke: ['awake'], awoken: ['awake'], shone: ['shine'],
  slid: ['slide'], slung: ['sling'], sped: ['speed'], spilt: ['spill'], spun: ['spin'],
  sprang: ['spring'], sprung: ['spring'], stank: ['stink'], stunk: ['stink'], swore: ['swear'],
  swung: ['swing'], trod: ['tread'], trodden: ['tread'], wept: ['weep'], wove: ['weave'],
  withdrew: ['withdraw'], withdrawn: ['withdraw'], wrung: ['wring'], forbade: ['forbid'],
  forbidden: ['forbid'], forgave: ['forgive'], forgiven: ['forgive'], forsaken: ['forsake'],
  forsook: ['forsake'], undertook: ['undertake'], undertaken: ['undertake'],
  overheard: ['overhear'], knelt: ['kneel'], lain: ['lie'], borne: ['bear'],
  dreamt: ['dream'], learnt: ['learn'], leapt: ['leap'], snuck: ['sneak'], pled: ['plead'],
  sank: ['sink'], sawn: ['saw'], strewn: ['strew'], withstood: ['withstand'],
  slain: ['slay'], sown: ['sow'], sewn: ['sew'], hewn: ['hew'], mown: ['mow'],
  proven: ['prove'], swollen: ['swell'], stricken: ['strike'], striven: ['strive'],
  strove: ['strive'], forborne: ['forbear'], outdone: ['outdo'], undone: ['undo'],
  redone: ['redo'], beaten: ['beat'], eaten: ['eat'], shaven: ['shave'], shorn: ['shear'],
  got: ['get'], fought: ['fight'], shrank: ['shrink'], shrunk: ['shrink'],
  sought: ['seek'], struck: ['strike'], stuck: ['stick'],
  // comparative and superlative forms
  better: ['good', 'well'], best: ['good', 'well'], worse: ['bad', 'well'],
  worst: ['bad', 'well'], more: ['many', 'much'], most: ['many', 'much'],
  less: ['little'], least: ['little'], further: ['far'], furthest: ['far'],
  farther: ['far'], farthest: ['far'], elder: ['old'], eldest: ['old'],
};

// Common contractions typed without an apostrophe. These are resolved before
// exact entries so "cant" and "wont" open can't and won't, not rare words.
// When someone types an accented borrowing (résumé, exposé, rosé), show the
// matching sense first instead of the unrelated verb or flower.
const ACCENT_FOCUS = {
  resume: { pos: 'noun', match: /academic and work history|summary of your/i, ipa: '/ˈrɛzəmeɪ/', syl: 3 },
  expose: { pos: 'noun', match: /impostor|fraud|disclosed|facts/i, ipa: '/ˌɛkspoʊˈzeɪ/', syl: 3 },
  rose: { pos: 'noun', match: /\bwine\b/i, ipa: '/roʊˈzeɪ/', syl: 2 },
};
const stripAccents = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const APOSTROPHE_FIXES = {
  cant: "can't", wont: "won't", dont: "don't", doesnt: "doesn't", didnt: "didn't",
  couldnt: "couldn't", wouldnt: "wouldn't", shouldnt: "shouldn't", isnt: "isn't",
  arent: "aren't", wasnt: "wasn't", werent: "weren't", havent: "haven't",
  hasnt: "hasn't", hadnt: "hadn't", mustnt: "mustn't", neednt: "needn't", aint: "ain't",
  im: "i'm", ive: "i've", youve: "you've", youre: "you're", youll: "you'll", youd: "you'd",
  hes: "he's", shes: "she's", weve: "we've",
  theyre: "they're", theyve: "they've", theyll: "they'll", theyd: "they'd",
  thats: "that's", theres: "there's", heres: "here's", whats: "what's",
  whos: "who's", wheres: "where's",
};

// Common fused misspellings of two-word phrases ("alot" -> "a lot").
const PHRASE_FIXES = {
  alot: 'a lot', infront: 'in front', atleast: 'at least', aswell: 'as well',
  thankyou: 'thank you', goodmorning: 'good morning',
};

// Past forms whose exact entries are obscure homographs (Ate the goddess,
// Fed, LED, a drove of cattle). Open the common verb and note the form.
const PREFER_BASE = {
  ate: 'eat', drew: 'draw', dug: 'dig', won: 'win', sat: 'sit', sang: 'sing',
  drove: 'drive', stole: 'steal', spoke: 'speak', shook: 'shake',
  fed: 'feed', led: 'lead', bred: 'breed', fled: 'flee', lent: 'lend',
};

// Verb forms that also have their own exact entry (usually an unrelated noun
// or adjective: rose the flower, thought an idea, left a direction). For a
// lowercase query, show the base verb's senses first, then the other meanings.
const FORM_BASES = {
  sent: 'send', tore: 'tear', felt: 'feel', built: 'build', broke: 'break',
  burnt: 'burn', thought: 'think', rose: 'rise', woke: 'wake', spent: 'spend',
  lost: 'lose', kept: 'keep', heard: 'hear', held: 'hold', made: 'make',
  paid: 'pay', said: 'say', sold: 'sell', told: 'tell', stood: 'stand',
  understood: 'understand', found: 'find', saw: 'see', left: 'leave',
  met: 'meet', meant: 'mean', shot: 'shoot', struck: 'strike', stuck: 'stick',
  sought: 'seek',
};

function normalize(word) {
  return String(word ?? '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019\u02BC`]/g, "'")
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanQuery(raw) {
  return normalize(raw).replace(/^[!?,;:"()[\]{}]+|[!?,;:"()[\]{}]+$/g, '').trim();
}

function addUnique(list, value) {
  if (value && !list.includes(value)) list.push(value);
}

const VOWELS = 'aeiou';
const CONSONANTS = 'bcdfghjklmnpqrstvwxyz';
const isVowel = (ch) => VOWELS.includes(ch);
const isConsonant = (ch) => CONSONANTS.includes(ch);

function baseCandidates(q) {
  const out = [];
  const add = (s) => addUnique(out, s);

  for (const base of IRREGULAR[q] || []) add(base);

  // possessives (children's -> child, boss' -> boss)
  if (q.endsWith("'s")) {
    const owner = q.slice(0, -2);
    add(owner);
    for (const base of IRREGULAR[owner] || []) add(base);
  }
  if (q.endsWith("s'")) {
    add(q.slice(0, -1));
    add(q.slice(0, -2));
  }
  if (q.endsWith("'")) add(q.slice(0, -1));

  // hyphen / space variants ("ice-cream" -> "ice cream", "e mail" -> "email")
  if (q.includes(' ')) {
    add(q.replace(/\s+/g, '-'));
    add(q.replace(/\s+/g, ''));
  }
  if (q.includes('-')) {
    add(q.replace(/-/g, ' '));
    add(q.replace(/-/g, ''));
  }
  // Compound plurals: mothers-in-law -> mother-in-law, courts-martial -> court-martial.
  if (q.includes(' ') || q.includes('-')) {
    const first = q.split(/[-\s]+/)[0];
    if (first && first.length > 3) {
      for (const base of baseCandidates(first)) {
        if (base && base !== first) add(`${base}${q.slice(first.length)}`);
      }
    }
  }

  // plural and third-person singular
  if (q.endsWith('ies') && q.length > 4) {
    add(`${q.slice(0, -3)}y`); // studies -> study
    add(q.slice(0, -1)); // movies -> movie, cookies -> cookie
  } else if (q.endsWith('ves') && q.length > 4) {
    add(`${q.slice(0, -3)}f`); // wolves -> wolf
    add(`${q.slice(0, -3)}fe`); // knives -> knife
    add(q.slice(0, -1)); // saves -> save, caves -> cave
  } else if (q.endsWith('es') && q.length > 3) {
    if (/(sses|ches|shes|xes|zes)$/.test(q)) add(q.slice(0, -2)); // passes, watches, boxes
    add(q.slice(0, -1)); // uses -> use, notes -> note, toes -> toe
    add(q.slice(0, -2)); // buses -> bus, heroes -> hero
  } else if (q.endsWith('s') && !q.endsWith('ss') && q.length > 2) {
    add(q.slice(0, -1));
  }

  // past tense
  if (q.endsWith('ed') && q.length > 3) {
    if (q.endsWith('ied') && q.length > 4) {
      add(`${q.slice(0, -3)}y`); // carried -> carry
      add(q.slice(0, -1)); // tied -> tie, died -> die
    }
    const stem = q.slice(0, -2);
    const last = stem[stem.length - 1];
    const prev = stem[stem.length - 2];
    if (stem.length >= 2 && last === prev && isConsonant(last)) {
      // hopped -> hop, planned -> plan; but passed -> pass, called -> call
      add(stem);
      add(stem.slice(0, -1));
    } else {
      // hoping -> hope (not hop), noted -> note (not not), changed -> change
      const preferE = stem.length >= 2 && ((isVowel(prev) && isConsonant(last)) || last === 'c' || last === 'g');
      if (preferE) add(`${stem}e`);
      add(stem);
      if (!preferE) add(`${stem}e`);
    }
  }

  // present participle
  if (q.endsWith('ing') && q.length > 4) {
    const stem = q.slice(0, -3);
    const last = stem[stem.length - 1];
    const prev = stem[stem.length - 2];
    if (stem.length >= 2 && last === prev && isConsonant(last)) {
      // running -> run, sitting -> sit, passing -> pass, calling -> call
      add(stem);
      add(stem.slice(0, -1));
      add(`${stem}e`);
    } else {
      // hoping -> hope (not hop), noting -> note (not not), changing -> change
      const preferE = stem.length >= 2 && ((isVowel(prev) && isConsonant(last)) || last === 'c' || last === 'g' || last === 'u');
      if (preferE) add(`${stem}e`);
      add(stem);
      if (!preferE) add(`${stem}e`);
    }
  }

  // comparative and superlative
  if (q.endsWith('iest') && q.length > 5) add(`${q.slice(0, -4)}y`);
  if (q.endsWith('ier') && q.length > 4) add(`${q.slice(0, -3)}y`);
  if (q.endsWith('est') && q.length > 4) {
    const stem = q.slice(0, -3);
    // biggest -> big, thinnest -> thin, wettest -> wet
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
      add(stem.slice(0, -1));
    }
    add(stem);
    add(q.slice(0, -2));
  }
  if (q.endsWith('er') && q.length > 3) {
    const stem = q.slice(0, -2);
    // hotter -> hot, redder -> red, sadder -> sad
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
      add(stem.slice(0, -1));
    }
    add(stem);
    add(q.slice(0, -1));
  }

  return out.filter((x) => x && x !== q);
}

function lowerBound(sorted, value) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Reusable scratch rows for editDistance (words are limited to 28 characters).
const DIST_SCRATCH = [new Uint8Array(64), new Uint8Array(64), new Uint8Array(64)];

/** Optimal string alignment distance: insert, delete, substitute, transpose. */
function editDistance(a, b, max) {
  if (a === b) return 0;
  if (a.length > b.length) { const t = a; a = b; b = t; }
  const m = a.length;
  const n = b.length;
  if (n - m > max) return max + 1;
  if (m === 0) return n;
  // Banded DP with reusable scratch rows: only cells with |i - j| <= max can
  // be on a path with at most max edits. No per-row allocations.
  const INF = max + 1;
  const fitsScratch = n < DIST_SCRATCH[0].length;
  let prev2 = null;
  let prev = fitsScratch ? DIST_SCRATCH[0] : new Uint8Array(n + 1);
  let curr = fitsScratch ? DIST_SCRATCH[1] : new Uint8Array(n + 1);
  let next = fitsScratch ? DIST_SCRATCH[2] : new Uint8Array(n + 1);
  prev.fill(INF, 0, n + 1);
  for (let j = 0; j <= Math.min(n, max); j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    const lo = Math.max(1, i - max);
    const hi = Math.min(n, i + max);
    curr.fill(INF, 0, n + 1);
    curr[0] = i <= max ? i : INF;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = lo; j <= hi; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      let value = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      // Transposition uses the row from two steps back (OSA).
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
        const alt = prev2[j - 2] + 1;
        if (alt < value) value = alt;
      }
      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = curr;
    curr = next;
    next = prev2;
  }
  return Math.min(prev[n], max + 1);
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

class Lexicon {
  constructor(bundle) {
    if (!bundle || !bundle.entries || !bundle.meta) {
      throw new Error('Invalid dictionary bundle.');
    }
    this.entries = bundle.entries;
    this.meta = bundle.meta;
    // meta.words is already sorted by the builder; use it to skip a 522k-key
    // sort at startup. Fall back to a sort for custom or older bundles.
    const metaWords = this.meta.words;
    this.keys = Array.isArray(metaWords) && metaWords.length === Object.keys(this.entries).length
      ? metaWords.slice()
      : Object.keys(this.entries).sort();
    // Length buckets make typo suggestions scan only nearby word lengths.
    this.keysByLength = new Map();
    for (const key of this.keys) {
      const len = key.length;
      const bucket = this.keysByLength.get(len);
      if (bucket) bucket.push(key);
      else this.keysByLength.set(len, [key]);
    }
    this.discoverPool = (this.meta.discoverPool || []).filter((k) => this.entries[k]);
    this._previewCache = new Map();
    this._fuzzyCache = new Map();
    this._suggestCache = new Map();
    this._wotdOrder = null;

    // Frequency ranks (WordNet sense tags) align with meta.words.
    this.frequency = new Map();
    if (Array.isArray(this.meta.words) && Array.isArray(this.meta.freq)) {
      const count = Math.min(this.meta.words.length, this.meta.freq.length);
      for (let i = 0; i < count; i += 1) {
        const value = this.meta.freq[i];
        if (value > 0) this.frequency.set(this.meta.words[i], value);
      }
    }
  }

  freqOf(key) {
    return this.frequency.get(key) || 0;
  }

  /** Existing base words for an inflected query, most likely first. */
  inflectionBases(q) {
    let bases = baseCandidates(q).filter((k) => this.entries[k]);
    if (!bases.length) return bases;
    if (/^[a-z]+$/.test(q)) {
      // Comparatives and superlatives only resolve to adjective/adverb
      // bases: "pinterest" must not open the surname "Pinter", and
      // "grammer" must not open the nouns "gram" or "gramme".
      if ((q.endsWith('er') && q.length > 3) || (q.endsWith('est') && q.length > 4)) {
        bases = bases.filter((k) => {
          const entry = this.entries[k];
          return Boolean(entry && entry.groups.some((g) => g.pos === 'adjective' || g.pos === 'adverb'));
        });
      }
      // "bred" must not open "Br" (bromine); irregulars handle it first.
      if (q.endsWith('ed') && q.length > 3) bases = bases.filter((k) => k.length >= 3);
    }
    if (!bases.length) return bases;
    if (q.endsWith('ies') && q.length > 4) {
      const irregular = IRREGULAR[q] || [];
      if (!bases.some((k) => irregular.includes(k))) {
        // Prefer the common base: cookies -> cookie (not cooky), tries -> try (not trie).
        bases.sort((a, b) => this.freqOf(b) - this.freqOf(a) || a.localeCompare(b));
      }
      return bases;
    }
    if (q.endsWith('ves') && q.length > 4) {
      const baseS = q.slice(0, -1);
      const fCands = [`${q.slice(0, -3)}f`, `${q.slice(0, -3)}fe`].filter((k) => this.entries[k]);
      if (this.entries[baseS] && fCands.length) {
        const bestF = fCands.reduce((a, b) => (this.freqOf(b) > this.freqOf(a) ? b : a));
        const fFreq = this.freqOf(bestF);
        const sFreq = this.freqOf(baseS);
        // Wives, shelves, halves -> f/fe plural; saves, caves, lives -> base + s.
        const preferF = fFreq > 0 && fFreq >= 2 * Math.max(1, sFreq);
        const preferred = preferF ? [...fCands, baseS] : [baseS, ...fCands];
        const rest = bases.filter((k) => !preferred.includes(k));
        return [...preferred.filter((k) => this.entries[k]), ...rest];
      }
    }
    return bases;
  }

  static fromFile(filePath) {
    const bundle = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return new Lexicon(bundle);
  }

  publicMeta() {
    return {
      version: this.meta.version,
      built: this.meta.built,
      wordCount: this.meta.wordCount,
      senseCount: this.meta.senseCount,
      synsetCount: this.meta.synsetCount,
      slangCount: Array.isArray(this.meta.slang) ? this.meta.slang.length : 0,
      sources: this.meta.sources,
    };
  }

  preview(key) {
    if (this._previewCache.has(key)) return this._previewCache.get(key);
    const entry = this.entries[key];
    if (!entry) return null;
    const group = entry.groups[0];
    const sense = group && group.senses[0];
    const item = {
      key,
      w: entry.w,
      pos: group ? group.pos : '',
      d: sense ? sense.def : '',
    };
    this._previewCache.set(key, item);
    return item;
  }

  suggest(rawQuery, limit = 8) {
    const q = cleanQuery(rawQuery);
    const max = Math.max(1, Math.min(12, Number(limit) || 8));
    if (!q) return [];
    const trimmed = String(rawQuery ?? '').trim();
    const rawLower = trimmed === trimmed.toLowerCase();
    const cacheKey = `${q}|${max}|${rawLower ? 1 : 0}`;
    const cached = this._suggestCache.get(cacheKey);
    if (cached) return cached.slice();

    const out = [];
    const seen = new Set();
    const push = (key) => {
      if (seen.has(key) || out.length >= max) return;
      const p = this.preview(key);
      if (!p) return;
      seen.add(key);
      out.push({ key: p.key, w: p.w, pos: p.pos });
    };

    // Missing apostrophes resolve first: "cant" -> can't, "dont" -> don't.
    const apostrophe = APOSTROPHE_FIXES[q];
    if (apostrophe && this.entries[apostrophe]) push(apostrophe);
    const phrase = PHRASE_FIXES[q];
    if (phrase && this.entries[phrase]) push(phrase);

    const preferred = rawLower && PREFER_BASE[q] && this.entries[PREFER_BASE[q]] ? PREFER_BASE[q] : null;
    if (preferred) push(preferred);
    const exact = Boolean(this.entries[q]) && !preferred;
    // Rare exact words (many new Wiktionary entries have no frequency rank)
    // must not hide a common typo correction, for example helo -> hello.
    const exactIsRare = exact && this.freqOf(q) < 5;
    if (exact && !exactIsRare) push(q);

    // If typing an inflected form, offer its base word first (uses -> use).
    let inflected = Boolean(preferred);
    if (!exact && !preferred) {
      for (const base of this.inflectionBases(q)) {
        if (out.length >= max) break;
        const before = out.length;
        push(base);
        if (out.length > before) inflected = true;
      }
    }

    // Prefix matches, most common first so "dict" starts with dictionary.
    const start = lowerBound(this.keys, q);
    const matches = [];
    for (let i = start; i < this.keys.length; i += 1) {
      const key = this.keys[i];
      if (!key.startsWith(q)) break;
      if (key !== q) matches.push(key);
      if (matches.length > 4000) break;
    }
    matches.sort((a, b) => this.freqOf(b) - this.freqOf(a) || a.length - b.length || a.localeCompare(b));

    // Typo corrections: use fuzzy matches when nothing starts with the query,
    // or when the prefix matches are rare and a much more common correction
    // exists ("teh" -> the, "helo" -> hello, "gud" -> good).
    let fuzzyKeys = [];
    if ((!exact || exactIsRare) && !inflected) {
      const f = this.fuzzy(q, max);
      if (f.length) {
        const topPrefixFreq = matches.length ? this.freqOf(matches[0]) : 0;
        const topFuzzy = f[0];
        // "untill" -> "until" is a doubled-letter typo, not a partial prefix.
        const removed = q.startsWith(topFuzzy) ? q.slice(topFuzzy.length) : '';
        const repeatedTail = Boolean(removed) && [...removed].every((ch) => ch === topFuzzy[topFuzzy.length - 1]);
        const truncation = q.startsWith(topFuzzy) && topFuzzy.length < q.length && !repeatedTail;
        if (!matches.length) fuzzyKeys = f;
        else if (!truncation && topPrefixFreq < 5 && this.freqOf(topFuzzy) >= 30) fuzzyKeys = f;
      }
    }
    // A close, known extension of what the user typed ("perfum" -> perfume)
    // should lead before typo corrections.
    const closeKeys = fuzzyKeys.length
      ? matches.filter((key) => {
        const extra = key.length - q.length;
        return extra > 0 && extra <= 2 && this.freqOf(key) >= 3;
      })
      : [];
    if (exactIsRare) {
      // Only a common correction may lead before a rare exact word. Other rare
      // fuzzy neighbours must not push the exact word out, or hide it entirely.
      const commonFuzzy = fuzzyKeys.length > 0
        && this.freqOf(fuzzyKeys[0]) >= 30
        && this.freqOf(fuzzyKeys[0]) > this.freqOf(q)
        && editDistance(q, fuzzyKeys[0], 2) <= 1;
      if (commonFuzzy) {
        push(fuzzyKeys[0]);
        push(q);
        for (const key of closeKeys) push(key);
        for (const key of fuzzyKeys.slice(1)) push(key);
      } else {
        push(q);
        for (const key of closeKeys) push(key);
        for (const key of fuzzyKeys) push(key);
      }
    } else {
      for (const key of closeKeys) push(key);
      for (const key of fuzzyKeys) push(key);
    }
    for (const key of matches) push(key);
    if (this._suggestCache.size >= 80) this._suggestCache.delete(this._suggestCache.keys().next().value);
    this._suggestCache.set(cacheKey, out);
    return out.slice();
  }

  fuzzy(q, max = 6) {
    if (!q || q.length < 3 || q.length > 28) return [];
    const cacheKey = `${q}|${max}`;
    const cached = this._fuzzyCache.get(cacheKey);
    if (cached) return cached.slice();
    // Three-letter words and longer words get two edits (so "gud" finds
    // "good"); four-letter words get one edit to keep suggestions clean.
    const allowed = q.length === 3 || q.length >= 5 ? 2 : 1;
    // Short words need a strong frequency nudge ("teh" -> the); longer words
    // should let a one-edit transposition ("wierd" -> weird) win.
    const weight = q.length === 3 ? 0.9 : 0.55;
    const cap = q.length === 3 ? 2 : 1.4;
    const qSorted = [...q].sort().join('');
    const candidates = [];
    // Only scan words whose length is within the edit limit.
    for (let len = Math.max(1, q.length - allowed); len <= q.length + allowed; len += 1) {
      const bucket = this.keysByLength.get(len);
      if (!bucket) continue;
      for (const key of bucket) {
        if (key.startsWith(q)) continue;
        if (key.includes(' ') && !q.includes(' ')) continue;
        const d = editDistance(q, key, allowed);
        if (d <= allowed) {
          const freq = this.freqOf(key);
          const shown = this.entries[key].w;
          // All-caps acronyms (TBH, API) should not crowd out real words.
          const upper = shown.length <= 5 && shown === shown.toUpperCase() ? 1 : 0;
          const transposition = key.length === q.length && [...key].sort().join('') === qSorted ? 0 : 1;
          candidates.push({
            key,
            d,
            score: d - Math.min(cap, Math.log10(freq + 1) * weight) + upper * 0.45,
            sameFirst: key[0] === q[0] ? 0 : 1,
            upper,
            transposition,
            sameLast: key[key.length - 1] === q[q.length - 1] ? 0 : 1,
            lengthDiff: Math.abs(key.length - q.length),
          });
        }
      }
    }
    candidates.sort((a, b) => a.score - b.score
      || a.sameFirst - b.sameFirst
      || a.upper - b.upper
      || a.transposition - b.transposition
      || a.sameLast - b.sameLast
      || a.lengthDiff - b.lengthDiff
      || this.freqOf(b.key) - this.freqOf(a.key)
      || a.key.localeCompare(b.key));
    const result = candidates.slice(0, max).map((c) => c.key);
    if (this._fuzzyCache.size >= 80) this._fuzzyCache.delete(this._fuzzyCache.keys().next().value);
    this._fuzzyCache.set(cacheKey, result);
    return result.slice();
  }

  focusedEntry(entry, focus) {
    const index = entry.groups.findIndex((g) => g.pos === focus.pos && g.senses.some((s) => focus.match.test(s.def)));
    if (index < 0) return entry;
    const groups = entry.groups.slice();
    const group = groups.splice(index, 1)[0];
    const senses = group.senses.slice();
    const senseIndex = senses.findIndex((s) => focus.match.test(s.def));
    if (senseIndex > 0) senses.unshift(...senses.splice(senseIndex, 1));
    const out = { ...entry, groups: [{ ...group, senses }, ...groups] };
    if (focus.ipa) out.prons = [focus.ipa];
    if (focus.syl) out.syl = focus.syl;
    return out;
  }

  lookup(rawQuery) {
    const q = cleanQuery(rawQuery);
    if (!q) {
      return { query: '', exact: false, entry: null, key: null, suggestions: [] };
    }
    const rawText = String(rawQuery ?? '');
    const trimmed = rawText.trim();
    const rawLower = trimmed === trimmed.toLowerCase();
    const accented = stripAccents(rawText) !== rawText;
    // "cant", "wont", "dont" mean the apostrophe contraction; "alot" and
    // "infront" mean the spaced phrase.
    for (const table of [APOSTROPHE_FIXES, PHRASE_FIXES]) {
      const target = table[q];
      if (target && this.entries[target]) {
        return {
          query: rawQuery,
          normalized: q,
          exact: true,
          alias: true,
          baseWord: null,
          key: target,
          entry: this.entries[target],
          suggestions: [],
        };
      }
    }
    const preferred = rawLower ? PREFER_BASE[q] : null;
    if (preferred && this.entries[preferred]) {
      return {
        query: rawQuery,
        normalized: q,
        exact: false,
        baseWord: preferred,
        key: preferred,
        entry: this.entries[preferred],
        suggestions: [],
      };
    }
    if (this.entries[q]) {
      let entry = accented && ACCENT_FOCUS[q] ? this.focusedEntry(this.entries[q], ACCENT_FOCUS[q]) : this.entries[q];
      let baseWord = null;
      let formMerged = false;
      const formBase = rawLower && !accented ? FORM_BASES[q] : null;
      if (formBase && formBase !== q && this.entries[formBase]) {
        const baseEntry = this.entries[formBase];
        const baseSenses = baseEntry.groups.filter((g) => g.pos === 'verb').flatMap((g) => g.senses);
        if (baseSenses.length) {
          const ownVerb = entry.groups.filter((g) => g.pos === 'verb').flatMap((g) => g.senses);
          const other = entry.groups.filter((g) => g.pos !== 'verb');
          entry = { ...entry, groups: [{ pos: 'verb', senses: [...baseSenses, ...ownVerb] }, ...other] };
          baseWord = formBase;
          formMerged = true;
        }
      }
      return {
        query: rawQuery,
        normalized: q,
        exact: true,
        baseWord,
        formMerged,
        key: q,
        entry,
        suggestions: [],
      };
    }
    for (const base of this.inflectionBases(q)) {
      const entry = this.entries[base];
      if (entry) {
        return {
          query: rawQuery,
          normalized: q,
          exact: false,
          baseWord: base,
          key: base,
          entry,
          suggestions: [],
        };
      }
    }
    const suggestions = this.fuzzy(q, 6).map((k) => this.preview(k)).filter(Boolean);
    return {
      query: rawQuery,
      normalized: q,
      exact: false,
      baseWord: null,
      key: null,
      entry: null,
      suggestions,
    };
  }

  search(rawQuery, offset = 0, limit = 60) {
    const q = cleanQuery(rawQuery);
    const startOffset = Math.max(0, Number(offset) || 0);
    const max = Math.max(1, Math.min(100, Number(limit) || 60));
    if (!q) return { query: rawQuery, normalized: '', total: 0, items: [], suggestions: [] };

    const keys = [];
    const start = lowerBound(this.keys, q);
    for (let i = start; i < this.keys.length; i += 1) {
      const key = this.keys[i];
      if (!key.startsWith(q)) break;
      keys.push(key);
    }
    // Exact match first, then common words first, then alphabetical.
    keys.sort((a, b) => this.freqOf(b) - this.freqOf(a) || a.length - b.length || a.localeCompare(b));
    if (this.entries[q]) {
      const idx = keys.indexOf(q);
      if (idx > 0) {
        keys.splice(idx, 1);
        keys.unshift(q);
      } else if (idx < 0) {
        keys.unshift(q);
      }
    }

    const items = keys.slice(startOffset, startOffset + max).map((k) => this.preview(k)).filter(Boolean);
    // Offer typo corrections for misspelled words even when a few rare prefix
    // matches exist ("teh" also starts Tehran; "helo" starts helot).
    let suggestions = [];
    const aliasKey = APOSTROPHE_FIXES[q] || PHRASE_FIXES[q];
    const exactEntry = this.entries[q];
    const exactIsCommon = Boolean(exactEntry) && this.freqOf(q) >= 5;
    const hasExactOrBase = exactIsCommon || Boolean(aliasKey && this.entries[aliasKey]) || this.inflectionBases(q).length > 0;
    if (!hasExactOrBase) {
      const f = this.fuzzy(q, 6);
      if (f.length) {
        const topPrefixFreq = keys.length ? this.freqOf(keys[0]) : 0;
        const closeCorrection = !exactEntry || editDistance(q, f[0], 2) <= 1;
        if (!keys.length || (closeCorrection && topPrefixFreq < 5 && this.freqOf(f[0]) >= 30)) {
          suggestions = f.map((k) => this.preview(k)).filter(Boolean);
        }
      }
    }
    return {
      query: rawQuery,
      normalized: q,
      total: keys.length,
      items,
      suggestions,
    };
  }

  browse(letter, offset = 0, limit = 60) {
    const l = String(letter || '').toLowerCase();
    if (!/^[a-z]$/.test(l)) return { letter: l, total: 0, items: [] };
    const startOffset = Math.max(0, Number(offset) || 0);
    const max = Math.max(1, Math.min(120, Number(limit) || 60));
    const start = lowerBound(this.keys, l);
    const keys = [];
    for (let i = start; i < this.keys.length; i += 1) {
      const key = this.keys[i];
      if (key[0] !== l) break;
      keys.push(key);
    }
    return {
      letter: l,
      total: keys.length,
      items: keys.slice(startOffset, startOffset + max).map((k) => this.preview(k)).filter(Boolean),
    };
  }

  /** A fixed, shuffled rotation of the pool: no word repeats within 67 days. */
  wotdOrder() {
    if (!this._wotdOrder) {
      this._wotdOrder = this.discoverPool
        .slice()
        .sort((a, b) => hashString(`lexicon:order:${a}`) - hashString(`lexicon:order:${b}`) || a.localeCompare(b));
    }
    return this._wotdOrder;
  }

  wordOfDay(dateStr = localDateKey()) {
    if (!this.discoverPool.length) return null;
    const order = this.wotdOrder();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr));
    let dayNumber;
    if (match) {
      dayNumber = Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000);
    } else {
      dayNumber = Math.floor(Date.now() / 86400000);
    }
    const index = ((dayNumber % order.length) + order.length) % order.length;
    const key = order[index];
    return {
      date: dateStr,
      key,
      entry: this.entries[key],
    };
  }

  random(excludeKey = null) {
    const pool = this.discoverPool.filter((k) => k !== excludeKey && this.entries[k]);
    const source = pool.length ? pool : this.keys;
    const key = source[Math.floor(Math.random() * source.length)];
    return { key, entry: this.entries[key] };
  }

  boot(today = localDateKey()) {
    const featured = (this.meta.featured || [])
      .map((item) => this.entries[normalize(item.w)] ? this.preview(normalize(item.w)) : null)
      .filter(Boolean);
    return {
      meta: this.publicMeta(),
      featured,
      wotd: this.wordOfDay(today),
    };
  }

  /** Curated slang and abbreviation entries, newest list from meta.slang. */
  slang(offset = 0, limit = 100) {
    const list = Array.isArray(this.meta.slang) ? this.meta.slang : [];
    const startOffset = Math.max(0, Number(offset) || 0);
    const max = Math.max(1, Math.min(500, Number(limit) || 100));
    const items = list
      .slice(startOffset, startOffset + max)
      .map((record) => {
        const entry = this.entries[record.key];
        if (!entry) return null;
        const group = entry.groups.find((g) => g.pos === record.kind) || entry.groups[0];
        const sense = group && group.senses[0];
        return {
          key: record.key,
          w: entry.w,
          pos: group ? group.pos : '',
          d: sense ? sense.def : '',
          kind: record.kind,
        };
      })
      .filter(Boolean);
    return { total: list.length, items };
  }

  stats() {
    return {
      words: this.keys.length,
      senses: this.meta.senseCount,
      synsets: this.meta.synsetCount,
      slang: Array.isArray(this.meta.slang) ? this.meta.slang.length : 0,
      discoverPool: this.discoverPool.length,
    };
  }
}

module.exports = {
  Lexicon,
  normalize,
  cleanQuery,
  baseCandidates,
  editDistance,
  localDateKey,
  IRREGULAR,
};
