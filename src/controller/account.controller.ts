import type { FastifyReply, FastifyRequest } from "fastify";
import type { UserService } from "../service/user.service.js";
import { UnauthorizedError } from "../errorHandler/InvalidCredentialError.js";
import type { AuthService } from "../service/auth.service.js";
import type { SessionService } from "../service/session.service.js";
import { VerificationPurpose } from "../types/verification.js";
import type { TwoFactorService } from "../service/twoFactor.service.js";

export class AccountController {
    constructor(
        private readonly userService: UserService,
        private readonly sessionService: SessionService,
        private readonly authService: AuthService,
        private readonly twoFactorService: TwoFactorService
    ) {}

    async requestEmailChange(request:FastifyRequest<{Body:{email: string}}>,reply: FastifyReply ){
        const userId = request.userId
        const email = request.body.email

        if(!userId) throw new UnauthorizedError("Unauthorized")
        await this.userService.requestEmailChange(userId,email);

        return reply.status(204).send();
    }

    async confirmEmailChange(request:FastifyRequest<{Body:{code: string}}>,reply: FastifyReply ){
        const userId = request.userId
        const code = request.body.code
        if(!userId) throw new UnauthorizedError("Unauthorized")
        await this.authService.confirmEmailChange(userId,code);

        return reply.status(204).send();
    }

    async requestPhoneChange(request:FastifyRequest<{Body:{phone: string}}>,reply: FastifyReply ){
        const userId = request.userId;
        if(!userId) throw new UnauthorizedError("Unauthorized");
        await this.userService.requestPhoneChange(userId, request.body.phone);
        await this.authService.sendPhoneCode(userId, VerificationPurpose.phone_change);
        return reply.status(204).send();
    }

    async confirmPhoneChange(request:FastifyRequest<{Body:{code: string}}>,reply: FastifyReply ){
        const userId = request.userId;
        if(!userId) throw new UnauthorizedError("Unauthorized");
        await this.authService.confirmPhoneChange(userId, request.body.code);
        return reply.status(204).send();
    }

    async changePassword(request: FastifyRequest<{Body:{currentPassword: string, newPassword: string}}>,reply: FastifyReply){
        const userId = request.userId;
        if(!userId) throw new UnauthorizedError("Unauthorized");
        const {currentPassword, newPassword} = request.body;
        await this.authService.changePassword(userId,currentPassword,newPassword);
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
        await this.sessionService.revokeSession(sessionId);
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