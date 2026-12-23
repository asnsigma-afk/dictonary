# Vendor dictionary extract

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
