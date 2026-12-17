import argon2 from "argon2";

import { UserRepository } from "../repository/user.repository.js";


import { InvalidCredentialsError, LowStrengthPasswordError } from "../errorHandler/InvalidCredentialError.js";
import {
  EmailNotVerifiedError,
  ExpiredVerificationCode,
  InvalidVerificationCode,
  PhoneNotVerifiedError,
  VerificationNotFound,
  VerificationRateLimitError,
} from "../errorHandler/EmailNotVerified.js";

import type { VerificationCodeService } from "./verificationCode.service.js";

import { VerificationChannel, VerificationPurpose } from "../types/verification.js";
import type { VerificationCodeRepository } from "../repository/verificationCode.repository.js";
import { UserNotFoundError } from "../errorHandler/UserError.js";
import type { TwoFactorService } from "./twoFactor.service.js";
import type { Channel } from "../types/verification.js";
import { isStrongPassword } from "../utils/password-policy.js";
import {
  InMemoryLoginAttemptService,
  type LoginAttemptService,
} from "./loginAttempt.service.js";


const RESEND_COOLDOWN_MS = 30_000;
export class AuthService {
  private readonly phoneResendAt = new Map<string, number>();

  constructor(
    private readonly userRepository: UserRepository,
    private readonly verificationRepository: VerificationCodeRepository,
    private readonly verificationCode: VerificationCodeService,
    private readonly twoFactorService?: TwoFactorService,
    private readonly loginAttempts: LoginAttemptService = new InMemoryLoginAttemptService(),
  ) {}

  async login(data: {
    identifier: string;
    password: string;
  }) {
    const identifier = data.identifier.trim();
    const lookupIdentifier = identifier.includes("@") ? identifier.toLowerCase() : identifier;
    await this.loginAttempts.assertAllowed(lookupIdentifier);

    let user;
    if (identifier.includes("@")) {
      user = await this.userRepository.findByEmail(lookupIdentifier);
    } else {
      user = await this.userRepository.findByPhone(identifier);
    }

    if (!user) {
      await this.loginAttempts.recordFailure(lookupIdentifier);
      throw new InvalidCredentialsError();
    }
    if (user.status !== "active") {
      await this.loginAttempts.recordFailure(lookupIdentifier);
      throw new InvalidCredentialsError();
    }
    if (identifier.includes("@") && !user.emailVerified) throw new EmailNotVerifiedError();
    if (!identifier.includes("@") && !user.phoneVerified) throw new PhoneNotVerifiedError();

    const validPassword = await argon2.verify(user.password, data.password);

    if (!validPassword) {
      await this.loginAttempts.recordFailure(lookupIdentifier);
      throw new InvalidCredentialsError();
    }

    await this.loginAttempts.clear(lookupIdentifier);
    const { password, ...safeUser } = user;

    return safeUser;
  }

  async acceptAdminInvitation(email: string, code: string, newPassword: string) {
    if (!isStrongPassword(newPassword)) throw new LowStrengthPasswordError();

    const user = await this.userRepository.findByEmail(email.trim().toLowerCase());
    if (!user || user.role !== "admin" || !user.adminRole || user.emailVerified || user.status !== "active") {
      throw new InvalidCredentialsError();
    }

    const verification = await this.verificationRepository.findLatestActive(
      user.id,
      VerificationChannel.email,
      VerificationPurpose.admin_invitation,
    );
    if (!verification) throw new VerificationNotFound();
    if (verification.expiresAt < new Date()) throw new ExpiredVerificationCode();
    if (verification.attemptCount >= 5) throw new VerificationRateLimitError();
    if (!(await argon2.verify(verification.codeHash, code))) {
      if (!(await this.verificationRepository.incrementFailedAttempt(verification.id))) {
        throw new VerificationRateLimitError();
      }
      throw new InvalidVerificationCode();
    }

    const passwordHash = await argon2.hash(newPassword);
    await this.userRepository.completeAdminInvitation(user.id, verification.id, passwordHash);
  }

  async requestPasswordReset(userId: string, identifier: string, method?: Channel) {
    const securityInfo = await this.userRepository.getSecurityInfo(userId);
    if(!securityInfo) throw new UserNotFoundError();
    const user = await this.userRepository.findById(userId);
    if (!user) throw new UserNotFoundError();
    const availableMethods: Channel[] = [
      ...(securityInfo.emailVerified && user.email ? ["email" as const] : []),
      ...(securityInfo.phoneVerified && user.phone ? ["phone" as const] : []),
      ...(securityInfo.twoFactorSettings?.enabled ? ["totp" as const, "recovery_code" as const] : []),
    ];

    const channel = method ?? (identifier.includes("@") ? VerificationChannel.email : VerificationChannel.phone);
    if (method && !availableMethods.includes(method)) throw new InvalidCredentialsError();
    if (channel === "totp" || channel === "recovery_code") {
      if (!securityInfo.twoFactorSettings?.enabled) throw new InvalidCredentialsError();
      return [channel];
    }
    if (securityInfo.twoFactorSettings?.enabled && method === undefined) return availableMethods;
    if (channel === VerificationChannel.email) await this.sendEmailCode(userId, VerificationPurpose.reset_password);
    else await this.sendPhoneCode(userId, VerificationPurpose.reset_password);
    return [channel];
  }

  async resetPassword(userId: string, code: string, newPassword: string, channel: Channel) {
    if (!isStrongPassword(newPassword)) throw new LowStrengthPasswordError();

    if (channel === "totp" || channel === "recovery_code") {
      const securityInfo = await this.userRepository.getSecurityInfo(userId);
      if (!securityInfo?.twoFactorSettings?.enabled) throw new InvalidCredentialsError();
      if (!this.twoFactorService) throw new InvalidCredentialsError();
      if (channel === "totp") await this.twoFactorService.verifyTotpCode(userId, code);
      else await this.twoFactorService.useRecoveryCode(userId, code);
    } else if(channel === VerificationChannel.email){
      await this.verifyEmailCode(userId, code, VerificationPurpose.reset_password);
    } else {
      await this.verifyPhoneCode(userId, code, VerificationPurpose.reset_password);
    }

    const hashedPassword = await argon2.hash(newPassword);
    await this.userRepository.updatePassword(userId, hashedPassword);
  }

  async sendEmailCode(userId: string, purpose: VerificationPurpose) {
    const user = await this.userRepository.findById(userId);
    if (!user) throw new UserNotFoundError();
    if (!user.email) throw new UserNotFoundError();

    const latestCode = await this.verificationRepository.findLatestActive(
      userId,
      VerificationChannel.email,
      purpose,
    );

    if (latestCode && latestCode.createdAt.getTime() > Date.now() - RESEND_COOLDOWN_MS) {
      throw new VerificationRateLimitError();
    }

    await this.verificationRepository.invalidateActive(userId, VerificationChannel.email, purpose);

    await this.verificationCode.createVerificationCode({
      userId,
      channel: VerificationChannel.email,
      destination: user.email,
      purpose,
    });
  }

  async sendPhoneCode(userId: string, purpose: VerificationPurpose) {
    const user = await this.userRepository.findById(userId);
    if (!user) throw new UserNotFoundError();

    const phoneNumber = purpose === VerificationPurpose.phone_change ? user.pendingPhone : user.phone;
    if (!phoneNumber) throw new UserNotFoundError();

    const cooldownKey = `${userId}:${purpose}`;
    const lastSentAt = this.phoneResendAt.get(cooldownKey) ?? 0;
    if (lastSentAt > Date.now() - RESEND_COOLDOWN_MS) throw new VerificationRateLimitError();

    await this.verificationRepository.invalidateActive(userId, VerificationChannel.phone, purpose);
    await this.verificationCode.createVerificationCode({
      userId,
      channel: VerificationChannel.phone,
      destination: phoneNumber,
      purpose,
    });
    this.phoneResendAt.set(cooldownKey, Date.now());
  }

  private async verifyEmailCode(userId: string, code: string, purpose: VerificationPurpose) {
    const verificationCode = await this.verificationRepository.findLatestActive(
      userId,
      VerificationChannel.email,
      purpose,
    );
    if (!verificationCode) throw new VerificationNotFound();
    if (verificationCode.expiresAt < new Date()) throw new ExpiredVerificationCode();
    if ((verificationCode.attemptCount ?? 0) >= 5) throw new VerificationRateLimitError();
    if (!(await argon2.verify(verificationCode.codeHash, code))) {
      if (!(await this.verificationRepository.incrementFailedAttempt(verificationCode.id))) {
        throw new VerificationRateLimitError();
      }
      throw new InvalidVerificationCode();
    }
    if (!(await this.verificationRepository.consume(verificationCode.id))) throw new VerificationNotFound();
  }

  async verifyPhoneCode(userId: string, code: string, purpose: VerificationPurpose) {
    const verificationCode = await this.verificationRepository.findLatestActive(
      userId,
      VerificationChannel.phone,
      purpose,
    );
    if (!verificationCode) throw new VerificationNotFound();
    if (verificationCode.expiresAt < new Date()) throw new ExpiredVerificationCode();
    if ((verificationCode.attemptCount ?? 0) >= 5) throw new VerificationRateLimitError();
    if (!(await argon2.verify(verificationCode.codeHash, code))) {
      if (!(await this.verificationRepository.incrementFailedAttempt(verificationCode.id))) {
        throw new VerificationRateLimitError();
      }
      throw new InvalidVerificationCode();
    }
    if (!(await this.verificationRepository.consume(verificationCode.id))) throw new VerificationNotFound();
  }
  
  async verifyUserCode(
    userId: string,
    code: string,
    channel: VerificationChannel,
  ) {
    const purpose = channel === VerificationChannel.email
      ? VerificationPurpose.email_verification
      : VerificationPurpose.phone_verification;
    if (channel === VerificationChannel.email) await this.verifyEmailCode(userId, code, purpose);
    else await this.verifyPhoneCode(userId, code, purpose);

    channel === VerificationChannel.email
      ? await this.userRepository.markEmailAsVerified(userId)
      : await this.userRepository.markPhoneAsVerified(userId);
  }

  async verifySudoCode(
    userId: string,
    code: string,
    channel: VerificationChannel,
  ) {
    if (channel === VerificationChannel.email) await this.verifyEmailCode(userId, code, VerificationPurpose.sudo);
    else await this.verifyPhoneCode(userId, code, VerificationPurpose.sudo);
  }

  async verifySudoMethod(userId: string, code: string, method: Channel) {
    if (method === "totp" || method === "recovery_code") {
      const securityInfo = await this.userRepository.getSecurityInfo(userId);
      if (!securityInfo?.twoFactorSettings?.enabled) throw new InvalidCredentialsError();
      if (!this.twoFactorService) throw new InvalidCredentialsError();
      if (method === "totp") await this.twoFactorService.verifyTotpCode(userId, code);
      else await this.twoFactorService.useRecoveryCode(userId, code);
      return;
    }
    await this.verifySudoCode(
      userId,
      code,
      method === "email" ? VerificationChannel.email : VerificationChannel.phone,
    );
  }

  async confirmEmailChange(userId: string, code: string) {
    await this.verifyEmailCode(userId, code, VerificationPurpose.email_change);
    const user = await this.userRepository.findById(userId);
    if(!user) throw new UserNotFoundError();
    if(!user.pendingEmail) throw new UserNotFoundError();
    await this.userRepository.changeEmail(userId, user.pendingEmail);
    await this.userRepository.clearPendingEmail(userId);
  }

  async confirmPhoneChange(userId: string, code: string) {
    await this.verifyPhoneCode(userId, code, VerificationPurpose.phone_change);
    const user = await this.userRepository.findById(userId);
    if(!user) throw new UserNotFoundError();
    if(!user.pendingPhone) throw new UserNotFoundError();
    await this.userRepository.changePhone(userId, user.pendingPhone);
    await this.userRepository.clearPendingPhone(userId);
  }

  async changePasswordFromSudo(userId: string, newPassword: string) {
    if (!isStrongPassword(newPassword)) throw new LowStrengthPasswordError();
    const user = await this.userRepository.findAccountById(userId);
    if (!user) throw new UserNotFoundError();
    if (await argon2.verify(user.password, newPassword)) return;
    const newPasswordHash = await argon2.hash(newPassword);
    await this.userRepository.updatePassword(userId, newPasswordHash);
  }
}
