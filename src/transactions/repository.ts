import type { DatabaseSync } from "node:sqlite";
import { isUniqueViolation } from "../database/errors.ts";
import type { Transaction, TransactionStatus } from "../types.ts";

type Row = Record<string, unknown>;

const COLUMNS = `
  transaction_id, order_id, amount_minor, currency, status,
  source_event_id, received_at, processed_at
`;

const INSERT_SQL = `
INSERT INTO transactions (
  transaction_id, order_id, amount_minor, currency, status,
  source_event_id, received_at, processed_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`;

export type TransactionFilter = {
  orderId?: string;
  status?: TransactionStatus;
};

export type OrderSettlement = {
  paidMinor: number;
  transactionCount: number;
};

export type TransactionRepository = {
  insert(transaction: Transaction): boolean;
  findByTransactionId(transactionId: string): Transaction | null;
  findBySourceEventId(sourceEventId: string): Transaction | null;
  listByOrderId(orderId: string): Transaction[];
  listTransactions(limit: number, offset: number, filter?: TransactionFilter): Transaction[];
  countTransactions(filter?: TransactionFilter): number;
  summarizeOrder(orderId: string): OrderSettlement;
};

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toTransaction(row: Row): Transaction {
  return {
    transactionId: String(row.transaction_id),
    orderId: asStringOrNull(row.order_id),
    amountMinor: Number(row.amount_minor),
    currency: String(row.currency),
    status: String(row.status) as TransactionStatus,
    sourceEventId: asStringOrNull(row.source_event_id),
    receivedAt: String(row.received_at),
    processedAt: asStringOrNull(row.processed_at),
  };
}

function buildFilter(filter: TransactionFilter | undefined): { clause: string; params: (string | number)[] } {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (filter?.orderId !== undefined) {
    conditions.push("order_id = ?");
    params.push(filter.orderId);
  }
  if (filter?.status !== undefined) {
    conditions.push("status = ?");
    params.push(filter.status);
  }
  return {
    clause: conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`,
    params,
  };
}

export function createTransactionRepository(db: DatabaseSync): TransactionRepository {
  const insertStatement = db.prepare(INSERT_SQL);
  const byIdStatement = db.prepare(
    `SELECT ${COLUMNS} FROM transactions WHERE transaction_id = ?`,
  );
  const bySourceStatement = db.prepare(
    `SELECT ${COLUMNS} FROM transactions WHERE source_event_id = ?`,
  );
  const byOrderStatement = db.prepare(
    `SELECT ${COLUMNS} FROM transactions WHERE order_id = ? ORDER BY id ASC`,
  );
  const orderStatsStatement = db.prepare(
    `SELECT COALESCE(SUM(amount_minor), 0) AS paid, COUNT(*) AS total
     FROM transactions WHERE order_id = ? AND status = 'CONFIRMED'`,
  );

  return {
    insert(transaction: Transaction): boolean {
      try {
        insertStatement.run(
          transaction.transactionId,
          transaction.orderId,
          transaction.amountMinor,
          transaction.currency,
          transaction.status,
          transaction.sourceEventId,
          transaction.receivedAt,
          transaction.processedAt,
        );
        return true;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },
    findByTransactionId(transactionId: string): Transaction | null {
      const row = byIdStatement.get(transactionId) as Row | undefined;
      return row === undefined ? null : toTransaction(row);
    },
    findBySourceEventId(sourceEventId: string): Transaction | null {
      const row = bySourceStatement.get(sourceEventId) as Row | undefined;
      return row === undefined ? null : toTransaction(row);
    },
    listByOrderId(orderId: string): Transaction[] {
      const rows = byOrderStatement.all(orderId) as Row[];
      return rows.map(toTransaction);
    },
    listTransactions(limit: number, offset: number, filter?: TransactionFilter): Transaction[] {
      const { clause, params } = buildFilter(filter);
      const statement = db.prepare(
        `SELECT ${COLUMNS} FROM transactions ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`,
      );
      const rows = statement.all(...params, limit, offset) as Row[];
      return rows.map(toTransaction);
    },
    countTransactions(filter?: TransactionFilter): number {
      const { clause, params } = buildFilter(filter);
      const statement = db.prepare(`SELECT COUNT(*) AS total FROM transactions ${clause}`);
      const row = statement.get(...params) as Row | undefined;
      return row === undefined ? 0 : Number(row.total);
    },
    summarizeOrder(orderId: string): OrderSettlement {
      const row = orderStatsStatement.get(orderId) as Row | undefined;
      if (row === undefined) return { paidMinor: 0, transactionCount: 0 };
      return { paidMinor: Number(row.paid), transactionCount: Number(row.total) };
    },
  };
}
