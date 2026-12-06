import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The Alert module's own configuration. It is deliberately independent from the
// Core config so the whole module can be deleted without touching Core.

export type AlertAnimation = "slide" | "fade" | "pop";

export type AlertSoundConfig = {
  enabled: boolean;
  file: string;
  volume: number;
};

export type AlertConfig = {
  enabled: boolean;
  debug: boolean;
  displayDurationMs: number;
  animation: AlertAnimation;
  template: string;
  position: string;
  accent: string;
  title: string;
  showAmount: boolean;
  showChannel: boolean;
  showMessage: boolean;
  currencySymbol: string;
  sound: AlertSoundConfig;
};

export const ALERT_ANIMATIONS: readonly AlertAnimation[] = ["slide", "fade", "pop"];

export const ALERT_POSITIONS: readonly string[] = [
  "bottom-center",
  "bottom-left",
  "bottom-right",
  "top-center",
  "top-left",
  "top-right",
];

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  enabled: true,
  debug: false,
  displayDurationMs: 6000,
  animation: "slide",
  template: "classic",
  position: "bottom-center",
  accent: "#4cc38a",
  title: "New support",
  showAmount: true,
  showChannel: false,
  showMessage: true,
  currencySymbol: "\u0E3F",
  sound: { enabled: false, file: "", volume: 0.8 },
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
