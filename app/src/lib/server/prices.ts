import "server-only";
import type { Asset } from "../pricing";
import type { Candle, PriceSnapshot, PricesResponse } from "../types";

// Pyth price feed ids (same on every chain, including Solana's pull oracle).
export const FEED_IDS: Record<Asset, string> = {
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
};
const ASSETS: Asset[] = ["SOL", "BTC"];

// Since the Pyth Core upgrade (Aug 2026) Hermes needs an API key from Pyth Terminal.
const HERMES_URL = process.env.PYTH_HERMES_URL || "https://pyth.dourolabs.app/hermes";
const PYTH_KEY = process.env.PYTH_API_KEY;

interface HermesParsed {
  id: string;
  price: { price: string; conf: string; expo: number; publish_time: number };
}

async function fromPyth(): Promise<PricesResponse> {
  const qs = ASSETS.map((a) => "ids%5B%5D=0x" + FEED_IDS[a]).join("&");
  const res = await fetch(`${HERMES_URL}/v2/updates/price/latest?${qs}&parsed=true`, {
    headers: { Authorization: `Bearer ${PYTH_KEY}` },
    cache: "no-store",
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) throw new Error(`Hermes ${res.status}`);
  const body = (await res.json()) as { parsed?: HermesParsed[] };
  const prices: Partial<Record<Asset, PriceSnapshot>> = {};
  for (const p of body.parsed ?? []) {
    const asset = ASSETS.find((a) => FEED_IDS[a] === p.id.replace(/^0x/, ""));
    if (!asset) continue;
    const scale = 10 ** p.price.expo;
    prices[asset] = {
      price: Number(p.price.price) * scale,
      conf: Number(p.price.conf) * scale,
      publishTime: p.price.publish_time * 1000,
    };
  }
  return { source: "pyth", prices };
}

async function fromCoinbase(): Promise<PricesResponse> {
  const prices: Partial<Record<Asset, PriceSnapshot>> = {};
  await Promise.all(
    ASSETS.map(async (a) => {
      const res = await fetch(`https://api.exchange.coinbase.com/products/${a}-USD/ticker`, { cache: "no-store", signal: AbortSignal.timeout(4000) }).catch(() => null);
      if (!res?.ok) return;
      const t = (await res.json()) as { price: string; bid: string; ask: string; time: string };
      prices[a] = {
        price: Number(t.price),
        conf: Math.abs(Number(t.ask) - Number(t.bid)) / 2,
        publishTime: Date.parse(t.time),
      };
    }),
  );
  return { source: "coinbase", prices };
}

async function fetchFresh(): Promise<PricesResponse> {
  if (PYTH_KEY) {
    try {
      return await fromPyth();
    } catch (e) {
      console.warn("Pyth fetch failed, falling back to Coinbase:", e);
    }
  }
  return fromCoinbase();
}

// Upstream tickers sometimes stall for many seconds. Keep the last good snapshot and never make a
// client wait long for a fresh one when a recent price is on hand; concurrent callers share one fetch.
let last: PricesResponse | null = null;
let lastAt = 0;
let inflight: Promise<PricesResponse> | null = null;

export async function getPrices(): Promise<PricesResponse> {
  inflight ??= fetchFresh()
    .then((r) => {
      if (Object.keys(r.prices).length) {
        // keep any asset this round missed from the previous snapshot
        last = { source: r.source, prices: { ...last?.prices, ...r.prices } };
        lastAt = Date.now();
      }
      return last ?? r;
    })
    .finally(() => {
      inflight = null;
    });
  if (last && Date.now() - lastAt < 30e3) {
    const stale = last;
    return Promise.race([inflight, new Promise<PricesResponse>((res) => setTimeout(() => res(stale), 1200))]);
  }
  return inflight;
}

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
