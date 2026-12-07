import { serve } from '@hono/node-server';
import pg from 'pg';
import { createApp, normalizeAuthChainId, normalizeAuthOrigin } from './app.js';

const databaseUrl = process.env.DATABASE_URL?.trim();
const authOrigin = process.env.AUTH_ORIGIN?.trim();
const authChainId = process.env.AUTH_CHAIN_ID?.trim();
const authConfigured = Boolean(databaseUrl || authOrigin || authChainId);
let auth: { pool: pg.Pool; origin: string; chainId: string } | undefined;

if (authConfigured) {
  if (!databaseUrl || !authOrigin) {
    throw new Error('DATABASE_URL and AUTH_ORIGIN must be configured together');
  }
  auth = {
    pool: new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000, statement_timeout: 5_000 }),
    origin: normalizeAuthOrigin(authOrigin),
    chainId: normalizeAuthChainId(authChainId),
  };
  auth.pool.on('error', () => console.error('Idle database connection failed'));
}

const app = createApp(auth);

if (auth) {
  const maintenance = setInterval(() => {
    void (async () => {
      await auth.pool.query("DELETE FROM auth_rate_limits WHERE bucket < now() - interval '5 minutes'");
      await auth.pool.query('DELETE FROM auth_challenges WHERE expires_at <= now()');
      await auth.pool.query("DELETE FROM auth_sessions WHERE expires_at <= now() OR revoked_at < now() - interval '7 days'");
    })().catch(() => console.error('Auth maintenance failed'));
  }, 60 * 60 * 1000);
  maintenance.unref();
}

const port = Number(process.env.PORT ?? '3001');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, ({ port }) => {
  console.log(`Pango API listening on port ${port}`);
});
