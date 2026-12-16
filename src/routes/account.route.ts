import type { FastifyInstance } from "fastify";
import type { Authenticate } from "../middleware/authenticate.middleware.js";
import { requireCsrf } from "../middleware/csrf.middleware.js";
import type { AccountController } from "../controller/account.controller.js";
import { profileUpdateRequest, profileVerifyRequest } from "../schema/account.schema.js";

export const accountRoute = (
  app: FastifyInstance,
  userControler: AccountController,
  auth: Authenticate,
  sudo: Authenticate,
  option: { prefix: string },
) => {
    app.register((route) => {
        route.get("/account/profile", { preHandler: auth.authenticate.bind(auth) }, userControler.getProfile.bind(userControler));
        route.patch<{Body:{firstName?: string; lastName?: string; email?: string; phone?: string; password?: string}}>(
            "/account/profile",
            {schema: {body: profileUpdateRequest}, preHandler: [auth.authenticate.bind(auth),sudo.authenticate.bind(sudo), requireCsrf("access")]},
            userControler.updateProfile.bind(userControler),
        );

      route.post<{Body:{code: string; channel: "email" | "phone"}}>(
        "/account/profile/verify",
        {schema: {body: profileVerifyRequest}, preHandler: [auth.authenticate.bind(auth), requireCsrf("access")]},
        userControler.verifyProfileChange.bind(userControler),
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
