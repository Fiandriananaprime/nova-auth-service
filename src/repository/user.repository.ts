import { prisma } from "../database/prisma.js";
import { Prisma } from "../generated/prisma/index.js";
import type { CreateUserDto } from "../types/user.js";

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

        const {id, firstName, lastName, email,password,role,phone } = data
        
        return tx.user.create({
            data: {
                id,
                firstName,
                lastName,
                role,
                email,
                phone,
                password,
            },
            select: {
                id: true,
                role: true,
                email: true,
                status: true,
                createdAt: true,
            },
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
