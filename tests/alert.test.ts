import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { FastifyInstance } from "fastify";
import type { AlertDonation, AlertModule } from "../src/alerts/sink.ts";
import { buildApp } from "../src/api/app.ts";
import { loadConfig } from "../src/config/index.ts";
import { openDatabase } from "../src/database/db.ts";
import { createLogger } from "../src/logging/logger.ts";
import { createOrderRepository } from "../src/orders/repository.ts";
import { createTransactionRepository } from "../src/transactions/repository.ts";
import { createEventRepository } from "../src/webhook/repository.ts";
import { createBroadcaster } from "../modules/alert/src/broadcaster.ts";
import { DEFAULT_ALERT_CONFIG, loadAlertConfig } from "../modules/alert/src/config.ts";
import { createAlertModule } from "../modules/alert/src/module.ts";
import { createTtsEngine } from "../modules/alert/src/tts.ts";

const COMMITTED_CONFIG = "modules/alert/config/alert.config.json";
const HASH = "b2ba3c74657140499eb5a130b42a1648a0069467"; // sha1(player123)
const NOW = (): Date => new Date("2026-12-07T00:00:00.000Z");

const SUPPORT_PAYLOAD = {
  referenceNo: "EZDN-ABC123456",
  channelName: "TRUEWALLET_ANGPAO",
  donatorName: "\u0E04\u0E38\u0E13\u0E1C\u0E39\u0E49\u0E21\u0E35\u0E43\u0E08\u0E43\u0E2A",
  donateMessage:
    "\u0E02\u0E2D\u0E43\u0E2B\u0E49\u0E2A\u0E15\u0E23\u0E35\u0E21\u0E40\u0E21\u0E2D\u0E23\u0E4C\u0E2A\u0E38\u0E02\u0E20\u0E32\u0E1E\u0E41\u0E02\u0E47\u0E07\u0E41\u0E23\u0E07\u0E01\u0E25\u0E32\u0E22",
  amount: 1000,
  time: "2024-01-15T10:30:00.000Z",
};

function createDeps(): {
  app: FastifyInstance;
  repository: ReturnType<typeof createEventRepository>;
} {
  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const orders = createOrderRepository(db);
  const transactions = createTransactionRepository(db);
  const logger = createLogger({ level: "error" });
  const app = buildApp({ config, repository, logger, db, orders, transactions, now: NOW });
  return { app, repository };
}

function createRecordingAlert(): { alert: AlertModule; calls: AlertDonation[] } {
  const calls: AlertDonation[] = [];
  return {
    calls,
    alert: {
      notify: (donation) => {
        calls.push(donation);
      },
      register: () => {},
      close: () => {},
    },
  };
}

test("alert config falls back to defaults for a missing file", () => {
  const result = loadAlertConfig("does/not/exist.json");
  assert.equal(result.loaded, false);
  assert.ok(result.error !== null);
  assert.deepEqual(result.config, DEFAULT_ALERT_CONFIG);
});

test("alert config applies overrides and clamps invalid values", () => {
  const dir = mkdtempSync(join(tmpdir(), "easybridge-alert-"));
  const path = join(dir, "alert.config.json");
  writeFileSync(
    path,
    JSON.stringify({
      displayDurationMs: 5,
      animation: "wobble",
      position: "middle",
      scale: 99,
      accent: "not-a-color",
      template: "banner",
      showChannel: true,
      sound: { enabled: true, file: "ping.mp3", volume: 9 },
      tts: { enabled: true, lang: "en", slow: true, volume: 5 },
    }),
  );
  const result = loadAlertConfig(path);
  assert.equal(result.loaded, true);
  assert.equal(result.config.displayDurationMs, 1000); // clamped to minimum
  assert.equal(result.config.animation, "slide"); // invalid enum -> default
  assert.equal(result.config.position, "center"); // invalid enum -> default
  assert.equal(result.config.scale, 3); // clamped to maximum
  assert.equal(result.config.accent, DEFAULT_ALERT_CONFIG.accent); // invalid hex -> default
  assert.equal(result.config.template, "banner"); // free-form string kept
  assert.equal(result.config.showChannel, true);
  assert.equal(result.config.sound.enabled, true);
  assert.equal(result.config.sound.file, "ping.mp3");
  assert.equal(result.config.sound.volume, 1); // clamped to maximum
  assert.equal(result.config.tts.enabled, true);
  assert.equal(result.config.tts.lang, "en");
  assert.equal(result.config.tts.slow, true);
  assert.equal(result.config.tts.volume, 1); // clamped to maximum
});

test("alert config debug flag forces debug on", () => {
  const result = loadAlertConfig(COMMITTED_CONFIG, { debug: true });
  assert.equal(result.config.debug, true);
});

test("broadcaster fans out events and caps history", () => {
  const broadcaster = createBroadcaster({ historyLimit: 2 });
  const received: string[] = [];
  const unsubscribe = broadcaster.subscribe((event) => received.push(event.id));

  broadcaster.publish(makeEvent("a"));
  broadcaster.publish(makeEvent("b"));
  broadcaster.publish(makeEvent("c"));

  assert.deepEqual(received, ["a", "b", "c"]);
  assert.equal(broadcaster.history().length, 2);
  assert.deepEqual(
    broadcaster.history().map((event) => event.id),
    ["b", "c"],
  );

  unsubscribe();
  broadcaster.publish(makeEvent("d"));
  assert.deepEqual(received, ["a", "b", "c"]);
});

test("broadcaster isolates a throwing subscriber", () => {
  const broadcaster = createBroadcaster();
  const received: string[] = [];
  broadcaster.subscribe(() => {
    throw new Error("boom");
  });
  broadcaster.subscribe((event) => received.push(event.id));
  broadcaster.publish(makeEvent("x"));
  assert.deepEqual(received, ["x"]);
});

test("SUPPORT donation notifies the alert module", async () => {
  const { alert, calls } = createRecordingAlert();
  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const app = buildApp({ config, repository, logger, alert, now: NOW });

  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: SUPPORT_PAYLOAD,
  });
  assert.equal(response.statusCode, 202);
  assert.equal(response.json().classification, "SUPPORT");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].donatorName, SUPPORT_PAYLOAD.donatorName);
  assert.equal(calls[0].amountMinor, 100000);
  assert.equal(calls[0].currency, "THB");
  assert.equal(calls[0].sourceEventId, "EZDN-ABC123456");
  await app.close();
});

test("TOPUP_CANDIDATE does not notify the alert module", async () => {
  const { alert, calls } = createRecordingAlert();
  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const app = buildApp({ config, repository, logger, alert, now: NOW });

  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: {
      referenceNo: "EZDN-TOPUP-1",
      channelName: "TRUEWALLET_ANGPAO",
      donatorName: HASH,
      donateMessage: "123456789012345",
      amount: 50,
      time: "2024-01-15T10:30:00.000Z",
    },
  });
  assert.equal(response.json().classification, "TOPUP_CANDIDATE");
  assert.equal(calls.length, 0);
  await app.close();
});

test("SUPPORT donation is recorded when no alert module is wired", async () => {
  const { app } = createDeps();
  const response = await app.inject({
    method: "POST",
    url: "/webhook/easydonate",
    payload: SUPPORT_PAYLOAD,
  });
  assert.equal(response.statusCode, 202);
  assert.equal(response.json().classification, "SUPPORT");
  await app.close();
});

test("alert module serves the overlay, config, test and sound routes", async () => {
  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const alert = createAlertModule({
    logger,
    configPath: COMMITTED_CONFIG,
    now: NOW,
  });
  const app = buildApp({ config, repository, logger, alert, now: NOW });
  alert.register(app);

  const page = await app.inject({ method: "GET", url: "/alert/" });
  assert.equal(page.statusCode, 200);
  assert.match(page.headers["content-type"] as string, /text\/html/);
  assert.match(page.body, /EasyBridge Alert/);
  assert.match(page.body, /Send test alert/); // /alert/ serves the control panel

  const control = await app.inject({ method: "GET", url: "/alert/control" });
  assert.equal(control.statusCode, 200);
  assert.match(control.body, /Send test alert/);

  const widget = await app.inject({ method: "GET", url: "/alert/widget" });
  assert.equal(widget.statusCode, 200);
  assert.match(widget.headers["content-type"] as string, /text\/html/);
  assert.match(widget.body, /alert-wrap/); // the widget overlay, not the control panel
  assert.doesNotMatch(widget.body, /Send test alert/);

  const effective = await app.inject({ method: "GET", url: "/alert/config" });
  assert.equal(effective.statusCode, 200);
  assert.equal(effective.json().loaded, true);
  assert.equal(effective.json().config.title, "New support");
  assert.equal(effective.json().config.currencySymbol, "\u0E3F");
  assert.equal(effective.json().config.position, "center");
  assert.equal(effective.json().config.scale, 1.4);

  const injected = await app.inject({
    method: "POST",
    url: "/alert/test",
    payload: { donatorName: "Smoke", amount: 25, currency: "THB" },
  });
  assert.equal(injected.statusCode, 202);
  const event = injected.json().event;
  assert.equal(event.type, "test");
  assert.equal(event.donatorName, "Smoke");
  assert.equal(event.amountText, "\u0E3F25.00");

  const history = await app.inject({ method: "GET", url: "/alert/history" });
  assert.equal(history.json().events.length, 1);
  assert.equal(history.json().events[0].id, event.id);

  const missing = await app.inject({ method: "GET", url: "/alert/sounds/nope.mp3" });
  assert.equal(missing.statusCode, 404);

  const traversal = await app.inject({ method: "GET", url: "/alert/sounds/..%2F..%2Fpackage.json" });
  assert.equal(traversal.statusCode, 404);

  alert.close();
  await app.close();
});

test("alert module synthesizes and serves TTS audio when enabled", async () => {
  const dir = mkdtempSync(join(tmpdir(), "easybridge-tts-"));
  const audio = join(dir, "clip.mp3");
  writeFileSync(audio, Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x00]));
  const spoken: string[] = [];
  const fakeTts = {
    available: true,
    reason: null,
    lang: "th",
    synthesize: async (text: string): Promise<string> => {
      spoken.push(text);
      return audio;
    },
  };

  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const alert = createAlertModule({
    logger,
    configPath: COMMITTED_CONFIG,
    now: NOW,
    tts: fakeTts,
  });
  const app = buildApp({ config, repository, logger, alert, now: NOW });
  alert.register(app);

  const injected = await app.inject({
    method: "POST",
    url: "/alert/test",
    payload: { donatorName: "TTS Fan", amount: 25, currency: "THB" },
  });
  assert.equal(injected.statusCode, 202);
  const event = injected.json().event;
  assert.equal(typeof event.ttsText, "string");
  assert.match(event.ttsText, /TTS Fan/);
  assert.equal(event.ttsUrl, "/alert/tts/" + event.id);
  assert.equal(spoken.length, 1);

  const audioResponse = await app.inject({ method: "GET", url: event.ttsUrl as string });
  assert.equal(audioResponse.statusCode, 200);
  assert.match(audioResponse.headers["content-type"] as string, /audio\/mpeg/);

  const badId = await app.inject({ method: "GET", url: "/alert/tts/nope" });
  assert.equal(badId.statusCode, 400);

  const preview = await app.inject({
    method: "POST",
    url: "/alert/tts/preview",
    payload: { text: "hello" },
  });
  assert.equal(preview.statusCode, 200);
  assert.equal(spoken.length, 2);

  alert.close();
  await app.close();
});

test("alert module disables TTS when the engine is unavailable", async () => {
  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const alert = createAlertModule({ logger, configPath: COMMITTED_CONFIG, now: NOW, tts: null });
  const app = buildApp({ config, repository, logger, alert, now: NOW });
  alert.register(app);

  const injected = await app.inject({
    method: "POST",
    url: "/alert/test",
    payload: { donatorName: "Silent", amount: 10, currency: "THB" },
  });
  const event = injected.json().event;
  assert.equal(event.ttsUrl, undefined);
  assert.equal(event.ttsText, undefined);

  const tts = await app.inject({ method: "GET", url: "/alert/tts/" + event.id });
  assert.equal(tts.statusCode, 503);

  alert.close();
  await app.close();
});

test("committed alert config ships with TTS enabled on the auto engine", () => {
  const result = loadAlertConfig(COMMITTED_CONFIG);
  assert.equal(result.loaded, true);
  assert.equal(result.config.tts.enabled, true);
  assert.equal(result.config.tts.engine, "auto");
});

test("skip route tells widgets to drop the current alert without recording one", async () => {
  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const alert = createAlertModule({ logger, configPath: COMMITTED_CONFIG, now: NOW });
  const app = buildApp({ config, repository, logger, alert, now: NOW });
  alert.register(app);

  const skip = await app.inject({ method: "POST", url: "/alert/skip" });
  assert.equal(skip.statusCode, 200);
  assert.equal(skip.json().ok, true);
  assert.equal(skip.json().subscribers, 0);

  // The skip frame is transport-only: it never enters the alert history.
  const history = await app.inject({ method: "GET", url: "/alert/history" });
  assert.equal(history.json().events.length, 0);

  alert.close();
  await app.close();
});

test("pure-Node Google TTS backend writes an MP3 without Python", async () => {
  const dir = mkdtempSync(join(tmpdir(), "easybridge-gtts-"));
  const logger = createLogger({ level: "error" });
  const requested: string[] = [];
  const fetchImpl = (async (url: string) => {
    requested.push(String(url));
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([0xff, 0xfb, 0x90, 0x00]).buffer,
    } as unknown as Response;
  }) as unknown as typeof fetch;

  const engine = createTtsEngine({
    logger,
    cacheDir: dir,
    lang: "th",
    slow: false,
    engine: "google",
    fetchImpl,
  });
  assert.equal(engine.available, true);
  const file = await engine.synthesize("\u0E2A\u0E27\u0E31\u0E2A\u0E14\u0E35");
  assert.ok(existsSync(file));
  assert.ok(statSync(file).size > 0);
  assert.equal(requested.length, 1);
  assert.match(requested[0], /translate_tts/);
  assert.match(requested[0], /tl=th/);
});

test("alert config route persists and clamps a settings change", async () => {
  const dir = mkdtempSync(join(tmpdir(), "easybridge-cfg-"));
  const path = join(dir, "alert.config.json");
  writeFileSync(path, readFileSync(COMMITTED_CONFIG, "utf8"));

  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const alert = createAlertModule({ logger, configPath: path, now: NOW });
  const app = buildApp({ config, repository, logger, alert, now: NOW });
  alert.register(app);

  const updated = await app.inject({
    method: "POST",
    url: "/alert/config",
    payload: { config: { scale: 2, tts: { enabled: false } } },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().config.scale, 2);
  assert.equal(updated.json().config.tts.enabled, false);

  const reread = await app.inject({ method: "GET", url: "/alert/config" });
  assert.equal(reread.json().config.scale, 2);
  assert.equal(reread.json().config.tts.enabled, false);
  assert.equal(loadAlertConfig(path).config.scale, 2); // written to disk

  const clamped = await app.inject({
    method: "POST",
    url: "/alert/config",
    payload: { config: { scale: 99 } },
  });
  assert.equal(clamped.statusCode, 200);
  assert.equal(clamped.json().config.scale, 3);

  alert.close();
  await app.close();
});

test("alert config route never persists an env-forced debug flag", async () => {
  const dir = mkdtempSync(join(tmpdir(), "easybridge-cfg-debug-"));
  const path = join(dir, "alert.config.json");
  writeFileSync(path, readFileSync(COMMITTED_CONFIG, "utf8"));

  const config = loadConfig({});
  const db = openDatabase(":memory:");
  const repository = createEventRepository(db);
  const logger = createLogger({ level: "error" });
  const alert = createAlertModule({ logger, configPath: path, now: NOW, debug: true });
  const app = buildApp({ config, repository, logger, alert, now: NOW });
  alert.register(app);

  const updated = await app.inject({
    method: "POST",
    url: "/alert/config",
    payload: { config: { scale: 2 } },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().config.debug, true); // effective config keeps the override
  assert.equal(loadAlertConfig(path).config.debug, false); // the file keeps its own value
  assert.equal(loadAlertConfig(path).config.scale, 2);

  alert.close();
  await app.close();
});

function makeEvent(id: string) {
  return {
    id,
    type: "donation" as const,
    title: "New support",
    donatorName: "Someone",
    message: null,
    amountText: "\u0E3F10.00",
    amountMinor: 1000,
    currency: "THB",
    channel: "TRUEWALLET_ANGPAO",
    occurredAt: "2026-12-07T00:00:00.000Z",
    receivedAt: "2026-12-07T00:00:00.000Z",
  };
}
