# Lexicon public API (v1)

The Lexicon API gives other apps and dictionary projects access to the Lexicon word list, definitions, examples, synonyms, antonyms, and search. It is a separate HTTP server. It does not use the desktop app bridge or an API key.

## Start the server

From the repository root:

```bash
npm run api
# or
PORT=8787 HOST=127.0.0.1 node scripts/api-server.js
```

The server prints its base URL, for example `http://127.0.0.1:8787/api/v1`.

Environment variables:

| Name | Default | Use |
| --- | --- | --- |
| `PORT` | `8787` | Port to listen on. |
| `HOST` | `127.0.0.1` | Address to listen on. Use `0.0.0.0` to share it on your network. |
| `LEXICON_DATA` | `data/lexicon.json` | Path to a built dictionary bundle. |

Run `npm run build:data` first if `data/lexicon.json` does not exist.

The server sends CORS headers (`Access-Control-Allow-Origin: *`) so browser apps can call it. It sends JSON with `Cache-Control: no-store`.

## Endpoints

All routes start with `/api/v1`. `offset` starts at 0. Out-of-range values are clamped.

| Method and path | What it returns |
| --- | --- |
| `GET /api/v1/stats` | API name, version, word count, sense count, and source list. |
| `GET /api/v1/health` | Same data as `/stats`. Use it to check that the server is ready. |
| `GET /api/v1/word/{word}` | One entry with senses, examples, pronunciations, and relations. Returns `404` when the word is missing. |
| `GET /api/v1/lookup?q={word}` | Same data as `/word/{word}`. |
| `GET /api/v1/search?q={text}&offset=0&limit=60` | Words that start with `{text}`, with a total count and a `suggestions` list. `limit` is 1 to 100. |
| `GET /api/v1/suggest?q={text}&limit=8` | Up to 12 word suggestions. `limit` is 1 to 12. |
| `GET /api/v1/browse/{letter}?offset=0&limit=60` | Words that start with one letter from A to Z. `limit` is 1 to 120. |
| `GET /api/v1/random?exclude={key}` | One random word entry. |
| `GET /api/v1/wotd?date=YYYY-MM-DD` | Word of the Day for a date. The default is today. |
| `GET /api/v1/relations/{word}` | Synonyms, antonyms, broader, narrower, similar, and related words for one entry. |
| `GET /api/v1/slang?offset=0&limit=100` | Slang and abbreviation entries. Each item has `kind` (`slang` or `abbreviation`). `limit` is 1 to 500. |

When a word is missing, the response is `404` with this shape:

```json
{
  "error": "Word not found.",
  "query": "helllo",
  "normalized": "helllo",
  "suggestions": [{ "key": "hello", "w": "hello", "pos": "interjection" }]
}
```

*helo* is a real rare entry in the offline bundle, so it returns `200` with its own entry. Use *helllo* or *zzqxnotaword* to see the missing-word response.

URL-encode spaces in multiword entries: `/api/v1/word/soft%20launch`.

## Examples

```bash
curl http://127.0.0.1:8787/api/v1/word/serendipity
curl "http://127.0.0.1:8787/api/v1/search?q=crim&limit=5"
curl http://127.0.0.1:8787/api/v1/relations/happy
curl http://127.0.0.1:8787/api/v1/slang?limit=50
```

A short `GET /api/v1/word/happy` response (some fields removed):

```json
{
  "query": "happy",
  "normalized": "happy",
  "exact": true,
  "key": "happy",
  "entry": {
    "w": "happy",
    "groups": [
      {
        "pos": "adjective",
        "senses": [
          {
            "def": "enjoying or showing or marked by joy or pleasure",
            "ex": ["a happy smile", "spent many happy days on the beach"],
            "ant": ["unhappy"]
          }
        ]
      }
    ],
    "prons": ["/ˈhæpi/"],
    "syl": 2,
    "rel": {
      "syn": ["glad", "cheerful", "joyful"],
      "ant": ["sad", "unhappy", "miserable"]
    }
  },
  "suggestions": []
}
```

JavaScript:

```js
const base = 'http://127.0.0.1:8787/api/v1';

const response = await fetch(`${base}/word/${encodeURIComponent('soft launch')}`);
if (response.ok) {
  const result = await response.json();
  console.log(result.entry.groups[0].senses[0].def);
}

const tips = await fetch(`${base}/suggest?q=helo`).then((r) => r.json());
console.log(tips.suggestions.map((item) => item.w));
```

## Use the API to build your own dictionary

This example collects a small list of words and saves them as a simple JSON dictionary file:

```js
const fs = require('node:fs/promises');

const base = 'http://127.0.0.1:8787/api/v1';
const words = ['hello', 'serendipity', 'soft launch', 'idk', 'ayo'];

async function lookup(word) {
  const response = await fetch(`${base}/word/${encodeURIComponent(word)}`);
  if (!response.ok) return null;
  const result = await response.json();
  const entry = result.entry;
  return {
    word: entry.w,
    pronunciations: entry.prons || [],
    senses: entry.groups.flatMap((group) =>
      group.senses.map((sense) => ({
        partOfSpeech: group.pos,
        definition: sense.def,
        examples: sense.ex || [],
      })),
    ),
    synonyms: entry.rel?.syn || [],
    antonyms: entry.rel?.ant || [],
  };
}

const rows = (await Promise.all(words.map(lookup))).filter(Boolean);
await fs.writeFile('my-dictionary.json', JSON.stringify(rows, null, 2));
```

Use `/api/v1/slang` to fill a slang and abbreviation section, and `/api/v1/relations/{word}` to fill a thesaurus without loading the full entry.

## Limits and errors

- Bad paths, bad percent-encoding, and missing query values return `400` with `{ "error": "..." }`.
- Unknown routes return `404` with `{ "error": "..." }`.
- Methods other than `GET` and `OPTIONS` return `405` with an `Allow: GET, OPTIONS` header.
- Server errors return `500` with a short message. Stack traces and local file paths are never sent.
- The API has no write routes and no authentication. Keep it on `127.0.0.1` unless you add your own proxy and access control.

## Data license and attribution

Definitions come from WordNet 3.1, Webster's Revised Unabridged Dictionary (1913), Open English WordNet, and English Wiktionary (CC BY-SA 4.0) through the pinned Lexicon extracts, plus curated Lexicon additions. Pronunciations come from the CMU Pronouncing Dictionary.

If you republish API data, keep the notices in `assets/` and give credit to the sources. Wiktionary content requires attribution to Wiktionary contributors and share-alike terms under CC BY-SA 4.0. See `README.md`, `assets/LICENSE-wiktionary.md`, and `assets/LICENSE-dictionary-extras.md`.
