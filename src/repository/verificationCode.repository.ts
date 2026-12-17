import { prisma } from "../database/prisma.js"
import { Prisma } from "../generated/prisma/index.js"
import { VerificationPurpose } from "../types/verification.js"

import type { CreateVerificationCode } from "../types/verification.js"

export class VerificationCodeRepository {
    
    async create(
        data:CreateVerificationCode,
        tx?:Prisma.TransactionClient,
    ){
        const db = tx ?? prisma
        const verification = await db.verificationCode.create({data})

        return verification
    }

    async findLatestActive(
        userId: string,
        channel: "email" | "phone",
        purpose: VerificationPurpose,
    ) {
        return prisma.verificationCode.findFirst({
            where: {
                userId,
                channel,
                purpose,
                consumedAt: null,
                expiresAt: { gt: new Date() },
            },
            orderBy: { createdAt: "desc" },
        });
    }

    async invalidateActive(
        userId: string,
        channel: "email" | "phone",
        purpose: VerificationPurpose,
        tx?: Prisma.TransactionClient,
    ) {
        const db = tx ?? prisma;
        await db.verificationCode.updateMany({
            where: {
                userId,
                channel,
                purpose,
                consumedAt: null,
                expiresAt: { gt: new Date() },
            },
            data: { consumedAt: new Date() },
        });
    }

    async consume(id: string) {
        const result = await prisma.verificationCode.updateMany({
            where: { id, consumedAt: null },
            data: { consumedAt: new Date() },
        });
        return result.count === 1;
    }

    async incrementFailedAttempt(id: string) {
        const result = await prisma.verificationCode.updateMany({
            where: { id, consumedAt: null, attemptCount: { lt: 5 } },
            data: { attemptCount: { increment: 1 } },
        });
        return result.count === 1;
    }
}