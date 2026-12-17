import { describe, expect, it, vi } from "vitest";
import { AuthController } from "../src/controller/auth.controller.js";
import { UserNotFoundError } from "../src/errorHandler/UserError.js";
import { VerificationRateLimitError } from "../src/errorHandler/EmailNotVerified.js";

function makeReply() {
  const state: { statusCode?: number; body?: unknown; cookies: Record<string, string> } = {
    cookies: {},
  };
  const reply = {
    state,
    setCookie(name: string, value: string) {
      state.cookies[name] = value;
      return reply;
    },
    status(code: number) {
      state.statusCode = code;
      return {
        send(body?: unknown) {
          state.body = body;
          return reply;
        },
      };
    },
  };
  return reply as any;
}

function makeController(options: { existing?: boolean; resetError?: Error } = {}) {
  const userService = {
    findByEmail: vi.fn(async () => {
      if (!options.existing) throw new UserNotFoundError();
      return { userId: "user-1", email: "jane@example.com" };
    }),
    findByPhone: vi.fn(async () => { throw new UserNotFoundError(); }),
  };
  const authService = {
    requestPasswordReset: options.resetError
      ? vi.fn(async () => { throw options.resetError; })
      : vi.fn(async () => ["email"]),
  };
  const sessionService = {
    createVerificationSession: vi.fn(async () => ({ accessToken: "verification-session-token" })),
  };
  return {
    controller: new AuthController(userService as any, sessionService as any, authService as any, {} as any),
    userService,
    authService,
    sessionService,
  };
}

describe("AuthController forgotPassword uniform response", () => {
  it("returns the same 202 body and cookie presence for unknown and existing accounts", async () => {
    for (const existing of [false, true]) {
      const { controller } = makeController({ existing });
      const reply = makeReply();
      await controller.forgotPassword(
        { body: { identifier: existing ? "jane@example.com" : "missing@example.com" } } as any,
        reply,
      );
      expect(reply.state.statusCode).toBe(202);
      expect(reply.state.body).toEqual({
        message: "If an account exists, a password reset code has been sent.",
      });
      expect(reply.state.body).not.toHaveProperty("methods");
      expect(reply.state.cookies.verification_token).toBeTruthy();
    }
  });

  it("hides rate limits and invalid reset-method differences from callers", async () => {
    const { controller, sessionService } = makeController({
      existing: true,
      resetError: new VerificationRateLimitError(),
    });
    const reply = makeReply();
    await controller.forgotPassword(
      { body: { identifier: "jane@example.com", method: "totp" } } as any,
      reply,
    );
    expect(reply.state.statusCode).toBe(202);
    expect(reply.state.body).toEqual({
      message: "If an account exists, a password reset code has been sent.",
    });
    expect(sessionService.createVerificationSession).not.toHaveBeenCalled();
    expect(reply.state.cookies.verification_token).toEqual(expect.any(String));
  });
});
