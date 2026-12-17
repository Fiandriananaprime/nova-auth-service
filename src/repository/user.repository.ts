import { prisma } from "../database/prisma.js";
import { Prisma } from "../generated/prisma/index.js";
import type { CreateUserDto } from "../types/user.js";
import type { AdminAccountRole, AdminAccountStatus } from "../types/user.js";
import { AppError } from "../errorHandler/AppError.js";

export class UserRepository {

    async findById(id: string) {
        return prisma.user.findUnique({
            where: { id },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                role: true,
                status: true,
                adminRole: true,
                emailVerified: true,
                phoneVerified: true,
                createdAt: true,
                updatedAt: true,
                lastLoginAt: true,
                pendingEmail: true,
                pendingPhone: true,
            },
        });
    }

    async findProfileById(id: string) {
        return prisma.user.findUnique({
            where: { id },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                role: true,
                status: true,
                adminRole: true,
                emailVerified: true,
                phoneVerified: true,
                createdAt: true,
                updatedAt: true,
                lastLoginAt: true,
            },
        });
    }

    async updateProfile(id: string, data: { firstName?: string; lastName?: string }) {
        return prisma.user.update({ where: { id }, data });
    }

    async activateSeller(id: string) {
        await prisma.user.updateMany({
            where: { id, status: "active", role: "buyer" },
            data: { role: "seller" },
        });
        return prisma.user.findUnique({
            where: { id },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                role: true,
                status: true,
            },
        });
    }

    async findAccountById(id: string) {
        return prisma.user.findUnique({where: { id }});
    }
    async findByEmail(email:string){
        return prisma.user.findUnique({where:{email}})
    }

    async findByPhone(phone: string){
        return prisma.user.findUnique({where:{phone}})
    }
    

    async createUser(tx:Prisma.TransactionClient,data:CreateUserDto) {

        const {id, firstName, lastName, email,password,role,phone,adminRole } = data
        
        return tx.user.create({
            data: {
                id,
                firstName,
                lastName,
                role,
                email,
                phone,
                password,
                ...(adminRole ? { adminRole } : {}),
            },
            select: {
                id: true,
                role: true,
                adminRole: true,
                email: true,
                status: true,
                emailVerified: true,
                createdAt: true,
            },
        });
    }

    async listAdminAccounts(input: {
        search?: string;
        adminRole?: AdminAccountRole;
        status?: AdminAccountStatus;
        page: number;
        limit: number;
    }) {
        const search = input.search?.trim();
        const where: Prisma.UserWhereInput = {
            role: "admin",
            adminRole: { not: null },
            ...(input.adminRole ? { adminRole: input.adminRole } : {}),
            ...(input.status ? { status: input.status } : {}),
            ...(search ? {
                OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                    { email: { contains: search, mode: "insensitive" } },
                ],
            } : {}),
        };
        const [data, total] = await prisma.$transaction([
            prisma.user.findMany({
                where,
                select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true,
                    role: true,
                    adminRole: true,
                    status: true,
                    emailVerified: true,
                    createdAt: true,
                },
                orderBy: { createdAt: "desc" },
                skip: (input.page - 1) * input.limit,
                take: input.limit,
            }),
            prisma.user.count({ where }),
        ]);
        return { data, total };
    }

    async findAdminAccount(id: string) {
        return prisma.user.findFirst({
            where: { id, role: "admin", adminRole: { not: null } },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                role: true,
                adminRole: true,
                status: true,
                emailVerified: true,
                createdAt: true,
            },
        });
    }

    async updateAdminAccountStatus(id: string, status: AdminAccountStatus) {
        const updated = await prisma.$transaction(async (tx) => {
            const result = await tx.user.updateMany({
                where: { id, role: "admin", adminRole: { not: null } },
                data: { status },
            });
            if (result.count === 1 && status === "suspended") {
                await tx.userSession.updateMany({
                    where: { userId: id, revokedAt: null },
                    data: { revokedAt: new Date() },
                });
            }
            return result.count;
        });
        return updated === 1 ? this.findAdminAccount(id) : null;
    }

    async completeAdminInvitation(userId: string, verificationCodeId: string, passwordHash: string) {
        await prisma.$transaction(async (tx) => {
            const consumed = await tx.verificationCode.updateMany({
                where: {
                    id: verificationCodeId,
                    userId,
                    channel: "email",
                    purpose: "admin_invitation",
                    consumedAt: null,
                    expiresAt: { gt: new Date() },
                    attemptCount: { lt: 5 },
                },
                data: { consumedAt: new Date() },
            });
            if (consumed.count !== 1) {
                throw new AppError("ADMIN_INVITATION_INVALID", 400, "Invitation code is invalid or expired");
            }

            const activated = await tx.user.updateMany({
                where: {
                    id: userId,
                    role: "admin",
                    adminRole: { not: null },
                    status: "active",
                    emailVerified: false,
                },
                data: {
                    password: passwordHash,
                    emailVerified: true,
                },
            });
            if (activated.count !== 1) {
                throw new AppError("ADMIN_INVITATION_INVALID", 400, "Invitation is no longer available");
            }
        });
    }

    async markPhoneAsVerified(id: string) {
        await prisma.user.update({
            where: { id },
            data: {
            phoneVerified: true,
            },
        });
    }

    async markEmailAsVerified(id:string){
        await prisma.user.update({where:{id},data:{emailVerified: true}})
    }

    async updateLastLoginAt(id: string){
        await prisma.user.update({where:{id}, data:{lastLoginAt:new Date()}})
    }

    async changeEmail(id: string, email: string){
        await prisma.user.update({
            where: { id },
            data: { email, emailVerified: true },
        });
    }

    async changePendingEmail(id: string, email: string){
        await prisma.user.update({
            where: { id },
            data: { pendingEmail: email },
        });
    }

    async clearPendingEmail(id: string){
        await prisma.user.update({
            where: { id },
            data: { pendingEmail: null },
        });
    }

    async changePhone(id: string, phone: string){
        await prisma.user.update({
            where: { id },
            data: { phone, phoneVerified: true },
        });
    }

    async changePendingPhone(id: string, phone: string){
        await prisma.user.update({
            where: { id },
            data: { pendingPhone: phone },
        });
    }

    async clearPendingPhone(id: string){
        await prisma.user.update({
            where: { id },
            data: { pendingPhone: null },
        });
    }

    async updatePassword(id: string, passwordHash: string){
        await prisma.user.update({
            where: { id },
            data: { password: passwordHash },
        });
    }

    async getSecurityInfo(id: string) {
        return prisma.user.findUnique({
            where: { id },
            select: {
                emailVerified: true,
                phoneVerified: true,
                lastLoginAt: true,
                twoFactorSettings: {
                    select: { enabled: true },
                },
            },
        });
    }
}
