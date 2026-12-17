import argon2 from "argon2";
import { describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/service/auth.service.js";
import {
  InvalidVerificationCode,
  VerificationRateLimitError,
} from "../src/errorHandler/EmailNotVerified.js";
import { VerificationChannel, VerificationPurpose } from "../src/types/verification.js";

const future = () => new Date(Date.now() + 300_000);

async function makeService(options: {
  attemptCount?: number;
  code?: string;
  incrementResult?: boolean;
  consumeResult?: boolean;
} = {}) {
  const codeHash = await argon2.hash(options.code ?? "123456");
  const user = {
    id: "user-1",
    firstName: "Jane",
    lastName: "Doe",
    email: "jane@example.com",
    phone: "+261340000001",
    pendingEmail: null,
    pendingPhone: null,
    role: "buyer",
    adminRole: null,
    status: "active",
    emailVerified: true,
    phoneVerified: true,
    password: "hash",
  };
  const verificationRepository = {
    findLatestActive: vi.fn(async () => ({
      id: "verification-1",
      codeHash,
      expiresAt: future(),
      attemptCount: options.attemptCount ?? 0,
      createdAt: new Date(),
    })),
    incrementFailedAttempt: vi.fn(async () => options.incrementResult ?? true),
    consume: vi.fn(async () => options.consumeResult ?? true),
    invalidateActive: vi.fn(async () => undefined),
  };
  const userRepository = {
    findById: vi.fn(async () => user),
    findAccountById: vi.fn(async () => user),
    markEmailAsVerified: vi.fn(async () => undefined),
    markPhoneAsVerified: vi.fn(async () => undefined),
    updatePassword: vi.fn(async () => undefined),
    changeEmail: vi.fn(async () => undefined),
    changePhone: vi.fn(async () => undefined),
    clearPendingEmail: vi.fn(async () => undefined),
    clearPendingPhone: vi.fn(async () => undefined),
  };
  const verificationCode = { createVerificationCode: vi.fn(async () => ({})) };
  const service = new AuthService(
    userRepository as any,
    verificationRepository as any,
    verificationCode as any,
  );
  return { service, verificationRepository, userRepository };
}

describe("verification code attempt limits", () => {
  it("counts a wrong email, phone, and password-reset code and never consumes or grants access", async () => {
    const email = await makeService();
    await expect(
      email.service.verifyUserCode("user-1", "000000", VerificationChannel.email),
    ).rejects.toBeInstanceOf(InvalidVerificationCode);
    expect(email.verificationRepository.incrementFailedAttempt).toHaveBeenCalledWith("verification-1");
    expect(email.verificationRepository.consume).not.toHaveBeenCalled();
    expect(email.userRepository.markEmailAsVerified).not.toHaveBeenCalled();

    const phone = await makeService();
    await expect(
      phone.service.verifyUserCode("user-1", "000000", VerificationChannel.phone),
    ).rejects.toBeInstanceOf(InvalidVerificationCode);
    expect(phone.verificationRepository.incrementFailedAttempt).toHaveBeenCalledWith("verification-1");
    expect(phone.verificationRepository.consume).not.toHaveBeenCalled();
    expect(phone.userRepository.markPhoneAsVerified).not.toHaveBeenCalled();

    const reset = await makeService();
    await expect(
      reset.service.resetPassword("user-1", "000000", "NewStrongPass1!", "email"),
    ).rejects.toBeInstanceOf(InvalidVerificationCode);
    expect(reset.verificationRepository.incrementFailedAttempt).toHaveBeenCalledWith("verification-1");
    expect(reset.verificationRepository.consume).not.toHaveBeenCalled();
    expect(reset.userRepository.updatePassword).not.toHaveBeenCalled();
  });

  it("rejects the fifth failed code as rate-limited when the atomic increment is refused", async () => {
    const { service, verificationRepository } = await makeService({ incrementResult: false });

    await expect(
      service.verifyUserCode("user-1", "000000", VerificationChannel.email),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);
    expect(verificationRepository.incrementFailedAttempt).toHaveBeenCalledWith("verification-1");
    expect(verificationRepository.consume).not.toHaveBeenCalled();
  });

  it("refuses to verify when the stored attempt count already reached the limit", async () => {
    const { service, verificationRepository, userRepository } = await makeService({
      attemptCount: 5,
      code: "123456",
    });

    await expect(
      service.verifyUserCode("user-1", "123456", VerificationChannel.email),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);
    expect(verificationRepository.incrementFailedAttempt).not.toHaveBeenCalled();
    expect(verificationRepository.consume).not.toHaveBeenCalled();
    expect(userRepository.markEmailAsVerified).not.toHaveBeenCalled();
  });

  it("still accepts the correct code below the attempt limit and consumes it exactly once", async () => {
    const { service, verificationRepository, userRepository } = await makeService({
      attemptCount: 4,
      code: "123456",
    });

    await service.verifyUserCode("user-1", "123456", VerificationChannel.email);

    expect(verificationRepository.incrementFailedAttempt).not.toHaveBeenCalled();
    expect(verificationRepository.consume).toHaveBeenCalledWith("verification-1");
    expect(userRepository.markEmailAsVerified).toHaveBeenCalledWith("user-1");
  });

  it("also limits sudo and password-reset phone code attempts", async () => {
    const sudo = await makeService({ attemptCount: 5 });
    await expect(
      sudo.service.verifySudoMethod("user-1", "123456", "phone"),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);
    expect(sudo.verificationRepository.findLatestActive).toHaveBeenCalledWith(
      "user-1",
      VerificationChannel.phone,
      VerificationPurpose.sudo,
    );

    const reset = await makeService();
    await expect(
      reset.service.resetPassword("user-1", "000000", "NewStrongPass1!", "phone"),
    ).rejects.toBeInstanceOf(InvalidVerificationCode);
    expect(reset.verificationRepository.incrementFailedAttempt).toHaveBeenCalledWith("verification-1");
    expect(reset.userRepository.updatePassword).not.toHaveBeenCalled();
  });
});
