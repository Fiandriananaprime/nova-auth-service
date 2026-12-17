import { describe, expect, it, vi } from "vitest";
import { UserService } from "../src/service/user.service.js";
import { SessionService } from "../src/service/session.service.js";

vi.mock("argon2", () => ({
    default: {
        hash: vi.fn().mockResolvedValue("hashed-value"),
        verify: vi.fn(),
    },
}));

describe("seller account activation", () => {
    it("promotes an active account and synchronizes the user profile role", async () => {
        const account = {
            id: "seller-id",
            firstName: "Jane",
            lastName: "Seller",
            email: "jane@example.test",
            phone: "+261340000000",
            role: "buyer",
            status: "active",
        };
        const repository = {
            findAccountById: vi.fn().mockResolvedValue(account),
            activateSeller: vi.fn().mockResolvedValue({ ...account, role: "seller" }),
        };
        const userClient = { activateSellerRole: vi.fn().mockResolvedValue(undefined) };
        const service = new UserService(
            repository as any,
            userClient as any,
            {} as any,
        );

        const result = await service.activateSeller("seller-id");

        expect(repository.activateSeller).toHaveBeenCalledWith("seller-id");
        expect(userClient.activateSellerRole).toHaveBeenCalledWith("seller-id");
        expect(result).toEqual({
            userId: "seller-id",
            firstName: "Jane",
            lastName: "Seller",
            email: "jane@example.test",
            phone: "+261340000000",
        });
    });

    it("retries user-profile synchronization for an already activated account", async () => {
        const account = {
            id: "seller-id",
            firstName: "Jane",
            lastName: "Seller",
            email: "jane@example.test",
            phone: "+261340000000",
            role: "seller",
            status: "active",
        };
        const repository = {
            findAccountById: vi.fn().mockResolvedValue(account),
            activateSeller: vi.fn(),
        };
        const userClient = { activateSellerRole: vi.fn().mockResolvedValue(undefined) };
        const service = new UserService(
            repository as any,
            userClient as any,
            {} as any,
        );

        await service.activateSeller("seller-id");

        expect(repository.activateSeller).not.toHaveBeenCalled();
        expect(userClient.activateSellerRole).toHaveBeenCalledWith("seller-id");
    });

    it("stores the authoritative account role in newly issued access-token sessions", async () => {
        const sessionRepository = {
            create: vi.fn().mockResolvedValue({ id: "session-id" }),
        };
        const accessTokenService = {
            create: vi.fn().mockResolvedValue({ accessToken: "token", expiresIn: 900 }),
        };
        const userRepository = {
            findById: vi.fn().mockResolvedValue({ role: "seller" }),
            updateLastLoginAt: vi.fn(),
        };
        const service = new SessionService(
            sessionRepository as any,
            accessTokenService as any,
            userRepository as any,
        );

        await service.createSession({
            userId: "seller-id",
            ipAddress: "",
            device: "",
            browser: "",
            operatingSystem: "",
            location: "",
            remember: false,
        });

        expect(accessTokenService.create).toHaveBeenCalledWith(expect.objectContaining({
            userId: "seller-id",
            sessionId: "session-id",
            role: "seller",
            purpose: "access",
        }));
    });
});
