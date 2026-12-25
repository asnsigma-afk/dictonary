# Lexicon 1.1 — English Dictionary

Lexicon is a polished offline-first English dictionary for Windows x64 and x86. It is a desktop app built with Electron and plain HTML, CSS, and JavaScript. All dictionary data and fonts ship inside the app.

**Download:** [Latest Windows release](https://github.com/asnsigma-afk/dictonary/releases/latest)

Choose a Windows installer (`.exe` or `.msi`) for x64 or x86, or unzip the portable x64 release and run `Lexicon.exe`. The installers are unsigned, so Windows SmartScreen can show a warning: select **More info → Run anyway**.

## What is inside

- 624,114 words and 692,451 senses from WordNet 3.1, Webster's Revised Unabridged Dictionary (1913), Open English WordNet 2025+, English Wiktionary (via the Kaikki.org extract), and 2,643 curated entries for modern and common words. 421,591 words come from the Wiktionary extract, including rare words and short phrases. IPA pronunciations come from the CMU Pronouncing Dictionary.
- Clean first-sense definitions and examples for general vocabulary, including the top 5,000 frequency-ranked English words.
- Instant search with prefix and typo suggestions, inflection handling, Browse A–Z, Word of the Day, Saved words, Recently viewed, Surprise me, copy definition, and OS speech.
- Light and dark themes: a clear **Dark mode** toggle in the top bar switches theme. Your choice is saved on this computer and restored on the next launch; first start follows the system theme.
- **Synonyms & antonyms** panel at the top of each entry, with clickable word chips. It leads with 597 curated thesaurus records for common words, plus WordNet links. Synonyms cover 110,952 entries and antonyms cover 7,340 entries, with symmetric links and safe common-word opposite pairs. Every chip opens a real entry.
- **Slang & abbreviations** mode in the sidebar: 283 curated entries for texting shortcuts and modern slang such as *idk*, *ayo*, *lol*, *tbh*, *rizz*, and *sus*. Filter by **All**, **Abbreviations**, or **Slang**. The filter tabs size to their labels so the text stays inside the button. Every entry also opens from normal search.
- **Small Donate button** in the bottom-right corner. It opens the link in `src/config/payments.js`. The link is empty until you add your donation page.
- **Lexicon 1.1** version labels in the window title and sidebar. The design is the same as Lexicon 1.0 (based on 1.2.0).
- Keyboard focus handling, screen-reader announcements, reduced-motion support, high-contrast focus rings, and layouts checked at 1000 px and 1280 px in both themes.
- Optional **online extras** in each entry: word origin, Wiktionary recordings, extra examples, homophones, and rhymes. Online extras stay off until you select **Explore online extras**.
- **Look up online** for missing words: the no-results page offers definitions and examples from Open Dictionary API, plus rhymes from Datamuse. Nothing is sent until you click.

## Lexicon API for your own apps ($1 per 100 requests)

Lexicon includes its own separate HTTP JSON API for other apps and dictionary projects. Each data request uses one request from a prepaid API key. A key costs **$1 (USD) for 100 requests**. Free routes are `GET /api/v1/stats`, `/health`, and `/pricing`.

```bash
npm run api
# http://127.0.0.1:8787/api/v1
curl http://127.0.0.1:8787/api/v1/pricing
curl -X POST http://127.0.0.1:8787/api/v1/checkout
# pay on the Polar checkout page, then open the claim URL to get the key
curl -H "Authorization: Bearer lx_your_key" http://127.0.0.1:8787/api/v1/word/happy
curl -H "Authorization: Bearer lx_your_key" "http://127.0.0.1:8787/api/v1/slang?limit=500"
```

The backend starts a Polar checkout for a $1 one-time product. Polar checks the card and sends a signed `order.paid` webhook. Lexicon verifies the signature and adds 100 requests to a new key. Lexicon never sees or stores card numbers. The seller payout account is set in the Polar dashboard. `src/config/payments.js` has a placeholder payout label to change before launch.

To open checkout, set these environment variables on the API server: `POLAR_ACCESS_TOKEN`, `POLAR_PRODUCT_ID`, `POLAR_WEBHOOK_SECRET`, and `LEXICON_PUBLIC_URL`. Point the Polar webhook to `POST /api/v1/webhooks/polar`. To keep the API open without keys for local tests, set `LEXICON_API_FREE=1`. Keys and credits are stored in `data/api-billing.json` (ignored by Git).

The API sends CORS headers, so a browser app can call it directly. See [docs/API.md](docs/API.md) for every endpoint, billing setup, examples, and an example that builds your own JSON dictionary. If you republish API data, keep the attribution and license notices in `assets/`.

## Online extras and free API keys

The dictionary works with no internet connection. Online extras use free services only when you ask:

| Source | What it adds | Key |
| --- | --- | --- |
| [Open Dictionary API](https://opendictionary.dev/) | Word origins, recordings, extra examples, homophones (Wiktionary data, CC BY-SA 4.0) | No key needed |
| [Datamuse](https://www.datamuse.com/api/) | Rhyming words | Free, no key needed until 1 February 2027; a free key is supported now and stored only on your computer |

To add a free Datamuse API key, open **Online extras & API key** in the sidebar, paste the key, and select **Save key**. Lexicon sends the key only to `api.datamuse.com`.

When a word is not in the offline dictionary, the no-results page shows **Look up online**. Select it to fetch definitions, examples, and pronunciation from Open Dictionary API and rhymes from Datamuse. A note on the page states what is sent before the request starts, and online results are not saved offline.

## Build from source

Requires Node.js 22 or newer on Windows, macOS, or Linux.

```bash
npm ci
npm run build:data
npm run package:win
```

Outputs:

- `release/Lexicon/Lexicon.exe`
- `release/Lexicon-1.1.0-win-x64.zip`

For local development:

```bash
npm run build:data
npm start          # Electron app
npm run preview    # http://127.0.0.1:4173 browser preview
npm run api        # http://127.0.0.1:8787 public JSON API
```

Windows installers (NSIS `.exe` and WiX `.msi`, x64 and x86) are built on a Windows runner by the `Windows build, smoke test, installers, and release assets` workflow with `electron-builder` and `electron-builder.yml`. Electron 43.10.1 is pinned for the installers because it is the last Electron line with Windows x86 binaries; the portable x64 zip uses the package Electron version.

## Verification

Run the permanent regression tests from the repository root:

```bash
npm run build:data   # rebuild data/lexicon.json first if data changed
npm test             # data tests, API tests, then UI tests in Electron
```

- `npm run test:data` checks the dictionary count (624,114 words, 692,451 senses), metadata, pinned vendor and Wiktionary checksums, clean definitions and headwords, required and modern words, curated examples, synonyms and antonyms, symmetric relation links, slang and abbreviations, chip targets that exist, inflection fallbacks, suggestions, search, Browse, random word, and Word of the Day.
- `npm run test:api` starts the API server in-process and checks free routes, key checks, credit use, checkout creation with a mock Polar server, webhook signature checks, key claiming, replay safety, stats, lookup, multiword lookup, 404 suggestions, search, suggest, browse, relations, slang, CORS, preflight, bad methods, unknown routes, and bad encoding.
- `npm run test:ui` starts Electron with a temporary profile and checks the app count, the Dark mode toggle, saved theme choice across reloads, system-theme fallback, the Synonyms & antonyms panel and chip navigation, the Slang & abbreviations mode and filters (including that the filter labels stay inside their buttons), the small Donate button, a Wiktionary-added phrase entry, no horizontal overflow at 1000 px and 1280 px in dark and light themes, and online lookup success, error, retry, and empty states with mocked network responses, with no page errors.
- All tests run automatically in the `Regression tests` workflow for pushes and pull requests, and `npm test` runs before packaging in the Windows release workflow.
- `scripts/smoke-win.js` also checks the packaged Windows executable on a GitHub Actions Windows x64 runner, including the word count, theme toggle and persistence, online lookup opt-in, the Synonyms & antonyms panel, and the Slang & abbreviations mode.

## Project layout

```text
src/main.js              Electron main process and window state
src/preload.js           Narrow IPC bridge
src/shared/api.js        One API method table for IPC, preview HTTP, and tests
src/lib/lexicon.js       Dictionary engine (lookup, search, suggestions, slang, WOTD)
src/js/core.js           Renderer state, utilities, library, and chrome
src/js/online.js         Optional online extras, audio, and API-key settings
src/js/views.js          View templates
src/js/search.js         Search, suggestions, entry opening, Browse A–Z, Slang mode
src/js/router.js         Routing, actions, and event handlers
src/js/init.js           Startup
src/js/theme-init.js     Applies the saved theme before first paint
src/config/payments.js   API price, donation link, and placeholder payout label
scripts/build-data.js    Offline bundle builder
scripts/extract-wiktionary.js  Builds the compact Wiktionary vendor extract
scripts/api-server.js    Standalone paid JSON API server (v1)
scripts/lib/billing.js   API keys, credits, Polar checkout client, and webhook check
scripts/vendor/          Pinned open dictionary and Wiktionary extracts with attribution
scripts/package-win.js   Windows packager, icon/version metadata, zip check
scripts/smoke-win.js     Native Windows CDP smoke test
electron-builder.yml     Windows NSIS .exe and WiX .msi installer config (x64, x86)
data/extras.json         Curated modern and common words (2,643 records)
data/relations.json      Curated thesaurus (597 headwords)
data/slang.json          Curated slang and abbreviations (283 records)
scripts/lib/cdp.js       Shared Chromium DevTools client for UI tests
scripts/lib/vendor.js    Shared checksum, cleaning, and loading for vendor extracts
scripts/lib/relations.js Curated thesaurus loader and relation filter
docs/API.md              Public API guide, billing setup, and examples
docs/release-notes-v1.1.0.md  Lexicon 1.1 changes and launch setup
tests/data.test.js       Permanent dictionary data regression tests
tests/api.test.js        Public API and billing regression tests
tests/ui.test.js         Permanent Electron UI regression tests
```

## Credits and license

- WordNet 3.1 © Princeton University. See `assets/LICENSE-wordnet.txt`.
- CMU Pronouncing Dictionary. See `assets/LICENSE-cmu.txt`.
- Fraunces, Newsreader, Inter, Noto Sans Devanagari, and Noto Sans Arabic fonts under the SIL Open Font License. See `assets/fonts/`.
- Webster's Revised Unabridged Dictionary (1913, public domain) and Open English WordNet 2025+ (CC BY 4.0), via the English Dictionary Open Source v2 dataset by CloudBytes Academy. See `assets/LICENSE-dictionary-extras.md`.
- English Wiktionary definitions, via the English Wiktionary extract by Kaikki.org, by Wiktionary contributors under CC BY-SA 4.0. See `assets/LICENSE-wiktionary.md`.
- Online extras and missing-word lookup: Open Dictionary API / Wiktionary contributors (CC BY-SA 4.0) and Datamuse.
- App code: MIT License. See `LICENSE`.
