import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expectedHexLength,
  hashIdentity,
  isHexHash,
  looksLikeOrderId,
  normalizeIdentity,
} from "../src/identity/hash.ts";

test("normalizeIdentity lowercases by default", () => {
  assert.equal(normalizeIdentity("Player123", "lowercase"), "player123");
});

test("normalizeIdentity can leave the value untouched", () => {
  assert.equal(normalizeIdentity(" Player123 ", "none"), " Player123 ");
});

test("normalizeIdentity can trim and lowercase", () => {
  assert.equal(normalizeIdentity(" Player123 ", "lowercase-trim"), "player123");
});

test("hashIdentity matches a known SHA-1 vector after normalization", () => {
  assert.equal(
    hashIdentity("Player123", "sha1", "lowercase"),
    "b2ba3c74657140499eb5a130b42a1648a0069467",
  );
});

test("hashIdentity produces the configured hex length", () => {
  assert.equal(hashIdentity("player123", "sha1", "lowercase").length, expectedHexLength("sha1"));
  assert.equal(hashIdentity("player123", "sha256", "lowercase").length, expectedHexLength("sha256"));
  assert.equal(expectedHexLength("sha1"), 40);
  assert.equal(expectedHexLength("sha256"), 64);
});

test("isHexHash accepts a 40-character hash and rejects display names", () => {
  assert.equal(isHexHash("b2ba3c74657140499eb5a130b42a1648a0069467", "sha1"), true);
  assert.equal(isHexHash("B2BA3C74657140499EB5A130B42A1648A0069467", "sha1"), true);
  assert.equal(isHexHash("b2ba3c74657140499eb5a130b42a1648a0069467", "sha256"), false);
  assert.equal(isHexHash("Player123", "sha1"), false);
  assert.equal(isHexHash("", "sha1"), false);
});

test("looksLikeOrderId applies the configured pattern", () => {
  const pattern = /^[0-9]{8,64}$/;
  assert.equal(looksLikeOrderId("123456789012345", pattern), true);
  assert.equal(looksLikeOrderId(" 123456789012345 ", pattern), true);
  assert.equal(looksLikeOrderId("1234", pattern), false);
  assert.equal(looksLikeOrderId("order-123", pattern), false);
  assert.equal(looksLikeOrderId("Hello World!", pattern), false);
});
