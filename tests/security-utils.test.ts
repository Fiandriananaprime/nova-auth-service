import { afterEach, describe, expect, it, vi } from "vitest";
import { EncryptionService } from "../src/utils/EncryptionService.js";
import { isStrongPassword } from "../src/utils/password-policy.js";
import { Authenticate } from "../src/middleware/authenticate.middleware.js";

const previousKey = process.env["TOTP_ENCRYPTION_KEY"];
const validKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

afterEach(() => {
  if (previousKey === undefined) delete process.env["TOTP_ENCRYPTION_KEY"];
  else process.env["TOTP_ENCRYPTION_KEY"] = previousKey;
});

const reply = () => {
  const state: { statusCode?: number; body?: unknown } = {};
  return {
    state,
    code(statusCode: number) {
      state.statusCode = statusCode;
      return {
        send(body: unknown) {
          state.body = body;
          return state;
        },
      };
    },
  } as any;
};

describe("EncryptionService", () => {
  it("round-trips a plaintext TOTP secret with AES-256-GCM", () => {
    process.env["TOTP_ENCRYPTION_KEY"] = validKey;
    const service = new EncryptionService();
    const encrypted = service.encrypt("JBSWY3DPEHPK3PXP");

    expect(encrypted).not.toContain("JBSWY3DPEHPK3PXP");
    expect(encrypted.split(":")).toHaveLength(3);
    expect(service.decrypt(encrypted)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("uses a fresh IV for every encryption of the same value", () => {
    process.env["TOTP_ENCRYPTION_KEY"] = validKey;
    const service = new EncryptionService();
    expect(service.encrypt("same-secret")).not.toBe(service.encrypt("same-secret"));
  });

  it("rejects tampered ciphertext and malformed encrypted values", () => {
    process.env["TOTP_ENCRYPTION_KEY"] = validKey;
    const service = new EncryptionService();
    const encrypted = service.encrypt("secret");
    const [iv, tag, ciphertext] = encrypted.split(":");
    const tampered = `${iv}:${tag}:${Buffer.from("tampered").toString("base64")}`;

    expect(() => service.decrypt(tampered)).toThrow();
    expect(() => service.decrypt("not-a-valid-value")).toThrow("Invalid encrypted value");
  });

  it("fails closed when the encryption key is missing or has the wrong length", () => {
    delete process.env["TOTP_ENCRYPTION_KEY"];
    expect(() => new EncryptionService()).toThrow("TOTP_ENCRYPTION_KEY is missing");

    process.env["TOTP_ENCRYPTION_KEY"] = Buffer.from("short").toString("base64");
    expect(() => new EncryptionService()).toThrow("TOTP_ENCRYPTION_KEY must be 32 bytes");
  });
});

describe("password policy", () => {
  it("accepts strong passwords at the minimum boundary", () => {
    expect(isStrongPassword("Abcdef1!")).toBe(true);
    expect(isStrongPassword("VeryLongPassword123!")).toBe(true);
  });

  it("rejects passwords missing length, case, digit, or symbol", () => {
    expect(isStrongPassword("Ab1!")).toBe(false);
    expect(isStrongPassword("abcdef1!")).toBe(false);
    expect(isStrongPassword("ABCDEF1!")).toBe(false);
    expect(isStrongPassword("Abcdefg!")).toBe(false);
    expect(isStrongPassword("Abcdefg1")).toBe(false);
  });
});

describe("Authenticate middleware", () => {
  const usingAuthenticate = (
    purpose: "access" | "verification" | "sudo",
    overrides: { tokenData?: unknown; session?: unknown } = {},
  ) => {
    const accessTokenService = {
      get: vi.fn(async () => overrides.tokenData === undefined ? { userId: "user-1", sessionId: "session-1" } : overrides.tokenData),
    };
    const sessionRepository = {
      findActiveById: vi.fn(async () => overrides.session === undefined ? { id: "session-1", userId: "user-1" } : overrides.session),
      findActiveWithRefreshTokens: vi.fn(async () => []),
    };
    return {
      middleware: new Authenticate(accessTokenService as any, sessionRepository as any, purpose),
      accessTokenService,
      sessionRepository,
    };
  };

  it("rejects a missing session cookie with purpose-specific messaging", async () => {
    const { middleware } = usingAuthenticate("access");
    const currentReply = reply();
    const request = { cookies: {} } as any;
    await middleware.authenticate(request, currentReply);
    expect(currentReply.state).toMatchObject({
      statusCode: 401,
      body: { error: expect.stringContaining("Access session required") },
    });
  });

  it("rejects an unknown token and a revoked session", async () => {
    const missingToken = usingAuthenticate("access", { tokenData: null });
    const request = { cookies: { access_token: "token" } } as any;
    const replyOne = reply();
    await missingToken.middleware.authenticate(request, replyOne);
    expect(replyOne.state.statusCode).toBe(401);
    expect(replyOne.state.body).toEqual({ error: "Unauthorized, invalid token" });

    const revoked = usingAuthenticate("access", { session: null });
    const replyTwo = reply();
    await revoked.middleware.authenticate(request, replyTwo);
    expect(replyTwo.state.statusCode).toBe(401);
    expect(replyTwo.state.body).toEqual({ error: "Unauthorized, session don't match" });
  });

  it("sets the trusted user and session identity for a valid token", async () => {
    const { middleware } = usingAuthenticate("verification");
    const request = { cookies: { verification_token: "token" } } as any;
    await middleware.authenticate(request, reply());
    expect(request.userId).toBe("user-1");
    expect(request.sessionId).toBe("session-1");
  });

  it("authenticates refresh requests by matching a hashed refresh token", async () => {
    const argon2 = await import("argon2");
    const refreshToken = "refresh-token";
    const hash = await argon2.hash(refreshToken);
    const session = { id: "session-1", userId: "user-1", refreshTokenHash: hash };
    const { middleware, sessionRepository } = usingAuthenticate("access");
    sessionRepository.findActiveWithRefreshTokens.mockResolvedValue([session] as any);

    const request = { cookies: { refresh_token: refreshToken } } as any;
    await middleware.authenticateRefresh(request, reply());
    expect(request.userId).toBe("user-1");
    expect(request.sessionId).toBe("session-1");
  });

  it("rejects missing or invalid refresh tokens", async () => {
    const { middleware } = usingAuthenticate("access");
    const missingReply = reply();
    await middleware.authenticateRefresh({ cookies: {} } as any, missingReply);
    expect(missingReply.state).toMatchObject({
      statusCode: 401,
      body: { error: "Unauthorized, no refresh token provided" },
    });

    const invalidReply = reply();
    await middleware.authenticateRefresh(
      { cookies: { refresh_token: "unknown" } } as any,
      invalidReply,
    );
    expect(invalidReply.state).toMatchObject({
      statusCode: 401,
      body: { error: "Unauthorized, invalid refresh token" },
    });
  });

  it("verifies sudo-mode tokens against an active session", async () => {
    const { middleware } = usingAuthenticate("sudo");
    const missingReply = reply();
    await middleware.verifySudoMode({ cookies: {} } as any, missingReply);
    expect(missingReply.state.statusCode).toBe(401);

    const validRequest = { cookies: { sudo_mode: "sudo-token" } } as any;
    await expect(middleware.verifySudoMode(validRequest, reply())).resolves.toBeUndefined();
  });
});
