import type { OrderStatus } from "../types.ts";

const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set<OrderStatus>(["EXPIRED", "CANCELLED"]);

export function isTerminalStatus(status: OrderStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

/**
 * Derive an Order status from the amount due and the confirmed amount paid.
 * Terminal states (EXPIRED, CANCELLED) are never derived here; callers must
 * guard those before applying a transaction.
 */
export function deriveOrderStatus(totalAmountMinor: number, paidMinor: number): OrderStatus {
  if (paidMinor <= 0) return "PENDING";
  if (paidMinor < totalAmountMinor) return "PARTIALLY_PAID";
  if (paidMinor === totalAmountMinor) return "PAID";
  return "OVERPAID";
}

export function isExpired(order: { expiresAt: string | null }, now: Date): boolean {
  if (order.expiresAt === null) return false;
  const expires = Date.parse(order.expiresAt);
  if (!Number.isFinite(expires)) return false;
  return now.getTime() > expires;
}
