ALTER TYPE "verification_purpose" ADD VALUE 'admin_invitation';

ALTER TABLE "verification_codes"
    ADD COLUMN "attempt_count" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "verification_codes_attempt_count_check"
        CHECK ("attempt_count" BETWEEN 0 AND 5);
