'use strict';

/**
 * Permanent dictionary data regression tests for Lexicon.
 * Run with: npm run test:data
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'lexicon.json');
const EXTRAS_FILE = path.join(ROOT, 'data', 'extras.json');
const RELATIONS_FILE = path.join(ROOT, 'data', 'relations.json');
const VENDOR_FILE = path.join(ROOT, 'scripts', 'vendor', 'dictionary-extras.jsonl.gz');
const WIKTIONARY_FILE = path.join(ROOT, 'scripts', 'vendor', 'wiktionary-extras.jsonl.gz');

if (!fs.existsSync(DATA_FILE)) {
  throw new Error('data/lexicon.json is missing. Run `npm run build:data` first.');
}

const counts = require('../scripts/lib/counts');
const EXPECTED_WORDS = counts.wordCount;
const EXPECTED_SENSES = counts.senseCount;
const EXPECTED_EXTRAS_RECORDS = counts.extrasRecords;
const EXPECTED_EXTRAS_ADDED = counts.extrasAdded;
const EXPECTED_RELATIONS = counts.curatedRelations;
const EXPECTED_VENDOR_ADDED = counts.vendorAdded;
const EXPECTED_VENDOR_SENSES = counts.vendorSenses;
const EXPECTED_WIKTIONARY_ADDED = counts.wiktionaryAdded;
const EXPECTED_WIKTIONARY_SENSES = counts.wiktionarySenses;
const EXPECTED_SLANG_RECORDS = counts.slangRecords;
const EXPECTED_SLANG_ADDED = counts.slangAdded;
const EXPECTED_SLANG_SENSES = counts.slangSenses;
const EXPECTED_SYNONYM_ENTRIES = counts.synonymEntries;
const EXPECTED_ANTONYM_ENTRIES = counts.antonymEntries;
const VENDOR_SHA256 = '688939ede847d453bdfa3579f77f359923723b6b76f18af4bb6ddafbe7759554';
const WIKTIONARY_SHA256 = 'c474b9b210855e03c03c33bc36ae0b5fd94a07d378ba1bc2e5f8d0413a3729e9';

const { Lexicon, normalize, editDistance } = require('../src/lib/lexicon');

const bundle = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
const lexicon = new Lexicon(bundle);
const entries = bundle.entries;
const keys = Object.keys(entries);
const extras = JSON.parse(fs.readFileSync(EXTRAS_FILE, 'utf8'));
const relations = JSON.parse(fs.readFileSync(RELATIONS_FILE, 'utf8'));

function countSenses() {
  let total = 0;
  for (const key of keys) {
    for (const group of entries[key].groups) total += group.senses.length;
  }
  return total;
}

test('dictionary count and metadata are complete', () => {
  assert.equal(bundle.meta.wordCount, EXPECTED_WORDS);
  assert.equal(bundle.meta.senseCount, EXPECTED_SENSES);
  assert.equal(keys.length, EXPECTED_WORDS);
  assert.equal(bundle.meta.words.length, EXPECTED_WORDS);
  assert.equal(countSenses(), EXPECTED_SENSES);
  assert.equal(bundle.meta.extrasAdded, EXPECTED_EXTRAS_ADDED);
  assert.equal(bundle.meta.relationsApplied, EXPECTED_RELATIONS);
  assert.equal(bundle.meta.vendorAdded, EXPECTED_VENDOR_ADDED);
  assert.equal(bundle.meta.vendorSenses, EXPECTED_VENDOR_SENSES);
  assert.equal(bundle.meta.wiktionaryAdded, EXPECTED_WIKTIONARY_ADDED);
  assert.equal(bundle.meta.wiktionarySenses, EXPECTED_WIKTIONARY_SENSES);
  assert.equal(bundle.meta.slangCount, EXPECTED_SLANG_RECORDS);
  assert.equal(bundle.meta.slang.length, EXPECTED_SLANG_RECORDS);
  assert.equal(bundle.meta.slangAdded, EXPECTED_SLANG_ADDED);
  assert.equal(bundle.meta.slangSenses, EXPECTED_SLANG_SENSES);
  assert.equal(bundle.meta.synonymEntries, EXPECTED_SYNONYM_ENTRIES);
  assert.equal(bundle.meta.antonymEntries, EXPECTED_ANTONYM_ENTRIES);
  assert.ok(EXPECTED_WORDS >= 450000, 'the offline dictionary must keep at least 450,000 words');
  assert.equal(extras.length, EXPECTED_EXTRAS_RECORDS);
  assert.equal(relations.length, EXPECTED_RELATIONS);
  assert.ok(bundle.meta.synsetCount >= 117000, 'WordNet synset count is too low');
  assert.deepEqual([...bundle.meta.words].sort(), bundle.meta.words, 'meta.words must be sorted');
  assert.equal(new Set(bundle.meta.words).size, EXPECTED_WORDS, 'meta.words must be unique');
  assert.ok(bundle.meta.discoverPool.length >= 30, 'discover pool is too small');
  assert.ok(bundle.meta.featured.length >= 8, 'featured list is too small');
});

test('dictionary sources and pinned vendor data are intact', () => {
  const sources = bundle.meta.sources.join(' | ');
  for (const expected of ['WordNet 3.1', 'CMU Pronouncing Dictionary', "Webster's", 'Open English WordNet', 'English Wiktionary', 'Lexicon curated additions', 'Lexicon curated thesaurus', 'Lexicon curated slang and abbreviations']) {
    assert.ok(sources.includes(expected), `missing source: ${expected}`);
  }
  assert.ok(fs.existsSync(VENDOR_FILE), 'missing pinned vendor dictionary file');
  const digest = crypto.createHash('sha256').update(fs.readFileSync(VENDOR_FILE)).digest('hex');
  assert.equal(digest, VENDOR_SHA256, 'vendor dictionary checksum changed');
  assert.ok(fs.existsSync(WIKTIONARY_FILE), 'missing pinned Wiktionary extract file');
  const wikiDigest = crypto.createHash('sha256').update(fs.readFileSync(WIKTIONARY_FILE)).digest('hex');
  assert.equal(wikiDigest, WIKTIONARY_SHA256, 'Wiktionary extract checksum changed');
});

test('Wiktionary additions have real definitions and keep fixture words missing', () => {
  for (const word of ['oversquare', 'chainring', 'sheugh', 'polysemic', 'sound card', 'false friend', 'mouse potato']) {
    assert.ok(entries[word], `Wiktionary word missing: ${word}`);
    assert.ok(entries[word].groups[0].senses[0].def.length >= 10, `Wiktionary definition too short: ${word}`);
  }
  for (const phrase of ['sound card', 'false friend', 'mouse potato']) {
    assert.ok(bundle.meta.words.includes(phrase), `Wiktionary phrase missing from meta.words: ${phrase}`);
  }
  for (const word of ['skibidi', 'zzqxnotaword', 'zzqxotherword', 'zzqxemptyword']) {
    assert.equal(entries[word], undefined, `fixture word must stay missing: ${word}`);
  }
});

test('static counts and version copy match the built bundle', () => {
  const words = new Intl.NumberFormat('en-US').format(EXPECTED_WORDS);
  const senses = new Intl.NumberFormat('en-US').format(EXPECTED_SENSES);
  const extrasCount = new Intl.NumberFormat('en-US').format(EXPECTED_EXTRAS_RECORDS);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const minor = pkg.version.split('.').slice(0, 2).join('.');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const notesPath = path.join(ROOT, 'docs', `release-notes-v${pkg.version}.md`);
  const smoke = fs.readFileSync(path.join(ROOT, 'scripts', 'smoke-win.js'), 'utf8');

  assert.ok(indexHtml.includes(`${words} words`), 'src/index.html sidebar count is stale');
  assert.ok(indexHtml.includes(`Lexicon ${minor} · Offline first`), 'src/index.html version copy is stale');
  assert.ok(smoke.includes('counts.wordCount'), 'scripts/smoke-win.js should read the shared expected count');
  assert.ok(readme.includes(`${words} words`), 'README word count is stale');
  assert.ok(readme.includes(`${senses} senses`), 'README sense count is stale');
  assert.ok(readme.includes(`${extrasCount} curated entries`), 'README curated entry count is stale');
  assert.ok(fs.existsSync(notesPath), `missing release notes: ${notesPath}`);
  const notes = fs.readFileSync(notesPath, 'utf8');
  assert.ok(notes.includes(`${words} words`), 'release notes word count is stale');
  assert.ok(notes.includes(`${senses} senses`), 'release notes sense count is stale');
  assert.ok(notes.includes(`${extrasCount} curated entries`), 'release notes curated entry count is stale');
});

test('every entry has clean headwords, senses, and definitions', () => {
  const htmlPattern = /<[a-z/][^>]*>|&(?:lt|gt|amp|quot|#\d+|#x[0-9a-f]+);/i;
  const referencePattern = /^(?:pl|sing|pret|pres|imp|part|pass|vb|obs|p\.\s*p|p\.\s*pr)\.\s|^see\s+[A-Z][a-z]+\.$|^variant of\s+|^same as\s+[A-Z]/;
  const longHeadword = /[\t\r\n\u0000-\u001f]/;
  let maxDefLength = 0;

  for (const key of keys) {
    const entry = entries[key];
    assert.equal(typeof entry.w, 'string', `missing display headword for ${key}`);
    assert.ok(entry.w.length > 0 && entry.w.length <= 90, `bad headword: ${key}`);
    assert.ok(!longHeadword.test(entry.w), `control character in headword: ${key}`);
    assert.ok(Array.isArray(entry.groups) && entry.groups.length > 0, `no senses for ${key}`);
    for (const group of entry.groups) {
      assert.equal(typeof group.pos, 'string', `missing part of speech for ${key}`);
      assert.ok(group.pos.length > 0, `empty part of speech for ${key}`);
      assert.ok(Array.isArray(group.senses) && group.senses.length > 0, `empty sense group for ${key}`);
      for (const sense of group.senses) {
        assert.equal(typeof sense.def, 'string', `missing definition for ${key}`);
        assert.ok(sense.def.length >= 2, `definition too short for ${key}`);
        assert.ok(sense.def.length <= 600, `definition too long for ${key}`);
        assert.ok(!htmlPattern.test(sense.def), `HTML artifact in definition for ${key}: ${sense.def.slice(0, 80)}`);
        assert.ok(!referencePattern.test(sense.def), `reference-only definition for ${key}: ${sense.def.slice(0, 80)}`);
        maxDefLength = Math.max(maxDefLength, sense.def.length);
      }
    }
  }
  assert.ok(maxDefLength <= 600, 'a definition exceeded the length guard');
});

test('required, modern, and missing-word fixtures are correct', () => {
  const required = [
    'dictionary', 'serendipity', 'run', 'good', 'hello', 'the', 'i',
    'petrichor', 'crowdfunding', 'affluenza', 'rizz', 'yeet', 'sonder',
    'ghostlighting', 'quiet quitting', 'soft launch', 'touch grass',
    'hepeating', 'deep work', 'jomo', 'technical debt',
  ];
  for (const key of required) {
    assert.ok(entries[key], `required entry missing: ${key}`);
  }
  // The online lookup tests use words that must stay outside the offline bundle.
  assert.equal(entries.skibidi, undefined, 'skibidi must stay missing for online lookup tests');
  assert.equal(entries.zzqxnotaword, undefined, 'test lookup word must stay missing');
  assert.equal(entries.zzqxotherword, undefined, 'second lookup fixture must stay missing');
  assert.equal(entries.zzqxemptyword, undefined, 'empty lookup fixture must stay missing');
  assert.equal(normalize('Quiet  Quitting'), 'quiet quitting');
});

test('curated modern words keep definitions, examples, synonyms, and antonyms', () => {
  const added = extras.slice(-379);
  assert.equal(added.length, 379);
  let withSyn = 0;
  let withAnt = 0;
  for (const item of added) {
    const key = normalize(item.word);
    const entry = entries[key];
    assert.ok(entry, `curated word missing from bundle: ${item.word}`);
    const allText = entry.groups.flatMap((group) => group.senses.map((sense) => sense.def)).join(' ');
    assert.ok(allText.includes(item.def.slice(0, Math.min(40, item.def.length))), `curated definition missing for ${item.word}`);
    const firstSense = entry.groups[0].senses[0];
    assert.ok(Array.isArray(item.ex) && item.ex.length >= 1 && item.ex.length <= 2, `curated example count wrong for ${item.word}`);
    assert.ok(Array.isArray(firstSense.ex) && firstSense.ex.length === item.ex.length, `curated examples missing for ${item.word}`);
    for (const example of item.ex) {
      assert.equal(typeof example, 'string', `curated example must be text for ${item.word}`);
      assert.ok(example.length >= 8 && example.length <= 240, `curated example length wrong for ${item.word}`);
      assert.ok(firstSense.ex.includes(example), `curated example not shown for ${item.word}`);
    }
    for (const relKey of ['syn', 'ant']) {
      for (const target of item[relKey] || []) {
        assert.ok(entries[normalize(target)], `curated chip target missing: ${item.word} -> ${target}`);
      }
    }
    if (Array.isArray(item.syn) && item.syn.length) {
      withSyn += 1;
      assert.ok(Array.isArray(firstSense.syn) && firstSense.syn.length > 0, `missing curated synonyms for ${item.word}`);
      assert.ok(Array.isArray(entry.rel.syn) && entry.rel.syn.length > 0, `missing curated entry synonyms for ${item.word}`);
    }
    if (Array.isArray(item.ant) && item.ant.length) {
      withAnt += 1;
      assert.ok(Array.isArray(firstSense.ant) && firstSense.ant.length > 0, `missing curated antonyms for ${item.word}`);
      assert.ok(Array.isArray(entry.rel.ant) && entry.rel.ant.length > 0, `missing curated entry antonyms for ${item.word}`);
    }
  }
  assert.ok(withSyn >= 150, `too few curated words with synonyms: ${withSyn}`);
  assert.ok(withAnt >= 60, `too few curated words with antonyms: ${withAnt}`);
});

test('synonyms and antonyms are rich, valid, and lead with curated words', () => {
  let withSyn = 0;
  let withAnt = 0;
  let withThreeAnt = 0;

  for (const key of keys) {
    const entry = entries[key];
    const rel = entry.rel || {};
    for (const relKey of ['syn', 'ant', 'broader', 'narrower', 'similar', 'related']) {
      const list = rel[relKey];
      if (!list) continue;
      assert.ok(Array.isArray(list), `relations must be arrays: ${key}.${relKey}`);
      const cap = relKey === 'syn' ? 24 : relKey === 'ant' ? 12 : relKey === 'narrower' ? 14 : 10;
      assert.ok(list.length <= cap, `relation list too long: ${key}.${relKey}`);
      const seen = new Set();
      for (const target of list) {
        assert.equal(typeof target, 'string', `relation target must be text: ${key}.${relKey}`);
        assert.ok(target.trim().length > 0, `empty relation target: ${key}.${relKey}`);
        assert.notEqual(normalize(target), key, `self relation: ${key}.${relKey}`);
        assert.ok(!seen.has(normalize(target)), `duplicate relation: ${key}.${relKey} -> ${target}`);
        assert.ok(entries[normalize(target)], `relation chip target missing: ${key}.${relKey} -> ${target}`);
        seen.add(normalize(target));
      }
    }
    for (const group of entry.groups) {
      for (const sense of group.senses) {
        for (const relKey of ['syn', 'ant']) {
          const list = sense[relKey];
          if (!list) continue;
          assert.ok(Array.isArray(list), `sense relations must be arrays: ${key}`);
          for (const target of list) {
            assert.equal(typeof target, 'string', `sense relation target must be text: ${key}`);
            assert.notEqual(normalize(target), key, `self sense relation: ${key}`);
            assert.ok(entries[normalize(target)], `sense chip target missing: ${key} -> ${target}`);
          }
        }
      }
    }
    if (Array.isArray(rel.syn) && rel.syn.length) withSyn += 1;
    if (Array.isArray(rel.ant) && rel.ant.length) withAnt += 1;
    if (Array.isArray(rel.ant) && rel.ant.length >= 3) withThreeAnt += 1;
  }

  assert.ok(withSyn >= 110900, `too few entries with synonyms: ${withSyn}`);
  assert.ok(withAnt >= 7300, `too few entries with antonyms: ${withAnt}`);
  assert.ok(withThreeAnt >= 570, `too few entries with three or more antonyms: ${withThreeAnt}`);

  const happy = entries.happy.rel;
  for (const word of ['glad', 'cheerful', 'joyful', 'delighted', 'pleased']) {
    assert.ok(happy.syn.includes(word), `happy synonym missing: ${word}`);
  }
  for (const word of ['sad', 'unhappy', 'miserable']) {
    assert.ok(happy.ant.includes(word), `happy antonym missing: ${word}`);
  }
  assert.deepEqual(entries.happy.rel.syn.slice(0, 6), ['glad', 'cheerful', 'joyful', 'delighted', 'pleased', 'content']);
  assert.deepEqual(entries.happy.rel.ant.slice(0, 3), ['sad', 'unhappy', 'miserable']);

  const good = entries.good.rel;
  for (const word of ['great', 'excellent', 'fine']) assert.ok(good.syn.includes(word), `good synonym missing: ${word}`);
  for (const word of ['bad', 'poor', 'evil']) assert.ok(good.ant.includes(word), `good antonym missing: ${word}`);

  const fast = entries.fast.rel;
  for (const word of ['quick', 'rapid', 'swift']) assert.ok(fast.syn.includes(word), `fast synonym missing: ${word}`);
  for (const word of ['slow', 'sluggish']) assert.ok(fast.ant.includes(word), `fast antonym missing: ${word}`);

  const softLaunch = entries['soft launch'].rel;
  assert.deepEqual(softLaunch.syn, ['preview']);
  assert.deepEqual(softLaunch.ant, ['hard launch']);
  const downvote = entries.downvote.rel;
  assert.deepEqual(downvote.syn, ['dislike', 'disapprove', 'object']);
  assert.deepEqual(downvote.ant, ['upvote', 'approve', 'support']);
  assert.equal(entries.ghostlighting.rel, undefined, 'a word with no accurate relations should not carry filler links');
});

test('curated thesaurus file links only real headwords', () => {
  const seen = new Set();
  let withAnt = 0;
  for (const record of relations) {
    const key = normalize(record.word);
    assert.ok(entries[key], `thesaurus headword missing: ${record.word}`);
    assert.ok(!seen.has(key), `duplicate thesaurus headword: ${record.word}`);
    seen.add(key);
    assert.ok(Array.isArray(record.syn) && record.syn.length >= 1, `missing synonyms for ${record.word}`);
    assert.ok(Array.isArray(record.ant), `missing antonyms array for ${record.word}`);
    if (record.ant.length) withAnt += 1;
    for (const target of [...record.syn, ...record.ant]) {
      assert.ok(entries[normalize(target)], `thesaurus target missing: ${record.word} -> ${target}`);
    }
  }
  assert.ok(withAnt >= 570, `too few thesaurus records with antonyms: ${withAnt}`);
});

test('slang and abbreviations are in the dictionary and listed by the slang API', () => {
  const required = ['idk', 'ayo', 'lol', 'tbh', 'brb', 'bussin', 'lowkey', 'ngl', 'rizz'];
  for (const word of required) {
    assert.ok(entries[word], `slang or abbreviation entry missing: ${word}`);
  }
  assert.equal(entries.idk.groups[0].pos, 'abbreviation');
  assert.match(entries.idk.groups[0].senses[0].def, /do not know/i);
  assert.equal(entries.ayo.groups[0].pos, 'slang');
  assert.match(entries.ayo.groups[0].senses[0].def, /greeting/i);
  const kinds = new Map(bundle.meta.slang.map((item) => [item.key, item.kind]));
  assert.equal(kinds.get('idk'), 'abbreviation');
  assert.equal(kinds.get('ayo'), 'slang');
  assert.equal(kinds.get('lol'), 'abbreviation');
  assert.equal(kinds.get('rizz'), 'slang');

  const list = lexicon.slang(0, 500);
  assert.equal(list.total, EXPECTED_SLANG_RECORDS);
  assert.ok(list.items.length >= 250, 'slang list should return the full curated set');
  const byKey = new Map(list.items.map((item) => [item.key, item]));
  assert.equal(byKey.get('idk').kind, 'abbreviation');
  assert.match(byKey.get('idk').d, /do not know/i);
  assert.equal(byKey.get('ayo').kind, 'slang');
  assert.match(byKey.get('ayo').d, /greeting/i);
  // An existing word with a slang sense must show the slang sense in this mode.
  assert.equal(byKey.get('fr').pos, 'abbreviation');
  assert.match(byKey.get('fr').d, /for real/i);

  assert.equal(lexicon.lookup('idk').key, 'idk');
  assert.equal(lexicon.suggest('idk')[0].key, 'idk');
  assert.equal(lexicon.suggest('ayo')[0].key, 'ayo');
  assert.equal(lexicon.stats().slang, EXPECTED_SLANG_RECORDS);
  assert.equal(lexicon.boot('2026-12-24').meta.slangCount, EXPECTED_SLANG_RECORDS);
});

test('synonym and antonym links are symmetric and negative prefixes are safe', () => {
  assert.ok(entries.happy.rel.ant.includes('unhappy'), 'happy should list unhappy');
  assert.ok(entries.unhappy.rel.ant.includes('happy'), 'unhappy should list happy');
  assert.ok(entries.dislike.rel.ant.includes('like'), 'dislike should list like');
  assert.ok(entries.like.rel.ant.includes('dislike'), 'like should list dislike');
  assert.equal(Boolean(entries.union.rel && entries.union.rel.ant && entries.union.rel.ant.includes('ion')), false, 'union must not list ion as an antonym');
  assert.equal(Boolean(entries.display.rel && entries.display.rel.ant && entries.display.rel.ant.includes('play')), false, 'display must not list play as an antonym');
  assert.equal(entries.joyful.rel.syn[0], 'happy', 'curated synonyms should still lead');
  assert.equal(entries.joyful.rel.ant[0], 'sad', 'curated antonyms should still lead');
  assert.equal(entries.joyful.rel.syn.includes('cheerful'), true);
  assert.equal(entries.cheerful.rel.syn[0], 'happy', 'extra curated thesaurus record should lead');
  // Rare Wiktionary negation coinages must not become automatic antonyms.
  const noncactus = entries.noncactus;
  assert.ok(!(noncactus && noncactus.rel && noncactus.rel.ant && noncactus.rel.ant.includes('cactus')), 'noncactus must not list cactus as an antonym');
  // Long direct calls must not overflow the reusable edit-distance buffers.
  assert.equal(editDistance('a'.repeat(70), `${'a'.repeat(70)}b`, 2), 1);
  assert.equal(editDistance('a'.repeat(80), 'b'.repeat(80), 2), 3);
});

test('search, suggestions, inflections, browse, random, and word of the day work', () => {
  for (const [form, base] of [['children', 'child'], ['went', 'go'], ['ran', 'run'], ['mice', 'mouse'], ['women', 'woman'], ['bought', 'buy']]) {
    const result = lexicon.lookup(form);
    assert.equal(result.key, base, `${form} should resolve to ${base}`);
  }
  assert.equal(lexicon.lookup('running').key, 'running', 'running keeps its own entry');
  assert.equal(lexicon.suggest('perfum')[0].key, 'perfume');
  assert.equal(lexicon.suggest('teh')[0].key, 'the');
  assert.equal(lexicon.suggest('helo')[0].key, 'hello');
  // A rare exact word must stay in the suggestions and lead unless a common
  // typo correction is clearly better (helo -> hello above).
  for (const word of ['chainring', 'sheugh', 'oversquare', 'polysemic']) {
    const tips = lexicon.suggest(word);
    assert.equal(tips[0].key, word, `exact rare word should lead suggestions: ${word}`);
  }
  assert.ok(lexicon.search('helo').suggestions.some((item) => item.key === 'hello'), 'search should still suggest hello for helo');
  assert.equal(lexicon.search('chainring').suggestions.length, 0, 'exact rare word should not get typo suggestions');
  const search = lexicon.search('crim');
  assert.ok(search.total >= 50, `search crim returned only ${search.total}`);
  assert.ok(search.items.some((item) => item.key === 'criminal'));
  const browse = lexicon.browse('a', 0, 20);
  assert.ok(browse.total >= 13000, `browse a returned only ${browse.total}`);
  const random = lexicon.random();
  assert.ok(random && random.entry, 'random word is missing');
  const wotd = lexicon.wordOfDay('2026-12-24');
  assert.ok(wotd && wotd.entry, 'word of the day is missing');
  assert.equal(lexicon.lookup('idk').key, 'idk');
  assert.equal(lexicon.suggest('idk')[0].key, 'idk');
  assert.equal(lexicon.suggest('ayo')[0].key, 'ayo');
  const boot = lexicon.boot('2026-12-24');
  assert.equal(boot.meta.wordCount, EXPECTED_WORDS);
  assert.ok(boot.featured.length >= 8);
});
