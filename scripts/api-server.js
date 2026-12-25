'use strict';

/**
 * Lexicon public HTTP API (v1).
 *
 * A standalone JSON API over the offline dictionary bundle. It is separate
 * from the desktop app bridge and gives other dictionary apps one simple way
 * to read words, definitions, relations, search results, and suggestions.
 *
 * Run:  node scripts/api-server.js        (PORT=8787 HOST=127.0.0.1 by default)
 */

const http = require('http');
const path = require('path');
const { Lexicon, localDateKey } = require('../src/lib/lexicon');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DATA = path.join(ROOT, 'data', 'lexicon.json');
const API_VERSION = 'v1';
const NAME = 'Lexicon Dictionary API';

function packageVersion() {
  try {
    return require('../package.json').version;
  } catch {
    return '0.0.0';
  }
}

const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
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
function createServer({ lexicon = null, lexiconPath = process.env.LEXICON_DATA || DEFAULT_DATA } = {}) {
  let engine = lexicon;
  function getLexicon() {
    if (!engine) engine = Lexicon.fromFile(lexiconPath);
    return engine;
  }

  function handle(req, res) {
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

    if (method !== 'GET' && method !== 'HEAD') {
      return sendError(res, 405, 'Method not allowed. Use GET.', {}, { Allow: 'GET, OPTIONS' });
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

      if (route === '' || route === 'health' || route === 'stats') {
        if (rest.length > 1) throw new ApiError(404, 'Unknown API route.');
        return sendJson(res, 200, statsPayload(lex));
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
      return sendError(res, 500, 'Internal server error.');
    }
  }

  return http.createServer(handle);
}

function startServer({ port = Number(process.env.PORT) || 8787, host = process.env.HOST || '127.0.0.1', lexicon = null, lexiconPath } = {}) {
  const server = createServer({ lexicon, lexiconPath });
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
  }).catch((error) => {
    console.error('Lexicon API could not start:', error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = { createServer, startServer, statsPayload, relationsPayload, NAME, API_VERSION };
