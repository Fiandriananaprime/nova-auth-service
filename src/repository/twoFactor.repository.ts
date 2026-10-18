import { prisma } from "../database/prisma.js";

export class TwoFactorRepository {
    async findByUserId(userId: string) {
        return prisma.twoFactorSettings.findUnique({
            where: { userId },
            select: {
                id: true,
                userId: true,
                secret: true,
                enabled: true,
                createdAt: true,
            },
        });
    }

    async create(userId: string, secret: string) {
        return prisma.twoFactorSettings.create({
            data: {
                userId,
                secret,
                enabled: false,
            },
        });
    }

    async update(userId: string, secret: string, enabled: boolean) {
        return prisma.twoFactorSettings.update({
            where: { userId },
            data: {
                secret,
                enabled,
            },
        });
    }

    async createMany(userId: string, recoveryCodes: { codeHash: string }[]) {
        const data = recoveryCodes.map((code) => ({
            userId,
            codeHash: code.codeHash,
        }));
        return prisma.twoFactorRecoveryCode.createMany({
            data,
        });
    }

    async findRecoveryCodes(userId: string) {
        return prisma.twoFactorRecoveryCode.findMany({
            where: { userId },
        });
    }

    async deleteRecoveryCodes(userId: string) {
        return prisma.twoFactorRecoveryCode.deleteMany({
            where: { userId },
        });
    }

    async deleteRecoveryCode(id: string) {
        return prisma.twoFactorRecoveryCode.delete({ where: { id } });
    }
}
