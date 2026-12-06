import assert from "node:assert/strict";
import { test } from "node:test";
import { checkWebhookSecret, collectProvidedSecrets, safeEqualStrings } from "../src/webhook/security.ts";

test("safeEqualStrings compares equal values", () => {
  assert.equal(safeEqualStrings("topsecret", "topsecret"), true);
});

test("safeEqualStrings rejects different values and lengths", () => {
  assert.equal(safeEqualStrings("topsecret", "topsecrez"), false);
  assert.equal(safeEqualStrings("topsecret", "topsecret-longer"), false);
  assert.equal(safeEqualStrings("", "x"), false);
});

test("collectProvidedSecrets reads header, query and bearer token", () => {
  assert.deepEqual(collectProvidedSecrets({ header: "abc" }), ["abc"]);
  assert.deepEqual(collectProvidedSecrets({ query: "abc" }), ["abc"]);
  assert.deepEqual(collectProvidedSecrets({ authorization: "Bearer abc" }), ["abc"]);
  assert.deepEqual(collectProvidedSecrets({ authorization: "bearer abc" }), ["abc"]);
  assert.deepEqual(collectProvidedSecrets({ authorization: "Basic abc" }), []);
  assert.deepEqual(collectProvidedSecrets({}), []);
});

test("checkWebhookSecret passes when no secret is configured", () => {
  assert.deepEqual(checkWebhookSecret("", []), { ok: true });
});

test("checkWebhookSecret accepts any matching candidate", () => {
  assert.deepEqual(checkWebhookSecret("topsecret", ["nope", "topsecret"]), { ok: true });
});

test("checkWebhookSecret rejects when no candidate matches", () => {
  const result = checkWebhookSecret("topsecret", ["nope"]);
  assert.equal(result.ok, false);
});
