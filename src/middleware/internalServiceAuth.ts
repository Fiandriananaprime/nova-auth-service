import type { FastifyReply, FastifyRequest } from "fastify";
import { timingSafeEqual } from "node:crypto";

const PUBLIC_PROBE_PATHS = new Set(["/health", "/ready", "/version", "/metrics"]);

export async function internalServiceAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const path = request.url.split("?", 1)[0] ?? request.url;
  if (PUBLIC_PROBE_PATHS.has(path)) return;

  const expected = process.env["INTERNAL_SERVICE_TOKEN"];
  if (!expected || Buffer.byteLength(expected, "utf8") < 32) {
    request.log.error("INTERNAL_SERVICE_TOKEN is missing or too short");
    await reply.code(503).send({ error: "Service authentication is not configured" });
    return;
  }

  const supplied = request.headers["x-internal-service-token"];
  if (typeof supplied !== "string") {
    await reply.code(401).send({ error: "Internal service authentication required" });
    return;
  }

  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
    await reply.code(401).send({ error: "Internal service authentication required" });
  }
}

// Backward-compatible name used by route-level internal endpoint guards.
export const requireInternalServiceAuth = internalServiceAuth;
