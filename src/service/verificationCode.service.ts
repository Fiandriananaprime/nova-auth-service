import { randomInt } from "node:crypto";

import {
  VerificationChannel,
  VerificationPurpose,
  type CreateVerificationCode,
} from "../types/verification.js";

import { VerificationCodeRepository } from "../repository/verificationCode.repository.js";
import { EventService } from "./event.service.js";
import type { Prisma } from "../generated/prisma/index.js";
import { prisma } from "../database/prisma.js";
import { VerificationRateLimitError } from "../errorHandler/EmailNotVerified.js";

const RESEND_COOLDOWN_MS = 30_000;
export class VerificationCodeService {
  constructor(
    private readonly verificationCodeRepository: VerificationCodeRepository,
    private readonly eventService: EventService,
  ) {}

  async createVerificationCode(
      data: {
          userId: string;
          destination: string;
        channel: VerificationChannel;
      purpose:VerificationPurpose;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const code = randomInt(100000, 1000000).toString();
    const codeHash = await import("argon2").then((argon2) => argon2.hash(code));
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    const verificationCode: CreateVerificationCode = {
      userId: data.userId,
      channel: data.channel,
      purpose: data.purpose,
      codeHash,
      expiresAt,
      destination: data.destination,
    };

   const verification= await this.verificationCodeRepository.create(
        verificationCode,
        tx,
    );

    await this.eventService.emit(
      {
        type: "auth.code.requested",
        payload: {
          event: "auth.code.requested",
          userId: data.userId,
          target: data.destination,
          channel: data.channel,
          purpose: data.purpose,
          code,
          expiresAt: expiresAt.toISOString(),
        },
      },
      tx,
    );

    return {
      VerificationId:verification.id,
      expiresAt,
    };
  }

  async replaceAdminInvitationCode(userId: string, destination: string, tx?: Prisma.TransactionClient) {
    const activeCode = await this.verificationCodeRepository.findLatestActive(
      userId,
      VerificationChannel.email,
      VerificationPurpose.admin_invitation,
    );
    if (activeCode && activeCode.createdAt.getTime() > Date.now() - RESEND_COOLDOWN_MS) {
      throw new VerificationRateLimitError();
    }

    const replace = async (transaction: Prisma.TransactionClient) => {
      await this.verificationCodeRepository.invalidateActive(
        userId,
        VerificationChannel.email,
        VerificationPurpose.admin_invitation,
        transaction,
      );
      return this.createVerificationCode({
        userId,
        channel: VerificationChannel.email,
        destination,
        purpose: VerificationPurpose.admin_invitation,
      }, transaction);
    };

    return tx ? replace(tx) : prisma.$transaction(replace);
  }
}