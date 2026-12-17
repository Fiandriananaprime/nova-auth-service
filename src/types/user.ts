import type { UserRole,UserStatus,AdminRole } from "@Fiandriananaprime/nova_api_type";

export type RegisterRequest =
  | {
      firstName: string;
      lastName: string;
      email: string;
      phone?: never;
      password: string;
    }
  | {
      firstName: string;
      lastName: string;
      email?: never;
      phone: string;
      password: string;
    };

export type CreateUserDto = {
  id: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  adminRole?: AdminRole;
  email: string | null;
  phone: string | null;
  password: string;
};

export type AuthMe = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  adminRole: AdminRole | null;
  emailVerified: boolean;
  phoneVerified: boolean;
};

export type AdminAccountRole = "super_admin" | "admin" | "moderator" | "delivery";
export type AdminAccountStatus = "active" | "suspended";
export type InvitableAdminRole = Exclude<AdminAccountRole, "super_admin">;

export type CreateAdminInvitation = {
  firstName: string;
  lastName: string;
  email: string;
  adminRole: InvitableAdminRole;
  creatorId: string;
  creatorRole: "admin" | "super_admin";
};
