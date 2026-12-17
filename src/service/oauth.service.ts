import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import argon2 from "argon2";
import { AppError } from "../errorHandler/AppError.js";
import type { UserRepository } from "../repository/user.repository.js";
import type { UserClient } from "../client/user.client.js";
import type { OAuthAccountRepository, OAuthProvider } from "../repository/oauthAccount.repository.js";

export type OAuthState = {
  provider: OAuthProvider;
  redirectUri: string;
  codeVerifier?: string;
  successRedirect?: string;
  failureRedirect?: string;
};

export type OAuthStartOptions = {
  successRedirect?: string | undefined;
  failureRedirect?: string | undefined;
};

export type OAuthCallbackResult = {
  user: { id: string };
  successRedirect: string;
  failureRedirect: string;
};

export class OAuthCallbackFailure extends Error {
  constructor(
    public readonly originalError: unknown,
    public readonly failureRedirect: string,
  ) {
    super("OAuth callback failed");
    this.name = "OAuthCallbackFailure";
  }
}

export interface OAuthStateStore {
  save(state: string, data: OAuthState): Promise<void>;
  consume(state: string): Promise<OAuthState | null>;
}

export type OAuthProfile = {
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
};

type OAuthProviderConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const PROVIDER_TIMEOUT_MS = 10_000;
const DEFAULT_SUCCESS_REDIRECT = "http://localhost:3000/";
const DEFAULT_FAILURE_REDIRECT = "http://localhost:3000/login";

function parseProvider(value: string): OAuthProvider {
  if (value === "google" || value === "facebook") return value;
  throw new AppError("OAUTH_PROVIDER_UNSUPPORTED", 400, "Unsupported OAuth provider");
}

function graphVersion(): string {
  const configured = process.env["FACEBOOK_GRAPH_VERSION"]?.trim();
  return configured && /^v\d+\.\d+$/.test(configured) ? configured : "v20.0";
}

function clientConfig(provider: OAuthProvider): OAuthProviderConfig {
  const prefix = provider === "google" ? "GOOGLE" : "FACEBOOK";
  const clientId = process.env[`${prefix}_OAUTH_CLIENT_ID`]?.trim();
  const clientSecret = process.env[`${prefix}_OAUTH_CLIENT_SECRET`]?.trim();
  const redirectUri = process.env[`${prefix}_OAUTH_REDIRECT_URI`]?.trim();
  if (!clientId || !clientSecret || !redirectUri) {
    throw new AppError(
      "OAUTH_NOT_CONFIGURED",
      503,
      `${provider === "google" ? "Google" : "Facebook"} OAuth is not configured`,
    );
  }
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("protocol");
  } catch {
    throw new AppError("OAUTH_NOT_CONFIGURED", 503, "OAuth redirect URI is invalid");
  }
  return { clientId, clientSecret, redirectUri };
}

function envRedirect(envName: string, fallback: string): string {
  const configured = process.env[envName]?.trim();
  const value = configured || fallback;
  try {
    return new URL(value).toString();
  } catch {
    return new URL(fallback).toString();
  }
}

function allowedRedirectOrigins(): Set<string> {
  const origins = new Set<string>();
  const configured = process.env["OAUTH_ALLOWED_REDIRECT_ORIGINS"]
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean) ?? [];
  for (const entry of configured) {
    try {
      const url = new URL(entry);
      if (url.protocol === "http:" || url.protocol === "https:") origins.add(url.origin);
    } catch {
      // Ignore malformed allowlist entries.
    }
  }
  if (origins.size === 0) {
    for (const envName of ["OAUTH_SUCCESS_REDIRECT_URL", "OAUTH_FAILURE_REDIRECT_URL"]) {
      try {
        const url = new URL(process.env[envName]?.trim() ?? "");
        if (url.protocol === "http:" || url.protocol === "https:") origins.add(url.origin);
      } catch {
        // Fall through to local defaults in non-production.
      }
    }
  }
  if (process.env["NODE_ENV"] !== "production") {
    for (const local of ["http://localhost:3000", "http://localhost:5173", "http://localhost:5174"]) {
      origins.add(local);
    }
  }
  return origins;
}

function validatedRedirect(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new AppError("OAUTH_REDIRECT_NOT_ALLOWED", 400, "OAuth redirect URL is invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError("OAUTH_REDIRECT_NOT_ALLOWED", 400, "OAuth redirect URL is invalid");
  }
  if (!allowedRedirectOrigins().has(parsed.origin)) {
    throw new AppError("OAUTH_REDIRECT_NOT_ALLOWED", 400, "OAuth redirect origin is not allowed");
  }
  return parsed.toString();
}

function cleanName(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

function splitName(name: string): [string, string] {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return [parts[0] ?? "", parts.slice(1).join(" ")];
}

function profileNames(
  firstNameValue: unknown,
  lastNameValue: unknown,
  fullNameValue: unknown,
  fallback: string,
): [string, string] {
  const [fallbackFirst, fallbackLast] = splitName(typeof fullNameValue === "string" ? fullNameValue : "");
  const first = cleanName(firstNameValue) || fallbackFirst || fallback;
  const last = cleanName(lastNameValue) || fallbackLast || "User";
  return [first.slice(0, 100), last.slice(0, 100)];
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized && normalized.length <= 320 && normalized.includes("@") ? normalized : null;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

export class OAuthService {
  constructor(
    private readonly oauthAccountRepository: OAuthAccountRepository,
    private readonly userRepository: UserRepository,
    private readonly userClient: UserClient,
    private readonly stateStore: OAuthStateStore,
  ) {}

  async start(
    providerInput: string,
    options: OAuthStartOptions = {},
  ): Promise<{ url: string; state: string }> {
    const provider = parseProvider(providerInput);
    const config = clientConfig(provider);
    const successRedirect = options.successRedirect
      ? validatedRedirect(options.successRedirect)
      : undefined;
    const failureRedirect = options.failureRedirect
      ? validatedRedirect(options.failureRedirect)
      : undefined;
    const state = randomBytes(32).toString("base64url");
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      state,
      scope: provider === "google" ? "openid email profile" : "email,public_profile",
    });

    let codeVerifier: string | undefined;
    let url: string;
    if (provider === "google") {
      codeVerifier = randomBytes(48).toString("base64url");
      const challenge = createHash("sha256").update(codeVerifier).digest("base64url");
      params.set("code_challenge", challenge);
      params.set("code_challenge_method", "S256");
      params.set("prompt", "select_account");
      url = `${GOOGLE_AUTH_URL}?${params.toString()}`;
    } else {
      url = `https://www.facebook.com/${graphVersion()}/dialog/oauth?${params.toString()}`;
    }

    await this.stateStore.save(state, {
      provider,
      redirectUri: config.redirectUri,
      ...(codeVerifier ? { codeVerifier } : {}),
      ...(successRedirect ? { successRedirect } : {}),
      ...(failureRedirect ? { failureRedirect } : {}),
    });
    return { url, state };
  }

  validateRedirect(value: string | undefined): string | undefined {
    return value ? validatedRedirect(value) : undefined;
  }

  async handleCallback(
    providerInput: string,
    input: { code?: string | undefined; state?: string | undefined; cookieState?: string | undefined },
  ): Promise<{ id: string }> {
    try {
      return (await this.resolveCallback(providerInput, input)).user;
    } catch (error) {
      if (error instanceof OAuthCallbackFailure) throw error.originalError;
      throw error;
    }
  }

  async resolveCallback(
    providerInput: string,
    input: { code?: string | undefined; state?: string | undefined; cookieState?: string | undefined },
  ): Promise<OAuthCallbackResult> {
    const provider = parseProvider(providerInput);
    if (!input.code || !input.state || !input.cookieState || !safeEqual(input.state, input.cookieState)) {
      throw new AppError("OAUTH_STATE_INVALID", 400, "OAuth sign-in session is invalid or expired");
    }

    const stored = await this.stateStore.consume(input.state);
    if (!stored || stored.provider !== provider) {
      throw new AppError("OAUTH_STATE_INVALID", 400, "OAuth sign-in session is invalid or expired");
    }

    const successTarget = stored.successRedirect
      ?? envRedirect("OAUTH_SUCCESS_REDIRECT_URL", DEFAULT_SUCCESS_REDIRECT);
    const failureTarget = stored.failureRedirect
      ?? envRedirect("OAUTH_FAILURE_REDIRECT_URL", DEFAULT_FAILURE_REDIRECT);
    try {
      const config = clientConfig(provider);
      const profile = provider === "google"
        ? await this.fetchGoogleProfile(input.code, stored, config)
        : await this.fetchFacebookProfile(input.code, stored.redirectUri, config);
      const user = await this.resolveUser(provider, profile);
      return { user, successRedirect: successTarget, failureRedirect: failureTarget };
    } catch (error) {
      throw new OAuthCallbackFailure(error, failureTarget);
    }
  }

  async failureRedirectForState(
    providerInput: string,
    input: { state?: string | undefined; cookieState?: string | undefined },
  ): Promise<string | undefined> {
    try {
      const provider = parseProvider(providerInput);
      if (!input.state || !input.cookieState || !safeEqual(input.state, input.cookieState)) {
        return undefined;
      }
      const stored = await this.stateStore.consume(input.state);
      if (!stored || stored.provider !== provider) return undefined;
      return stored.failureRedirect;
    } catch {
      return undefined;
    }
  }

  successRedirect(override?: string): string {
    return override || envRedirect("OAUTH_SUCCESS_REDIRECT_URL", DEFAULT_SUCCESS_REDIRECT);
  }

  failureRedirect(errorCode: string, override?: string): string {
    const fallback = override
      || envRedirect("OAUTH_FAILURE_REDIRECT_URL", DEFAULT_FAILURE_REDIRECT);
    try {
      const url = new URL(fallback);
      url.searchParams.set("oauth_error", errorCode);
      return url.toString();
    } catch {
      return `${DEFAULT_FAILURE_REDIRECT}?oauth_error=${encodeURIComponent(errorCode)}`;
    }
  }

  private async fetchGoogleProfile(
    code: string,
    stored: OAuthState,
    config: OAuthProviderConfig,
  ): Promise<OAuthProfile> {
    const tokenBody = new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: stored.redirectUri,
      grant_type: "authorization_code",
      ...(stored.codeVerifier ? { code_verifier: stored.codeVerifier } : {}),
    });
    const tokenResponse = await providerFetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: tokenBody.toString(),
    }, "Google token exchange failed");
    const tokenData = await readJson(tokenResponse, "Google token exchange failed");
    const accessToken = typeof tokenData["access_token"] === "string" ? tokenData["access_token"] : null;
    if (!accessToken) throw new AppError("OAUTH_PROVIDER_ERROR", 502, "Google token exchange failed");

    const userInfoResponse = await providerFetch(GOOGLE_USERINFO_URL, {
      headers: { authorization: `Bearer ${accessToken}` },
    }, "Google profile request failed");
    const userInfo = await readJson(userInfoResponse, "Google profile request failed");
    const providerAccountId = typeof userInfo["sub"] === "string" ? userInfo["sub"].trim() : "";
    const email = normalizeEmail(userInfo["email"]);
    if (!providerAccountId) throw new AppError("OAUTH_PROVIDER_ERROR", 502, "Google profile is incomplete");
    if (!email) throw new AppError("OAUTH_EMAIL_REQUIRED", 400, "An email address is required to sign in");
    const [firstName, lastName] = profileNames(
      userInfo["given_name"],
      userInfo["family_name"],
      userInfo["name"],
      "Google",
    );
    return {
      providerAccountId,
      email,
      emailVerified: userInfo["email_verified"] === true,
      firstName,
      lastName,
    };
  }

  private async fetchFacebookProfile(
    code: string,
    redirectUri: string,
    config: OAuthProviderConfig,
  ): Promise<OAuthProfile> {
    const version = graphVersion();
    const tokenParams = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      code,
    });
    const tokenResponse = await providerFetch(
      `https://graph.facebook.com/${version}/oauth/access_token?${tokenParams.toString()}`,
      {},
      "Facebook token exchange failed",
    );
    const tokenData = await readJson(tokenResponse, "Facebook token exchange failed");
    const accessToken = typeof tokenData["access_token"] === "string" ? tokenData["access_token"] : null;
    if (!accessToken) throw new AppError("OAUTH_PROVIDER_ERROR", 502, "Facebook token exchange failed");

    const profileParams = new URLSearchParams({
      fields: "id,email,first_name,last_name,name",
      access_token: accessToken,
    });
    const profileResponse = await providerFetch(
      `https://graph.facebook.com/${version}/me?${profileParams.toString()}`,
      {},
      "Facebook profile request failed",
    );
    const profile = await readJson(profileResponse, "Facebook profile request failed");
    const providerAccountId = typeof profile["id"] === "string" ? profile["id"].trim() : "";
    const email = normalizeEmail(profile["email"]);
    if (!providerAccountId) throw new AppError("OAUTH_PROVIDER_ERROR", 502, "Facebook profile is incomplete");
    if (!email) {
      throw new AppError(
        "OAUTH_EMAIL_REQUIRED",
        400,
        "Facebook must share an email address to sign in. Grant email permission and try again.",
      );
    }
    const [firstName, lastName] = profileNames(
      profile["first_name"],
      profile["last_name"],
      profile["name"],
      "Facebook",
    );
    return {
      providerAccountId,
      email,
      // Facebook Graph does not assert email ownership, so never auto-link by email.
      emailVerified: false,
      firstName,
      lastName,
    };
  }

  private async resolveUser(provider: OAuthProvider, profile: OAuthProfile) {
    const linked = await this.oauthAccountRepository.findByProviderAccount(
      provider,
      profile.providerAccountId,
    );
    if (linked) {
      const user = await this.userRepository.findById(linked.userId);
      if (!user) throw new AppError("OAUTH_ACCOUNT_INVALID", 401, "Linked account no longer exists");
      if (user.status !== "active") {
        throw new AppError("OAUTH_ACCOUNT_INACTIVE", 403, "This account is not active");
      }
      return user;
    }

    const existing = await this.userRepository.findByEmail(profile.email);
    if (existing) {
      if (existing.status !== "active") {
        throw new AppError("OAUTH_ACCOUNT_INACTIVE", 403, "This account is not active");
      }
      if (provider !== "google" || !profile.emailVerified) {
        throw new AppError(
          "OAUTH_ACCOUNT_EXISTS",
          409,
          "An account already exists for this email. Sign in with your existing method.",
        );
      }
      await this.oauthAccountRepository.link(
        existing.id,
        provider,
        profile.providerAccountId,
        profile.email,
      );
      if (!existing.emailVerified) {
        await this.userRepository.markEmailAsVerified(existing.id);
        existing.emailVerified = true;
      }
      return existing;
    }

    const passwordHash = await argon2.hash(randomBytes(48).toString("base64url"));
    const profileUser = await this.userClient.createUser({
      firstName: profile.firstName,
      lastName: profile.lastName,
      email: profile.email,
      phone: null,
      role: "buyer",
    });

    try {
      return await this.oauthAccountRepository.createUserWithOAuthAccount(
        {
          id: profileUser.id,
          firstName: profile.firstName,
          lastName: profile.lastName,
          email: profile.email,
          passwordHash,
          emailVerified: provider === "google" && profile.emailVerified,
        },
        provider,
        profile.providerAccountId,
      );
    } catch (error) {
      try {
        await this.userClient.deleteUser(profileUser.id);
      } catch (rollbackError) {
        console.error("Failed to roll back OAuth user creation", { userId: profileUser.id, rollbackError });
      }
      if (error instanceof AppError) throw error;
      throw new AppError(
        "OAUTH_ACCOUNT_CONFLICT",
        409,
        "OAuth account could not be linked. Try signing in again.",
      );
    }
  }
}

async function providerFetch(url: string, init: RequestInit, failureMessage: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    throw new AppError("OAUTH_PROVIDER_UNAVAILABLE", 503, failureMessage);
  }
  if (!response.ok) {
    throw new AppError("OAUTH_PROVIDER_ERROR", 502, failureMessage);
  }
  return response;
}

async function readJson(response: Response, failureMessage: string): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null) throw new Error("invalid body");
    return body as Record<string, unknown>;
  } catch {
    throw new AppError("OAUTH_PROVIDER_ERROR", 502, failureMessage);
  }
}
