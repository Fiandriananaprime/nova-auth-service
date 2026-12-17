export const createAdminInvitationSchema = {
  body: {
    type: "object",
    required: ["firstName", "lastName", "email", "adminRole"],
    properties: {
      firstName: { type: "string", minLength: 1, maxLength: 100 },
      lastName: { type: "string", minLength: 1, maxLength: 100 },
      email: { type: "string", format: "email", maxLength: 255 },
      adminRole: { type: "string", enum: ["admin", "moderator", "delivery"] },
    },
    additionalProperties: false,
  },
} as const;

export const adminAccountListSchema = {
  querystring: {
    type: "object",
    properties: {
      search: { type: "string", maxLength: 100 },
      adminRole: { type: "string", enum: ["super_admin", "admin", "moderator", "delivery"] },
      status: { type: "string", enum: ["active", "suspended"] },
      page: { type: "string", pattern: "^[1-9][0-9]*$" },
      limit: { type: "string", pattern: "^[1-9][0-9]*$" },
    },
    additionalProperties: false,
  },
} as const;

export const adminAccountIdSchema = {
  params: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string", format: "uuid" } },
  },
} as const;

export const adminAccountStatusSchema = {
  ...adminAccountIdSchema,
  body: {
    type: "object",
    required: ["status"],
    properties: { status: { type: "string", enum: ["active", "suspended"] } },
    additionalProperties: false,
  },
} as const;
