import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// The Alert module's own configuration. It is deliberately independent from the
// Core config so the whole module can be deleted without touching Core.

export type AlertAnimation = "slide" | "fade" | "pop";

export type AlertTtsEngine = "auto" | "google" | "gtts";

export type AlertSoundConfig = {
  enabled: boolean;
  // Name of a file in modules/alert/sounds, served by /alert/sounds/:file. A
  // bundled "notify.wav" chime plays by default so an alert is audible without
  // any setup; set it to "" to run silent and rely on TTS alone.
  file: string;
  volume: number;
};

export type AlertTtsConfig = {
  enabled: boolean;
  engine: AlertTtsEngine;
  lang: string;
  slow: boolean;
  template: string;
  volume: number;
};

export type AlertConfig = {
  enabled: boolean;
  debug: boolean;
  displayDurationMs: number;
  animation: AlertAnimation;
  template: string;
  position: string;
  scale: number;
  accent: string;
  title: string;
  showAmount: boolean;
  showChannel: boolean;
  showMessage: boolean;
  currencySymbol: string;
  sound: AlertSoundConfig;
  tts: AlertTtsConfig;
};

export const ALERT_ANIMATIONS: readonly AlertAnimation[] = ["slide", "fade", "pop"];

export const ALERT_TTS_ENGINES: readonly AlertTtsEngine[] = ["auto", "google", "gtts"];

export const ALERT_POSITIONS: readonly string[] = [
  "center",
  "bottom-center",
  "bottom-left",
  "bottom-right",
  "top-center",
  "top-left",
  "top-right",
];

export const DEFAULT_TTS_TEMPLATE = "\u0E02\u0E2D\u0E1A\u0E04\u0E38\u0E13 {donatorName} \u0E17\u0E35\u0E48\u0E2A\u0E19\u0E31\u0E1A\u0E2A\u0E19\u0E38\u0E19 {amount} \u0E1A\u0E32\u0E17";

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  enabled: true,
  debug: false,
  displayDurationMs: 7000,
  animation: "slide",
  template: "classic",
  position: "center",
  scale: 1.4,
  accent: "#4cc38a",
  title: "New support",
  showAmount: true,
  showChannel: false,
  showMessage: true,
  currencySymbol: "\u0E3F",
  sound: { enabled: true, file: "notify.wav", volume: 0.8 },
  tts: { enabled: true, engine: "auto", lang: "th", slow: false, template: DEFAULT_TTS_TEMPLATE, volume: 1 },
};

export type AlertConfigLoadResult = {
  config: AlertConfig;
  path: string;
  loaded: boolean;
  error: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

function pickNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickHexColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value.trim())
    ? value.trim()
    : fallback;
}

function applyRaw(config: AlertConfig, raw: Record<string, unknown>): void {
  config.enabled = pickBool(raw.enabled, config.enabled);
  config.debug = pickBool(raw.debug, config.debug);
  config.displayDurationMs = pickNumber(raw.displayDurationMs, config.displayDurationMs, 1000, 60000);
  config.animation = pickEnum(raw.animation, ALERT_ANIMATIONS, config.animation);
  config.template = pickString(raw.template, config.template);
  config.position = pickEnum(raw.position, ALERT_POSITIONS, config.position);
  config.scale = pickNumber(raw.scale, config.scale, 0.5, 3);
  config.accent = pickHexColor(raw.accent, config.accent);
  config.title = pickString(raw.title, config.title);
  config.showAmount = pickBool(raw.showAmount, config.showAmount);
  config.showChannel = pickBool(raw.showChannel, config.showChannel);
  config.showMessage = pickBool(raw.showMessage, config.showMessage);
  config.currencySymbol = pickString(raw.currencySymbol, config.currencySymbol);
  const sound = asRecord(raw.sound);
  if (sound !== null) {
    config.sound.enabled = pickBool(sound.enabled, config.sound.enabled);
    config.sound.file = pickString(sound.file, config.sound.file);
    config.sound.volume = pickNumber(sound.volume, config.sound.volume, 0, 1);
  }
  const tts = asRecord(raw.tts);
  if (tts !== null) {
    config.tts.enabled = pickBool(tts.enabled, config.tts.enabled);
    config.tts.engine = pickEnum(tts.engine, ALERT_TTS_ENGINES, config.tts.engine);
    config.tts.lang = pickString(tts.lang, config.tts.lang);
    config.tts.slow = pickBool(tts.slow, config.tts.slow);
    config.tts.template = pickString(tts.template, config.tts.template);
    config.tts.volume = pickNumber(tts.volume, config.tts.volume, 0, 1);
  }
}

// Applies a patch (for example from the control panel) onto a copy of the
// given config. Unknown keys are ignored and every value is validated and
// clamped exactly like a config file load, so the control panel can never
// write a broken config.
export function mergeAlertConfig(base: AlertConfig, raw: unknown): AlertConfig {
  const next = structuredClone(base);
  const record = asRecord(raw);
  if (record !== null) applyRaw(next, record);
  return next;
}

// Persists the full effective config next to the one that was loaded.
export function writeAlertConfig(path: string, config: AlertConfig): void {
  writeFileSync(resolve(process.cwd(), path), `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

// Loads the alert config, falling back to defaults for anything missing or
// invalid. A missing or broken file is not fatal: the module still serves the
// defaults and reports the reason so it can be shown in debug mode.
export function loadAlertConfig(
  path: string,
  options: { debug?: boolean } = {},
): AlertConfigLoadResult {
  const absolute = resolve(process.cwd(), path);
  const config = structuredClone(DEFAULT_ALERT_CONFIG);
  let loaded = false;
  let error: string | null = null;
  try {
    const raw = asRecord(JSON.parse(readFileSync(absolute, "utf8")));
    if (raw === null) {
      error = "config root must be a JSON object";
    } else {
      applyRaw(config, raw);
      loaded = true;
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  if (options.debug === true) config.debug = true;
  return { config, path: absolute, loaded, error };
}
