import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../errorHandler/AppError.js";
import type { UserService } from "../service/user.service.js";
import type { AdminAccountRole, AdminAccountStatus, CreateAdminInvitation } from "../types/user.js";

type AdminActor = {
  id: string;
  role: "admin" | "super_admin";
};

export class AdminAccountsInternalController {
  constructor(private readonly userService: UserService) {}

  async list(request: FastifyRequest<{
    Querystring: {
      search?: string;
      adminRole?: AdminAccountRole;
      status?: AdminAccountStatus;
      page?: string;
      limit?: string;
    };
  }>) {
    const page = Number(request.query.page ?? 1);
    const limit = Number(request.query.limit ?? 20);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new AppError("VALIDATION_ERROR", 400, "page must be positive and limit must be between 1 and 100");
    }
    return this.userService.listAdminAccounts({
      ...request.query,
      page,
      limit,
    });
  }

  async get(request: FastifyRequest<{ Params: { id: string } }>) {
    return this.userService.getAdminAccount(request.params.id);
  }

  async create(
    request: FastifyRequest<{ Body: Omit<CreateAdminInvitation, "creatorId" | "creatorRole"> }>,
    reply: FastifyReply,
  ) {
    const actor = this.actor(request);
    const account = await this.userService.createAdminInvitation({
      ...request.body,
      creatorId: actor.id,
      creatorRole: actor.role,
    });
    return reply.code(201).send(account);
  }

  async updateStatus(
    request: FastifyRequest<{
      Params: { id: string };
      Body: { status: AdminAccountStatus };
    }>,
  ) {
    const actor = this.actor(request);
    return this.userService.updateAdminAccountStatus(
      request.params.id,
      request.body.status,
      actor.id,
      actor.role,
    );
  }

  private actor(request: FastifyRequest): AdminActor {
    const id = request.headers["x-admin-actor-id"];
    const role = request.headers["x-admin-actor-role"];
    if (typeof id !== "string" || !id || (role !== "admin" && role !== "super_admin")) {
      throw new AppError("ADMIN_ACTOR_REQUIRED", 401, "Administrator identity is required");
    }
    return { id, role };
  }
}
