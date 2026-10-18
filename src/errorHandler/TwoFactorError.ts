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