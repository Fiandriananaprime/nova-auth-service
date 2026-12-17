import { randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import { SessionRepository } from "../repository/session.repository.js";
import { AccessTokenService } from "./accessToken.service.js";
import type { UserRepository } from "../repository/user.repository.js";
import type { Session } from "../types/session.js";
import { UserNotFoundError } from "../errorHandler/UserError.js";
import { UnauthorizedError } from "../errorHandler/InvalidCredentialError.js";

export class SessionService {
  constructor(
    private readonly sessionRepository: SessionRepository,
    private readonly accessTokenService: AccessTokenService,
    private readonly userRepository: UserRepository
  ) {}
  
  async createVerificationSession(userId: string){

    const expiresAt = new Date( Date.now() + 15 * 60 * 1000);
    const session = await this.sessionRepository.create({userId,expiresAt})

    const {accessToken, expiresIn} = await this.accessTokenService.create({
      userId:userId,
      sessionId:session.id,
      purpose:"verification"
    })

    return {
      session,
      accessToken,
      expiresIn
    }
  }
  
  async createSession(data: {
    userId: string;
    ipAddress: string;
    device: string;
    browser: string;
    operatingSystem: string;
    location: string;
    remember: boolean;
  }) {
    const user = await this.userRepository.findById(data.userId);
    if (!user) throw new UserNotFoundError();

    const sessionId = randomUUID();
    const refreshToken = `${sessionId}.${randomBytes(64).toString("hex")}`;

    const refreshTokenHash = await argon2.hash(refreshToken);

    const expiresAt = new Date(
      Date.now() +
        (data.remember
          ? 30 * 24 * 60 * 60 * 1000
          : 7 * 24 * 60 * 60 * 1000),
    );

    const session = await this.sessionRepository.create({
      id: sessionId,
      userId: data.userId,
      refreshTokenHash,
      device: data.device,
      browser: data.browser,
      operatingSystem: data.operatingSystem,
      ipAddress: data.ipAddress,
      location: data.location,
      expiresAt,
      remember: data.remember,
    });

    const { accessToken, expiresIn } =
      await this.accessTokenService.create({
        userId: data.userId,
        sessionId: session.id,
        role: user.role === "admin" ? user.adminRole ?? user.role : user.role,
        userName: `${user.firstName} ${user.lastName}`.trim(),
        purpose:"access"
      });

    await this.userRepository.updateLastLoginAt(data.userId);
    return {
      session,
      accessToken,
      refreshToken,
      expiresAt,
      accessTokenExpiresIn: expiresIn,
    };
  }

  async getSessions(userId: string, sessionId?: string): Promise<Session[]> {
    const sessions = await this.sessionRepository.findByUserId(userId);

    if (sessionId) {
      return sessions.map((session) => ({
        ...session,
        current: session.id === sessionId,
      }));
    }
    return sessions;
  }

  async revokeSession(sessionId: string, userId: string) {
    const session = await this.sessionRepository.findActiveById(sessionId);
    if (!session || session.userId !== userId) {
      throw new UnauthorizedError("Session not found or already revoked");
    }
    await this.sessionRepository.revoke(sessionId);
  }

  async revokeAllSessions(userId: string) {
    const result = await this.sessionRepository.revokeAllByUserId(userId);
    if(!result) throw new UserNotFoundError(`No active sessions found for user: ${userId}`);
  }

  async refreshSession(refreshToken: string) {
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
      for (const session of sessions) {
        if (session.refreshTokenHash && await argon2.verify(session.refreshTokenHash, refreshToken)) {
          matchedSession = session;
          break;
        }
      }
    }

    if (!matchedSession || !matchedSession.refreshTokenHash) {
      throw new UserNotFoundError("Invalid refresh token");
    }

    const user = await this.userRepository.findById(matchedSession.userId);
    if (!user) throw new UserNotFoundError();
    if (user.status !== "active") throw new UnauthorizedError("Account is not active");

    const nextRefreshToken = `${matchedSession.id}.${randomBytes(64).toString("hex")}`;
    const nextRefreshTokenHash = await argon2.hash(nextRefreshToken);
    const rotated = await this.sessionRepository.updateRefreshToken(
      matchedSession.id,
      matchedSession.refreshTokenHash,
      nextRefreshTokenHash,
    );
    if (!rotated) {
      throw new UnauthorizedError("Refresh token was already used or session is no longer active");
    }

    const { accessToken, expiresIn } = await this.accessTokenService.create({
      userId: matchedSession.userId,
      sessionId: matchedSession.id,
      role: user.role === "admin" ? user.adminRole ?? user.role : user.role,
      userName: `${user.firstName} ${user.lastName}`.trim(),
      purpose: "access",
    });

    return {
      accessToken,
      accessTokenExpiresIn: expiresIn,
      refreshToken: nextRefreshToken,
      session: matchedSession,
      user,
    };
  }

  async isActiveSession(sessionId: string): Promise<boolean> {
    return (await this.sessionRepository.findActiveById(sessionId)) !== null;
  }
}
