import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AuthController } from "../controller/auth.controller.js";
import { Authenticate } from "../middleware/authenticate.middleware.js";
import {
  acceptAdminInvitationSchema,
  createUserSchema,
  requestLogin,
  requestVerify,
  requestForgotPassword,
  requestSudoMethod,
  requestSudoVerify,
  requestPasswordReset,
} from "../schema/user.schema.js";

import { requireCsrf } from "../middleware/csrf.middleware.js";

export const authRoute = (
  app: FastifyInstance,
  userControler: AuthController,
  authenticate: Authenticate,
  verification: Authenticate,
  option: { prefix: string },
) => {

  
  app.register((router) => {
    router.post<{ Body: { email: string; code: string; newPassword: string } }>(
      "/auth/admin-invitation/accept",
      { schema: { body: acceptAdminInvitationSchema } },
      userControler.acceptAdminInvitation.bind(userControler),
    );

    router.post(
      "/auth/register",
      { schema: { body: createUserSchema } },
      userControler.register.bind(userControler),
    );

    router.post(
      "/auth/login",
      { schema: { body: requestLogin } },
      userControler.login.bind(userControler),
    );

    router.post(
      "/auth/refresh",
      { preHandler: [authenticate.authenticateRefresh.bind(authenticate), requireCsrf("access")] },
      userControler.refresh.bind(userControler),
    );

    router.post(
      "/auth/logout",
      { preHandler: [authenticate.authenticate.bind(authenticate), requireCsrf("access")] },
      userControler.logout.bind(userControler),
    );

    router.post<{Body: {identifier: string; method?: "email" | "phone" | "totp" | "recovery_code"}}>(
      "/auth/forgot-password",
      { schema: { body: requestForgotPassword } },
      userControler.forgotPassword.bind(userControler),
    );

    router.post<{Body:{newPassword: string, code: string,channel: "email" | "phone" | "totp" | "recovery_code"}}>(
      "/auth/password/reset",
      { schema: { body: requestPasswordReset }, preHandler: [verification.authenticate.bind(verification), requireCsrf("verification")] },
      userControler.resetPassword.bind(userControler),
    );

    router.get(
      "/auth/csrf",
      { preHandler: verification.authenticate.bind(verification) },
      userControler.getCsrf.bind(userControler),
    );

    router.get(
      "/auth/access/csrf",
      { preHandler: authenticate.authenticate.bind(authenticate) },
      userControler.getCsrf.bind(userControler),
    );

    router.post<{Body: {email: string}}>("/auth/email/send-verification",userControler.sendEmailVerification.bind(userControler));
    router.post<{Body: {phone: string}}>("/auth/phone/send-verification",userControler.sendPhoneVerification.bind(userControler));
    router.post<{Body: {email: string}}>("/auth/email/verification",userControler.sendEmailVerification.bind(userControler));
    router.post<{Body: {phone: string}}>("/auth/phone/verification",userControler.sendPhoneVerification.bind(userControler));

    
    router.post<{Params: {channel: string}}>(
      "/auth/:channel/resend-verification",
      { preHandler: [verification.authenticate.bind(verification), requireCsrf("verification")] },
      async (request:FastifyRequest<{Params: {channel: string}}>, reply) => {
        const channel = request.params.channel;
        if (channel === "email") return userControler.resendEmailVerification(request, reply);
        if (channel === "phone") return userControler.resendPhoneVerification(request, reply);
        return reply.code(400).send({ error: "Unsupported verification channel" });
      },
    );

    router.post<{ Body: { code: string } }>("/auth/email/verify",
      {
        schema: {body:requestVerify},
        preHandler:[verification.authenticate.bind(verification)],
      },
      userControler.verifyEmailCode.bind(userControler),
    );

    router.post<{ Body: { code: string } }>("/auth/phone/verify",
      {
        schema: {body:requestVerify},
        preHandler:[verification.authenticate.bind(verification)],
      },
      userControler.verifyPhoneCode.bind(userControler),
    );

    router.get("/auth/me",{
       preHandler: authenticate.authenticate.bind(authenticate)},
       userControler.getCurrentUser.bind(userControler)
    );

    router.post<{Body: {method: "email" | "phone" | "totp" | "recovery_code"}}>("/auth/sudo", 
      { schema: { body: requestSudoMethod }, preHandler: [authenticate.authenticate.bind(authenticate), requireCsrf("access")] },
      userControler.sendSudoVerification.bind(userControler)
    );
    router.post<{Params: {channel: string}}>("/auth/sudo/:channel",
      { preHandler: [authenticate.authenticate.bind(authenticate), requireCsrf("access")] },
      userControler.sendSudoVerificationByChannel.bind(userControler)
    );

    router.post<{Body: {code: string; method: "email" | "phone" | "totp" | "recovery_code"}}>("/auth/sudo/verify", 
      {
        schema: { body: requestSudoVerify },
        preHandler: [authenticate.authenticate.bind(authenticate), requireCsrf("access")],
      },
      userControler.verifySudoCode.bind(userControler),
    );
    router.post<{Params: {channel: string}; Body: {code: string}}>("/auth/sudo/:channel/verify",
      {
        schema: { body: requestVerify },
        preHandler: [authenticate.authenticate.bind(authenticate), requireCsrf("access")],
      },
      userControler.verifySudoCodeByChannel.bind(userControler)
    );
  }, option)};
