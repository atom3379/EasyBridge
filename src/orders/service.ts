import type { Config } from "../config/index.ts";
import { hashIdentity } from "../identity/hash.ts";
import { toMinor } from "../money.ts";
import type { TransactionRepository } from "../transactions/repository.ts";
import type { Order, OrderPaymentSummary, Transaction } from "../types.ts";
import { generateOrderId } from "./id.ts";
import type { OrderRepository } from "./repository.ts";

const MAX_ID_ATTEMPTS = 25;

export type CreateOrderInput = {
  identity: string;
  productReference?: string | null;
  amount: number;
  currency?: string;
};

export type CreateOrderResult =
  | { ok: true; order: Order }
  | { ok: false; code: string; message: string };

export type OrderDetail = {
  order: Order;
  summary: OrderPaymentSummary;
  transactions: Transaction[];
};

export type OrderService = {
  create(input: CreateOrderInput): CreateOrderResult;
  get(orderId: string): OrderDetail | null;
  summary(order: Order): OrderPaymentSummary;
  list(limit: number, offset: number): Order[];
  count(): number;
};

export type OrderServiceDeps = {
  config: Config;
  orders: OrderRepository;
  transactions: TransactionRepository;
  now?: () => Date;
};

export function createOrderService(deps: OrderServiceDeps): OrderService {
  const { config, orders, transactions } = deps;
  const now = deps.now ?? (() => new Date());

  function summary(order: Order): OrderPaymentSummary {
    const { paidMinor, transactionCount } = transactions.summarizeOrder(order.orderId);
    return {
      totalAmountMinor: order.totalAmountMinor,
      paidMinor,
      remainingMinor: Math.max(0, order.totalAmountMinor - paidMinor),
      overpaidMinor: Math.max(0, paidMinor - order.totalAmountMinor),
      currency: order.currency,
      status: order.status,
      transactionCount,
    };
  }

  function expiresAtFromNow(created: Date): string | null {
    if (config.orderTtlMinutes <= 0) return null;
    return new Date(created.getTime() + config.orderTtlMinutes * 60_000).toISOString();
  }

  return {
    summary,
    create(input: CreateOrderInput): CreateOrderResult {
      const identity = typeof input.identity === "string" ? input.identity.trim() : "";
      if (identity === "") {
        return { ok: false, code: "MISSING_IDENTITY", message: "identity is required" };
      }
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return { ok: false, code: "INVALID_AMOUNT", message: "amount must be a positive number" };
      }
      const currency = (input.currency ?? config.defaultCurrency).toUpperCase();
      const totalAmountMinor = toMinor(input.amount, currency);
      if (totalAmountMinor <= 0) {
        return { ok: false, code: "INVALID_AMOUNT", message: "amount rounds to zero" };
      }

      const created = now();
      const identityHash = hashIdentity(identity, config.hashAlgorithm, config.identityNormalization);

      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
        const orderId = generateOrderId();
        if (!config.orderIdPattern.test(orderId)) continue;
        const order: Order = {
          orderId,
          identityHash,
          identityValue: identity,
          productReference: input.productReference ?? null,
          totalAmountMinor,
          currency,
          status: "PENDING",
          createdAt: created.toISOString(),
          expiresAt: expiresAtFromNow(created),
        };
        if (orders.insert(order)) return { ok: true, order };
      }

      return {
        ok: false,
        code: "ORDER_ID_GENERATION_FAILED",
        message: "could not generate an Order ID matching ORDER_ID_PATTERN",
      };
    },
    get(orderId: string): OrderDetail | null {
      const order = orders.findByOrderId(orderId);
      if (order === null) return null;
      return { order, summary: summary(order), transactions: transactions.listByOrderId(orderId) };
    },
    list(limit: number, offset: number): Order[] {
      return orders.listOrders(limit, offset);
    },
    count(): number {
      return orders.countOrders();
    },
  };
}
