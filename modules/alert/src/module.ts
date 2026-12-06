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
import type { AlertConfig } from "./config.ts";
import { loadAlertConfig, mergeAlertConfig, writeAlertConfig } from "./config.ts";
import type { TtsEngine } from "./tts.ts";
import { createTtsEngine } from "./tts.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_ROOT = resolve(HERE, "..");
const BROWSER_SOURCE_DIR = join(MODULE_ROOT, "browser-source");
const SOUNDS_DIR = join(MODULE_ROOT, "sounds");
const TTS_DIR = join(SOUNDS_DIR, "tts");
const CONTROL_HTML = join(BROWSER_SOURCE_DIR, "control.html");
const WIDGET_HTML = join(BROWSER_SOURCE_DIR, "widget.html");

const PING_INTERVAL_MS = 15000;
const JOB_TTL_MS = 120000;
const MAX_TTS_CHARS = 400;

export type AlertModuleOptions = {
  logger: Logger;
  configPath: string;
  debug?: boolean;
  now?: () => Date;
  // Tests can inject a fake engine; null forces TTS off regardless of config.
  tts?: TtsEngine | null;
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

function plainAmount(amountMinor: number | null, currency: string | null): string {
  if (amountMinor === null) return "";
  const code = currency ?? "THB";
  return fromMinor(amountMinor, code).toLocaleString("en-US", { maximumFractionDigits: 2 });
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

function renderTemplate(template: string, donation: AlertDonation, config: AlertConfig): string {
  const tokens: Record<string, string> = {
    donatorName: donation.donatorName,
    amount: plainAmount(donation.amountMinor, donation.currency),
    amountText: formatAmount(donation.amountMinor, donation.currency, config.currencySymbol) ?? "",
    message: donation.message ?? "",
    channel: donation.channel ?? "",
    currency: donation.currency ?? "",
  };
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in tokens ? tokens[key] : match,
  );
}

export function createAlertModule(options: AlertModuleOptions): AlertModule {
  const { logger } = options;
  const now = options.now ?? (() => new Date());
  const loaded = loadAlertConfig(options.configPath, { debug: options.debug });
  let config = loaded.config;
  // The environment can force the debug flag on. That override is in-memory
  // only, so keep the value that actually lives on disk separate: a settings
  // save must never write the override back to the file.
  let persistedConfig =
    options.debug === true ? loadAlertConfig(options.configPath).config : config;
  const broadcaster = createBroadcaster();

  // Builds the TTS engine from the current effective config. Tests can inject
  // their own engine through options.tts; null forces TTS off regardless of the
  // config so the no-TTS path can be exercised deterministically.
  function buildTts(): TtsEngine | null {
    if (options.tts !== undefined) return options.tts;
    if (!config.tts.enabled) return null;
    return createTtsEngine({
      logger,
      cacheDir: TTS_DIR,
      lang: config.tts.lang,
      slow: config.tts.slow,
      engine: config.tts.engine,
    });
  }

  let tts: TtsEngine | null = buildTts();

  type Client = { res: ServerResponse; ping: NodeJS.Timeout };
  const clients = new Set<Client>();
  const ttsJobs = new Map<string, Promise<string>>();
  let controlHtmlCache: string | null = null;
  let widgetHtmlCache: string | null = null;

  function readHtml(path: string, cache: string | null, label: string): string {
    if (cache !== null) return cache;
    try {
      return readFileSync(path, "utf8");
    } catch {
      return (
        `<!doctype html><meta charset="utf-8"><title>EasyBridge Alert</title>` +
        `<body style="font-family:system-ui;background:#141415;color:#ededed">` +
        `<p>The ${label} file is missing. Reinstall the alert module.</p>`
      );
    }
  }

  // Writes one SSE frame straight to every connected browser source. Transport
  // frames (config, skip) bypass the broadcaster on purpose, so they never enter
  // the alert history or the event log.
  function broadcastFrame(payload: unknown): void {
    const frame = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of clients) {
      if (client.res.writableEnded) continue;
      try {
        client.res.write(frame);
      } catch {
        // Socket is going away; its close handler performs the cleanup.
      }
    }
  }

  // Pushes the effective config to every connected widget and the control panel
  // so their live UI updates immediately.
  function broadcastConfig(): void {
    broadcastFrame({ type: "config", config });
  }

  function startTtsJob(eventId: string, text: string): void {
    if (tts === null) return;
    const job = tts.synthesize(text);
    ttsJobs.set(eventId, job);
    const timer = setTimeout(() => ttsJobs.delete(eventId), JOB_TTL_MS);
    timer.unref();
    job.catch((error: unknown) => {
      logger.warn("alert tts synthesis failed", {
        eventId,
        message: error instanceof Error ? error.message : String(error),
      });
    });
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

  function decorateAndPublish(donation: AlertDonation, type: AlertEvent["type"]): AlertEvent {
    const event = toAlertEvent(donation, type);
    if (tts !== null) {
      const text = renderTemplate(config.tts.template, donation, config).slice(0, MAX_TTS_CHARS);
      event.ttsText = text;
      event.ttsUrl = `/alert/tts/${event.id}`;
      startTtsJob(event.id, text);
    }
    broadcaster.publish(event);
    return event;
  }

  function notify(donation: AlertDonation): void {
    if (!config.enabled) {
      logger.debug("alert notify skipped (disabled)");
      return;
    }
    const event = decorateAndPublish(donation, "donation");
    logger.info("alert dispatched", {
      eventId: donation.eventId,
      subscribers: clients.size,
      amountMinor: donation.amountMinor,
      currency: donation.currency,
      tts: event.ttsUrl !== undefined,
    });
  }

  function register(app: FastifyInstance): void {
    logger.info("alert module registered", {
      config: loaded.path,
      loaded: loaded.loaded,
      error: loaded.error,
      enabled: config.enabled,
      debug: config.debug,
      tts: tts === null ? "off" : tts.available ? "ready" : "unavailable",
    });

    const serveControl = (_request: unknown, reply: FastifyReply): unknown => {
      controlHtmlCache = controlHtmlCache ?? readHtml(CONTROL_HTML, controlHtmlCache, "control page");
      return reply
        .type("text/html; charset=utf-8")
        .header("cache-control", "no-store")
        .send(controlHtmlCache);
    };
    const serveWidget = (_request: unknown, reply: FastifyReply): unknown => {
      widgetHtmlCache = widgetHtmlCache ?? readHtml(WIDGET_HTML, widgetHtmlCache, "widget page");
      return reply
        .type("text/html; charset=utf-8")
        .header("cache-control", "no-store")
        .send(widgetHtmlCache);
    };

    // Human-facing control panel and the OBS overlay are separate pages.
    app.get("/alert", serveControl);
    app.get("/alert/", serveControl);
    app.get("/alert/control", serveControl);
    app.get("/alert/control/", serveControl);
    app.get("/alert/widget", serveWidget);
    app.get("/alert/widget/", serveWidget);

    app.get("/alert/config", (_request, reply) => {
      return reply.header("cache-control", "no-store").send({
        ok: true,
        config,
        loaded: loaded.loaded,
        configPath: loaded.path,
        error: loaded.error,
        subscribers: clients.size,
        ttsAvailable: tts !== null && tts.available,
        ttsReason: tts === null ? null : tts.reason,
      });
    });

    // Persists a settings change from the control panel. Values are validated
    // and clamped exactly like a config file load, so the panel can never write
    // a broken config; the change is applied live and pushed to every client.
    app.post("/alert/config", (request, reply) => {
      const body =
        typeof request.body === "object" && request.body !== null && !Array.isArray(request.body)
          ? (request.body as Record<string, unknown>)
          : {};
      const raw = typeof body.config === "object" && body.config !== null ? body.config : body;
      // Merge onto the on-disk config so an env-forced debug value never leaks
      // into the file, then apply the override to the live config only.
      const toPersist = mergeAlertConfig(persistedConfig, raw);
      const next = options.debug === true ? { ...toPersist, debug: true } : toPersist;
      const ttsChanged =
        next.tts.enabled !== config.tts.enabled ||
        next.tts.engine !== config.tts.engine ||
        next.tts.lang !== config.tts.lang ||
        next.tts.slow !== config.tts.slow;
      try {
        writeAlertConfig(loaded.path, toPersist);
      } catch (error) {
        return reply.status(500).send({
          ok: false,
          error: "CONFIG_WRITE_FAILED",
          message: error instanceof Error ? error.message : String(error),
        });
      }
      config = next;
      persistedConfig = toPersist;
      if (ttsChanged) tts = buildTts();
      broadcastConfig();
      logger.info("alert config updated", {
        ttsEnabled: config.tts.enabled,
        ttsEngine: config.tts.engine,
        tts: tts === null ? "off" : tts.available ? "ready" : "unavailable",
      });
      return reply.send({
        ok: true,
        config,
        ttsAvailable: tts !== null && tts.available,
        ttsReason: tts === null ? null : tts.reason,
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

    function sendAudio(reply: FastifyReply, file: string): unknown {
      return reply
        .type("audio/mpeg")
        .header("cache-control", "no-store")
        .send(readFileSync(file));
    }

    // The widget requests this as soon as an event with a ttsUrl arrives; the
    // route waits for the (already running) synthesis job instead of redoing it.
    app.get("/alert/tts/:id", async (request, reply) => {
      const params = request.params as { id?: string };
      const id = params.id ?? "";
      if (!/^[0-9a-fA-F-]{6,64}$/.test(id)) {
        return reply.status(400).send({ ok: false, error: "INVALID_ID" });
      }
      if (tts === null) {
        return reply.status(503).send({ ok: false, error: "TTS_DISABLED" });
      }
      const job = ttsJobs.get(id);
      if (job === undefined) {
        return reply.status(404).send({ ok: false, error: "TTS_NOT_FOUND" });
      }
      try {
        const file = await job;
        return sendAudio(reply, file);
      } catch (error) {
        return reply.status(502).send({
          ok: false,
          error: "TTS_FAILED",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });

    // Control-panel preview: synthesize arbitrary text on demand.
    app.post("/alert/tts/preview", async (request, reply) => {
      if (tts === null) {
        return reply.status(503).send({ ok: false, error: "TTS_DISABLED" });
      }
      if (!tts.available) {
        return reply
          .status(503)
          .send({ ok: false, error: "TTS_UNAVAILABLE", message: tts.reason });
      }
      const body =
        typeof request.body === "object" && request.body !== null && !Array.isArray(request.body)
          ? (request.body as Record<string, unknown>)
          : {};
      const text = pickString(body.text, "").slice(0, MAX_TTS_CHARS);
      if (text === "") {
        return reply.status(400).send({ ok: false, error: "TEXT_REQUIRED" });
      }
      try {
        const file = await tts.synthesize(text);
        return sendAudio(reply, file);
      } catch (error) {
        return reply.status(502).send({
          ok: false,
          error: "TTS_FAILED",
          message: error instanceof Error ? error.message : String(error),
        });
      }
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
        message: pickString(body.message, "This is a test alert from the control panel."),
        amountMinor,
        currency,
        channel: pickString(body.channel, "TRUEWALLET_ANGPAO"),
        occurredAt: stamp,
        receivedAt: stamp,
      };
      const event = decorateAndPublish(donation, "test");
      return reply.status(202).send({ ok: true, event, subscribers: clients.size });
    });

    // Control-panel action: tell every open widget to skip the alert it is
    // showing right now (and stop its audio) so the next queued donation shows.
    // This is a transport-only frame and never enters the alert history.
    app.post("/alert/skip", (_request, reply) => {
      broadcastFrame({ type: "skip" });
      logger.info("alert skip requested", { subscribers: clients.size });
      return reply.send({ ok: true, subscribers: clients.size });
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
