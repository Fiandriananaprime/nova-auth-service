import { timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";

const PUBLIC_PROBE_PATHS = new Set(["/health", "/ready", "/version", "/metrics"]);

async function verifyGatewayToken(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const expectedToken = process.env["INTERNAL_SERVICE_TOKEN"];
  if (!expectedToken || Buffer.byteLength(expectedToken, "utf8") < 32) {
    return reply.code(503).send({ error: "Internal service authentication is not configured" });
  }

  const suppliedToken = request.headers["x-internal-service-token"];
  if (typeof suppliedToken !== "string") {
    return reply.code(401).send({ error: "Unauthorized internal service request" });
  }

  const expected = Buffer.from(expectedToken, "utf8");
  const supplied = Buffer.from(suppliedToken, "utf8");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return reply.code(401).send({ error: "Unauthorized internal service request" });
  }
}

export async function internalServiceAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const path = request.url.split("?", 1)[0] ?? request.url;
  if (PUBLIC_PROBE_PATHS.has(path)) return;
  await verifyGatewayToken(request, reply);
}

// Internal routes retain their explicit route-level guard.
export async function requireInternalServiceAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await verifyGatewayToken(request, reply);
}
