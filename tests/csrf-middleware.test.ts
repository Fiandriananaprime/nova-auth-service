import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

const { verifyMock } = vi.hoisted(() => ({ verifyMock: vi.fn() }));

vi.mock("../src/service/csrf.service.js", () => ({
  CsrfService: class {
    verify(...args: unknown[]) {
      return verifyMock(...args);
    }
  },
}));

import { requireCsrf } from "../src/middleware/csrf.middleware.js";

describe("Auth service CSRF middleware", () => {
  it("requires the CSRF header before checking the session", async () => {
    verifyMock.mockReset();
    const app = Fastify();
    app.post("/protected", { preHandler: requireCsrf("access") }, async () => ({ ok: true }));
    const response = await app.inject({ method: "POST", url: "/protected" });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "Access session CSRF token required; obtain it from GET /auth/access/csrf.",
    });
    expect(verifyMock).not.toHaveBeenCalled();
    await app.close();
  });

  it("returns 401 when the session identity is missing", async () => {
    const app = Fastify();
    app.post("/protected", { preHandler: requireCsrf("verification") }, async () => ({ ok: true }));
    const response = await app.inject({
      method: "POST",
      url: "/protected",
      headers: { "x-csrf-token": "token" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: "Verification session required to validate this CSRF token.",
    });
    await app.close();
  });

  it("rejects an invalid CSRF token and accepts a valid one", async () => {
    const app = Fastify();
    app.addHook("preHandler", async (request) => {
      request.sessionId = "session-1";
    });
    app.post("/protected", { preHandler: requireCsrf("access") }, async () => ({ ok: true }));

    verifyMock.mockResolvedValueOnce(false);
    const invalid = await app.inject({
      method: "POST",
      url: "/protected",
      headers: { "x-csrf-token": "wrong" },
    });
    expect(invalid.statusCode).toBe(403);
    expect(invalid.json()).toEqual({
      error: "Invalid access session CSRF token; obtain a new token from GET /auth/access/csrf.",
    });

    verifyMock.mockResolvedValueOnce(true);
    const valid = await app.inject({
      method: "POST",
      url: "/protected",
      headers: { "x-csrf-token": "good" },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json()).toEqual({ ok: true });
    await app.close();
  });
});
