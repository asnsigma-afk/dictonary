'use strict';

/**
 * Lexicon public HTTP API (v1).
 *
 * A standalone JSON API over the offline dictionary bundle for other apps.
 * Data routes use prepaid API keys: $1 (USD) buys 100 requests. Polar hosts
 * the checkout, verifies the card, and sends a signed order.paid webhook.
 * Lexicon never sees or stores card numbers.
 *
 * Run:  node scripts/api-server.js        (PORT=8787 HOST=127.0.0.1 by default)
 */

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Lexicon, localDateKey } = require('../src/lib/lexicon');
const paymentsConfig = require('../src/config/payments');
const {
  BillingStore,
  createPolarClient,
  verifyWebhookSignature,
} = require('./lib/billing');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DATA = path.join(ROOT, 'data', 'lexicon.json');
const DEFAULT_BILLING = path.join(ROOT, 'data', 'api-billing.json');
const API_VERSION = 'v1';
const NAME = 'Lexicon Dictionary API';
const PRICE = {
  amountUsd: Number(paymentsConfig.price && paymentsConfig.price.amountUsd) || 1,
  requests: Number(paymentsConfig.price && paymentsConfig.price.requests) || 100,
};
const DATA_ROUTES = new Set(['word', 'relations', 'lookup', 'search', 'suggest', 'browse', 'random', 'wotd', 'slang']);

function packageVersion() {
  try {
    return require('../package.json').version;
  } catch {
    return '0.0.0';
  }
}

const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, X-API-Key, Content-Type',
  'Access-Control-Max-Age': '86400',
});

function sendJson(res, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...CORS_HEADERS,
    ...extraHeaders,
  });
  if (status === 204 || res.req?.method === 'HEAD') res.end();
  else res.end(body);
}

function sendError(res, status, message, extra = {}, extraHeaders = {}) {
  sendJson(res, status, { error: message, ...extra }, extraHeaders);
}

class ApiError extends Error {
  constructor(status, message, extra = {}, headers = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
    this.headers = headers;
  }
}

function intParam(value, fallback, min, max) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function isDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function requireQuery(searchParams, name = 'q') {
  const raw = searchParams.get(name);
  const value = raw === null ? '' : raw.trim();
  if (!value) throw new ApiError(400, `Missing required query parameter: ${name}`);
  return value;
}

function decodeSegment(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError(400, 'Malformed percent-encoding in the URL path.');
  }
}

function splitPath(pathname) {
  if (!pathname.startsWith('/')) return [];
  return pathname.slice(1).split('/').filter((part, index) => part.length > 0 || index === 0);
}

function readRawBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limitBytes) {
        done = true;
        reject(new ApiError(413, 'Request body is too large.'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!done) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (error) => {
      if (!done) reject(error);
    });
  });
}

function getApiKey(req) {
  const auth = req.headers && req.headers.authorization ? String(req.headers.authorization) : '';
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const headerKey = req.headers && req.headers['x-api-key'];
  return typeof headerKey === 'string' ? headerKey.trim() : '';
}

function statsPayload(lexicon) {
  const stats = typeof lexicon.stats === 'function' ? lexicon.stats() : {};
  const meta = typeof lexicon.publicMeta === 'function' ? lexicon.publicMeta() : {};
  return {
    name: NAME,
    apiVersion: API_VERSION,
    version: packageVersion(),
    dictionaryVersion: lexicon.meta?.version ?? null,
    built: meta.built ?? lexicon.meta?.built ?? null,
    words: stats.words ?? lexicon.meta?.wordCount ?? 0,
    senses: stats.senses ?? lexicon.meta?.senseCount ?? 0,
    synsets: stats.synsets ?? lexicon.meta?.synsetCount ?? 0,
    slang: stats.slang ?? lexicon.meta?.slangCount ?? 0,
    priceUsd: PRICE.amountUsd,
    requestsPerPurchase: PRICE.requests,
    sources: Array.isArray(meta.sources) ? meta.sources : (Array.isArray(lexicon.meta?.sources) ? lexicon.meta.sources : []),
  };
}

function relationsPayload(entry) {
  const rel = entry.rel || {};
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    synonyms: list(rel.syn),
    antonyms: list(rel.ant),
    related: {
      broader: list(rel.broader),
      narrower: list(rel.narrower),
      similar: list(rel.similar),
      related: list(rel.related),
    },
  };
}

/**
 * Build an HTTP server around a prepared lexicon. Pass `{ lexicon }` in tests,
 * or `{ lexiconPath }` / nothing to load data/lexicon.json lazily.
 */
function createServer({
  lexicon = null,
  lexiconPath = process.env.LEXICON_DATA || DEFAULT_DATA,
  billing = null,
  freeMode = process.env.LEXICON_API_FREE === '1',
  polarConfig = {},
} = {}) {
  let engine = lexicon;
  function getLexicon() {
    if (!engine) engine = Lexicon.fromFile(lexiconPath);
    return engine;
  }

  const store = billing || new BillingStore({
    file: process.env.LEXICON_BILLING_FILE || DEFAULT_BILLING,
  });
  const polar = createPolarClient({
    accessToken: polarConfig.accessToken ?? process.env.POLAR_ACCESS_TOKEN ?? process.env.POLAR_API_KEY ?? '',
    productId: polarConfig.productId ?? process.env.POLAR_PRODUCT_ID ?? '',
    apiBase: polarConfig.apiBase ?? process.env.POLAR_API_BASE ?? 'https://api.polar.sh',
    apiVersion: polarConfig.apiVersion ?? process.env.POLAR_API_VERSION ?? '2026-10',
    publicUrl: polarConfig.publicUrl ?? process.env.LEXICON_PUBLIC_URL ?? 'http://127.0.0.1:8787',
    fetchImpl: polarConfig.fetchImpl,
  });
  const webhookSecret = polarConfig.webhookSecret ?? process.env.POLAR_WEBHOOK_SECRET ?? '';

  function pricingPayload() {
    return {
      currency: 'USD',
      priceUsd: PRICE.amountUsd,
      requestsPerPurchase: PRICE.requests,
      pricePerRequestUsd: Number((PRICE.amountUsd / PRICE.requests).toPrecision(6)),
      model: 'prepaid',
      checkout: 'POST /api/v1/checkout',
      claim: 'GET /api/v1/checkout/{id}',
      auth: 'Authorization: Bearer <api key>',
      donateUrl: paymentsConfig.donateUrl || null,
      checkoutConfigured: polar.configured,
    };
  }

  async function handleCreateCheckout(req, res) {
    const raw = await readRawBody(req, 16 * 1024);
    let body = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        throw new ApiError(400, 'Request body must be valid JSON.');
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError(400, 'Request body must be a JSON object.');
    }
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ApiError(400, 'Invalid email address.');
    }
    if (!polar.configured) {
      throw new ApiError(503, 'Checkout is not configured. Set POLAR_ACCESS_TOKEN and POLAR_PRODUCT_ID.', { code: 'checkout_unavailable' });
    }
    const ref = crypto.randomUUID();
    let created;
    try {
      created = await polar.createCheckout({
        email,
        checkoutRef: ref,
        requests: PRICE.requests,
        amountUsd: PRICE.amountUsd,
      });
    } catch (error) {
      if (error && error.code === 'checkout_unavailable') {
        throw new ApiError(503, error.message, { code: error.code });
      }
      throw new ApiError(502, 'Could not start checkout. Try again.', { code: 'polar_error' });
    }
    store.createCheckout({
      id: created.id,
      ref,
      requests: PRICE.requests,
      amountUsd: PRICE.amountUsd,
      email,
      url: created.url,
    });
    return sendJson(res, 201, {
      id: created.id,
      url: created.url,
      status: 'pending',
      priceUsd: PRICE.amountUsd,
      requests: PRICE.requests,
      claim: `/api/v1/checkout/${created.id}`,
    });
  }

  async function handlePolarWebhook(req, res) {
    const raw = await readRawBody(req, 256 * 1024);
    if (!webhookSecret) {
      throw new ApiError(503, 'Webhook secret is not configured. Set POLAR_WEBHOOK_SECRET.', { code: 'webhook_unavailable' });
    }
    if (!verifyWebhookSignature({ rawBody: raw, headers: req.headers, secret: webhookSecret })) {
      throw new ApiError(401, 'Invalid webhook signature.', { code: 'invalid_signature' });
    }
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      throw new ApiError(400, 'Webhook body must be valid JSON.');
    }
    const type = event && event.type;
    const data = event && event.data && typeof event.data === 'object' ? event.data : {};
    if (type !== 'order.paid') {
      return sendJson(res, 200, { received: true, ignored: true, type: type || null });
    }
    const metadata = data.metadata && typeof data.metadata === 'object' ? data.metadata : {};
    const checkoutId = typeof data.checkout_id === 'string' ? data.checkout_id : '';
    const checkoutRef = typeof metadata.lexicon_ref === 'string' ? metadata.lexicon_ref : '';
    const knownCheckout = (checkoutId && store.checkout(checkoutId)) || (checkoutRef && store.findCheckoutByRef(checkoutRef));
    if (metadata.lexicon_kind !== 'api_requests' && !knownCheckout) {
      return sendJson(res, 200, { received: true, ignored: true, type });
    }
    const orderId = data.id || `order_${checkoutId || checkoutRef}`;
    const email = (data.customer && data.customer.email) || data.customer_email || '';
    const result = store.fulfillOrder({
      orderId,
      checkoutId,
      checkoutRef,
      email,
      requests: Number(metadata.lexicon_requests) > 0 ? Number(metadata.lexicon_requests) : null,
      metadata,
    });
    return sendJson(res, 200, { received: true, duplicate: Boolean(result.duplicate), type });
  }

  async function handle(req, res) {
    const method = (req.method || 'GET').toUpperCase();
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return sendError(res, 400, 'Bad request URL.');
    }

    // Preflight for browser callers.
    if (method === 'OPTIONS') {
      res.writeHead(204, { ...CORS_HEADERS, 'Content-Length': '0' });
      res.end();
      return undefined;
    }

    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
      return sendError(res, 405, 'Method not allowed.', {}, { Allow: 'GET, POST, OPTIONS' });
    }

    let segments;
    try {
      segments = splitPath(url.pathname).map((part) => decodeSegment(part));
    } catch (error) {
      if (error instanceof ApiError) return sendError(res, error.status, error.message, error.extra, error.headers);
      return sendError(res, 400, 'Bad request path.');
    }

    if (segments[0] !== 'api' || segments[1] !== API_VERSION) {
      return sendError(res, 404, 'Unknown API route. Use /api/v1.');
    }

    const rest = segments.slice(2);
    const route = rest[0] || '';
    const params = url.searchParams;

    try {
      const lex = getLexicon();

      if (method === 'POST') {
        if (route === 'checkout' && rest.length === 1) return await handleCreateCheckout(req, res);
        if (route === 'webhooks' && rest[1] === 'polar' && rest.length === 2) return await handlePolarWebhook(req, res);
        if (DATA_ROUTES.has(route) || route === '' || route === 'health' || route === 'stats' || route === 'pricing') {
          return sendError(res, 405, 'Method not allowed. Use GET.', {}, { Allow: 'GET, OPTIONS' });
        }
        return sendError(res, 404, 'Unknown API route. Use /api/v1.');
      }

      if (route === '' || route === 'health' || route === 'stats') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        return sendJson(res, 200, statsPayload(lex));
      }

      if (route === 'pricing') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        return sendJson(res, 200, pricingPayload());
      }

      if (route === 'checkout') {
        if (rest.length !== 2 || !rest[1]) {
          throw new ApiError(400, 'Use GET /api/v1/checkout/{id} to claim a paid key, or POST /api/v1/checkout to buy one.');
        }
        const result = store.claim(rest[1]);
        if (result.status === 'unknown') throw new ApiError(404, 'Checkout not found.');
        return sendJson(res, 200, {
          ...result,
          priceUsd: PRICE.amountUsd,
          requestsPerPurchase: PRICE.requests,
        });
      }

      if (route === 'webhooks') {
        if (rest[1] === 'polar') {
          return sendError(res, 405, 'Use POST for webhooks.', {}, { Allow: 'POST, OPTIONS' });
        }
        throw new ApiError(404, 'Unknown API route.');
      }

      if (!DATA_ROUTES.has(route)) {
        throw new ApiError(404, 'Unknown API route.');
      }

      // Every data route is metered: one request costs one credit.
      if (!freeMode) {
        const apiKey = getApiKey(req);
        if (!apiKey) {
          return sendError(res, 401, 'Missing API key. Send Authorization: Bearer <key>.', {
            code: 'missing_api_key',
            pricing: pricingPayload(),
          });
        }
        const record = store.authenticate(apiKey);
        if (!record) {
          return sendError(res, 403, 'Invalid API key.', { code: 'invalid_api_key' });
        }
        const usage = store.consume(apiKey);
        if (!usage.ok) {
          return sendError(res, 402, 'No requests left. Buy 100 more requests for $1.', {
            code: 'insufficient_credits',
            pricing: pricingPayload(),
          });
        }
        res.setHeader('X-Lexicon-Credits-Remaining', String(usage.remaining));
      }

      if (route === 'word') {
        if (rest.length < 2 || !rest[1]) throw new ApiError(400, 'Missing word. Use /api/v1/word/{word}.');
        if (rest.length > 2) throw new ApiError(404, 'Unknown API route.');
        const query = rest.slice(1).join('/');
        const result = lex.lookup(query);
        if (!result || !result.entry) {
          return sendError(res, 404, 'Word not found.', {
            query,
            normalized: result?.normalized ?? '',
            suggestions: Array.isArray(result?.suggestions) ? result.suggestions : [],
          });
        }
        return sendJson(res, 200, result);
      }

      if (route === 'relations') {
        if (rest.length < 2 || !rest[1]) throw new ApiError(400, 'Missing word. Use /api/v1/relations/{word}.');
        if (rest.length > 2) throw new ApiError(404, 'Unknown API route.');
        const query = rest.slice(1).join('/');
        const result = lex.lookup(query);
        if (!result || !result.entry) {
          return sendError(res, 404, 'Word not found.', {
            query,
            normalized: result?.normalized ?? '',
            suggestions: Array.isArray(result?.suggestions) ? result.suggestions : [],
          });
        }
        return sendJson(res, 200, {
          key: result.key,
          word: result.entry.w,
          ...relationsPayload(result.entry),
        });
      }

      if (route === 'lookup') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        const query = requireQuery(params, 'q');
        const result = lex.lookup(query);
        if (!result || !result.entry) {
          return sendError(res, 404, 'Word not found.', {
            query,
            normalized: result?.normalized ?? '',
            suggestions: Array.isArray(result?.suggestions) ? result.suggestions : [],
          });
        }
        return sendJson(res, 200, result);
      }

      if (route === 'search') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        const query = requireQuery(params, 'q');
        const offset = intParam(params.get('offset'), 0, 0, 100000000);
        const limit = intParam(params.get('limit'), 60, 1, 100);
        return sendJson(res, 200, lex.search(query, offset, limit));
      }

      if (route === 'suggest') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        const query = requireQuery(params, 'q');
        const limit = intParam(params.get('limit'), 8, 1, 12);
        return sendJson(res, 200, { query, suggestions: lex.suggest(query, limit) });
      }

      if (route === 'browse') {
        if (rest.length !== 2 || !/^[a-z]$/i.test(rest[1])) {
          throw new ApiError(400, 'Use /api/v1/browse/{letter} with one letter from A to Z.');
        }
        const offset = intParam(params.get('offset'), 0, 0, 100000000);
        const limit = intParam(params.get('limit'), 60, 1, 120);
        return sendJson(res, 200, lex.browse(rest[1].toLowerCase(), offset, limit));
      }

      if (route === 'random') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        const exclude = params.get('exclude');
        return sendJson(res, 200, lex.random(exclude && exclude.trim() ? exclude.trim() : null));
      }

      if (route === 'wotd') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        let date = params.get('date');
        if (date === null || date === '') date = localDateKey();
        else if (!isDateKey(date)) {
          throw new ApiError(400, 'Invalid date. Use a real calendar date in YYYY-MM-DD form.');
        }
        const result = lex.wordOfDay(date);
        if (!result) return sendError(res, 404, 'Word of the Day is not available.');
        return sendJson(res, 200, result);
      }

      if (route === 'slang') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        const offset = intParam(params.get('offset'), 0, 0, 100000000);
        const limit = intParam(params.get('limit'), 100, 1, 500);
        const result = typeof lex.slang === 'function'
          ? lex.slang(offset, limit)
          : { total: 0, items: [] };
        return sendJson(res, 200, result);
      }

      throw new ApiError(404, 'Unknown API route.');
    } catch (error) {
      if (error instanceof ApiError) {
        return sendError(res, error.status, error.message, error.extra, error.headers);
      }
      // Never send stack traces or local paths to the caller.
      console.error('Lexicon API error:', error && error.message ? error.message : error);
      if (!res.headersSent) return sendError(res, 500, 'Internal server error.');
      return res.end();
    }
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error('Lexicon API error:', error && error.message ? error.message : error);
      if (!res.headersSent) sendError(res, 500, 'Internal server error.');
      else res.end();
    });
  });
}

function startServer({
  port = Number(process.env.PORT) || 8787,
  host = process.env.HOST || '127.0.0.1',
  lexicon = null,
  lexiconPath,
  billing = null,
  freeMode,
  polarConfig = {},
} = {}) {
  const server = createServer({
    lexicon,
    lexiconPath,
    billing,
    ...(freeMode === undefined ? {} : { freeMode }),
    polarConfig,
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolve({ server, port: actualPort, host });
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8787;
  const host = process.env.HOST || '127.0.0.1';
  // Load the bundle before listening so the first request is fast.
  const lexicon = Lexicon.fromFile(process.env.LEXICON_DATA || DEFAULT_DATA);
  startServer({ port, host, lexicon }).then(({ port: actualPort }) => {
    console.log(`Lexicon API: http://${host}:${actualPort}/api/v1`);
    console.log(`Price: $${PRICE.amountUsd} for ${PRICE.requests} requests. Keys: Authorization: Bearer <key>.`);
    if (process.env.LEXICON_API_FREE === '1') console.log('LEXICON_API_FREE=1 is set: data routes are open without a key.');
  }).catch((error) => {
    console.error('Lexicon API could not start:', error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  createServer,
  startServer,
  statsPayload,
  relationsPayload,
  NAME,
  API_VERSION,
  PRICE,
};
