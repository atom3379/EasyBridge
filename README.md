# EasyBridge

This project was created by a GitHub user named 'atom3379' (https://github.com/atom3379) and has no affiliation with EasyDonate.
โปรเจกต์นี้สร้างขึ้นโดยผู้ใช้งาน GitHub ที่ชื่อ 'atom3379' (https://github.com/atom3379) และไม่มีผลประโยชน์ใด ๆ ที่ร่วมกันกับ EasyDonate

**Donation Detection & Order Management.** A lightweight bridge between EasyDonate (TrueMoney detection) and external order systems. EasyBridge is not a payment gateway and does not deliver goods.

## Status

Phases 1-6 are implemented: the server receives the EasyDonate webhook, normalizes the payload, classifies Support vs Top-up, deduplicates by reference, records every event, manages orders, transactions and partial payments through the external API, and can show Support donations on an optional OBS alert overlay. The dashboard (Phase 7) and release packaging (Phase 8) are still to come (see SKILLS.md).

## Requirements

- Node.js 22.6+ (developed on Node 26). The server runs TypeScript directly through Node's native type stripping and uses the built-in `node:sqlite` module, so there are no native dependencies.

## Quickstart

```
npm install
cp .env.example .env
npm start
```

Then:

```
curl -s http://localhost:3000/api/v1/health
curl -s -X POST http://localhost:3000/api/v1/orders -H 'content-type: application/json' -d '{"identity":"Player123","amount":100,"currency":"THB"}'
```

The order response returns `order_id` and `identity_hash`. Use them to build the donation URL (`name=<identity_hash>&amount=<amount>&message=<order_id>`), then a top-up webhook settles it:

```
curl -s -X POST http://localhost:3000/webhook/easydonate -H 'content-type: application/json' -d '{"referenceNo":"EZDN-ABC123456","channelName":"TRUEWALLET_ANGPAO","donatorName":"b2ba3c74657140499eb5a130b42a1648a0069467","donateMessage":"<ORDER_ID>","amount":100,"time":"2024-01-15T10:30:00.000Z"}'
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Run the server |
| `npm run dev` | Run with file watching |
| `npm run typecheck` | Type-check with tsc |
| `npm test` | Run the test suite |

## Webhook

`POST /webhook/easydonate`

EasyDonate sends a JSON body. Field mapping:

| EasyDonate field | Meaning | Internal role |
| --- | --- | --- |
| `referenceNo` | Provider reference, e.g. `EZDN-ABC123456` | Deduplication key (`source_event_id`) |
| `channelName` | Payment channel, e.g. `TRUEWALLET_ANGPAO` | Stored on the event |
| `donatorName` | Name entered on the donation page | The spec's `name`; the identity hash for top-ups |
| `donateMessage` | Message entered on the donation page | The spec's `message`; carries the Order ID for top-ups |
| `amount` | Donation amount | Converted to integer minor units |
| `time` | ISO-8601 timestamp | Stored as `occurred_at` |

Responses: `202` recorded (or rejected-but-recorded), `200` duplicate, `401` unauthorized, `400` malformed body.

### Testing the webhook

With the server running (`npm start`, default `http://localhost:3000`):

1. Open the control panel at `http://localhost:3000/alert/` and the overlay at `http://localhost:3000/alert/widget` (add `?skipbtn=1` if you want the skip pill).
2. Send a Support donation. A Support requires a human name in `donatorName` and free text in `donateMessage`; an identity hash plus an Order ID is classified as a top-up candidate and shows no alert.

PowerShell:

```powershell
Invoke-RestMethod -Uri http://localhost:3000/webhook/easydonate -Method Post -ContentType application/json -Body '{"referenceNo":"EZDN-TEST-001","channelName":"TRUEWALLET_ANGPAO","donatorName":"Tester","donateMessage":"hello","amount":100,"time":"2024-01-15T10:30:00.000Z"}'
```

curl (macOS/Linux):

```
curl -s -X POST http://localhost:3000/webhook/easydonate -H 'content-type: application/json' -d '{"referenceNo":"EZDN-TEST-002","channelName":"TRUEWALLET_ANGPAO","donatorName":"Tester","donateMessage":"hello","amount":100,"time":"2024-01-15T10:30:00.000Z"}'
```

Expect `202` with `classification` `SUPPORT`. The overlay shows the card, plays the chime then the spoken message, and `GET /alert/history` lists the event with a `ttsUrl`. Change `referenceNo` on every retest: the same `referenceNo` is deduplicated and answers `200` without a new alert. If `WEBHOOK_SECRET` is set in `.env`, also send it as the `x-easybridge-secret` header (or `?secret=`, or `Authorization: Bearer <secret>`).

## Classification

| `donatorName` | `donateMessage` | Result |
| --- | --- | --- |
| valid hash | Order ID pattern | `TOPUP_CANDIDATE` |
| display name | free text | `SUPPORT` |
| valid hash | free text | `INVALID` (configurable) |
| display name | Order ID pattern | `INVALID` (configurable) |

The last two rows are the ambiguous cases; they follow `CLASSIFIER_AMBIGUOUS_AS` (`INVALID` by default, so they are held for review instead of auto-credited).

## Order status

| Status | Meaning |
| --- | --- |
| `PENDING` | no payment yet |
| `PARTIALLY_PAID` | one or more confirmed payments below the total |
| `PAID` | confirmed payments equal the total |
| `OVERPAID` | confirmed payments above the total (surplus is kept) |
| `EXPIRED` | past `expires_at` (`ORDER_TTL_MINUTES` > 0) |
| `CANCELLED` | cancelled by the operator |

`IDENTITY_MISMATCH`, `CURRENCY_MISMATCH`, `ORDER_NOT_FOUND`, `ORDER_EXPIRED` and `ORDER_CLOSED` are settlement outcomes recorded on the transaction; they do not change the order status.

## External API

All routes except the webhook and `/api/v1/health` require `API_TOKEN` via `Authorization: Bearer <token>` when `API_TOKEN` is set.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/orders` | Create an order |
| `GET` | `/api/v1/orders` | List orders |
| `GET` | `/api/v1/orders/:orderId` | Order with payment summary and transactions |
| `GET` | `/api/v1/orders/:orderId/transactions` | Transactions for one order |
| `GET` | `/api/v1/transactions` | Transaction history (`orderId`, `status`, `limit`, `offset`) |
| `GET` | `/api/v1/transactions/:transactionId` | Single transaction |
| `GET` | `/api/v1/health` | Health check |

When the order or transaction module is not wired in, these routes answer `501` with `ORDERS_DISABLED` or `TRANSACTIONS_DISABLED`.

## Alert module (optional)

The Alert module shows Support donations that match no top-up as an OBS overlay. It is optional: Core runs exactly the same when the `modules/alert` folder is missing, and an Alert failure never affects the recorded event.

Enable it in `.env`. The module serves two pages:

- `http://localhost:3000/alert/` - the control panel for a human: config status, an editable Settings panel, live event log, a test-alert button and a TTS preview.
- `http://localhost:3000/alert/widget` - the OBS Browser Source: a transparent, centered overlay.

```
ENABLE_ALERT=true
ALERT_DEBUG=false
```

| Route | Purpose |
| --- | --- |
| `GET /alert/` (also `/alert/control`) | Control panel (human) |
| `GET /alert/widget` | OBS browser source (transparent overlay) |
| `GET /alert/config` | Effective, sanitized config |
| `POST /alert/config` | Persist settings `{ "config": { ... } }` and push them to every open widget |
| `GET /alert/events` | SSE stream (`text/event-stream`) |
| `GET /alert/history` | Recent events (in-memory ring buffer) |
| `GET /alert/sounds/:file` | Serve a sound from `modules/alert/sounds/` |
| `GET /alert/tts/:id` | Synthesized TTS audio for one event |
| `POST /alert/tts/preview` | Preview TTS for text `{ "text": "..." }` |
| `POST /alert/test` | Inject a synthetic alert for testing |
| `POST /alert/skip` | Ask every open widget to drop the alert it is showing now |

### Customize

Edit `modules/alert/config/alert.config.json` (copy `alert.config.example.json` for a ready-made alternative theme), or use the **Settings** panel on the control panel. `POST /alert/config` persists that form back to the same file and pushes the new config to every open widget over SSE. Every value is optional and clamped; an invalid value falls back to its default instead of breaking the overlay.

| Key | Meaning |
| --- | --- |
| `enabled` | Master switch; `false` records Support donations without showing them |
| `debug` | Force the debug panel on |
| `displayDurationMs` | How long a card stays (1000-60000) |
| `animation` | `slide`, `fade` or `pop` |
| `template` | `classic` or `banner` |
| `position` | `center`, `bottom-center`, `bottom-left`, `bottom-right`, `top-center`, `top-left`, `top-right` |
| `scale` | Overlay zoom, 0.5-3 (default 1.4); the widget is centered and larger by default |
| `accent` | Hex color for the amount and accent rule |
| `title` | Small label above the donator name |
| `showAmount` / `showChannel` / `showMessage` | Toggle each row |
| `currencySymbol` | Prefix for the amount, e.g. `฿` |
| `sound.enabled` / `sound.file` / `sound.volume` | Chime played **before** the TTS voice clip; ships on with `notify.wav` (see `modules/alert/sounds/`) |
| `tts.enabled` | Speak each donation (on by default; no Python required) |
| `tts.engine` | `auto` (default; Google first, gTTS fallback), `google` (pure-Node Google Translate) or `gtts` (Python) |
| `tts.lang` / `tts.slow` | Language code (default `th`) and slow speech |
| `tts.template` | Spoken text; tokens `{donatorName}`, `{amount}`, `{amountText}`, `{message}`, `{channel}` |
| `tts.volume` | Spoken audio volume, 0-1 |

### Text-to-speech

TTS is on by default (`tts.enabled`). Audio is synthesized **without Python** by the pure-Node backend, which calls Google Translate's `translate_tts` endpoint; `tts.engine` selects the backend:

- `auto` (default) - try Google first, fall back to gTTS.
- `google` - pure-Node Google Translate only.
- `gtts` - [gTTS](https://pypi.org/project/gTTS/) through the local Python interpreter (`pip install gTTS`).

Text longer than Google's ~200-character limit is split and the MP3 chunks are concatenated. If no backend can run, the module keeps working and simply stays silent; the control panel shows the reason. Audio is cached under `modules/alert/sounds/tts/` (git-ignored) and served at `GET /alert/tts/:id`. The backend needs internet access to reach Google's TTS endpoint, and TTS can be toggled from the control panel's Settings panel.

### Alert chime and skipping

Each donation plays the **chime first, then the TTS voice clip** once the chime ends. The chime ships enabled (`sound.enabled`, file `notify.wav`); set it to `false` to hear the voice clip immediately. If the chime cannot start (for example autoplay is blocked), the voice clip still plays. The card's entry animation always runs when an alert shows.

To clear the donation on screen early, use any of:

- the **Skip current** button on the control panel (`POST /alert/skip`) - it reaches every open widget over SSE;
- in a normal browser, the `Esc`, `Enter`, `Space` or `s` key on the widget page;
- the optional skip pill shown by opening the widget with `?skipbtn=1` (hidden by default so it never appears in an OBS capture).

Skipping stops the current card and its audio and moves on to the next queued donation.

### Debug mode

The control panel always has a **Debug** button, and the debug panel opens automatically when `debug` is set in the config, when `ALERT_DEBUG=true` is set in `.env`, or when the page is opened with `?debug=1` (`http://localhost:3000/alert/?debug=1`). It shows the override status (loaded, config path, error), TTS availability, the raw config and the last event. The widget has no debug UI: it always renders the overlay exactly as OBS sees it.

### Install and remove

```
scripts/install-alert.sh  [--dry-run]   # enable ENABLE_ALERT
scripts/remove-alert.sh   [--dry-run]   # disable and delete only module files
scripts/install-alert.bat [--dry-run]
scripts/remove-alert.bat  [--dry-run]
```

`remove-alert` stops a running server, disables the module and deletes only Alert-owned files. It keeps Core (`src/`, `tests/`), `.env` and the order/transaction history in `data/`.

## Configuration

See `.env.example`. Key options: `HASH_ALGORITHM` (`sha1` default), `IDENTITY_NORMALIZATION`, `ORDER_ID_PATTERN`, `ORDER_TTL_MINUTES` (`0` = no expiry), `DEFAULT_CURRENCY`, `WEBHOOK_SECRET`, `API_TOKEN`, `ENABLE_ALERT`, `ALERT_CONFIG_PATH`, `ALERT_DEBUG`.

## Security notes

`WEBHOOK_SECRET` is a shared-secret check only. It does not prove a request came from EasyDonate, and EasyDonate's support for signatures or auth headers is unconfirmed (SKILLS.md section 16). Revisit once Transaction IDs and webhook authentication are verified against the real service.

## License

MIT
