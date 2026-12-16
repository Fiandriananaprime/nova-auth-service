export const codeRequest = {
    type: "object",
    required: ["code"],
    properties: { code: { type: "string", pattern: "^[0-9]{6}$" } },
    additionalProperties: false,
} as const;

export const profileVerifyRequest = {
    type: "object",
    required: ["code", "channel"],
    properties: {
        code: { type: "string", pattern: "^[0-9]{6}$" },
        channel: { type: "string", enum: ["email", "phone"] },
    },
    additionalProperties: false,
} as const;

export const profileUpdateRequest = {
    type: "object",
    minProperties: 1,
    properties: {
        firstName: { type: "string", minLength: 1, maxLength: 100 },
        lastName: { type: "string", minLength: 1, maxLength: 100 },
        email: { type: "string", format: "email" },
        phone: { type: "string", minLength: 6, maxLength: 30 },
        password: { type: "string", minLength: 8, maxLength: 100 },
    },
    additionalProperties: false,
} as const;
