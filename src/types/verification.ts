export type CreateVerificationCode = {
  userId: string;
  channel: VerificationChannel;
  purpose: VerificationPurpose;
  destination: string;
  codeHash: string;
  expiresAt: Date;
  consumedAt?: Date;
};

export enum VerificationChannel {
  email = "email",
  phone = "phone",
}

export type Channel = "email" | "phone" | "totp" | "recovery_code";

export enum VerificationPurpose {
  email_verification = "email_verification",
  phone_verification = "phone_verification",
  two_factor = "two_factor",
  reset_password = "reset_password",
  email_change = "email_change",
  phone_change = "phone_change",
  sudo = "sudo",
  admin_invitation = "admin_invitation",
}
