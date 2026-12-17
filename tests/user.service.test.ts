import { describe, expect, it, vi } from "vitest";

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (tx: object) => unknown) => callback({})),
  },
}));

import { UserService } from "../src/service/user.service.js";
import { LowStrengthPasswordError } from "../src/errorHandler/InvalidCredentialError.js";
import { VerificationChannel, VerificationPurpose } from "../src/types/verification.js";

function makeService(options: { email?: string | null; phone?: string | null } = {}) {
  const profile = {
    id: "user-1",
    firstName: "Jane",
    lastName: "Doe",
    email: options.email ?? null,
    phone: options.phone ?? null,
  };
  const userRepository = {
    findByEmail: vi.fn(async () => null),
    findByPhone: vi.fn(async () => null),
    createUser: vi.fn(async (_tx: unknown, data: unknown) => data),
  };
  const userClient = {
    createUser: vi.fn(async () => profile),
    deleteUser: vi.fn(async () => undefined),
  };
  const verificationCodeService = {
    createVerificationCode: vi.fn(async () => ({ VerificationId: "verification-1" })),
  };
  return {
    service: new UserService(userRepository as any, userClient as any, verificationCodeService as any),
    userRepository,
    userClient,
    verificationCodeService,
  };
}

describe("UserService.createUser registration side effects", () => {
  it("rejects a weak password before creating a remote user profile", async () => {
    const { service, userClient } = makeService({ email: "jane@example.com" });

    await expect(service.createUser({
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@example.com",
      password: "weak",
    } as any)).rejects.toBeInstanceOf(LowStrengthPasswordError);

    expect(userClient.createUser).not.toHaveBeenCalled();
  });

  it("creates a phone verification code for phone-only registrations", async () => {
    const { service, verificationCodeService } = makeService({ phone: "+261340000001" });

    await service.createUser({
      firstName: "Jane",
      lastName: "Doe",
      phone: "+261340000001",
      password: "StrongPassword1!",
    } as any);

    expect(verificationCodeService.createVerificationCode).toHaveBeenCalledWith({
      userId: "user-1",
      channel: VerificationChannel.phone,
      destination: "+261340000001",
      purpose: VerificationPurpose.phone_verification,
    }, expect.anything());
  });
});
