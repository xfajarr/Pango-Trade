import { serve } from '@hono/node-server';
import { Hono } from 'hono';

const app = new Hono();
app.get('/health', (c) => c.json({ status: 'ok' }));

const port = Number(process.env.PORT ?? '3001');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, ({ port }) => {
  console.log(`Pango API listening on port ${port}`);
});
