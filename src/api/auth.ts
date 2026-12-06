import type { FastifyReply, FastifyRequest } from "fastify";
import type { Logger } from "../logging/logger.ts";
import { safeEqualStrings } from "../webhook/security.ts";

const BEARER_PREFIX = "bearer ";

export function bearerToken(authorization: string | undefined): string {
  if (authorization === undefined) return "";
  if (!authorization.toLowerCase().startsWith(BEARER_PREFIX)) return "";
  return authorization.slice(BEARER_PREFIX.length).trim();
}

export function createTokenGuard(
  token: string,
  logger: Logger,
): (request: FastifyRequest, reply: FastifyReply) => Promise<unknown> {
  return async function guard(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
    if (token === "") return undefined;
    const provided = bearerToken(request.headers.authorization);
    if (provided === "" || !safeEqualStrings(token, provided)) {
      logger.warn("api request unauthorized", { url: request.url });
      return reply
        .status(401)
        .send({ ok: false, error: "UNAUTHORIZED", message: "missing or invalid API token" });
    }
    return undefined;
  };
}
