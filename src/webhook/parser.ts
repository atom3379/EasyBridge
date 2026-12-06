import { createHash } from "node:crypto";
import type { NormalizedDonation, RawWebhook } from "../types.ts";
import { toMinor } from "../money.ts";

const REFERENCE_KEYS = ["referenceNo", "reference_no", "refNo", "reference", "ref"];
const CHANNEL_KEYS = ["channelName", "channel_name", "channel"];
const NAME_KEYS = ["donatorName", "donator_name", "name"];
const MESSAGE_KEYS = ["donateMessage", "donate_message", "message"];
const AMOUNT_KEYS = ["amount"];
const TIME_KEYS = ["time", "timestamp", "createdAt", "created_at", "date"];
const CURRENCY_KEYS = ["currency"];

export type ExtractedFields = {
  referenceNo: string | null;
  channel: string | null;
  donatorName: string | null;
  message: string | null;
  amountMinor: number | null;
  currency: string | null;
  occurredAt: string | null;
  receivedAt: string;
  raw: RawWebhook;
};

export type WebhookParseSuccess = {
  ok: true;
  sourceEventId: string;
  donation: NormalizedDonation;
};

export type WebhookParseFailure = {
  ok: false;
  code: string;
  reason: string;
  sourceEventId: string | null;
  fields: ExtractedFields;
};

export type WebhookParseResult = WebhookParseSuccess | WebhookParseFailure;

export type ParserOptions = {
  defaultCurrency: string;
  now?: () => Date;
};

export function isPlainObject(value: unknown): value is RawWebhook {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickString(raw: RawWebhook, keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") return trimmed;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function pickNumber(raw: RawWebhook, keys: string[]): number | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function normalizeTime(value: string | null): string | null {
  if (value === null) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

function deriveEventId(fields: ExtractedFields): string {
  const canonical = JSON.stringify([
    fields.channel,
    fields.donatorName,
    fields.message,
    fields.amountMinor,
    fields.occurredAt,
  ]);
  const digest = createHash("sha256").update(canonical, "utf8").digest("hex");
  return `derived:${digest.slice(0, 32)}`;
}

export function extractFields(raw: RawWebhook, options: ParserOptions): ExtractedFields {
  const now = options.now ?? (() => new Date());
  const amount = pickNumber(raw, AMOUNT_KEYS);
  const currency = (pickString(raw, CURRENCY_KEYS) ?? options.defaultCurrency).toUpperCase();
  return {
    referenceNo: pickString(raw, REFERENCE_KEYS),
    channel: pickString(raw, CHANNEL_KEYS),
    donatorName: pickString(raw, NAME_KEYS),
    message: pickString(raw, MESSAGE_KEYS),
    amountMinor: amount === null ? null : toMinor(amount, currency),
    currency,
    occurredAt: normalizeTime(pickString(raw, TIME_KEYS)),
    receivedAt: now().toISOString(),
    raw,
  };
}

export function parseWebhook(raw: unknown, options: ParserOptions): WebhookParseResult {
  if (!isPlainObject(raw)) {
    const now = options.now ?? (() => new Date());
    return {
      ok: false,
      code: "INVALID_BODY",
      reason: "request body must be a JSON object",
      sourceEventId: null,
      fields: {
        referenceNo: null,
        channel: null,
        donatorName: null,
        message: null,
        amountMinor: null,
        currency: options.defaultCurrency.toUpperCase(),
        occurredAt: null,
        receivedAt: now().toISOString(),
        raw: {},
      },
    };
  }

  const fields = extractFields(raw, options);
  const sourceEventId = fields.referenceNo ?? deriveEventId(fields);

  if (fields.donatorName === null) {
    return {
      ok: false,
      code: "MISSING_DONATOR_NAME",
      reason: "donatorName is required to classify the donation",
      sourceEventId,
      fields,
    };
  }

  if (fields.amountMinor === null || fields.amountMinor <= 0) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      reason: "amount must be a positive number",
      sourceEventId,
      fields,
    };
  }

  return {
    ok: true,
    sourceEventId,
    donation: {
      referenceNo: fields.referenceNo,
      channel: fields.channel,
      donatorName: fields.donatorName,
      message: fields.message ?? "",
      amountMinor: fields.amountMinor,
      currency: fields.currency ?? options.defaultCurrency.toUpperCase(),
      occurredAt: fields.occurredAt,
      receivedAt: fields.receivedAt,
      raw: fields.raw,
    },
  };
}
