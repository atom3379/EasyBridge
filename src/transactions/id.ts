import { randomBytes } from "node:crypto";

/** Generate an internal, hard-to-guess Transaction ID (public reference). */
export function generateTransactionId(): string {
  return `TXN-${randomBytes(10).toString("hex").toUpperCase()}`;
}
