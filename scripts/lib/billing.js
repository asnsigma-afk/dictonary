'use strict';

/**
 * Billing storage and helpers for the Lexicon public API.
 *
 * Lexicon sells prepaid API request packs: 100 requests for $1 (USD). Card
 * details are never sent to or stored by Lexicon. Polar hosts the checkout
 * page, checks the card, collects the payment, and sends a signed webhook
 * when the order is paid. The seller payout destination is set in the Polar
 * dashboard, not in this file.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_REQUESTS = 100;
const DEFAULT_AMOUNT_USD = 1;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  if (!left.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function emptyData() {
  return { version: 1, keys: {}, checkouts: {}, orders: {} };
}

function normalizeData(parsed) {
  return {
    version: 1,
    keys: parsed && parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : {},
    checkouts: parsed && parsed.checkouts && typeof parsed.checkouts === 'object' ? parsed.checkouts : {},
    orders: parsed && parsed.orders && typeof parsed.orders === 'object' ? parsed.orders : {},
  };
}

class BillingStore {
  constructor({ file = null, now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    this.data = emptyData();
    this.load();
  }

  load() {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      this.data = normalizeData(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch {
      // Keep the previous in-memory state when the file is unreadable.
      this.data = emptyData();
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  /** Create a new API key with a prepaid request balance. */
  issueKey({ requests = DEFAULT_REQUESTS, email = '', orderId = '', source = 'purchase', now } = {}) {
    const count = Number.isInteger(Number(requests)) && Number(requests) > 0 ? Number(requests) : DEFAULT_REQUESTS;
    const apiKey = `lx_${crypto.randomBytes(24).toString('base64url')}`;
    const hash = sha256(apiKey);
    const createdAt = new Date(now ?? this.now()).toISOString();
    const record = {
      prefix: apiKey.slice(0, 10),
      email: typeof email === 'string' ? email.slice(0, 200) : '',
      orderId: String(orderId || ''),
      source,
      requests: count,
      credits: count,
      createdAt,
    };
    this.data.keys[hash] = record;
    this.save();
    return { apiKey, record, hash };
  }

  /** Find a key record by the raw API key. Only the hash is stored. */
  authenticate(apiKey) {
    if (typeof apiKey !== 'string' || !/^lx_[A-Za-z0-9_-]{16,}$/.test(apiKey)) return null;
    return this.data.keys[sha256(apiKey)] || null;
  }

  /** Consume one request from a key. */
  consume(apiKey) {
    if (typeof apiKey !== 'string' || !apiKey) return { ok: false, reason: 'invalid_key' };
    const hash = sha256(apiKey);
    const record = this.data.keys[hash];
    if (!record) return { ok: false, reason: 'invalid_key' };
    if (!Number.isFinite(record.credits) || record.credits <= 0) {
      return { ok: false, reason: 'insufficient_credits', remaining: 0, record };
    }
    record.credits -= 1;
    record.lastUsedAt = new Date(this.now()).toISOString();
    this.save();
    return { ok: true, remaining: record.credits, record };
  }

  /** Store a pending checkout until the paid webhook creates the key. */
  createCheckout({ id, ref = '', requests = DEFAULT_REQUESTS, amountUsd = DEFAULT_AMOUNT_USD, email = '', url = '' }) {
    const stamp = new Date(this.now()).toISOString();
    const record = {
      id: String(id),
      ref: String(ref || ''),
      status: 'pending',
      requests,
      amountUsd,
      email: typeof email === 'string' ? email.slice(0, 200) : '',
      url: String(url || ''),
      createdAt: stamp,
      paidAt: null,
      claimed: false,
      apiKey: null,
      keyHash: null,
    };
    this.data.checkouts[String(id)] = record;
    this.save();
    return record;
  }

  checkout(id) {
    return this.data.checkouts[String(id)] || null;
  }

  findCheckoutByRef(ref) {
    if (!ref) return null;
    return Object.values(this.data.checkouts).find((item) => item && item.ref === String(ref)) || null;
  }

  /** Return the API key once after payment, then remove the raw key copy. */
  claim(id) {
    const record = this.checkout(id);
    if (!record) return { status: 'unknown' };
    if (record.status !== 'paid') {
      return { status: record.status, requests: record.requests, amountUsd: record.amountUsd };
    }
    if (!record.claimed && record.apiKey) {
      const apiKey = record.apiKey;
      record.apiKey = null;
      record.claimed = true;
      record.claimedAt = new Date(this.now()).toISOString();
      this.save();
      return { status: 'paid', apiKey, requests: record.requests, amountUsd: record.amountUsd, claimedNow: true };
    }
    return { status: 'paid', claimed: true, requests: record.requests, amountUsd: record.amountUsd };
  }

  /**
   * Fulfil a paid order. Duplicate webhooks for the same order return the
   * earlier result and do not issue extra keys or credits.
   */
  fulfillOrder({ orderId, checkoutId = '', checkoutRef = '', email = '', requests = null, metadata = {} }) {
    const oid = String(orderId || '').trim();
    if (oid && this.data.orders[oid]) return { duplicate: true, ...this.data.orders[oid] };

    let checkout = checkoutId ? this.checkout(checkoutId) : null;
    if (!checkout && checkoutRef) checkout = this.findCheckoutByRef(checkoutRef);
    const metaRequests = Number(metadata && metadata.lexicon_requests);
    const wanted = Number(requests) > 0
      ? Number(requests)
      : (Number.isInteger(metaRequests) && metaRequests > 0 ? metaRequests : (checkout ? checkout.requests : DEFAULT_REQUESTS));

    const issued = this.issueKey({
      requests: wanted,
      email: email || (checkout && checkout.email) || '',
      orderId: oid,
    });
    const summary = {
      keyHash: issued.hash,
      prefix: issued.record.prefix,
      requests: wanted,
      orderId: oid,
      checkoutId: checkout ? checkout.id : (checkoutId ? String(checkoutId) : ''),
      issuedAt: issued.record.createdAt,
    };
    if (checkout) {
      checkout.status = 'paid';
      checkout.apiKey = issued.apiKey;
      checkout.keyHash = issued.hash;
      checkout.paidAt = issued.record.createdAt;
      checkout.email = email || checkout.email || '';
      checkout.orderId = oid;
    }
    if (oid) this.data.orders[oid] = summary;
    this.save();
    return { duplicate: false, keyHash: issued.hash, prefix: issued.record.prefix, requests: wanted };
  }
}

function readHeader(headers, name) {
  if (!headers) return '';
  const wanted = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) {
      const value = headers[key];
      return Array.isArray(value) ? String(value[0] || '') : String(value || '');
    }
  }
  return '';
}

/**
 * Verify a Polar webhook request. Supports Standard Webhooks signatures
 * (v1,<base64 HMAC-SHA256>) and the older Polar HMAC scheme.
 */
function verifyWebhookSignature({ rawBody, headers, secret, toleranceSec = 300, now = Date.now() }) {
  if (!secret) return false;
  const id = readHeader(headers, 'webhook-id');
  const timestamp = readHeader(headers, 'webhook-timestamp');
  const signatureHeader = readHeader(headers, 'webhook-signature');
  if (!id || !timestamp || !signatureHeader) return false;
  const timestampNum = Number(timestamp);
  if (!Number.isFinite(timestampNum)) return false;
  if (Math.abs(Math.floor(now / 1000) - timestampNum) > toleranceSec) return false;

  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody ?? '');
  const signed = `${id}.${timestamp}.${payload}`;
  const keys = [];
  if (String(secret).startsWith('whsec_')) {
    const encoded = String(secret).slice('whsec_'.length);
    try { keys.push(Buffer.from(encoded, 'base64')); } catch { /* try raw below */ }
  }
  keys.push(Buffer.from(String(secret), 'utf8'));
  const expected = keys
    .filter((key) => key.length > 0)
    .map((key) => crypto.createHmac('sha256', key).update(signed).digest('base64'));
  if (!expected.length) return false;

  for (const part of signatureHeader.split(/\s+/)) {
    const comma = part.indexOf(',');
    if (comma <= 0) continue;
    const version = part.slice(0, comma);
    const signature = part.slice(comma + 1);
    if (version !== 'v1') continue;
    for (const want of expected) {
      if (safeEqual(signature, want)) return true;
    }
  }
  return false;
}

/** Small Polar API client for one-time checkout sessions. */
function createPolarClient({
  accessToken = '',
  productId = '',
  apiBase = 'https://api.polar.sh',
  apiVersion = '2026-10',
  publicUrl = 'http://127.0.0.1:8787',
  fetchImpl = globalThis.fetch,
} = {}) {
  const configured = Boolean(accessToken && productId);
  const base = String(apiBase || 'https://api.polar.sh').replace(/\/+$/, '');
  const origin = String(publicUrl || 'http://127.0.0.1:8787').replace(/\/+$/, '');

  async function createCheckout({ email = '', checkoutRef = '', requests = DEFAULT_REQUESTS, amountUsd = DEFAULT_AMOUNT_USD } = {}) {
    if (!configured) {
      const error = new Error('Checkout is not configured. Set POLAR_ACCESS_TOKEN and POLAR_PRODUCT_ID.');
      error.code = 'checkout_unavailable';
      throw error;
    }
    const body = {
      products: [productId],
      success_url: `${origin}/api/v1/checkout/{CHECKOUT_ID}`,
      metadata: {
        lexicon_kind: 'api_requests',
        lexicon_requests: String(requests),
        lexicon_amount_usd: String(amountUsd),
        lexicon_ref: String(checkoutRef || ''),
      },
    };
    if (email) body.customer_email = email;
    const response = await fetchImpl(`${base}/v1/checkouts/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Polar-Version': apiVersion,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = new Error(`Polar checkout failed (${response.status}).`);
      error.code = 'polar_error';
      throw error;
    }
    const data = await response.json();
    if (!data || !data.id || !data.url) {
      const error = new Error('Polar checkout response was incomplete.');
      error.code = 'polar_error';
      throw error;
    }
    return { id: String(data.id), url: String(data.url) };
  }

  return { configured, createCheckout };
}

module.exports = {
  BillingStore,
  createPolarClient,
  verifyWebhookSignature,
  sha256,
  DEFAULT_REQUESTS,
  DEFAULT_AMOUNT_USD,
};
