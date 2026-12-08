import { DurableObject } from 'cloudflare:workers';
import { Connection, Keypair } from '@solana/web3.js';
import { createApp } from './app.js';

type Env = {
  PANGO_API: DurableObjectNamespace<PangoApi>;
  FAUCET_SECRET?: string;
  SOLANA_RPC_URL?: string;
};

export class PangoApi extends DurableObject<Env> {
  private app = createApp(
    undefined,
    this.env.FAUCET_SECRET
      ? {
          connection: new Connection(this.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com', 'confirmed'),
          faucet: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(this.env.FAUCET_SECRET))),
        }
      : undefined,
  );

  fetch(request: Request) {
    return this.app.fetch(request);
  }
}

export default {
  fetch(request: Request, env: Env) {
    return env.PANGO_API.get(env.PANGO_API.idFromName('api-v2')).fetch(request);
  },
};
