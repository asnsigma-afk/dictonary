# Lexicon 1.0

Lexicon 1.0 is the fourth app build, now labeled **Lexicon 1.0** with the same familiar interface. It keeps the 1.2.0 design and adds more words, a public API, a slang and abbreviations mode, more synonyms and antonyms, faster search suggestions, bug fixes, and Windows installers for x64 and x86.

## Highlights

- **522,568 words and 590,905 senses**: the offline dictionary stays well above the 450,000-word target. It adds 283 curated slang and abbreviation entries, including *idk*, *ayo*, *lol*, *tbh*, *brb*, *rizz*, and *sus*.
- **Slang & abbreviations mode**: a new sidebar section lists every slang and abbreviation entry. Filter with **All**, **Abbreviations**, or **Slang**. Every entry also opens from normal search.
- **More synonyms and antonyms**: the curated thesaurus grows from 417 to 597 headwords. Synonyms and antonyms are now symmetric, and clear opposites are linked. Synonyms cover 110,952 entries and antonyms cover 7,340 entries (up from 6,829). Automatic opposite links use only real, ranked, or curated words, so rare coinages and false pairs (*union* → *ion*, *display* → *play*) are blocked.
- **Public API**: a new standalone HTTP JSON API in `scripts/api-server.js` (run with `npm run api`) lets other dictionary projects read words, definitions, examples, synonyms, antonyms, search results, suggestions, slang, and relations. It uses CORS and needs no key. See `docs/API.md`.
- **Faster suggestions**: typo suggestions scan only nearby word lengths, use a banded edit-distance routine with reusable buffers, and cache repeated queries. Cold typo suggestions are about 3 to 4 times faster, and repeated queries answer in under 1 ms.
- **Bug fixes**:
  - Searching *idk* or *ayo* now opens the real entry instead of a typo suggestion such as *i'd*.
  - The Slang & abbreviations list shows the slang or abbreviation sense for words that also have other meanings (for example *fr* opens the "for real" meaning, not francium).
  - Automatic opposite links no longer add false pairs such as *union* → *ion* or *display* → *play*.
  - The shared API table now exposes the slang method to the desktop app, preview server, and tests (8 methods total).
- **Windows installers**: the release workflow builds NSIS `.exe` setup files and WiX `.msi` installers for x64 and x86, plus the portable x64 zip. It publishes all five assets to the GitHub release titled **Lexicon 1.0**.
- **Label**: package version `1.0.0`, sidebar credit **Lexicon 1.0 · Offline first**, and release title **Lexicon 1.0**.
- **Credits**: curated slang and abbreviations are Lexicon additions. Existing Wiktionary attribution (CC BY-SA 4.0) stays in `assets/LICENSE-wiktionary.md`.
- **Dictionary totals**: 522,568 words and 590,905 senses; 2,643 curated entries; 597 curated thesaurus records; 283 slang and abbreviation entries; 54,230 open-dictionary additions; 320,045 Wiktionary additions.

## Tests

- `tests/data.test.js` checks the new counts, 597 thesaurus records, symmetric relations, safe prefix pairs, slang and abbreviation entries, the slang list, and the fixture words that must stay missing.
- `tests/api.test.js` is new and checks the public API endpoints, CORS, errors, and slang output.
- `tests/ui.test.js` checks the Slang & abbreviations mode, filters, and opening *idk* and *ayo*, and keeps the theme, synonyms, layout, and online lookup tests.
- `scripts/smoke-win.js` checks the packaged Windows app, including the 8 shared API methods and the Slang & abbreviations mode.
- Both test workflows and the Windows release workflow use the same permanent tests.
