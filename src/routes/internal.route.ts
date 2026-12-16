import type { FastifyInstance } from "fastify";
import { AuthController } from "../controller/auth.controller.js";
import type { SellerActivationController } from "../controller/seller-activation.controller.js";
import { requireInternalServiceAuth } from "../middleware/internalServiceAuth.js";

export const InternalRoute = (
    app: FastifyInstance,
    authController: AuthController,
    sellerActivationController: SellerActivationController,
    option: { prefix: string}
) => {
    app.register((router) => {
        router.post<{
            Body: {
                access_token: string;
                purpose?: "access" | "verification" | "sudo";
            };
        }>(
            "/validate",authController.validateAccessToken.bind(authController)
        )

        router.post<{Body:{access_token:string; csrf_token:string}}>(
            "/validate-csrf",authController.validateCsrf.bind(authController)
        )

        router.post<{ Params: { userId: string } }>(
            "/users/:userId/seller-role",
            { preHandler: requireInternalServiceAuth },
            sellerActivationController.activateSeller.bind(sellerActivationController),
        );
    },option)
}