import { describe, expect, it, vi } from "vitest";
import argon2 from "argon2";
import { AuthService } from "../src/service/auth.service.js";
import { VerificationChannel, VerificationPurpose } from "../src/types/verification.js";

describe("phone verification flow", () => {
  it("sends phone verification through the notification event flow", async () => {
    const userRepository = {
      findById: vi.fn().mockResolvedValue({ phone: "+261341234567", pendingPhone: null }),
    };
    const verificationRepository = {
      invalidateActive: vi.fn().mockResolvedValue(undefined),
    };
    const verificationCode = { createVerificationCode: vi.fn().mockResolvedValue(undefined) };
    const service = new AuthService(
      userRepository as any,
      verificationRepository as any,
      verificationCode as any,
    );

    await service.sendPhoneCode("user-1", VerificationPurpose.phone_verification);

    expect(verificationRepository.invalidateActive).toHaveBeenCalledWith(
      "user-1",
      VerificationChannel.phone,
      VerificationPurpose.phone_verification,
    );
    expect(verificationCode.createVerificationCode).toHaveBeenCalledWith({
      userId: "user-1",
      channel: VerificationChannel.phone,
      destination: "+261341234567",
      purpose: VerificationPurpose.phone_verification,
    });
  });

  it("verifies phone codes against Auth's stored hash and consumes them once", async () => {
    const codeHash = await argon2.hash("123456");
    const verificationRepository = {
      findLatestActive: vi.fn().mockResolvedValue({
        id: "verification-1",
        codeHash,
        expiresAt: new Date(Date.now() + 60_000),
      }),
      consume: vi.fn().mockResolvedValue(true),
    };
    const service = new AuthService(
      {} as any,
      verificationRepository as any,
      {} as any,
    );

    await service.verifyPhoneCode("user-1", "123456", VerificationPurpose.phone_verification);

    expect(verificationRepository.findLatestActive).toHaveBeenCalledWith(
      "user-1",
      VerificationChannel.phone,
      VerificationPurpose.phone_verification,
    );
    expect(verificationRepository.consume).toHaveBeenCalledWith("verification-1");
  });
});