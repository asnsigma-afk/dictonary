#!/usr/bin/env node
'use strict';

/**
 * Builds the compact Wiktionary vendor extract used by `scripts/build-data.js`.
 *
 * Source: English Wiktionary extract by Kaikki.org (CC BY-SA 4.0)
 *   https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz
 *
 * The script keeps clean senses for single-word, hyphenated, and short phrase
 * English entries. It drops form-of / alternative-spelling rows, proper names,
 * misspellings, incomplete definitions, and entries with no usable
 * definition. Rare, dated, archaic, dialectal, obsolete, and nonstandard
 * senses with real definitions are kept. `scripts/build-data.js` skips words
 * that are already in the bundle, so this extract does not depend on the
 * current build.
 *
 * Usage:
 *   curl -L -o /tmp/kaikki-en.jsonl.gz https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz
 *   node scripts/extract-wiktionary.js /tmp/kaikki-en.jsonl.gz
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');
const { normalize } = require('../src/lib/lexicon');
const { FIXTURE_MISSES } = require('./lib/vendor');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_FILE = process.argv[2] || '/tmp/kaikki-en.jsonl.gz';
const OUT_FILE = path.join(ROOT, 'scripts', 'vendor', 'wiktionary-extras.jsonl.gz');

const POS_MAP = {
  noun: 'noun',
  verb: 'verb',
  adj: 'adjective',
  adv: 'adverb',
  pron: 'pronoun',
  prep: 'preposition',
  conj: 'conjunction',
  interj: 'interjection',
  article: 'article',
  det: 'determiner',
  num: 'numeral',
  contraction: 'contraction',
  phrase: 'phrase',
  prep_phrase: 'phrase',
  adv_phrase: 'phrase',
  proverb: 'phrase',
  prefix: 'prefix',
  suffix: 'suffix',
};

const POS_ORDER = {
  noun: 0,
  verb: 1,
  adjective: 2,
  adverb: 3,
  pronoun: 4,
  preposition: 5,
  conjunction: 6,
  interjection: 7,
  determiner: 8,
  article: 9,
  numeral: 10,
  contraction: 11,
  prefix: 12,
  suffix: 13,
};

// Keep real definitions tagged rare, dated, historical, archaic, obsolete,
// dialectal, or nonstandard: they are still useful dictionary words. Drop
// form-of rows and misspellings only.
const BAD_TAGS = new Set(['misspelling', 'alt-of', 'form-of']);

// A definition that stops at a comma or a dangling connector is incomplete.
const DANGLING_END = /[,;:]$|\b(?:particularly|especially|including|such as|e\.g\.|i\.e\.|etc\.?|such|like)$/i;

// Reference-only definitions point at another headword and add no meaning here.
const REFERENCE_DEF = /^(?:alternative (?:form|spelling) of|archaic (?:form|spelling) of|obsolete (?:form|spelling) of|dated (?:form|spelling) of|misspelling of|nonstandard (?:form|spelling) of|informal (?:form|spelling) of|plural of|singular of|diminutive of|augmentative of|feminine of|masculine of|comparative of|superlative of|present participle of|past participle of|simple past of|past of|third-person singular|first-person singular|second-person singular|inflection of|form of|synonym of|variant of|eye dialect of|pronunciation spelling of|clipping of|abbreviation of|initialism of|acronym of|contraction of|ellipsis of|short for|see also|used other than figuratively|used only in|used in the (?:phrase|expression)|used attributively)/i;
// Form-of definitions that start with a label (Elongated form of..., Rare form
// of...) but are not definitions that start with an article or preposition
// (A form of articulation..., In the form of...).
const LABELLED_FORM_DEF = /^(?!(?:a|an|the|in|of|on|with|as|for|to|from|by)\b)(?:[A-Za-z-]+\s+){0,4}(?:form|spelling|variant) of\b/i;
const LABELLED_SPELLING_DEF = /^(?:obsolete|archaic|rare|dated|historical|nonstandard|dialectal|informal|alternative|common|present-day|misspelling|eye dialect)\b.*\b(?:form|spelling|variant|misspelling) of\b/i;

function cleanDefinition(raw) {
  let text = String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&c\./gi, 'etc.')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  // A plain definition should not start with a lowercase letter.
  if (/^[a-z]/.test(text)) text = text.charAt(0).toUpperCase() + text.slice(1);
  // Keep the same length guard as build-data's vendor cleaner.
  if (text.length > 520) {
    const cut = text.slice(0, 520);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
    text = `${end > 260 ? cut.slice(0, end + 1) : cut.trim()} …`;
  }
  return text;
}

function isUsableWord(raw) {
  if (!raw || raw.length > 60) return false;
  if (!/^[\p{L}][\p{L}\p{M}' -]*$/u.test(raw)) return false;
  if (/^[-']|[-']$/.test(raw)) return false;
  if (/[\t\r\n]/.test(raw)) return false;
  const parts = raw.split(/\s+/);
  if (parts.length > 3) return false; // single words, hyphenated words, and short phrases
  if (parts.some((part) => !part || part.length > 40 || /^[-']|[-']$/.test(part))) return false;
  if (parts.length > 1 && raw !== raw.toLowerCase()) return false; // drop proper names in phrases
  return true;
}

function pickSense(row) {
  const senses = Array.isArray(row.senses) ? row.senses : [];
  for (const sense of senses) {
    if (!sense || sense.form_of || sense.alt_of) continue;
    const tags = Array.isArray(sense.tags) ? sense.tags.map((t) => String(t).toLowerCase()) : [];
    if (tags.some((t) => BAD_TAGS.has(t))) continue;
    const glosses = Array.isArray(sense.glosses) ? sense.glosses : [];
    for (const gloss of glosses) {
      const def = cleanDefinition(gloss);
      if (def.length < 10 || def.length > 520) continue;
      if (DANGLING_END.test(def)) continue;
      if (REFERENCE_DEF.test(def) || LABELLED_FORM_DEF.test(def) || LABELLED_SPELLING_DEF.test(def)) continue;
      if (/[{}[\]<>]|&[a-z]+;|https?:\/\/|www\.|\bWikipedia\b/i.test(def)) continue;
      const examples = (Array.isArray(sense.examples) ? sense.examples : [])
        .map((ex) => cleanDefinition(typeof ex === 'string' ? ex : (ex && ex.text) || ''))
        .filter((ex) => ex.length >= 8 && ex.length <= 240 && !/[{}[\]<>]|&[a-z]+;|https?:\/\/|www\./i.test(ex))
        .slice(0, 1);
      return { def, examples };
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(SOURCE_FILE)) {
    throw new Error(`Wiktionary source file not found: ${SOURCE_FILE}`);
  }
  const candidates = new Map();
  let rows = 0;
  let skippedBlocked = 0;
  let skippedForm = 0;
  let skippedPos = 0;

  const rl = readline.createInterface({
    input: fs.createReadStream(SOURCE_FILE).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });

  rl.on('line', (line) => {
    if (!line.trim()) return;
    rows += 1;
    let row;
    try { row = JSON.parse(line); } catch { return; }
    if (row.lang_code !== 'en' && row.lang !== 'English') return;
    const pos = POS_MAP[String(row.pos || '').toLowerCase()];
    if (!pos) { skippedPos += 1; return; }
    const word = String(row.word || '').trim();
    if (!isUsableWord(word)) return;
    const key = normalize(word);
    if (!key || FIXTURE_MISSES.has(key)) { skippedBlocked += 1; return; }
    const sense = pickSense(row);
    if (!sense) { skippedForm += 1; return; }
    const candidate = { w: word, pos, def: sense.def, ex: sense.examples };
    const current = candidates.get(key);
    if (!current) {
      candidates.set(key, candidate);
      return;
    }
    // Prefer a lowercase spelling, then the usual noun/verb/adjective order.
    const currentLower = /^[a-z]/.test(current.w);
    const candidateLower = /^[a-z]/.test(candidate.w);
    if (candidateLower && !currentLower) {
      candidates.set(key, candidate);
      return;
    }
    if (candidateLower === currentLower && POS_ORDER[candidate.pos] < POS_ORDER[current.pos]) {
      candidates.set(key, candidate);
    }
  });

  await new Promise((resolve, reject) => {
    rl.on('close', resolve);
    rl.on('error', reject);
  });

  const sorted = [...candidates.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const gzip = zlib.createGzip({ level: 9 });
  const out = fs.createWriteStream(OUT_FILE);
  gzip.pipe(out);
  for (const [key, item] of sorted) {
    const record = {
      word: item.w,
      pos: item.pos,
      definition: item.def,
      examples: item.ex,
      source: 'wiktionary',
    };
    if (!gzip.write(`${JSON.stringify(record)}\n`)) {
      await new Promise((resolve) => gzip.once('drain', resolve));
    }
  }
  gzip.end();
  await new Promise((resolve, reject) => {
    out.on('finish', resolve);
    out.on('error', reject);
  });
  console.log(JSON.stringify({
    rows,
    candidates: sorted.length,
    skippedBlocked,
    skippedForm,
    skippedPos,
    output: path.relative(ROOT, OUT_FILE),
    bytes: fs.statSync(OUT_FILE).size,
  }, null, 2));
}

main().catch((error) => {
  console.error('Wiktionary extract failed:', error && error.message ? error.message : error);
  process.exit(1);
});
