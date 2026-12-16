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
        enabled: true,
        secret: "encrypted-secret",
      }),
    } as any,
    {} as any,
  );

  it("passes a six-digit numeric code to the TOTP verifier", async () => {
    verifyMock.mockResolvedValue(true);
    vi.spyOn(EncryptionService.prototype, "decrypt").mockReturnValue("decrypted-secret");

    await expect(createService().verifyTotpCode("user-1", "123456")).resolves.toBeUndefined();

    expect(verifyMock).toHaveBeenCalledWith({
      secret: "decrypted-secret",
      token: "123456",
    });
  });

  it("rejects a code that is not exactly six numeric digits", async () => {
    await expect(createService().verifyTotpCode("user-1", "12A456"))
      .rejects.toBeInstanceOf(InvalidTwoFactorCodeError);
    expect(verifyMock).not.toHaveBeenCalled();
  });
});
