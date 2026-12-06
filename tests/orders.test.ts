import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config/index.ts";
import { openDatabase } from "../src/database/db.ts";
import { hashIdentity } from "../src/identity/hash.ts";
import { createOrderRepository } from "../src/orders/repository.ts";
import { createOrderService } from "../src/orders/service.ts";
import { createSettlementService } from "../src/payments/settlement.ts";
import { createTransactionRepository } from "../src/transactions/repository.ts";

const IDENTITY = "Player123";
const HASH = "b2ba3c74657140499eb5a130b42a1648a0069467"; // sha1(player123)
const RECEIVED_AT = "2026-12-07T00:00:00.000Z";

type SetupOptions = { env?: Record<string, string>; clock?: () => Date };

function setup(options: SetupOptions = {}) {
  const config = loadConfig(options.env ?? {});
  const db = openDatabase(":memory:");
  const orders = createOrderRepository(db);
  const transactions = createTransactionRepository(db);
  const now = options.clock ?? (() => new Date("2026-12-07T00:00:00.000Z"));
  const orderService = createOrderService({ config, orders, transactions, now });
  const settlement = createSettlementService({ db, orders, transactions, now });
  return { config, db, orders, transactions, orderService, settlement };
}

function settle(orderId: string, amountMinor: number, sourceEventId: string, currency = "THB", identityHash = HASH) {
  return { orderId, identityHash, amountMinor, currency, sourceEventId, receivedAt: RECEIVED_AT };
}

test("creates an order with a numeric id, hashed identity and PENDING status", () => {
  const { orderService, config } = setup();
  const result = orderService.create({ identity: IDENTITY, productReference: "Legendary Bow Skin", amount: 100 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.match(result.order.orderId, config.orderIdPattern);
  assert.equal(result.order.identityHash, HASH);
  assert.equal(result.order.identityValue, IDENTITY);
  assert.equal(result.order.totalAmountMinor, 10000);
  assert.equal(result.order.currency, "THB");
  assert.equal(result.order.status, "PENDING");
  assert.equal(result.order.expiresAt, null);
});

test("rejects an empty identity and a non-positive amount", () => {
  const { orderService } = setup();
  const blank = orderService.create({ identity: "   ", amount: 10 });
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.equal(blank.code, "MISSING_IDENTITY");

  const zero = orderService.create({ identity: IDENTITY, amount: 0 });
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.equal(zero.code, "INVALID_AMOUNT");
});

test("accumulates partial payments and settles the order to PAID", () => {
  const { orderService, settlement } = setup();
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");
  const orderId = created.order.orderId;

  const first = settlement.settle(settle(orderId, 4000, "evt-1"));
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.orderStatus, "PARTIALLY_PAID");

  const partial = orderService.get(orderId);
  assert.equal(partial?.summary.paidMinor, 4000);
  assert.equal(partial?.summary.remainingMinor, 6000);
  assert.equal(partial?.summary.status, "PARTIALLY_PAID");

  const second = settlement.settle(settle(orderId, 6000, "evt-2"));
  assert.equal(second.ok, true);
  if (second.ok) assert.equal(second.orderStatus, "PAID");

  const paid = orderService.get(orderId);
  assert.equal(paid?.summary.status, "PAID");
  assert.equal(paid?.summary.remainingMinor, 0);
  assert.equal(paid?.transactions.length, 2);
});

test("flags an overpaid order and keeps the surplus", () => {
  const { orderService, settlement } = setup();
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");

  const result = settlement.settle(settle(created.order.orderId, 12000, "evt-over"));
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.orderStatus, "OVERPAID");

  const detail = orderService.get(created.order.orderId);
  assert.equal(detail?.summary.paidMinor, 12000);
  assert.equal(detail?.summary.overpaidMinor, 2000);
  assert.equal(detail?.summary.remainingMinor, 0);
});

test("deduplicates a repeated source event without double counting", () => {
  const { orderService, settlement } = setup();
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");
  const orderId = created.order.orderId;

  const first = settlement.settle(settle(orderId, 4000, "evt-dup"));
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.duplicate, false);

  const replay = settlement.settle(settle(orderId, 4000, "evt-dup"));
  assert.equal(replay.ok, true);
  if (replay.ok) {
    assert.equal(replay.duplicate, true);
    assert.equal(replay.transactionId, first.ok ? first.transactionId : "");
  }

  const detail = orderService.get(orderId);
  assert.equal(detail?.summary.paidMinor, 4000);
  assert.equal(detail?.transactions.length, 1);
});

test("records an UNMATCHED transaction when the order does not exist", () => {
  const { orderService, settlement, transactions } = setup();
  const result = settlement.settle(settle("999999999999999", 1000, "evt-ghost"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "ORDER_NOT_FOUND");

  const recorded = transactions.findBySourceEventId("evt-ghost");
  assert.equal(recorded?.status, "UNMATCHED");
  assert.equal(recorded?.orderId, null);

  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  assert.equal(created.ok, true);
});

test("records a REJECTED transaction on identity mismatch and leaves the order untouched", () => {
  const { orderService, settlement, transactions } = setup();
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");

  const stranger = hashIdentity("someoneelse", "sha1", "lowercase");
  const result = settlement.settle(settle(created.order.orderId, 10000, "evt-wrong", "THB", stranger));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "IDENTITY_MISMATCH");

  const recorded = transactions.findBySourceEventId("evt-wrong");
  assert.equal(recorded?.status, "REJECTED");
  assert.equal(recorded?.orderId, created.order.orderId);
  assert.equal(orderService.get(created.order.orderId)?.summary.status, "PENDING");
});

test("rejects a currency that does not match the order", () => {
  const { orderService, settlement } = setup();
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");
  const result = settlement.settle(settle(created.order.orderId, 10000, "evt-usd", "USD"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "CURRENCY_MISMATCH");
});

test("rejects a settled transaction against an expired order", () => {
  let clock = new Date("2026-12-07T00:00:00.000Z");
  const { orderService, settlement } = setup({ env: { ORDER_TTL_MINUTES: "60" }, clock: () => clock });
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");
  assert.equal(created.order.expiresAt, "2026-12-07T01:00:00.000Z");

  clock = new Date("2026-12-07T02:00:00.000Z");
  const result = settlement.settle(settle(created.order.orderId, 10000, "evt-late"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "ORDER_EXPIRED");
});

test("refuses to settle a cancelled order", () => {
  const { orderService, settlement, orders } = setup();
  const created = orderService.create({ identity: IDENTITY, amount: 100 });
  if (!created.ok) throw new Error("order was not created");
  orders.updateStatus(created.order.orderId, "CANCELLED");

  const result = settlement.settle(settle(created.order.orderId, 10000, "evt-closed"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "ORDER_CLOSED");
});
