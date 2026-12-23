'use strict';

/**
 * Native Windows smoke test for the packaged Lexicon.exe.
 * Uses the Chromium DevTools Protocol directly, so it needs no extra packages.
 * Usage: node scripts/smoke-win.js [path-to-Lexicon.exe]
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const exePath = path.resolve(process.argv[2] || path.join('release', 'Lexicon', 'Lexicon.exe'));
const port = Number(process.env.LEXICON_SMOKE_PORT) || 9333;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (process.platform !== 'win32' && !process.env.LEXICON_SMOKE_ALLOW_ANY) {
  console.error('This smoke test is for Windows. Set LEXICON_SMOKE_ALLOW_ANY=1 to try it elsewhere.');
  process.exit(2);
}
if (!fs.existsSync(exePath)) {
  console.error(`Missing executable: ${exePath}`);
  process.exit(2);
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let nextId = 0;
    const pending = new Map();
    const listeners = new Map();
    const timer = setTimeout(() => reject(new Error('DevTools connection timed out')), 10000);

    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        send(method, params = {}) {
          const id = ++nextId;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        on(method, handler) {
          if (!listeners.has(method)) listeners.set(method, []);
          listeners.get(method).push(handler);
        },
        close() {
          try { socket.close(); } catch { /* ignore */ }
        },
      });
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('Could not connect to the DevTools socket'));
    });
    socket.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.id && pending.has(message.id)) {
        const { res, rej } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) rej(new Error(message.error.message || 'DevTools error'));
        else res(message.result);
      } else if (message.method && listeners.has(message.method)) {
        for (const handler of listeners.get(message.method)) handler(message.params);
      }
    });
  });
}

async function findPageTarget() {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((item) => item.type === 'page' && /index\.html/i.test(item.url));
        if (page && page.webSocketDebuggerUrl) return page;
      }
    } catch { /* app is still starting */ }
    await sleep(400);
  }
  throw new Error('The Lexicon window did not open a DevTools page in time.');
}

async function main() {
  const child = spawn(exePath, [
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-first-run',
  ], { stdio: 'ignore' });

  let cdp = null;
  const pageErrors = [];
  try {
    const target = await findPageTarget();
    cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    cdp.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(params.exceptionDetails && params.exceptionDetails.text ? params.exceptionDetails.text : 'exception');
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error') return;
      const text = (params.args || []).map((arg) => arg.value || arg.description || '').join(' ');
      if (text && !/Failed to load resource|net::ERR/.test(text)) pageErrors.push(`console: ${text}`);
    });

    async function evaluate(expression) {
      const result = await cdp.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        const detail = result.exceptionDetails.exception && result.exceptionDetails.exception.description
          ? result.exceptionDetails.exception.description
          : result.exceptionDetails.text;
        throw new Error(`Evaluation failed: ${detail}`);
      }
      return result.result.value;
    }

    async function waitForApp() {
      const deadline = Date.now() + 30000;
      let lastError = null;
      while (Date.now() < deadline) {
        try {
          const ready = await evaluate(`(async () => {
            const deadline = Date.now() + 2000;
            while (Date.now() < deadline) {
              if (document.querySelector('.hero-word')) return true;
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
            return false;
          })()`);
          if (ready) return;
        } catch (error) {
          lastError = error;
        }
        await sleep(300);
      }
      throw lastError || new Error('The app did not render its home view.');
    }

    await waitForApp();

    const home = await evaluate(`(async () => {
      await document.fonts.ready;
      return {
        title: document.title,
        hero: document.querySelector('.hero-word').textContent.trim(),
        count: document.querySelector('#sidebar-count').textContent.trim(),
        theme: document.documentElement.getAttribute('data-theme'),
        hasThemeToggle: Boolean(document.querySelector('#theme-toggle')),
        bridge: typeof (window.lexicon && window.lexicon.call),
        apiMethods: Object.keys((window.LexiconAPI && window.LexiconAPI.METHODS) || {}).sort(),
        width: window.innerWidth,
      };
    })()`);

    const search = await evaluate(`(async () => {
      const waitFor = async (fn, ms = 10000) => {
        const started = Date.now();
        while (Date.now() - started < ms) {
          const value = fn();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        throw new Error('Timed out while searching');
      };
      const input = document.querySelector('#search-input');
      input.focus();
      input.value = 'perfum';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const suggestion = await waitFor(() => {
        const first = document.querySelector('.suggestion .suggestion-word');
        return first ? first.textContent.trim() : null;
      });
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      input.value = 'criminal';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#search-form').requestSubmit();
      const word = await waitFor(() => {
        const node = document.querySelector('.entry-word');
        return node && node.textContent.trim() === 'criminal' ? node.textContent.trim() : null;
      });
      const definition = document.querySelector('.definition') ? document.querySelector('.definition').textContent.trim() : '';
      const example = document.querySelector('.example') ? document.querySelector('.example').textContent.trim() : '';
      document.querySelector('[data-action="favorite"]').click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const saved = JSON.parse(localStorage.getItem('lexicon.favorites.v1') || '[]');
      return {
        suggestion,
        word,
        definition,
        example,
        savedOnDisk: saved.some((item) => item.key === 'criminal'),
        hasOnlineButton: Boolean(document.querySelector('#online-toggle')),
        hasOnlineDialog: Boolean(document.querySelector('#online-dialog')),
      };
    })()`);

    const missing = await evaluate(`(async () => {
      const waitFor = async (fn, ms = 10000) => {
        const started = Date.now();
        while (Date.now() - started < ms) {
          const value = fn();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        throw new Error('Timed out while searching for a missing word');
      };
      const input = document.querySelector('#search-input');
      input.focus();
      input.value = 'skibidi';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#search-form').requestSubmit();
      const title = await waitFor(() => {
        const node = document.querySelector('.empty-title');
        return node && /No words found/.test(node.textContent) ? node.textContent.trim() : null;
      });
      return {
        title,
        onlineButton: Boolean(document.querySelector('[data-action="lookup-online"]')),
        onlineNote: Boolean(document.querySelector('.empty-online-note')),
        lookupStatus: state.onlineLookup ? state.onlineLookup.status : 'unknown',
      };
    })()`);

    const theme = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const btn = document.querySelector('#theme-toggle');
      const root = document.documentElement;
      if (!btn) return { ok: false };
      const before = root.getAttribute('data-theme');
      btn.click();
      await sleep(250);
      const toggledTo = root.getAttribute('data-theme');
      const toggled = before !== toggledTo && (toggledTo === 'dark' || toggledTo === 'light');
      if (root.getAttribute('data-theme') !== 'dark') {
        btn.click();
        await sleep(250);
      }
      const meta = document.querySelector('meta[name="theme-color"]');
      return {
        ok: true,
        before,
        toggled,
        toggledTo,
        after: root.getAttribute('data-theme'),
        stored: localStorage.getItem('lexicon.theme.v1'),
        pressed: btn.getAttribute('aria-pressed'),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        meta: meta ? meta.getAttribute('content') : '',
      };
    })()`);

    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    await waitForApp();

    const persisted = await evaluate(`(async () => {
      const waitFor = async (fn, ms = 8000) => {
        const started = Date.now();
        while (Date.now() - started < ms) {
          const value = fn();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        throw new Error('Timed out after reload');
      };
      document.querySelector('.nav-item[data-route="saved"]').click();
      const word = await waitFor(() => {
        const node = document.querySelector('.library-word');
        return node ? node.textContent.trim() : null;
      });
      const toggle = document.querySelector('#theme-toggle');
      return {
        savedWord: word,
        badge: document.querySelector('#saved-badge').textContent.trim(),
        hasSettingsLink: Boolean(document.querySelector('.sidebar-link')),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        hero: Boolean(document.querySelector('.hero-word')),
        theme: document.documentElement.getAttribute('data-theme'),
        themeStored: localStorage.getItem('lexicon.theme.v1'),
        themePressed: toggle ? toggle.getAttribute('aria-pressed') : null,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    })()`);

    const checks = [
      ['window opens and title is set', /Lexicon/.test(home.title)],
      ['hero word renders', home.hero.length > 0],
      ['word count is complete', home.count === '202,009 words'],
      ['theme toggle is present', (home.theme === 'light' || home.theme === 'dark') && home.hasThemeToggle === true],
      ['IPC bridge is exposed', home.bridge === 'function'],
      ['shared API exposes 7 methods', home.apiMethods.length === 7],
      ['prefix typo suggestion returns perfume first', search.suggestion === 'perfume'],
      ['search opens criminal', search.word === 'criminal'],
      ['first definition is shown', search.definition.length > 10],
      ['first example is shown', search.example.length > 10],
      ['save writes to localStorage', search.savedOnDisk === true],
      ['online extras stay opt-in', search.hasOnlineButton === true && search.hasOnlineDialog === true],
      ['missing word offers opt-in online lookup', missing.title === 'No words found' && missing.onlineButton === true && missing.onlineNote === true && missing.lookupStatus === 'idle'],
      ['theme toggle switches theme', theme.ok === true && theme.toggled === true],
      ['dark theme applies dark surface', theme.after === 'dark' && theme.stored === 'dark' && theme.pressed === 'true' && theme.bodyBg === 'rgb(15, 23, 19)' && theme.meta === '#0f1713'],
      ['saved word persists after reload', persisted.savedWord === 'criminal'],
      ['saved badge shows 1', persisted.badge === '1'],
      ['settings link is present', persisted.hasSettingsLink === true],
      ['theme persists after reload', persisted.theme === 'dark' && persisted.themeStored === 'dark' && persisted.themePressed === 'true' && persisted.bodyBg === 'rgb(15, 23, 19)'],
      ['no horizontal overflow', persisted.overflow === false],
      ['no page errors', pageErrors.length === 0],
    ];

    let failed = 0;
    for (const [name, pass] of checks) {
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`);
      if (!pass) failed += 1;
    }
    console.log(JSON.stringify({ home, search, missing, theme, persisted, pageErrors }, null, 2));
    console.log(failed === 0 ? 'Windows smoke test passed.' : `Windows smoke test failed: ${failed} problem(s).`);
    process.exitCode = failed === 0 ? 0 : 1;
  } finally {
    if (cdp) cdp.close();
    try { child.kill(); } catch { /* ignore */ }
  }
}

main().catch((error) => {
  console.error('Windows smoke test error:', error && error.message ? error.message : error);
  process.exit(1);
});
