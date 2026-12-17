import type { FastifyInstance } from "fastify";
import type { OAuthController } from "../controller/oauth.controller.js";

const providerParamsSchema = {
  type: "object",
  required: ["provider"],
  additionalProperties: false,
  properties: {
    provider: { type: "string", enum: ["google", "facebook"] },
  },
} as const;

export const oauthRoute = (
  app: FastifyInstance,
  controller: OAuthController,
  option: { prefix: string },
) => {
  app.register((router) => {
    router.get<{
      Params: { provider: string };
      Querystring: { success_redirect?: string; failure_redirect?: string };
    }>(
      "/auth/oauth/:provider/start",
      {
        schema: {
          params: providerParamsSchema,
          querystring: {
            type: "object",
            additionalProperties: false,
            properties: {
              success_redirect: { type: "string", maxLength: 2048 },
              failure_redirect: { type: "string", maxLength: 2048 },
            },
          },
        },
      },
      controller.start.bind(controller),
    );
    router.get<{
      Params: { provider: string };
      Querystring: { code?: string; state?: string; error?: string };
    }>(
      "/auth/oauth/:provider/callback",
      {
        schema: {
          params: providerParamsSchema,
          querystring: {
            type: "object",
            additionalProperties: false,
            properties: {
              code: { type: "string", maxLength: 2048 },
              state: { type: "string", maxLength: 256 },
              error: { type: "string", maxLength: 128 },
            },
          },
        },
      },
      controller.callback.bind(controller),
    );
  }, option);
};
