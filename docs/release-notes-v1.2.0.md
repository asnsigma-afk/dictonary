# Lexicon 1.2.0

Lexicon is a polished offline-first English dictionary for Windows x64.

## Highlights

- **Dark theme with a clear toggle:** the top bar has a Dark mode switch with sun and moon icons. The choice is saved on this computer, restored on the next launch, and follows the Windows theme on first start.
- **Checked at 1000 px and 1280 px:** both themes use the same layout, with dark forest surfaces, warm paper-colored text, copper highlights, readable contrast, and no horizontal overflow.
- **Many more words offline:** 202,009 words and 270,201 senses, up from 147,758 words in 1.1.0. Rare and specialist words come from Webster's Revised Unabridged Dictionary (1913) and Open English WordNet 2025+.
- **Online lookup for missing words:** when a word is not in the offline dictionary, select **Look up online** on the no-results page to see definitions, examples, pronunciation, origin, audio, and rhymes. A note explains what is sent before the request starts, and nothing is sent until you click.
- **Cleaner entries:** reference-only fragments such as "pl. of Child." are filtered out, and irregular inflections keep their base-word fallback ("children" opens "child").

## Dictionary

- 202,009 words, 270,201 senses, 2,264 curated entries.
- New curated modern words include petrichor, sonder, doomscroll, finfluencer, FOMO, supply chain, and space tourism.
- Search suggestions, typos, inflections, Browse A–Z, Word of the Day, Saved words, Recently viewed, copy definition, and OS speech.

## Download and run

1. Download `Lexicon-1.2.0-win-x64.zip` and unzip it.
2. Open the `Lexicon` folder and run `Lexicon.exe`.
3. The app is unsigned. If Windows SmartScreen shows a warning, select **More info → Run anyway**.

## Checks performed

- Data validation, headless Electron checks in light and dark themes at 1000 px and 1280 px, online extras, missing-word lookup (mocked and live), API-key flows, and packaged asar checks on Linux.
- Native Windows build, launch, search, suggestion, saved-word persistence, theme toggle, theme persistence, and online lookup smoke test on GitHub Actions.
