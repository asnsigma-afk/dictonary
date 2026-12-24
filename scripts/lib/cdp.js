'use strict';

/**
 * Small Chromium DevTools Protocol client shared by the native smoke test and
 * the permanent UI regression tests. It needs no extra packages.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function connect(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let nextId = 0;
    const pending = new Map();
    const listeners = new Map();
    const timer = setTimeout(() => {
      try { socket.close(); } catch { /* ignore */ }
      reject(new Error('DevTools connection timed out'));
    }, timeoutMs);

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

async function findPageTarget(port, options = {}) {
  const timeoutMs = options.timeoutMs || 45000;
  const urlPattern = options.urlPattern || /index\.html/i;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((item) => item.type === 'page' && urlPattern.test(item.url));
        if (page && page.webSocketDebuggerUrl) return page;
      }
    } catch { /* app is still starting */ }
    await sleep(400);
  }
  throw new Error('The Lexicon window did not open a DevTools page in time.');
}

function createAppDriver(cdp, evaluate, options = {}) {
  const appSelector = options.appSelector || '.hero-word';

  async function waitFor(expression, label = 'condition', timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      try {
        last = await evaluate(expression);
        if (last) return last;
      } catch (error) {
        last = error.message;
      }
      await sleep(80);
    }
    throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
  }

  async function waitForApp(timeoutMs = 30000) {
    await waitFor(`Boolean(document.querySelector(${JSON.stringify(appSelector)}))`, 'the app home view', timeoutMs);
  }

  async function reload(timeoutMs = 30000) {
    // Set a marker on the old page. The reloaded page must lose it and show
    // the home view before we continue.
    await evaluate(`window.__lexiconReloadMarker = true`);
    await cdp.send('Page.reload', { ignoreCache: true });
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const ready = await evaluate(`document.readyState === 'complete' && !window.__lexiconReloadMarker && Boolean(document.querySelector(${JSON.stringify(appSelector)}))`);
        if (ready) return;
      } catch { /* the page is still loading */ }
      await sleep(120);
    }
    throw new Error('The app did not finish reloading.');
  }

  return { waitFor, waitForApp, reload };
}

async function openCdpPage(port, options = {}) {
  const target = await findPageTarget(port, options);
  const cdp = await connect(target.webSocketDebuggerUrl, options.connectTimeoutMs);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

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

  const driver = createAppDriver(cdp, evaluate, options);
  return { cdp, evaluate, ...driver };
}

module.exports = { sleep, connect, findPageTarget, createAppDriver, openCdpPage };
