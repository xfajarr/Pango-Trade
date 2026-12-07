import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { SolanaSignInInput } from '@solana/wallet-standard-features';

export type AuthUser = {
  id: string;
  walletAddress: string;
  createdAt: string;
  lastLoginAt: string;
};

type UserRow = {
  id: string;
  wallet_address: string;
  created_at: Date | string;
  last_login_at: Date | string;
};

function toAuthUser(row: UserRow): AuthUser {
  const toIso = (value: Date | string) => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());
  return {
    id: row.id,
    walletAddress: row.wallet_address,
    createdAt: toIso(row.created_at),
    lastLoginAt: toIso(row.last_login_at),
  };
}

export function createAuthStore(pool: Pool) {
  async function allowRate(scope: string, limit: number): Promise<boolean> {
    const result = await pool.query(
      `INSERT INTO auth_rate_limits (scope, bucket, count)
       VALUES ($1, date_trunc('minute', now()), 1)
       ON CONFLICT (scope, bucket)
       DO UPDATE SET count = auth_rate_limits.count + 1
       WHERE auth_rate_limits.count < $2
       RETURNING count`,
      [scope, limit],
    );
    return result.rowCount === 1;
  }

  async function revokeSession(sessionHash: string | null, db: Pool | PoolClient = pool) {
    if (!sessionHash) return;
    await db.query('UPDATE auth_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL', [sessionHash]);
  }

  return {
    async allowAttempt(action: 'challenge' | 'verify', key: string): Promise<boolean> {
      if (!(await allowRate(`${action}:global`, 600))) return false;
      const scope = action === 'challenge' ? 'wallet' : 'attempt';
      return allowRate(`${action}:${scope}:${key}`, 10);
    },

    async saveChallenge(challenge: { id: string; input: SolanaSignInInput; expiresAt: Date }, browserHash: string): Promise<void> {
      await pool.query('INSERT INTO auth_challenges (id,browser_hash,input,expires_at) VALUES ($1,$2,$3,$4)', [
        challenge.id,
        browserHash,
        challenge.input,
        challenge.expiresAt,
      ]);
    },

    async findChallenge(id: string, browserHash: string): Promise<SolanaSignInInput | null> {
      const result = await pool.query<{ input: SolanaSignInInput }>(
        `SELECT input FROM auth_challenges
         WHERE id=$1 AND browser_hash=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp()`,
        [id, browserHash],
      );
      return result.rowCount === 1 ? result.rows[0].input : null;
    },

    async startSession(args: {
      challengeId: string;
      challengeHash: string;
      walletAddress: string;
      sessionHash: string;
      priorSessionHash: string | null;
    }): Promise<AuthUser | null> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const consumed = await client.query(
          `UPDATE auth_challenges
           SET consumed_at=clock_timestamp()
           WHERE id=$1 AND browser_hash=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp()
           RETURNING id`,
          [args.challengeId, args.challengeHash],
        );
        if (consumed.rowCount !== 1) {
          await client.query('ROLLBACK');
          return null;
        }
        const users = await client.query<UserRow>(
          `INSERT INTO users (id,wallet_address) VALUES ($1,$2)
           ON CONFLICT (wallet_address)
           DO UPDATE SET last_login_at=clock_timestamp()
           RETURNING id,wallet_address,created_at,last_login_at`,
          [randomUUID(), args.walletAddress],
        );
        await revokeSession(args.priorSessionHash, client);
        await client.query(
          "INSERT INTO auth_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '7 days')",
          [args.sessionHash, users.rows[0].id],
        );
        const user = toAuthUser(users.rows[0]);
        await client.query('COMMIT');
        return user;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async findUser(sessionHash: string): Promise<AuthUser | null> {
      const result = await pool.query<UserRow>(
        `SELECT u.id,u.wallet_address,u.created_at,u.last_login_at
         FROM auth_sessions s
         JOIN users u ON u.id=s.user_id
         WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()`,
        [sessionHash],
      );
      return result.rowCount === 1 ? toAuthUser(result.rows[0]) : null;
    },

    revokeSession,
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;

export async function pruneExpiredAuth(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM auth_rate_limits WHERE bucket < now() - interval '5 minutes'");
  await pool.query('DELETE FROM auth_challenges WHERE expires_at <= now()');
  await pool.query("DELETE FROM auth_sessions WHERE expires_at <= now() OR revoked_at < now() - interval '7 days'");
}
