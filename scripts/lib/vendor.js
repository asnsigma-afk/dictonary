'use strict';

/**
 * Shared vendor dictionary helpers for the data builder and the extractor.
 * Both pinned JSONL.GZ files (the open dictionary extract and the compact
 * Wiktionary extract) use one loader so checksum, cleaning, guard, and sense
 * rules stay in one place.
 */

const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');

// Words the UI tests use as guaranteed misses must stay outside the bundle.
const FIXTURE_MISSES = new Set(['skibidi', 'zzqxnotaword', 'zzqxotherword', 'zzqxemptyword']);

const VENDOR_POS = new Set([
  'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition',
  'conjunction', 'interjection', 'article', 'determiner', 'contraction',
  'phrase', 'numeral', 'suffix', 'prefix',
]);

// Reference-only rows ("pl. of Child.", "imp. of Run.", "a. & n. from
// Preside.") point at another headword and add no meaning of their own.
const VENDOR_REFERENCE_DEF = /^(?:see\s|see also\s|alt\.\s+of\s|same as\s|variant of\s|cf\.\s|(?:pl|sing|pret|pres|imp|part|pass|vb|obs)\.\s|p\.\s*p\.|p\.\s*pr\.|a\.\s*(?:&|and)|n\.\s+sing\.|of\s+[A-Z][\w'-]*\.?$|from\s+[A-Z][\w-]*\.?$)/i;

function cleanVendorDefinition(raw) {
  let text = String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\{\d+\}/g, '')
    .replace(/&c\./gi, 'etc.')
    .replace(/^[;,]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 520) {
    const cut = text.slice(0, 520);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
    text = `${end > 260 ? cut.slice(0, end + 1) : cut.trim()} …`;
  }
  return text;
}

function isUsableVendorWord(raw) {
  if (!raw || raw.length > 60) return false;
  if (raw.split(/\s+/).length > 6) return false;
  if (/[<>{}[\]|,;:!?()"=+*#@\\/\t\r\n]/.test(raw)) return false;
  if (!/\p{L}/u.test(raw)) return false;
  if (/^[-.]|[-.]$/.test(raw) || /\.\s/.test(raw) || /^'+$/.test(raw)) return false;
  return true;
}

function readVendorFile(filePath, sha256, label) {
  if (!fs.existsSync(filePath)) return null;
  const compressed = fs.readFileSync(filePath);
  const digest = crypto.createHash('sha256').update(compressed).digest('hex');
  if (sha256 && digest !== sha256) {
    throw new Error(`${label} checksum mismatch. Expected ${sha256}, got ${digest}.`);
  }
  return zlib.gunzipSync(compressed).toString('utf8');
}

/**
 * Load one pinned vendor JSONL extract into the entries map.
 * Rows are grouped by normalized headword, then added in source order.
 */
function loadVendorSource({
  filePath,
  sha256,
  label,
  entries,
  ensureEntry,
  normalize,
  irregular,
  sourceOrder,
  sourceOf,
  preferredDisplaySource = '',
  firstPosSource = '',
}) {
  const stats = { added: 0, skipped: 0, senses: 0 };
  const text = readVendorFile(filePath, sha256, label);
  if (text === null) return stats;

  const order = new Map(sourceOrder.map((source, index) => [source, index]));
  const buckets = new Map();

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { stats.skipped += 1; continue; }
    const rawWord = String(row.word ?? '').trim();
    const key = normalize(rawWord);
    if (!key || entries.has(key) || FIXTURE_MISSES.has(key) || !isUsableVendorWord(rawWord)) {
      stats.skipped += 1;
      continue;
    }
    // Keep the inflection fallback (children -> child, went -> go): an exact
    // "pl. of" or "imp. of" row would hide the real base entry.
    const irregularBases = irregular[key];
    if (irregularBases && irregularBases.some((base) => entries.has(base))) {
      stats.skipped += 1;
      continue;
    }
    const def = cleanVendorDefinition(row.definition);
    if (def.length < 10 || VENDOR_REFERENCE_DEF.test(def)) {
      stats.skipped += 1;
      continue;
    }
    let pos = typeof row.pos === 'string' ? row.pos.toLowerCase().trim() : '';
    if (!pos) {
      if (/contraction|abbreviat/i.test(def)) pos = 'contraction';
      else if (/\s/.test(rawWord)) pos = 'phrase';
      else { stats.skipped += 1; continue; }
    }
    if (!VENDOR_POS.has(pos)) {
      stats.skipped += 1;
      continue;
    }
    const source = sourceOf(row);
    if (!buckets.has(key)) {
      buckets.set(key, { display: rawWord, preferredDisplay: '', rows: [] });
    }
    const bucket = buckets.get(key);
    if (preferredDisplaySource && source === preferredDisplaySource && !bucket.preferredDisplay) {
      bucket.preferredDisplay = rawWord;
    }
    bucket.rows.push({
      source,
      pos,
      def,
      ex: (Array.isArray(row.examples) ? row.examples : [])
        .map((x) => cleanVendorDefinition(typeof x === 'string' ? x : (x && x.text) || ''))
        .filter((x) => x.length >= 6 && x.length <= 240)
        .slice(0, 3),
    });
  }

  for (const [key, item] of buckets) {
    const display = item.preferredDisplay || item.display;
    const entry = ensureEntry(key, display);
    entry.w = display;
    const ordered = item.rows.slice().sort((a, b) => (order.get(a.source) ?? 99) - (order.get(b.source) ?? 99));
    let firstSourcePos = '';
    for (const row of ordered) {
      if (firstPosSource && !firstSourcePos && row.source === firstPosSource) firstSourcePos = row.pos;
      if (!entry.groups.has(row.pos)) entry.groups.set(row.pos, []);
      const senses = entry.groups.get(row.pos);
      if (senses.length >= 8) continue;
      if (senses.some((s) => s.def.toLowerCase() === row.def.toLowerCase())) continue;
      const sense = {
        def: row.def,
        ex: row.ex,
        syn: [],
        ant: [],
        _offset: '',
        _extra: true,
        _vendor: true,
      };
      senses.push(sense);
      stats.senses += 1;
    }
    if (firstSourcePos) {
      if (!entry.firstPos) entry.firstPos = new Set();
      entry.firstPos.add(firstSourcePos);
    }
    stats.added += 1;
  }

  return stats;
}

module.exports = {
  FIXTURE_MISSES,
  VENDOR_POS,
  VENDOR_REFERENCE_DEF,
  cleanVendorDefinition,
  isUsableVendorWord,
  loadVendorSource,
};
