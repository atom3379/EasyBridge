import type { DatabaseSync } from "node:sqlite";
import { isUniqueViolation } from "../database/errors.ts";
import type { Order, OrderStatus } from "../types.ts";

type Row = Record<string, unknown>;

const COLUMNS = `
  order_id, identity_hash, identity_value, product_reference,
  total_amount_minor, currency, status, created_at, expires_at
`;

const INSERT_SQL = `
INSERT INTO orders (
  order_id, identity_hash, identity_value, product_reference,
  total_amount_minor, currency, status, created_at, expires_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

export type OrderRepository = {
  insert(order: Order): boolean;
  findByOrderId(orderId: string): Order | null;
  listOrders(limit: number, offset: number): Order[];
  countOrders(): number;
  updateStatus(orderId: string, status: OrderStatus): boolean;
};

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toOrder(row: Row): Order {
  return {
    orderId: String(row.order_id),
    identityHash: String(row.identity_hash),
    identityValue: asStringOrNull(row.identity_value),
    productReference: asStringOrNull(row.product_reference),
    totalAmountMinor: Number(row.total_amount_minor),
    currency: String(row.currency),
    status: String(row.status) as OrderStatus,
    createdAt: String(row.created_at),
    expiresAt: asStringOrNull(row.expires_at),
  };
}

export function createOrderRepository(db: DatabaseSync): OrderRepository {
  const insertStatement = db.prepare(INSERT_SQL);
  const byIdStatement = db.prepare(`SELECT ${COLUMNS} FROM orders WHERE order_id = ?`);
  const listStatement = db.prepare(
    `SELECT ${COLUMNS} FROM orders ORDER BY id DESC LIMIT ? OFFSET ?`,
  );
  const countStatement = db.prepare("SELECT COUNT(*) AS total FROM orders");
  const updateStatusStatement = db.prepare("UPDATE orders SET status = ? WHERE order_id = ?");

  return {
    insert(order: Order): boolean {
      try {
        insertStatement.run(
          order.orderId,
          order.identityHash,
          order.identityValue,
          order.productReference,
          order.totalAmountMinor,
          order.currency,
          order.status,
          order.createdAt,
          order.expiresAt,
        );
        return true;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },
    findByOrderId(orderId: string): Order | null {
      const row = byIdStatement.get(orderId) as Row | undefined;
      return row === undefined ? null : toOrder(row);
    },
    listOrders(limit: number, offset: number): Order[] {
      const rows = listStatement.all(limit, offset) as Row[];
      return rows.map(toOrder);
    },
    countOrders(): number {
      const row = countStatement.get() as Row | undefined;
      return row === undefined ? 0 : Number(row.total);
    },
    updateStatus(orderId: string, status: OrderStatus): boolean {
      const result = updateStatusStatement.run(status, orderId);
      return Number(result.changes) > 0;
    },
  };
}
