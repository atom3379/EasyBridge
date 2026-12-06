import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/api/app.ts";
import { loadConfig } from "../src/config/index.ts";
import { openDatabase } from "../src/database/db.ts";
import { createLogger } from "../src/logging/logger.ts";
import { createEventRepository } from "../src/webhook/repository.ts";

const HASH = "b2ba3c74657140499eb5a130b42a1648a0069467";
const THAI_NAME = "\u0E04\u0E38\u0E13\u0E1C\u0E39\u0E49\u0E21\u0E35\u0E43\u0E08\u0E43\u0E2A";

const TOPUP_PAYLOAD = {
  referenceNo: "EZDN-ABC123456",
  channelName: "TRUEWALLET_ANGPAO",
  donatorName: HASH,
  donateMessage: "123456789012345",
  amount: 1000,
  time: "2024-01-15T10:30:00.000Z",
};

function createTestApp(env: Record<string, string> = {}): FastifyInstance {
  const config = loadConfig(env);
  const repository = createEventRepository(openDatabase(":memory:"));
  const logger = createLogger({ level: "error" });
  return buildApp({ config, repository, logger, now: () => new Date("2026-12-07T00:00:00.000Z") });
}

test("records a top-up candidate and deduplicates a retry", async () => {
  const app = createTestApp();

  const first = await app.inject({ method: "POST", url: "/webhook/easydonate", payload: TOPUP_PAYLOAD });
  assert.equal(first.statusCode, 202);
  const firstBody = first.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.classification, "TOPUP_CANDIDATE");
  assert.equal(firstBody.status, "RECORDED");
  assert.equal(firstBody.duplicate, false);

  const second = await app.inject({ method: "POST", url: "/webhook/easydonate", payload: TOPUP_PAYLOAD });
  assert.equal(second.statusCode, 200);
  const secondBody = second.json();
  assert.equal(secondBody.duplicate, true);
  assert.equal(secondBody.status, "DUPLICATE");
  assert.equal(secondBody.eventId, firstBody.eventId);

  await app.close();
});

test("records a support donation with a Thai name", async () => {
  const app = createTestApp();
  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: {
      referenceNo: "EZDN-SUPPORT-1",
      channelName: "TRUEWALLET_ANGPAO",
      donatorName: THAI_NAME,
      donateMessage: "Thank you!",
      amount: 50,
      time: "2024-01-15T10:31:00.000Z",
    },
  });
  assert.equal(response.statusCode, 202);
  const body = response.json();
  assert.equal(body.classification, "SUPPORT");
  assert.equal(body.status, "RECORDED");
  await app.close();
});

test("holds ambiguous donations as INVALID by default", async () => {
  const app = createTestApp();
  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: { referenceNo: "EZDN-AMB-1", donatorName: HASH, donateMessage: "Good luck!", amount: 20 },
  });
  assert.equal(response.statusCode, 202);
  const body = response.json();
  assert.equal(body.classification, "INVALID");
  assert.equal(body.status, "REJECTED");
  assert.equal(body.errorCode, "AMBIGUOUS_CLASSIFICATION");
  await app.close();
});

test("CLASSIFIER_AMBIGUOUS_AS=SUPPORT relaxes the ambiguous cases", async () => {
  const app = createTestApp({ CLASSIFIER_AMBIGUOUS_AS: "SUPPORT" });
  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: { referenceNo: "EZDN-AMB-2", donatorName: HASH, donateMessage: "Good luck!", amount: 20 },
  });
  assert.equal(response.statusCode, 202);
  assert.equal(response.json().classification, "SUPPORT");
  await app.close();
});

test("deduplicates payloads without a referenceNo using a derived id", async () => {
  const app = createTestApp();
  const payload = { channelName: "TRUEWALLET_ANGPAO", donatorName: HASH, donateMessage: "123456789012345", amount: 20 };
  const first = await app.inject({ method: "POST", url: "/webhook/easydonate", payload });
  const second = await app.inject({ method: "POST", url: "/webhook/easydonate", payload });
  assert.equal(first.statusCode, 202);
  assert.equal(second.statusCode, 200);
  assert.equal(second.json().duplicate, true);
  await app.close();
});

test("rejects malformed JSON with 400", async () => {
  const app = createTestApp();
  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    headers: { "content-type": "application/json" },
    payload: "{ not json",
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error, "INVALID_JSON");
  await app.close();
});

test("records but rejects a missing donator name and a bad amount", async () => {
  const app = createTestApp();

  const missingName = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: { referenceNo: "EZDN-BAD-1", amount: 20 },
  });
  assert.equal(missingName.statusCode, 202);
  assert.equal(missingName.json().errorCode, "MISSING_DONATOR_NAME");

  const badAmount = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: { referenceNo: "EZDN-BAD-2", donatorName: "Ann", donateMessage: "hi", amount: "abc" },
  });
  assert.equal(badAmount.statusCode, 202);
  assert.equal(badAmount.json().errorCode, "INVALID_AMOUNT");

  await app.close();
});

test("enforces WEBHOOK_SECRET when configured", async () => {
  const app = createTestApp({ WEBHOOK_SECRET: "topsecret" });

  const denied = await app.inject({ method: "POST", url: "/webhook/easydonate", payload: TOPUP_PAYLOAD });
  assert.equal(denied.statusCode, 401);

  const allowed = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    headers: { "x-easybridge-secret": "topsecret" },
    payload: TOPUP_PAYLOAD,
  });
  assert.equal(allowed.statusCode, 202);
  await app.close();
});

test("health is public and event reads require the API token", async () => {
  const app = createTestApp({ API_TOKEN: "api-token" });

  const health = await app.inject({ method: "GET", url: "/api/v1/health" });
  assert.equal(health.statusCode, 200);
  assert.equal(health.json().status, "ok");

  await app.inject({ method: "POST", url: "/webhook/easydonate", payload: TOPUP_PAYLOAD });

  const denied = await app.inject({ method: "GET", url: "/api/v1/events" });
  assert.equal(denied.statusCode, 401);

  const allowed = await app.inject({
    method: "GET",
    url: "/api/v1/events",
    headers: { authorization: "Bearer api-token" },
  });
  assert.equal(allowed.statusCode, 200);
  const body = allowed.json();
  assert.equal(body.total, 1);
  assert.equal(body.events.length, 1);
  assert.equal(body.events[0].classification, "TOPUP_CANDIDATE");
  assert.equal(body.events[0].amount, 1000);

  await app.close();
});

test("unknown event ids return 404", async () => {
  const app = createTestApp();
  const response = await app.inject({ method: "GET", url: "/api/v1/events/does-not-exist" });
  assert.equal(response.statusCode, 404);
  await app.close();
});
