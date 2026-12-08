import type { Candle } from "./types";

export interface Tick {
  time: number;
  price: number;
}

const RING = 512;
const ENTRIES = 56;

export function parseSimOracle(data: Uint8Array): Tick[] | null {
  if (data.length < ENTRIES + RING * 16) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: Tick[] = [];
  for (let i = 0; i < RING; i++) {
    const o = ENTRIES + i * 16;
    const time = Number(v.getBigInt64(o, true));
    if (time > 0) out.push({ time, price: Number(v.getBigUint64(o + 8, true)) / 1e6 });
  }
  return out.sort((a, b) => a.time - b.time);
}

export function toCandles(ticks: Tick[], g: number): Candle[] {
  const out: Candle[] = [];
  for (const { time, price } of ticks) {
    const t = Math.floor(time / g) * g;
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
    } else if (!last || t > last.time) {
      const open = last ? last.close : price;
      out.push({ time: t, open, high: Math.max(open, price), low: Math.min(open, price), close: price });
    }
  }
  return out;
}

export function autoTimeframe(secondsLeft: number, sim: boolean): number {
  if (secondsLeft <= 300) return sim ? 5 : 1;
  if (secondsLeft <= 1800) return 15;
  if (secondsLeft <= 4 * 3600) return 60;
  return 900;
}
