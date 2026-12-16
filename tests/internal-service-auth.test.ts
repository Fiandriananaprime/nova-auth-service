import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { internalServiceAuth } from "../src/middleware/internalServiceAuth.js";

const previousToken = process.env["INTERNAL_SERVICE_TOKEN"];
const validToken = "local-test-internal-service-token-with-more-than-32-bytes";

afterEach(() => {
  if (previousToken === undefined) delete process.env["INTERNAL_SERVICE_TOKEN"];
  else process.env["INTERNAL_SERVICE_TOKEN"] = previousToken;
});

async function buildApp() {
  const app = Fastify();
  app.addHook("onRequest", internalServiceAuth);
  app.get("/resource", async () => ({ ok: true }));
  app.get("/health", async () => ({ status: "ok" }));
  return app;
}

describe("Gateway service authentication", () => {
  it("rejects requests without the internal token", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = validToken;
    const app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/resource" });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("rejects a forged internal token", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = validToken;
    const app = await buildApp();
    const response = await app.inject({
      method: "GET",
      url: "/resource",
      headers: { "x-internal-service-token": "attacker-token" },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("accepts the configured Gateway token", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = validToken;
    const app = await buildApp();
    const response = await app.inject({
      method: "GET",
      url: "/resource",
      headers: { "x-internal-service-token": validToken },
    });
    expect(response.statusCode).toBe(200);
    await app.close();
  });

  it("keeps health probes available without the internal token", async () => {
    delete process.env["INTERNAL_SERVICE_TOKEN"];
    const app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    await app.close();
  });
});
