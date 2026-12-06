import { createHash } from "node:crypto";
import type { HashAlgorithm, IdentityNormalization } from "../types.ts";

const HEX_LENGTH: Record<HashAlgorithm, number> = { sha1: 40, sha256: 64 };
const HEX_PATTERN = /^[0-9a-f]+$/;

export function normalizeIdentity(value: string, normalization: IdentityNormalization): string {
  switch (normalization) {
    case "none":
      return value;
    case "trim":
      return value.trim();
    case "lowercase-trim":
      return value.trim().toLowerCase();
    case "lowercase":
    default:
      return value.toLowerCase();
  }
}

export function hashIdentity(
  value: string,
  algorithm: HashAlgorithm,
  normalization: IdentityNormalization,
): string {
  return createHash(algorithm).update(normalizeIdentity(value, normalization), "utf8").digest("hex");
}

export function expectedHexLength(algorithm: HashAlgorithm): number {
  return HEX_LENGTH[algorithm];
}

export function isHexHash(value: string, algorithm: HashAlgorithm): boolean {
  const candidate = value.trim().toLowerCase();
  return candidate.length === HEX_LENGTH[algorithm] && HEX_PATTERN.test(candidate);
}

export function looksLikeOrderId(value: string, pattern: RegExp): boolean {
  const candidate = value.trim();
  if (candidate === "") return false;
  pattern.lastIndex = 0;
  return pattern.test(candidate);
}
