import Fastify from "fastify";
import cookie from "@fastify/cookie";
import argon2 from "argon2";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/service/csrf.service.js", () => ({
  CsrfService: class {
    async verify(_sessionId: string, token: string) {
      return token === "valid-csrf";
    }
  },
}));

import { authRoute } from "../src/routes/auth.route.js";
import { accountRoute } from "../src/routes/account.route.js";
import { InternalRoute } from "../src/routes/internal.route.js";
import { oauthRoute } from "../src/routes/oauth.route.js";
import { Authenticate } from "../src/middleware/authenticate.middleware.js";

const INTERNAL_TOKEN = "test-internal-service-token-with-more-than-32-bytes";
const accessCookies = {
  access_token: "access-token",
  sudo_mode: "sudo-token",
  "x-csrf-token": "valid-csrf",
};
const verificationCookies = {
  verification_token: "verification-token",
  "x-csrf-token": "valid-csrf",
};

let refreshTokenHash = "";

async function buildTestApp() {
  const app = Fastify();
  app.register(cookie);
  const calls: string[] = [];
  const stubController = new Proxy(
    {},
    {
      get: (_target, property) => {
        const handler = String(property);
        return async (_request: unknown, reply: any) => {
          calls.push(handler);
          return reply.code(200).send({ ok: true, handler });
        };
      },
    },
  );

  const tokenData: Record<string, { userId: string; sessionId: string }> = {
    "access-token": { userId: "user-1", sessionId: "session-1" },
    "verification-token": { userId: "user-1", sessionId: "verification-session" },
    "sudo-token": { userId: "user-1", sessionId: "session-1" },
  };
  const accessTokenService = {
    get: vi.fn(async (token: string) => tokenData[token] ?? null),
  };
  const sessionRepository = {
    findActiveById: vi.fn(async (id: string) => ({ id, userId: "user-1" })),
    findActiveWithRefreshTokens: vi.fn(async () => [
      { id: "session-1", userId: "user-1", refreshTokenHash },
    ]),
  };

  const access = new Authenticate(accessTokenService as any, sessionRepository as any, "access");
  const verification = new Authenticate(accessTokenService as any, sessionRepository as any, "verification");
  const sudo = new Authenticate(accessTokenService as any, sessionRepository as any, "sudo");

  authRoute(app, stubController as any, access, verification, { prefix: "/api" });
  oauthRoute(app, stubController as any, { prefix: "/api" });
  accountRoute(app, stubController as any, access, sudo, { prefix: "/api" });
  InternalRoute(app, stubController as any, stubController as any, stubController as any, {
    prefix: "/internal",
  });
  await app.ready();
  return { app, calls };
}

beforeAll(async () => {
  refreshTokenHash = await argon2.hash("refresh-token");
});

describe("Auth service endpoint contract", () => {
  it("registers every documented auth, account, and internal endpoint", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const expectedRoutes: Array<[string, string]> = [
      ["POST", "/api/auth/register"],
      ["POST", "/api/auth/login"],
      ["POST", "/api/auth/refresh"],
      ["POST", "/api/auth/logout"],
      ["POST", "/api/auth/forgot-password"],
      ["POST", "/api/auth/password/reset"],
      ["GET", "/api/auth/csrf"],
      ["GET", "/api/auth/access/csrf"],
      ["POST", "/api/auth/email/verification"],
      ["POST", "/api/auth/phone/verification"],
      ["POST", "/api/auth/email/verify"],
      ["POST", "/api/auth/phone/verify"],
      ["GET", "/api/auth/me"],
      ["POST", "/api/auth/sudo"],
      ["POST", "/api/auth/sudo/:channel"],
      ["POST", "/api/auth/sudo/verify"],
      ["POST", "/api/auth/sudo/:channel/verify"],
      ["POST", "/api/auth/:channel/resend-verification"],
      ["POST", "/api/auth/admin-invitation/accept"],
      ["GET", "/api/auth/oauth/:provider/start"],
      ["GET", "/api/auth/oauth/:provider/callback"],
      ["GET", "/api/account/profile"],
      ["PATCH", "/api/account/profile"],
      ["POST", "/api/account/profile/verify"],
      ["GET", "/api/account/sessions"],
      ["DELETE", "/api/account/sessions"],
      ["DELETE", "/api/account/sessions/:sessionId"],
      ["GET", "/api/account/security"],
      ["POST", "/api/account/2fa"],
      ["DELETE", "/api/account/2fa"],
      ["POST", "/api/account/2fa/verify"],
      ["POST", "/api/account/2fa/recovery-codes"],
      ["POST", "/internal/validate"],
      ["POST", "/internal/validate-csrf"],
      ["POST", "/internal/users/:userId/seller-role"],
      ["GET", "/internal/admin-accounts"],
      ["GET", "/internal/admin-accounts/:id"],
      ["POST", "/internal/admin-accounts"],
      ["PATCH", "/internal/admin-accounts/:id/status"],
    ];
    for (const [method, url] of expectedRoutes) {
      expect(app.hasRoute({ method: method as any, url }), `${method} ${url}`).toBe(true);
    }
    await app.close();
  });

  it("returns validation errors for malformed auth payloads", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const cases = [
      { url: "/api/auth/register", payload: {} },
      { url: "/api/auth/register", payload: { firstName: "A", lastName: "B", email: "not-an-email", password: "Strong123!" } },
      { url: "/api/auth/login", payload: { identifier: "jane@example.com" } },
      { url: "/api/auth/forgot-password", payload: {} },
      { url: "/api/auth/admin-invitation/accept", payload: { email: "bad", code: "12", newPassword: "x" } },
    ];
    for (const testCase of cases) {
      const response = await app.inject({ method: "POST", url: testCase.url, payload: testCase.payload });
      expect(response.statusCode, testCase.url).toBe(400);
    }
    await app.close();
  });

  it("requires the correct session and CSRF token for protected auth endpoints", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const unauthenticated = await app.inject({ method: "GET", url: "/api/auth/me" });
    expect(unauthenticated.statusCode).toBe(401);

    const authenticated = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: "access_token=access-token" },
    });
    expect(authenticated.statusCode).toBe(200);
    expect(authenticated.json()).toEqual({ ok: true, handler: "getCurrentUser" });

    const missingCsrf = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: "access_token=access-token" },
    });
    expect(missingCsrf.statusCode).toBe(403);

    const invalidCsrf = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: "access_token=access-token", "x-csrf-token": "wrong" },
    });
    expect(invalidCsrf.statusCode).toBe(403);

    const validLogout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: "access_token=access-token", "x-csrf-token": "valid-csrf" },
    });
    expect(validLogout.statusCode).toBe(200);
    expect(validLogout.json()).toEqual({ ok: true, handler: "logout" });
    await app.close();
  });

  it("accepts a refresh request with a valid refresh cookie and CSRF token", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: {
        cookie: "access_token=access-token; refresh_token=refresh-token",
        "x-csrf-token": "valid-csrf",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, handler: "refresh" });

    const invalidRefresh = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: {
        cookie: "access_token=access-token; refresh_token=wrong-token",
        "x-csrf-token": "valid-csrf",
      },
    });
    expect(invalidRefresh.statusCode).toBe(401);
    await app.close();
  });

  it("enforces verification sessions and verification channel handling", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const csrf = await app.inject({
      method: "GET",
      url: "/api/auth/csrf",
      headers: { cookie: "verification_token=verification-token" },
    });
    expect(csrf.statusCode).toBe(200);

    const noVerification = await app.inject({
      method: "POST",
      url: "/api/auth/email/verify",
      payload: { code: "123456" },
    });
    expect(noVerification.statusCode).toBe(401);

    const verified = await app.inject({
      method: "POST",
      url: "/api/auth/email/verify",
      headers: { cookie: "verification_token=verification-token" },
      payload: { code: "123456" },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toEqual({ ok: true, handler: "verifyEmailCode" });

    const badCode = await app.inject({
      method: "POST",
      url: "/api/auth/email/verify",
      headers: { cookie: "verification_token=verification-token" },
      payload: { code: "abc" },
    });
    expect(badCode.statusCode).toBe(400);

    const badChannel = await app.inject({
      method: "POST",
      url: "/api/auth/sms/resend-verification",
      headers: { cookie: "verification_token=verification-token", "x-csrf-token": "valid-csrf" },
    });
    expect(badChannel.statusCode).toBe(400);
    expect(badChannel.json()).toEqual({ error: "Unsupported verification channel" });

    const goodChannel = await app.inject({
      method: "POST",
      url: "/api/auth/email/resend-verification",
      headers: { cookie: "verification_token=verification-token", "x-csrf-token": "valid-csrf" },
    });
    expect(goodChannel.statusCode).toBe(200);
    expect(goodChannel.json()).toEqual({ ok: true, handler: "resendEmailVerification" });
    await app.close();
  });

  it("enforces sudo mode on profile updates and CSRF on account mutations", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const noSudo = await app.inject({
      method: "PATCH",
      url: "/api/account/profile",
      headers: { cookie: "access_token=access-token", "x-csrf-token": "valid-csrf" },
      payload: { firstName: "New" },
    });
    expect(noSudo.statusCode).toBe(401);

    const withSudo = await app.inject({
      method: "PATCH",
      url: "/api/account/profile",
      headers: {
        cookie: "access_token=access-token; sudo_mode=sudo-token",
        "x-csrf-token": "valid-csrf",
      },
      payload: { firstName: "New" },
    });
    expect(withSudo.statusCode).toBe(200);
    expect(withSudo.json()).toEqual({ ok: true, handler: "updateProfile" });

    const emptyProfile = await app.inject({
      method: "PATCH",
      url: "/api/account/profile",
      headers: {
        cookie: "access_token=access-token; sudo_mode=sudo-token",
        "x-csrf-token": "valid-csrf",
      },
      payload: {},
    });
    expect(emptyProfile.statusCode).toBe(400);

    const twoFactor = await app.inject({
      method: "POST",
      url: "/api/account/2fa",
      headers: { cookie: "access_token=access-token", "x-csrf-token": "valid-csrf" },
    });
    expect(twoFactor.statusCode).toBe(200);
    expect(twoFactor.json()).toEqual({ ok: true, handler: "setup2fa" });

    const sessions = await app.inject({
      method: "GET",
      url: "/api/account/sessions",
      headers: { cookie: "access_token=access-token" },
    });
    expect(sessions.statusCode).toBe(200);
    await app.close();
  });

  it("protects internal endpoints with the shared internal service token", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = INTERNAL_TOKEN;
    const { app } = await buildTestApp();

    const missing = await app.inject({
      method: "POST",
      url: "/internal/validate",
      payload: { access_token: "token" },
    });
    expect(missing.statusCode).toBe(401);

    const wrong = await app.inject({
      method: "POST",
      url: "/internal/validate",
      headers: { "x-internal-service-token": "attacker-token" },
      payload: { access_token: "token" },
    });
    expect(wrong.statusCode).toBe(401);

    const valid = await app.inject({
      method: "POST",
      url: "/internal/validate",
      headers: { "x-internal-service-token": INTERNAL_TOKEN },
      payload: { access_token: "token" },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json()).toEqual({ ok: true, handler: "validateAccessToken" });

    const list = await app.inject({
      method: "GET",
      url: "/internal/admin-accounts?page=2&limit=10",
      headers: { "x-internal-service-token": INTERNAL_TOKEN },
    });
    expect(list.statusCode).toBe(200);

    const invalidQuery = await app.inject({
      method: "GET",
      url: "/internal/admin-accounts?page=zero",
      headers: { "x-internal-service-token": INTERNAL_TOKEN },
    });
    expect(invalidQuery.statusCode).toBe(400);

    const invalidId = await app.inject({
      method: "DELETE",
      url: "/internal/admin-accounts/not-a-uuid/status",
      headers: { "x-internal-service-token": INTERNAL_TOKEN },
    });
    expect([404, 405, 400]).toContain(invalidId.statusCode);

    const updateStatus = await app.inject({
      method: "PATCH",
      url: "/internal/admin-accounts/11111111-1111-4111-8111-111111111111/status",
      headers: { "x-internal-service-token": INTERNAL_TOKEN },
      payload: { status: "suspended" },
    });
    expect(updateStatus.statusCode).toBe(200);
    expect(updateStatus.json()).toEqual({ ok: true, handler: "updateStatus" });
    await app.close();
  });

  it("fails closed when internal service authentication is not configured", async () => {
    delete process.env["INTERNAL_SERVICE_TOKEN"];
    const { app } = await buildTestApp();
    const response = await app.inject({
      method: "POST",
      url: "/internal/validate",
      payload: { access_token: "token" },
    });
    expect(response.statusCode).toBe(503);
    await app.close();
  });
});
