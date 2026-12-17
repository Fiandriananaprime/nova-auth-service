import { describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import argon2 from "argon2";
import { authRoute } from "../src/routes/auth.route.js";
import { UserService } from "../src/service/user.service.js";

vi.mock("../src/database/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (tx: object) => unknown) => callback({})),
  },
}));

describe("auth routes", () => {
  it("registers the public login endpoint under /auth", async () => {
    const app = Fastify();
    const controller = new Proxy({}, {
      get: (_target, property) => property === "login"
        ? vi.fn(async (_request, reply) => reply.code(200).send({ ok: true }))
        : vi.fn(async (_request, reply) => reply.code(200).send({ ok: true })),
    });
    const authenticate = {
      authenticate: async () => undefined,
      authenticateRefresh: async () => undefined,
    } as any;

    authRoute(app, controller as any, authenticate, authenticate, { prefix: "/api" });
    await app.ready();

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identifier: "test@example.com", password: "StrongPassword123!" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
    await app.close();
  });

  it("hashes the password before persisting a newly provisioned account", async () => {
    const userRepository = {
      findByEmail: vi.fn().mockResolvedValue(null),
      findByPhone: vi.fn().mockResolvedValue(null),
      createUser: vi.fn(async (_tx: unknown, data: any) => ({
        id: data.id,
        firstName: data.firstName,
        lastName: data.lastName,
        role: "buyer",
        email: data.email,
        status: "active",
        createdAt: new Date(),
        password: data.password,
      })),
    };
    const userClient = {
      createUser: vi.fn().mockResolvedValue({
        id: "f8a206da-ffda-4590-8ba9-7148bef4b929",
        firstName: "Jane",
        lastName: "Doe",
        email: "jane@example.com",
        phone: null,
        role: "buyer",
      }),
      deleteUser: vi.fn(),
    };
    const verificationCodeService = { createVerificationCode: vi.fn() };

    const service = new UserService(
      userRepository as any,
      userClient as any,
      verificationCodeService as any,
    );

    await service.createUser({
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@example.com",
      password: "StrongPassword123!",
    });

    const savedPassword = userRepository.createUser.mock.calls[0]![1].password;
    const savedId = userRepository.createUser.mock.calls[0]![1].id;
    expect(savedId).toBe("f8a206da-ffda-4590-8ba9-7148bef4b929");
    expect(savedPassword).not.toBe("StrongPassword123!");
    expect(await argon2.verify(savedPassword, "StrongPassword123!")).toBe(true);
    expect(userClient.createUser).toHaveBeenCalledOnce();
    expect(verificationCodeService.createVerificationCode).toHaveBeenCalledOnce();
  });
});
