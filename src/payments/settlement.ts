import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "../logging/logger.ts";
import type { OrderRepository } from "../orders/repository.ts";
import { deriveOrderStatus, isExpired, isTerminalStatus } from "../orders/status.ts";
import { generateTransactionId } from "../transactions/id.ts";
import type { TransactionRepository } from "../transactions/repository.ts";
import type { OrderStatus, Transaction } from "../types.ts";

export type SettleInput = {
  orderId: string;
  identityHash: string;
  amountMinor: number;
  currency: string;
  sourceEventId: string;
  receivedAt: string;
};

export type SettleOutcome =
  | { ok: true; transactionId: string; orderStatus: OrderStatus; duplicate: boolean }
  | { ok: false; code: string; message: string; transactionId: string | null };

export type SettlementService = {
  settle(input: SettleInput): SettleOutcome;
};

export type SettlementDeps = {
  db: DatabaseSync;
  orders: OrderRepository;
  transactions: TransactionRepository;
  logger?: Logger;
  now?: () => Date;
};

function normalizeHash(value: string): string {
  return value.trim().toLowerCase();
}

export function createSettlementService(deps: SettlementDeps): SettlementService {
  const { db, orders, transactions } = deps;
  const now = deps.now ?? (() => new Date());

  function recordFailed(input: SettleInput, orderId: string | null): Transaction {
    const transaction: Transaction = {
      transactionId: generateTransactionId(),
      orderId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      status: orderId === null ? "UNMATCHED" : "REJECTED",
      sourceEventId: input.sourceEventId,
      receivedAt: input.receivedAt,
      processedAt: now().toISOString(),
    };
    transactions.insert(transaction);
    return transaction;
  }

  return {
    settle(input: SettleInput): SettleOutcome {
      const existing = transactions.findBySourceEventId(input.sourceEventId);
      if (existing !== null) {
        if (existing.status === "CONFIRMED" && existing.orderId !== null) {
          const order = orders.findByOrderId(existing.orderId);
          return {
            ok: true,
            transactionId: existing.transactionId,
            orderStatus: order?.status ?? "PENDING",
            duplicate: true,
          };
        }
        return {
          ok: false,
          code: "ALREADY_RECORDED",
          message: "this source event was already recorded",
          transactionId: existing.transactionId,
        };
      }

      const order = orders.findByOrderId(input.orderId);
      if (order === null) {
        const failed = recordFailed(input, null);
        deps.logger?.warn("top-up order not found", {
          orderId: input.orderId,
          transactionId: failed.transactionId,
        });
        return {
          ok: false,
          code: "ORDER_NOT_FOUND",
          message: "no order matches the requested Order ID",
          transactionId: failed.transactionId,
        };
      }

      if (isTerminalStatus(order.status)) {
        const failed = recordFailed(input, order.orderId);
        return {
          ok: false,
          code: "ORDER_CLOSED",
          message: `order is ${order.status}`,
          transactionId: failed.transactionId,
        };
      }

      if (isExpired(order, now())) {
        const failed = recordFailed(input, order.orderId);
        return {
          ok: false,
          code: "ORDER_EXPIRED",
          message: "order has expired",
          transactionId: failed.transactionId,
        };
      }

      if (normalizeHash(input.identityHash) !== normalizeHash(order.identityHash)) {
        const failed = recordFailed(input, order.orderId);
        deps.logger?.warn("top-up identity mismatch", { orderId: order.orderId, transactionId: failed.transactionId });
        return {
          ok: false,
          code: "IDENTITY_MISMATCH",
          message: "donator name does not match the order identity hash",
          transactionId: failed.transactionId,
        };
      }

      if (input.currency !== order.currency) {
        const failed = recordFailed(input, order.orderId);
        return {
          ok: false,
          code: "CURRENCY_MISMATCH",
          message: `expected ${order.currency}`,
          transactionId: failed.transactionId,
        };
      }

      const transaction: Transaction = {
        transactionId: generateTransactionId(),
        orderId: order.orderId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        status: "CONFIRMED",
        sourceEventId: input.sourceEventId,
        receivedAt: input.receivedAt,
        processedAt: now().toISOString(),
      };

      db.exec("BEGIN IMMEDIATE");
      try {
        if (!transactions.insert(transaction)) {
          db.exec("ROLLBACK");
          const clash = transactions.findBySourceEventId(input.sourceEventId);
          if (clash !== null && clash.status === "CONFIRMED" && clash.orderId !== null) {
            const current = orders.findByOrderId(clash.orderId);
            return {
              ok: true,
              transactionId: clash.transactionId,
              orderStatus: current?.status ?? "PENDING",
              duplicate: true,
            };
          }
          return {
            ok: false,
            code: "ALREADY_RECORDED",
            message: "concurrent duplicate source event",
            transactionId: clash?.transactionId ?? null,
          };
        }

        const { paidMinor } = transactions.summarizeOrder(order.orderId);
        const orderStatus = deriveOrderStatus(order.totalAmountMinor, paidMinor);
        orders.updateStatus(order.orderId, orderStatus);
        db.exec("COMMIT");

        deps.logger?.info("top-up confirmed", {
          orderId: order.orderId,
          transactionId: transaction.transactionId,
          orderStatus,
        });
        return { ok: true, transactionId: transaction.transactionId, orderStatus, duplicate: false };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
