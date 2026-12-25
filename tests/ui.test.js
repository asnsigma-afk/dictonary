'use strict';

/**
 * Permanent UI regression tests for Lexicon.
 * Launches Electron with a temporary profile and drives it through the
 * Chromium DevTools Protocol. No extra packages are needed.
 *
 * Run with: npm run test:ui
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openCdpPage, sleep } = require('../scripts/lib/cdp');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'lexicon.json');
const electronPath = require('electron');

if (!fs.existsSync(DATA_FILE)) {
  throw new Error('data/lexicon.json is missing. Run `npm run build:data` first.');
}
const meta = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).meta;
const expectedCount = `${new Intl.NumberFormat('en-US').format(meta.wordCount)} words`;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function launchApp(port, userDataDir) {
  const args = [
    ROOT,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
  ];
  if (process.platform === 'linux') {
    args.push('--ozone-platform=headless', '--no-sandbox');
  }
  const child = spawn(electronPath, args, { stdio: 'ignore' });
  let page;
  try {
    page = await openCdpPage(port, { timeoutMs: 45000 });
  } catch (error) {
    try { child.kill(); } catch { /* ignore */ }
    throw error;
  }
  const { cdp, evaluate, waitFor, waitForApp, reload } = page;

  const pageErrors = [];
  cdp.on('Runtime.exceptionThrown', (params) => {
    pageErrors.push(params.exceptionDetails && params.exceptionDetails.text ? params.exceptionDetails.text : 'exception');
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error') return;
    const text = (params.args || []).map((arg) => arg.value || arg.description || '').join(' ');
    if (text && !/Failed to load resource|net::ERR/.test(text)) pageErrors.push(`console: ${text}`);
  });

  async function close() {
    cdp.close();
    try { child.kill(); } catch { /* ignore */ }
    await sleep(300);
  }

  return { cdp, evaluate, waitFor, waitForApp, reload, pageErrors, close };
}

test('UI regression: theme, synonyms/antonyms, and online lookup states', { timeout: 120000 }, async (t) => {
  const port = await freePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexicon-test-'));
  let app = null;

  try {
    app = await launchApp(port, userDataDir);
    await app.waitForApp();

    const searchFor = async (word) => {
      await app.evaluate(`(() => {
        const input = document.querySelector('#search-input');
        input.focus();
        input.value = ${JSON.stringify(word)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#search-form').requestSubmit();
        return true;
      })()`);
    };

    const openEntry = async (word) => {
      await searchFor(word);
      await app.waitFor(`(() => {
        const node = document.querySelector('.entry-word');
        return node && node.textContent.trim() === ${JSON.stringify(word)};
      })()`, `entry ${word}`);
    };

    await t.test('app boots with the full word count', async () => {
      const home = await app.evaluate(`({
        title: document.title,
        count: document.querySelector('#sidebar-count').textContent.trim(),
        toggle: Boolean(document.querySelector('#theme-toggle')),
        bridge: typeof (window.lexicon && window.lexicon.call),
      })`);
      assert.match(home.title, /Lexicon/);
      assert.equal(home.count, expectedCount);
      assert.equal(home.toggle, true);
      assert.equal(home.bridge, 'function');
    });

    await t.test('theme toggle switches, saves, and restores the saved choice', async () => {
      await app.evaluate(`localStorage.clear()`);
      await app.cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: 'light' }],
      });
      await app.reload();
      const systemLight = await app.evaluate(`({
        theme: document.documentElement.getAttribute('data-theme'),
        pressed: document.querySelector('#theme-toggle').getAttribute('aria-pressed'),
        stored: localStorage.getItem('lexicon.theme.v1'),
        meta: document.querySelector('meta[name="theme-color"]').getAttribute('content'),
        bg: getComputedStyle(document.body).backgroundColor,
      })`);
      assert.equal(systemLight.theme, 'light', 'first start should follow a light system theme');
      assert.equal(systemLight.pressed, 'false');
      assert.equal(systemLight.stored, null);
      assert.equal(systemLight.meta, '#12382f');
      assert.equal(systemLight.bg, 'rgb(246, 241, 231)');

      await app.cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: 'dark' }],
      });
      await app.reload();

      const systemDark = await app.evaluate(`({
        theme: document.documentElement.getAttribute('data-theme'),
        pressed: document.querySelector('#theme-toggle').getAttribute('aria-pressed'),
        stored: localStorage.getItem('lexicon.theme.v1'),
        meta: document.querySelector('meta[name="theme-color"]').getAttribute('content'),
        bg: getComputedStyle(document.body).backgroundColor,
      })`);
      assert.equal(systemDark.theme, 'dark', 'first start should follow a dark system theme');
      assert.equal(systemDark.pressed, 'true');
      assert.equal(systemDark.stored, null);
      assert.equal(systemDark.meta, '#0f1713');
      assert.equal(systemDark.bg, 'rgb(15, 23, 19)');

      const toggledLight = await app.evaluate(`(async () => {
        document.querySelector('#theme-toggle').click();
        await new Promise((resolve) => setTimeout(resolve, 200));
        return {
          theme: document.documentElement.getAttribute('data-theme'),
          pressed: document.querySelector('#theme-toggle').getAttribute('aria-pressed'),
          stored: localStorage.getItem('lexicon.theme.v1'),
          meta: document.querySelector('meta[name="theme-color"]').getAttribute('content'),
          bg: getComputedStyle(document.body).backgroundColor,
        };
      })()`);
      assert.equal(toggledLight.theme, 'light');
      assert.equal(toggledLight.pressed, 'false');
      assert.equal(toggledLight.stored, 'light');
      assert.equal(toggledLight.meta, '#12382f');
      assert.equal(toggledLight.bg, 'rgb(246, 241, 231)');

      await app.reload();
      const lightWins = await app.evaluate(`({
        theme: document.documentElement.getAttribute('data-theme'),
        stored: localStorage.getItem('lexicon.theme.v1'),
        pressed: document.querySelector('#theme-toggle').getAttribute('aria-pressed'),
      })`);
      assert.equal(lightWins.theme, 'light', 'saved light theme must beat a dark system theme');
      assert.equal(lightWins.stored, 'light');
      assert.equal(lightWins.pressed, 'false');

      await app.evaluate(`document.querySelector('#theme-toggle').click()`);
      await app.cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: 'light' }],
      });
      await app.reload();
      const darkWins = await app.evaluate(`({
        theme: document.documentElement.getAttribute('data-theme'),
        stored: localStorage.getItem('lexicon.theme.v1'),
        pressed: document.querySelector('#theme-toggle').getAttribute('aria-pressed'),
        meta: document.querySelector('meta[name="theme-color"]').getAttribute('content'),
        bg: getComputedStyle(document.body).backgroundColor,
      })`);
      assert.equal(darkWins.theme, 'dark', 'saved dark theme must beat a light system theme');
      assert.equal(darkWins.stored, 'dark');
      assert.equal(darkWins.pressed, 'true');
      assert.equal(darkWins.meta, '#0f1713');
      assert.equal(darkWins.bg, 'rgb(15, 23, 19)');
    });

    await t.test('entry shows a stand-out synonyms and antonyms panel that navigates', async () => {
      await openEntry('happy');
      const panel = await app.evaluate(`(() => {
        const root = document.querySelector('.word-relations');
        if (!root) return null;
        const syn = [...root.querySelectorAll('.rel-chip--syn')].map((node) => node.textContent.trim());
        const ant = [...root.querySelectorAll('.rel-chip--ant')].map((node) => node.textContent.trim());
        const rect = root.getBoundingClientRect();
        return {
          title: root.querySelector('.relations-title').textContent.trim(),
          labels: [...root.querySelectorAll('.relations-label span')].map((node) => node.textContent.trim()),
          syn,
          ant,
          visible: rect.width > 0 && rect.height > 0,
          beforeGroups: Boolean(root.compareDocumentPosition(document.querySelector('.pos-group')) & Node.DOCUMENT_POSITION_FOLLOWING),
        };
      })()`);
      assert.ok(panel, 'word-relations panel is missing');
      assert.equal(panel.title, 'Synonyms & antonyms');
      assert.deepEqual(panel.labels, ['Synonyms', 'Antonyms']);
      assert.ok(panel.visible, 'word-relations panel is not visible');
      assert.ok(panel.beforeGroups, 'word-relations panel should show before the sense groups');
      for (const word of ['glad', 'cheerful', 'joyful', 'delighted']) assert.ok(panel.syn.includes(word), `missing synonym chip: ${word}`);
      for (const word of ['sad', 'unhappy', 'miserable']) assert.ok(panel.ant.includes(word), `missing antonym chip: ${word}`);

      await app.evaluate(`(() => {
        const chip = [...document.querySelectorAll('.rel-chip--ant')].find((node) => node.textContent.trim() === 'sad');
        chip.click();
        return true;
      })()`);
      await app.waitFor(`document.querySelector('.entry-word') && document.querySelector('.entry-word').textContent.trim() === 'sad'`, 'sad entry');

      await openEntry('good');
      const good = await app.evaluate(`({
        syn: [...document.querySelectorAll('.word-relations .rel-chip--syn')].map((node) => node.textContent.trim()),
        ant: [...document.querySelectorAll('.word-relations .rel-chip--ant')].map((node) => node.textContent.trim()),
        railHasSyn: [...document.querySelectorAll('.entry-rail .rail-label')].some((node) => /synonyms/i.test(node.textContent)),
      })`);
      for (const word of ['great', 'fine', 'excellent']) assert.ok(good.syn.includes(word), `good missing synonym: ${word}`);
      for (const word of ['bad', 'poor', 'evil']) assert.ok(good.ant.includes(word), `good missing antonym: ${word}`);
      assert.equal(good.railHasSyn, false, 'the rail should not repeat the synonyms panel');

      await openEntry('ghostlighting');
      const noRelations = await app.evaluate(`({
        hasPanel: Boolean(document.querySelector('.word-relations')),
        hasTags: Boolean(document.querySelector('.tag-row')),
      })`);
      assert.equal(noRelations.hasPanel, false, 'an entry with no relations should not show the panel');
      assert.equal(noRelations.hasTags, false, 'an entry with no relations should not show sense tags');

      await openEntry('soft launch');
      const curated = await app.evaluate(`({
        syn: [...document.querySelectorAll('.word-relations .rel-chip--syn')].map((node) => node.textContent.trim()),
        ant: [...document.querySelectorAll('.word-relations .rel-chip--ant')].map((node) => node.textContent.trim()),
        senseAnt: [...document.querySelectorAll('.tag-row .chip--ant')].map((node) => node.textContent.trim()),
      })`);
      assert.deepEqual(curated.syn, ['preview']);
      assert.deepEqual(curated.ant, ['hard launch']);
      assert.ok(curated.senseAnt.includes('hard launch'), 'curated sense antonym missing');

      await app.evaluate(`(() => {
        const chip = [...document.querySelectorAll('.word-relations .rel-chip--ant')].find((node) => node.textContent.trim() === 'hard launch');
        chip.click();
        return true;
      })()`);
      await app.waitFor(`document.querySelector('.entry-word') && document.querySelector('.entry-word').textContent.trim() === 'hard launch'`, 'hard launch entry');

      await openEntry('downvote');
      const round2 = await app.evaluate(`({
        syn: [...document.querySelectorAll('.word-relations .rel-chip--syn')].map((node) => node.textContent.trim()),
        ant: [...document.querySelectorAll('.word-relations .rel-chip--ant')].map((node) => node.textContent.trim()),
      })`);
      for (const word of ['dislike', 'disapprove', 'object']) assert.ok(round2.syn.includes(word), `downvote missing synonym: ${word}`);
      for (const word of ['upvote', 'approve', 'support']) assert.ok(round2.ant.includes(word), `downvote missing antonym: ${word}`);
    });

    await t.test('slang and abbreviations mode lists entries and opens them', async () => {
      await app.evaluate(`document.querySelector('.nav-item[data-route="slang"]').click()`);
      await app.waitFor(`(() => {
        const rows = [...document.querySelectorAll('.browse-row')];
        return state.route.name === 'slang' && state.slang.loaded && rows.length >= 250 ? rows : null;
      })()`, 'slang list');
      const measureTabs = `[...document.querySelectorAll('[data-slang-filter]')].map((node) => {
        const rect = node.getBoundingClientRect();
        const parent = node.parentElement.getBoundingClientRect();
        return {
          text: node.textContent.trim(),
          fitsWidth: node.scrollWidth <= node.clientWidth + 1,
          fitsHeight: node.scrollHeight <= node.clientHeight + 1,
          insideRow: rect.left >= parent.left - 1 && rect.right <= parent.right + 1,
          insideView: rect.left >= 0 && rect.right <= window.innerWidth + 1,
        };
      })`;
      const list = await app.evaluate(`(() => {
        const rows = [...document.querySelectorAll('.browse-row')];
        const find = (word) => rows.find((row) => {
          const node = row.querySelector('.browse-word');
          return node && node.textContent.trim() === word;
        });
        const idk = find('idk');
        const ayo = find('ayo');
        return {
          count: rows.length,
          title: document.querySelector('.page-title').textContent.trim(),
          tabs: [...document.querySelectorAll('[data-slang-filter]')].map((node) => node.textContent.trim()),
          tabLayout: ${measureTabs},
          idkPos: idk ? idk.querySelector('.browse-pos').textContent.trim() : '',
          idkDef: idk ? idk.querySelector('.browse-def').textContent.trim() : '',
          ayoPos: ayo ? ayo.querySelector('.browse-pos').textContent.trim() : '',
          ayoDef: ayo ? ayo.querySelector('.browse-def').textContent.trim() : '',
        };
      })()`);
      assert.equal(list.title, 'Slang & abbreviations');
      assert.deepEqual(list.tabs, ['All', 'Abbreviations', 'Slang']);
      assert.ok(list.count >= 250, `slang list too short: ${list.count}`);
      assert.equal(list.idkPos, 'abbreviation');
      assert.match(list.idkDef, /do not know/i);
      assert.equal(list.ayoPos, 'slang');
      assert.match(list.ayoDef, /greeting/i);
      for (const tab of list.tabLayout) {
        assert.equal(tab.fitsWidth, true, `slang filter text overflows its button: ${tab.text}`);
        assert.equal(tab.fitsHeight, true, `slang filter text overflows its button height: ${tab.text}`);
        assert.equal(tab.insideRow, true, `slang filter button leaves its row: ${tab.text}`);
        assert.equal(tab.insideView, true, `slang filter button is outside the window: ${tab.text}`);
      }

      // The same tabs must fit at the minimum window width (1000 px), where
      // the old letter-circle grid rule squeezed them.
      await app.cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1000, height: 860, deviceScaleFactor: 1, mobile: false,
      });
      await sleep(150);
      const narrowTabs = await app.evaluate(measureTabs);
      for (const tab of narrowTabs) {
        assert.equal(tab.fitsWidth, true, `slang filter text overflows at 1000 px: ${tab.text}`);
        assert.equal(tab.fitsHeight, true, `slang filter text overflows height at 1000 px: ${tab.text}`);
        assert.equal(tab.insideRow, true, `slang filter button leaves its row at 1000 px: ${tab.text}`);
        assert.equal(tab.insideView, true, `slang filter button is outside the window at 1000 px: ${tab.text}`);
      }
      await app.cdp.send('Emulation.clearDeviceMetricsOverride');
      await sleep(100);

      const donate = await app.evaluate(`(() => {
        const button = document.querySelector('.donate-corner');
        if (!button) return { exists: false };
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        button.click();
        return {
          exists: true,
          label: button.textContent.trim(),
          width: rect.width,
          height: rect.height,
          fontSize: parseFloat(style.fontSize),
          inCorner: rect.right <= window.innerWidth + 1 && rect.bottom <= window.innerHeight + 1 && rect.left > window.innerWidth / 2 && rect.top > window.innerHeight / 2,
          toast: document.querySelector('#toast').textContent.trim(),
        };
      })()`);
      assert.equal(donate.exists, true, 'Donate button is missing');
      assert.match(donate.label, /Donate/);
      assert.ok(donate.width <= 90 && donate.height <= 32, `Donate button is not small: ${donate.width}x${donate.height}`);
      assert.ok(donate.fontSize <= 12, `Donate button text is too large: ${donate.fontSize}`);
      assert.equal(donate.inCorner, true, 'Donate button should sit in the bottom-right corner');
      assert.match(donate.toast, /donate/i, 'an unset donate link should show a short note');

      await app.evaluate(`document.querySelector('[data-slang-filter="abbreviation"]').click()`);
      await app.waitFor(`(() => {
        const rows = [...document.querySelectorAll('.browse-row')];
        return state.slang.filter === 'abbreviation' && rows.length > 100 && rows.length < 200 ? rows : null;
      })()`, 'abbreviation filter');
      const filtered = await app.evaluate(`(() => {
        const words = [...document.querySelectorAll('.browse-word')].map((node) => node.textContent.trim());
        return {
          hasIdk: words.includes('idk'),
          hasAyo: words.includes('ayo'),
          pressed: document.querySelector('[data-slang-filter="abbreviation"]').getAttribute('aria-pressed'),
        };
      })()`);
      assert.equal(filtered.hasIdk, true);
      assert.equal(filtered.hasAyo, false);
      assert.equal(filtered.pressed, 'true');

      await app.evaluate(`document.querySelector('[data-slang-filter="all"]').click()`);
      await app.waitFor(`document.querySelector('.browse-row[data-key="ayo"]') !== null`, 'ayo in all slang');
      await app.evaluate(`document.querySelector('.browse-row[data-key="ayo"]').click()`);
      await app.waitFor(`document.querySelector('.entry-word') && document.querySelector('.entry-word').textContent.trim() === 'ayo'`, 'ayo entry');
      const entry = await app.evaluate(`({
        pos: document.querySelector('.pos-name').textContent.trim(),
        def: document.querySelector('.definition').textContent.trim(),
      })`);
      assert.equal(entry.pos, 'slang');
      assert.match(entry.def, /greeting/i);

      await openEntry('idk');
      const idk = await app.evaluate(`({
        pos: document.querySelector('.pos-name').textContent.trim(),
        def: document.querySelector('.definition').textContent.trim(),
      })`);
      assert.equal(idk.pos, 'abbreviation');
      assert.match(idk.def, /do not know/i);
    });

    await t.test('entry layout has no horizontal overflow at 1000 px and 1280 px in dark and light themes', async () => {
      const layoutEntries = [
        { word: 'happy', expectPanel: true },
        { word: 'hepaticocholecystostcholecystenterostomy', expectPanel: false },
      ];
      for (const { word, expectPanel } of layoutEntries) {
        await openEntry(word);
        for (const theme of ['dark', 'light']) {
          const current = await app.evaluate(`document.documentElement.getAttribute('data-theme')`);
          if (current !== theme) {
            await app.evaluate(`document.querySelector('#theme-toggle').click()`);
            await sleep(200);
          }
          for (const width of [1000, 1280]) {
            await app.cdp.send('Emulation.setDeviceMetricsOverride', {
              width, height: 860, deviceScaleFactor: 1, mobile: false,
            });
            await sleep(150);
            const metrics = await app.evaluate(`({
              overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
              panelVisible: (() => { const node = document.querySelector('.word-relations'); return Boolean(node && node.getBoundingClientRect().width > 0); })(),
              theme: document.documentElement.getAttribute('data-theme'),
              bodyBg: getComputedStyle(document.body).backgroundColor,
            })`);
            assert.equal(metrics.theme, theme);
            assert.equal(metrics.panelVisible, expectPanel, `panel visibility wrong for ${word}`);
            assert.equal(metrics.overflow, false, `horizontal overflow for ${word} at ${width}px in ${theme} theme`);
            if (theme === 'dark') assert.equal(metrics.bodyBg, 'rgb(15, 23, 19)');
            else assert.equal(metrics.bodyBg, 'rgb(246, 241, 231)');
          }
        }
      }
      await app.cdp.send('Emulation.clearDeviceMetricsOverride');
    });

    await t.test('online lookup success, error, and empty states', async () => {
      await app.evaluate(`(() => {
        window.__lexiconFetchMock = { mode: 'success' };
        window.fetch = async (rawUrl) => {
          const url = String(rawUrl);
          const mode = window.__lexiconFetchMock.mode;
          const json = (data, status = 200) => new Response(JSON.stringify(data), {
            status,
            headers: { 'Content-Type': 'application/json' },
          });
          if (mode === 'error') throw new TypeError('Failed to fetch');
          if (url.includes('api.opendictionary.dev')) {
            if (mode === 'empty') return new Response('', { status: 404 });
            const match = url.match(/\\/entries\\/en\\/([^?]+)/);
            const word = match ? decodeURIComponent(match[1]) : '';
            return json({
              word,
              entries: [{
                etymology: 'A made-up word created only for the Lexicon regression test.',
                pronunciations: [{ ipa: '/zɪks/' }],
                homophones: ['ziks'],
                partsOfSpeech: [{
                  partOfSpeech: 'noun',
                  senses: [{
                    definition: 'A test word used to check online lookup.',
                    examples: [{ text: 'The test suite looked up this online test word.' }],
                  }],
                }],
              }],
            });
          }
          if (url.includes('api.datamuse.com')) {
            if (mode === 'empty') return json([]);
            return json([{ word: 'testrhyme' }]);
          }
          return new Response('', { status: 404 });
        };
        return true;
      })()`);

      // Success path.
      await searchFor('zzqxnotaword');
      const noResults = await app.waitFor(`(() => {
        const title = document.querySelector('.empty-title');
        if (!title || !/No words found/.test(title.textContent)) return null;
        return {
          lookupButton: Boolean(document.querySelector('[data-action="lookup-online"]')),
          note: Boolean(document.querySelector('.empty-online-note')),
          status: state.onlineLookup.status,
        };
      })()`, 'no-results state');
      assert.equal(noResults.lookupButton, true);
      assert.equal(noResults.note, true);
      assert.equal(noResults.status, 'idle', 'online lookup must stay opt-in');

      await app.evaluate(`document.querySelector('[data-action="lookup-online"]').click()`);
      const ready = await app.waitFor(`(() => {
        const word = document.querySelector('.online-lookup .entry-word');
        if (!word || word.textContent.trim() !== 'zzqxnotaword') return null;
        return {
          status: state.onlineLookup.status,
          definition: document.querySelector('.online-lookup .definition') ? document.querySelector('.online-lookup .definition').textContent.trim() : '',
          ipa: document.querySelector('.online-lookup .entry-ipa') ? document.querySelector('.online-lookup .entry-ipa').textContent.trim() : '',
          rhymes: [...document.querySelectorAll('.online-rhymes .chip')].map((node) => node.textContent.trim()),
          note: document.querySelector('.online-lookup-note') ? document.querySelector('.online-lookup-note').textContent.trim() : '',
          route: state.route.name,
        };
      })()`, 'online lookup success');
      assert.equal(ready.status, 'ready');
      assert.equal(ready.route, 'online');
      assert.match(ready.definition, /test word used to check online lookup/i);
      assert.match(ready.ipa, /zɪks/);
      assert.ok(ready.rhymes.includes('testrhyme'), 'online rhyme missing');
      assert.match(ready.note, /not in the offline dictionary/i);

      // Error path, then retry.
      await app.evaluate(`window.__lexiconFetchMock.mode = 'error'`);
      await searchFor('zzqxotherword');
      await app.waitFor(`document.querySelector('[data-action="lookup-online"]')`, 'second no-results state');
      await app.evaluate(`document.querySelector('[data-action="lookup-online"]').click()`);
      const errorState = await app.waitFor(`(() => {
        const title = document.querySelector('.empty-title');
        if (!title || title.textContent.trim() !== 'Online lookup did not work') return null;
        return {
          status: state.onlineLookup.status,
          text: document.querySelector('.empty-text') ? document.querySelector('.empty-text').textContent.trim() : '',
          retry: Boolean(document.querySelector('[data-action="retry-online-lookup"]')),
          back: Boolean(document.querySelector('[data-action="back-to-search"]')),
          hasEntry: Boolean(document.querySelector('.online-lookup')),
        };
      })()`, 'online lookup error');
      assert.equal(errorState.status, 'error');
      assert.match(errorState.text, /Could not reach the online dictionary/i);
      assert.equal(errorState.retry, true);
      assert.equal(errorState.back, true);
      assert.equal(errorState.hasEntry, false);

      await app.evaluate(`window.__lexiconFetchMock.mode = 'success'`);
      await app.evaluate(`document.querySelector('[data-action="retry-online-lookup"]').click()`);
      await app.waitFor(`(() => {
        const word = document.querySelector('.online-lookup .entry-word');
        return Boolean(word && word.textContent.trim() === 'zzqxotherword' && state.onlineLookup.status === 'ready');
      })()`, 'online lookup retry');

      // Empty path.
      await app.evaluate(`window.__lexiconFetchMock.mode = 'empty'`);
      await searchFor('zzqxemptyword');
      await app.waitFor(`document.querySelector('[data-action="lookup-online"]')`, 'third no-results state');
      await app.evaluate(`document.querySelector('[data-action="lookup-online"]').click()`);
      const emptyState = await app.waitFor(`(() => {
        const title = document.querySelector('.empty-title');
        if (!title || title.textContent.trim() !== 'No online entry found') return null;
        return {
          status: state.onlineLookup.status,
          text: document.querySelector('.empty-text') ? document.querySelector('.empty-text').textContent.trim() : '',
          retry: Boolean(document.querySelector('[data-action="retry-online-lookup"]')),
          back: Boolean(document.querySelector('[data-action="back-to-search"]')),
          hasEntry: Boolean(document.querySelector('.online-lookup')),
        };
      })()`, 'online lookup empty state');
      assert.equal(emptyState.status, 'empty');
      assert.match(emptyState.text, /No online entry was found for “zzqxemptyword”/);
      assert.equal(emptyState.retry, true);
      assert.equal(emptyState.back, true);
      assert.equal(emptyState.hasEntry, false);

      await app.evaluate(`document.querySelector('[data-action="back-to-search"]').click()`);
      await app.waitFor(`state.route.name === 'search' && state.onlineLookup.status === 'idle'`, 'back to search');
    });

    await t.test('a Wiktionary-added word opens with its definition', async () => {
      await openEntry('chainring');
      const info = await app.evaluate(`(() => {
        const word = document.querySelector('.entry-word');
        const def = document.querySelector('.definition');
        return {
          word: word ? word.textContent.trim() : '',
          definition: def ? def.textContent.trim() : '',
          pos: document.querySelector('.pos-name') ? document.querySelector('.pos-name').textContent.trim() : '',
        };
      })()`);
      assert.equal(info.word, 'chainring');
      assert.equal(info.pos, 'noun');
      assert.match(info.definition, /bicycle/i);
    });

    await t.test('no page errors were logged', () => {
      assert.deepEqual(app.pageErrors, []);
    });
  } finally {
    if (app) await app.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});
