import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyDonation } from "../src/webhook/classifier.ts";

const context = {
  algorithm: "sha1" as const,
  orderIdPattern: /^[0-9]{8,64}$/,
  ambiguousAs: "INVALID" as const,
};

const HASH = "b2ba3c74657140499eb5a130b42a1648a0069467";

test("hash and order id together are a top-up candidate", () => {
  const result = classifyDonation({ donatorName: HASH, message: "123456789012345" }, context);
  assert.equal(result.classification, "TOPUP_CANDIDATE");
  assert.equal(result.nameLooksLikeHash, true);
  assert.equal(result.messageLooksLikeOrderId, true);
});

test("display name with free text is a support donation", () => {
  const result = classifyDonation({ donatorName: "Ann", message: "Good luck!" }, context);
  assert.equal(result.classification, "SUPPORT");
});

test("an empty message is treated as free text", () => {
  const result = classifyDonation({ donatorName: "Ann", message: "" }, context);
  assert.equal(result.classification, "SUPPORT");
  assert.equal(result.messageLooksLikeOrderId, false);
});

test("hash without order id is ambiguous and follows the policy", () => {
  const held = classifyDonation({ donatorName: HASH, message: "Good luck!" }, context);
  assert.equal(held.classification, "INVALID");

  const relaxed = classifyDonation({ donatorName: HASH, message: "Good luck!" }, {
    ...context,
    ambiguousAs: "SUPPORT",
  });
  assert.equal(relaxed.classification, "SUPPORT");
});

test("order id without hash is ambiguous and follows the policy", () => {
  const held = classifyDonation({ donatorName: "Ann", message: "123456789012345" }, context);
  assert.equal(held.classification, "INVALID");
  assert.equal(held.nameLooksLikeHash, false);
  assert.equal(held.messageLooksLikeOrderId, true);
});
