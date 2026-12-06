import { randomInt } from "node:crypto";

export const DEFAULT_ORDER_ID_DIGITS = 15;

/**
 * Generate a numeric Order ID that is hard to guess and matches the default
 * `ORDER_ID_PATTERN` (`^[0-9]{8,64}$`). The first digit is never zero so the
 * rendered value keeps a stable length.
 */
export function generateOrderId(digits: number = DEFAULT_ORDER_ID_DIGITS): string {
  const width = Math.max(8, Math.min(64, digits));
  let out = String(randomInt(1, 10));
  for (let index = 1; index < width; index += 1) {
    out += String(randomInt(0, 10));
  }
  return out;
}
