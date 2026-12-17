import { prisma } from "../database/prisma.js";
import { Prisma } from "../generated/prisma/index.js";

export type OAuthProvider = "google" | "facebook";

export type OAuthAccountRecord = {
  id: string;
  userId: string;
  provider: string;
  providerAccountId: string;
  email: string | null;
};

export type OAuthUserCreateInput = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  passwordHash: string;
  emailVerified: boolean;
};

export class OAuthAccountRepository {
  async findByProviderAccount(
    provider: OAuthProvider,
    providerAccountId: string,
  ): Promise<OAuthAccountRecord | null> {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        userId: string;
        provider: string;
        providerAccountId: string;
        email: string | null;
      }>
    >(Prisma.sql`
      SELECT id, user_id::text AS "userId", provider,
             provider_account_id AS "providerAccountId", email
      FROM oauth_accounts
      WHERE provider = ${provider} AND provider_account_id = ${providerAccountId}
      LIMIT 1
    `);
    return rows[0] ?? null;
  }

  async link(
    userId: string,
    provider: OAuthProvider,
    providerAccountId: string,
    email: string | null,
  ): Promise<void> {
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO oauth_accounts (user_id, provider, provider_account_id, email)
      VALUES (${userId}::uuid, ${provider}, ${providerAccountId}, ${email})
    `);
  }

  async createUserWithOAuthAccount(
    input: OAuthUserCreateInput,
    provider: OAuthProvider,
    providerAccountId: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id: input.id,
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          phone: null,
          password: input.passwordHash,
          role: "buyer",
          emailVerified: input.emailVerified,
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          adminRole: true,
          emailVerified: true,
          phoneVerified: true,
          createdAt: true,
        },
      });
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO oauth_accounts (user_id, provider, provider_account_id, email)
        VALUES (${input.id}::uuid, ${provider}, ${providerAccountId}, ${input.email})
      `);
      return user;
    });
  }
}
