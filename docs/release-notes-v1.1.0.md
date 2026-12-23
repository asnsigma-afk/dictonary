# Lexicon 1.1.0

Lexicon is a polished offline-first English dictionary for Windows x64.

## Highlights

- **Optional online extras:** select **Explore online extras** in any entry to see word origin, Wiktionary recordings, extra examples, homophones, and rhymes. Nothing touches the network until you ask.
- **Free API key support:** add an optional free Datamuse API key in **Online extras & API key**. The key stays on your computer and is sent only to `api.datamuse.com`.
- **Freely available sources:** Open Dictionary API needs no key; Datamuse works without a key until 1 February 2027.
- **Cleaner architecture:** the renderer is split into small focused files, and the IPC, preview server, and fetch client share one API definition.
- **Better accessibility:** focus moves to the view after navigation, view changes are announced to screen readers, and the API-key dialog traps focus and restores it on close.
- **Native Windows verification:** the packaged `.exe` is built and smoke tested on a real Windows runner.

## Dictionary

- 147,758 words, 209,286 senses, 2,246 curated entries.
- WordNet 3.1 definitions, CMU IPA pronunciations, and curated examples for common English.
- Search suggestions, typos, inflections, Browse A–Z, Word of the Day, Saved words, Recently viewed, copy definition, and OS speech.

## Download and run

1. Download `Lexicon-1.1.0-win-x64.zip` and unzip it.
2. Open the `Lexicon` folder and run `Lexicon.exe`.
3. The app is unsigned. If Windows SmartScreen shows a warning, select **More info → Run anyway**.

## Checks performed

- Data validation, preview UI suites, online extras and API-key tests, and packaged asar checks under Electron on Linux.
- Native Windows build, launch, search, suggestion, persistence, and offline-default smoke test on GitHub Actions.
