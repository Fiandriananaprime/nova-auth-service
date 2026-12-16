import type { FastifyInstance } from "fastify";
import { AuthController } from "../controller/auth.controller.js";
import type { SellerActivationController } from "../controller/seller-activation.controller.js";
import type { AdminAccountsInternalController } from "../controller/admin-accounts-internal.controller.js";
import { requireInternalServiceAuth } from "../middleware/internalServiceAuth.js";
import {
    adminAccountIdSchema,
    adminAccountListSchema,
    adminAccountStatusSchema,
    createAdminInvitationSchema,
} from "../schema/admin-account.schema.js";
import type { AdminAccountRole, AdminAccountStatus, CreateAdminInvitation } from "../types/user.js";

export const InternalRoute = (
    app: FastifyInstance,
    authController: AuthController,
    sellerActivationController: SellerActivationController,
    adminAccountsController: AdminAccountsInternalController,
    option: { prefix: string}
) => {
    app.register((router) => {
        router.post<{
            Body: {
                access_token: string;
                purpose?: "access" | "verification" | "sudo";
            };
        }>(
            "/validate", { preHandler: requireInternalServiceAuth }, authController.validateAccessToken.bind(authController)
        )

        router.post<{Body:{access_token:string; csrf_token:string}}>(
            "/validate-csrf", { preHandler: requireInternalServiceAuth }, authController.validateCsrf.bind(authController)
        )

        router.post<{ Params: { userId: string } }>(
            "/users/:userId/seller-role",
            { preHandler: requireInternalServiceAuth },
            sellerActivationController.activateSeller.bind(sellerActivationController),
        );
        router.get<{
            Querystring: {
                search?: string;
                adminRole?: AdminAccountRole;
                status?: AdminAccountStatus;
                page?: string;
                limit?: string;
            };
        }>("/admin-accounts", {
            preHandler: requireInternalServiceAuth,
            schema: adminAccountListSchema,
        }, adminAccountsController.list.bind(adminAccountsController));
        router.get<{ Params: { id: string } }>("/admin-accounts/:id", {
            preHandler: requireInternalServiceAuth,
            schema: adminAccountIdSchema,
        }, adminAccountsController.get.bind(adminAccountsController));
        router.post<{ Body: Omit<CreateAdminInvitation, "creatorId" | "creatorRole"> }>("/admin-accounts", {
            preHandler: requireInternalServiceAuth,
            schema: createAdminInvitationSchema,
        }, adminAccountsController.create.bind(adminAccountsController));
        router.patch<{ Params: { id: string }; Body: { status: "active" | "suspended" } }>(
            "/admin-accounts/:id/status",
            { preHandler: requireInternalServiceAuth, schema: adminAccountStatusSchema },
            adminAccountsController.updateStatus.bind(adminAccountsController),
        );
    },option)
}