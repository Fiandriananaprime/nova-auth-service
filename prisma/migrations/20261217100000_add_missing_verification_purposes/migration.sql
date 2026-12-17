-- Keep the PostgreSQL enum in sync with the verification purposes used by Auth.
ALTER TYPE "verification_purpose" ADD VALUE IF NOT EXISTS 'reset_password';
ALTER TYPE "verification_purpose" ADD VALUE IF NOT EXISTS 'phone_change';
ALTER TYPE "verification_purpose" ADD VALUE IF NOT EXISTS 'sudo';
