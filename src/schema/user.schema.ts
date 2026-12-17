export const createUserSchema = {
  type: "object",

  required: ["firstName", "lastName", "password"],

  properties: {
    firstName: {
      type: "string",
      minLength: 1,
      maxLength: 100,
    },

    lastName: {
      type: "string",
      minLength: 1,
      maxLength: 100,
    },

    email: {
      type: "string",
      format: "email",
    },

    phone: {
      type: "string",
      minLength: 1,
    },

    password: {
      type: "string",
      minLength: 8,
      maxLength: 100,
    },
  },

  oneOf: [
    { required: ["email"] },
    { required: ["phone"] },
  ],

  additionalProperties: false,
} as const;

export const requestLogin = {
  type: "object",
  required: ["identifier", "password"],
  properties: {
    identifier: { type: "string", minLength: 1 },
    password: { type: "string", minLength: 1 },
    remember: { type: "boolean" },
  },
  additionalProperties: false,
} as const;

export const requestVerify = {
  type:"object",
  required: ["code"],
  properties:{
    code:{type:"string", minLength: 6, maxLength: 6, pattern: "^[0-9]{6}$"},
  },
  additionalProperties: false
} as const

export const requestForgotPassword = {
  type: "object",
  required: ["identifier"],
  properties: {
    identifier: { type: "string", minLength: 1 },
    method: { type: "string", enum: ["email", "phone", "totp", "recovery_code"] },
  },
  additionalProperties: false,
} as const;

export const requestSudoMethod = {
  type: "object",
  required: ["method"],
  properties: {
    method: { type: "string", enum: ["email", "phone", "totp", "recovery_code"] },
  },
  additionalProperties: false,
} as const;

export const requestSudoVerify = {
  type: "object",
  required: ["method", "code"],
  properties: {
    method: { type: "string", enum: ["email", "phone", "totp", "recovery_code"] },
    code: { type: "string", minLength: 6, maxLength: 8, pattern: "^[0-9]{6}([0-9]{2})?$" },
  },
  additionalProperties: false,
} as const;

export const requestPasswordReset = {
  type: "object",
  required: ["newPassword", "code", "channel"],
  properties: {
    newPassword: { type: "string", minLength: 8, maxLength: 100 },
    code: { type: "string", minLength: 6, maxLength: 8, pattern: "^[0-9]{6}([0-9]{2})?$" },
    channel: { type: "string", enum: ["email", "phone", "totp", "recovery_code"] },
  },
  additionalProperties: false,
} as const;

export const acceptAdminInvitationSchema = {
  type: "object",
  required: ["email", "code", "newPassword"],
  properties: {
    email: { type: "string", format: "email", maxLength: 255 },
    code: { type: "string", minLength: 6, maxLength: 6, pattern: "^[0-9]{6}$" },
    newPassword: { type: "string", minLength: 8, maxLength: 100 },
  },
  additionalProperties: false,
} as const;
