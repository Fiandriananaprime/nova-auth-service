import { TwoFactorAlreadyEnabledError } from "../errorHandler/TwoFactorError.js";
import type { TwoFactorRepository } from "../repository/twoFactor.repository.js";
import type { UserRepository } from "../repository/user.repository.js";
import { UserNotFoundError } from "../errorHandler/UserError.js";

import { generateSecret, generateURI} from "otplib";
import { toDataURL } from "qrcode";

export class TwoFactorService {
    private readonly twoFactorRepository: TwoFactorRepository;
    private readonly userRepository: UserRepository;

    constructor(twoFactorRepository: TwoFactorRepository, userRepository: UserRepository) {
        this.twoFactorRepository = twoFactorRepository;
        this.userRepository = userRepository;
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

        await this.twoFactorRepository.create(userId, secret);

        return {
            secret,
            otpauthUrl,
            qrCode,
        }
    }
}