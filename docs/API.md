# Lexicon API (v1)

The Lexicon API gives other apps and dictionary projects access to the Lexicon word list, definitions, examples, synonyms, antonyms, search, slang, and suggestions. It is a separate HTTP server. It does not use the desktop app bridge.

## Price

- **$1 (USD) for 100 requests**, prepaid.
- Each data request uses one request from the API key.
- Free routes (no key, no charge): `GET /api/v1/stats`, `GET /api/v1/health`, `GET /api/v1/pricing`.
- Data routes need `Authorization: Bearer <key>` or `X-API-Key: <key>`.

## Start the server

From the repository root:

```bash
npm run api
# or
PORT=8787 HOST=127.0.0.1 node scripts/api-server.js
```

The server prints its base URL, for example `http://127.0.0.1:8787/api/v1`. Run `npm run build:data` first if `data/lexicon.json` does not exist.

Environment variables:

| Name | Default | Use |
| --- | --- | --- |
| `PORT` | `8787` | Port to listen on. |
| `HOST` | `127.0.0.1` | Address to listen on. Use `0.0.0.0` to share it on your network. |
| `LEXICON_DATA` | `data/lexicon.json` | Path to a built dictionary bundle. |
| `LEXICON_BILLING_FILE` | `data/api-billing.json` | Where hashed API keys and credits are stored. |
| `LEXICON_API_FREE` | unset | Set to `1` to open data routes without a key for local tests. |
| `LEXICON_PUBLIC_URL` | `http://127.0.0.1:8787` | Public base URL used in the checkout success link. |
| `POLAR_ACCESS_TOKEN` | unset | Polar access token for creating checkout sessions. |
| `POLAR_PRODUCT_ID` | unset | Polar product ID for the $1 / 100 requests product. |
| `POLAR_WEBHOOK_SECRET` | unset | Secret for `POST /api/v1/webhooks/polar` signature checks. |
| `POLAR_API_BASE` | `https://api.polar.sh` | Polar API base URL. Use `https://sandbox-api.polar.sh` for sandbox tests. |
| `POLAR_API_VERSION` | `2026-10` | `Polar-Version` header value. |

## How payment and card checks work

1. The buyer calls `POST /api/v1/checkout` (optional JSON body `{ "email": "buyer@example.com" }`).
2. The server creates a Polar checkout session for the $1 product and returns `{ id, url }`.
3. The buyer pays on the Polar checkout page. **Polar checks the card and collects the payment.** Lexicon never receives or stores card numbers.
4. Polar sends a signed `order.paid` webhook to `POST /api/v1/webhooks/polar`.
5. The server checks the webhook signature and timestamp, then creates an API key with 100 requests. The same order is not credited twice.
6. The buyer opens `GET /api/v1/checkout/{id}` (also the checkout success URL). It returns the API key once. After that, the raw key is removed from the billing file.

The seller payout destination (bank account / payout account) is set in the Polar dashboard under **Finance → Account**. Polar pays out through Stripe Connect Express to that account. The app config `src/config/payments.js` contains a placeholder payout label to change before launch. Do not put card or bank numbers in the repository.

## Set up checkout before launch

1. Create a Polar account at https://polar.sh/.
2. Create a one-time product priced at **$1 USD**. The product description should say it gives 100 Lexicon API requests.
3. Connect your payout account in Polar (**Finance → Account**), and replace the placeholder payout label in `src/config/payments.js`.
4. Create an organization access token with checkout write access. Set `POLAR_ACCESS_TOKEN` and `POLAR_PRODUCT_ID`.
5. Add a webhook endpoint in Polar for `order.paid` pointing to `https://YOUR_HOST/api/v1/webhooks/polar`. Set `POLAR_WEBHOOK_SECRET` to the endpoint secret.
6. Set `LEXICON_PUBLIC_URL` to your public base URL, for example `https://api.example.com`.
7. Optional: create a donation product in Polar and paste its checkout link into `donateUrl` in `src/config/payments.js`. This link opens from the small **Donate** button in the app corner.

## Endpoints

All API routes start with `/api/v1`. `offset` starts at 0. Out-of-range values are clamped.

### Free routes

| Method and path | What it returns |
| --- | --- |
| `GET /api/v1/stats` | API name, version, word count, sense count, price, and source list. |
| `GET /api/v1/health` | Same data as `/stats`. Use it to check that the server is ready. |
| `GET /api/v1/pricing` | Price, requests per purchase, checkout status, and donate link. |
| `POST /api/v1/checkout` | Start a $1 checkout for 100 requests. Returns `201` with `id`, `url`, `priceUsd`, and `requests`. |
| `GET /api/v1/checkout/{id}` | Claim the API key for a paid checkout. Unknown IDs return `404`. |
| `POST /api/v1/webhooks/polar` | Polar webhook receiver. Needs a valid signature. |

### Data routes (one request each)

| Method and path | What it returns |
| --- | --- |
| `GET /api/v1/word/{word}` | One entry with senses, examples, pronunciations, and relations. Returns `404` when the word is missing. |
| `GET /api/v1/lookup?q={word}` | Same data as `/word/{word}`. |
| `GET /api/v1/search?q={text}&offset=0&limit=60` | Words that start with `{text}`, with a total count and a `suggestions` list. `limit` is 1 to 100. |
| `GET /api/v1/suggest?q={text}&limit=8` | Up to 12 word suggestions. `limit` is 1 to 12. |
| `GET /api/v1/browse/{letter}?offset=0&limit=60` | Words that start with one letter from A to Z. `limit` is 1 to 120. |
| `GET /api/v1/random?exclude={key}` | One random word entry. |
| `GET /api/v1/wotd?date=YYYY-MM-DD` | Word of the Day for a date. The default is today. |
| `GET /api/v1/relations/{word}` | Synonyms, antonyms, broader, narrower, similar, and related words for one entry. |
| `GET /api/v1/slang?offset=0&limit=100` | Slang and abbreviation entries. Each item has `kind` (`slang` or `abbreviation`). `limit` is 1 to 500. |

Every successful data response includes `X-Lexicon-Credits-Remaining` with the requests left on the key. Each authorized data request uses one request, including a `404` word lookup.

## Errors

| Status | Body `code` | Meaning |
| --- | --- | --- |
| `400` | — | Bad path, bad percent-encoding, bad JSON, missing query, or bad date. |
| `401` | `missing_api_key` | No key sent on a data route. |
| `403` | `invalid_api_key` | The key is not known. |
| `402` | `insufficient_credits` | The key has 0 requests left. Buy 100 more for $1. |
| `404` | — | Unknown route, unknown checkout, or missing word. |
| `405` | — | Wrong method. The `Allow` header lists the right ones. |
| `401` | `invalid_signature` | Webhook signature or timestamp is not valid. |
| `503` | `checkout_unavailable` | Checkout env vars are not set. |
| `503` | `webhook_unavailable` | Webhook secret is not set. |
| `500` | — | Short error message. Stack traces and local file paths are never sent. |

When a word is missing, the response is `404` with this shape:

```json
{
  "error": "Word not found.",
  "query": "helllo",
  "normalized": "helllo",
  "suggestions": [{ "key": "hello", "w": "hello", "pos": "interjection" }]
}
```

URL-encode spaces in multiword entries: `/api/v1/word/soft%20launch`. New short phrase entries also work, for example `/api/v1/word/sound%20card`.

## Examples

```bash
# Free
curl http://127.0.0.1:8787/api/v1/pricing
curl -X POST http://127.0.0.1:8787/api/v1/checkout

# After payment: claim the key once, then use it.
curl http://127.0.0.1:8787/api/v1/checkout/CHECKOUT_ID
curl -H "Authorization: Bearer lx_your_key" http://127.0.0.1:8787/api/v1/word/serendipity
curl -H "Authorization: Bearer lx_your_key" "http://127.0.0.1:8787/api/v1/search?q=crim&limit=5"
curl -H "Authorization: Bearer lx_your_key" http://127.0.0.1:8787/api/v1/relations/happy
curl -H "Authorization: Bearer lx_your_key" "http://127.0.0.1:8787/api/v1/slang?limit=50"
```

JavaScript:

```js
const base = 'http://127.0.0.1:8787/api/v1';
const headers = { Authorization: 'Bearer lx_your_key' };

const response = await fetch(`${base}/word/${encodeURIComponent('soft launch')}`, { headers });
if (response.ok) {
  const result = await response.json();
  console.log(result.entry.groups[0].senses[0].def);
  console.log('Requests left:', response.headers.get('X-Lexicon-Credits-Remaining'));
}
```

## Use the API to build your own dictionary

```js
const fs = require('node:fs/promises');

const base = 'http://127.0.0.1:8787/api/v1';
const headers = { Authorization: 'Bearer lx_your_key' };
const words = ['hello', 'serendipity', 'soft launch', 'idk', 'ayo'];

async function lookup(word) {
  const response = await fetch(`${base}/word/${encodeURIComponent(word)}`, { headers });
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

## Data license and attribution

Definitions come from WordNet 3.1, Webster's Revised Unabridged Dictionary (1913), Open English WordNet, and English Wiktionary (CC BY-SA 4.0) through the pinned Lexicon extracts, plus curated Lexicon additions. Pronunciations come from the CMU Pronouncing Dictionary.

If you republish API data, keep the notices in `assets/` and give credit to the sources. Wiktionary content requires attribution to Wiktionary contributors and share-alike terms under CC BY-SA 4.0. See `README.md`, `assets/LICENSE-wiktionary.md`, and `assets/LICENSE-dictionary-extras.md`.
