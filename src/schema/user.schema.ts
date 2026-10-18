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