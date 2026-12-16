import { prisma } from "../database/prisma.js";

export class TwoFactorRepository {
    async findByUserId(userId: string) {
        return prisma.twoFactorSettings.findUnique({
            where: { userId },
            select: {
                userId: true,
                secretEncrypted: true,
                enabled: true,
                createdAt: true,
                verifiedAt: true,
            },
        });
    }

    async create(userId: string, secretEncrypted: string) {
        // A disabled or expired setup may already exist for this user.
        // Replacing it resets the setup window instead of violating the userId PK.
        return prisma.twoFactorSettings.upsert({
            where: { userId },
            create: {
                userId,
                secretEncrypted,
                enabled: false,
                verifiedAt: null,
            },
            update: {
                secretEncrypted,
                enabled: false,
                createdAt: new Date(),
                verifiedAt: null,
            },
        });
    }

    async update(userId: string, secretEncrypted: string, enabled: boolean) {
        return prisma.twoFactorSettings.update({
            where: { userId },
            data: {
                secretEncrypted,
                enabled,
                verifiedAt: enabled ? new Date() : null,
            },
        });
    }

    async createMany(userId: string, recoveryCodes: { codeHash: string }[]) {
        return prisma.twoFactorRecoveryCode.createMany({
            data: recoveryCodes.map((code) => ({
                userId,
                codeHash: code.codeHash,
            })),
        });
    }

    async findRecoveryCodes(userId: string) {
        return prisma.twoFactorRecoveryCode.findMany({ where: { userId } });
    }

    async deleteRecoveryCodes(userId: string) {
        return prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } });
    }

    async deleteRecoveryCode(id: string) {
        return prisma.twoFactorRecoveryCode.delete({ where: { id } });
    }
}
