import Fastify from "fastify";
import type { FastifyError, FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import type { AlertModule } from "../alerts/sink.ts";
import type { Config } from "../config/index.ts";
import type { Logger } from "../logging/logger.ts";
import { fromMinor } from "../money.ts";
import type { OrderRepository } from "../orders/repository.ts";
import { createOrderService } from "../orders/service.ts";
import { createSettlementService } from "../payments/settlement.ts";
import type { TransactionFilter, TransactionRepository } from "../transactions/repository.ts";
import type {
  Order,
  OrderPaymentSummary,
  Transaction,
  TransactionStatus,
  WebhookEvent,
} from "../types.ts";
import { createWebhookIngestor } from "../webhook/handler.ts";
import type { EventRepository } from "../webhook/repository.ts";
import { checkWebhookSecret, collectProvidedSecrets } from "../webhook/security.ts";
import { createTokenGuard } from "./auth.ts";

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export type AppDeps = {
  config: Config;
  repository: EventRepository;
  logger: Logger;
  db?: DatabaseSync;
  orders?: OrderRepository;
  transactions?: TransactionRepository;
  alert?: AlertModule;
  now?: () => Date;
  version?: string;
};

const TRANSACTION_STATUSES: readonly TransactionStatus[] = ["CONFIRMED", "UNMATCHED", "REJECTED"];

function isTransactionStatus(value: string | undefined): value is TransactionStatus {
  return value !== undefined && (TRANSACTION_STATUSES as readonly string[]).includes(value);
}

function readHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function readQueryParam(query: unknown, key: string): string | undefined {
  if (typeof query !== "object" || query === null) return undefined;
  const value = (query as Record<string, unknown>)[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function readInteger(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const { config, repository, logger } = deps;
  let orderService = undefined as ReturnType<typeof createOrderService> | undefined;
  let settlement = undefined as ReturnType<typeof createSettlementService> | undefined;
  if (deps.orders !== undefined && deps.transactions !== undefined) {
    orderService = createOrderService({
      config,
      orders: deps.orders,
      transactions: deps.transactions,
      now: deps.now,
    });
    if (deps.db !== undefined) {
      settlement = createSettlementService({
        db: deps.db,
        orders: deps.orders,
        transactions: deps.transactions,
        logger,
        now: deps.now,
      });
    }
  }
  const ingest = createWebhookIngestor({
    config,
    repository,
    logger,
    settlement,
    alert: deps.alert,
    now: deps.now,
  });
  const version = deps.version ?? "0.1.0";
  const startedAt = Date.now();

  const app = Fastify({ logger: false, bodyLimit: 256 * 1024 });

  // Accept any content type; parse the raw string as JSON and fall back to
  // handing the raw text to the route so it can answer 400 INVALID_JSON.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("*", { parseAs: "string" }, (_request, body, done) => {
    const text = body as string;
    if (text.trim() === "") {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      done(null, text);
    }
  });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) {
      logger.error("request failed", { code: error.code, message: error.message });
    }
    return reply
      .status(statusCode)
      .send({ ok: false, error: error.code ?? "INTERNAL_ERROR", message: error.message });
  });

  function serializeEvent(event: WebhookEvent): Record<string, unknown> {
    let payload: unknown = null;
    try {
      payload = JSON.parse(event.payloadJson);
    } catch {
      payload = null;
    }
    const currency = event.currency ?? config.defaultCurrency;
    return {
      eventId: event.eventId,
      sourceEventId: event.sourceEventId,
      referenceNo: event.referenceNo,
      channel: event.channel,
      donatorName: event.donatorName,
      message: event.message,
      amountMinor: event.amountMinor,
      amount: event.amountMinor === null ? null : fromMinor(event.amountMinor, currency),
      currency: event.currency,
      occurredAt: event.occurredAt,
      receivedAt: event.receivedAt,
      classification: event.classification,
      classificationReason: event.classificationReason,
      processingStatus: event.processingStatus,
      errorCode: event.errorCode,
      payload,
    };
  }

  function serializeOrder(order: Order): Record<string, unknown> {
    return {
      orderId: order.orderId,
      identityHash: order.identityHash,
      identityValue: order.identityValue,
      product: order.productReference,
      totalAmountMinor: order.totalAmountMinor,
      totalAmount: fromMinor(order.totalAmountMinor, order.currency),
      currency: order.currency,
      status: order.status,
      createdAt: order.createdAt,
      expiresAt: order.expiresAt,
    };
  }

  function serializeSummary(summary: OrderPaymentSummary): Record<string, unknown> {
    return {
      totalAmountMinor: summary.totalAmountMinor,
      totalAmount: fromMinor(summary.totalAmountMinor, summary.currency),
      paidMinor: summary.paidMinor,
      paid: fromMinor(summary.paidMinor, summary.currency),
      remainingMinor: summary.remainingMinor,
      remaining: fromMinor(summary.remainingMinor, summary.currency),
      overpaidMinor: summary.overpaidMinor,
      overpaid: fromMinor(summary.overpaidMinor, summary.currency),
      currency: summary.currency,
      status: summary.status,
      transactionCount: summary.transactionCount,
    };
  }

  function serializeTransaction(transaction: Transaction): Record<string, unknown> {
    return {
      transactionId: transaction.transactionId,
      orderId: transaction.orderId,
      amountMinor: transaction.amountMinor,
      amount: fromMinor(transaction.amountMinor, transaction.currency),
      currency: transaction.currency,
      status: transaction.status,
      sourceEventId: transaction.sourceEventId,
      receivedAt: transaction.receivedAt,
      processedAt: transaction.processedAt,
    };
  }

  app.get("/api/v1/health", async () => ({
    ok: true,
    status: "ok",
    version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    time: new Date().toISOString(),
  }));

  app.post("/webhook/easydonate", async (request, reply) => {
    const provided = collectProvidedSecrets({
      header: readHeader(request.headers["x-easybridge-secret"]),
      authorization: readHeader(request.headers.authorization),
      query: readQueryParam(request.query, "secret"),
    });
    const secretCheck = checkWebhookSecret(config.webhookSecret, provided);
    if (!secretCheck.ok) {
      logger.warn("webhook unauthorized", { url: request.url });
      return reply
        .status(401)
        .send({ ok: false, error: secretCheck.code, message: "invalid webhook secret" });
    }

    if (typeof request.body !== "object" || request.body === null || Array.isArray(request.body)) {
      logger.warn("webhook malformed body", { url: request.url });
      return reply
        .status(400)
        .send({ ok: false, error: "INVALID_JSON", message: "request body must be a JSON object" });
    }

    const outcome = ingest(request.body);
    const status = outcome.duplicate ? 200 : 202;
    return reply.status(status).send({ ok: true, ...outcome });
  });

  const guard = createTokenGuard(config.apiToken, logger);

  app.get("/api/v1/events", { preHandler: guard }, async (request) => {
    const limit = readInteger(readQueryParam(request.query, "limit"), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = readInteger(readQueryParam(request.query, "offset"), 0, 0, Number.MAX_SAFE_INTEGER);
    const events = repository.listEvents(limit, offset);
    return {
      ok: true,
      total: repository.countEvents(),
      limit,
      offset,
      events: events.map(serializeEvent),
    };
  });

  app.get("/api/v1/events/:eventId", { preHandler: guard }, async (request, reply) => {
    const params = request.params as { eventId?: string };
    const eventId = params.eventId ?? "";
    const event = repository.findByEventId(eventId);
    if (event === null) {
      return reply.status(404).send({ ok: false, error: "NOT_FOUND", message: "event not found" });
    }
    return reply.status(200).send({ ok: true, event: serializeEvent(event) });
  });

  const ordersDisabled = { ok: false, error: "ORDERS_DISABLED", message: "order management is not enabled" };

  app.post("/api/v1/orders", { preHandler: guard }, async (request, reply) => {
    if (orderService === undefined) return reply.status(501).send(ordersDisabled);
    if (typeof request.body !== "object" || request.body === null || Array.isArray(request.body)) {
      return reply
        .status(400)
        .send({ ok: false, error: "INVALID_JSON", message: "request body must be a JSON object" });
    }
    const body = request.body as Record<string, unknown>;
    const product =
      typeof body.product === "string"
        ? body.product
        : typeof body.productReference === "string"
          ? body.productReference
          : null;
    const result = orderService.create({
      identity: typeof body.identity === "string" ? body.identity : "",
      productReference: product,
      amount: typeof body.amount === "number" ? body.amount : Number(body.amount),
      currency: typeof body.currency === "string" ? body.currency : undefined,
    });
    if (!result.ok) {
      return reply.status(400).send({ ok: false, error: result.code, message: result.message });
    }
    return reply.status(201).send({
      ok: true,
      order_id: result.order.orderId,
      identity_hash: result.order.identityHash,
      total_amount: fromMinor(result.order.totalAmountMinor, result.order.currency),
      currency: result.order.currency,
      status: result.order.status,
      order: serializeOrder(result.order),
    });
  });

  app.get("/api/v1/orders", { preHandler: guard }, async (request, reply) => {
    if (orderService === undefined) return reply.status(501).send(ordersDisabled);
    const limit = readInteger(readQueryParam(request.query, "limit"), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = readInteger(readQueryParam(request.query, "offset"), 0, 0, Number.MAX_SAFE_INTEGER);
    return {
      ok: true,
      total: orderService.count(),
      limit,
      offset,
      orders: orderService.list(limit, offset).map(serializeOrder),
    };
  });

  app.get("/api/v1/orders/:orderId", { preHandler: guard }, async (request, reply) => {
    if (orderService === undefined) return reply.status(501).send(ordersDisabled);
    const params = request.params as { orderId?: string };
    const detail = orderService.get(params.orderId ?? "");
    if (detail === null) {
      return reply.status(404).send({ ok: false, error: "NOT_FOUND", message: "order not found" });
    }
    return reply.status(200).send({
      ok: true,
      order: serializeOrder(detail.order),
      payment: serializeSummary(detail.summary),
      transactions: detail.transactions.map(serializeTransaction),
    });
  });

  app.get("/api/v1/orders/:orderId/transactions", { preHandler: guard }, async (request, reply) => {
    if (orderService === undefined) return reply.status(501).send(ordersDisabled);
    const params = request.params as { orderId?: string };
    const detail = orderService.get(params.orderId ?? "");
    if (detail === null) {
      return reply.status(404).send({ ok: false, error: "NOT_FOUND", message: "order not found" });
    }
    return reply.status(200).send({
      ok: true,
      orderId: detail.order.orderId,
      total: detail.transactions.length,
      transactions: detail.transactions.map(serializeTransaction),
    });
  });

  const transactionsDisabled = {
    ok: false,
    error: "TRANSACTIONS_DISABLED",
    message: "transaction management is not enabled",
  };

  app.get("/api/v1/transactions", { preHandler: guard }, async (request, reply) => {
    if (deps.transactions === undefined) return reply.status(501).send(transactionsDisabled);
    const orderId = readQueryParam(request.query, "orderId");
    const statusRaw = readQueryParam(request.query, "status");
    const status = isTransactionStatus(statusRaw) ? statusRaw : undefined;
    const filter: TransactionFilter = {};
    if (orderId !== undefined) filter.orderId = orderId;
    if (status !== undefined) filter.status = status;
    const limit = readInteger(readQueryParam(request.query, "limit"), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = readInteger(readQueryParam(request.query, "offset"), 0, 0, Number.MAX_SAFE_INTEGER);
    return {
      ok: true,
      total: deps.transactions.countTransactions(filter),
      limit,
      offset,
      transactions: deps.transactions.listTransactions(limit, offset, filter).map(serializeTransaction),
    };
  });

  app.get("/api/v1/transactions/:transactionId", { preHandler: guard }, async (request, reply) => {
    if (deps.transactions === undefined) return reply.status(501).send(transactionsDisabled);
    const params = request.params as { transactionId?: string };
    const transaction = deps.transactions.findByTransactionId(params.transactionId ?? "");
    if (transaction === null) {
      return reply
        .status(404)
        .send({ ok: false, error: "NOT_FOUND", message: "transaction not found" });
    }
    return reply.status(200).send({ ok: true, transaction: serializeTransaction(transaction) });
  });

  return app;
}
