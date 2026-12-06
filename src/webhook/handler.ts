import { randomUUID } from "node:crypto";
import type { AlertModule } from "../alerts/sink.ts";
import type { Config } from "../config/index.ts";
import type { Logger } from "../logging/logger.ts";
import type { SettlementService } from "../payments/settlement.ts";
import type { Classification, OrderStatus, ProcessingStatus, WebhookEvent } from "../types.ts";
import { classifyDonation } from "./classifier.ts";
import { parseWebhook } from "./parser.ts";
import type { EventRepository } from "./repository.ts";

export type IngestOutcome = {
  status: ProcessingStatus;
  eventId: string;
  classification: Classification;
  duplicate: boolean;
  reason: string;
  errorCode: string | null;
  orderStatus?: OrderStatus | null;
  transactionId?: string | null;
  settlementError?: string | null;
};

export type WebhookIngestor = (raw: unknown) => IngestOutcome;

export type IngestorDeps = {
  config: Config;
  repository: EventRepository;
  logger: Logger;
  settlement?: SettlementService;
  alert?: AlertModule;
  now?: () => Date;
};

function stringifyPayload(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "{}";
  } catch {
    return "{}";
  }
}

export function createWebhookIngestor(deps: IngestorDeps): WebhookIngestor {
  const { config, repository, logger } = deps;

  function duplicateOutcome(existing: WebhookEvent): IngestOutcome {
    return {
      status: "DUPLICATE",
      eventId: existing.eventId,
      classification: existing.classification,
      duplicate: true,
      reason: existing.classificationReason,
      errorCode: existing.errorCode,
    };
  }

  return function ingest(raw: unknown): IngestOutcome {
    const parsed = parseWebhook(raw, {
      defaultCurrency: config.defaultCurrency,
      now: deps.now,
    });

    if (!parsed.ok) {
      const eventId = randomUUID();
      const sourceEventId = parsed.sourceEventId ?? `anon:${eventId}`;
      const existing = repository.findBySourceEventId(sourceEventId);
      if (existing !== null) return duplicateOutcome(existing);

      const rejected: WebhookEvent = {
        eventId,
        sourceEventId,
        referenceNo: parsed.fields.referenceNo,
        channel: parsed.fields.channel,
        donatorName: parsed.fields.donatorName,
        message: parsed.fields.message,
        amountMinor: parsed.fields.amountMinor,
        currency: parsed.fields.currency,
        occurredAt: parsed.fields.occurredAt,
        receivedAt: parsed.fields.receivedAt,
        classification: "INVALID",
        classificationReason: parsed.reason,
        processingStatus: "REJECTED",
        errorCode: parsed.code,
        payloadJson: stringifyPayload(parsed.fields.raw),
      };

      if (!repository.insert(rejected)) {
        const clash = repository.findBySourceEventId(sourceEventId);
        if (clash !== null) return duplicateOutcome(clash);
      }

      logger.warn("webhook rejected", { eventId, code: parsed.code });
      return {
        status: "REJECTED",
        eventId,
        classification: "INVALID",
        duplicate: false,
        reason: parsed.reason,
        errorCode: parsed.code,
      };
    }

    const { donation, sourceEventId } = parsed;
    const classified = classifyDonation(
      { donatorName: donation.donatorName, message: donation.message },
      {
        algorithm: config.hashAlgorithm,
        orderIdPattern: config.orderIdPattern,
        ambiguousAs: config.ambiguousAs,
      },
    );

    const existing = repository.findBySourceEventId(sourceEventId);
    if (existing !== null) return duplicateOutcome(existing);

    const isInvalid = classified.classification === "INVALID";
    const status: ProcessingStatus = isInvalid ? "REJECTED" : "RECORDED";
    const event: WebhookEvent = {
      eventId: randomUUID(),
      sourceEventId,
      referenceNo: donation.referenceNo,
      channel: donation.channel,
      donatorName: donation.donatorName,
      message: donation.message,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
      occurredAt: donation.occurredAt,
      receivedAt: donation.receivedAt,
      classification: classified.classification,
      classificationReason: classified.reason,
      processingStatus: status,
      errorCode: isInvalid ? "AMBIGUOUS_CLASSIFICATION" : null,
      payloadJson: stringifyPayload(donation.raw),
    };

    if (!repository.insert(event)) {
      const clash = repository.findBySourceEventId(sourceEventId);
      if (clash !== null) return duplicateOutcome(clash);
      throw new Error("failed to persist webhook event");
    }

    logger.info("webhook recorded", {
      eventId: event.eventId,
      classification: classified.classification,
      status,
    });

    let settlement = null as ReturnType<SettlementService["settle"]> | null;
    if (classified.classification === "TOPUP_CANDIDATE" && deps.settlement !== undefined) {
      settlement = deps.settlement.settle({
        orderId: donation.message.trim(),
        identityHash: donation.donatorName.trim(),
        amountMinor: donation.amountMinor,
        currency: donation.currency,
        sourceEventId,
        receivedAt: donation.receivedAt,
      });
    }

    // Support donations that match no order are routed to the optional Alert
    // module. Alert failures never affect the recorded event.
    if (classified.classification === "SUPPORT" && deps.alert !== undefined) {
      try {
        deps.alert.notify({
          eventId: event.eventId,
          sourceEventId,
          donatorName: donation.donatorName,
          message: donation.message,
          amountMinor: donation.amountMinor,
          currency: donation.currency,
          channel: donation.channel,
          occurredAt: donation.occurredAt,
          receivedAt: donation.receivedAt,
        });
      } catch (error) {
        logger.error("alert notify failed", {
          eventId: event.eventId,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      status,
      eventId: event.eventId,
      classification: classified.classification,
      duplicate: false,
      reason: classified.reason,
      errorCode: event.errorCode,
      orderStatus: settlement !== null && settlement.ok ? settlement.orderStatus : null,
      transactionId: settlement === null ? null : settlement.transactionId,
      settlementError: settlement !== null && !settlement.ok ? settlement.code : null,
    };
  };
}
