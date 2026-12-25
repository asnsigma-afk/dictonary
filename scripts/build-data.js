#!/usr/bin/env node
'use strict';

/**
 * Builds the offline dictionary bundle from WordNet 3.1, the CMU Pronouncing
 * Dictionary, an open dictionary extract, an English Wiktionary extract, and a
 * curated set of modern and function words.
 *
 * Output: data/lexicon.json
 */

const fs = require('fs');
const path = require('path');
const wordnet = require('wordnet-db');
const cmu = require('cmu-pronouncing-dictionary').dictionary;
const { IRREGULAR } = require('../src/lib/lexicon');
const { loadCuratedRelations, filterEntryRelations } = require('./lib/relations');
const { loadVendorSource, FIXTURE_MISSES } = require('./lib/vendor');

const ROOT = path.resolve(__dirname, '..');
const DICT_DIR = wordnet.path;
const OUT_FILE = path.join(ROOT, 'data', 'lexicon.json');
const EXTRAS_FILE = path.join(ROOT, 'data', 'extras.json');
const SLANG_FILE = path.join(ROOT, 'data', 'slang.json');
const RELATIONS_FILE = path.join(ROOT, 'data', 'relations.json');
const VENDOR_FILE = path.join(ROOT, 'scripts', 'vendor', 'dictionary-extras.jsonl.gz');
// SHA-256 of the pinned open dictionary extract (see scripts/vendor/README).
const VENDOR_SHA256 = '688939ede847d453bdfa3579f77f359923723b6b76f18af4bb6ddafbe7759554';
const WIKTIONARY_FILE = path.join(ROOT, 'scripts', 'vendor', 'wiktionary-extras.jsonl.gz');
// SHA-256 of the compact English Wiktionary extract (see scripts/vendor/README).
const WIKTIONARY_SHA256 = 'c474b9b210855e03c03c33bc36ae0b5fd94a07d378ba1bc2e5f8d0413a3729e9';


const POS_FILES = [
  { file: 'noun', pos: 'noun' },
  { file: 'verb', pos: 'verb' },
  { file: 'adj', pos: 'adjective' },
  { file: 'adv', pos: 'adverb' },
];

const EXTRA_PRIORITY = {
  article: 0,
  determiner: 1,
  pronoun: 2,
  preposition: 3,
  conjunction: 4,
  interjection: 5,
  contraction: 6,
  informal: 7,
  phrase: 8,
  numeral: 9,
  prefix: 10,
  suffix: 11,
};
const BASE_PRIORITY = { noun: 0, verb: 1, adjective: 2, adverb: 3 };

// Words that make a good daily discovery. The build filters this list to words
// that exist in the bundle and have at least one example sentence.
const DISCOVER_POOL = [
  'serendipity', 'ephemeral', 'luminous', 'resilience', 'wanderlust',
  'mellifluous', 'ubiquitous', 'eloquent', 'quintessential', 'ethereal',
  'halcyon', 'ponder', 'epiphany', 'solitude', 'reverie', 'zephyr',
  'ineffable', 'sanguine', 'tenacious', 'curiosity', 'kaleidoscope',
  'labyrinth', 'nostalgia', 'lullaby', 'dawn', 'horizon', 'compassion',
  'courage', 'delight', 'discovery', 'elegance', 'embrace', 'flourish',
  'grace', 'harmony', 'imagination', 'inspire', 'kindle', 'liberty',
  'marvel', 'nurture', 'oasis', 'opulent', 'radiant', 'reverence',
  'serene', 'sublime', 'tender', 'tranquil', 'wonder', 'zest', 'wistful',
  'vivid', 'verdant', 'unfurl', 'timeless', 'savor', 'relish', 'rapture',
  'quench', 'profound', 'poise', 'nuance', 'mirth', 'linger', 'jubilant',
  'iridescent', 'glisten', 'felicity', 'euphoria', 'enchant', 'dulcet',
  'cherish', 'bask', 'aurora', 'ardor', 'alacrity', 'splendid', 'majestic',
  'whimsical', 'bucolic', 'gregarious', 'eloquence', 'sonder', 'petrichor',
  'solace', 'resplendent', 'scintillating', 'penumbra', 'lucid', 'muse',
];

const FEATURED_WORDS = [
  'serendipity', 'luminous', 'resilience', 'ephemeral',
  'eloquent', 'wanderlust', 'curiosity', 'solitude',
];

const EXTRA_FEATURED = ['hello', 'dictionary', 'beautiful', 'run'];

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

function cleanLemma(raw) {
  return raw
    .replace(/_/g, ' ')
    .replace(/\([a-z]+\)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize(word) {
  return String(word)
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019\u02BC`]/g, "'")
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalDisplay(raw) {
  // Mostly keep WordNet's casing. Prefer a form with uppercase if one exists
  // (for example "Friday"), otherwise lowercase.
  let w = cleanLemma(raw);
  if (/^[a-z]/.test(w)) {
    w = w.charAt(0).toLowerCase() + w.slice(1);
  }
  return w;
}

function titleCaseIfUpper(word) {
  return word;
}

// ---------------------------------------------------------------------------
// Pronunciation: CMU ARPAbet -> IPA
// ---------------------------------------------------------------------------

const ARPA_TO_IPA = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ',
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ',
  F: 'f', G: 'ɡ', HH: 'h', IH: 'ɪ', IY: 'i', JH: 'dʒ', K: 'k',
  L: 'l', M: 'm', N: 'n', NG: 'ŋ', OW: 'oʊ', OY: 'ɔɪ', P: 'p',
  R: 'r', S: 's', SH: 'ʃ', T: 't', TH: 'θ', UH: 'ʊ', UW: 'u',
  V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};

const VOWELS = new Set(['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW']);

// Legal English syllable onsets used to place stress marks at the start of a
// syllable (for example /ˈdɪkʃənˌɛri/, not /dˈɪkʃənˌɛri/).
const ONSET_CLUSTERS = new Set([
  'B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH', 'K', 'L', 'M', 'N', 'P', 'R', 'S', 'SH', 'T', 'TH', 'V', 'W', 'Y', 'Z', 'ZH',
  'PL', 'PR', 'PY', 'BL', 'BR', 'BY', 'TR', 'TW', 'TY', 'DR', 'DW', 'DY', 'KL', 'KR', 'KW', 'KY', 'GL', 'GR', 'GW', 'GY',
  'FL', 'FR', 'FY', 'VL', 'VR', 'VY', 'THR', 'THW', 'SL', 'SM', 'SN', 'SW', 'SF', 'SP', 'ST', 'SK', 'SHR',
  'SPL', 'SPR', 'STR', 'SKR', 'SKW', 'SKY', 'SPY', 'STY',
]);

/** Convert one ARPAbet word pronunciation to IPA and count syllables. */
function arpabetWordToIpa(pronunciation) {
  const parsed = [];
  for (const token of pronunciation.trim().split(/\s+/)) {
    const match = token.match(/^([A-Z]+)([012])?$/);
    if (!match) continue;
    const [, base, stress] = match;
    parsed.push({ base, stress: stress || '', vowel: VOWELS.has(base) });
  }

  const vowelIndexes = [];
  parsed.forEach((t, idx) => { if (t.vowel) vowelIndexes.push(idx); });
  if (!vowelIndexes.length) return { ipa: '', syllables: 0 };

  // Find where each syllable begins (its onset) using a simple maximal-onset
  // rule between consecutive vowels.
  const syllableStarts = [0];
  for (let v = 1; v < vowelIndexes.length; v += 1) {
    const prevVowel = vowelIndexes[v - 1];
    const thisVowel = vowelIndexes[v];
    const cluster = [];
    for (let i = prevVowel + 1; i < thisVowel; i += 1) cluster.push(parsed[i].base);

    let onsetStart = thisVowel;
    if (cluster.length) {
      let chosen = -1;
      for (let size = Math.min(3, cluster.length); size >= 1; size -= 1) {
        const suffix = cluster.slice(cluster.length - size).join('');
        if (ONSET_CLUSTERS.has(suffix)) { chosen = thisVowel - size; break; }
      }
      onsetStart = chosen >= 0 ? chosen : thisVowel - 1;
      if (onsetStart <= prevVowel) onsetStart = prevVowel + 1;
    }
    syllableStarts.push(onsetStart);
  }

  const stressAtIndex = new Map();
  vowelIndexes.forEach((vowelIdx, syllable) => {
    const token = parsed[vowelIdx];
    if (token.stress !== '1' && token.stress !== '2') return;
    let start = syllableStarts[syllable];
    // A syllable cannot start before the previous syllable start.
    if (syllable > 0 && start <= syllableStarts[syllable - 1]) start = vowelIdx;
    stressAtIndex.set(start, token.stress === '1' ? 'ˈ' : 'ˌ');
  });

  let primarySyllable = vowelIndexes.findIndex((vowelIdx) => parsed[vowelIdx].stress === '1');

  let ipa = '';
  parsed.forEach((token, idx) => {
    if (stressAtIndex.has(idx)) ipa += stressAtIndex.get(idx);
    if (token.vowel) {
      if (token.base === 'AH' && token.stress === '0') ipa += 'ə';
      else if (token.base === 'AH' && token.stress === '2') ipa += 'ʌ';
      else if (token.base === 'ER' && token.stress === '0') ipa += 'ɚ';
      else ipa += ARPA_TO_IPA[token.base] || '';
    } else {
      ipa += ARPA_TO_IPA[token.base] || '';
    }
  });

  // CMU sometimes marks two primary stresses in one word (retake, misprint).
  // Keep the first as primary and make later ones secondary.
  let primarySeen = false;
  ipa = ipa.replace(/ˈ/g, (mark) => {
    if (!primarySeen) { primarySeen = true; return mark; }
    return 'ˌ';
  });

  return { ipa, syllables: vowelIndexes.length, primarySyllable };
}

/** Convert an ARPAbet pronunciation (one word, or words separated by |) to IPA. */
function arpabetToIpa(pronunciation) {
  const words = pronunciation.split('|').map((p) => p.trim()).filter(Boolean);
  let ipa = '';
  let syllables = 0;
  let primarySyllable = -1;
  for (const word of words) {
    const converted = arpabetWordToIpa(word);
    if (!converted.ipa) continue;
    ipa += (ipa ? ' ' : '') + converted.ipa;
    syllables += converted.syllables;
    if (primarySyllable < 0) primarySyllable = converted.primarySyllable;
  }
  return { ipa: ipa ? `/${ipa}/` : '', syllables, primarySyllable };
}

// Build a map: lowercase word -> ordered list of ARPAbet pronunciations.
const cmuMap = new Map();
for (const [rawKey, pron] of Object.entries(cmu)) {
  const m = rawKey.match(/^(.*?)(?:\((\d+)\))?$/);
  if (!m) continue;
  const key = normalize(m[1]);
  const order = m[2] ? parseInt(m[2], 10) : 1;
  if (!key) continue;
  if (!cmuMap.has(key)) cmuMap.set(key, []);
  cmuMap.get(key).push({ order, pron });
}
for (const list of cmuMap.values()) {
  list.sort((a, b) => a.order - b.order);
}

function getPronunciations(word) {
  const key = normalize(word);
  let prons = (cmuMap.get(key) || []).map((x) => x.pron);

  // Phrases: combine the first pronunciation of each word.
  if (!prons.length && key.includes(' ')) {
    const parts = key.split(' ').filter(Boolean);
    const each = parts.map((part) => ((cmuMap.get(part) || [])[0] || {}).pron);
    if (each.every(Boolean)) prons = [each.join(' | ')];
  }

  // Hyphenated words: try the joined form or the parts.
  if (!prons.length && key.includes('-')) {
    const joined = key.replace(/-/g, '');
    if (cmuMap.has(joined)) prons = cmuMap.get(joined).map((x) => x.pron);
    else {
      const parts = key.split('-').filter(Boolean);
      const each = parts.map((part) => ((cmuMap.get(part) || [])[0] || {}).pron);
      if (each.every(Boolean)) prons = [each.join(' | ')];
    }
  }

  // Collect the citation pronunciation and its CMU alternates. Alternates
  // include fast-speech reductions (for example "good" as /ɡɪd/), so the
  // finalizer only keeps them for words with more than one part of speech
  // when they match a real heteronym pattern (stress pair, final s/z, -ate).
  const seen = new Set();
  const variants = [];
  let syllables = 0;
  for (const pron of prons) {
    const converted = arpabetToIpa(pron);
    if (!converted.ipa || seen.has(converted.ipa)) continue;
    seen.add(converted.ipa);
    variants.push(converted);
    if (!syllables) syllables = converted.syllables;
    if (variants.length >= 6) break;
  }

  return { variants, syllables };
}

/**
 * Choose up to two IPA forms for a word with more than one part of speech.
 * Orders them so the first matches the entry's leading part of speech.
 */
function selectHeteronymProns(variants, groups) {
  if (!variants || !variants.length) return [];
  const first = variants[0];
  if (variants.length === 1 || !groups) return [first.ipa];
  const posSet = new Set(groups.map((g) => g.pos));
  const firstPos = groups[0] ? groups[0].pos : '';
  // Heteronyms are noun/verb or adjective/verb pairs. Two non-verb parts of
  // speech (umbrella, antibiotic) only have dialect stress variants, not a
  // part-of-speech pronunciation change.
  if (!posSet.has('verb') || !(posSet.has('noun') || posSet.has('adjective'))) return [first.ipa];
  const inner = (ipa) => ipa.replace(/^\/|\/$/g, '');
  const isAte = (ipa) => /eɪt$/.test(inner(ipa));
  const isSchwaEnd = (ipa) => /(ət|ɪt)$/.test(inner(ipa));
  for (let i = 1; i < variants.length; i += 1) {
    const alt = variants[i];
    if (alt.syllables !== first.syllables) continue;
    const a = first.ipa;
    const b = alt.ipa;
    const sa = first.primarySyllable;
    const sb = alt.primarySyllable;
    if (sa >= 0 && sb >= 0 && sa !== sb) {
      const earlier = sa < sb ? a : b;
      const later = earlier === a ? b : a;
      return firstPos === 'verb' ? [later, earlier] : [earlier, later];
    }
    const ca = inner(a).slice(-1);
    const cb = inner(b).slice(-1);
    if ((ca === 's' && cb === 'z') || (ca === 'z' && cb === 's')) {
      const voiced = ca === 'z' ? a : b;
      const unvoiced = voiced === a ? b : a;
      return firstPos === 'verb' ? [voiced, unvoiced] : [unvoiced, voiced];
    }
    if (isAte(a) !== isAte(b) && (isSchwaEnd(a) || isSchwaEnd(b))) {
      const ate = isAte(a) ? a : b;
      const schwa = ate === a ? b : a;
      return firstPos === 'verb' ? [ate, schwa] : [schwa, ate];
    }
  }
  return [first.ipa];
}

// ---------------------------------------------------------------------------
// Gloss parsing
// ---------------------------------------------------------------------------

function parseGloss(gloss) {
  const clean = gloss.replace(/\s+/g, ' ').trim();
  let def = clean;
  let examples = [];

  // WordNet separates examples with `; "..."` or, in a few cases, `: "..."`.
  const marker = clean.match(/(?:^|[;:])\s*"/);
  if (marker && marker.index !== undefined) {
    def = clean.slice(0, marker.index).trim().replace(/[;:,\s]+$/, '');
    const tail = clean.slice(marker.index);
    examples = [...tail.matchAll(/"([^"]*)"/g)]
      .map((m) => m[1].replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }

  def = def.replace(/\s+/g, ' ').trim();
  return { def, examples };
}

// ---------------------------------------------------------------------------
// Parse WordNet index files (for sense ordering and lemma stats)
// ---------------------------------------------------------------------------

const offsetOrder = new Map(); // `${pos}|${key}` -> [offset, ...]

for (const { file, pos } of POS_FILES) {
  const text = fs.readFileSync(path.join(DICT_DIR, `index.${file}`), 'utf8');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith(' ')) continue;
    const tokens = line.trim().split(/\s+/);
    if (tokens.length < 6) continue;
    const lemma = cleanLemma(tokens[0]);
    const key = normalize(lemma);
    const p = tokens[1];
    if (!key) continue;
    const posName = p === 'n' ? 'noun' : p === 'v' ? 'verb' : p === 'a' || p === 's' ? 'adjective' : p === 'r' ? 'adverb' : null;
    if (!posName) continue;
    const offsets = tokens.slice(2).filter((t) => /^\d{8}$/.test(t));
    if (offsets.length) offsetOrder.set(`${posName}|${key}`, offsets);
  }
}

// Sense-tagged frequency counts from WordNet's semantic concordance. These are
// used only to rank search suggestions and results, never shown to the reader.
const tagCounts = new Map();
const tagCountsByPos = new Map();
{
  const SENSE_POS = { 1: 'noun', 2: 'verb', 3: 'adjective', 4: 'adverb', 5: 'adjective' };
  const senseText = fs.readFileSync(path.join(DICT_DIR, 'index.sense'), 'utf8');
  for (const line of senseText.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith(' ')) continue;
    const tokens = line.trim().split(/\s+/);
    if (tokens.length < 4) continue;
    const count = parseInt(tokens[3], 10) || 0;
    if (!count) continue;
    const [lemmaPart, typePart] = tokens[0].split('%');
    const lemma = lemmaPart.replace(/_/g, ' ');
    const key = normalize(lemma);
    if (!key) continue;
    tagCounts.set(key, (tagCounts.get(key) || 0) + count);
    const pos = SENSE_POS[(typePart || '').charAt(0)];
    if (pos) {
      const posKey = `${pos}|${key}`;
      tagCountsByPos.set(posKey, (tagCountsByPos.get(posKey) || 0) + count);
    }
  }
}

// ---------------------------------------------------------------------------
// Parse WordNet data files
// ---------------------------------------------------------------------------

const synsets = new Map(); // `${pos}:${offset}` -> synset

function synsetId(pos, offset) {
  return `${pos}:${offset}`;
}

let rawSynsetCount = 0;

for (const { file, pos } of POS_FILES) {
  const text = fs.readFileSync(path.join(DICT_DIR, `data.${file}`), 'utf8');
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{8} /.test(line)) continue;

    const bar = line.indexOf(' | ');
    if (bar < 0) continue;
    const gloss = line.slice(bar + 3);
    const tokens = line.slice(0, bar).trim().split(/\s+/);

    const offset = tokens[0];
    const ssType = tokens[2];
    const wordCount = parseInt(tokens[3], 16);
    if (!Number.isFinite(wordCount)) continue;

    let i = 4;
    const words = [];
    const seenInSynset = new Set();
    for (let n = 0; n < wordCount; n += 1) {
      const rawWord = tokens[i];
      const lexId = tokens[i + 1];
      i += 2;
      if (!rawWord) continue;
      const display = canonicalDisplay(rawWord);
      const key = normalize(display);
      if (!key || seenInSynset.has(key)) continue;
      seenInSynset.add(key);
      words.push({ w: display, key, lexId });
    }

    const ptrCount = parseInt(tokens[i], 10) || 0;
    i += 1;
    const ptrs = [];
    for (let n = 0; n < ptrCount; n += 1) {
      const symbol = tokens[i];
      const targetOffset = tokens[i + 1];
      const targetPosRaw = tokens[i + 2];
      const srcTgt = tokens[i + 3];
      i += 4;
      if (!symbol || !targetOffset || !targetPosRaw || !srcTgt) continue;
      const targetPos = targetPosRaw === 'n' ? 'noun'
        : targetPosRaw === 'v' ? 'verb'
          : targetPosRaw === 'a' || targetPosRaw === 's' ? 'adjective'
            : targetPosRaw === 'r' ? 'adverb' : 'noun';
      ptrs.push({
        symbol,
        targetOffset,
        targetPos,
        srcTgt,
      });
    }

    const { def, examples } = parseGloss(gloss);
    if (!words.length || !def) continue;

    const id = synsetId(pos, offset);
    // A few offsets share the same POS? Keep the first; they are unique in WordNet.
    if (synsets.has(id)) continue;

    let partOfSpeech = pos;
    if (pos === 'adjective' && ssType === 's') partOfSpeech = 'adjective';

    synsets.set(id, {
      id,
      offset,
      pos: partOfSpeech,
      words,
      ptrs,
      def,
      examples,
    });
    rawSynsetCount += 1;
  }
}

// ---------------------------------------------------------------------------
// Build entries from synsets
// ---------------------------------------------------------------------------

const entries = new Map(); // key -> internal entry

/** Prefer a lowercase spelling when WordNet has both "Friend" and "friend". */
function preferDisplay(current, candidate) {
  if (!current) return candidate;
  const currentLower = /^[a-z]/.test(current);
  const candidateLower = /^[a-z]/.test(candidate);
  if (!currentLower && candidateLower) return candidate;
  return current;
}

function ensureEntry(key, display) {
  if (!entries.has(key)) {
    entries.set(key, {
      w: display,
      groups: new Map(), // pos -> senses[]
      rel: {
        syn: new Set(),
        ant: new Set(),
        broader: new Set(),
        narrower: new Set(),
        similar: new Set(),
        related: new Set(),
      },
    });
  }
  const entry = entries.get(key);
  entry.w = preferDisplay(entry.w, display);
  return entry;
}

function addLimited(set, items, cap) {
  for (const item of items) {
    if (set.size >= cap) break;
    if (!item) continue;
    set.add(item);
  }
}

for (const syn of synsets.values()) {
  const synWords = syn.words.map((x) => x.w);

  for (let wi = 0; wi < syn.words.length; wi += 1) {
    const word = syn.words[wi];
    const entry = ensureEntry(word.key, word.w);

    const otherWords = [];
    for (let j = 0; j < synWords.length; j += 1) {
      if (j !== wi && normalize(synWords[j]) !== word.key) otherWords.push(synWords[j]);
    }

    const sense = {
      def: syn.def,
      ex: syn.examples,
      syn: [],
      ant: [],
      _offset: syn.offset,
    };
    const synSeen = new Set();
    for (const s of otherWords) {
      if (synSeen.size >= 10) break;
      if (!synSeen.has(s)) { synSeen.add(s); sense.syn.push(s); }
    }
    addLimited(entry.rel.syn, synSeen, 20);

    const antSeen = new Set();
    const addAnt = (items) => {
      for (const item of items) {
        if (antSeen.size >= 6) break;
        if (normalize(item) !== word.key) antSeen.add(item);
      }
    };

    for (const ptr of syn.ptrs) {
      const target = synsets.get(synsetId(ptr.targetPos, ptr.targetOffset));
      if (!target) continue;

      const semantic = ptr.srcTgt === '0000';
      let sourceIndex = -1;
      let targetIndex = -1;
      if (!semantic) {
        sourceIndex = parseInt(ptr.srcTgt.slice(0, 2), 10) - 1;
        targetIndex = parseInt(ptr.srcTgt.slice(2, 4), 10) - 1;
        if (sourceIndex !== wi) continue;
      }

      let targetWords;
      if (semantic) {
        targetWords = target.words.map((x) => x.w);
      } else {
        const tw = target.words[targetIndex];
        targetWords = tw ? [tw.w] : [];
      }
      targetWords = targetWords.filter((x) => normalize(x) !== word.key);
      if (!targetWords.length) continue;

      switch (ptr.symbol) {
        case '!': { // antonym (usually lexical)
          addAnt(targetWords);
          addLimited(entry.rel.ant, targetWords, 10);
          break;
        }
        case '@':
        case '@i': { // hypernym -> broader
          addLimited(entry.rel.broader, targetWords.slice(0, semantic ? 3 : 1), 8);
          break;
        }
        case '~':
        case '~i': { // hyponym -> narrower
          addLimited(entry.rel.narrower, targetWords.slice(0, semantic ? 1 : 1), 14);
          break;
        }
        case '&': { // similar to (adjectives)
          addLimited(entry.rel.similar, targetWords.slice(0, semantic ? 4 : 1), 8);
          break;
        }
        case '+': { // derivationally related
          addLimited(entry.rel.related, targetWords.slice(0, semantic ? 3 : 1), 12);
          break;
        }
        case '^': { // also see
          addLimited(entry.rel.related, targetWords.slice(0, 4), 12);
          break;
        }
        case '$': { // verb group
          addLimited(entry.rel.related, targetWords.slice(0, semantic ? 3 : 1), 12);
          break;
        }
        case '\\': { // pertainym
          addLimited(entry.rel.related, targetWords.slice(0, semantic ? 2 : 1), 12);
          break;
        }
        case '*':
        case '>': { // entailment / cause
          addLimited(entry.rel.related, targetWords.slice(0, semantic ? 2 : 1), 12);
          break;
        }
        case ';c':
        case ';r':
        case ';u': { // domain
          break;
        }
        default:
          break;
      }
    }

    sense.ant = [...antSeen];
    if (!entry.groups.has(syn.pos)) entry.groups.set(syn.pos, []);
    entry.groups.get(syn.pos).push(sense);
  }
}

// ---------------------------------------------------------------------------
// Sort senses using WordNet index order (most common first)
// ---------------------------------------------------------------------------

for (const [key, entry] of entries) {
  for (const [pos, senses] of entry.groups) {
    const order = offsetOrder.get(`${pos}|${key}`) || [];
    const rank = new Map(order.map((offset, idx) => [offset, idx]));
    senses.sort((a, b) => {
      const ra = rank.has(a._offset) ? rank.get(a._offset) : 99999;
      const rb = rank.has(b._offset) ? rank.get(b._offset) : 99999;
      if (ra !== rb) return ra - rb;
      return a._offset.localeCompare(b._offset);
    });
  }
}

// ---------------------------------------------------------------------------
// Add curated extras (articles, pronouns, contractions, modern words)
// ---------------------------------------------------------------------------

let extrasAdded = 0;
let extrasSkipped = 0;
const pronOverrides = new Map();
const replacedKeys = new Set();
const curatedKeys = new Set();

if (fs.existsSync(EXTRAS_FILE)) {
  const extras = JSON.parse(fs.readFileSync(EXTRAS_FILE, 'utf8'));
  for (const item of extras) {
    if (!item || !item.word) { extrasSkipped += 1; continue; }
    const key = normalize(item.word);
    if (!key) { extrasSkipped += 1; continue; }
    const display = item.display || item.word;
    // Pronunciation-only records (for example mellifluous).
    if (typeof item.ipa === 'string' && item.ipa.trim()) {
      pronOverrides.set(key, { ipa: item.ipa.trim(), syllables: Number(item.syllables) || 0 });
    } else if (Array.isArray(item.prons) && item.prons.length) {
      const list = item.prons.filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim());
      if (list.length) pronOverrides.set(key, { prons: list, syllables: Number(item.syllables) || 0 });
    }
    // Display-only records set proper-noun casing ("China", "YouTube").
    if (item.display && (!item.pos || !item.def)) {
      if (entries.has(key)) entries.get(key).w = item.display;
      curatedKeys.add(key);
      continue;
    }
    if (!item.pos || !item.def) {
      if (!item.display && !item.ipa && !(Array.isArray(item.prons) && item.prons.length)) extrasSkipped += 1;
      continue;
    }
    // Curated frequency lift is for new or non-lead records. A lead sense on
    // an existing WordNet word (thinner, post, can) keeps its natural rank.
    const existedBefore = entries.has(key);
    if (!existedBefore || !item.lead) curatedKeys.add(key);
    const entry = ensureEntry(key, display);
    // Curated entries have deliberate casing ("I", "OK", "Wi-Fi").
    entry.w = display;
    // Some modern senses replaced WordNet's dated entry completely (for
    // example "AI" is no longer just an old Army agency).
    if (item.replace && !replacedKeys.has(key)) {
      replacedKeys.add(key);
      entry.groups.clear();
      for (const set of Object.values(entry.rel)) set.clear();
    }
    // A modern sense can make its part of speech the lead group
    // (for example the adjective "vintage" or the AI noun "prompt").
    if (item.firstPos) {
      if (!entry.firstPos) entry.firstPos = new Set();
      entry.firstPos.add(item.pos);
    }
    if (!entry.groups.has(item.pos)) entry.groups.set(item.pos, []);
    const extraSyn = Array.isArray(item.syn) ? item.syn.filter(Boolean) : [];
    const extraAnt = Array.isArray(item.ant) ? item.ant.filter(Boolean) : [];
    addLimited(entry.rel.syn, extraSyn, 30);
    addLimited(entry.rel.ant, extraAnt, 14);
    const extraSense = {
      def: item.def,
      ex: Array.isArray(item.ex) ? item.ex.filter(Boolean) : [],
      syn: extraSyn,
      ant: extraAnt,
      _offset: '',
      _extra: true,
    };
    // A lead sense shows before WordNet's dated senses (for example the
    // computing sense of "tablet" or "browser").
    if (item.lead) entry.groups.get(item.pos).unshift(extraSense);
    else entry.groups.get(item.pos).push(extraSense);
    extrasAdded += 1;
  }
}

// ---------------------------------------------------------------------------
// Add curated slang and abbreviations (data/slang.json). Each record adds a
// sense in its own group ("slang" or "abbreviation") and is marked in meta so
// the app can show the Slang & abbreviations mode.
// ---------------------------------------------------------------------------

let slangAdded = 0;
let slangSenses = 0;
const slangRecords = [];
const slangKeys = new Set();

if (fs.existsSync(SLANG_FILE)) {
  const slang = JSON.parse(fs.readFileSync(SLANG_FILE, 'utf8'));
  for (const item of slang) {
    if (!item || !item.word || !item.pos || !item.def) continue;
    const key = normalize(item.word);
    if (!key || FIXTURE_MISSES.has(key)) continue;
    const existedBefore = entries.has(key);
    const entry = ensureEntry(key, item.word);
    if (!existedBefore) entry.w = item.word;
    const extraSyn = Array.isArray(item.syn) ? item.syn.filter(Boolean) : [];
    const extraAnt = Array.isArray(item.ant) ? item.ant.filter(Boolean) : [];
    addLimited(entry.rel.syn, extraSyn, 30);
    addLimited(entry.rel.ant, extraAnt, 14);
    if (!entry.groups.has(item.pos)) entry.groups.set(item.pos, []);
    const senses = entry.groups.get(item.pos);
    const def = String(item.def).trim();
    if (!senses.some((s) => s.def.toLowerCase() === def.toLowerCase())) {
      senses.push({
        def,
        ex: Array.isArray(item.ex) ? item.ex.filter(Boolean).slice(0, 3) : [],
        syn: extraSyn,
        ant: extraAnt,
        _offset: '',
        _extra: true,
        _slang: true,
      });
      slangSenses += 1;
      if (!existedBefore) slangAdded += 1;
    }
    const kind = item.kind === 'abbreviation' ? 'abbreviation' : 'slang';
    if (!slangKeys.has(key)) {
      slangKeys.add(key);
      slangRecords.push({ key, kind });
    }
  }
}
slangRecords.sort((a, b) => a.key.localeCompare(b.key));

// ---------------------------------------------------------------------------
// Add open dictionary extras: Webster's 1913 + Open English WordNet 2025+
// (English Dictionary Open Source v2 by CloudBytes Academy). Only words that
// are not already in the bundle are added. Reference-only rows are dropped.
// ---------------------------------------------------------------------------

const vendorStats = loadVendorSource({
  filePath: VENDOR_FILE,
  sha256: VENDOR_SHA256,
  label: 'Open dictionary extract',
  entries,
  ensureEntry,
  normalize,
  irregular: IRREGULAR,
  sourceOrder: ['oewn', 'webster'],
  sourceOf: (row) => (row.source === 'oewn' ? 'oewn' : 'webster'),
  preferredDisplaySource: 'oewn',
  firstPosSource: 'oewn',
});
const vendorAdded = vendorStats.added;
const vendorSkipped = vendorStats.skipped;
const vendorSenses = vendorStats.senses;

// ---------------------------------------------------------------------------
// Add English Wiktionary extras (Kaikki.org extract, CC BY-SA 4.0). The pinned
// compact file holds clean single-word and hyphenated senses. Reference-only
// and rare rows are already filtered out by scripts/extract-wiktionary.js; the
// shared vendor loader runs the same checksum, cleaning, and guard rules here.
// ---------------------------------------------------------------------------

const wiktionaryStats = loadVendorSource({
  filePath: WIKTIONARY_FILE,
  sha256: WIKTIONARY_SHA256,
  label: 'Wiktionary extract',
  entries,
  ensureEntry,
  normalize,
  irregular: IRREGULAR,
  sourceOrder: ['wiktionary'],
  sourceOf: () => 'wiktionary',
});
const wiktionaryAdded = wiktionaryStats.added;
const wiktionarySkipped = wiktionaryStats.skipped;
const wiktionarySenses = wiktionaryStats.senses;

// Curated thesaurus relations for common headwords (data/relations.json).
const { curated: curatedRelations, applied: relationsApplied } = loadCuratedRelations(RELATIONS_FILE, entries, normalize);

// ---------------------------------------------------------------------------
// Finalize entries: order groups, attach pronunciations, sanitize relations
// ---------------------------------------------------------------------------

const finalEntries = {};
let senseCount = 0;
const allWords = [];

for (const [key, entry] of entries) {
  // Put curated grammar groups first. Among WordNet parts of speech, show
  // the most frequently tagged one first (for example adjective before noun
  // for "good", verb before noun for "run").
  const positions = [...entry.groups.keys()].sort((a, b) => {
    const aFirst = Boolean(entry.firstPos && entry.firstPos.has(a));
    const bFirst = Boolean(entry.firstPos && entry.firstPos.has(b));
    if (aFirst !== bFirst) return aFirst ? -1 : 1;
    const aExtra = Object.prototype.hasOwnProperty.call(EXTRA_PRIORITY, a);
    const bExtra = Object.prototype.hasOwnProperty.call(EXTRA_PRIORITY, b);
    if (aExtra !== bExtra) return aExtra ? -1 : 1;
    if (aExtra && bExtra) {
      return EXTRA_PRIORITY[a] - EXTRA_PRIORITY[b] || a.localeCompare(b);
    }
    const ca = tagCountsByPos.get(`${a}|${key}`) || 0;
    const cb = tagCountsByPos.get(`${b}|${key}`) || 0;
    if (ca !== cb) return cb - ca;
    return (BASE_PRIORITY[a] ?? 50) - (BASE_PRIORITY[b] ?? 50) || a.localeCompare(b);
  });

  const groups = [];
  for (const pos of positions) {
    const senses = entry.groups.get(pos)
      .filter((s) => s.def)
      .map((s) => {
        const out = { def: s.def };
        if (s.ex && s.ex.length) {
          out.ex = s.ex.slice(0, 4);
        }
        if (s.syn && s.syn.length) {
          out.syn = dedupe(s.syn, key).slice(0, 10);
          if (!out.syn.length) delete out.syn;
        }
        if (s.ant && s.ant.length) {
          out.ant = dedupe(s.ant, key).slice(0, 6);
          if (!out.ant.length) delete out.ant;
        }
        return out;
      });
    if (senses.length) {
      groups.push({ pos, senses });
      senseCount += senses.length;
    }
  }
  if (!groups.length) continue;

  const rel = {};
  const curated = curatedRelations.get(key) || {};
  for (const relKey of ['syn', 'ant', 'broader', 'narrower', 'similar', 'related']) {
    const set = entry.rel[relKey];
    // Curated thesaurus links lead so the best everyday words show first.
    const lead = Array.isArray(curated[relKey]) ? curated[relKey] : [];
    const values = dedupe([...lead, ...set], key);
    // Narrower/broader targets were added as single words; keep the full set
    // but bound it so the UI stays tidy.
    const cap = relKey === 'syn' ? 24 : relKey === 'ant' ? 12 : relKey === 'narrower' ? 14 : 10;
    if (values.length) rel[relKey] = values.slice(0, cap);
  }

  const display = entry.w || key;
  const pronInfo = getPronunciations(display);
  let syllables = pronInfo.syllables;
  let prons = selectHeteronymProns(pronInfo.variants, groups);
  if (pronOverrides.has(key)) {
    const override = pronOverrides.get(key);
    prons = override.prons && override.prons.length ? override.prons.slice() : [override.ipa];
    if (override.syllables) syllables = override.syllables;
  }

  const out = {
    w: display,
    groups,
  };
  if (prons.length) out.prons = prons;
  if (syllables) out.syl = syllables;
  if (Object.keys(rel).length) out.rel = rel;

  finalEntries[key] = out;
  allWords.push(key);
}

// Keep every relation and tag chip clickable: drop targets that are not real
// entries in the finished bundle. This runs after extras and vendor words.
filterEntryRelations(finalEntries, allWords, normalize);

// More synonyms and antonyms for every word that has a safe link:
// - Make syn/ant links symmetric so both words show each other.
// - Link clear un-/dis-/non- opposites (happy <-> unhappy) when both exist
//   and share a part of speech.
function expandRelations(finalEntries, allWords, normalize) {
  const CAPS = { syn: 24, ant: 12 };
  let linksAdded = 0;
  let prefixPairs = 0;

  const addRel = (targetKey, relKey, word) => {
    const entry = finalEntries[targetKey];
    if (!entry) return 0;
    if (!word || normalize(word) === targetKey) return 0;
    const rel = entry.rel || (entry.rel = {});
    const list = rel[relKey] || (rel[relKey] = []);
    if (list.length >= CAPS[relKey]) return 0;
    const norm = normalize(word);
    if (list.some((x) => normalize(x) === norm)) return 0;
    list.push(word);
    linksAdded += 1;
    return 1;
  };

  // Symmetric synonyms and antonyms.
  for (const key of allWords) {
    const rel = finalEntries[key].rel;
    if (!rel) continue;
    for (const relKey of ['syn', 'ant']) {
      const list = rel[relKey];
      if (!Array.isArray(list)) continue;
      for (const target of list.slice()) {
        const targetKey = normalize(target);
        if (targetKey === key || !finalEntries[targetKey]) continue;
        addRel(targetKey, relKey, finalEntries[key].w);
      }
    }
  }

  // Negative-prefix opposites that share a part of speech. Only clear
  // negation prefixes are used: un- and non- in general, and a small safe list
  // for dis- (many dis- words are not opposites, like display/play).
  const blockedPairs = new Set([
    'union|ion', 'unleash|leash', 'unearth|earth', 'unhinge|hinge',
    'uneasy|easy', 'unravel|ravel', 'unman|man', 'unhand|hand',
    'unsex|sex', 'unperson|person', 'unpeople|people', 'uncase|case',
    'unhorse|horse', 'unhair|hair', 'unhouse|house', 'unlive|live',
    'unlove|love', 'unthink|think', 'unwish|wish', 'unlid|lid',
    'nonage|age', 'nonplus|plus', 'nonwhite|white', 'nonblack|black',
    'nonperson|person', 'nonpros|pros', 'none|e',
  ]);
  const disAllow = new Set([
    'disadvantage', 'disagree', 'disallow', 'disappear', 'disapprove',
    'disbelieve', 'discomfort', 'disconnect', 'discontinue', 'dishonest',
    'dislike', 'disloyal', 'disobey', 'disorder', 'disorganize', 'displease',
    'disprove', 'disqualify', 'disrespect', 'dissatisfied', 'dissimilar',
    'distrust', 'disunity', 'disuse',
  ]);
  const prefixes = ['un', 'non', 'dis'];
  // Keep automatic opposites to real, ranked, or curated words so rare
  // Wiktionary negation coinages (noncactus, nonclinician) are not linked.
  const isCommonWord = (key) => (tagCounts.get(key) || 0) > 0
    || curatedKeys.has(key)
    || slangKeys.has(key);
  const posOf = new Map(allWords.map((key) => [key, new Set(finalEntries[key].groups.map((g) => g.pos))]));
  for (const key of allWords) {
    if (!/^[a-z]+$/.test(key) || !isCommonWord(key)) continue;
    for (const prefix of prefixes) {
      if (!key.startsWith(prefix) || key.length <= prefix.length + 2) continue;
      if (prefix === 'dis' && !disAllow.has(key)) continue;
      const base = key.slice(prefix.length);
      if (!/^[a-z]+$/.test(base) || base.length < 3) continue;
      if (blockedPairs.has(`${key}|${base}`)) continue;
      if (!finalEntries[base] || !isCommonWord(base)) continue;
      const aPos = posOf.get(key);
      const bPos = posOf.get(base);
      let shared = false;
      for (const pos of aPos) {
        if (bPos.has(pos)) { shared = true; break; }
      }
      if (!shared) continue;
      const a = finalEntries[key];
      const b = finalEntries[base];
      const before = linksAdded;
      addRel(key, 'ant', b.w);
      addRel(base, 'ant', a.w);
      if (linksAdded > before) prefixPairs += 1;
      break;
    }
  }

  let withSyn = 0;
  let withAnt = 0;
  for (const key of allWords) {
    const rel = finalEntries[key].rel;
    if (rel && Array.isArray(rel.syn) && rel.syn.length) withSyn += 1;
    if (rel && Array.isArray(rel.ant) && rel.ant.length) withAnt += 1;
  }
  return { linksAdded, prefixPairs, withSyn, withAnt };
}

const relationExpansion = expandRelations(finalEntries, allWords, normalize);

allWords.sort();
// Curated everyday words (the, and, hello, until...) have no WordNet sense
// tags; give them a baseline so typo corrections and suggestions rank them well.
const CURATED_FREQ_FLOOR = 400;
// Short curated words (the, and, hello, wifi) get a high floor so they win
// typo suggestions; multiword phrases get a modest lift so they do not jump
// ahead of common single words in prefix searches.
const curatedFloor = (key) => (/[\s-]/.test(key) ? 15 : CURATED_FREQ_FLOOR);
const frequency = allWords.map((key) => Math.max(tagCounts.get(key) || 0, curatedKeys.has(key) || slangKeys.has(key) ? curatedFloor(key) : 0));

// Curated pools for Word of the Day and Discover.
function getSense(entry) {
  if (!entry) return null;
  for (const pos of ['noun', 'verb', 'adjective', 'adverb', 'interjection', 'pronoun', 'contraction']) {
    const group = entry.groups.find((g) => g.pos === pos);
    if (group && group.senses.length) return { pos, sense: group.senses[0], group };
  }
  const group = entry.groups[0];
  return group ? { pos: group.pos, sense: group.senses[0], group } : null;
}

function shortPreview(key) {
  const entry = finalEntries[key];
  const info = getSense(entry);
  if (!entry || !info) return null;
  return {
    w: entry.w,
    pos: info.pos,
    d: info.sense.def,
  };
}

const discoverPool = [];
const seenDiscover = new Set();
for (const raw of [...DISCOVER_POOL, ...FEATURED_WORDS, ...EXTRA_FEATURED]) {
  const key = normalize(raw);
  if (seenDiscover.has(key)) continue;
  see: {
    const entry = finalEntries[key];
    if (!entry) break see;
    // Prefer words with an example sentence, so the daily card feels complete.
    const hasExample = entry.groups.some((g) => g.senses.some((s) => s.ex && s.ex.length));
    if (!hasExample) break see;
    seenDiscover.add(key);
    discoverPool.push(key);
  }
}

// Make sure pool has at least 30 words. If the curated list is too strict, add
// other examples from the featured list / common words.
if (discoverPool.length < 30) {
  for (const key of allWords) {
    if (discoverPool.length >= 45) break;
    if (key.length < 5 || key.includes(' ')) continue;
    const entry = finalEntries[key];
    const ok = entry.groups.some((g) => g.senses.some((s) => s.ex && s.ex.length));
    if (ok && !seenDiscover.has(key)) {
      seenDiscover.add(key);
      discoverPool.push(key);
    }
  }
}

const featured = [];
for (const raw of [...FEATURED_WORDS, ...EXTRA_FEATURED]) {
  const key = normalize(raw);
  const preview = shortPreview(key);
  if (preview) featured.push(preview);
}
const featuredUnique = [];
const seenFeatured = new Set();
for (const item of featured) {
  if (seenFeatured.has(item.w.toLowerCase())) continue;
  seenFeatured.add(item.w.toLowerCase());
  featuredUnique.push(item);
}

const meta = {
  version: 1,
  built: new Date().toISOString().slice(0, 10),
  wordCount: allWords.length,
  senseCount,
  synsetCount: rawSynsetCount,
  words: allWords,
  discoverPool,
  featured: featuredUnique.slice(0, 12),
  extrasAdded,
  extrasSkipped,
  slang: slangRecords,
  slangCount: slangRecords.length,
  slangAdded,
  slangSenses,
  relationsApplied,
  synonymEntries: relationExpansion.withSyn,
  antonymEntries: relationExpansion.withAnt,
  relationLinksAdded: relationExpansion.linksAdded,
  vendorAdded,
  vendorSkipped,
  vendorSenses,
  wiktionaryAdded,
  wiktionarySkipped,
  wiktionarySenses,
  freq: frequency,
  sources: [
    'WordNet 3.1 (Princeton University)',
    'CMU Pronouncing Dictionary',
    "Webster's Revised Unabridged Dictionary (1913, public domain)",
    'Open English WordNet 2025+ (CC BY 4.0)',
    'English Wiktionary (Kaikki.org extract, CC BY-SA 4.0)',
    'Lexicon curated additions',
    'Lexicon curated thesaurus',
    'Lexicon curated slang and abbreviations',
  ],
};

// Remove synsets map etc. from memory before writing.
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, entries: finalEntries }));
const bytes = fs.statSync(OUT_FILE).size;

console.log('Build complete');
console.log('  entries:     ', meta.wordCount.toLocaleString('en-US'));
console.log('  senses:      ', meta.senseCount.toLocaleString('en-US'));
console.log('  synsets:     ', meta.synsetCount.toLocaleString('en-US'));
console.log('  extras added:', extrasAdded, '(skipped', extrasSkipped + ')');
console.log('  thesaurus:   ', relationsApplied, 'entries with curated synonyms/antonyms');
console.log('  slang:       ', slangAdded, 'new words /', slangSenses, 'senses across', slangRecords.length, 'slang and abbreviation entries');
console.log('  relations:   ', relationExpansion.withSyn, 'entries with synonyms /', relationExpansion.withAnt, 'with antonyms (+' + relationExpansion.linksAdded + ' links, ' + relationExpansion.prefixPairs + ' prefix pairs)');
console.log('  open adds:   ', vendorAdded, 'words /', vendorSenses, 'senses (skipped', vendorSkipped + ')');
console.log('  wiktionary:  ', wiktionaryAdded, 'words /', wiktionarySenses, 'senses (skipped', wiktionarySkipped + ')');
console.log('  ranked words:', frequency.filter((n) => n > 0).length.toLocaleString('en-US'));
console.log('  discover pool:', discoverPool.length, discoverPool.slice(0, 8).join(', '));
console.log('  featured:    ', featuredUnique.map((x) => x.w).join(', '));
console.log('  output:      ', path.relative(ROOT, OUT_FILE), (bytes / 1024 / 1024).toFixed(1) + ' MB');

// Fail loudly if something went badly wrong.
if (meta.wordCount < 450000) {
  console.error('ERROR: expected at least 450,000 entries.');
  process.exit(1);
}
for (const must of ['dictionary', 'serendipity', 'run', 'good', 'hello', 'the', 'i', 'petrichor', 'crowdfunding', 'affluenza', 'ghostlighting', 'soft launch', 'idk', 'ayo']) {
  if (!finalEntries[must]) {
    console.error(`ERROR: required entry missing: ${must}`);
    process.exit(1);
  }
}
if (relationsApplied < 300) {
  console.error(`ERROR: expected at least 300 curated thesaurus entries, got ${relationsApplied}.`);
  process.exit(1);
}
if (slangRecords.length < 150) {
  console.error(`ERROR: expected at least 150 slang and abbreviation entries, got ${slangRecords.length}.`);
  process.exit(1);
}

function dedupe(items, selfKey) {
  const out = [];
  const seen = new Set();
  for (const raw of items) {
    if (!raw) continue;
    const key = normalize(raw);
    if (!key || key === selfKey || seen.has(key)) continue;
    seen.add(key);
    out.push(raw);
  }
  return out;
}
