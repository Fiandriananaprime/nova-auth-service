import { describe, expect, it, vi } from "vitest";
import { AccountController } from "../src/controller/account.controller.js";

describe("AccountController session revoke ownership", () => {
  it("passes the authenticated user id to session revocation", async () => {
    const sessionService = { revokeSession: vi.fn(async () => undefined) };
    const controller = new AccountController(
      {} as any,
      sessionService as any,
      {} as any,
      {} as any,
    );
    const reply = { status: vi.fn().mockReturnThis(), send: vi.fn() };

    await controller.revokeSession(
      { userId: "user-1", params: { sessionId: "session-foreign" } } as any,
      reply as any,
    );

    expect(sessionService.revokeSession).toHaveBeenCalledWith("session-foreign", "user-1");
    expect(reply.status).toHaveBeenCalledWith(204);
  });

  it("rejects unauthenticated revocation before calling the service", async () => {
    const sessionService = { revokeSession: vi.fn() };
    const controller = new AccountController(
      {} as any,
      sessionService as any,
      {} as any,
      {} as any,
    );
    const reply = { status: vi.fn().mockReturnThis(), send: vi.fn() };

    await expect(
      controller.revokeSession({ params: { sessionId: "session-1" } } as any, reply as any),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(sessionService.revokeSession).not.toHaveBeenCalled();
  });
});
