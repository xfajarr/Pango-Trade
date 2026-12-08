import { readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { Connection, Keypair } from '@solana/web3.js';
import { createApp, type AuthConfig } from './app.js';
import { normalizeAuthChainId, normalizeAuthOrigin } from './auth/config.js';
import { pruneExpiredAuth } from './auth/store.js';
import { createDb, createPool } from './db/client.js';

const databaseUrl = process.env.DATABASE_URL?.trim();
const authOrigin = process.env.AUTH_ORIGIN?.trim();
const authChainId = process.env.AUTH_CHAIN_ID?.trim();
if (Boolean(databaseUrl || authOrigin || authChainId) && (!databaseUrl || !authOrigin)) {
  throw new Error('DATABASE_URL and AUTH_ORIGIN must be configured together');
}

const port = Number(process.env.PORT ?? '3001');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const origin = authOrigin ? normalizeAuthOrigin(authOrigin) : undefined;
const chainId = normalizeAuthChainId(authChainId);
const pool = databaseUrl ? createPool(databaseUrl) : undefined;
const auth: AuthConfig | undefined = pool && origin ? { db: createDb(pool), origin, chainId } : undefined;

// FAUCET_SECRET (JSON byte array) for hosts, FAUCET_PATH for local runs; without either the faucet answers 503.
const faucetSecret = process.env.FAUCET_SECRET ?? (process.env.FAUCET_PATH ? readFileSync(process.env.FAUCET_PATH, 'utf8') : undefined);
const faucet = faucetSecret
  ? {
      connection: new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed'),
      faucet: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(faucetSecret))),
    }
  : undefined;

const app = createApp(auth, faucet);

const maintenance = auth
  ? setInterval(() => {
      void pruneExpiredAuth(auth.db).catch(() => console.error('Auth maintenance failed'));
    }, 60 * 60 * 1000)
  : undefined;
maintenance?.unref();

const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, ({ port }) => {
  console.log(`Pango API listening on port ${port}`);
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down`);
  const forced = setTimeout(() => {
    console.error('Forced exit after graceful shutdown timeout');
    process.exit(1);
  }, 10_000);
  forced.unref();
  if (maintenance) clearInterval(maintenance);
  server.close((error) => {
    void closeDb(error);
  });
  async function closeDb(error?: Error) {
    try {
      await pool?.end();
      if (error) process.exitCode = 1;
    } catch {
      console.error('Database shutdown failed');
      process.exitCode = 1;
    } finally {
      clearTimeout(forced);
    }
  }
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
