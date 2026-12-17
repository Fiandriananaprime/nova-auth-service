import argon2 from "argon2";
import { randomBytes } from "node:crypto";

import { prisma } from "../database/prisma.js";
import { UserAlreadyExists, UserNotFoundError } from "../errorHandler/UserError.js";

import type {
  AdminAccountRole,
  AdminAccountStatus,
  CreateAdminInvitation,
  RegisterRequest,
} from "../types/user.js";

import { UserRepository } from "../repository/user.repository.js";
import { UserClient, type UserProfileUpdate } from "../client/user.client.js";
import { VerificationCodeService } from "./verificationCode.service.js";
import { VerificationChannel, VerificationPurpose } from "../types/verification.js";
import type { AuthMe } from "../types/user.js";
import { LowStrengthPasswordError } from "../errorHandler/InvalidCredentialError.js";
import { AppError } from "../errorHandler/AppError.js";
import { isStrongPassword } from "../utils/password-policy.js";

export class UserService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly userClient: UserClient,
    private readonly verificationCodeService: VerificationCodeService,
  ) {}

  async createUser(data: RegisterRequest) {
    let existingUser;
    if(data.email)  existingUser = await this.userRepository.findByEmail(data.email);
    if(data.phone) existingUser = await this.userRepository.findByPhone(data.phone);

    if (existingUser) {
      throw new UserAlreadyExists();
    }

    if (!isStrongPassword(data.password)) {
      throw new LowStrengthPasswordError();
    }

    const user = await this.userClient.createUser({
      firstName: data.firstName,
      lastName: data.lastName,
      email: data.email ?? null,
      phone: data.phone ?? null,
    });

    try {
      const passwordHash = await argon2.hash(data.password);

      return await prisma.$transaction(async (tx) => {
        const credentials = await this.userRepository.createUser(tx, {
          id: user.id,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        password: passwordHash,
          role: "buyer"
        });

      const verificationChannel = user.email
        ? VerificationChannel.email
        : VerificationChannel.phone;
      const verificationDestination = user.email ?? user.phone;
      if (verificationDestination) {
        await this.verificationCodeService.createVerificationCode(
          {
            userId: user.id,
            channel: verificationChannel,
            destination: verificationDestination,
            purpose: user.email
              ? VerificationPurpose.email_verification
              : VerificationPurpose.phone_verification,
          },
          tx,
        );
      }

        return credentials;
      });
    } catch (error) {
      await this.deleteCreatedUser(user.id);
      throw error;
    }
  }

  async createAdminInvitation(data: CreateAdminInvitation) {
    if (data.adminRole === "admin" && data.creatorRole !== "super_admin") {
      throw new AppError("ADMIN_ROLE_REQUIRED", 403, "Only a super administrator can invite administrators");
    }

    const email = data.email.trim().toLowerCase();
    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      if (existing.role !== "admin" || existing.adminRole !== data.adminRole
          || existing.emailVerified || existing.status !== "active") {
        throw new UserAlreadyExists();
      }
      await this.verificationCodeService.replaceAdminInvitationCode(existing.id, email);
      return {
        id: existing.id,
        firstName: existing.firstName,
        lastName: existing.lastName,
        email: existing.email,
        role: existing.role,
        adminRole: existing.adminRole,
        status: existing.status,
        emailVerified: existing.emailVerified,
        createdAt: existing.createdAt,
        invitationPending: true,
      };
    }

    const profile = await this.userClient.createUser({
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      email,
      phone: null,
      role: "admin",
      adminRole: data.adminRole,
    });

    try {
      const password = await argon2.hash(randomBytes(32).toString("base64url"));
      return await prisma.$transaction(async (tx) => {
        const account = await this.userRepository.createUser(tx, {
          id: profile.id,
          firstName: data.firstName.trim(),
          lastName: data.lastName.trim(),
          email,
          phone: null,
          password,
          role: "admin",
          adminRole: data.adminRole,
        });
        await this.verificationCodeService.replaceAdminInvitationCode(profile.id, email, tx);
        return { ...account, invitationPending: true };
      });
    } catch (error) {
      await this.deleteCreatedUser(profile.id);
      throw error;
    }
  }

  async listAdminAccounts(input: {
    search?: string;
    adminRole?: AdminAccountRole;
    status?: AdminAccountStatus;
    page: number;
    limit: number;
  }) {
    const result = await this.userRepository.listAdminAccounts(input);
    return {
      data: result.data.map((account) => ({
        ...account,
        invitationPending: !account.emailVerified,
      })),
      meta: {
        page: input.page,
        limit: input.limit,
        total: result.total,
        pages: result.total === 0 ? 0 : Math.ceil(result.total / input.limit),
      },
    };
  }

  async getAdminAccount(id: string) {
    const account = await this.userRepository.findAdminAccount(id);
    if (!account) throw new UserNotFoundError("Administrator account not found");
    return { ...account, invitationPending: !account.emailVerified };
  }

  async updateAdminAccountStatus(
    id: string,
    status: AdminAccountStatus,
    actorId: string,
    actorRole: "admin" | "super_admin",
  ) {
    const account = await this.getAdminAccount(id);
    if (status === "suspended" && id === actorId) {
      throw new AppError("ADMIN_SELF_SUSPENSION", 409, "You cannot suspend your own account");
    }
    if (account.adminRole === "super_admin" && actorRole !== "super_admin") {
      throw new AppError("ADMIN_ROLE_REQUIRED", 403, "Only a super administrator can manage a super administrator account");
    }
    const updated = await this.userRepository.updateAdminAccountStatus(id, status);
    if (!updated) throw new UserNotFoundError("Administrator account not found");
    return { ...updated, invitationPending: !updated.emailVerified };
  }

  private async deleteCreatedUser(userId: string): Promise<void> {
    try {
      await this.userClient.deleteUser(userId);
    } catch (rollbackError) {
      console.error("Failed to roll back user creation", {
        userId,
        rollbackError,
      });
    }
  }

  async findById(userId:string): Promise<AuthMe>{
    const user = await this.userRepository.findById(userId)
    if(!user) throw new UserNotFoundError();
    
    return {
      userId: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      adminRole: user.adminRole,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
    };
  }

  async requestEmailChange(id: string, email: string){
    const user = await this.userRepository.findById(id);
    const existingUser = await this.userRepository.findByEmail(email);

    if(!user) throw new UserNotFoundError()
    if(existingUser) throw new UserAlreadyExists()

    try {
      await prisma.$transaction(async (tx) => {
      await this.userRepository.changePendingEmail(id, email);
      await this.verificationCodeService.createVerificationCode(
          {
            userId: user.id,
            channel:VerificationChannel.email,
            destination:email,
            purpose:VerificationPurpose.email_change
          },
          tx,
        );
      });
    } catch (error) {
      throw error;
    }
  }

  async requestPhoneChange(id: string, phone: string){
    const user = await this.userRepository.findById(id);
    const existingUser = await this.userRepository.findByPhone(phone);

    if(!user) throw new UserNotFoundError();
    if(existingUser) throw new UserAlreadyExists();

    await this.userRepository.changePendingPhone(id, phone);
  }

  async findByEmail(email:string): Promise<AuthMe>{
    const user = await this.userRepository.findByEmail(email)
    if(!user) throw new UserNotFoundError();
    return {
      userId: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      adminRole: user.adminRole,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
    };
  }

  async findByPhone(phone:string): Promise<AuthMe>{
    const user = await this.userRepository.findByPhone(phone)
    if(!user) throw new UserNotFoundError();
    return {
      userId: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      adminRole: user.adminRole,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
    };
  }

  async getSecurityInfo(userId: string) {
    return this.userRepository.getSecurityInfo(userId);
  }

  async activateSeller(userId: string) {
    const user = await this.userRepository.findAccountById(userId);
    if (!user) throw new UserNotFoundError();
    if (user.status !== "active" || user.role === "admin") {
      throw new AppError("SELLER_ACTIVATION_NOT_ALLOWED", 409, "This account cannot be activated as a seller");
    }

    const activated = user.role === "seller"
      ? user
      : await this.userRepository.activateSeller(userId);
    if (activated?.status !== "active" || activated.role !== "seller") {
      throw new AppError("SELLER_ACTIVATION_NOT_ALLOWED", 409, "This account cannot be activated as a seller");
    }

    await this.userClient.activateSellerRole(userId);
    return {
      userId: activated.id,
      firstName: activated.firstName,
      lastName: activated.lastName,
      email: activated.email,
      phone: activated.phone,
    };
  }

  async getProfile(userId: string) {
    const user = await this.userRepository.findById(userId);
    if (!user) throw new UserNotFoundError();
    const { address } = await this.userClient.getUserAddresses(userId);
    return { ...user, addresses: address };
  }

  async updateProfile(userId: string, data: UserProfileUpdate) {
    await this.userClient.updateProfile(userId, data);

    const { firstName, lastName } = data;

    if (firstName !== undefined || lastName !== undefined) {
      await this.userRepository.updateProfile(userId, {
        ...(firstName !== undefined && { firstName }),
        ...(lastName !== undefined && { lastName }),
      });
    }
  }
}
