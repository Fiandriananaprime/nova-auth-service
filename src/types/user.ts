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
