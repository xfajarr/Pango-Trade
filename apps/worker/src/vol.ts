import { MARKETS, MARKET_SYMBOL, type Market } from '@pango/sdk';

const HOURS_PER_YEAR = 24 * 365;
// ponytail: a 30% floor keeps a calm week from underpricing the vault; replace with implied vol later.
const FLOOR_BPS = 3_000;
const CAP_BPS = 30_000;

/** Annualized realized volatility from the last 7 days of Hyperliquid 1h candles, in bps. */
export async function realizedVolBps(market: Market): Promise<number> {
  const endTime = Date.now();
  const res = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'candleSnapshot',
      req: { coin: MARKET_SYMBOL[market], interval: '1h', startTime: endTime - 7 * 864e5, endTime },
    }),
  });
  if (!res.ok) throw new Error(`Hyperliquid candles ${res.status}`);
  const closes = ((await res.json()) as { c: string }[]).map((c) => Number(c.c));
  if (closes.length < 48) throw new Error(`only ${closes.length} candles for ${market}`);
  const rets = closes.slice(1).map((c, i) => Math.log(c / closes[i]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
  const bps = Math.round(Math.sqrt(variance * HOURS_PER_YEAR) * 10_000);
  return Math.min(CAP_BPS, Math.max(FLOOR_BPS, bps));
}

export const allVolBps = () => Promise.all(MARKETS.map(realizedVolBps));
