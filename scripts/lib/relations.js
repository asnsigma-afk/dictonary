'use strict';

/**
 * Curated synonyms and antonyms: loads the thesaurus links, then keeps every
 * relation chip clickable by dropping targets that are not real entries.
 */

const fs = require('fs');

const RELATION_KEYS = ['syn', 'ant', 'broader', 'narrower', 'similar', 'related'];

/**
 * Read data/relations.json and return a map of entry key -> curated links.
 * Only headwords that already exist in the entries map are accepted.
 */
function loadCuratedRelations(filePath, entries, normalize) {
  const curated = new Map();
  let applied = 0;
  if (!fs.existsSync(filePath)) return { curated, applied };
  const relations = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  for (const item of relations) {
    if (!item || !item.word) continue;
    const key = normalize(item.word);
    if (!key || !entries.has(key)) continue;
    const record = { syn: [], ant: [] };
    let touched = false;
    for (const relKey of ['syn', 'ant']) {
      const list = Array.isArray(item[relKey]) ? item[relKey] : [];
      for (const raw of list) {
        const target = String(raw ?? '').trim();
        if (!target || normalize(target) === key) continue;
        if (record[relKey].some((x) => normalize(x) === normalize(target))) continue;
        record[relKey].push(target);
        touched = true;
        if (record[relKey].length >= 12) break;
      }
    }
    if (touched) {
      curated.set(key, record);
      applied += 1;
    }
  }
  return { curated, applied };
}

/**
 * Remove relation and sense-chip targets that are not entries in the finished
 * bundle (for example a multiword synonym that never became a headword).
 */
function filterEntryRelations(finalEntries, allWords, normalize) {
  const valid = new Set(allWords);
  let removed = 0;

  const keep = (target, selfKey) => {
    const t = normalize(target);
    const ok = Boolean(t) && t !== selfKey && valid.has(t);
    if (!ok) removed += 1;
    return ok;
  };

  for (const key of allWords) {
    const out = finalEntries[key];
    if (out.rel) {
      for (const relKey of RELATION_KEYS) {
        const list = out.rel[relKey];
        if (!list) continue;
        const kept = list.filter((target) => keep(target, key));
        if (kept.length) out.rel[relKey] = kept;
        else delete out.rel[relKey];
      }
      if (!Object.keys(out.rel).length) delete out.rel;
    }
    for (const group of out.groups) {
      for (const sense of group.senses) {
        for (const relKey of ['syn', 'ant']) {
          const list = sense[relKey];
          if (!list) continue;
          const kept = list.filter((target) => keep(target, key));
          if (kept.length) sense[relKey] = kept;
          else delete sense[relKey];
        }
      }
    }
  }
  return removed;
}

module.exports = { loadCuratedRelations, filterEntryRelations };
