import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { SIM_SCENARIOS } from '@pango/sdk';

const MIN_SWITCH_SECONDS = 20;
const body = z.object({ scenario: z.string().max(32) });

type Run = { index: number; startedAt: number };

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function createSimRoutes() {
  let run: Run = { index: 0, startedAt: nowSeconds() };

  const current = () => {
    const now = nowSeconds();
    while (now >= run.startedAt + SIM_SCENARIOS[run.index].seconds) {
      run = { index: (run.index + 1) % SIM_SCENARIOS.length, startedAt: run.startedAt + SIM_SCENARIOS[run.index].seconds };
    }
    const s = SIM_SCENARIOS[run.index];
    return {
      scenario: { id: s.id, title: s.title, blurb: s.blurb },
      startedAt: run.startedAt,
      endsAt: run.startedAt + s.seconds,
      scenarios: SIM_SCENARIOS.map(({ id, title, blurb, seconds }) => ({ id, title, blurb, seconds })),
    };
  };

  return new Hono()
    .get('/', (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json(current());
    })
    .post('/', bodyLimit({ maxSize: 512 }), async (c) => {
      const parsed = body.safeParse(await c.req.json().catch(() => null));
      const index = parsed.success ? SIM_SCENARIOS.findIndex((s) => s.id === parsed.data.scenario) : -1;
      if (index < 0) return c.json({ error: 'Unknown scenario' }, 400);
      current();
      const since = nowSeconds() - run.startedAt;
      if (since < MIN_SWITCH_SECONDS) {
        c.header('Retry-After', String(MIN_SWITCH_SECONDS - since));
        return c.json({ error: `A scenario just started; try again in ${MIN_SWITCH_SECONDS - since}s` }, 429);
      }
      run = { index, startedAt: nowSeconds() };
      return c.json(current());
    });
}
