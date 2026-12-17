import { internalServiceAuth } from "./middleware/internalServiceAuth.js";
import fastify from "fastify";
import {
  registerHealth,
  registerReady,
  registerVersion,
  registerMetrics,
} from "@Fiandriananaprime/service-core";

import { routes } from "./route.js"
import { AppError, UpstreamServiceError } from "./errorHandler/AppError.js";
import { prisma } from "./database/prisma.js";


import { registerCookie } from "./plugins/cookies.js";
import { setupRabbitMQ } from "./config/rabbitMq.js";

await setupRabbitMQ();



export const app = fastify({ logger: true });

app.addHook("onRequest", internalServiceAuth);

registerHealth(app);

registerReady(app, {
  database: async () => {
    await prisma.$queryRaw`SELECT 1`;
  }
})

registerVersion(app, {
  service: "auth service",
  version: process.env["SERVICE_VERSION"] ?? "unknown",
  commit: process.env["GIT_COMMIT"] ?? "unknown"
});

registerMetrics(app);

await registerCookie(app)


routes(app)

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);

   if (
    typeof error === "object" &&
    error !== null &&
    "validation" in error
  ) {
    return reply.status(400).send({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
        details: error.validation,
      },
    });
  }
  
  if (
    error instanceof AppError ||
    (typeof error === "object" &&
      error !== null &&
      typeof (error as { code?: unknown }).code === "string" &&
      typeof (error as { statusCode?: unknown }).statusCode === "number")
  ) {
    const appError = error as AppError;
    const details =
      appError instanceof UpstreamServiceError ? appError.details : undefined;
    return reply.status(appError.statusCode).send({
      error: {
        code: appError.code,
        message: appError.message,
        ...(details === undefined ? {} : { details }),
      },
    });
  }

  return reply.status(500).send({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: error instanceof Error ? error.message : "Internal server error",
    },
  });
});
