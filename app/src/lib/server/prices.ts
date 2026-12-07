import "server-only";
import type { Asset } from "../pricing";
import type { Candle } from "../types";

/** Coinbase candles: [time, low, high, open, close, volume], newest first, max 300 per call. */
export async function getCandles(asset: Asset, granularity: number, fromSec: number, toSec: number): Promise<Candle[]> {
  const out: Candle[] = [];
  const span = granularity * 300;
  for (let start = fromSec; start < toSec; start += span) {
    const end = Math.min(toSec, start + span);
    const url = `https://api.exchange.coinbase.com/products/${asset}-USD/candles?granularity=${granularity}&start=${start}&end=${end}`;
    const res = await fetch(url, { next: { revalidate: 30 } });
    if (!res.ok) throw new Error(`Coinbase candles ${res.status}`);
    const rows = (await res.json()) as number[][];
    for (const r of rows) out.push({ time: r[0], low: r[1], high: r[2], open: r[3], close: r[4] });
  }
  const seen = new Set<number>();
  return out
    .filter((c) => (seen.has(c.time) ? false : (seen.add(c.time), true)))
    .sort((a, b) => a.time - b.time);
}
