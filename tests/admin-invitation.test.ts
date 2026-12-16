import { describe, expect, it, vi } from "vitest";
import argon2 from "argon2";
import { AuthService } from "../src/service/auth.service.js";
import type { UserRepository } from "../src/repository/user.repository.js";
import type { VerificationCodeRepository } from "../src/repository/verificationCode.repository.js";
import type { VerificationCodeService } from "../src/service/verificationCode.service.js";

describe("admin invitation acceptance", () => {
  it("sets a password and consumes a valid invitation code", async () => {
    const invitationCode = "123456";
    const verification = {
      id: "verification-id",
      codeHash: await argon2.hash(invitationCode),
      expiresAt: new Date(Date.now() + 60_000),
      attemptCount: 0,
    };
    const completeAdminInvitation = vi.fn();
    const userRepository = {
      findByEmail: vi.fn().mockResolvedValue({
        id: "admin-id",
        role: "admin",
        adminRole: "moderator",
        emailVerified: false,
        status: "active",
      }),
      completeAdminInvitation,
    };
    const verificationRepository = {
      findLatestActive: vi.fn().mockResolvedValue(verification),
      incrementFailedAttempt: vi.fn(),
    };
    const service = new AuthService(
      userRepository as unknown as UserRepository,
      verificationRepository as unknown as VerificationCodeRepository,
      {} as VerificationCodeService,
    );

    await service.acceptAdminInvitation("MODERATOR@EXAMPLE.COM", invitationCode, "SecurePass1!");

    const passwordHash = completeAdminInvitation.mock.calls[0]?.[2];
    expect(await argon2.verify(passwordHash, "SecurePass1!")).toBe(true);
    expect(userRepository.findByEmail).toHaveBeenCalledWith("moderator@example.com");
    expect(completeAdminInvitation).toHaveBeenCalledWith("admin-id", "verification-id", passwordHash);
  });

  it("does not look up codes for non-admin accounts", async () => {
    const userRepository = {
      findByEmail: vi.fn().mockResolvedValue({
        id: "buyer-id",
        role: "buyer",
        adminRole: null,
        emailVerified: false,
        status: "active",
      }),
    };
    const verificationRepository = { findLatestActive: vi.fn() };
    const service = new AuthService(
      userRepository as unknown as UserRepository,
      verificationRepository as unknown as VerificationCodeRepository,
      {} as VerificationCodeService,
    );

    await expect(
      service.acceptAdminInvitation("buyer@example.com", "123456", "SecurePass1!"),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(verificationRepository.findLatestActive).not.toHaveBeenCalled();
  });
});
