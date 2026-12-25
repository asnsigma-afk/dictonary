'use strict';

/**
 * Native Windows smoke test for the packaged Lexicon.exe.
 * Uses the Chromium DevTools Protocol directly, so it needs no extra packages.
 * Usage: node scripts/smoke-win.js [path-to-Lexicon.exe]
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { openCdpPage } = require('./lib/cdp');
const counts = require('./lib/counts');

const exePath = path.resolve(process.argv[2] || path.join('release', 'Lexicon', 'Lexicon.exe'));
const port = Number(process.env.LEXICON_SMOKE_PORT) || 9333;
const expectedCount = `${new Intl.NumberFormat('en-US').format(counts.wordCount)} words`;

if (process.platform !== 'win32' && !process.env.LEXICON_SMOKE_ALLOW_ANY) {
  console.error('This smoke test is for Windows. Set LEXICON_SMOKE_ALLOW_ANY=1 to try it elsewhere.');
  process.exit(2);
}
if (!fs.existsSync(exePath)) {
  console.error(`Missing executable: ${exePath}`);
  process.exit(2);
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
    const page = await openCdpPage(port, { timeoutMs: 45000 });
    cdp = page.cdp;
    const { evaluate, waitForApp, reload } = page;
    cdp.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(params.exceptionDetails && params.exceptionDetails.text ? params.exceptionDetails.text : 'exception');
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error') return;
      const text = (params.args || []).map((arg) => arg.value || arg.description || '').join(' ');
      if (text && !/Failed to load resource|net::ERR/.test(text)) pageErrors.push(`console: ${text}`);
    });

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

    const relations = await evaluate(`(async () => {
      const waitFor = async (fn, ms = 10000) => {
        const started = Date.now();
        while (Date.now() - started < ms) {
          const value = fn();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        throw new Error('Timed out while opening happy');
      };
      const input = document.querySelector('#search-input');
      input.focus();
      input.value = 'happy';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#search-form').requestSubmit();
      await waitFor(() => {
        const node = document.querySelector('.entry-word');
        return node && node.textContent.trim() === 'happy';
      });
      const panel = document.querySelector('.word-relations');
      const group = document.querySelector('.pos-group');
      return {
        panel: Boolean(panel),
        title: panel ? panel.querySelector('.relations-title').textContent.trim() : '',
        syn: [...document.querySelectorAll('.word-relations .rel-chip--syn')].map((node) => node.textContent.trim()),
        ant: [...document.querySelectorAll('.word-relations .rel-chip--ant')].map((node) => node.textContent.trim()),
        beforeGroups: Boolean(panel && group && (panel.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    })()`);

    const slangMode = await evaluate(`(async () => {
      const waitFor = async (fn, ms = 10000) => {
        const started = Date.now();
        while (Date.now() - started < ms) {
          const value = fn();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        throw new Error('Timed out while opening slang mode');
      };
      document.querySelector('.nav-item[data-route="slang"]').click();
      await waitFor(() => {
        const rows = [...document.querySelectorAll('.browse-row')];
        return state.route.name === 'slang' && state.slang.loaded && rows.length >= 250 ? rows : null;
      });
      const rows = [...document.querySelectorAll('.browse-row')];
      const find = (word) => rows.find((row) => {
        const node = row.querySelector('.browse-word');
        return node && node.textContent.trim() === word;
      });
      const idk = find('idk');
      const ayo = find('ayo');
      const item = {
        count: rows.length,
        idkPos: idk ? idk.querySelector('.browse-pos').textContent.trim() : '',
        idkDef: idk ? idk.querySelector('.browse-def').textContent.trim() : '',
        ayoPos: ayo ? ayo.querySelector('.browse-pos').textContent.trim() : '',
        ayoDef: ayo ? ayo.querySelector('.browse-def').textContent.trim() : '',
      };
      if (ayo) ayo.click();
      await waitFor(() => {
        const node = document.querySelector('.entry-word');
        return node && node.textContent.trim() === 'ayo' ? node : null;
      });
      item.opened = document.querySelector('.entry-word').textContent.trim();
      item.openedPos = document.querySelector('.pos-name').textContent.trim();
      return item;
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

    await reload();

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
      ['word count is complete', home.count === expectedCount],
      ['theme toggle is present', (home.theme === 'light' || home.theme === 'dark') && home.hasThemeToggle === true],
      ['synonyms and antonyms panel leads with curated words', relations.panel === true && relations.title === 'Synonyms & antonyms' && relations.beforeGroups === true && relations.syn.includes('glad') && relations.ant.includes('sad')],
      ['IPC bridge is exposed', home.bridge === 'function'],
      ['shared API exposes 8 methods', home.apiMethods.length === 8 && home.apiMethods.includes('slang')],
      ['slang and abbreviations mode lists idk and ayo', slangMode.count >= 250 && slangMode.idkPos === 'abbreviation' && /do not know/i.test(slangMode.idkDef) && slangMode.ayoPos === 'slang' && /greeting/i.test(slangMode.ayoDef) && slangMode.opened === 'ayo' && slangMode.openedPos === 'slang'],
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
    console.log(JSON.stringify({ home, search, missing, relations, slangMode, theme, persisted, pageErrors }, null, 2));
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
