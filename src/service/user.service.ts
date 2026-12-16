import argon2 from "argon2";

import { prisma } from "../database/prisma.js";
import { UserAlreadyExists, UserNotFoundError } from "../errorHandler/UserError.js";

import type { RegisterRequest } from "../types/user.js";

import { UserRepository } from "../repository/user.repository.js";
import { UserClient, type UserProfileUpdate } from "../client/user.client.js";
import { VerificationCodeService } from "./verificationCode.service.js";
import { VerificationChannel, VerificationPurpose } from "../types/verification.js";
import type { AuthMe } from "../types/user.js";
import { LowStrengthPasswordError } from "../errorHandler/InvalidCredentialError.js";
import { AppError } from "../errorHandler/AppError.js";

export class UserService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly userClient: UserClient,
    private readonly verificationCodeService: VerificationCodeService,
  ) {}

  private isStrongPassword(password: string) {
    return (
      password.length >= 8 &&
      /[A-Z]/.test(password) &&
      /[a-z]/.test(password) &&
      /\d/.test(password) &&
      /[^A-Za-z0-9]/.test(password)
    );
  }
  async createUser(data: RegisterRequest) {
    let existingUser;
    if(data.email)  existingUser = await this.userRepository.findByEmail(data.email);
    if(data.phone) existingUser = await this.userRepository.findByPhone(data.phone);

    if (existingUser) {
      throw new UserAlreadyExists();
    }

    const user = await this.userClient.createUser({
      firstName: data.firstName,
      lastName: data.lastName,
      email: data.email ?? null,
      phone: data.phone ?? null,
    });
    
    if(!this.isStrongPassword(data.password)){
      await this.deleteCreatedUser(user.id);
      throw new LowStrengthPasswordError();
    }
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

      if (user.email) {
        await this.verificationCodeService.createVerificationCode(
          {
            userId: user.id,
            channel: VerificationChannel.email,
            destination: user.email,
            purpose: VerificationPurpose.email_verification,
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
