import { Container } from '@cloudflare/containers';

type Env = {
  KEEPER: DurableObjectNamespace<Keeper>;
  STATUS_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  PANGO_ADMIN_SECRET: string;
  PYTH_API_KEY: string;
  SOLANA_RPC_URL?: string;
  PANGO_API_URL?: string;
  HERMES_URL?: string;
};

export class Keeper extends Container<Env> {
  sleepAfter = '2h';

  async ensure() {
    await this.start({
      envVars: {
        PANGO_ADMIN_SECRET: this.env.PANGO_ADMIN_SECRET,
        PYTH_API_KEY: this.env.PYTH_API_KEY,
        SOLANA_RPC_URL: this.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com',
        PANGO_API_URL: this.env.PANGO_API_URL || 'https://api.pangotrade.xyz',
        HERMES_URL: this.env.HERMES_URL || 'https://hermes.pyth.network',
      },
      enableInternet: true,
    });
    this.renewActivityTimeout();
    return (await this.getState()).status;
  }
}

const keeper = (env: Env) => env.KEEPER.get(env.KEEPER.idFromName('keeper'));

export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname !== '/status') return new Response('Not found', { status: 404 });
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    if (env.STATUS_LIMIT && !(await env.STATUS_LIMIT.limit({ key: ip })).success) {
      return Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': '60' } });
    }
    return Response.json({ status: await keeper(env).ensure() });
  },
  async scheduled(_event: ScheduledController, env: Env) {
    await keeper(env).ensure();
  },
};
