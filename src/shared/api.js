'use strict';

/**
 * One definition of the dictionary API for every runtime:
 * - Electron main process (IPC)
 * - Preview HTTP server
 * - Renderer fetch fallback (preview)
 *
 * Methods take positional arguments. The HTTP transport maps query-string
 * names to the same positional arguments, so no route table is duplicated.
 */

(function exposeLexiconApi(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LexiconAPI = factory();
  }
})(typeof self !== 'undefined' ? self : this, function buildLexiconApi() {
  const METHODS = Object.freeze({
    boot: Object.freeze({ path: '/api/boot', params: [], query: [] }),
    suggest: Object.freeze({
      path: '/api/suggest',
      params: ['query', 'limit'],
      query: [['q', 'query', ''], ['limit', 'limit', 8]],
    }),
    lookup: Object.freeze({
      path: '/api/lookup',
      params: ['query'],
      query: [['q', 'query', '']],
    }),
    search: Object.freeze({
      path: '/api/search',
      params: ['query', 'offset', 'limit'],
      query: [['q', 'query', ''], ['offset', 'offset', 0], ['limit', 'limit', 60]],
    }),
    browse: Object.freeze({
      path: '/api/browse',
      params: ['letter', 'offset', 'limit'],
      query: [['letter', 'letter', 'a'], ['offset', 'offset', 0], ['limit', 'limit', 60]],
    }),
    random: Object.freeze({
      path: '/api/random',
      params: ['excludeKey'],
      query: [['exclude', 'excludeKey', null]],
    }),
    wotd: Object.freeze({
      path: '/api/wotd',
      params: ['date'],
      query: [['date', 'date', '']],
    }),
    slang: Object.freeze({
      path: '/api/slang',
      params: ['offset', 'limit'],
      query: [['offset', 'offset', 0], ['limit', 'limit', 500]],
    }),
  });

  const isDateKey = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };

  function createHandlers(lexicon, today) {
    return {
      boot: () => lexicon.boot(today()),
      suggest: (query, limit) => lexicon.suggest(query || '', limit ?? 8),
      lookup: (query) => lexicon.lookup(query || ''),
      search: (query, offset, limit) => lexicon.search(query || '', offset ?? 0, limit ?? 60),
      browse: (letter, offset, limit) => lexicon.browse(letter || 'a', offset ?? 0, limit ?? 60),
      random: (excludeKey) => lexicon.random(typeof excludeKey === 'string' && excludeKey ? excludeKey : null),
      wotd: (date) => lexicon.wordOfDay(isDateKey(date) ? date : today()),
      slang: (offset, limit) => lexicon.slang(offset ?? 0, limit ?? 500),
    };
  }

  function dispatch(handlers, method, args) {
    if (!Object.prototype.hasOwnProperty.call(METHODS, method)) {
      throw new Error(`Unknown API method: ${method}`);
    }
    return handlers[method](...(Array.isArray(args) ? args : []));
  }

  function methodForPath(pathname) {
    for (const name of Object.keys(METHODS)) {
      if (METHODS[name].path === pathname) return name;
    }
    return null;
  }

  function queryArgs(method, searchParams) {
    const descriptor = METHODS[method];
    if (!descriptor) throw new Error(`Unknown API method: ${method}`);
    const values = {};
    for (const [key, param, fallback] of descriptor.query) {
      const raw = searchParams.get(key);
      values[param] = raw === null || raw === '' ? fallback : raw;
    }
    return descriptor.params.map((param) => values[param]);
  }

  function httpPath(method, args = []) {
    const descriptor = METHODS[method];
    if (!descriptor) throw new Error(`Unknown API method: ${method}`);
    const query = [];
    for (const [key, param, fallback] of descriptor.query) {
      const index = descriptor.params.indexOf(param);
      const value = args[index];
      if (value === undefined || value === null || value === '') continue;
      query.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    }
    return query.length ? `${descriptor.path}?${query.join('&')}` : descriptor.path;
  }

  function createHttpClient(fetchJson) {
    const client = {};
    for (const name of Object.keys(METHODS)) {
      client[name] = (...args) => fetchJson(httpPath(name, args));
    }
    return client;
  }

  return { METHODS, createHandlers, dispatch, methodForPath, queryArgs, httpPath, createHttpClient };
});
