import { serve } from '@hono/node-server';
import pg from 'pg';
import { createApp } from './app.js';
import { normalizeAuthChainId, normalizeAuthOrigin } from './auth/config.js';
import { pruneExpiredAuth } from './auth/store.js';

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
    void pruneExpiredAuth(auth.pool).catch(() => console.error('Auth maintenance failed'));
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
