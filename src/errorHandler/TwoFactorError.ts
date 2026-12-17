import { AppError } from "./AppError.js";

export class TwoFactorAlreadyEnabledError extends AppError {
    constructor() {
        super(
            "TWO_FACTOR_ALREADY_ENABLED",
            400,
            "Two-factor authentication is already enabled for this user",
        );
    }
}

export class TwoFactorSetupExpiredError extends AppError {
    constructor() {
        super(
            "TWO_FACTOR_SETUP_EXPIRED",
            400,
            "Two-factor authentication setup has expired. Please request a new setup.",
        );
    }
}

export class InvalidTwoFactorCodeError extends AppError {
    constructor(code:number) {
        super(
            "INVALID_TWO_FACTOR_CODE",
            code || 400,
            "The provided two-factor authentication code is invalid.",
        );
    }
}