import { InvalidTwoFactorCodeError, TwoFactorAlreadyEnabledError, TwoFactorSetupExpiredError } from "../errorHandler/TwoFactorError.js";
import type { TwoFactorRepository } from "../repository/twoFactor.repository.js";
import type { UserRepository } from "../repository/user.repository.js";
import { UserNotFoundError } from "../errorHandler/UserError.js";

import { generateSecret, generateURI, verify} from "otplib";
import { toDataURL } from "qrcode";
import { EncryptionService } from "../utils/EncryptionService.js";
import { randomInt } from "crypto";
import argon2 from "argon2";

const EXPIRATION_TIME = 10 * 60 * 1000;
export class TwoFactorService {
    private readonly twoFactorRepository: TwoFactorRepository;
    private readonly userRepository: UserRepository;
    private readonly encryptionService: EncryptionService;

    constructor(twoFactorRepository: TwoFactorRepository, userRepository: UserRepository) {
        this.twoFactorRepository = twoFactorRepository;
        this.userRepository = userRepository;
        this.encryptionService = new EncryptionService();
    }

    private generateRecoveryCodes(count = 8): string[] {
        return Array.from(
            { length: count },
            () => randomInt(0, 100_000_000)
                .toString()
                .padStart(8, "0"),
        );
    }
    async createTwoFactorSettings(userId: string) {
        const setting = await this.twoFactorRepository.findByUserId(userId);
        if(setting?.enabled) throw new TwoFactorAlreadyEnabledError();

        const user = await this.userRepository.findById(userId);
        if(!user) throw new UserNotFoundError();
        const label = user.email ?? user.phone;
        if(!label) throw new UserNotFoundError();
        const secret = generateSecret();

        const otpauthUrl = generateURI({
            issuer: "NovaMarket",
            label,
            secret,
        })

        const qrCode = await toDataURL(otpauthUrl);

        await this.twoFactorRepository.create(userId, this.encryptionService.encrypt(secret));

        return {
            secret,
            otpauthUrl,
            qrCode,
        }
    }

    async verifyTwoFactorCode(userId: string, code: string) {
        const setting = await this.twoFactorRepository.findByUserId(userId);
        if(!setting) throw new UserNotFoundError();
        if(setting.enabled) throw new TwoFactorAlreadyEnabledError();
        const expiresAt = setting.createdAt.getTime() + EXPIRATION_TIME;

        if (Date.now() >= expiresAt) throw new TwoFactorSetupExpiredError();
    
        if (!/^\d{6}$/.test(code)) throw new InvalidTwoFactorCodeError(400);
        const encryptedSecret = setting.secretEncrypted;
        if (!encryptedSecret) throw new TwoFactorSetupExpiredError();
        const decryptedSecret = this.encryptionService.decrypt(encryptedSecret);
        const isValid = await verify({secret:decryptedSecret, token:code});
        if(!isValid) throw new InvalidTwoFactorCodeError(401);

        const recoveryCodes = this.generateRecoveryCodes();

        await this.twoFactorRepository.createMany(
            userId,
            await Promise.all(
                recoveryCodes.map(async (code) => ({
                    codeHash: await argon2.hash(code),
                })),
            ),
        );

        await this.twoFactorRepository.update(userId, encryptedSecret, true);

        return {
            recoveryCodes
        };
    }

    async disableTwoFactor(userId: string) {
        const setting = await this.twoFactorRepository.findByUserId(userId);
        if(!setting) throw new UserNotFoundError();
        if(!setting.enabled) throw new TwoFactorSetupExpiredError();
        if (!setting.secretEncrypted) throw new TwoFactorSetupExpiredError();
        await this.twoFactorRepository.update(userId, setting.secretEncrypted, false);
    }

    async regenerateRecoveryCodes(userId: string) {
        const setting = await this.twoFactorRepository.findByUserId(userId);
        if(!setting) throw new UserNotFoundError();
        if(!setting.enabled) throw new TwoFactorSetupExpiredError();
        const recoveryCodes = this.generateRecoveryCodes();
        await this.twoFactorRepository.deleteRecoveryCodes(userId);
        await this.twoFactorRepository.createMany(
            userId,
            await Promise.all(
                recoveryCodes.map(async (code) => ({
                    codeHash: await argon2.hash(code),
                })),
            ),
        );
        return { recoveryCodes };
    }

    async useRecoveryCode(userId: string, code: string) {
        const setting = await this.twoFactorRepository.findByUserId(userId);
        if(!setting) throw new UserNotFoundError();
        if(!setting.enabled) throw new TwoFactorSetupExpiredError();
        const recoveryCodes = await this.twoFactorRepository.findRecoveryCodes(userId);
        let matchingCode: (typeof recoveryCodes)[number] | undefined;
        for (const recoveryCode of recoveryCodes) {
            if (await argon2.verify(recoveryCode.codeHash, code)) {
                matchingCode = recoveryCode;
                break;
            }
        }
        if(!matchingCode) throw new InvalidTwoFactorCodeError(401);
        await this.twoFactorRepository.deleteRecoveryCode(matchingCode.id);
    }

    async verifyTotpCode(userId: string, code: string) {
        const setting = await this.twoFactorRepository.findByUserId(userId);
        if (!setting?.enabled) throw new TwoFactorSetupExpiredError();
        if (!/^\d{6}$/.test(code)) throw new InvalidTwoFactorCodeError(400);
        if (!setting.secretEncrypted) throw new TwoFactorSetupExpiredError();
        const secret = this.encryptionService.decrypt(setting.secretEncrypted);
        if (!(await verify({ secret, token: code }))) throw new InvalidTwoFactorCodeError(401);
    }
}
