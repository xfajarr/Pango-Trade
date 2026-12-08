import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { type Connection, type Keypair, PublicKey } from '@solana/web3.js';
import { z } from 'zod';
import { DRIP_SOL, drip } from './drip.js';

export type FaucetConfig = { connection: Connection; faucet: Keypair };

const DAY_MS = 864e5;
const PER_IP_PER_DAY = 5;
// Bounds what a wallet farm can drain; pangoUSD itself is free to mint.
const SOL_BUDGET_PER_DAY = 1;

const body = z.object({ wallet: z.string().min(32).max(44) });

export function createFaucetRoutes({ connection, faucet }: FaucetConfig) {
  // ponytail: in-memory limits reset on restart, acceptable for a devnet faucet; move to Postgres if abused.
  const lastByWallet = new Map<string, number>();
  const hitsByIp = new Map<string, number[]>();
  let solDay = 0;
  let solSpent = 0;

  return new Hono().post('/', bodyLimit({ maxSize: 1024 }), async (c) => {
    const parsed = body.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Send {"wallet": "<address>"}' }, 400);
    let wallet: PublicKey;
    try {
      wallet = new PublicKey(parsed.data.wallet);
    } catch {
      return c.json({ error: 'Not a Solana address' }, 400);
    }
    if (!PublicKey.isOnCurve(wallet.toBytes())) return c.json({ error: 'Not a wallet address' }, 400);

    const now = Date.now();
    const key = wallet.toBase58();
    const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const hits = (hitsByIp.get(ip) ?? []).filter((t) => now - t < DAY_MS);
    const last = lastByWallet.get(key);
    if (last && now - last < DAY_MS) {
      c.header('Retry-After', String(Math.ceil((last + DAY_MS - now) / 1000)));
      return c.json({ error: 'This wallet already claimed today' }, 429);
    }
    if (hits.length >= PER_IP_PER_DAY) return c.json({ error: 'Too many claims from this network today' }, 429);

    const today = Math.floor(now / DAY_MS);
    if (today !== solDay) [solDay, solSpent] = [today, 0];
    const allowSol = solSpent + DRIP_SOL <= SOL_BUDGET_PER_DAY;

    lastByWallet.set(key, now);
    hitsByIp.set(ip, [...hits, now]);
    try {
      const result = await drip(connection, faucet, wallet, allowSol);
      solSpent += result.sol;
      return c.json(result);
    } catch {
      lastByWallet.delete(key);
      console.error(JSON.stringify({ event: 'faucet_failed', wallet: key }));
      return c.json({ error: 'Faucet transaction failed, try again shortly' }, 502);
    }
  });
}
