import { randomBytes } from "node:crypto";
import { createClient } from "redis";
import { env } from "../config/env.js";
import { ensureRedisConnection, redis } from "../database/redis.js";
import type { AuthMe } from "../types/user.js";

type SessionRole = AuthMe["role"] | NonNullable<AuthMe["adminRole"]>;

type AuthPurpose = "access" | "verification" | "sudo";

type TokenData = {
  userId: string;
  sessionId: string;
  role?: SessionRole;
  userName?: string;
  verificationId?: string;
};

export class AccessTokenService {
  private readonly ttl = {
    access: 15 * 60,
    verification: 10 * 60,
    sudo: 5 * 60,
  };

  async create(data: {
    userId: string;
    sessionId: string;
    role?: SessionRole;
    userName?: string;
    verificationId?: string;
    purpose: AuthPurpose;
  }) {
    await ensureRedisConnection();
    const accessToken = randomBytes(32).toString("hex");
    const ttl = this.ttl[data.purpose];
    const key = `${data.purpose === "access" ? "access" : data.purpose === "verification" ? "verification" : "sudo"}_token:${accessToken}`;

    await redis.set(
      key,
      JSON.stringify({
        userId: data.userId,
        sessionId: data.sessionId,
        ...(data.role && { role: data.role }),
        ...(data.userName && { userName: data.userName }),
        ...(data.verificationId && {
          verificationId: data.verificationId,
        }),
      }),
      { EX: ttl },
    );

    return {
      accessToken,
      expiresIn: ttl,
    };
  }

  async get(token: string, purpose: AuthPurpose) {
    const prefix =
      purpose === "access"
        ? "access"
        : purpose === "verification"
          ? "verification"
          : "sudo";

    let data: string | null;
    try {
      const client = createClient({ url: env.REDIS_URL });
      await client.connect();
      data = await client.get(`${prefix}_token:${token}`);
      await client.quit();
    } catch (error) {
      throw error;
    }

    if (!data) return null;

    return JSON.parse(data) as TokenData;
  }

  async revoke(token: string, purpose: AuthPurpose) {
    await ensureRedisConnection();
    const prefix =
      purpose === "access"
        ? "access"
        : purpose === "verification"
          ? "verification"
          : "sudo";

    await redis.del(`${prefix}_token:${token}`);
  }
}