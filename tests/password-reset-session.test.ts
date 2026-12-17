import { describe, expect, it, vi } from "vitest";
import { AuthController } from "../src/controller/auth.controller.js";
import { UserNotFoundError } from "../src/errorHandler/UserError.js";

function buildController(overrides: {
  resetPassword?: ReturnType<typeof vi.fn>;
  revokeAllSessions?: ReturnType<typeof vi.fn>;
} = {}) {
  const authService = {
    resetPassword: overrides.resetPassword ?? vi.fn(async () => undefined),
  };
  const sessionService = {
    revokeAllSessions: overrides.revokeAllSessions ?? vi.fn(async () => undefined),
  };
  const controller = new AuthController(
    {} as any,
    sessionService as any,
    authService as any,
    {} as any,
  );
  const calls: string[] = [];
  const reply = {
    clearCookie: vi.fn(() => reply),
    status: vi.fn((code: number) => {
      calls.push(`status:${code}`);
      return {
        send: vi.fn((body: unknown) => {
          calls.push("send");
          return { code, body };
        }),
      };
    }),
  } as any;
  return { controller, authService, sessionService, reply, calls };
}

const request = {
  userId: "user-1",
  body: { newPassword: "NewStrongPass1!", code: "123456", channel: "email" },
} as any;

describe("AuthController.resetPassword session revocation", () => {
  it("revokes every existing session and clears auth cookies after a successful reset", async () => {
    const { controller, authService, sessionService, reply, calls } = buildController();

    const result = await controller.resetPassword(request, reply);

    expect(authService.resetPassword).toHaveBeenCalledWith(
      "user-1",
      "123456",
      "NewStrongPass1!",
      "email",
    );
    expect(sessionService.revokeAllSessions).toHaveBeenCalledWith("user-1");
    expect(reply.clearCookie).toHaveBeenCalledWith("verification_token", { path: "/" });
    expect(reply.clearCookie).toHaveBeenCalledWith("access_token", { path: "/" });
    expect(reply.clearCookie).toHaveBeenCalledWith("refresh_token", { path: "/auth" });
    expect(calls).toEqual(["status:200", "send"]);
    expect(result).toMatchObject({ code: 200, body: { message: "Password reset successfully" } });
  });

  it("does not revoke sessions or clear cookies when verification or password validation fails", async () => {
    const resetPassword = vi.fn(async () => {
      throw new Error("invalid code");
    });
    const { controller, sessionService, reply } = buildController({ resetPassword });

    await expect(controller.resetPassword(request, reply)).rejects.toThrow("invalid code");
    expect(sessionService.revokeAllSessions).not.toHaveBeenCalled();
    expect(reply.clearCookie).not.toHaveBeenCalled();
    expect(reply.status).not.toHaveBeenCalled();
  });

  it("still completes the reset if a concurrent logout removed every session", async () => {
    const revokeAllSessions = vi.fn(async () => {
      throw new UserNotFoundError("No active sessions found");
    });
    const { controller, reply, calls } = buildController({ revokeAllSessions });

    await controller.resetPassword(request, reply);

    expect(revokeAllSessions).toHaveBeenCalledWith("user-1");
    expect(reply.clearCookie).toHaveBeenCalledWith("verification_token", { path: "/" });
    expect(calls).toEqual(["status:200", "send"]);
  });
});
