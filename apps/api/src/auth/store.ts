import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import type { SolanaSignInInput } from '@solana/wallet-standard-features';
import type { Db } from '../db/client.js';
import { authChallenges, authRateLimits, authSessions, users } from '../db/schema.js';
import { SESSION_TTL_SECONDS } from './siws.js';

export type AuthUser = {
  id: string;
  walletAddress: string;
  createdAt: string;
  lastLoginAt: string;
};

function toAuthUser(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    walletAddress: row.walletAddress,
    createdAt: row.createdAt.toISOString(),
    lastLoginAt: row.lastLoginAt.toISOString(),
  };
}

const pendingChallenge = (id: string, browserHash: string) =>
  and(
    eq(authChallenges.id, id),
    eq(authChallenges.browserHash, browserHash),
    isNull(authChallenges.consumedAt),
    gt(authChallenges.expiresAt, sql`clock_timestamp()`),
  );

export function createAuthStore(db: Db) {
  async function allowRate(scope: string, limit: number): Promise<boolean> {
    const rows = await db
      .insert(authRateLimits)
      .values({ scope, bucket: sql`date_trunc('minute', now())`, count: 1 })
      .onConflictDoUpdate({
        target: [authRateLimits.scope, authRateLimits.bucket],
        set: { count: sql`${authRateLimits.count} + 1` },
        setWhere: lt(authRateLimits.count, limit),
      })
      .returning({ count: authRateLimits.count });
    return rows.length === 1;
  }

  async function revokeSession(sessionHash: string | null, client: Pick<Db, 'update'> = db) {
    if (!sessionHash) return;
    await client
      .update(authSessions)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(authSessions.tokenHash, sessionHash), isNull(authSessions.revokedAt)));
  }

  return {
    async allowAttempt(action: 'challenge' | 'verify', key: string): Promise<boolean> {
      if (!(await allowRate(`${action}:global`, 600))) return false;
      const scope = action === 'challenge' ? 'wallet' : 'attempt';
      return allowRate(`${action}:${scope}:${key}`, 10);
    },

    async saveChallenge(challenge: { id: string; input: SolanaSignInInput; expiresAt: Date }, browserHash: string): Promise<void> {
      await db.insert(authChallenges).values({ ...challenge, browserHash });
    },

    async findChallenge(id: string, browserHash: string): Promise<SolanaSignInInput | null> {
      const rows = await db
        .select({ input: authChallenges.input })
        .from(authChallenges)
        .where(pendingChallenge(id, browserHash));
      return rows.length === 1 ? rows[0].input : null;
    },

    async startSession(args: {
      challengeId: string;
      challengeHash: string;
      walletAddress: string;
      sessionHash: string;
      priorSessionHash: string | null;
    }): Promise<AuthUser | null> {
      return db.transaction(async (tx) => {
        const [consumed] = await tx
          .update(authChallenges)
          .set({ consumedAt: sql`clock_timestamp()` })
          .where(pendingChallenge(args.challengeId, args.challengeHash))
          .returning({ id: authChallenges.id });
        if (!consumed) return null;
        const [user] = await tx
          .insert(users)
          .values({ id: randomUUID(), walletAddress: args.walletAddress })
          .onConflictDoUpdate({ target: users.walletAddress, set: { lastLoginAt: sql`clock_timestamp()` } })
          .returning();
        await revokeSession(args.priorSessionHash, tx);
        await tx.insert(authSessions).values({
          tokenHash: args.sessionHash,
          userId: user.id,
          expiresAt: sql`now() + ${SESSION_TTL_SECONDS} * interval '1 second'`,
        });
        return toAuthUser(user);
      });
    },

    async findUser(sessionHash: string): Promise<AuthUser | null> {
      const rows = await db
        .select({
          id: users.id,
          walletAddress: users.walletAddress,
          createdAt: users.createdAt,
          lastLoginAt: users.lastLoginAt,
        })
        .from(authSessions)
        .innerJoin(users, eq(users.id, authSessions.userId))
        .where(
          and(
            eq(authSessions.tokenHash, sessionHash),
            isNull(authSessions.revokedAt),
            gt(authSessions.expiresAt, sql`now()`),
          ),
        );
      return rows.length === 1 ? toAuthUser(rows[0]) : null;
    },

    revokeSession,
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;

export async function pruneExpiredAuth(db: Db): Promise<void> {
  await db.delete(authRateLimits).where(lt(authRateLimits.bucket, sql`now() - interval '5 minutes'`));
  await db.delete(authChallenges).where(sql`${authChallenges.expiresAt} <= now()`);
  await db
    .delete(authSessions)
    .where(or(sql`${authSessions.expiresAt} <= now()`, lt(authSessions.revokedAt, sql`now() - interval '7 days'`)));
}
