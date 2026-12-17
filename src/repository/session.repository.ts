import { prisma } from "../database/prisma.js";
import type { Session } from "../types/session.js";

export class SessionRepository {
  async create(
    data: {
      id?: string;
      userId: string;
      refreshTokenHash?: string;
      device?: string;
      browser?: string;
      operatingSystem?: string;
      ipAddress?: string;
      location?: string;
      expiresAt: Date;
      remember?: boolean;
    }
  ) {
    return prisma.userSession.create({
      data: {
        ...(data.id ? { id: data.id } : {}),
        userId: data.userId,
        refreshTokenHash: data.refreshTokenHash ?? null,
        device: data.device ?? null ,
        browser: data.browser ?? null,
        operatingSystem: data.operatingSystem ?? null,
        ipAddress: data.ipAddress ?? null,
        location: data.location ?? null,
        expiresAt: data.expiresAt,
        remember: data.remember?? false
      },
    });
  }

  async findByRefreshTokenHash(refreshTokenHash: string) {
    return prisma.userSession.findUnique({
      where: {
        refreshTokenHash,
      },
    });
  }

  async findActiveById(id: string) {
    await prisma.$connect();
    return prisma.userSession.findFirst({
      where: {
        id,
        revokedAt: null,
        expiresAt: {
          gt: new Date(),
        },
      },
    });
  }

  async findActiveWithRefreshTokens() {
    return prisma.userSession.findMany({
      where: {
        refreshTokenHash: { not: null },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
  }

  async updateRefreshToken(id: string, expectedRefreshTokenHash: string, refreshTokenHash: string) {
    const result = await prisma.userSession.updateMany({
      where: {
        id,
        refreshTokenHash: expectedRefreshTokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        refreshTokenHash,
        lastActiveAt: new Date(),
      },
    });
    return result.count === 1;
  }

  async revoke(id: string) {
    return prisma.userSession.update({
      where: {
        id,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }

  async updateLastActive(id: string) {
    return prisma.userSession.update({
      where: {
        id,
      },
      data: {
        lastActiveAt: new Date(),
      },
    });
  }

  async revokeAllByUserId(userId: string) {
    const {count} = await prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    if(count === 0) return false;
    return true;
  }

  async findByUserId(userId: string): Promise<Session[]> {

    const sessions = await prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
      },
      orderBy: {
        lastActiveAt: "desc",
      },
    });
    return sessions.map((session) => ({
      id: session.id,
      device: session.device ?? "",
      browser: session.browser ?? "",
      operatingSystem: session.operatingSystem ?? "",
      ipAddress: session.ipAddress ?? "",
      location: session.location ?? null,
      lastActiveAt: session.lastActiveAt.toISOString(),
      createdAt: session.createdAt.toISOString(),
      current: false,
    }));
  }

}
