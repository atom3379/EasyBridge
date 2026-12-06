import type { HashAlgorithm, IdentityNormalization } from "../types.ts";

export type Config = {
  port: number;
  host: string;
  nodeEnv: string;
  logLevel: string;
  databasePath: string;
  hashAlgorithm: HashAlgorithm;
  identityNormalization: IdentityNormalization;
  hashEncoding: "hex";
  orderIdPattern: RegExp;
  orderTtlMinutes: number;
  defaultCurrency: string;
  webhookSecret: string;
  apiToken: string;
  enableAlert: boolean;
  alertConfigPath: string;
  alertDebug: boolean;
  ambiguousAs: "INVALID" | "SUPPORT";
};

const DEFAULT_ORDER_ID_PATTERN = "^[0-9]{8,64}$";

function readString(env: NodeJS.ProcessEnv, key: string, fallback: string): string {
  const value = env[key];
  return value === undefined || value === "" ? fallback : value;
}

function readBool(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const value = env[key];
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function readInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const value = env[key];
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readHashAlgorithm(env: NodeJS.ProcessEnv): HashAlgorithm {
  return env.HASH_ALGORITHM?.toLowerCase() === "sha256" ? "sha256" : "sha1";
}

function readNormalization(env: NodeJS.ProcessEnv): IdentityNormalization {
  switch (env.IDENTITY_NORMALIZATION?.toLowerCase()) {
    case "none":
      return "none";
    case "trim":
      return "trim";
    case "lowercase-trim":
    case "trim-lowercase":
      return "lowercase-trim";
    default:
      return "lowercase";
  }
}

function readAmbiguousAs(env: NodeJS.ProcessEnv): "INVALID" | "SUPPORT" {
  return env.CLASSIFIER_AMBIGUOUS_AS?.toUpperCase() === "SUPPORT" ? "SUPPORT" : "INVALID";
}

function readOrderIdPattern(env: NodeJS.ProcessEnv): RegExp {
  const raw = env.ORDER_ID_PATTERN ?? DEFAULT_ORDER_ID_PATTERN;
  try {
    return new RegExp(raw);
  } catch {
    return new RegExp(DEFAULT_ORDER_ID_PATTERN);
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: readInt(env, "PORT", 3000),
    host: readString(env, "HOST", "0.0.0.0"),
    nodeEnv: readString(env, "NODE_ENV", "development"),
    logLevel: readString(env, "LOG_LEVEL", "info"),
    databasePath: readString(env, "DATABASE_PATH", "data/easybridge.sqlite"),
    hashAlgorithm: readHashAlgorithm(env),
    identityNormalization: readNormalization(env),
    hashEncoding: "hex",
    orderIdPattern: readOrderIdPattern(env),
    orderTtlMinutes: readInt(env, "ORDER_TTL_MINUTES", 0),
    defaultCurrency: readString(env, "DEFAULT_CURRENCY", "THB").toUpperCase(),
    webhookSecret: readString(env, "WEBHOOK_SECRET", ""),
    apiToken: readString(env, "API_TOKEN", ""),
    enableAlert: readBool(env, "ENABLE_ALERT", false),
    alertConfigPath: readString(env, "ALERT_CONFIG_PATH", "modules/alert/config/alert.config.json"),
    alertDebug: readBool(env, "ALERT_DEBUG", false),
    ambiguousAs: readAmbiguousAs(env),
  };
}
