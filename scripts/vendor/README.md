# Vendor dictionary extracts

## Open dictionary extract

`dictionary-extras.jsonl.gz` is the v2 data file from the open-source English
Dictionary project by CloudBytes Academy:

- Source: https://github.com/CloudBytes-Academy/English-Dictionary-Open-Source
- File: https://raw.githubusercontent.com/CloudBytes-Academy/English-Dictionary-Open-Source/main/v2/dictionary.jsonl.gz
- SHA-256: `688939ede847d453bdfa3579f77f359923723b6b76f18af4bb6ddafbe7759554`
- Size: 16,872,081 bytes (388,587 rows)

It combines Webster's Revised Unabridged Dictionary (1913, public domain) with
Open English WordNet 2025+ (CC BY 4.0). Licenses and required notices are in
`assets/LICENSE-dictionary-extras.md`.

`scripts/build-data.js` verifies the checksum, keeps only rows for words that
are not already in the offline bundle, drops reference-only rows, and adds the
remaining definitions. The file is used only at build time and is not shipped
inside the app package.

## English Wiktionary extract

`wiktionary-extras.jsonl.gz` is a compact derived extract from the English
dictionary JSONL file published by Kaikki.org:

- Source: https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz
- Source SHA-256: `4d03b6cba283744756c57ff661c2c6cbfe34fcf8ff513a966576cf7d97e91a99`
- Source size: 534,186,395 bytes (1,499,161 rows)
- Extract SHA-256: `c474b9b210855e03c03c33bc36ae0b5fd94a07d378ba1bc2e5f8d0413a3729e9`
- Extract size: 23,510,470 bytes (540,107 rows)

The extract is built by `scripts/extract-wiktionary.js` from English Wiktionary
content by Wiktionary contributors, licensed under CC BY-SA 4.0. It keeps
single-word, hyphenated, and short phrase senses (up to three words) with a real
definition. It keeps rare, dated, historical, archaic, obsolete, dialectal, and
nonstandard senses; drops form-of and reference-only rows, proper names in
phrases, misspellings, incomplete definitions, and entries with no usable
definition. The extract does not depend on the current bundle;
`scripts/build-data.js` skips words already in the other Lexicon sources. The
notice is in `assets/LICENSE-wiktionary.md`.

`scripts/build-data.js` verifies the extract checksum and adds the entries at
build time. The file is not shipped inside the app package.
