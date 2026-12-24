# Lexicon 1.4.0

Lexicon 1.4.0 makes the offline dictionary much larger: it now has more than 450,000 words.

## Highlights

- **522,481 words and 590,673 senses**: the offline dictionary grows by 320,095 words and 320,095 senses. This is well above the 450,000-word target.
- **English Wiktionary additions**: a pinned extract of clean, standard single-word and hyphenated English entries from Wiktionary, via Kaikki.org, now adds words that WordNet, Webster's 1913, and Open English WordNet do not have. The extract keeps real definitions and short examples where they exist.
- **Clean additions**: form-of rows, alternative-spelling pointers, proper names, phrases, rare or obsolete senses, reference-only rows, and rows with web links are filtered out. Every added entry has a real definition.
- **Tidy entries**: definitions start with a capital letter, and examples are kept short.
- **Dictionary totals**: 522,481 words and 590,673 senses. There are 2,643 curated entries, 54,231 open-dictionary additions, and 320,095 Wiktionary additions.
- **Rare-word suggestions**: when an unranked exact match is a rare word, a common typo correction still leads the suggestion list (for example, typing *helo* still suggests *hello*).
- **Attribution**: the Wiktionary extract is by Wiktionary contributors under CC BY-SA 4.0. The notice is in `assets/LICENSE-wiktionary.md`, and the source and checksum are in `scripts/vendor/README.md`.
- **Credit line**: the entry source note now names English Wiktionary.

## Tests

- `tests/data.test.js` now checks the higher count, the Wiktionary additions, the pinned Wiktionary extract checksum, clean definitions for the larger bundle, and that the fixture words for online lookup stay missing.
- `tests/ui.test.js` now also opens a Wiktionary-added entry and checks its part of speech and definition, and checks a long new headword at 1000 px and 1280 px in both themes for horizontal overflow.
- Both tests run automatically in the `Regression tests` workflow for pushes and pull requests, and `npm test` runs before packaging in the Windows release workflow.
