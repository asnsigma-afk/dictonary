# English Wiktionary extract license and attribution

`scripts/vendor/wiktionary-extras.jsonl.gz` is a derived extract from English
Wiktionary pages. The extract was built from the English dictionary JSONL file
published by Kaikki.org:

- Source: https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz
- Project: https://kaikki.org/dictionary/English/
- Upstream: https://en.wiktionary.org/
- Upstream text license: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)
  https://creativecommons.org/licenses/by-sa/4.0/

Wiktionary content is written by Wiktionary contributors and is licensed under
CC BY-SA 4.0. The derived file keeps definitions and examples from English
Wiktionary entries and is shared under the same CC BY-SA 4.0 license.

Changes made for Lexicon:

- Kept only English single-word and hyphenated entries with a standard sense.
- Removed form-of rows, alternative-spelling pointers, proper names, phrases,
  rare or obsolete senses, and reference-only rows.
- Kept one clean definition and up to one short example per word.
- Normalized whitespace, removed wiki markup, and added a plain JSON row
  format (`word`, `pos`, `definition`, `examples`, `source`).
- Excluded four test fixture words. Words already present in the other
  Lexicon sources are skipped at build time.

`scripts/extract-wiktionary.js` contains the extraction rules. The compact
extract is used only at build time to create `data/lexicon.json` and is not
shipped inside the app package.
