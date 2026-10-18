import {
    createCipheriv,
    createDecipheriv,
    randomBytes,
} from "node:crypto";

export class EncryptionService {
    private readonly key: Buffer;

    constructor() {
        const value = process.env["TOTP_ENCRYPTION_KEY"];

        if (!value) {
            throw new Error("TOTP_ENCRYPTION_KEY is missing");
        }

        this.key = Buffer.from(value, "base64");

        if (this.key.length !== 32) {
            throw new Error("TOTP_ENCRYPTION_KEY must be 32 bytes");
        }
    }

    encrypt(plaintext: string): string {
        const iv = randomBytes(12);
        const cipher = createCipheriv(
            "aes-256-gcm",
            this.key,
            iv,
        );

        const encrypted = Buffer.concat([
            cipher.update(plaintext, "utf8"),
            cipher.final(),
        ]);

        const tag = cipher.getAuthTag();

        return [
            iv.toString("base64"),
            tag.toString("base64"),
            encrypted.toString("base64"),
        ].join(":");
    }

    decrypt(value: string): string {
        const [ivValue, tagValue, encryptedValue] = value.split(":");

        if (!ivValue || !tagValue || !encryptedValue) {
            throw new Error("Invalid encrypted value");
        }

        const decipher = createDecipheriv(
            "aes-256-gcm",
            this.key,
            Buffer.from(ivValue, "base64"),
        );

        decipher.setAuthTag(Buffer.from(tagValue, "base64"));

        return Buffer.concat([
            decipher.update(Buffer.from(encryptedValue, "base64")),
            decipher.final(),
        ]).toString("utf8");
    }
}