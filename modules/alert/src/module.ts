import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { AlertDonation, AlertModule } from "../../../src/alerts/sink.ts";
import type { Logger } from "../../../src/logging/logger.ts";
import { fromMinor, minorUnitsFor, toMinor } from "../../../src/money.ts";
import type { AlertEvent } from "./broadcaster.ts";
import { createBroadcaster } from "./broadcaster.ts";
import { loadAlertConfig } from "./config.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_ROOT = resolve(HERE, "..");
const BROWSER_SOURCE_DIR = join(MODULE_ROOT, "browser-source");
const SOUNDS_DIR = join(MODULE_ROOT, "sounds");
const INDEX_HTML = join(BROWSER_SOURCE_DIR, "index.html");

const PING_INTERVAL_MS = 15000;

export type AlertModuleOptions = {
  logger: Logger;
  configPath: string;
  debug?: boolean;
  now?: () => Date;
};

function contentTypeFor(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot === -1 ? "" : name.slice(dot).toLowerCase();
  switch (ext) {
    case ".mp3":
      return "audio/mpeg";
    case ".ogg":
      return "audio/ogg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
      return "audio/mp4";
    case ".flac":
      return "audio/flac";
    default:
      return "application/octet-stream";
  }
}

function formatAmount(
  amountMinor: number | null,
  currency: string | null,
  symbol: string,
): string | null {
  if (amountMinor === null) return null;
  const code = currency ?? "THB";
  const decimals = minorUnitsFor(code);
  const text = fromMinor(amountMinor, code).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${symbol}${text}`;
}

function pickString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

export function createAlertModule(options: AlertModuleOptions): AlertModule {
  const { logger } = options;
  const now = options.now ?? (() => new Date());
  const loaded = loadAlertConfig(options.configPath, { debug: options.debug });
  const config = loaded.config;
  const broadcaster = createBroadcaster();

  type Client = { res: ServerResponse; ping: NodeJS.Timeout };
  const clients = new Set<Client>();
  let indexHtmlCache: string | null = null;

  function readIndexHtml(): string {
    if (indexHtmlCache !== null) return indexHtmlCache;
    try {
      indexHtmlCache = readFileSync(INDEX_HTML, "utf8");
    } catch {
      indexHtmlCache =
        "<!doctype html><meta charset=\"utf-8\"><title>EasyBridge Alert</title>" +
        "<body style=\"font-family:system-ui;background:#141415;color:#ededed\">" +
        "<p>The browser source file is missing. Reinstall the alert module.</p>";
    }
    return indexHtmlCache;
  }

  function toAlertEvent(donation: AlertDonation, type: AlertEvent["type"]): AlertEvent {
    return {
      id: randomUUID(),
      type,
      title: config.title,
      donatorName: donation.donatorName,
      message: donation.message ?? null,
      amountText: formatAmount(donation.amountMinor, donation.currency, config.currencySymbol),
      amountMinor: donation.amountMinor,
      currency: donation.currency,
      channel: donation.channel,
      occurredAt: donation.occurredAt,
      receivedAt: donation.receivedAt,
    };
  }

  function notify(donation: AlertDonation): void {
    if (!config.enabled) {
      logger.debug("alert notify skipped (disabled)");
      return;
    }
    const event = toAlertEvent(donation, "donation");
    broadcaster.publish(event);
    logger.info("alert dispatched", {
      eventId: donation.eventId,
      subscribers: clients.size,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    });
  }

  function register(app: FastifyInstance): void {
    logger.info("alert module registered", {
      config: loaded.path,
      loaded: loaded.loaded,
      error: loaded.error,
      enabled: config.enabled,
      debug: config.debug,
    });

    const servePage = (_request: unknown, reply: FastifyReply): unknown => {
      return reply
        .type("text/html; charset=utf-8")
        .header("cache-control", "no-store")
        .send(readIndexHtml());
    };
    app.get("/alert", servePage);
    app.get("/alert/", servePage);

    app.get("/alert/config", (_request, reply) => {
      return reply.header("cache-control", "no-store").send({
        ok: true,
        config,
        loaded: loaded.loaded,
        configPath: loaded.path,
        error: loaded.error,
        subscribers: clients.size,
      });
    });

    app.get("/alert/history", (_request, reply) => {
      return reply
        .header("cache-control", "no-store")
        .send({ ok: true, events: broadcaster.history() });
    });

    // Server-Sent Events stream consumed by the OBS browser source.
    app.get("/alert/events", (request, reply) => {
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      res.write("retry: 3000\n\n");
      res.write(": ready\n\n");
      const ping = setInterval(() => {
        if (!res.writableEnded) res.write(": ping\n\n");
      }, PING_INTERVAL_MS);
      ping.unref();
      const client: Client = { res, ping };
      clients.add(client);
      const unsubscribe = broadcaster.subscribe((event) => {
        if (res.writableEnded) return;
        try {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        } catch {
          // Socket is going away; the close handler performs the cleanup.
        }
      });
      const cleanup = (): void => {
        clearInterval(ping);
        clients.delete(client);
        unsubscribe();
      };
      request.raw.on("close", cleanup);
      request.raw.on("error", cleanup);
    });

    app.get("/alert/sounds/:file", (request, reply) => {
      const params = request.params as { file?: string };
      const name = (params.file ?? "").replace(/^.*[\\/]/, "");
      if (name === "" || name === "." || name.includes("..")) {
        return reply.status(400).send({ ok: false, error: "INVALID_FILE" });
      }
      const full = join(SOUNDS_DIR, name);
      if (!existsSync(full)) {
        return reply.status(404).send({ ok: false, error: "SOUND_NOT_FOUND" });
      }
      return reply.type(contentTypeFor(name)).send(readFileSync(full));
    });

    // Debug convenience: inject a synthetic alert without a real webhook.
    app.post("/alert/test", (request, reply) => {
      const body =
        typeof request.body === "object" && request.body !== null && !Array.isArray(request.body)
          ? (request.body as Record<string, unknown>)
          : {};
      const currency = pickString(body.currency, "THB").toUpperCase();
      const amountMinor =
        typeof body.amountMinor === "number"
          ? Math.round(body.amountMinor)
          : toMinor(typeof body.amount === "number" ? body.amount : 100, currency);
      const stamp = now().toISOString();
      const donation: AlertDonation = {
        eventId: randomUUID(),
        sourceEventId: "test",
        donatorName: pickString(body.donatorName, "Test Donator"),
        message: pickString(body.message, "This is a test alert from the debug panel."),
        amountMinor,
        currency,
        channel: pickString(body.channel, "TRUEWALLET_ANGPAO"),
        occurredAt: stamp,
        receivedAt: stamp,
      };
      const event = toAlertEvent(donation, "test");
      broadcaster.publish(event);
      return reply.status(202).send({ ok: true, event, subscribers: clients.size });
    });
  }

  function close(): void {
    for (const client of clients) {
      clearInterval(client.ping);
      try {
        client.res.end();
      } catch {
        // Socket already closed.
      }
    }
    clients.clear();
  }

  return { notify, register, close };
}
