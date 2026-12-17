/*
  Warnings:

  - You are about to drop the column `avatar_url` on the `users` table. All the data in the column will be lost.
  - You are about to alter the column `first_name` on the `users` table. The data in that column could be lost. The data in that column will be cast from `Text` to `VarChar(100)`.
  - You are about to alter the column `last_name` on the `users` table. The data in that column could be lost. The data in that column will be cast from `Text` to `VarChar(100)`.
  - Made the column `last_login_at` on table `users` required. This step will fail if there are existing NULL values in that column.
  - Made the column `user_id` on table `verification_codes` required. This step will fail if there are existing NULL values in that column.
  - Made the column `destination` on table `verification_codes` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "users" DROP COLUMN "avatar_url",
ALTER COLUMN "first_name" SET DATA TYPE VARCHAR(100),
ALTER COLUMN "last_name" SET DATA TYPE VARCHAR(100),
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "last_login_at" SET NOT NULL,
ALTER COLUMN "last_login_at" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "pending_email" SET DATA TYPE TEXT,
ALTER COLUMN "pending_phone" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "verification_codes" ALTER COLUMN "user_id" SET NOT NULL,
ALTER COLUMN "destination" SET NOT NULL;

-- RenameIndex
ALTER INDEX "idx_users_last_login_at" RENAME TO "users_last_login_at_idx";

-- RenameIndex
ALTER INDEX "idx_users_role_status" RENAME TO "users_role_status_idx";
