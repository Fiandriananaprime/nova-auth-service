import type { FastifyReply, FastifyRequest } from "fastify";
import { OAuthCallbackFailure, type OAuthService } from "../service/oauth.service.js";
import type { SessionService } from "../service/session.service.js";
import { parseUserAgent } from "../utils/user-agent.js";
import { AppError } from "../errorHandler/AppError.js";

const STATE_COOKIE = "oauth_state";
const STATE_MAX_AGE_SECONDS = 10 * 60;

function errorCode(error: unknown): string {
  if (error instanceof AppError) return error.code;
  return "oauth_failed";
}

export class OAuthController {
  constructor(
    private readonly oauthService: OAuthService,
    private readonly sessionService: SessionService,
  ) {}

  async start(
    request: FastifyRequest<{
      Params: { provider: string };
      Querystring: { success_redirect?: string; failure_redirect?: string };
    }>,
    reply: FastifyReply,
  ) {
    const secure = process.env["NODE_ENV"] === "production";
    try {
      const { url, state } = await this.oauthService.start(request.params.provider, {
        successRedirect: request.query.success_redirect,
        failureRedirect: request.query.failure_redirect,
      });
      reply.setCookie(STATE_COOKIE, state, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: STATE_MAX_AGE_SECONDS,
      });
      return reply.redirect(url);
    } catch (error) {
      let failureRedirect: string | undefined;
      try {
        failureRedirect = this.oauthService.validateRedirect(request.query.failure_redirect);
      } catch {
        failureRedirect = undefined;
      }
      return reply.redirect(this.oauthService.failureRedirect(errorCode(error), failureRedirect));
    }
  }

  async callback(
    request: FastifyRequest<{
      Params: { provider: string };
      Querystring: { code?: string; state?: string; error?: string };
    }>,
    reply: FastifyReply,
  ) {
    const fail = (code: string, override?: string) => {
      reply.clearCookie(STATE_COOKIE, { path: "/" });
      return reply.redirect(this.oauthService.failureRedirect(code, override));
    };

    if (request.query.error) {
      const failureRedirect = request.query.state
        ? await this.oauthService.failureRedirectForState(request.params.provider, {
            state: request.query.state,
            cookieState: request.cookies?.[STATE_COOKIE],
          })
        : undefined;
      return fail("oauth_denied", failureRedirect);
    }

    try {
      const result = await this.oauthService.resolveCallback(request.params.provider, {
        code: request.query.code,
        state: request.query.state,
        cookieState: request.cookies?.[STATE_COOKIE],
      });
      const user = result.user;
      const client = parseUserAgent(request.headers["user-agent"] ?? "");
      const session = await this.sessionService.createSession({
        userId: user.id,
        ipAddress: request.ip,
        device: client.device,
        browser: client.browser,
        operatingSystem: client.operatingSystem,
        location: "",
        remember: false,
      });
      const secure = process.env["NODE_ENV"] === "production";
      reply
        .setCookie("access_token", session.accessToken, {
          httpOnly: true,
          secure,
          sameSite: "lax",
          path: "/",
        })
        .setCookie("refresh_token", session.refreshToken, {
          httpOnly: true,
          secure,
          sameSite: "lax",
          path: "/auth",
        });
      reply.clearCookie(STATE_COOKIE, { path: "/" });
      return reply.redirect(this.oauthService.successRedirect(result.successRedirect));
    } catch (error) {
      if (error instanceof OAuthCallbackFailure) {
        return fail(errorCode(error.originalError), error.failureRedirect);
      }
      return fail(errorCode(error));
    }
  }
}
