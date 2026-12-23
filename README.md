# Lexicon — English Dictionary

Lexicon is a polished offline-first English dictionary for Windows x64. It is a desktop app built with Electron and plain HTML, CSS, and JavaScript. All dictionary data and fonts ship inside the app.

**Download:** [Latest Windows release](https://github.com/asnsigma-afk/dictonary/releases/latest)

Unzip the release, open the `Lexicon` folder, and run `Lexicon.exe`. The app is unsigned, so Windows SmartScreen can show a warning: select **More info → Run anyway**.

## What is inside

- 147,758 words and 209,286 senses from WordNet 3.1, with IPA pronunciations from the CMU Pronouncing Dictionary and 2,246 curated entries for modern and common words.
- Clean first-sense definitions and examples for general vocabulary, including the top 5,000 frequency-ranked English words.
- Instant search with prefix and typo suggestions, inflection handling, Browse A–Z, Word of the Day, Saved words, Recently viewed, Surprise me, copy definition, and OS speech.
- Keyboard focus handling, screen-reader announcements, reduced-motion support, high-contrast focus rings, and layouts tested at 1000 px and 1280 px.
- Optional **online extras** in each entry: word origin, Wiktionary recordings, extra examples, homophones, and rhymes. Online extras stay off until you select **Explore online extras**.

## Online extras and free API keys

The dictionary works with no internet connection. Online extras use free services only when you ask:

| Source | What it adds | Key |
| --- | --- | --- |
| [Open Dictionary API](https://opendictionary.dev/) | Word origins, recordings, extra examples, homophones (Wiktionary data, CC BY-SA 4.0) | No key needed |
| [Datamuse](https://www.datamuse.com/api/) | Rhyming words | Free, no key needed until 1 February 2027; a free key is supported now and stored only on your computer |

To add a free Datamuse API key, open **Online extras & API key** in the sidebar, paste the key, and select **Save key**. Lexicon sends the key only to `api.datamuse.com`.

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
```

## Verification

- Dictionary data validation and curated example checks pass.
- Browser preview UI, accessibility, focus, online extras, and mocked API-key flows pass.
- Packaged `app.asar` is exercised with Electron on Linux, and the Windows executable is built and smoke tested natively on a GitHub Actions Windows x64 runner.
- The release zip is tested for integrity, and its `app.asar` hash matches the unpacked release.

## Project layout

```text
src/main.js              Electron main process and window state
src/preload.js           Narrow IPC bridge
src/shared/api.js        One API method table for IPC, preview HTTP, and tests
src/lib/lexicon.js       Dictionary engine (lookup, search, suggestions, WOTD)
src/js/core.js           Renderer state, utilities, library, and chrome
src/js/online.js         Optional online extras, audio, and API-key settings
src/js/views.js          View templates
src/js/search.js         Search, suggestions, entry opening, Browse A–Z
src/js/router.js         Routing, actions, and event handlers
src/js/init.js           Startup
scripts/build-data.js    Offline bundle builder
scripts/package-win.js   Windows packager, icon/version metadata, zip check
scripts/smoke-win.js     Native Windows CDP smoke test
```

## Credits and license

- WordNet 3.1 © Princeton University. See `assets/LICENSE-wordnet.txt`.
- CMU Pronouncing Dictionary. See `assets/LICENSE-cmu.txt`.
- Fraunces, Newsreader, Inter, Noto Sans Devanagari, and Noto Sans Arabic fonts under the SIL Open Font License. See `assets/fonts/`.
- Online extras: Open Dictionary API / Wiktionary contributors (CC BY-SA 4.0) and Datamuse.
- App code: MIT License. See `LICENSE`.
