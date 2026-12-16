import type { FastifyReply, FastifyRequest } from "fastify";

export async function requireInternalServiceAuth(request: FastifyRequest, reply: FastifyReply) {
  const expectedToken = process.env["INTERNAL_SERVICE_TOKEN"];
  if (!expectedToken) {
    return reply.code(503).send({ error: "Internal service authentication is not configured" });
  }

  const suppliedToken = request.headers["x-internal-service-token"];
  if (typeof suppliedToken !== "string" || suppliedToken !== expectedToken) {
    return reply.code(401).send({ error: "Unauthorized internal service request" });
  }
}
