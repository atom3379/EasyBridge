import { timingSafeEqual } from "node:crypto";

export function safeEqualStrings(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

const BEARER_PREFIX = "bearer ";

export type SecretSources = {
  header?: string | undefined;
  authorization?: string | undefined;
  query?: string | undefined;
};

export function collectProvidedSecrets(sources: SecretSources): string[] {
  const values: string[] = [];
  if (sources.header !== undefined && sources.header !== "") values.push(sources.header);
  if (sources.query !== undefined && sources.query !== "") values.push(sources.query);
  const authorization = sources.authorization;
  if (authorization !== undefined && authorization.toLowerCase().startsWith(BEARER_PREFIX)) {
    const token = authorization.slice(BEARER_PREFIX.length).trim();
    if (token !== "") values.push(token);
  }
  return values;
}

export type SecretCheck = { ok: true } | { ok: false; code: "UNAUTHORIZED" };

export function checkWebhookSecret(expected: string, provided: string[]): SecretCheck {
  if (expected === "") return { ok: true };
  for (const value of provided) {
    if (safeEqualStrings(expected, value)) return { ok: true };
  }
  return { ok: false, code: "UNAUTHORIZED" };
}
