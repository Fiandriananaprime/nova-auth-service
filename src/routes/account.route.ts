import type { FastifyInstance } from "fastify";
import type { Authenticate } from "../middleware/authenticate.middleware.js";
import { requireCsrf } from "../middleware/csrf.middleware.js";
import type { AccountController } from "../controller/account.controller.js";
import { changeRequest, codeRequest, phoneChangeRequest,requestChangePassword } from "../schema/account.schema.js";

export const accountRoute = (
  app: FastifyInstance,
  userControler: AccountController,
  auth: Authenticate,
  sudo: Authenticate,
  option: { prefix: string },
) => {
    app.register((route) => {
        route.patch<{Body:{email: string}}>(
            "/account/email",
        {schema: {body: changeRequest}, preHandler: [auth.authenticate.bind(auth),sudo.authenticate.bind(sudo), requireCsrf("access")]},
            userControler.requestEmailChange.bind(userControler) )

      route.post<{Body:{code: string}}>(
        "/account/email/confirm",
        {schema: {body: codeRequest}, preHandler: [auth.authenticate.bind(auth), requireCsrf("access")]},
        userControler.confirmEmailChange.bind(userControler),
      );

      route.patch<{Body:{phone: string}}>(
        "/account/phone",
        {schema: {body: phoneChangeRequest}, preHandler: [auth.authenticate.bind(auth),sudo.authenticate.bind(sudo), requireCsrf("access")]},
        userControler.requestPhoneChange.bind(userControler),
      );

      route.post<{Body:{code: string}}>(
        "/account/phone/confirm",
        {schema: {body: codeRequest}, preHandler: [auth.authenticate.bind(auth), requireCsrf("access")]},
        userControler.confirmPhoneChange.bind(userControler),
      );

      route.patch<{Body:{currentPassword: string, newPassword: string}}>(
        "/account/password",
        {schema: {body: requestChangePassword}, preHandler: [auth.authenticate.bind(auth), requireCsrf("access")]},
        userControler.changePassword.bind(userControler),
      );
      
      route.get("/account/sessions", { preHandler: auth.authenticate.bind(auth) }, userControler.getSessions.bind(userControler));
      route.delete("/account/sessions", { preHandler: auth.authenticate.bind(auth) }, userControler.revokeAllSessions.bind(userControler));
      route.delete<{Params:{sessionId: string}}>("/account/sessions/:sessionId", { preHandler: auth.authenticate.bind(auth) }, userControler.revokeSession.bind(userControler));
      route.get("/account/security", { preHandler: auth.authenticate.bind(auth) }, userControler.getSecurityInfo.bind(userControler));
      route.post("/account/2fa", { preHandler: [auth.authenticate.bind(auth), requireCsrf("access")] }, userControler.setup2fa.bind(userControler));
      route.delete("/account/2fa", { preHandler: [auth.authenticate.bind(auth), requireCsrf("access")] }, userControler.disable2fa.bind(userControler));
      route.post<{Body:{code: string}}>("/account/2fa/verify", { preHandler: [auth.authenticate.bind(auth), requireCsrf("access")] }, userControler.verify2fa.bind(userControler));
      route.post("/account/2fa/recovery-codes", { preHandler: [auth.authenticate.bind(auth), requireCsrf("access")] }, userControler.regenerateRecoveryCodes.bind(userControler));
    },option)
  }
