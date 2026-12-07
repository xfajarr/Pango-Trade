import { customType, index, jsonb, pgTable, text, timestamp, uuid, foreignKey, integer, primaryKey } from 'drizzle-orm/pg-core';
import type { SolanaSignInInput } from '@solana/wallet-standard-features';

const timestampTz = (name: string) => timestamp(name, { withTimezone: true });
const caseSensitiveText = customType<{ data: string }>({ dataType: () => 'text COLLATE "C"' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  walletAddress: caseSensitiveText('wallet_address').notNull().unique('users_wallet_address_key'),
  createdAt: timestampTz('created_at').notNull().defaultNow(),
  lastLoginAt: timestampTz('last_login_at').notNull().defaultNow(),
});

export const authChallenges = pgTable(
  'auth_challenges',
  {
    id: uuid('id').primaryKey(),
    browserHash: text('browser_hash').notNull(),
    input: jsonb('input').$type<SolanaSignInInput>().notNull(),
    expiresAt: timestampTz('expires_at').notNull(),
    consumedAt: timestampTz('consumed_at'),
  },
  (table) => [index('auth_challenges_expiry_idx').on(table.expiresAt)],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id').notNull(),
    expiresAt: timestampTz('expires_at').notNull(),
    revokedAt: timestampTz('revoked_at'),
  },
  (table) => [
    foreignKey({ name: 'auth_sessions_user_id_fkey', columns: [table.userId], foreignColumns: [users.id] }),
    index('auth_sessions_expiry_idx').on(table.expiresAt),
  ],
);

export const authRateLimits = pgTable(
  'auth_rate_limits',
  {
    scope: text('scope').notNull(),
    bucket: timestampTz('bucket').notNull(),
    count: integer('count').notNull(),
  },
  (table) => [
    primaryKey({ name: 'auth_rate_limits_pkey', columns: [table.scope, table.bucket] }),
    index('auth_rate_limits_bucket_idx').on(table.bucket),
  ],
);
