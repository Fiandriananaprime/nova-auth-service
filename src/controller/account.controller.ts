import type { FastifyReply, FastifyRequest } from "fastify";
import type { UserService } from "../service/user.service.js";
import { UnauthorizedError } from "../errorHandler/InvalidCredentialError.js";
import type { AuthService } from "../service/auth.service.js";
import type { SessionService } from "../service/session.service.js";
import { VerificationPurpose } from "../types/verification.js";
import type { UserProfileUpdate } from "../client/user.client.js";
import type { TwoFactorService } from "../service/twoFactor.service.js";

export class AccountController {
    constructor(
        private readonly userService: UserService,
        private readonly sessionService: SessionService,
        private readonly authService: AuthService,
        private readonly twoFactorService: TwoFactorService
    ) {}

    async getProfile(request: FastifyRequest, reply: FastifyReply) {
        if (!request.userId) throw new UnauthorizedError("Unauthorized");
        const profile = await this.userService.getProfile(request.userId);
        return reply.status(200).send(profile);
    }

    async updateProfile(
        request: FastifyRequest<{ Body: UserProfileUpdate & { password?: string } }>,
        reply: FastifyReply,
    ) {
        const userId = request.userId;
        if (!userId) throw new UnauthorizedError("Unauthorized");
        const { email, phone, password, firstName, lastName } = request.body;
        const currentProfile = await this.userService.findById(userId);

        if (email && email !== currentProfile.email) await this.userService.requestEmailChange(userId, email);
        if (phone && phone !== currentProfile.phone) {
            await this.userService.requestPhoneChange(userId, phone);
            await this.authService.sendPhoneCode(userId, VerificationPurpose.phone_change);
        }
        if (password) await this.authService.changePasswordFromSudo(userId, password);
        const nameChanges: UserProfileUpdate = {};
        if (firstName !== undefined && firstName !== currentProfile.firstName) nameChanges.firstName = firstName;
        if (lastName !== undefined && lastName !== currentProfile.lastName) nameChanges.lastName = lastName;
        if (Object.keys(nameChanges).length > 0) {
            await this.userService.updateProfile(userId, nameChanges);
        }

        return reply.status(200).send(await this.userService.getProfile(userId));
    }

    async verifyProfileChange(
        request: FastifyRequest<{ Body: { code: string; channel: "email" | "phone" } }>,
        reply: FastifyReply,
    ) {
        const userId = request.userId
        if(!userId) throw new UnauthorizedError("Unauthorized")
        if (request.body.channel === "email") {
            await this.authService.confirmEmailChange(userId, request.body.code);
            const user = await this.userService.findById(userId);
            if (user.email) await this.userService.updateProfile(userId, { email: user.email });
        } else {
            await this.authService.confirmPhoneChange(userId, request.body.code);
            const user = await this.userService.findById(userId);
            if (user.phone) await this.userService.updateProfile(userId, { phone: user.phone });
        }
        return reply.status(204).send();
    }

    async getSessions(request: FastifyRequest, reply: FastifyReply) {
        const userId = request.userId;
        const sessionId = request.sessionId;
        if(!sessionId) throw new UnauthorizedError("Unauthorized");
        if(!userId) throw new UnauthorizedError("Unauthorized");
        const sessions = await this.sessionService.getSessions(userId,sessionId);
        return reply.status(200).send({sessions});
    }

    async revokeAllSessions(request: FastifyRequest, reply: FastifyReply) {
        const userId = request.userId;
        if(!userId) throw new UnauthorizedError("Unauthorized");
        await this.sessionService.revokeAllSessions(userId);
        return reply.status(204).send();
    }
    
    async revokeSession(request: FastifyRequest<{Params:{sessionId: string}}>, reply: FastifyReply) {
        const userId = request.userId;
        if(!userId) throw new UnauthorizedError("Unauthorized");
        const sessionId = request.params.sessionId;
        await this.sessionService.revokeSession(sessionId, userId);
        return reply.status(204).send();
    }

    async getSecurityInfo(request: FastifyRequest, reply: FastifyReply) {
        if (!request.userId) throw new UnauthorizedError("Unauthorized");

        const security = await this.userService.getSecurityInfo(request.userId);
        if (!security) throw new UnauthorizedError("Unauthorized");

        return reply.status(200).send({
            twoFactorEnabled: security.twoFactorSettings?.enabled ?? false,
            emailVerified: security.emailVerified,
            phoneVerified: security.phoneVerified,
            passwordLastChangedAt: null,
            lastLoginAt: security.lastLoginAt?.toISOString() ?? null,
        });
    }

    async setup2fa(request: FastifyRequest, reply: FastifyReply) {
        if (!request.userId) throw new UnauthorizedError("Unauthorized");
        const twoFactorSettings = await this.twoFactorService.createTwoFactorSettings(request.userId);
        return reply.status(200).send(twoFactorSettings);
    }

    async verify2fa(request: FastifyRequest<{Body:{code: string}}>, reply: FastifyReply) {
        if (!request.userId) throw new UnauthorizedError("Unauthorized");
        const { code } = request.body;
        await this.twoFactorService.verifyTwoFactorCode(request.userId, code);
        return reply.status(204).send();
    }

    async disable2fa(request: FastifyRequest, reply: FastifyReply) {
        if (!request.userId) throw new UnauthorizedError("Unauthorized");
        await this.twoFactorService.disableTwoFactor(request.userId);
        return reply.status(204).send();
    }

    async regenerateRecoveryCodes(request: FastifyRequest, reply: FastifyReply) {
        if (!request.userId) throw new UnauthorizedError("Unauthorized");
        const recoveryCodes = await this.twoFactorService.regenerateRecoveryCodes(request.userId);
        return reply.status(200).send({ recoveryCodes });
    }
    
}
