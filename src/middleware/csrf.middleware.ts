import type { FastifyReply, FastifyRequest } from "fastify";
import { CsrfService } from "../service/csrf.service.js";

const csrfService = new CsrfService();

type CsrfSessionType = "access" | "verification";

const sessionLabel: Record<CsrfSessionType, string> = {
  access: "Access",
  verification: "Verification",
};

const csrfEndpoint: Record<CsrfSessionType, string> = {
  access: "/auth/access/csrf",
  verification: "/auth/csrf",
};

export const requireCsrf = (sessionType: CsrfSessionType) =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    const label = sessionLabel[sessionType];
    const token = request.headers["x-csrf-token"];
    const sessionId = request.sessionId;

    if (typeof token !== "string" || token.length === 0) {
      return reply.code(403).send({
        error: `${label} session CSRF token required; obtain it from GET ${csrfEndpoint[sessionType]}.`,
      });
    }

    if (!sessionId) {
      return reply.code(401).send({
        error: `${label} session required to validate this CSRF token.`,
      });
    }

    const valid = await csrfService.verify(sessionId, token);

    if (!valid) {
      return reply.code(403).send({
        error: `Invalid ${label.toLowerCase()} session CSRF token; obtain a new token from GET ${csrfEndpoint[sessionType]}.`,
      });
    }
  };
