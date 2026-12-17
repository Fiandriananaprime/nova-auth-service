import { createHash } from "node:crypto";
import { ensureRedisConnection, redis } from "../database/redis.js";
import {
  DEFAULT_LOGIN_WINDOW_MS,
  DEFAULT_MAX_LOGIN_ATTEMPTS,
  loginRateLimitError,
  type LoginAttemptService,
} from "./loginAttempt.service.js";

export class RedisLoginAttemptService implements LoginAttemptService {
  constructor(
    private readonly maxAttempts = DEFAULT_MAX_LOGIN_ATTEMPTS,
    private readonly windowMs = DEFAULT_LOGIN_WINDOW_MS,
  ) {}

  private key(identifier: string): string {
    return `login_fail:${createHash("sha256").update(identifier.trim().toLowerCase()).digest("hex")}`;
  }

  async assertAllowed(identifier: string): Promise<void> {
    await ensureRedisConnection();
    const raw = await redis.get(this.key(identifier));
    const failures = raw ? Number.parseInt(raw, 10) : 0;
    if (Number.isFinite(failures) && failures >= this.maxAttempts) {
      throw loginRateLimitError();
    }
  }

  async recordFailure(identifier: string): Promise<void> {
    await ensureRedisConnection();
    const key = this.key(identifier);
    const failures = await redis.incr(key);
    if (failures === 1) {
      await redis.pExpire(key, this.windowMs);
    }
  }

  async clear(identifier: string): Promise<void> {
    await ensureRedisConnection();
    await redis.del(this.key(identifier));
  }
}
