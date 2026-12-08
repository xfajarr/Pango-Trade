import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createAuthRoutes, type AuthConfig } from './auth/routes.js';
import { createFaucetRoutes, type FaucetConfig } from './faucet/routes.js';
import { createSimRoutes } from './sim/routes.js';
import { rateLimit } from './ratelimit.js';
import { checkDb } from './db/client.js';

export type { AuthConfig };
export type { AuthUser } from './auth/store.js';

export function createApp(auth?: AuthConfig, faucet?: FaucetConfig) {
  const app = new Hono<{ Variables: { requestId: string } }>();

  app.use('*', async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header('X-Request-Id', requestId);
    await next();
  });

  app.use('*', rateLimit(120));
  app.post('/api/sim', rateLimit(10, 'sim'));
  app.get('/health', (c) => c.json({ status: 'ok' }));
  app.get('/ready', async (c) => {
    c.header('Cache-Control', 'no-store');
    const ready = auth ? await checkDb(auth.db) : false;
    return c.json({ status: ready ? 'ok' : 'unavailable' }, ready ? 200 : 503);
  });
  app.use('/api/auth/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.route(
    '/api/auth',
    auth ? createAuthRoutes(auth) : new Hono().all('*', (c) => c.json({ error: 'Authentication unavailable' }, 503)),
  );

  app.route(
    '/api/faucet',
    faucet ? createFaucetRoutes(faucet) : new Hono().all('*', (c) => c.json({ error: 'Faucet unavailable' }, 503)),
  );

  app.route('/api/sim', createSimRoutes());

  app.notFound((c) => c.json({ error: 'Not found' }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error(JSON.stringify({ event: 'unhandled_request_error', requestId: c.get('requestId') }));
    return c.json({ error: 'Internal server error' }, 500);
  });
  return app;
}
