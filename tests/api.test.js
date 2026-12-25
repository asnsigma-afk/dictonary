'use strict';

/**
 * Regression tests for the standalone paid Lexicon HTTP API and billing.
 * Run with: node --test tests/api.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
const { BillingStore, verifyWebhookSignature } = require('../scripts/lib/billing');

const lexicon = new Lexicon(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
const WEBHOOK_SECRET = `whsec_${Buffer.from('lexicon-test-webhook-secret-0123456789').toString('base64')}`;
const POLAR_CHECKOUT_ID = 'chk_test_lexicon_1';

let server;
let baseUrl;
let billing;
let polarServer;
let polarBase;
let lastPolarBody = null;
let apiKey;
let authHeaders;

async function startHttp(handler) {
  const srv = http.createServer(handler);
  await new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', resolve);
  });
  return srv;
}

function signWebhook(rawBody, { id = 'msg_test_1', timestamp = Math.floor(Date.now() / 1000), secret = WEBHOOK_SECRET } = {}) {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signature = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': `v1,${signature}`,
    'content-type': 'application/json',
  };
}

test.before(async () => {
  polarServer = await startHttp((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      lastPolarBody = JSON.parse(raw);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: POLAR_CHECKOUT_ID, url: 'https://checkout.polar.test/session/1' }));
    });
  });
  polarBase = `http://127.0.0.1:${polarServer.address().port}`;

  billing = new BillingStore({ file: null });
  const issued = billing.issueKey({ requests: 5000, email: 'tester@example.com' });
  apiKey = issued.apiKey;
  authHeaders = { Authorization: `Bearer ${apiKey}` };

  server = createServer({
    lexicon,
    billing,
    freeMode: false,
    polarConfig: {
      accessToken: 'polar_test_token',
      productId: 'prod_test_api',
      apiBase: polarBase,
      webhookSecret: WEBHOOK_SECRET,
      publicUrl: 'https://api.lexicon.test',
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (polarServer) await new Promise((resolve) => polarServer.close(resolve));
});

async function getJson(route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const body = await response.json();
  return { response, body };
}

async function postRaw(route, rawBody, headers = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: rawBody,
  });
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

test('free routes describe the API, price, and dictionary without a key', async () => {
  const { response, body } = await getJson('/api/v1/stats');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(body.name, 'Lexicon Dictionary API');
  assert.equal(body.apiVersion, 'v1');
  assert.ok(body.words >= 600000, `words too low: ${body.words}`);
  assert.ok(body.senses >= body.words, 'senses should be at least the word count');
  assert.ok(body.slang >= 250, `slang count too low: ${body.slang}`);
  assert.equal(body.priceUsd, 1);
  assert.equal(body.requestsPerPurchase, 100);
  assert.ok(Array.isArray(body.sources) && body.sources.length >= 5);

  const health = await getJson('/api/v1/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.body.words, body.words);

  const pricing = await getJson('/api/v1/pricing');
  assert.equal(pricing.response.status, 200);
  assert.equal(pricing.body.currency, 'USD');
  assert.equal(pricing.body.priceUsd, 1);
  assert.equal(pricing.body.requestsPerPurchase, 100);
  assert.equal(pricing.body.checkout, 'POST /api/v1/checkout');
  assert.equal(pricing.body.checkoutConfigured, true);
});

test('data routes need a valid key and consume one credit per request', async () => {
  const missing = await getJson('/api/v1/word/happy');
  assert.equal(missing.response.status, 401);
  assert.equal(missing.body.code, 'missing_api_key');
  assert.equal(missing.body.pricing.priceUsd, 1);

  const bad = await getJson('/api/v1/word/happy', { headers: { Authorization: 'Bearer lx_not_a_real_key_1234567890' } });
  assert.equal(bad.response.status, 403);
  assert.equal(bad.body.code, 'invalid_api_key');

  const shortKey = billing.issueKey({ requests: 2, email: 'two@example.com' });
  const shortHeaders = { 'X-API-Key': shortKey.apiKey };
  const first = await getJson('/api/v1/word/happy', { headers: shortHeaders });
  assert.equal(first.response.status, 200);
  assert.equal(first.response.headers.get('x-lexicon-credits-remaining'), '1');
  const second = await getJson('/api/v1/word/good', { headers: shortHeaders });
  assert.equal(second.response.status, 200);
  assert.equal(second.response.headers.get('x-lexicon-credits-remaining'), '0');
  const third = await getJson('/api/v1/word/run', { headers: shortHeaders });
  assert.equal(third.response.status, 402);
  assert.equal(third.body.code, 'insufficient_credits');
  assert.match(third.body.error, /Buy 100 more requests for \$1/);
  assert.equal(third.body.pricing.requestsPerPurchase, 100);

  // Free routes still work when a key runs out.
  const health = await getJson('/api/v1/health');
  assert.equal(health.response.status, 200);
});

test('word lookup works for plain and multiword entries', async () => {
  const happy = await getJson('/api/v1/word/happy', { headers: authHeaders });
  assert.equal(happy.response.status, 200);
  assert.equal(happy.body.key, 'happy');
  assert.equal(happy.body.entry.w, 'happy');
  assert.ok(Array.isArray(happy.body.entry.groups) && happy.body.entry.groups.length > 0);

  const multi = await getJson('/api/v1/word/soft%20launch', { headers: authHeaders });
  assert.equal(multi.response.status, 200);
  assert.equal(multi.body.key, 'soft launch');
  assert.equal(multi.body.entry.w, 'soft launch');

  const phrase = await getJson('/api/v1/word/sound%20card', { headers: authHeaders });
  assert.equal(phrase.response.status, 200);
  assert.equal(phrase.body.key, 'sound card');

  const lookup = await getJson('/api/v1/lookup?q=serendipity', { headers: authHeaders });
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.body.key, 'serendipity');
});

test('missing words return 404 JSON with suggestions and no local paths', async () => {
  const missing = await getJson('/api/v1/word/zzqxnotaword', { headers: authHeaders });
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.error, 'Word not found.');
  assert.ok(Array.isArray(missing.body.suggestions));

  const typo = await getJson('/api/v1/lookup?q=helllo', { headers: authHeaders });
  assert.equal(typo.response.status, 404);
  assert.ok(typo.body.suggestions.some((item) => item.key === 'hello'), 'helllo should suggest hello');

  const text = JSON.stringify(missing.body);
  assert.ok(!text.includes(ROOT), 'error response must not expose local paths');
});

test('search, suggest, and browse return usable lists', async () => {
  const search = await getJson('/api/v1/search?q=crim&limit=5', { headers: authHeaders });
  assert.equal(search.response.status, 200);
  assert.ok(search.body.total >= 50, `search total too low: ${search.body.total}`);
  assert.ok(search.body.items.length <= 5);
  assert.ok(search.body.items.some((item) => item.key === 'criminal') || search.body.items.length === 5);

  const suggest = await getJson('/api/v1/suggest?q=helo&limit=5', { headers: authHeaders });
  assert.equal(suggest.response.status, 200);
  assert.equal(suggest.body.suggestions[0].key, 'hello');

  const browse = await getJson('/api/v1/browse/a?limit=3', { headers: authHeaders });
  assert.equal(browse.response.status, 200);
  assert.equal(browse.body.letter, 'a');
  assert.ok(browse.body.total >= 13000, `browse total too low: ${browse.body.total}`);
  assert.ok(browse.body.items.length <= 3);

  const badLetter = await getJson('/api/v1/browse/ab', { headers: authHeaders });
  assert.equal(badLetter.response.status, 400);

  const missingQuery = await getJson('/api/v1/search', { headers: authHeaders });
  assert.equal(missingQuery.response.status, 400);
  assert.match(missingQuery.body.error, /Missing required query parameter/);
});

test('random, word of the day, relations, and slang endpoints work', async () => {
  const random = await getJson('/api/v1/random', { headers: authHeaders });
  assert.equal(random.response.status, 200);
  assert.ok(random.body.key && random.body.entry);

  const wotd = await getJson('/api/v1/wotd?date=2026-12-24', { headers: authHeaders });
  assert.equal(wotd.response.status, 200);
  assert.equal(wotd.body.date, '2026-12-24');
  assert.ok(wotd.body.key && wotd.body.entry);

  const badDate = await getJson('/api/v1/wotd?date=24-12-2026', { headers: authHeaders });
  assert.equal(badDate.response.status, 400);
  const impossibleDate = await getJson('/api/v1/wotd?date=2026-02-31', { headers: authHeaders });
  assert.equal(impossibleDate.response.status, 400, 'an impossible calendar date must be rejected');
  const impossibleMonth = await getJson('/api/v1/wotd?date=2026-13-40', { headers: authHeaders });
  assert.equal(impossibleMonth.response.status, 400);

  const relations = await getJson('/api/v1/relations/happy', { headers: authHeaders });
  assert.equal(relations.response.status, 200);
  assert.equal(relations.body.key, 'happy');
  assert.ok(relations.body.synonyms.includes('glad'));
  assert.ok(relations.body.antonyms.includes('sad'));
  assert.ok(relations.body.related && Array.isArray(relations.body.related.similar));

  const missingRelations = await getJson('/api/v1/relations/zzqxnotaword', { headers: authHeaders });
  assert.equal(missingRelations.response.status, 404);

  const slang = await getJson('/api/v1/slang?limit=500', { headers: authHeaders });
  assert.equal(slang.response.status, 200);
  assert.ok(slang.body.total >= 250, `slang total too low: ${slang.body.total}`);
  assert.ok(Array.isArray(slang.body.items));
  const byKey = new Map(slang.body.items.map((item) => [item.key, item]));
  assert.equal(byKey.get('idk').kind, 'abbreviation');
  assert.match(byKey.get('idk').d, /do not know/i);
  assert.equal(byKey.get('ayo').kind, 'slang');
  assert.match(byKey.get('ayo').d, /greeting/i);
  const ayo = await getJson('/api/v1/word/ayo', { headers: authHeaders });
  assert.equal(ayo.response.status, 200);
  assert.equal(ayo.body.entry.w, 'ayo');
});

test('checkout, paid webhook, key claim, and replay safety work', async () => {
  const start = await postRaw('/api/v1/checkout', JSON.stringify({ email: 'buyer@example.com' }));
  assert.equal(start.response.status, 201);
  assert.equal(start.body.id, POLAR_CHECKOUT_ID);
  assert.equal(start.body.url, 'https://checkout.polar.test/session/1');
  assert.equal(start.body.priceUsd, 1);
  assert.equal(start.body.requests, 100);
  assert.equal(start.body.claim, `/api/v1/checkout/${POLAR_CHECKOUT_ID}`);

  // The mock Polar API got one $1 / 100 requests product with a success link.
  assert.deepEqual(lastPolarBody.products, ['prod_test_api']);
  assert.equal(lastPolarBody.customer_email, 'buyer@example.com');
  assert.match(lastPolarBody.success_url, /\/api\/v1\/checkout\/\{CHECKOUT_ID\}$/);
  assert.equal(lastPolarBody.metadata.lexicon_kind, 'api_requests');
  assert.equal(lastPolarBody.metadata.lexicon_requests, '100');

  const pending = await getJson(`/api/v1/checkout/${POLAR_CHECKOUT_ID}`);
  assert.equal(pending.response.status, 200);
  assert.equal(pending.body.status, 'pending');
  assert.equal(pending.body.apiKey, undefined);

  const event = {
    type: 'order.paid',
    data: {
      id: 'ord_test_1',
      checkout_id: POLAR_CHECKOUT_ID,
      product_id: 'prod_test_api',
      customer: { email: 'buyer@example.com' },
      metadata: lastPolarBody.metadata,
    },
  };
  const rawEvent = JSON.stringify(event);

  const badSignature = await postRaw('/api/v1/webhooks/polar', rawEvent, {
    'webhook-id': 'msg_bad',
    'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
    'webhook-signature': 'v1,not-a-real-signature',
  });
  assert.equal(badSignature.response.status, 401);
  assert.equal(badSignature.body.code, 'invalid_signature');

  const oldTimestamp = Math.floor(Date.now() / 1000) - 3600;
  const stale = await postRaw('/api/v1/webhooks/polar', rawEvent, signWebhook(rawEvent, { id: 'msg_old', timestamp: oldTimestamp }));
  assert.equal(stale.response.status, 401, 'an old webhook timestamp must be rejected');

  const paid = await postRaw('/api/v1/webhooks/polar', rawEvent, signWebhook(rawEvent, { id: 'msg_1' }));
  assert.equal(paid.response.status, 200);
  assert.equal(paid.body.received, true);
  assert.equal(paid.body.duplicate, false);

  // A replay of the same order must not create extra keys or credits.
  const keysBefore = Object.keys(billing.data.keys).length;
  const replay = await postRaw('/api/v1/webhooks/polar', rawEvent, signWebhook(rawEvent, { id: 'msg_2' }));
  assert.equal(replay.response.status, 200);
  assert.equal(replay.body.duplicate, true);
  assert.equal(Object.keys(billing.data.keys).length, keysBefore, 'replay must not issue another key');

  // Unrelated paid orders (for example a donation) are acknowledged and ignored.
  const donationRaw = JSON.stringify({
    type: 'order.paid',
    data: { id: 'ord_donation_1', product_id: 'prod_donate', metadata: { lexicon_kind: 'donation' } },
  });
  const donation = await postRaw('/api/v1/webhooks/polar', donationRaw, signWebhook(donationRaw, { id: 'msg_3' }));
  assert.equal(donation.response.status, 200);
  assert.equal(donation.body.ignored, true);
  assert.equal(Object.keys(billing.data.keys).length, keysBefore, 'donation must not issue an API key');

  // Claim returns the raw key once, then removes the raw key copy.
  const claim = await getJson(`/api/v1/checkout/${POLAR_CHECKOUT_ID}`);
  assert.equal(claim.response.status, 200);
  assert.equal(claim.body.status, 'paid');
  assert.match(claim.body.apiKey, /^lx_[A-Za-z0-9_-]{16,}$/);
  const newKey = claim.body.apiKey;
  const claimAgain = await getJson(`/api/v1/checkout/${POLAR_CHECKOUT_ID}`);
  assert.equal(claimAgain.response.status, 200);
  assert.equal(claimAgain.body.claimed, true);
  assert.equal(claimAgain.body.apiKey, undefined);
  assert.deepEqual(billing.checkout(POLAR_CHECKOUT_ID).apiKey, null);

  const useKey = await getJson('/api/v1/word/happy', { headers: { Authorization: `Bearer ${newKey}` } });
  assert.equal(useKey.response.status, 200);
  assert.equal(useKey.response.headers.get('x-lexicon-credits-remaining'), '99');

  const unknownClaim = await getJson('/api/v1/checkout/chk_does_not_exist');
  assert.equal(unknownClaim.response.status, 404);
});

test('checkout validates input and reports missing Polar setup', async () => {
  const badJson = await postRaw('/api/v1/checkout', '{not json');
  assert.equal(badJson.response.status, 400);
  assert.match(badJson.body.error, /valid JSON/i);

  const badEmail = await postRaw('/api/v1/checkout', JSON.stringify({ email: 'not-an-email' }));
  assert.equal(badEmail.response.status, 400);
  assert.match(badEmail.body.error, /Invalid email/i);

  const localBilling = new BillingStore({ file: null });
  const unconfigured = createServer({
    lexicon,
    billing: localBilling,
    freeMode: false,
    polarConfig: { accessToken: '', productId: '', webhookSecret: '', apiBase: polarBase },
  });
  await new Promise((resolve, reject) => {
    unconfigured.once('error', reject);
    unconfigured.listen(0, '127.0.0.1', resolve);
  });
  try {
    const { port } = unconfigured.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/checkout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.code, 'checkout_unavailable');
    assert.match(body.error, /POLAR_ACCESS_TOKEN/);

    const pricing = await fetch(`http://127.0.0.1:${port}/api/v1/pricing`).then((r) => r.json());
    assert.equal(pricing.checkoutConfigured, false);
  } finally {
    await new Promise((resolve) => unconfigured.close(resolve));
  }
});

test('webhook signature helper accepts Standard Webhooks and rejects tampering', () => {
  const raw = JSON.stringify({ type: 'order.paid', data: { id: 'ord_x' } });
  const headers = signWebhook(raw, { id: 'msg_unit' });
  assert.equal(verifyWebhookSignature({ rawBody: raw, headers, secret: WEBHOOK_SECRET }), true);
  assert.equal(verifyWebhookSignature({ rawBody: `${raw} `, headers, secret: WEBHOOK_SECRET }), false);
  assert.equal(verifyWebhookSignature({ rawBody: raw, headers, secret: 'whsec_other' }), false);
  assert.equal(verifyWebhookSignature({ rawBody: raw, headers: {}, secret: WEBHOOK_SECRET }), false);
  assert.equal(verifyWebhookSignature({ rawBody: raw, headers, secret: '' }), false);
});

test('CORS preflight, unknown routes, bad methods, and bad encoding are handled', async () => {
  const preflight = await fetch(`${baseUrl}/api/v1/word/happy`, { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-methods'), /GET/);
  assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);

  const unknown = await getJson('/api/v1/nope');
  assert.equal(unknown.response.status, 404);
  assert.equal(unknown.body.error, 'Unknown API route.');

  const outside = await getJson('/not-an-api');
  assert.equal(outside.response.status, 404);

  const wrongMethod = await getJson('/api/v1/word/happy', { method: 'POST' });
  assert.equal(wrongMethod.response.status, 405);
  assert.match(wrongMethod.response.headers.get('allow'), /GET/);

  const wrongDelete = await getJson('/api/v1/word/happy', { method: 'DELETE' });
  assert.equal(wrongDelete.response.status, 405);
  assert.match(wrongDelete.response.headers.get('allow'), /POST/);

  const badEncoding = await rawGet('/api/v1/word/%E0%A4%A');
  assert.equal(badEncoding.status, 400);
  assert.equal(badEncoding.headers['access-control-allow-origin'], '*');
  assert.match(badEncoding.body.error, /percent-encoding/i);

  const badCheckout = await postRaw('/api/v1/checkout/extra', '{}');
  assert.equal(badCheckout.response.status, 404);
});

test('startServer can be imported and started on another port', async () => {
  assert.equal(typeof startServer, 'function');
  const started = await startServer({
    port: 0,
    host: '127.0.0.1',
    lexicon,
    billing: new BillingStore({ file: null }),
    freeMode: false,
    polarConfig: { accessToken: '', productId: '', webhookSecret: '' },
  });
  try {
    assert.ok(started.port > 0);
    const response = await fetch(`http://127.0.0.1:${started.port}/api/v1/stats`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.apiVersion, 'v1');
    assert.equal(body.priceUsd, 1);
  } finally {
    await new Promise((resolve) => started.server.close(resolve));
  }
});
