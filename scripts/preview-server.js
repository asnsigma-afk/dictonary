'use strict';

/**
 * Small local HTTP server used for browser preview and Playwright UI checks.
 * It exposes the same dictionary engine as the Electron app.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { Lexicon, localDateKey } = require('../src/lib/lexicon');
const { createHandlers, dispatch, methodForPath, queryArgs } = require('../src/shared/api');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const ASSETS = path.join(ROOT, 'assets');
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '127.0.0.1';

const lexicon = Lexicon.fromFile(path.join(ROOT, 'data', 'lexicon.json'));
const handlers = createHandlers(lexicon, localDateKey);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
}

function resolveUnder(base, relativePath) {
  const candidate = path.resolve(base, relativePath);
  return candidate.startsWith(base + path.sep) ? candidate : null;
}

function resolveStatic(pathname) {
  if (pathname === '/' || pathname === '/index.html') return path.join(SRC, 'index.html');
  if (pathname === '/styles.css') return path.join(SRC, 'styles.css');
  if (pathname.startsWith('/js/')) return resolveUnder(path.join(SRC, 'js'), pathname.slice('/js/'.length));
  if (pathname.startsWith('/shared/')) return resolveUnder(path.join(SRC, 'shared'), pathname.slice('/shared/'.length));
  if (pathname.startsWith('/assets/')) return resolveUnder(ASSETS, pathname.slice('/assets/'.length));
  return null;
}

const server = http.createServer((req, res) => {
  let url;
  let pathname;
  try {
    url = new URL(req.url, `http://${HOST}:${PORT}`);
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }

  if (pathname.startsWith('/api/')) {
    try {
      const method = methodForPath(pathname);
      if (!method) return sendJson(res, 404, { error: 'Unknown API route' });
      const result = dispatch(handlers, method, queryArgs(method, url.searchParams));
      return sendJson(res, 200, result);
    } catch (error) {
      return sendJson(res, 500, { error: error.message });
    }
  }

  const filePath = resolveStatic(pathname);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  return sendFile(res, filePath);
});

server.listen(PORT, HOST, () => {
  console.log(`Lexicon preview: http://127.0.0.1:${PORT}`);
});
