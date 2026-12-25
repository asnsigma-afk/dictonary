# Lexicon 1.1.0 release notes

Lexicon 1.1 keeps the same offline design and adds more words, a paid public API, and a small Donate button.

## Highlights

- **624,114 words and 692,451 senses** offline, up from 522,568 words and 590,905 senses in Lexicon 1.0. The Wiktionary extract now keeps rare, dated, historical, archaic, obsolete, dialectal, and nonstandard senses with real definitions, plus short phrases of up to three words. 421,591 words come from the Wiktionary extract. The dictionary still includes 2,643 curated entries for modern and common words.
- **Slang and abbreviation filter buttons fixed.** The All, Abbreviations, and Slang tabs now size to their text, so the labels stay inside the button at every window width.
- **Lexicon API for other apps, paid per request.** The separate HTTP JSON API now sells prepaid keys: **$1 (USD) for 100 requests**. Each data request uses one request from the key. Buyers get a checkout page, pay by card, and claim their key. The backend checks the payment webhook signature and adds 100 requests for each paid order. Card checks and card storage are handled by Polar; Lexicon never sees card numbers. The payout account is set in the Polar dashboard (a placeholder is marked in the app config and must be changed before launch).
- **Small Donate button** in the bottom-right corner of the app. It opens the donation link set in `src/config/payments.js`. The link is a placeholder until you add your donation page.
- **Version 1.1** labels in the window title, sidebar, and docs.

## API routes added in 1.1

| Route | Use |
| --- | --- |
| `GET /api/v1/pricing` | Price, request pack size, and checkout status. No key needed. |
| `POST /api/v1/checkout` | Start a $1 checkout for 100 requests. Returns the checkout URL. |
| `GET /api/v1/checkout/{id}` | Claim the API key after payment. Works once. |
| `POST /api/v1/webhooks/polar` | Signed paid-order webhook. Creates the key and adds credits. |

Data routes (`word`, `lookup`, `search`, `suggest`, `browse`, `random`, `wotd`, `relations`, `slang`) need `Authorization: Bearer <key>` and cost one request each. `stats`, `health`, and `pricing` stay free.

## Setup before launch

1. Create a Polar account and a $1 one-time product for 100 API requests.
2. Connect your payout account in Polar (Finance → Account). The placeholder payout label is in `src/config/payments.js`.
3. Set `POLAR_ACCESS_TOKEN`, `POLAR_PRODUCT_ID`, `POLAR_WEBHOOK_SECRET`, and `LEXICON_PUBLIC_URL` for the API server. Point the Polar webhook to `POST /api/v1/webhooks/polar`.
4. Make a donation product in Polar and paste its checkout link into `donateUrl` in `src/config/payments.js`.

## Verification

- `npm run test:data` checks counts, checksums, clean definitions, slang, relations, and search behavior.
- `npm run test:api` checks free routes, API key checks, credits, checkout creation, webhook signature checks, key claiming, and replay safety.
- `npm run test:ui` checks the slang tabs fit their text, the Donate button, and the full desktop UI.
- Windows installers and the portable zip are built by the release workflow. The installers are unsigned.
