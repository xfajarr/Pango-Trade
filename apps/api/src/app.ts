import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createAuthRoutes, type AuthConfig } from './auth/routes.js';

export type { AuthConfig };
export type { AuthUser } from './auth/store.js';

export function createApp(auth?: AuthConfig) {
  const app = new Hono();

  app.get('/health', (c) => c.json({ status: 'ok' }));
  app.use('/api/auth/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.route(
    '/api/auth',
    auth ? createAuthRoutes(auth) : new Hono().all('*', (c) => c.json({ error: 'Authentication unavailable' }, 503)),
  );

  app.notFound((c) => c.json({ error: 'Not found' }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error('Unexpected API error');
    return c.json({ error: 'Internal server error' }, 500);
  });
  return app;
}
