import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/api/app.ts";
import { loadConfig } from "../src/config/index.ts";
import { openDatabase } from "../src/database/db.ts";
import { createLogger } from "../src/logging/logger.ts";
import { createOrderRepository } from "../src/orders/repository.ts";
import { createTransactionRepository } from "../src/transactions/repository.ts";
import { createEventRepository } from "../src/webhook/repository.ts";

const HASH = "b2ba3c74657140499eb5a130b42a1648a0069467"; // sha1(player123)
const NOW = (): Date => new Date("2026-12-07T00:00:00.000Z");

function createTestApp(env: Record<string, string> = {}): FastifyInstance {
  const config = loadConfig(env);
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const orders = createOrderRepository(db);
  const transactions = createTransactionRepository(db);
  const logger = createLogger({ level: "error" });
  return buildApp({ config, repository, logger, db, orders, transactions, now: NOW });
}

function topup(referenceNo: string, orderId: string, amount: number, donatorName = HASH) {
  return {
    referenceNo,
    channelName: "TRUEWALLET_ANGPAO",
    donatorName,
    donateMessage: orderId,
    amount,
    time: "2024-01-15T10:30:00.000Z",
  };
}

test("creates an order over HTTP and settles it from top-up webhooks", async () => {
  const app = createTestApp();

  const created = await app.inject({
    method: "POST",
    url: "/api/v1/orders",
    payload: { identity: "Player123", product: "Legendary Bow Skin", amount: 100, currency: "THB" },
  });
  assert.equal(created.statusCode, 201);
  const createdBody = created.json();
  assert.equal(createdBody.ok, true);
  assert.equal(createdBody.identity_hash, HASH);
  assert.equal(createdBody.total_amount, 100);
  assert.equal(createdBody.status, "PENDING");
  const orderId: string = createdBody.order_id;
  assert.match(orderId, /^[0-9]{8,64}$/);

  const partial = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: topup("EZDN-PAY-1", orderId, 40),
  });
  assert.equal(partial.statusCode, 202);
  const partialBody = partial.json();
  assert.equal(partialBody.classification, "TOPUP_CANDIDATE");
  assert.equal(partialBody.orderStatus, "PARTIALLY_PAID");
  assert.ok(typeof partialBody.transactionId === "string");

  const settled = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: topup("EZDN-PAY-2", orderId, 60),
  });
  assert.equal(settled.statusCode, 202);
  assert.equal(settled.json().orderStatus, "PAID");

  const replay = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: topup("EZDN-PAY-1", orderId, 40),
  });
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.json().duplicate, true);

  const detail = await app.inject({ method: "GET", url: `/api/v1/orders/${orderId}` });
  assert.equal(detail.statusCode, 200);
  const detailBody = detail.json();
  assert.equal(detailBody.payment.status, "PAID");
  assert.equal(detailBody.payment.paid, 100);
  assert.equal(detailBody.payment.remaining, 0);
  assert.equal(detailBody.transactions.length, 2);

  const txns = await app.inject({ method: "GET", url: `/api/v1/orders/${orderId}/transactions` });
  assert.equal(txns.statusCode, 200);
  assert.equal(txns.json().total, 2);

  const history = await app.inject({ method: "GET", url: `/api/v1/transactions?orderId=${orderId}` });
  assert.equal(history.statusCode, 200);
  assert.equal(history.json().total, 2);
  assert.equal(history.json().transactions[0].orderId, orderId);
  assert.equal(history.json().transactions[0].status, "CONFIRMED");

  await app.close();
});

test("records an unmatched top-up when the order is unknown", async () => {
  const app = createTestApp();
  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: topup("EZDN-MISS-1", "999999999999999", 20),
  });
  assert.equal(response.statusCode, 202);
  const body = response.json();
  assert.equal(body.classification, "TOPUP_CANDIDATE");
  assert.equal(body.orderStatus, null);
  assert.equal(body.settlementError, "ORDER_NOT_FOUND");
  assert.ok(typeof body.transactionId === "string");

  const found = await app.inject({ method: "GET", url: `/api/v1/transactions/${body.transactionId}` });
  assert.equal(found.statusCode, 200);
  assert.equal(found.json().transaction.status, "UNMATCHED");
  await app.close();
});

test("rejects a top-up whose identity hash does not match the order", async () => {
  const app = createTestApp();
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/orders",
    payload: { identity: "Player123", amount: 100 },
  });
  const orderId: string = created.json().order_id;

  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: topup("EZDN-MISMATCH-1", orderId, 100, "0000000000000000000000000000000000000000"),
  });
  assert.equal(response.statusCode, 202);
  const body = response.json();
  assert.equal(body.orderStatus, null);
  assert.equal(body.settlementError, "IDENTITY_MISMATCH");

  const detail = await app.inject({ method: "GET", url: `/api/v1/orders/${orderId}` });
  assert.equal(detail.json().order.status, "PENDING");
  assert.equal(detail.json().payment.paid, 0);
  await app.close();
});

test("order and transaction routes report their availability", async () => {
  const config = loadConfig({});
  const repository = createEventRepository(openDatabase(":memory:"));
  const logger = createLogger({ level: "error" });
  const app = buildApp({ config, repository, logger });

  const orders = await app.inject({
    method: "POST",
    url: "/api/v1/orders",
    payload: { identity: "Player123", amount: 100 },
  });
  assert.equal(orders.statusCode, 501);
  assert.equal(orders.json().error, "ORDERS_DISABLED");

  const txns = await app.inject({ method: "GET", url: "/api/v1/transactions" });
  assert.equal(txns.statusCode, 501);
  assert.equal(txns.json().error, "TRANSACTIONS_DISABLED");
  await app.close();
});

test("unknown order and transaction ids return 404", async () => {
  const app = createTestApp();
  const order = await app.inject({ method: "GET", url: "/api/v1/orders/000000000000000" });
  assert.equal(order.statusCode, 404);
  const txn = await app.inject({ method: "GET", url: "/api/v1/transactions/TXN-DOESNOTEXIST" });
  assert.equal(txn.statusCode, 404);
  await app.close();
});
