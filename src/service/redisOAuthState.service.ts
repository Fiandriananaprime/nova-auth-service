import { ensureRedisConnection, redis } from "../database/redis.js";
import type { OAuthState, OAuthStateStore } from "./oauth.service.js";

const STATE_TTL_SECONDS = 10 * 60;
const KEY_PREFIX = "oauth:state:";

export class RedisOAuthStateStore implements OAuthStateStore {
  async save(state: string, data: OAuthState): Promise<void> {
    await ensureRedisConnection();
    await redis.set(`${KEY_PREFIX}${state}`, JSON.stringify(data), { EX: STATE_TTL_SECONDS });
  }

  async consume(state: string): Promise<OAuthState | null> {
    await ensureRedisConnection();
    const key = `${KEY_PREFIX}${state}`;
    const raw = await redis.getDel(key);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("provider" in parsed) ||
        (parsed.provider !== "google" && parsed.provider !== "facebook") ||
        !("redirectUri" in parsed) ||
        typeof parsed.redirectUri !== "string"
      ) {
        return null;
      }
      const codeVerifier = "codeVerifier" in parsed && typeof parsed.codeVerifier === "string"
        ? parsed.codeVerifier
        : undefined;
      const successRedirect = "successRedirect" in parsed && typeof parsed.successRedirect === "string"
        ? parsed.successRedirect
        : undefined;
      const failureRedirect = "failureRedirect" in parsed && typeof parsed.failureRedirect === "string"
        ? parsed.failureRedirect
        : undefined;
      return {
        provider: parsed.provider,
        redirectUri: parsed.redirectUri,
        ...(codeVerifier ? { codeVerifier } : {}),
        ...(successRedirect ? { successRedirect } : {}),
        ...(failureRedirect ? { failureRedirect } : {}),
      };
    } catch {
      return null;
    }
  }
}
