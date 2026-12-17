import argon2 from "argon2";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OAuthService } from "../src/service/oauth.service.js";

const user = (overrides: Record<string, unknown> = {}) => ({
  id: "user-1",
  firstName: "Jane",
  lastName: "Doe",
  email: "jane@example.com",
  phone: null,
  role: "buyer",
  adminRole: null,
  status: "active",
  emailVerified: true,
  phoneVerified: false,
  ...overrides,
});

function makeService(options: {
  linked?: Record<string, unknown> | null;
  existingUser?: Record<string, unknown> | null;
  linkedUser?: Record<string, unknown> | null;
  createUserResult?: Record<string, unknown>;
  createLinkedReject?: Error;
} = {}) {
  const stateStore = {
    save: vi.fn(async () => undefined),
    consume: vi.fn(async () => ({
      provider: "google" as const,
      redirectUri: "https://api.example.test/api/auth/oauth/google/callback",
      codeVerifier: "verifier-1",
    })),
  };
  const oauthAccounts = {
    findByProviderAccount: vi.fn(async () => options.linked ?? null),
    link: vi.fn(async () => undefined),
    createUserWithOAuthAccount: options.createLinkedReject
      ? vi.fn(async () => { throw options.createLinkedReject; })
      : vi.fn(async (input: any) => options.createUserResult ?? { ...user(), id: input.id, email: input.email }),
  };
  const userRepository = {
    findById: vi.fn(async () => options.linkedUser ?? user()),
    findByEmail: vi.fn(async () => options.existingUser ?? null),
    markEmailAsVerified: vi.fn(async () => undefined),
  };
  const userClient = {
    createUser: vi.fn(async () => ({ id: "profile-user-1", firstName: "Jane", lastName: "Doe", email: "jane@example.com", phone: null, role: "buyer" })),
    deleteUser: vi.fn(async () => undefined),
  };
  return {
    service: new OAuthService(oauthAccounts as any, userRepository as any, userClient as any, stateStore as any),
    stateStore,
    oauthAccounts,
    userRepository,
    userClient,
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "google-client");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "google-secret");
  vi.stubEnv("GOOGLE_OAUTH_REDIRECT_URI", "https://api.example.test/api/auth/oauth/google/callback");
  vi.stubEnv("FACEBOOK_OAUTH_CLIENT_ID", "facebook-client");
  vi.stubEnv("FACEBOOK_OAUTH_CLIENT_SECRET", "facebook-secret");
  vi.stubEnv("FACEBOOK_OAUTH_REDIRECT_URI", "https://api.example.test/api/auth/oauth/facebook/callback");
  vi.stubEnv("OAUTH_SUCCESS_REDIRECT_URL", "https://app.example.test/");
  vi.stubEnv("OAUTH_FAILURE_REDIRECT_URL", "https://app.example.test/login");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OAuthService", () => {
  it("builds a Google authorization URL with state and PKCE and stores the one-time session", async () => {
    const { service, stateStore } = makeService();
    const { url, state } = await service.start("google");

    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(parsed.searchParams.get("client_id")).toBe("google-client");
    expect(parsed.searchParams.get("redirect_uri")).toBe("https://api.example.test/api/auth/oauth/google/callback");
    expect(parsed.searchParams.get("state")).toBe(state);
    expect(parsed.searchParams.get("scope")).toBe("openid email profile");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("code_challenge")).toBeTruthy();
    expect(stateStore.save).toHaveBeenCalledWith(state, expect.objectContaining({
      provider: "google",
      redirectUri: "https://api.example.test/api/auth/oauth/google/callback",
      codeVerifier: expect.any(String),
    }));
  });

  it("builds a Facebook authorization URL without PKCE verifier and fails when unconfigured", async () => {
    const { service, stateStore } = makeService();
    stateStore.consume.mockResolvedValue({
      provider: "facebook" as const,
      redirectUri: "https://api.example.test/api/auth/oauth/facebook/callback",
    });
    const { url } = await service.start("facebook");
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://www.facebook.com/v20.0/dialog/oauth");
    expect(parsed.searchParams.get("scope")).toBe("email,public_profile");
    expect(parsed.searchParams.has("code_challenge")).toBe(false);
    expect(stateStore.save).toHaveBeenCalledWith(expect.any(String), {
      provider: "facebook",
      redirectUri: "https://api.example.test/api/auth/oauth/facebook/callback",
    });

    vi.stubEnv("FACEBOOK_OAUTH_CLIENT_SECRET", "");
    await expect(service.start("facebook")).rejects.toMatchObject({ code: "OAUTH_NOT_CONFIGURED" });
    await expect(service.start("github")).rejects.toMatchObject({ code: "OAUTH_PROVIDER_UNSUPPORTED" });
  });

  it("exchanges a Google code, links an existing verified email, and marks the account email verified", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "google-access" }))
      .mockResolvedValueOnce(jsonResponse({
        sub: "google-sub-1",
        email: "JANE@example.com",
        email_verified: true,
        given_name: "Jane",
        family_name: "Doe",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, stateStore, oauthAccounts, userRepository } = makeService({
      existingUser: user({ emailVerified: false }),
    });

    const result = await service.handleCallback("google", {
      code: "auth-code",
      state: "state-1",
      cookieState: "state-1",
    });

    expect(result.id).toBe("user-1");
    expect(stateStore.consume).toHaveBeenCalledWith("state-1");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://oauth2.googleapis.com/token");
    const tokenBody = String((fetchMock.mock.calls[0]![1] as RequestInit).body);
    expect(tokenBody).toContain("code_verifier=verifier-1");
    expect(tokenBody).toContain("code=auth-code");
    expect(fetchMock.mock.calls[1]![0]).toBe("https://openidconnect.googleapis.com/v1/userinfo");
    expect(oauthAccounts.link).toHaveBeenCalledWith(
      "user-1", "google", "google-sub-1", "jane@example.com",
    );
    expect(userRepository.markEmailAsVerified).toHaveBeenCalledWith("user-1");
  });

  it("rejects state mismatch and replayed state before any provider call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, stateStore } = makeService();

    await expect(service.handleCallback("google", {
      code: "code", state: "state-1", cookieState: "other",
    })).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stateStore.consume).not.toHaveBeenCalled();

    stateStore.consume.mockResolvedValue(null);
    await expect(service.handleCallback("google", {
      code: "code", state: "state-1", cookieState: "state-1",
    })).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the linked user for a returning Google account and blocks inactive accounts", async () => {
    const { service, userRepository } = makeService({
      linked: { id: "oauth-1", userId: "user-1", provider: "google", providerAccountId: "sub-1", email: "jane@example.com" },
      linkedUser: user(),
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "token" }))
      .mockResolvedValueOnce(jsonResponse({ sub: "sub-1", email: "jane@example.com", email_verified: true })));
    const result = await service.handleCallback("google", { code: "c", state: "s", cookieState: "s" });
    expect(result.id).toBe("user-1");
    expect(userRepository.findByEmail).not.toHaveBeenCalled();

    const inactive = makeService({
      linked: { id: "oauth-1", userId: "user-1", provider: "google", providerAccountId: "sub-1", email: "jane@example.com" },
      linkedUser: user({ status: "suspended" }),
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "token" }))
      .mockResolvedValueOnce(jsonResponse({ sub: "sub-1", email: "jane@example.com", email_verified: true })));
    await expect(inactive.service.handleCallback("google", { code: "c", state: "s", cookieState: "s" }))
      .rejects.toMatchObject({ code: "OAUTH_ACCOUNT_INACTIVE" });
  });

  it("creates a new Google user with a non-guessable password and rolls back the profile on conflict", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "token" }))
      .mockResolvedValueOnce(jsonResponse({
        sub: "new-sub", email: "new@example.com", email_verified: true,
        given_name: "New", family_name: "User",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, oauthAccounts, userClient } = makeService({
      createUserResult: user({ id: "profile-user-1", email: "new@example.com", emailVerified: true }),
    });

    const result = await service.handleCallback("google", { code: "c", state: "s", cookieState: "s" });
    expect(result.id).toBe("profile-user-1");
    expect(userClient.createUser).toHaveBeenCalledWith({
      firstName: "New", lastName: "User", email: "new@example.com", phone: null, role: "buyer",
    });
    const input = oauthAccounts.createUserWithOAuthAccount.mock.calls[0]![0];
    expect(input.emailVerified).toBe(true);
    expect(input.passwordHash).not.toBe("");
    expect(await argon2.verify(input.passwordHash, "not-the-password")).toBe(false);
    expect(oauthAccounts.createUserWithOAuthAccount.mock.calls[0]![1]).toBe("google");

    const failing = makeService({ createLinkedReject: new Error("unique violation") });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "token" }))
      .mockResolvedValueOnce(jsonResponse({
        sub: "new-sub", email: "new@example.com", email_verified: true,
      })));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(failing.service.handleCallback("google", { code: "c", state: "s", cookieState: "s" }))
      .rejects.toMatchObject({ code: "OAUTH_ACCOUNT_CONFLICT" });
    expect(failing.userClient.deleteUser).toHaveBeenCalledWith("profile-user-1");
  });

  it("stores validated per-frontend redirect targets and rejects untrusted origins", async () => {
    vi.stubEnv("OAUTH_ALLOWED_REDIRECT_ORIGINS", "https://buyer.example.test,https://seller.example.test");
    const { service, stateStore } = makeService();

    await service.start("google", {
      successRedirect: "https://seller.example.test/dashboard",
      failureRedirect: "https://seller.example.test/login",
    });

    expect(stateStore.save).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      provider: "google",
      successRedirect: "https://seller.example.test/dashboard",
      failureRedirect: "https://seller.example.test/login",
    }));
    await expect(service.start("google", { successRedirect: "https://evil.example.test/" }))
      .rejects.toMatchObject({ code: "OAUTH_REDIRECT_NOT_ALLOWED" });
    await expect(service.start("google", { failureRedirect: "javascript:alert(1)" }))
      .rejects.toMatchObject({ code: "OAUTH_REDIRECT_NOT_ALLOWED" });
  });

  it("returns the stored frontend failure target when the callback business step fails", async () => {
    const { service, stateStore } = makeService({ existingUser: user() });
    stateStore.consume.mockResolvedValue({
      provider: "facebook" as const,
      redirectUri: "https://api.example.test/api/auth/oauth/facebook/callback",
      failureRedirect: "https://seller.example.test/login",
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-access" }))
      .mockResolvedValueOnce(jsonResponse({ id: "fb-1", email: "jane@example.com" })));

    await expect(service.resolveCallback("facebook", {
      code: "fb-code", state: "s", cookieState: "s",
    })).rejects.toMatchObject({
      failureRedirect: "https://seller.example.test/login",
      originalError: expect.objectContaining({ code: "OAUTH_ACCOUNT_EXISTS" }),
    });
  });

  it("uses Facebook Graph email but never auto-links an existing account by email", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-access" }))
      .mockResolvedValueOnce(jsonResponse({
        id: "fb-1", email: "jane@example.com", first_name: "Jane", last_name: "Doe",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, stateStore, oauthAccounts } = makeService({
      existingUser: user(),
    });
    stateStore.consume.mockResolvedValue({
      provider: "facebook" as const,
      redirectUri: "https://api.example.test/api/auth/oauth/facebook/callback",
    });

    await expect(service.handleCallback("facebook", { code: "fb-code", state: "s", cookieState: "s" }))
      .rejects.toMatchObject({ code: "OAUTH_ACCOUNT_EXISTS" });
    expect(oauthAccounts.link).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0]![0]).toContain("graph.facebook.com/v20.0/oauth/access_token");
    expect(String(fetchMock.mock.calls[0]![0])).toContain("code=fb-code");
  });

  it("requires an email from Facebook and rejects provider failures safely", async () => {
    const { service, stateStore } = makeService();
    stateStore.consume.mockResolvedValue({
      provider: "facebook" as const,
      redirectUri: "https://api.example.test/api/auth/oauth/facebook/callback",
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "fb-access" }))
      .mockResolvedValueOnce(jsonResponse({ id: "fb-1", first_name: "Jane" })));

    await expect(service.handleCallback("facebook", { code: "c", state: "s", cookieState: "s" }))
      .rejects.toMatchObject({ code: "OAUTH_EMAIL_REQUIRED" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({ error: "bad" }, 400)));
    await expect(service.handleCallback("facebook", { code: "c", state: "s", cookieState: "s" }))
      .rejects.toMatchObject({ code: "OAUTH_PROVIDER_ERROR" });

    const redirect = service.failureRedirect("oauth_failed");
    expect(redirect).toBe("https://app.example.test/login?oauth_error=oauth_failed");
    expect(service.successRedirect()).toBe("https://app.example.test/");
  });
});
