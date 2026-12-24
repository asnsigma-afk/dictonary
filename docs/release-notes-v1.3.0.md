# Lexicon 1.3.0

Lexicon 1.3.0 adds a stand-out synonyms and antonyms panel, more words, and permanent regression tests.

## Highlights

- **Synonyms & antonyms panel**: each entry now opens with a two-column Word web panel. Synonyms are green and antonyms are copper. Select any chip to open that word. The panel leads with 417 curated thesaurus records for everyday words, then adds WordNet links. Every chip opens an entry in the dictionary. Entries with no linked words do not show the panel.
- **379 more modern words**: new curated entries cover internet culture, work, gaming, tech and AI, food, health, travel, and climate terms. Examples include *ghostlighting*, *quiet quitting*, *soft launch*, *hepeating*, *deep work*, *technical debt*, *jomo*, *doomposting*, *gut health*, *cold plunge*, and *aeropress*. Each new entry has a clear definition and example sentences. 158 of them have accurate synonyms and 67 have accurate antonyms; words without a true match show no synonym or antonym filler.
- **Dictionary totals**: 202,386 words and 270,578 senses. There are 2,643 curated entries and 54,231 open-dictionary additions.
- **Clickable relations**: every synonym and antonym target in the bundle points to an entry, so no chip leads to an empty page.
- **Data quality**: reference-only rows such as "pl. pres. of Wit." are now filtered out.

## Permanent regression tests

Run them from the repository root:

```bash
npm run build:data   # rebuild data/lexicon.json first if data changed
npm test             # data tests, then UI tests in Electron
```

- `tests/data.test.js` checks the dictionary count and metadata, sources, pinned vendor checksum, clean definitions and headwords, required and modern words, curated examples and relations, chip targets, inflections, suggestions, search, Browse, random word, and Word of the Day.
- `tests/ui.test.js` starts Electron with a temporary profile and checks the app count, theme toggle, saved theme choice and system fallback, the Synonyms & antonyms panel and chip navigation, layout at 1000 px and 1280 px in both themes, and online lookup success, error, retry, and empty states.
- `.github/workflows/test.yml` runs `npm test` on pushes and pull requests. The Windows release workflow runs it before packaging.
- `scripts/smoke-win.js` checks the packaged Windows app, now including the Synonyms & antonyms panel.
