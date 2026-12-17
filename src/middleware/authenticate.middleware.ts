import type { FastifyReply, FastifyRequest } from "fastify";
import argon2 from "argon2";
import { AccessTokenService } from "../service/accessToken.service.js";
import type { SessionRepository } from "../repository/session.repository.js";

declare module "fastify" {
  interface FastifyRequest {
    sessionId?: string;
    userId?: string;
  }
}

type AuthPurpose = "access" | "verification" | "sudo";

const missingSessionMessage: Record<AuthPurpose, string> = {
  access: "Access session required. Obtain its CSRF token from GET /auth/access/csrf.",
  verification: "Verification session required. Obtain its CSRF token from GET /auth/csrf.",
  sudo: "Sudo-mode session required for this action.",
};

export class Authenticate {
  constructor(
    private readonly accessTokenService: AccessTokenService,
    private readonly sessionRepository: SessionRepository,
    private readonly purpose: AuthPurpose
  ) {}

  async authenticate(request: FastifyRequest, reply: FastifyReply) {
    const cookieName = this.purpose === "access"
      ? "access_token"
      : this.purpose === "verification"
        ? "verification_token"
        : "sudo_mode";

    const token = request.cookies[cookieName];

    if (!token)
      return reply.code(401).send({ error: missingSessionMessage[this.purpose] });

    const tokenData = await this.accessTokenService.get(token, this.purpose);

    if (!tokenData)
      return reply.code(401).send({ error: "Unauthorized, invalid token" });

    const session = await this.sessionRepository.findActiveById(
      tokenData.sessionId
    );

    if (!session)
      return reply.code(401).send({ error: "Unauthorized, session don't match" });

    request.userId = session.userId;
    request.sessionId = session.id;
  }

  async authenticateRefresh(request: FastifyRequest, reply: FastifyReply) {
    const refreshToken = request.cookies["refresh_token"];
    if (!refreshToken) {
      return reply.code(401).send({ error: "Unauthorized, no refresh token provided" });
    }

    let matchedSession: Awaited<ReturnType<SessionRepository["findActiveById"]>> | undefined;
    const separator = refreshToken.indexOf(".");
    const candidateId = separator > 0 ? refreshToken.slice(0, separator) : null;
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    if (candidateId && uuidPattern.test(candidateId)) {
      const candidate = await this.sessionRepository.findActiveById(candidateId);
      if (candidate?.refreshTokenHash && await argon2.verify(candidate.refreshTokenHash, refreshToken)) {
        matchedSession = candidate;
      }
    } else {
      const sessions = await this.sessionRepository.findActiveWithRefreshTokens();
      for (const candidate of sessions) {
        if (candidate.refreshTokenHash && await argon2.verify(candidate.refreshTokenHash, refreshToken)) {
          matchedSession = candidate;
          break;
        }
      }
    }

    if (!matchedSession) {
      return reply.code(401).send({ error: "Unauthorized, invalid refresh token" });
    }

    request.userId = matchedSession.userId;
    request.sessionId = matchedSession.id;
  }

  async verifySudoMode(request: FastifyRequest, reply: FastifyReply) {
    const sudoModeToken = request.cookies["sudo_mode"];
    if (!sudoModeToken) {
      return reply.code(401).send({ error: "Unauthorized, sudo mode not enabled" });
    }

    const tokenData = await this.accessTokenService.get(sudoModeToken, "sudo");

    if (!tokenData) {
      return reply.code(401).send({ error: "Unauthorized, invalid sudo mode token" });
    }

    const session = await this.sessionRepository.findActiveById(tokenData.sessionId);
    if (!session) {
      return reply.code(401).send({ error: "Unauthorized, session don't match" });
    }
  }
}
