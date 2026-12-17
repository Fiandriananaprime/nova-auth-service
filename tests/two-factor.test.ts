import { afterEach, describe, expect, it, vi } from "vitest";
import { TwoFactorService } from "../src/service/twoFactor.service.js";
import { InvalidTwoFactorCodeError } from "../src/errorHandler/TwoFactorError.js";
import { EncryptionService } from "../src/utils/EncryptionService.js";

const { verifyMock } = vi.hoisted(() => ({ verifyMock: vi.fn() }));

vi.mock("otplib", () => ({
  generateSecret: vi.fn(),
  generateURI: vi.fn(),
  verify: verifyMock,
}));

describe("TOTP verification", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    verifyMock.mockReset();
  });

  const createService = () => new TwoFactorService(
    {
      findByUserId: vi.fn().mockResolvedValue({
        userId: "user-1",
        enabled: true,
        secretEncrypted: "iv:tag:ciphertext",
        createdAt: new Date(),
      }),
    } as any,
    {} as any,
  );

  it("decrypts the persisted secretEncrypted value before TOTP verification", async () => {
    verifyMock.mockResolvedValue(true);
    const decrypt = vi.spyOn(EncryptionService.prototype, "decrypt").mockReturnValue("decrypted-secret");

    await expect(createService().verifyTotpCode("user-1", "123456")).resolves.toBeUndefined();

    expect(decrypt).toHaveBeenCalledWith("iv:tag:ciphertext");
    expect(verifyMock).toHaveBeenCalledWith({ secret: "decrypted-secret", token: "123456" });
  });

  it("rejects a code that is not exactly six numeric digits", async () => {
    await expect(createService().verifyTotpCode("user-1", "12A456"))
      .rejects.toBeInstanceOf(InvalidTwoFactorCodeError);
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it("rejects enabled settings without an encrypted secret", async () => {
    const service = new TwoFactorService(
      { findByUserId: vi.fn().mockResolvedValue({ enabled: true, secretEncrypted: null }) } as any,
      {} as any,
    );
    await expect(service.verifyTotpCode("user-1", "123456")).rejects.toBeDefined();
    expect(verifyMock).not.toHaveBeenCalled();
  });
});
