import "server-only";
import type { Asset } from "../pricing";
import type { Candle } from "../types";

export const CANDLE_INTERVALS = { 60: "1m", 300: "5m", 900: "15m", 3600: "1h", 21600: "2h", 86400: "1d" } as const;
export type CandleGranularity = keyof typeof CANDLE_INTERVALS;

export function isCandleGranularity(value: number): value is CandleGranularity {
  return Object.hasOwn(CANDLE_INTERVALS, value);
}

/** Merge sorted, deduped 2h bars into 6h bars. Only complete historical blocks or the still-open current block (1-3 contiguous children from the bucket start) are emitted. */
export function aggregateSixHourCandles(candles: Candle[], currentBucket: number): Candle[] {
  const groups = new Map<number, Candle[]>();
  for (const candle of candles) {
    const bucket = Math.floor(candle.time / 21600) * 21600;
    const rows = groups.get(bucket);
    if (rows) rows.push(candle);
    else groups.set(bucket, [candle]);
  }
  const out: Candle[] = [];
  for (const [bucket, rows] of groups) {
    if (!(rows.length === 3 || bucket === currentBucket)) continue;
    if (!rows.every((c, i) => c.time === bucket + i * 7200)) continue;
    out.push({
      time: bucket,
      open: rows[0].open,
      high: Math.max(...rows.map((r) => r.high)),
      low: Math.min(...rows.map((r) => r.low)),
      close: rows[rows.length - 1].close,
    });
  }
  return out;
}

export async function getCandles(asset: Asset, granularity: CandleGranularity, count: number): Promise<Candle[]> {
  const interval = CANDLE_INTERVALS[granularity];
  const endTime = Date.now();
  const period = granularity * 1000;
  const startTime = Math.floor(endTime / period) * period - (count - 1) * period;
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "candleSnapshot", req: { coin: asset, interval, startTime, endTime } }),
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`Hyperliquid candles ${res.status}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) throw new Error("Invalid Hyperliquid candle response");
  const childSeconds = granularity === 21600 ? 7200 : granularity;
  const bars = new Map<number, Candle>();
  for (const row of rows) {
    if (row?.s !== asset || row.i !== interval || !Number.isSafeInteger(row.t) || row.t <= 0 || row.t % (childSeconds * 1000) !== 0) continue;
    if (row.t < startTime || row.t > endTime) continue;
    const [open, high, low, close] = [row.o, row.h, row.l, row.c].map((value) => (typeof value === "string" ? Number(value) : NaN));
    if (![open, high, low, close].every((value) => Number.isFinite(value) && value > 0) || high < Math.max(open, close) || low > Math.min(open, close)) continue;
    const time = row.t / 1000;
    bars.set(time, { time, open, high, low, close });
  }
  const ordered = [...bars.values()].sort((a, b) => a.time - b.time);
  const candles = granularity === 21600 ? aggregateSixHourCandles(ordered, Math.floor(endTime / period) * granularity) : ordered;
  if (!candles.length) throw new Error("No Hyperliquid candles");
  return candles.slice(-count);
}
