# EasyBridge

This project was created by a GitHub user named 'atom3379' (https://github.com/atom3379) and has no affiliation with EasyDonate.
โปรเจกต์นี้สร้างขึ้นโดยผู้ใช้งาน GitHub ที่ชื่อ 'atom3379' (https://github.com/atom3379) และไม่มีผลประโยชน์ใด ๆ ที่ร่วมกันกับ EasyDonate

**Donation Detection & Order Management.** A lightweight bridge between EasyDonate (TrueMoney detection) and external order systems. EasyBridge is not a payment gateway and does not deliver goods.

## Status

Phases 1-5 are implemented: the server receives the EasyDonate webhook, normalizes the payload, classifies Support vs Top-up, deduplicates by reference, records every event, and manages orders, transactions and partial payments through the external API. The alert module (Phase 6), dashboard (Phase 7) and release packaging (Phase 8) are still to come (see SKILLS.md).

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

## Configuration

See `.env.example`. Key options: `HASH_ALGORITHM` (`sha1` default), `IDENTITY_NORMALIZATION`, `ORDER_ID_PATTERN`, `ORDER_TTL_MINUTES` (`0` = no expiry), `DEFAULT_CURRENCY`, `WEBHOOK_SECRET`, `API_TOKEN`.

## Security notes

`WEBHOOK_SECRET` is a shared-secret check only. It does not prove a request came from EasyDonate, and EasyDonate's support for signatures or auth headers is unconfirmed (SKILLS.md section 16). Revisit once Transaction IDs and webhook authentication are verified against the real service.

## License

MIT
