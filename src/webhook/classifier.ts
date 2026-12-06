import type { Classification, ClassificationResult, HashAlgorithm } from "../types.ts";
import { isHexHash, looksLikeOrderId } from "../identity/hash.ts";

export type ClassifierContext = {
  algorithm: HashAlgorithm;
  orderIdPattern: RegExp;
  ambiguousAs: "INVALID" | "SUPPORT";
};

export function classifyDonation(
  input: { donatorName: string; message: string },
  context: ClassifierContext,
): ClassificationResult {
  const nameLooksLikeHash = isHexHash(input.donatorName, context.algorithm);
  const messageLooksLikeOrderId = looksLikeOrderId(input.message, context.orderIdPattern);

  let classification: Classification;
  let reason: string;

  if (nameLooksLikeHash && messageLooksLikeOrderId) {
    classification = "TOPUP_CANDIDATE";
    reason = "identity hash and order id are both present";
  } else if (!nameLooksLikeHash && !messageLooksLikeOrderId) {
    classification = "SUPPORT";
    reason = "display name with a free-text message";
  } else {
    classification = context.ambiguousAs;
    reason = nameLooksLikeHash
      ? "identity hash without an order id"
      : "order id without an identity hash";
  }

  return { classification, reason, nameLooksLikeHash, messageLooksLikeOrderId };
}
