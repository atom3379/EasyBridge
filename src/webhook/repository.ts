import type { DatabaseSync } from "node:sqlite";
import { isUniqueViolation } from "../database/errors.ts";
import type { Classification, ProcessingStatus, WebhookEvent } from "../types.ts";

type Row = Record<string, unknown>;

const INSERT_SQL = `
INSERT INTO webhook_events (
  event_id, source_event_id, reference_no, channel, donator_name, message,
  amount_minor, currency, occurred_at, received_at, classification,
  classification_reason, processing_status, error_code, payload_json
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_COLUMNS = `
  event_id, source_event_id, reference_no, channel, donator_name, message,
  amount_minor, currency, occurred_at, received_at, classification,
  classification_reason, processing_status, error_code, payload_json
`;

export type EventRepository = {
  insert(event: WebhookEvent): boolean;
  findBySourceEventId(sourceEventId: string): WebhookEvent | null;
  findByEventId(eventId: string): WebhookEvent | null;
  listEvents(limit: number, offset: number): WebhookEvent[];
  countEvents(): number;
  close(): void;
};

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumberOrNull(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return null;
}

function toEvent(row: Row): WebhookEvent {
  return {
    eventId: String(row.event_id),
    sourceEventId: String(row.source_event_id),
    referenceNo: asStringOrNull(row.reference_no),
    channel: asStringOrNull(row.channel),
    donatorName: asStringOrNull(row.donator_name),
    message: asStringOrNull(row.message),
    amountMinor: asNumberOrNull(row.amount_minor),
    currency: asStringOrNull(row.currency),
    occurredAt: asStringOrNull(row.occurred_at),
    receivedAt: String(row.received_at),
    classification: String(row.classification) as Classification,
    classificationReason: String(row.classification_reason),
    processingStatus: String(row.processing_status) as ProcessingStatus,
    errorCode: asStringOrNull(row.error_code),
    payloadJson: String(row.payload_json),
  };
}

export function createEventRepository(db: DatabaseSync): EventRepository {
  const insertStatement = db.prepare(INSERT_SQL);
  const bySourceStatement = db.prepare(`SELECT ${SELECT_COLUMNS} FROM webhook_events WHERE source_event_id = ?`);
  const byEventStatement = db.prepare(`SELECT ${SELECT_COLUMNS} FROM webhook_events WHERE event_id = ?`);
  const listStatement = db.prepare(`SELECT ${SELECT_COLUMNS} FROM webhook_events ORDER BY id DESC LIMIT ? OFFSET ?`);
  const countStatement = db.prepare("SELECT COUNT(*) AS total FROM webhook_events");

  return {
    insert(event: WebhookEvent): boolean {
      try {
        insertStatement.run(
          event.eventId,
          event.sourceEventId,
          event.referenceNo,
          event.channel,
          event.donatorName,
          event.message,
          event.amountMinor,
          event.currency,
          event.occurredAt,
          event.receivedAt,
          event.classification,
          event.classificationReason,
          event.processingStatus,
          event.errorCode,
          event.payloadJson,
        );
        return true;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },
    findBySourceEventId(sourceEventId: string): WebhookEvent | null {
      const row = bySourceStatement.get(sourceEventId) as Row | undefined;
      return row === undefined ? null : toEvent(row);
    },
    findByEventId(eventId: string): WebhookEvent | null {
      const row = byEventStatement.get(eventId) as Row | undefined;
      return row === undefined ? null : toEvent(row);
    },
    listEvents(limit: number, offset: number): WebhookEvent[] {
      const rows = listStatement.all(limit, offset) as Row[];
      return rows.map(toEvent);
    },
    countEvents(): number {
      const row = countStatement.get() as Row | undefined;
      return row === undefined ? 0 : Number(row.total);
    },
    close(): void {
      db.close();
    },
  };
}
