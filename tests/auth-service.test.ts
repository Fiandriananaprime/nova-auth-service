import argon2 from "argon2";
import { describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/service/auth.service.js";
import {
  InvalidCredentialsError,
  LowStrengthPasswordError,
} from "../src/errorHandler/InvalidCredentialError.js";
import {
  EmailNotVerifiedError,
  ExpiredVerificationCode,
  InvalidVerificationCode,
  PhoneNotVerifiedError,
  VerificationNotFound,
  VerificationRateLimitError,
} from "../src/errorHandler/EmailNotVerified.js";
import { UserNotFoundError } from "../src/errorHandler/UserError.js";
import { VerificationChannel, VerificationPurpose } from "../src/types/verification.js";

const baseUser = (overrides: Record<string, unknown> = {}) => ({
  id: "user-1",
  firstName: "Jane",
  lastName: "Doe",
  email: "jane@example.com",
  phone: "+261340000001",
  role: "buyer",
  adminRole: null,
  status: "active",
  emailVerified: true,
  phoneVerified: true,
  pendingEmail: null,
  pendingPhone: null,
  password: "not-used-in-lookup",
  createdAt: new Date(),
  ...overrides,
});

const future = (offsetMs = 300_000) => new Date(Date.now() + offsetMs);
const past = (offsetMs = 300_000) => new Date(Date.now() - offsetMs);

async function hashed(code: string) {
  return argon2.hash(code);
}

function makeService(options: {
  user?: ReturnType<typeof baseUser> | null;
  usersByEmail?: Record<string, ReturnType<typeof baseUser> | null>;
  usersByPhone?: Record<string, ReturnType<typeof baseUser> | null>;
  verification?: Record<string, unknown> | null;
  securityInfo?: Record<string, unknown> | null;
  verificationCode?: Record<string, unknown>;
  twoFactorService?: Record<string, unknown>;
} = {}) {
  const user = options.user === undefined ? baseUser() : options.user;
  const storedPassword = user?.password;
  const userRepository = {
    findByEmail: vi.fn(async (email: string) =>
      options.usersByEmail?.[email] ?? (user?.email === email ? user : null),
    ),
    findByPhone: vi.fn(async (phone: string) =>
      options.usersByPhone?.[phone] ?? (user?.phone === phone ? user : null),
    ),
    findById: vi.fn(async () => user),
    findAccountById: vi.fn(async () => user),
    getSecurityInfo: vi.fn(async () => options.securityInfo ?? null),
    markEmailAsVerified: vi.fn(async () => undefined),
    markPhoneAsVerified: vi.fn(async () => undefined),
    updatePassword: vi.fn(async () => undefined),
    changeEmail: vi.fn(async () => undefined),
    changePhone: vi.fn(async () => undefined),
    clearPendingEmail: vi.fn(async () => undefined),
    clearPendingPhone: vi.fn(async () => undefined),
    completeAdminInvitation: vi.fn(async () => undefined),
  };
  const verificationRepository = {
    findLatestActive: vi.fn(async () => options.verification ?? null),
    incrementFailedAttempt: vi.fn(async () => true),
    consume: vi.fn(async () => true),
    invalidateActive: vi.fn(async () => undefined),
  };
  const verificationCode = options.verificationCode ?? {
    createVerificationCode: vi.fn(async () => ({ VerificationId: "verification-1", expiresAt: future() })),
  };
  const service = new AuthService(
    userRepository as any,
    verificationRepository as any,
    verificationCode as any,
    options.twoFactorService as any,
  );
  return { service, userRepository, verificationRepository, verificationCode, storedPassword };
}

async function activeUserWithPassword(overrides: Record<string, unknown> = {}) {
  const password = await argon2.hash("StrongPassword1!");
  return baseUser({ password, ...overrides });
}

describe("AuthService.login", () => {
  it("logs in an active verified email user and strips the password hash", async () => {
    const user = await activeUserWithPassword();
    const { service, userRepository } = makeService({ user });

    const result = await service.login({ identifier: user.email, password: "StrongPassword1!" });

    expect(userRepository.findByEmail).toHaveBeenCalledWith(user.email);
    expect(result).not.toHaveProperty("password");
    expect(result).toMatchObject({ id: "user-1", email: user.email });
  });

  it("logs in an active verified phone user through phone lookup", async () => {
    const user = await activeUserWithPassword();
    const { service, userRepository } = makeService({ user });

    const result = await service.login({ identifier: user.phone, password: "StrongPassword1!" });

    expect(userRepository.findByPhone).toHaveBeenCalledWith(user.phone);
    expect(result).not.toHaveProperty("password");
  });

  it("rejects an unknown account with the generic invalid credentials error", async () => {
    const { service } = makeService({ user: null });
    await expect(
      service.login({ identifier: "missing@example.com", password: "StrongPassword1!" }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it("rejects a suspended or inactive account before checking the password", async () => {
    const user = await activeUserWithPassword({ status: "suspended" });
    const { service } = makeService({ user });
    await expect(
      service.login({ identifier: user.email, password: "StrongPassword1!" }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it("rejects an unverified email and an unverified phone with distinct errors", async () => {
    const unverifiedEmail = await activeUserWithPassword({ emailVerified: false });
    const emailService = makeService({ user: unverifiedEmail }).service;
    await expect(
      emailService.login({ identifier: unverifiedEmail.email, password: "StrongPassword1!" }),
    ).rejects.toBeInstanceOf(EmailNotVerifiedError);

    const unverifiedPhone = await activeUserWithPassword({ phoneVerified: false });
    const phoneService = makeService({ user: unverifiedPhone }).service;
    await expect(
      phoneService.login({ identifier: unverifiedPhone.phone, password: "StrongPassword1!" }),
    ).rejects.toBeInstanceOf(PhoneNotVerifiedError);
  });

  it("rejects an incorrect password without revealing which credential failed", async () => {
    const user = await activeUserWithPassword();
    const { service } = makeService({ user });
    await expect(
      service.login({ identifier: user.email, password: "WrongPassword9!" }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });
});

describe("AuthService admin invitation and password reset", () => {
  it("accepts a valid admin invitation, hashes the new password, and completes the invitation", async () => {
    const codeHash = await hashed("123456");
    const user = baseUser({
      email: "admin@example.com",
      role: "admin",
      adminRole: "admin",
      emailVerified: false,
      password: await hashed("random-invitation-password"),
    });
    const { service, userRepository, verificationRepository } = makeService({
      user,
      verification: {
        id: "verification-1",
        codeHash,
        expiresAt: future(),
        attemptCount: 0,
        createdAt: new Date(),
      },
    });

    await service.acceptAdminInvitation("  ADMIN@example.com ", "123456", "StrongPassword1!");

    expect(userRepository.findByEmail).toHaveBeenCalledWith("admin@example.com");
    expect(verificationRepository.findLatestActive).toHaveBeenCalledWith(
      user.id,
      VerificationChannel.email,
      VerificationPurpose.admin_invitation,
    );
    const [userId, verificationId, passwordHash] =
      userRepository.completeAdminInvitation.mock.calls[0]!;
    expect(userId).toBe(user.id);
    expect(verificationId).toBe("verification-1");
    expect(passwordHash).not.toBe("StrongPassword1!");
    expect(await argon2.verify(passwordHash, "StrongPassword1!")).toBe(true);
  });

  it("rejects weak passwords before reading the account", async () => {
    const { service, userRepository } = makeService();
    await expect(
      service.acceptAdminInvitation("admin@example.com", "123456", "weak"),
    ).rejects.toBeInstanceOf(LowStrengthPasswordError);
    expect(userRepository.findByEmail).not.toHaveBeenCalled();
  });

  it("rejects invitations for non-admin, verified, or inactive accounts", async () => {
    const cases = [
      baseUser({ role: "buyer" }),
      baseUser({ role: "admin", adminRole: "admin", emailVerified: true }),
      baseUser({ role: "admin", adminRole: "admin", emailVerified: false, status: "suspended" }),
      baseUser({ role: "admin", adminRole: null, emailVerified: false }),
    ];
    for (const user of cases) {
      const { service } = makeService({ user });
      await expect(
        service.acceptAdminInvitation(user.email, "123456", "StrongPassword1!"),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
    }
  });

  it("rejects missing, expired, rate-limited, and invalid invitation codes", async () => {
    const user = baseUser({
      email: "admin@example.com",
      role: "admin",
      adminRole: "admin",
      emailVerified: false,
      password: await hashed("x"),
    });
    const { service: missing } = makeService({ user, verification: null });
    await expect(
      missing.acceptAdminInvitation(user.email, "123456", "StrongPassword1!"),
    ).rejects.toBeInstanceOf(VerificationNotFound);

    const codeHash = await hashed("123456");
    const { service: expired } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: past(), attemptCount: 0, createdAt: new Date() },
    });
    await expect(
      expired.acceptAdminInvitation(user.email, "123456", "StrongPassword1!"),
    ).rejects.toBeInstanceOf(ExpiredVerificationCode);

    const { service: limited } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 5, createdAt: new Date() },
    });
    await expect(
      limited.acceptAdminInvitation(user.email, "123456", "StrongPassword1!"),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);

    const { service: wrong, verificationRepository } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });
    await expect(
      wrong.acceptAdminInvitation(user.email, "654321", "StrongPassword1!"),
    ).rejects.toBeInstanceOf(InvalidVerificationCode);
    expect(verificationRepository.incrementFailedAttempt).toHaveBeenCalledWith("v");

    verificationRepository.incrementFailedAttempt.mockResolvedValue(false);
    await expect(
      wrong.acceptAdminInvitation(user.email, "654321", "StrongPassword1!"),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);
  });

  it("requests a password reset code on the email channel and enforces 2FA method selection", async () => {
    const user = baseUser();
    const verificationCode = { createVerificationCode: vi.fn() };
    const { service } = makeService({
      user,
      securityInfo: { emailVerified: true, phoneVerified: true, twoFactorSettings: { enabled: true } },
      verificationCode,
    });

    await expect(service.requestPasswordReset(user.id, user.email, "email")).resolves.toEqual(["email"]);
    expect(verificationCode.createVerificationCode).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: VerificationChannel.email,
        purpose: VerificationPurpose.reset_password,
        destination: user.email,
      }),
    );
    await expect(service.requestPasswordReset(user.id, user.email, "totp")).resolves.toEqual(["totp"]);
    const available = await service.requestPasswordReset(user.id, user.email);
    expect(available).toEqual(["email", "phone", "totp", "recovery_code"]);
  });

  it("rejects a password reset request for an unknown user or unavailable method", async () => {
    const { service } = makeService({
      user: null,
      securityInfo: { emailVerified: false, phoneVerified: false, twoFactorSettings: { enabled: false } },
    });
    await expect(
      service.requestPasswordReset("missing", "missing@example.com", "email"),
    ).rejects.toBeInstanceOf(UserNotFoundError);

    const user = baseUser();
    const enabled = makeService({
      user,
      securityInfo: { emailVerified: true, phoneVerified: true, twoFactorSettings: { enabled: false } },
    }).service;
    await expect(
      enabled.requestPasswordReset(user.id, user.email, "totp"),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it("resets a password after verifying the email code and hashes the new password", async () => {
    const user = baseUser();
    const codeHash = await hashed("123456");
    const { service, userRepository } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });

    await service.resetPassword(user.id, "123456", "NewStrongPass1!", "email");

    const [userId, passwordHash] = userRepository.updatePassword.mock.calls[0]!;
    expect(userId).toBe(user.id);
    expect(passwordHash).not.toBe("NewStrongPass1!");
    expect(await argon2.verify(passwordHash, "NewStrongPass1!")).toBe(true);
  });

  it("rejects weak passwords on reset and sudo change before consuming codes or updating storage", async () => {
    const user = baseUser();
    const codeHash = await hashed("123456");
    const reset = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });
    await expect(
      reset.service.resetPassword(user.id, "123456", "weak", "email"),
    ).rejects.toBeInstanceOf(LowStrengthPasswordError);
    expect(reset.verificationRepository.consume).not.toHaveBeenCalled();
    expect(reset.userRepository.updatePassword).not.toHaveBeenCalled();

    const sudo = makeService({ user });
    await expect(
      sudo.service.changePasswordFromSudo(user.id, "weak"),
    ).rejects.toBeInstanceOf(LowStrengthPasswordError);
    expect(sudo.userRepository.updatePassword).not.toHaveBeenCalled();
  });

  it("uses the two-factor service when resetting through TOTP or a recovery code", async () => {
    const user = baseUser();
    const twoFactorService = { verifyTotpCode: vi.fn(), useRecoveryCode: vi.fn() };
    const { service, userRepository } = makeService({
      user,
      securityInfo: { emailVerified: true, phoneVerified: true, twoFactorSettings: { enabled: true } },
      twoFactorService,
    });

    await service.resetPassword(user.id, "123456", "NewStrongPass1!", "totp");
    expect(twoFactorService.verifyTotpCode).toHaveBeenCalledWith(user.id, "123456");
    expect(userRepository.updatePassword).toHaveBeenCalledOnce();

    await service.resetPassword(user.id, "12345678", "NewStrongPass1!", "recovery_code");
    expect(twoFactorService.useRecoveryCode).toHaveBeenCalledWith(user.id, "12345678");
    expect(userRepository.updatePassword).toHaveBeenCalledTimes(2);
  });
});

describe("AuthService verification flows", () => {
  it("rate limits repeated email verification code requests", async () => {
    const user = baseUser();
    const { service, verificationCode } = makeService({
      user,
      verification: {
        id: "v",
        codeHash: "hash",
        expiresAt: future(),
        attemptCount: 0,
        createdAt: new Date(),
      },
    });
    await expect(
      service.sendEmailCode(user.id, VerificationPurpose.email_verification),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);
    expect(verificationCode.createVerificationCode).not.toHaveBeenCalled();
  });

  it("invalidates active codes before creating a new email verification code", async () => {
    const user = baseUser();
    const verificationCode = { createVerificationCode: vi.fn() };
    const { service, verificationRepository } = makeService({
      user,
      verification: {
        id: "v",
        codeHash: "hash",
        expiresAt: future(),
        attemptCount: 0,
        createdAt: past(60_000),
      },
      verificationCode,
    });

    await service.sendEmailCode(user.id, VerificationPurpose.email_verification);

    expect(verificationRepository.invalidateActive).toHaveBeenCalledWith(
      user.id,
      VerificationChannel.email,
      VerificationPurpose.email_verification,
    );
    expect(verificationCode.createVerificationCode).toHaveBeenCalledOnce();
  });

  it("rate limits phone code requests per user and purpose in memory", async () => {
    const user = baseUser();
    const verificationCode = { createVerificationCode: vi.fn() };
    const { service } = makeService({ user, verificationCode });

    await service.sendPhoneCode(user.id, VerificationPurpose.phone_verification);
    await expect(
      service.sendPhoneCode(user.id, VerificationPurpose.phone_verification),
    ).rejects.toBeInstanceOf(VerificationRateLimitError);
    expect(verificationCode.createVerificationCode).toHaveBeenCalledOnce();
  });

  it("uses pendingPhone for phone-change codes and rejects a missing destination", async () => {
    const user = baseUser({ pendingPhone: "+261340000002" });
    const verificationCode = { createVerificationCode: vi.fn() };
    const { service } = makeService({ user, verificationCode });
    await service.sendPhoneCode(user.id, VerificationPurpose.phone_change);
    expect(verificationCode.createVerificationCode).toHaveBeenCalledWith(
      expect.objectContaining({ destination: "+261340000002", purpose: VerificationPurpose.phone_change }),
    );

    const withoutPhone = makeService({ user: baseUser({ phone: null, pendingPhone: null }) }).service;
    await expect(
      withoutPhone.sendPhoneCode(user.id, VerificationPurpose.phone_change),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it("marks email or phone as verified only after the code is consumed", async () => {
    const user = baseUser();
    const codeHash = await hashed("123456");
    const verification = { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() };
    const { service, userRepository, verificationRepository } = makeService({ user, verification });

    await service.verifyUserCode(user.id, "123456", VerificationChannel.email);
    expect(verificationRepository.consume).toHaveBeenCalledWith("v");
    expect(userRepository.markEmailAsVerified).toHaveBeenCalledWith(user.id);

    await service.verifyUserCode(user.id, "123456", VerificationChannel.phone);
    expect(userRepository.markPhoneAsVerified).toHaveBeenCalledWith(user.id);
  });

  it("rejects expired and invalid verification codes and failed consumption races", async () => {
    const user = baseUser();
    const codeHash = await hashed("123456");
    const { service: expired } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: past(1), attemptCount: 0, createdAt: new Date() },
    });
    await expect(
      expired.verifyUserCode(user.id, "123456", VerificationChannel.email),
    ).rejects.toBeInstanceOf(ExpiredVerificationCode);

    const { service: invalid } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });
    await expect(
      invalid.verifyUserCode(user.id, "000000", VerificationChannel.email),
    ).rejects.toBeInstanceOf(InvalidVerificationCode);

    const { service: consumed, verificationRepository } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });
    verificationRepository.consume.mockResolvedValue(false);
    await expect(
      consumed.verifyUserCode(user.id, "123456", VerificationChannel.email),
    ).rejects.toBeInstanceOf(VerificationNotFound);
  });

  it("confirms pending email and phone changes and clears pending values", async () => {
    const user = baseUser({ pendingEmail: "new@example.com", pendingPhone: "+261340000003" });
    const codeHash = await hashed("123456");
    const { service, userRepository } = makeService({
      user,
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });

    await service.confirmEmailChange(user.id, "123456");
    expect(userRepository.changeEmail).toHaveBeenCalledWith(user.id, "new@example.com");
    expect(userRepository.clearPendingEmail).toHaveBeenCalledWith(user.id);

    await service.confirmPhoneChange(user.id, "123456");
    expect(userRepository.changePhone).toHaveBeenCalledWith(user.id, "+261340000003");
    expect(userRepository.clearPendingPhone).toHaveBeenCalledWith(user.id);

    const { service: withoutPending } = makeService({
      user: baseUser({ pendingEmail: null }),
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
    });
    await expect(withoutPending.confirmEmailChange(user.id, "123456")).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
  });

  it("verifies sudo codes for every supported method", async () => {
    const user = baseUser();
    const codeHash = await hashed("123456");
    const twoFactorService = { verifyTotpCode: vi.fn(), useRecoveryCode: vi.fn() };
    const { service } = makeService({
      user,
      securityInfo: { emailVerified: true, phoneVerified: true, twoFactorSettings: { enabled: true } },
      verification: { id: "v", codeHash, expiresAt: future(), attemptCount: 0, createdAt: new Date() },
      twoFactorService,
    });

    await service.verifySudoMethod(user.id, "123456", "totp");
    expect(twoFactorService.verifyTotpCode).toHaveBeenCalledWith(user.id, "123456");
    await service.verifySudoMethod(user.id, "12345678", "recovery_code");
    expect(twoFactorService.useRecoveryCode).toHaveBeenCalledWith(user.id, "12345678");
    await service.verifySudoMethod(user.id, "123456", "email");
    await service.verifySudoMethod(user.id, "123456", "phone");
  });

  it("does not rewrite the password when a sudo password change matches the current one", async () => {
    const user = await activeUserWithPassword();
    const { service, userRepository } = makeService({ user });

    await service.changePasswordFromSudo(user.id, "StrongPassword1!");
    expect(userRepository.updatePassword).not.toHaveBeenCalled();

    await service.changePasswordFromSudo(user.id, "AnotherStrong1!");
    expect(userRepository.updatePassword).toHaveBeenCalledOnce();
  });

  it("throws a not-found error for unknown users in password change and email code flows", async () => {
    const { service } = makeService({ user: null });
    await expect(service.changePasswordFromSudo("missing", "StrongPassword1!")).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
    await expect(
      service.sendEmailCode("missing", VerificationPurpose.email_verification),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });
});
