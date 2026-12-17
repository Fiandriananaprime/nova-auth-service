import argon2 from "argon2";
import { describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/service/auth.service.js";
import { InMemoryLoginAttemptService } from "../src/service/loginAttempt.service.js";

async function setup() {
  const password = await argon2.hash("StrongPassword1!");
  const user = {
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
    password,
  };
  const userRepository = {
    findByEmail: vi.fn(async (email: string) => (email === "jane@example.com" ? user : null)),
    findByPhone: vi.fn(async () => null),
  };
  const attempts = new InMemoryLoginAttemptService(3, 60_000);
  const service = new AuthService(
    userRepository as any,
    {} as any,
    {} as any,
    undefined,
    attempts,
  );
  return { service, userRepository, attempts, user };
}

describe("AuthService login rate limiting", () => {
  it("blocks an identifier after repeated wrong passwords even for unknown accounts", async () => {
    const { service, userRepository } = await setup();
    for (let index = 0; index < 2; index += 1) {
      await expect(service.login({ identifier: "jane@example.com", password: "WrongPassword1!" }))
        .rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    }

    await expect(service.login({ identifier: "  JANE@example.com ", password: "StrongPassword1!" }))
      .resolves.toMatchObject({ id: "user-1" });
    expect(userRepository.findByEmail).toHaveBeenLastCalledWith("jane@example.com");

    for (let index = 0; index < 3; index += 1) {
      await expect(service.login({ identifier: "jane@example.com", password: "WrongPassword1!" }))
        .rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    }
    await expect(service.login({ identifier: "jane@example.com", password: "StrongPassword1!" }))
      .rejects.toMatchObject({ code: "LOGIN_RATE_LIMITED", statusCode: 429 });
    expect(userRepository.findByEmail).toHaveBeenCalledTimes(6);

    for (let index = 0; index < 3; index += 1) {
      await expect(service.login({ identifier: "unknown@example.com", password: "WrongPassword1!" }))
        .rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    }
    await expect(service.login({ identifier: "unknown@example.com", password: "WrongPassword1!" }))
      .rejects.toMatchObject({ code: "LOGIN_RATE_LIMITED" });
  });

  it("clears failures after a successful login", async () => {
    const { service, attempts } = await setup();
    await attempts.recordFailure("jane@example.com");
    await attempts.recordFailure("jane@example.com");
    await service.login({ identifier: "jane@example.com", password: "StrongPassword1!" });
    await attempts.assertAllowed("jane@example.com");
    await expect(service.login({ identifier: "jane@example.com", password: "WrongPassword1!" }))
      .rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(service.login({ identifier: "jane@example.com", password: "StrongPassword1!" }))
      .resolves.toMatchObject({ id: "user-1" });
  });
});
