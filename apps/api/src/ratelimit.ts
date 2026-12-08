import type { MiddlewareHandler } from 'hono';

const WINDOW_MS = 60_000;

export function rateLimit(perMinute: number, bucket = 'all'): MiddlewareHandler {
  const hits = new Map<string, { start: number; count: number }>();
  return async (c, next) => {
    const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    const h = hits.get(key);
    if (!h || now - h.start >= WINDOW_MS) {
      hits.set(key, { start: now, count: 1 });
      if (hits.size > 20_000) for (const [k, v] of hits) if (now - v.start >= WINDOW_MS) hits.delete(k);
    } else if (++h.count > perMinute) {
      c.header('Retry-After', String(Math.ceil((h.start + WINDOW_MS - now) / 1000)));
      return c.json({ error: 'Too many requests' }, 429);
    }
    await next();
  };
}
