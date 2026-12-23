# Lexicon — English Dictionary

Lexicon is a polished offline-first English dictionary for Windows x64. It is a desktop app built with Electron and plain HTML, CSS, and JavaScript. All dictionary data and fonts ship inside the app.

**Download:** [Latest Windows release](https://github.com/asnsigma-afk/dictonary/releases/latest)

Unzip the release, open the `Lexicon` folder, and run `Lexicon.exe`. The app is unsigned, so Windows SmartScreen can show a warning: select **More info → Run anyway**.

## What is inside

- 202,009 words and 270,201 senses from WordNet 3.1, Webster's Revised Unabridged Dictionary (1913), Open English WordNet 2025+, and 2,264 curated entries for modern and common words. IPA pronunciations come from the CMU Pronouncing Dictionary.
- Clean first-sense definitions and examples for general vocabulary, including the top 5,000 frequency-ranked English words.
- Instant search with prefix and typo suggestions, inflection handling, Browse A–Z, Word of the Day, Saved words, Recently viewed, Surprise me, copy definition, and OS speech.
- Light and dark themes: a clear **Dark mode** toggle in the top bar switches theme. Your choice is saved on this computer and restored on the next launch; first start follows the system theme.
- Keyboard focus handling, screen-reader announcements, reduced-motion support, high-contrast focus rings, and layouts checked at 1000 px and 1280 px in both themes.
- Optional **online extras** in each entry: word origin, Wiktionary recordings, extra examples, homophones, and rhymes. Online extras stay off until you select **Explore online extras**.
- **Look up online** for missing words: the no-results page offers definitions and examples from Open Dictionary API, plus rhymes from Datamuse. Nothing is sent until you click.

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
- `release/Lexicon-1.2.0-win-x64.zip`

For local development:

```bash
npm run build:data
npm start          # Electron app
npm run preview    # http://127.0.0.1:4173 browser preview
```

## Verification

- Dictionary data checks pass for 202,009 words, 270,201 senses, inflection fallbacks, curated examples, and filtered reference-only entries.
- Headless Electron checks pass for the light and dark themes at 1000 px and 1280 px, overflow, dark-theme contrast, theme toggle and persistence, online extras, missing-word lookup (mocked and live), and mocked API-key flows.
- Packaged `app.asar` is exercised with Electron on Linux, and the Windows executable is built and smoke tested natively on a GitHub Actions Windows x64 runner, including the theme toggle, theme persistence, and online lookup opt-in.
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
src/js/theme-init.js     Applies the saved theme before first paint
scripts/build-data.js    Offline bundle builder
scripts/vendor/          Pinned open dictionary extract and attribution
scripts/package-win.js   Windows packager, icon/version metadata, zip check
scripts/smoke-win.js     Native Windows CDP smoke test
```

## Credits and license

- WordNet 3.1 © Princeton University. See `assets/LICENSE-wordnet.txt`.
- CMU Pronouncing Dictionary. See `assets/LICENSE-cmu.txt`.
- Fraunces, Newsreader, Inter, Noto Sans Devanagari, and Noto Sans Arabic fonts under the SIL Open Font License. See `assets/fonts/`.
- Webster's Revised Unabridged Dictionary (1913, public domain) and Open English WordNet 2025+ (CC BY 4.0), via the English Dictionary Open Source v2 dataset by CloudBytes Academy. See `assets/LICENSE-dictionary-extras.md`.
- Online extras and missing-word lookup: Open Dictionary API / Wiktionary contributors (CC BY-SA 4.0) and Datamuse.
- App code: MIT License. See `LICENSE`.
