import type { FastifyReply, FastifyRequest } from "fastify";
import type { UserService } from "../service/user.service.js";

export class SellerActivationController {
  constructor(private readonly userService: UserService) {}

  async activateSeller(
    request: FastifyRequest<{ Params: { userId: string } }>,
    reply: FastifyReply,
  ) {
    const user = await this.userService.activateSeller(request.params.userId);
    return reply.status(200).send(user);
  }
}
