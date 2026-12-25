'use strict';

/**
 * Regression tests for the standalone public Lexicon HTTP API.
 * Run with: node --test tests/api.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'lexicon.json');

if (!fs.existsSync(DATA_FILE)) {
  throw new Error('data/lexicon.json is missing. Run `npm run build:data` first.');
}

const { Lexicon } = require('../src/lib/lexicon');
const { createServer, startServer } = require('../scripts/api-server');

const lexicon = new Lexicon(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));

let server;
let baseUrl;

test.before(async () => {
  server = createServer({ lexicon });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function getJson(route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const body = await response.json();
  return { response, body };
}

function rawGet(rawPath) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const request = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (response) => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { data += chunk; });
      response.on('end', () => {
        let body = null;
        try { body = JSON.parse(data); } catch { body = data; }
        resolve({ status: response.statusCode, headers: response.headers, body });
      });
    });
    request.on('error', reject);
    request.end();
  });
}

test('stats endpoint describes the API and dictionary', async () => {
  const { response, body } = await getJson('/api/v1/stats');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(body.name, 'Lexicon Dictionary API');
  assert.equal(body.apiVersion, 'v1');
  assert.ok(body.words >= 450000, `words too low: ${body.words}`);
  assert.ok(body.senses >= body.words, 'senses should be at least the word count');
  assert.ok(body.slang >= 250, `slang count too low: ${body.slang}`);
  assert.ok(Array.isArray(body.sources) && body.sources.length >= 5);

  const health = await getJson('/api/v1/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.body.words, body.words);
});

test('word lookup works for plain and multiword entries', async () => {
  const happy = await getJson('/api/v1/word/happy');
  assert.equal(happy.response.status, 200);
  assert.equal(happy.body.key, 'happy');
  assert.equal(happy.body.entry.w, 'happy');
  assert.ok(Array.isArray(happy.body.entry.groups) && happy.body.entry.groups.length > 0);

  const multi = await getJson('/api/v1/word/soft%20launch');
  assert.equal(multi.response.status, 200);
  assert.equal(multi.body.key, 'soft launch');
  assert.equal(multi.body.entry.w, 'soft launch');

  const lookup = await getJson('/api/v1/lookup?q=serendipity');
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.body.key, 'serendipity');
});

test('missing words return 404 JSON with suggestions and no local paths', async () => {
  const missing = await getJson('/api/v1/word/zzqxnotaword');
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.error, 'Word not found.');
  assert.ok(Array.isArray(missing.body.suggestions));

  const typo = await getJson('/api/v1/lookup?q=helllo');
  assert.equal(typo.response.status, 404);
  assert.ok(typo.body.suggestions.some((item) => item.key === 'hello'), 'helllo should suggest hello');

  const text = JSON.stringify(missing.body);
  assert.ok(!text.includes(ROOT), 'error response must not expose local paths');
});

test('search, suggest, and browse return usable lists', async () => {
  const search = await getJson('/api/v1/search?q=crim&limit=5');
  assert.equal(search.response.status, 200);
  assert.ok(search.body.total >= 50, `search total too low: ${search.body.total}`);
  assert.ok(search.body.items.length <= 5);
  assert.ok(search.body.items.some((item) => item.key === 'criminal') || search.body.items.length === 5);

  const suggest = await getJson('/api/v1/suggest?q=helo&limit=5');
  assert.equal(suggest.response.status, 200);
  assert.equal(suggest.body.suggestions[0].key, 'hello');

  const browse = await getJson('/api/v1/browse/a?limit=3');
  assert.equal(browse.response.status, 200);
  assert.equal(browse.body.letter, 'a');
  assert.ok(browse.body.total >= 13000, `browse total too low: ${browse.body.total}`);
  assert.ok(browse.body.items.length <= 3);

  const badLetter = await getJson('/api/v1/browse/ab');
  assert.equal(badLetter.response.status, 400);

  const missingQuery = await getJson('/api/v1/search');
  assert.equal(missingQuery.response.status, 400);
  assert.match(missingQuery.body.error, /Missing required query parameter/);
});

test('random, word of the day, relations, and slang endpoints work', async () => {
  const random = await getJson('/api/v1/random');
  assert.equal(random.response.status, 200);
  assert.ok(random.body.key && random.body.entry);

  const wotd = await getJson('/api/v1/wotd?date=2026-12-24');
  assert.equal(wotd.response.status, 200);
  assert.equal(wotd.body.date, '2026-12-24');
  assert.ok(wotd.body.key && wotd.body.entry);

  const badDate = await getJson('/api/v1/wotd?date=24-12-2026');
  assert.equal(badDate.response.status, 400);
  const impossibleDate = await getJson('/api/v1/wotd?date=2026-02-31');
  assert.equal(impossibleDate.response.status, 400, 'an impossible calendar date must be rejected');
  const impossibleMonth = await getJson('/api/v1/wotd?date=2026-13-40');
  assert.equal(impossibleMonth.response.status, 400);

  const relations = await getJson('/api/v1/relations/happy');
  assert.equal(relations.response.status, 200);
  assert.equal(relations.body.key, 'happy');
  assert.ok(relations.body.synonyms.includes('glad'));
  assert.ok(relations.body.antonyms.includes('sad'));
  assert.ok(relations.body.related && Array.isArray(relations.body.related.similar));

  const missingRelations = await getJson('/api/v1/relations/zzqxnotaword');
  assert.equal(missingRelations.response.status, 404);

  const slang = await getJson('/api/v1/slang?limit=500');
  assert.equal(slang.response.status, 200);
  assert.ok(slang.body.total >= 250, `slang total too low: ${slang.body.total}`);
  assert.ok(Array.isArray(slang.body.items));
  const byKey = new Map(slang.body.items.map((item) => [item.key, item]));
  assert.equal(byKey.get('idk').kind, 'abbreviation');
  assert.match(byKey.get('idk').d, /do not know/i);
  assert.equal(byKey.get('ayo').kind, 'slang');
  assert.match(byKey.get('ayo').d, /greeting/i);
  const ayo = await getJson('/api/v1/word/ayo');
  assert.equal(ayo.response.status, 200);
  assert.equal(ayo.body.entry.w, 'ayo');
});

test('CORS preflight, unknown routes, bad methods, and bad encoding are handled', async () => {
  const preflight = await fetch(`${baseUrl}/api/v1/word/happy`, { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-methods'), /GET/);

  const unknown = await getJson('/api/v1/nope');
  assert.equal(unknown.response.status, 404);
  assert.equal(unknown.body.error, 'Unknown API route.');

  const outside = await getJson('/not-an-api');
  assert.equal(outside.response.status, 404);

  const wrongMethod = await getJson('/api/v1/word/happy', { method: 'POST' });
  assert.equal(wrongMethod.response.status, 405);
  assert.match(wrongMethod.response.headers.get('allow'), /GET/);

  const badEncoding = await rawGet('/api/v1/word/%E0%A4%A');
  assert.equal(badEncoding.status, 400);
  assert.equal(badEncoding.headers['access-control-allow-origin'], '*');
  assert.match(badEncoding.body.error, /percent-encoding/i);
});

test('startServer can be imported and started on another port', async () => {
  assert.equal(typeof startServer, 'function');
  const started = await startServer({ port: 0, host: '127.0.0.1', lexicon });
  try {
    assert.ok(started.port > 0);
    const response = await fetch(`http://127.0.0.1:${started.port}/api/v1/stats`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.apiVersion, 'v1');
  } finally {
    await new Promise((resolve) => started.server.close(resolve));
  }
});
