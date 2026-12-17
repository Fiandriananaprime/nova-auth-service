import argon2 from "argon2";
import { describe, expect, it, vi } from "vitest";
import { SessionService } from "../src/service/session.service.js";
import { UserNotFoundError } from "../src/errorHandler/UserError.js";
import { UnauthorizedError } from "../src/errorHandler/InvalidCredentialError.js";

const user = (overrides: Record<string, unknown> = {}) => ({
  id: "user-1",
  firstName: "Jane",
  lastName: "Doe",
  email: "jane@example.com",
  phone: null,
  role: "buyer",
  adminRole: null,
  status: "active",
  emailVerified: true,
  phoneVerified: false,
  password: "hash",
  ...overrides,
});

const session = (overrides: Record<string, unknown> = {}) => ({
  id: "session-1",
  userId: "user-1",
  refreshTokenHash: null,
  revokedAt: null,
  expiresAt: new Date(Date.now() + 60_000),
  device: "Desktop",
  browser: "Chrome",
  operatingSystem: "Windows",
  ipAddress: "127.0.0.1",
  location: "Antananarivo",
  remember: false,
  createdAt: new Date(),
  ...overrides,
});

function makeService(options: {
  sessionRepository?: Record<string, unknown>;
  userRepository?: Record<string, unknown>;
  accessTokenService?: Record<string, unknown>;
} = {}) {
  const sessionRepository = {
    create: vi.fn(async (data: any) => ({ ...session(), id: "session-1", ...data })),
    findActiveById: vi.fn(async () => session()),
    findActiveWithRefreshTokens: vi.fn(async () => []),
    findByUserId: vi.fn(async () => [session(), session({ id: "session-2" })]),
    revoke: vi.fn(async () => undefined),
    revokeAllByUserId: vi.fn(async () => true),
    updateRefreshToken: vi.fn(async () => true),
    ...options.sessionRepository,
  };
  const userRepository = {
    findById: vi.fn(async () => user()),
    updateLastLoginAt: vi.fn(async () => undefined),
    ...options.userRepository,
  };
  const accessTokenService = {
    create: vi.fn(async ({ purpose }: any) => ({
      accessToken: `${purpose}-token-${Math.random().toString(16).slice(2)}`,
      expiresIn: purpose === "access" ? 900 : 600,
    })),
    ...options.accessTokenService,
  };
  return {
    service: new SessionService(
      sessionRepository as any,
      accessTokenService as any,
      userRepository as any,
    ),
    sessionRepository,
    userRepository,
    accessTokenService,
  };
}

describe("SessionService", () => {
  it("creates a hashed refresh token session with the seven-day default expiry", async () => {
    const before = Date.now();
    const { service, sessionRepository, accessTokenService, userRepository } = makeService();

    const result = await service.createSession({
      userId: "user-1",
      ipAddress: "127.0.0.1",
      device: "Desktop",
      browser: "Chrome",
      operatingSystem: "Windows",
      location: "Antananarivo",
      remember: false,
    });

    const created = sessionRepository.create.mock.calls[0]![0];
    expect(created.refreshTokenHash).not.toBe(result.refreshToken);
    expect(await argon2.verify(created.refreshTokenHash, result.refreshToken)).toBe(true);
    expect(created.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 7 * 24 * 60 * 60 * 1000 - 1000);
    expect(created.expiresAt.getTime()).toBeLessThan(before + 7 * 24 * 60 * 60 * 1000 + 5000);
    expect(created.id).toBeTruthy();
    expect(result.refreshToken.startsWith(`${created.id}.`)).toBe(true);
    expect(accessTokenService.create).toHaveBeenCalledWith({
      userId: "user-1",
      sessionId: created.id,
      role: "buyer",
      userName: "Jane Doe",
      purpose: "access",
    });
    expect(userRepository.updateLastLoginAt).toHaveBeenCalledWith("user-1");
  });

  it("uses a thirty-day expiry for remembered sessions and maps the admin role", async () => {
    const before = Date.now();
    const { service, sessionRepository, accessTokenService } = makeService({
      userRepository: { findById: vi.fn(async () => user({ role: "admin", adminRole: "super_admin" })) },
    });

    await service.createSession({
      userId: "user-1",
      ipAddress: "127.0.0.1",
      device: "Desktop",
      browser: "Chrome",
      operatingSystem: "Windows",
      location: "Antananarivo",
      remember: true,
    });

    const created = sessionRepository.create.mock.calls[0]![0];
    expect(created.remember).toBe(true);
    expect(created.expiresAt.getTime()).toBeGreaterThan(before + 30 * 24 * 60 * 60 * 1000 - 1000);
    expect(accessTokenService.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: "super_admin", purpose: "access" }),
    );
  });

  it("creates a short-lived verification session token", async () => {
    const { service, sessionRepository, accessTokenService } = makeService();
    const result = await service.createVerificationSession("user-1");

    expect(sessionRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
    );
    expect(accessTokenService.create).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "verification" }),
    );
    expect(result.expiresIn).toBe(600);
    expect(result.accessToken).toBeTruthy();
  });

  it("rejects session creation when the user no longer exists", async () => {
    const { service } = makeService({ userRepository: { findById: vi.fn(async () => null) } });
    await expect(
      service.createSession({
        userId: "missing",
        ipAddress: "127.0.0.1",
        device: "Desktop",
        browser: "Chrome",
        operatingSystem: "Windows",
        location: "Antananarivo",
        remember: false,
      }),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it("marks the current session when listing sessions", async () => {
    const { service } = makeService();
    const sessions = await service.getSessions("user-1", "session-2");
    expect(sessions).toEqual([
      expect.objectContaining({ id: "session-1", current: false }),
      expect.objectContaining({ id: "session-2", current: true }),
    ]);
  });

  it("returns sessions unchanged when no current session id is provided", async () => {
    const { service } = makeService();
    const sessions = await service.getSessions("user-1");
    expect(sessions).toHaveLength(2);
    expect(sessions[0]).not.toHaveProperty("current");
  });

  it("revokes a single active owned session and fails for unknown or foreign sessions", async () => {
    const { service, sessionRepository } = makeService();
    await service.revokeSession("session-1", "user-1");
    expect(sessionRepository.revoke).toHaveBeenCalledWith("session-1");

    sessionRepository.findActiveById.mockResolvedValue(null);
    await expect(service.revokeSession("missing", "user-1")).rejects.toThrow(
      "Session not found or already revoked",
    );

    sessionRepository.findActiveById.mockResolvedValue(session({ userId: "user-2" }));
    await expect(service.revokeSession("session-1", "user-1")).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(sessionRepository.revoke).toHaveBeenCalledTimes(1);
  });

  it("revokes all sessions and reports missing ones", async () => {
    const { service, sessionRepository } = makeService();
    await expect(service.revokeAllSessions("user-1")).resolves.toBeUndefined();

    sessionRepository.revokeAllByUserId.mockResolvedValue(false);
    await expect(service.revokeAllSessions("user-1")).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it("rotates the refresh token and issues a fresh access token on refresh", async () => {
    const refreshToken = "current-refresh-token";
    const refreshTokenHash = await argon2.hash(refreshToken);
    const matched = session({ id: "session-1", refreshTokenHash });
    const { service, sessionRepository, accessTokenService } = makeService({
      sessionRepository: { findActiveWithRefreshTokens: vi.fn(async () => [matched]) },
    });

    const result = await service.refreshSession(refreshToken);

    expect(result.refreshToken).not.toBe(refreshToken);
    expect(sessionRepository.updateRefreshToken).toHaveBeenCalledOnce();
    const [sessionId, expectedHash, nextHash] = sessionRepository.updateRefreshToken.mock.calls[0]!;
    expect(sessionId).toBe("session-1");
    expect(expectedHash).toBe(refreshTokenHash);
    expect(await argon2.verify(nextHash, result.refreshToken)).toBe(true);
    expect(accessTokenService.create).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "access", sessionId: "session-1" }),
    );
  });

  it("rejects refresh with an unknown token or an inactive user", async () => {
    const { service } = makeService();
    await expect(service.refreshSession("unknown")).rejects.toBeInstanceOf(UserNotFoundError);

    const refreshToken = "current-refresh-token";
    const refreshTokenHash = await argon2.hash(refreshToken);
    const inactive = makeService({
      sessionRepository: {
        findActiveWithRefreshTokens: vi.fn(async () => [session({ refreshTokenHash })]),
      },
      userRepository: { findById: vi.fn(async () => user({ status: "suspended" })) },
    });
    await expect(inactive.service.refreshSession(refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(inactive.sessionRepository.updateRefreshToken).not.toHaveBeenCalled();
  });

  it("rejects a replayed refresh token when atomic rotation loses the race", async () => {
    const refreshToken = "current-refresh-token";
    const refreshTokenHash = await argon2.hash(refreshToken);
    const matched = session({ id: "session-1", refreshTokenHash });
    const { service, sessionRepository, accessTokenService } = makeService({
      sessionRepository: {
        findActiveWithRefreshTokens: vi.fn(async () => [matched]),
        updateRefreshToken: vi.fn(async () => false),
      },
    });

    await expect(service.refreshSession(refreshToken)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(accessTokenService.create).not.toHaveBeenCalled();
    expect(sessionRepository.revoke).not.toHaveBeenCalled();
  });

  it("does not create a session when the user no longer exists", async () => {
    const { service, sessionRepository } = makeService({
      userRepository: { findById: vi.fn(async () => null) },
    });
    await expect(service.createSession({
      userId: "missing",
      ipAddress: "127.0.0.1",
      device: "Desktop",
      browser: "Chrome",
      operatingSystem: "Windows",
      location: "Antananarivo",
      remember: false,
    })).rejects.toBeInstanceOf(UserNotFoundError);
    expect(sessionRepository.create).not.toHaveBeenCalled();
  });

  it("reports whether a session is active", async () => {
    const { service, sessionRepository } = makeService();
    await expect(service.isActiveSession("session-1")).resolves.toBe(true);
    sessionRepository.findActiveById.mockResolvedValue(null);
    await expect(service.isActiveSession("missing")).resolves.toBe(false);
  });
});
