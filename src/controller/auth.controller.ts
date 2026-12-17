import type { FastifyRequest, FastifyReply } from "fastify";
import { UserService } from "../service/user.service.js";
import { AuthService } from "../service/auth.service.js";
import { SessionService } from "../service/session.service.js";
import { parseUserAgent } from "../utils/user-agent.js";
import { CsrfService } from "../service/csrf.service.js";
import { InvalidCredentialsError, UnauthorizedError } from "../errorHandler/InvalidCredentialError.js";
import { UserNotFoundError } from "../errorHandler/UserError.js";
import { VerificationRateLimitError } from "../errorHandler/EmailNotVerified.js";
import { randomBytes } from "node:crypto";
import { VerificationChannel, VerificationPurpose } from "../types/verification.js";
import type { Channel } from "../types/verification.js";
import { ensureRedisConnection, redis } from "../database/redis.js";
import { AccessTokenService } from "../service/accessToken.service.js";
import type { LoginRequest } from "../types/session.js";
import type { RegisterRequest } from "../types/user.js";

export class AuthController {
  constructor(
    private readonly userService: UserService,
    private readonly sessionService: SessionService,
    private readonly authService: AuthService,
    private readonly accessTokenService: AccessTokenService,
  ) {}

  async acceptAdminInvitation(
    request: FastifyRequest<{ Body: { email: string; code: string; newPassword: string } }>,
    reply: FastifyReply,
  ) {
    await this.authService.acceptAdminInvitation(
      request.body.email,
      request.body.code,
      request.body.newPassword,
    );
    return reply.code(204).send();
  }

  async register(
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    const body = request.body as RegisterRequest;
    const user = await this.userService.createUser(body);
    
    const verificationSession = await this.sessionService.createVerificationSession(user.id)

    reply.setCookie("verification_token",verificationSession.accessToken,{
      httpOnly:true,
      secure: process.env["NODE_ENV"] === "production",
      sameSite:"lax",
      path: "/"
    })
  
    return reply.status(201).send(user);
  }

  async login(
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    const body = request.body as LoginRequest;
    const user = await this.authService.login(body);

    const userAgent = request.headers["user-agent"] ?? "";
    const client = parseUserAgent(userAgent);

    const session = await this.sessionService.createSession({
      userId: user.id,
      ipAddress: request.ip,
      device: client.device,
      browser: client.browser,
      operatingSystem: client.operatingSystem,
      location: "",
      remember: body.remember ?? false,
    });

    reply
      .setCookie("access_token", session.accessToken, {
        httpOnly: true,
        secure: process.env["NODE_ENV"] === "production",
        sameSite: "lax",
        path: "/",
      })
      .setCookie("refresh_token", session.refreshToken, {
        httpOnly: true,
        secure: process.env["NODE_ENV"] === "production",
        sameSite: "lax",
        path: "/auth",
      });

    return reply.status(200).send(user);
  }

  async refresh(request: FastifyRequest, reply: FastifyReply) {
    const refreshToken = request.cookies["refresh_token"];
    if (!refreshToken) throw new UnauthorizedError("Refresh token missing");

    const session = await this.sessionService.refreshSession(refreshToken);
    const secure = process.env["NODE_ENV"] === "production";

    reply
      .setCookie("access_token", session.accessToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
      })
      .setCookie("refresh_token", session.refreshToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/auth",
      });

    return reply.status(200).send({
      user: session.user,
      expiresAt: session.session.expiresAt.toISOString(),
    });
  }

  async logout(request: FastifyRequest, reply: FastifyReply) {
    if (!request.sessionId || !request.userId) throw new UnauthorizedError("Session missing");

    await this.sessionService.revokeSession(request.sessionId, request.userId);
    await this.accessTokenService.revoke(request.cookies["access_token"] ?? "", "access");
    await new CsrfService().delete(request.sessionId);

    reply
      .clearCookie("access_token", { path: "/" })
      .clearCookie("refresh_token", { path: "/auth" })
      .clearCookie("sudo_mode", { path: "/" });

    return reply.status(204).send();
  }

  async forgotPassword(request: FastifyRequest<{Body: {identifier: string; method?: Channel}}>, reply: FastifyReply) {
    const identifier = request.body.identifier.trim();
    let user: Awaited<ReturnType<UserService["findByEmail"]>> | null = null;
    try {
      user = identifier.includes("@")
        ? await this.userService.findByEmail(identifier)
        : await this.userService.findByPhone(identifier);
    } catch (error) {
      if (!(error instanceof UserNotFoundError)) throw error;
    }

    let verificationSession: { accessToken?: string } | null = null;
    if (user) {
      try {
        await this.authService.requestPasswordReset(user.userId, identifier, request.body.method);
        verificationSession = await this.sessionService.createVerificationSession(user.userId);
      } catch (error) {
        const expected =
          error instanceof InvalidCredentialsError ||
          error instanceof UserNotFoundError ||
          error instanceof VerificationRateLimitError;
        if (!expected) throw error;
      }
    }

    const verificationToken = verificationSession?.accessToken ?? randomBytes(32).toString("hex");
    reply.setCookie("verification_token", verificationToken, {
      httpOnly: true,
      secure: process.env["NODE_ENV"] === "production",
      sameSite: "lax",
      path: "/",
    });
    return reply.status(202).send({
      message: "If an account exists, a password reset code has been sent.",
    });
  }

  async resetPassword(request: FastifyRequest<{Body:{newPassword: string, code: string, channel: Channel}}>, reply: FastifyReply) {
    const userId = request.userId;
    if(!userId) throw new UnauthorizedError("Unauthorized");
    const { newPassword, code, channel } = request.body;

    await this.authService.resetPassword(userId, code, newPassword, channel);
    try {
      await this.sessionService.revokeAllSessions(userId);
    } catch (error) {
      if (!(error instanceof UserNotFoundError)) throw error;
    }
    reply
      .clearCookie("verification_token", { path: "/" })
      .clearCookie("access_token", { path: "/" })
      .clearCookie("refresh_token", { path: "/auth" });

    return reply.status(200).send({ message: "Password reset successfully" });
  }

  async resendEmailVerification(request: FastifyRequest, reply: FastifyReply) {
    if(!request.userId) throw new UnauthorizedError("Unauthorized");
    return this.sendVerificationCode(request, reply, VerificationChannel.email, VerificationPurpose.email_verification);
  }

  async resendPhoneVerification(request: FastifyRequest, reply: FastifyReply) {
    if(!request.userId) throw new UnauthorizedError("Unauthorized");
    return this.sendVerificationCode(request, reply, VerificationChannel.phone, VerificationPurpose.phone_verification);
  }

  async sendEmailVerification(request: FastifyRequest<{Body: {email: string}}>, reply: FastifyReply) {
    const user = await this.userService.findByEmail(request.body.email);

    if(!user || user.emailVerified) return reply.status(204).send();
    const verificationSession = await this.sessionService.createVerificationSession(user.userId)

    if(verificationSession.accessToken) {
      reply.setCookie("verification_token",verificationSession.accessToken,{
        httpOnly:true,
        secure: process.env["NODE_ENV"] === "production",
        sameSite:"lax",
        path: "/"
      })
    }
    await this.authService.sendEmailCode(user.userId, VerificationPurpose.email_verification);
    
    return reply.status(204).send();
  }

  async sendPhoneVerification(request: FastifyRequest<{Body: {phone: string}}>, reply: FastifyReply) {
    let user;
    try {
      user = await this.userService.findByPhone(request.body.phone);
    } catch {
      return reply.status(204).send();
    }

    if(!user || user.phoneVerified) return reply.status(204).send();
    const verificationSession = await this.sessionService.createVerificationSession(user.userId)

    if(verificationSession.accessToken) {
      reply.setCookie("verification_token",verificationSession.accessToken,{
        httpOnly:true,
        secure: process.env["NODE_ENV"] === "production",
        sameSite:"lax",
        path: "/"
      })
    }
    await this.authService.sendPhoneCode(user.userId, VerificationPurpose.phone_verification);
    
    return reply.status(204).send();
  }

  async sendSudoVerification(request:FastifyRequest<{Body: {method: Channel}}>, reply: FastifyReply){
    return this.sendSudoVerificationForMethod(request, reply, request.body.method);
  }

  async sendSudoVerificationByChannel(
    request: FastifyRequest<{Params: {channel: string}}>,
    reply: FastifyReply,
  ) {
    return this.sendSudoVerificationForMethod(request, reply, request.params.channel);
  }

  private async sendSudoVerificationForMethod(
    request: FastifyRequest,
    reply: FastifyReply,
    method: string,
  ) {
    if (!this.isChannel(method)) {
      return reply.code(400).send({ error: "Unsupported verification channel" });
    }
    if (!request.userId) throw new UnauthorizedError("Access token missing");
    if (method === "totp" || method === "recovery_code") {
      const security = await this.userService.getSecurityInfo(request.userId!);
      if (!security?.twoFactorSettings?.enabled) return reply.code(400).send({ error: "Two-factor authentication is not enabled" });
      return reply.code(204).send();
    }
    const verificationChannel = method === "email" ? VerificationChannel.email : VerificationChannel.phone;
    return this.sendVerificationCode(request, reply, verificationChannel, VerificationPurpose.sudo);
  }

  private async sendVerificationCode(
    request: FastifyRequest,
    reply: FastifyReply,
    channel: VerificationChannel,
    purpose: VerificationPurpose,
    id?: string
  ) {
    const userId = request.userId || id;
    if (!userId) return reply.code(401).send({ error: "Unauthorized" });

    if (channel === VerificationChannel.email) {
      await this.authService.sendEmailCode(userId, purpose);
    } else {
      await this.authService.sendPhoneCode(userId, purpose);
    }
    return reply.status(204).send();
  }


  async getCsrf(request: FastifyRequest, reply: FastifyReply) {
    const sessionId = request.sessionId ;

    if (!sessionId) {
      return reply.code(401).send({ error: "Unauthorized" });
    }

    const csrfService = new CsrfService();
    const csrfToken = await csrfService.create(sessionId);

    return reply.status(200).send({ csrfToken });
  }

  async verifyEmailCode(
    request: FastifyRequest<{ Body: { code: string } }>,
    reply: FastifyReply,
  ) {
    return this.verifyCode(request, reply, "email");
  }

  async verifyPhoneCode(
    request: FastifyRequest<{ Body: { code: string } }>,
    reply: FastifyReply,
  ) {
    return this.verifyCode(request, reply, "phone");
  }

  async verifySudoCode(
    request: FastifyRequest<{ Body: { code: string; method: Channel } }>,
    reply: FastifyReply,
  ) {
    return this.verifySudoMethod(request, reply, request.body.method, request.body.code);
  }

  async verifySudoCodeByChannel(
    request: FastifyRequest<{ Params: { channel: string }; Body: { code: string } }>,
    reply: FastifyReply,
  ) {
    return this.verifySudoMethod(request, reply, request.params.channel, request.body.code);
  }

  private async verifySudoMethod(
    request: FastifyRequest,
    reply: FastifyReply,
    method: string,
    code: string,
  ) {
    if (!this.isChannel(method)) {
      return reply.code(400).send({ error: "Unsupported verification channel" });
    }

    if (!request.userId) throw new UnauthorizedError("Access token missing");

    await this.authService.verifySudoMethod(request.userId, code, method);

    if (!request.sessionId) throw new UnauthorizedError("Session missing");
    const sudoToken = await this.accessTokenService.create({
      userId: request.userId,
      sessionId: request.sessionId,
      purpose: "sudo",
    });
    
    reply.setCookie("sudo_mode", sudoToken.accessToken, {
      httpOnly: true,
      secure: process.env["NODE_ENV"] === "production",
      sameSite: "lax",
      path: "/",
      maxAge: sudoToken.expiresIn,
    });

    return reply.status(204).send();
  }

  private async verifyCode(
    request: FastifyRequest<{ Body: { code: string } }>,
    reply: FastifyReply,
    channel: "email" | "phone",
  ) {
    const {code} = request.body;
    const userId = request.userId;
    if (!userId) throw new UnauthorizedError("Verification token missing");

    await this.authService.verifyUserCode(
      userId,
      code,
      channel === "email" ? VerificationChannel.email : VerificationChannel.phone,
    );
    return reply.status(204).send();
  }

  private isChannel(channel: string): channel is Channel {
    return channel === "email" || channel === "phone" || channel === "totp" || channel === "recovery_code";
  }

  async validateAccessToken(
    request: FastifyRequest<{
      Body: {
        access_token: string;
        purpose?: "access" | "verification" | "sudo";
      };
    }>,
  ) {

    await ensureRedisConnection();
    const purpose = request.body.purpose ?? "access";
    if (!["access", "verification", "sudo"].includes(purpose)) {
      throw new UnauthorizedError("Invalid token purpose");
    }
    const data = await redis.get(`${purpose}_token:${request.body.access_token}`);

    if (!data) {
      throw new UnauthorizedError("Invalid access token");
    }

    const session = JSON.parse(data) as {
      userId: string;
      sessionId: string;
    };
    const user = await this.userService.findById(session.userId);
    if (user.status !== "active" || !(await this.sessionService.isActiveSession(session.sessionId))) {
      throw new UnauthorizedError("Session is no longer active");
    }

    return {
      valid: true,
      userId: session.userId,
      sessionId: session.sessionId,
      role: user.role === "admin" ? user.adminRole ?? user.role : user.role,
      userName: `${user.firstName} ${user.lastName}`.trim(),
    };
  }

  async validateCsrf(request: FastifyRequest<{ Body: { access_token: string; csrf_token: string } }>) {
    await ensureRedisConnection();
    const data = await redis.get(`access_token:${request.body.access_token}`);

    if (!data) {
      throw new UnauthorizedError("Invalid access token");
    }

    const session = JSON.parse(data) as { sessionId: string };
    const csrfService = new CsrfService();

    return {
      valid: await csrfService.verify(session.sessionId, request.body.csrf_token),
    };
  }

  async getCurrentUser(request:FastifyRequest,reply:FastifyReply){
    const userId = request.userId;
    const sessionId = request.sessionId;
    if(!sessionId) throw new UnauthorizedError("Unauthorized");
    if(!userId) throw new UnauthorizedError("Unauthorized");
    const user = await this.userService.findById(userId)

    return reply.status(200).send(user)
  }
}
