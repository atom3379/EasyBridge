import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlainObject, parseWebhook } from "../src/webhook/parser.ts";

const options = { defaultCurrency: "THB", now: () => new Date("2026-12-07T00:00:00.000Z") };

const REAL_PAYLOAD = {
  referenceNo: "EZDN-ABC123456",
  channelName: "TRUEWALLET_ANGPAO",
  donatorName: "b2ba3c74657140499eb5a130b42a1648a0069467",
  donateMessage: "123456789012345",
  amount: 1000,
  time: "2024-01-15T10:30:00.000Z",
};

test("maps the real EasyDonate webhook fields", () => {
  const result = parseWebhook(REAL_PAYLOAD, options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.sourceEventId, "EZDN-ABC123456");
  assert.deepEqual(result.donation, {
    referenceNo: "EZDN-ABC123456",
    channel: "TRUEWALLET_ANGPAO",
    donatorName: "b2ba3c74657140499eb5a130b42a1648a0069467",
    message: "123456789012345",
    amountMinor: 100000,
    currency: "THB",
    occurredAt: "2024-01-15T10:30:00.000Z",
    receivedAt: "2026-12-07T00:00:00.000Z",
    raw: REAL_PAYLOAD,
  });
});

test("accepts legacy name and message keys", () => {
  const result = parseWebhook({ name: "Ann", message: "Hello!", amount: 20 }, options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.donation.donatorName, "Ann");
  assert.equal(result.donation.message, "Hello!");
  assert.equal(result.donation.amountMinor, 2000);
  assert.equal(result.donation.currency, "THB");
});

test("treats a missing message as an empty string", () => {
  const result = parseWebhook({ donatorName: "Ann", amount: 20 }, options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.donation.message, "");
});

test("parses string amounts", () => {
  const result = parseWebhook({ donatorName: "Ann", message: "hi", amount: "20.50" }, options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.donation.amountMinor, 2050);
});

test("derives a stable event id when referenceNo is missing", () => {
  const body = { channelName: "TRUEWALLET_ANGPAO", donatorName: "Ann", donateMessage: "hi", amount: 20 };
  const first = parseWebhook(body, options);
  const second = parseWebhook(body, options);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(first.sourceEventId, second.sourceEventId);
  assert.match(first.sourceEventId, /^derived:[0-9a-f]{32}$/);
});

test("rejects a non-object body", () => {
  const result = parseWebhook("not json", options);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.code, "INVALID_BODY");
  assert.equal(result.sourceEventId, null);
});

test("rejects a missing donator name", () => {
  const result = parseWebhook({ referenceNo: "REF-1", amount: 20 }, options);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.code, "MISSING_DONATOR_NAME");
  assert.equal(result.sourceEventId, "REF-1");
});

test("rejects a missing or non-positive amount", () => {
  const missing = parseWebhook({ referenceNo: "REF-2", donatorName: "Ann" }, options);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, "INVALID_AMOUNT");

  const zero = parseWebhook({ referenceNo: "REF-3", donatorName: "Ann", amount: 0 }, options);
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.equal(zero.code, "INVALID_AMOUNT");

  const text = parseWebhook({ referenceNo: "REF-4", donatorName: "Ann", amount: "abc" }, options);
  assert.equal(text.ok, false);
  if (!text.ok) assert.equal(text.code, "INVALID_AMOUNT");
});

test("keeps an unparseable time as the raw string", () => {
  const result = parseWebhook({ donatorName: "Ann", amount: 20, time: "yesterday" }, options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.donation.occurredAt, "yesterday");
});

test("isPlainObject gating", () => {
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject("x"), false);
});
